import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * 저장본 다시 저장 — 편집기가 보던 기간과 서버가 계산한 기간이 다르면 쓰지 않는다.
 * 자정을 넘겨 누르면 같은 offset 이 다음 기간을 가리켜 다른 주 저장본을 덮어쓰기 때문이다.
 */

const { mockSnapshot, mockAudit } = vi.hoisted(() => ({ mockSnapshot: vi.fn(), mockAudit: vi.fn() }));

class FakeAdminApiError extends Error {
    constructor(
        message: string,
        public readonly status: number,
    ) {
        super(message);
    }
}

vi.mock("@/features/admin/server/adminRepository", () => ({
    AdminApiError: FakeAdminApiError,
    requireAdminSession: vi.fn(async () => ({ identity: { email: "admin@example.com" } })),
    writeAdminAudit: (input: unknown) => mockAudit(input),
}));
vi.mock("@/features/admin/server/http", () => ({
    readTeamId: (url: string) => new URL(url).searchParams.get("team"),
    adminErrorResponse: (error: unknown) =>
        Response.json(
            { message: (error as Error).message },
            { status: error instanceof FakeAdminApiError ? error.status : 500 },
        ),
}));
vi.mock("@/features/report/server/embedReport", () => ({
    snapshotTeamPeriod: (...args: unknown[]) => mockSnapshot(...args),
}));
vi.mock("@/features/report/server/embedSnapshotRepository", () => ({ EmbedSnapshotTooLargeError: class extends Error {} }));
vi.mock("@/infrastructure/supabase/server", () => ({ getServerUserRole: vi.fn(async () => ({ profileId: "p1" })) }));
vi.mock("@/shared/server/rateLimit", () => ({
    consumeSharedRateLimit: vi.fn(async () => ({ allowed: true })),
    rateLimitResponse: vi.fn(),
    requestRateLimitKey: vi.fn(() => "key"),
}));

const { POST } = await import("./route");

const post = (query: string) =>
    POST(new NextRequest(`http://localhost/api/admin/report-embed-snapshot?${query}`, { method: "POST" }));

describe("POST /api/admin/report-embed-snapshot", () => {
    beforeEach(() => {
        mockSnapshot.mockReset();
        mockAudit.mockReset();
    });

    it("보던 기간을 넘겨 저장하고 감사 로그를 남긴다", async () => {
        const period = { from: "2026-12-03", to: "2026-12-10" };
        mockSnapshot.mockResolvedValue({ status: "saved", period, takenAt: "2026-12-11T01:00:00Z" });
        const response = await post("team=t1&offset=-1&from=2026-12-03&to=2026-12-10");
        expect(response.status).toBe(201);
        expect(mockSnapshot).toHaveBeenCalledWith("t1", -1, { takenBy: "p1", overwrite: true, expectedPeriod: period });
        expect(mockAudit).toHaveBeenCalledOnce();
    });

    it("기간이 바뀌었으면 409, 감사 로그 없음", async () => {
        mockSnapshot.mockResolvedValue({ status: "period_changed", period: { from: "2026-12-03", to: "2026-12-10" } });
        const response = await post("team=t1&offset=-1&from=2026-11-26&to=2026-12-03");
        expect(response.status).toBe(409);
        expect(mockAudit).not.toHaveBeenCalled();
    });

    it("기간이 없거나 형식이 틀리면 400, 저장하지 않는다", async () => {
        expect((await post("team=t1&offset=-1")).status).toBe(400);
        expect((await post("team=t1&offset=-1&from=12/03&to=2026-12-10")).status).toBe(400);
        expect(mockSnapshot).not.toHaveBeenCalled();
    });
});
