import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { listActiveTeamMembers, resolveTeamMember } from "./identityRepository";

/**
 * 활성 구성원 = 활성 멤버십 + 활성 계정 (docs/adr/팀-사용자-판정-기준.md).
 * 계정 정지(V70)는 멤버십을 그대로 두므로, 멤버십 상태만 보면 정지된 사용자에게 아침 브리핑이 계속 간다.
 */

function recordingClient(result: { data: unknown; error: unknown }) {
    const filters: Array<[string, unknown]> = [];
    const chain: Record<string, unknown> = {
        select: () => chain,
        eq: (column: string, value: unknown) => {
            filters.push([column, value]);
            return chain;
        },
        in: () => chain,
        order: () => chain,
        maybeSingle: async () => result,
        then: (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve),
    };
    return { client: { from: () => chain } as never, filters };
}

describe("활성 구성원 판정", () => {
    it("listActiveTeamMembers 는 멤버십과 계정이 모두 active 인 구성원만 조회한다", async () => {
        const { client, filters } = recordingClient({ data: [], error: null });
        await listActiveTeamMembers(client, "t1");
        expect(filters).toContainEqual(["team_id", "t1"]);
        expect(filters).toContainEqual(["status", "active"]);
        expect(filters).toContainEqual(["profiles.account_status", "active"]);
    });

    it("resolveTeamMember 도 정지된 계정을 구성원으로 보지 않는다", async () => {
        const { client, filters } = recordingClient({ data: null, error: null });
        expect(await resolveTeamMember(client, "A@b.test", "t1")).toBeNull();
        expect(filters).toContainEqual(["status", "active"]);
        expect(filters).toContainEqual(["profiles.account_status", "active"]);
        expect(filters).toContainEqual(["profiles.email", "a@b.test"]);
    });
});
