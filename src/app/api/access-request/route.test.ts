import { describe, it, expect, beforeEach, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * 가입 요청 팀 지정 회귀 테스트.
 *
 * 대기 중 players.team_id 가 가입 요청 목록·검토 권한을 정한다. 대기가 아닌 행(승인·거절·다른 사람)이나
 * 보관된 팀으로 바뀌면 다른 팀 관리자가 엉뚱한 사람을 승인하게 된다.
 */

const { mockGetServerUser, tables, updates, filters } = vi.hoisted(() => ({
    mockGetServerUser: vi.fn(),
    tables: { value: {} as Record<string, { data?: unknown; error?: unknown }> },
    updates: [] as Array<{ table: string; values: unknown }>,
    filters: [] as Array<{ table: string; op: string; column: string; value: unknown }>,
}));

function makeClient() {
    return {
        from(table: string) {
            const result = () => tables.value[`${table}:${pendingUpdate ? "update" : "select"}`] ?? { data: [], error: null };
            let pendingUpdate = false;
            const chain: Record<string, unknown> = {
                select: () => chain,
                update: (values: unknown) => {
                    pendingUpdate = true;
                    updates.push({ table, values });
                    return chain;
                },
                eq: (column: string, value: unknown) => {
                    filters.push({ table, op: "eq", column, value });
                    return chain;
                },
                in: (column: string, value: unknown) => {
                    filters.push({ table, op: "in", column, value });
                    return chain;
                },
                order: () => chain,
                limit: () => chain,
                maybeSingle: async () => result(),
                then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
                    Promise.resolve(result()).then(resolve, reject),
            };
            return chain;
        },
    };
}

vi.mock("@/infrastructure/supabase/server", () => ({
    getServerUser: () => mockGetServerUser(),
    createServiceSupabaseClient: () => makeClient(),
}));

vi.mock("@/shared/server/rateLimit", () => ({
    consumeSharedRateLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
    rateLimitResponse: () => new Response(null, { status: 429 }),
    requestRateLimitKey: () => "key",
}));

import { GET, POST } from "./route";

const EMAIL = "New_User@example.com";

function postRequest(body: unknown) {
    return new NextRequest("https://example.com/api/access-request", {
        method: "POST",
        body: JSON.stringify(body),
        headers: { "Content-Type": "application/json" },
    });
}

beforeEach(() => {
    mockGetServerUser.mockResolvedValue({ user: { email: EMAIL } });
    tables.value = {};
    updates.length = 0;
    filters.length = 0;
});

describe("GET /api/access-request", () => {
    it("대기 행이 없으면 not_pending", async () => {
        const res = await GET();
        expect(await res.json()).toEqual({ status: "not_pending", requestedTeam: null });
    });

    it("대기 중이면 요청 팀 이름을 돌려준다", async () => {
        tables.value["players:select"] = { data: [{ id: 7, team_id: "t2" }], error: null };
        tables.value["teams:select"] = { data: { id: "t2", name: "새 팀" }, error: null };
        const res = await GET();
        expect(await res.json()).toEqual({ status: "pending", requestedTeam: { id: "t2", name: "새 팀" } });
    });

    it("이메일을 와일드카드 없이 정확히(원문·소문자) 비교하고 대기 행만 본다", async () => {
        await GET();
        expect(filters).toContainEqual({ table: "players", op: "in", column: "email", value: [EMAIL, EMAIL.toLowerCase()] });
        expect(filters).toContainEqual({ table: "players", op: "eq", column: "status", value: "pending" });
    });
});

describe("POST /api/access-request", () => {
    it("로그인하지 않으면 401", async () => {
        mockGetServerUser.mockResolvedValue({ user: null });
        expect((await POST(postRequest({ teamId: "t2" }))).status).toBe(401);
    });

    it("팀 id 가 없거나 형식이 틀리면 400", async () => {
        expect((await POST(postRequest({}))).status).toBe(400);
        expect((await POST(postRequest({ teamId: 3 }))).status).toBe(400);
        expect(updates).toHaveLength(0);
    });

    it("대기 상태가 아니면(승인·거절됨) 409 이고 바꾸지 않는다", async () => {
        expect((await POST(postRequest({ teamId: "t2" }))).status).toBe(409);
        expect(updates).toHaveLength(0);
    });

    it("없거나 보관된 팀이면 404 이고 바꾸지 않는다 (active 팀만 조회)", async () => {
        tables.value["players:select"] = { data: [{ id: 7, team_id: null }], error: null };
        tables.value["teams:select"] = { data: null, error: null };
        expect((await POST(postRequest({ teamId: "archived" }))).status).toBe(404);
        expect(filters).toContainEqual({ table: "teams", op: "eq", column: "status", value: "active" });
        expect(updates).toHaveLength(0);
    });

    it("본인 대기 행만 그 팀으로 바꾼다", async () => {
        tables.value["players:select"] = { data: [{ id: 7, team_id: null }], error: null };
        tables.value["teams:select"] = { data: { id: "t2", name: "새 팀" }, error: null };
        tables.value["players:update"] = { data: [{ id: 7 }], error: null };
        const res = await POST(postRequest({ teamId: "t2" }));
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ status: "pending", requestedTeam: { id: "t2", name: "새 팀" } });
        expect(updates).toEqual([{ table: "players", values: { team_id: "t2" } }]);
        expect(filters).toContainEqual({ table: "players", op: "eq", column: "id", value: 7 });
    });

    it("그 사이 승인·거절돼 0행이면 409", async () => {
        tables.value["players:select"] = { data: [{ id: 7, team_id: null }], error: null };
        tables.value["teams:select"] = { data: { id: "t2", name: "새 팀" }, error: null };
        tables.value["players:update"] = { data: [], error: null };
        expect((await POST(postRequest({ teamId: "t2" }))).status).toBe(409);
    });
});
