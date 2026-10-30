import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * 인증 누락 회귀 테스트 — 모든 API Route Handler 에 로그인·cron 인증 없이 요청을 보낸다.
 *
 * 보장:
 * - 응답이 4xx 다 (2xx·3xx 는 인증 없이 통과한 것, 5xx 는 인증 전에 무언가를 실행한 것)
 * - DB 조회·쓰기(from/rpc)와 외부 fetch 가 한 번도 일어나지 않는다 (레이트리밋 카운터만 예외)
 *
 * 새 라우트를 추가하면 자동으로 검사 대상이 된다. 인증 없이 열려 있어야 하는 라우트는
 * PUBLIC_ROUTES 에 이유와 함께 등록한다.
 */

const PUBLIC_ROUTES: Record<string, string> = {
    "./csp-report/route.ts": "브라우저가 로그인 여부와 무관하게 CSP 위반을 보고한다",
    "./auth/logout/route.ts": "세션 종료 — 로그인하지 않은 요청은 할 일이 없다",
    "./auth/clear-session/route.ts": "깨진 refresh token 정리 — 로그인 전에도 호출된다",
};

/** 브라우저가 직접 여는 OAuth 콜백 — 거부를 4xx 대신 /login 리디렉션으로 한다 */
const LOGIN_REDIRECT_ROUTES = new Set(["./agents/calendar/callback/route.ts"]);

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

/** OAuth state 검사를 통과시켜 그 뒤의 로그인 검사까지 도달하게 하는 값 */
const OAUTH_STATE = "state-1";

/** 데이터 접근 기록 — 인증 전에 일어나면 안 된다 */
const { access } = vi.hoisted(() => ({ access: [] as string[] }));

/** 체인 끝에서 { data: null, error: null } 로 끝나는 가짜 쿼리 빌더 */
function chain(): unknown {
    const result = { data: null, error: null };
    const target = () => undefined;
    return new Proxy(target, {
        get(_t, prop) {
            if (prop === "then") {
                return (resolve: (value: unknown) => void) => resolve(result);
            }
            return () => chain();
        },
    });
}

function fakeClient(kind: "cookie" | "service") {
    return {
        auth: {
            getUser: async () => ({ data: { user: null }, error: null }),
            getSession: async () => ({ data: { session: null }, error: null }),
            signOut: async () => ({ error: null }),
            exchangeCodeForSession: async () => ({ data: {}, error: { message: "no code" } }),
        },
        from(table: string) {
            access.push(`${kind}.from(${table})`);
            return chain();
        },
        rpc(fn: string) {
            // 레이트리밋 카운터는 인증 전에 세는 것이 정상이다
            if (fn !== "consume_rate_limit") access.push(`${kind}.rpc(${fn})`);
            return chain();
        },
        storage: {
            from(bucket: string) {
                access.push(`${kind}.storage(${bucket})`);
                return chain();
            },
        },
    };
}

vi.mock("@/infrastructure/supabase/server", () => ({
    createCookieSupabaseClient: async () => fakeClient("cookie"),
    createServiceSupabaseClient: () => fakeClient("service"),
    getServerUser: async () => ({ supabase: fakeClient("cookie"), user: null }),
    getServerUserRole: async () => ({
        supabase: fakeClient("cookie"),
        user: null,
        role: null,
        profileId: null,
    }),
    getServerCurrentTeamRole: async () => ({
        supabase: fakeClient("cookie"),
        user: null,
        role: null,
        teamId: null,
    }),
}));

vi.mock("@supabase/ssr", () => ({
    createServerClient: () => fakeClient("cookie"),
    createBrowserClient: () => fakeClient("cookie"),
}));

vi.mock("@supabase/supabase-js", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@supabase/supabase-js")>()),
    createClient: () => fakeClient("service"),
}));

vi.mock("next/headers", () => {
    // OAuth 콜백이 state 검사 뒤의 인증 검사까지 가도록 state·팀 쿠키만 채워 둔다
    const values: Record<string, string> = {
        google_calendar_oauth_state: "state-1",
        google_calendar_oauth_team: "team-1",
    };
    const store = {
        get: (name: string) => (name in values ? { name, value: values[name] } : undefined),
        getAll: () => [],
        has: () => false,
        set: () => undefined,
        delete: () => undefined,
    };
    return {
        cookies: async () => store,
        headers: async () => new Headers(),
    };
});

vi.mock("next/server", async (importOriginal) => ({
    ...(await importOriginal<typeof import("next/server")>()),
    after: () => undefined,
}));

const routeModules = import.meta.glob("./**/route.ts");

function buildRequest(method: string, path: string) {
    const url = `http://localhost${path}?teamId=team-1&type=weekly&id=row-1&code=c&state=${OAUTH_STATE}`;
    const init: ConstructorParameters<typeof NextRequest>[1] = {
        method,
        headers: { "content-type": "application/json" },
    };
    if (method !== "GET") {
        init.body = JSON.stringify({ teamId: "team-1", id: "row-1", code: "123456" });
    }
    return new NextRequest(url, init);
}

describe("API 라우트 인증 누락 검사", () => {
    const fetchSpy = vi.fn(async () => {
        access.push("fetch");
        throw new Error("외부 요청은 인증 전에 일어나면 안 된다");
    });

    beforeAll(() => {
        vi.stubEnv("CRON_SECRET", "test-cron-secret");
        vi.stubGlobal("fetch", fetchSpy);
        vi.spyOn(console, "error").mockImplementation(() => {});
        vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterAll(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    beforeEach(() => {
        access.length = 0;
    });

    it("검사 대상 라우트를 찾는다", () => {
        expect(Object.keys(routeModules).length).toBeGreaterThan(40);
    });

    it("공개·리디렉션 라우트 목록이 실제 파일을 가리킨다", () => {
        for (const path of [...Object.keys(PUBLIC_ROUTES), ...LOGIN_REDIRECT_ROUTES]) {
            expect(routeModules, path).toHaveProperty([path]);
        }
    });

    const protectedPaths = Object.keys(routeModules)
        .filter((path) => !(path in PUBLIC_ROUTES))
        .sort();

    it.each(protectedPaths)("%s — 인증 없는 요청을 4xx 로 거부한다", async (path) => {
        const mod = (await routeModules[path]()) as Record<string, unknown>;
        const handlers = METHODS.filter((method) => typeof mod[method] === "function");
        expect(handlers.length, "HTTP 메서드 핸들러가 없다").toBeGreaterThan(0);

        const urlPath = `/api/${path.slice(2, -"/route.ts".length)}`;
        for (const method of handlers) {
            access.length = 0;
            const handler = mod[method] as (
                req: NextRequest,
                ctx: { params: Promise<Record<string, string>> },
            ) => Promise<Response>;
            const res = await handler(buildRequest(method, urlPath), {
                params: Promise.resolve({ id: "row-1" }),
            });

            const label = `${method} ${urlPath}`;
            if (LOGIN_REDIRECT_ROUTES.has(path)) {
                expect(res.status, `${label} 응답 코드`).toBe(307);
                expect(new URL(res.headers.get("location") ?? "").pathname, label).toBe("/login");
                expect(access, `${label} 인증 전 데이터 접근`).toEqual([]);
                continue;
            }
            expect(res.status, `${label} 응답 코드`).toBeGreaterThanOrEqual(400);
            expect(res.status, `${label} 응답 코드`).toBeLessThan(500);
            expect(access, `${label} 인증 전 데이터 접근`).toEqual([]);
        }
    });
});
