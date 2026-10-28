import { describe, it, expect, beforeEach, vi } from "vitest";

/**
 * 계정 정지·복구 권한 회귀 테스트 (V70).
 *
 * 계정 정지는 모든 팀 접근을 막으므로 조직 관리자만 할 수 있다. 팀 관리자가
 * 호출하면 RPC 까지 가지 않고 403 이어야 하고, 본인 정지는 서버에서 먼저 막는다.
 * 마지막 조직 관리자 보호·감사 로그는 RPC 한 트랜잭션에 있으므로 별도 쓰기를 하지 않는다.
 */

const { mockGetServerUser, mockRpc, mockFrom, rpcResult, orgAdmin } = vi.hoisted(() => ({
    mockGetServerUser: vi.fn(),
    mockRpc: vi.fn(),
    mockFrom: vi.fn(),
    rpcResult: { value: { data: null, error: null } as { data: unknown; error: unknown } },
    orgAdmin: { value: true },
}));

const TEAM = { id: "t1", name: "팀1", description: null, status: "active" };

function tableResult(table: string) {
    if (table === "teams") return { data: [TEAM], error: null };
    if (table === "organization_admins") {
        return { data: orgAdmin.value ? { email: "admin@x.com" } : null, error: null };
    }
    return { data: [], error: null };
}

function makeClient() {
    return {
        from(table: string) {
            mockFrom(table);
            const result = tableResult(table);
            const chain: Record<string, unknown> = {
                select: () => chain,
                insert: () => chain,
                update: () => chain,
                delete: () => chain,
                eq: () => chain,
                in: () => chain,
                not: () => chain,
                order: () => chain,
                maybeSingle: async () => result,
                single: async () => result,
                then: (
                    resolve: (v: unknown) => unknown,
                    reject?: (e: unknown) => unknown,
                ) => Promise.resolve(result).then(resolve, reject),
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
        byRoleId: new Map(),
    }),
}));

const { setAccountStatus } = await import("./adminRepository");

describe("setAccountStatus — 조직 관리자 전용 계정 정지", () => {
    beforeEach(() => {
        mockRpc.mockReset();
        mockFrom.mockReset();
        mockGetServerUser.mockReset();
        mockGetServerUser.mockResolvedValue({
            user: { email: "admin@x.com", user_metadata: {} },
        });
        orgAdmin.value = true;
        rpcResult.value = {
            data: { changed: true, account_status: "suspended" },
            error: null,
        };
    });

    it("조직 관리자는 RPC 로 위임한다 (이메일은 소문자로)", async () => {
        await expect(
            setAccountStatus({ email: " Member@X.com ", suspend: true }),
        ).resolves.toEqual({ changed: true, account_status: "suspended" });

        expect(mockRpc).toHaveBeenCalledTimes(1);
        expect(mockRpc).toHaveBeenCalledWith("admin_set_account_status", {
            p_email: "member@x.com",
            p_suspend: true,
            p_actor_email: "admin@x.com",
        });
    });

    it("팀 관리자는 403 이고 RPC 를 호출하지 않는다", async () => {
        orgAdmin.value = false;

        await expect(
            setAccountStatus({ email: "member@x.com", suspend: true }),
        ).rejects.toMatchObject({ status: 403 });
        expect(mockRpc).not.toHaveBeenCalled();
    });

    it("본인 계정 정지는 409 이고 RPC 를 호출하지 않는다", async () => {
        await expect(
            setAccountStatus({ email: "ADMIN@x.com", suspend: true }),
        ).rejects.toMatchObject({ status: 409 });
        expect(mockRpc).not.toHaveBeenCalled();
    });

    it("본인 계정 복구는 막지 않는다", async () => {
        rpcResult.value = { data: { changed: false, account_status: "active" }, error: null };

        await setAccountStatus({ email: "admin@x.com", suspend: false });
        expect(mockRpc).toHaveBeenCalledTimes(1);
    });

    it("감사 로그·profiles 를 직접 쓰지 않는다 (RPC 트랜잭션에 포함)", async () => {
        await setAccountStatus({ email: "member@x.com", suspend: true });

        const touched = mockFrom.mock.calls.map(([t]) => t);
        expect(touched).not.toContain("admin_audit_logs");
        expect(touched).not.toContain("profiles");
    });

    it.each([
        ["22023", 409, "마지막 조직 관리자 계정은 정지할 수 없습니다."],
        ["42501", 403, "조직 관리자만 계정 상태를 변경할 수 있습니다."],
        ["P0002", 404, "계정을 찾을 수 없습니다."],
    ])("RPC 오류 %s 를 %i 로 변환한다", async (code, status, message) => {
        rpcResult.value = { data: null, error: { code, message } };

        await expect(
            setAccountStatus({ email: "member@x.com", suspend: true }),
        ).rejects.toMatchObject({ status, message });
    });

    it("V70 미적용(42883)은 503 으로 안내한다", async () => {
        rpcResult.value = {
            data: null,
            error: { code: "42883", message: "function does not exist" },
        };

        await expect(
            setAccountStatus({ email: "member@x.com", suspend: true }),
        ).rejects.toMatchObject({ status: 503 });
    });
});