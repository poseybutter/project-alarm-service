import { describe, it, expect, beforeEach, vi } from "vitest";

/**
 * 멤버 마지막 접속·로그인 시각 (db/V90) 노출 범위 회귀 테스트.
 *
 * 접속 시각은 앱 마스터에게만 내려 준다. 조직 관리자·팀 관리자 조회에서는 RPC 를 부르지 않고
 * 값이 null 이어야 한다. RPC 가 없거나(V90 전) 실패해도 멤버 목록은 그대로 보여야 한다.
 */

const { mockGetServerUser, mockRpc, rpcResult, orgAdmin, appMaster } = vi.hoisted(() => ({
    mockGetServerUser: vi.fn(),
    mockRpc: vi.fn(),
    rpcResult: { value: { data: null, error: null } as { data: unknown; error: unknown } },
    orgAdmin: { value: true },
    appMaster: { value: true },
}));

const TEAM = { id: "t1", name: "팀1", description: null, status: "active" };
const MEMBER_ROW = {
    id: "m2",
    legacy_player_id: 0,
    team_id: "t1",
    role: "member",
    status: "active",
    is_default: true,
    sort_order: 0,
    profiles: {
        display_name: "멤버",
        email: "Member@x.com",
        avatar_url: null,
        account_status: "active",
    },
};

function listResult(table: string) {
    if (table === "teams") return { data: [TEAM], error: null };
    if (table === "team_memberships") return { data: [MEMBER_ROW], error: null };
    if (table === "organization_admins") {
        return { data: orgAdmin.value ? [{ email: "admin@x.com" }] : [], error: null };
    }
    return { data: [], error: null };
}

function singleResult(table: string) {
    if (table === "organization_admins") {
        return { data: orgAdmin.value ? { email: "admin@x.com" } : null, error: null };
    }
    return { data: null, error: null };
}

function makeClient() {
    return {
        from(table: string) {
            const chain: Record<string, unknown> = {
                select: () => chain,
                eq: () => chain,
                in: () => chain,
                not: () => chain,
                or: () => chain,
                order: () => chain,
                maybeSingle: async () => singleResult(table),
                then: (
                    resolve: (v: unknown) => unknown,
                    reject?: (e: unknown) => unknown,
                ) => Promise.resolve(listResult(table)).then(resolve, reject),
            };
            return chain;
        },
        rpc: (name: string, params: unknown) => {
            mockRpc(name, params);
            return Promise.resolve(rpcResult.value);
        },
    };
}

vi.mock("server-only", () => ({}));

vi.mock("@/infrastructure/supabase/server", () => ({
    getServerUser: () => mockGetServerUser(),
    createServiceSupabaseClient: () => makeClient(),
}));

vi.mock("@/features/team-context/server/appMaster", () => ({
    isAppMaster: async () => appMaster.value,
}));

vi.mock("@/features/identity/server/identityRepository", () => ({
    isIdentitySchemaUnavailable: (error: unknown) =>
        ["42P01", "42703", "PGRST200", "PGRST205"].includes(
            (error as { code?: string })?.code ?? "",
        ),
    loadNormalizedIdentity: async () => ({
        profile: {
            id: "p1",
            displayName: "관리자",
            email: "admin@x.com",
            avatarUrl: null,
            accountStatus: "active",
        },
        memberships: [
            {
                id: "m1",
                legacyPlayerId: 7,
                teamId: "t1",
                role: "admin",
                status: "active",
                isDefault: true,
            },
        ],
    }),
}));

vi.mock("@/features/admin/server/authorizationRepository", () => ({
    loadMembershipAuthorizationIndex: async () => ({
        byMembershipId: new Map(),
        byLegacyPlayerId: new Map(),
        byRoleId: new Map(),
    }),
}));

const { listAdminMembers } = await import("./adminRepository");

describe("listAdminMembers — 마지막 접속 시각은 앱 마스터에게만", () => {
    beforeEach(() => {
        mockRpc.mockReset();
        mockGetServerUser.mockReset();
        mockGetServerUser.mockResolvedValue({
            user: { email: "admin@x.com", user_metadata: {} },
        });
        orgAdmin.value = true;
        appMaster.value = true;
        rpcResult.value = {
            data: [
                {
                    email: "member@x.com",
                    last_sign_in_at: "2026-11-01T00:00:00Z",
                    last_active_at: "2026-11-18T01:00:00Z",
                },
            ],
            error: null,
        };
    });

    it("앱 마스터는 RPC 결과를 이메일 대소문자와 무관하게 붙인다", async () => {
        const [member] = await listAdminMembers(null);

        expect(mockRpc).toHaveBeenCalledWith("admin_member_last_activity", {
            p_emails: ["member@x.com"],
        });
        expect(member).toMatchObject({
            email: "Member@x.com",
            lastSignInAt: "2026-11-01T00:00:00Z",
            lastActiveAt: "2026-11-18T01:00:00Z",
        });
    });

    it("앱 마스터가 아닌 조직 관리자는 RPC 를 부르지 않고 null 이다", async () => {
        appMaster.value = false;

        const [member] = await listAdminMembers(null);

        expect(mockRpc).not.toHaveBeenCalled();
        expect(member).toMatchObject({ lastSignInAt: null, lastActiveAt: null });
    });

    it("팀 관리자는 RPC 를 부르지 않고 null 이다", async () => {
        orgAdmin.value = false;

        const [member] = await listAdminMembers("t1");

        expect(mockRpc).not.toHaveBeenCalled();
        expect(member).toMatchObject({ lastSignInAt: null, lastActiveAt: null });
    });

    it("V90 미적용(PGRST202)이어도 목록은 그대로, 시각만 null 이다", async () => {
        rpcResult.value = { data: null, error: { code: "PGRST202", message: "not found" } };

        const members = await listAdminMembers(null);

        expect(members).toHaveLength(1);
        expect(members[0]).toMatchObject({ lastSignInAt: null, lastActiveAt: null });
    });
});
