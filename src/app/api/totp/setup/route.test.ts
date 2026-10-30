import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * TOTP 셋업 레이트리밋 회귀 테스트.
 * 인메모리 카운터는 서버리스 인스턴스마다 따로 세므로, 배포 전체 공유 카운터(fail-closed)로 판정해야 한다.
 */

const { mockGetRole, mockSharedLimit, mockServiceClient } = vi.hoisted(() => ({
    mockGetRole: vi.fn(),
    mockSharedLimit: vi.fn(),
    mockServiceClient: vi.fn(),
}));

vi.mock("@/infrastructure/supabase/server", () => ({
    getServerUserRole: mockGetRole,
    createServiceSupabaseClient: mockServiceClient,
}));

vi.mock("@/shared/server/recentSignIn", () => ({
    hasRecentSignIn: vi.fn().mockResolvedValue(true),
    reauthRequiredResponse: vi.fn(),
}));

vi.mock("@/shared/server/rateLimit", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/shared/server/rateLimit")>();
    return { ...actual, consumeSharedRateLimit: mockSharedLimit };
});

vi.mock("@/features/identity/server/identityRepository", () => ({
    loadNormalizedIdentity: vi.fn().mockResolvedValue(null),
}));

import { POST } from "./route";

function setupRequest() {
    return new NextRequest("http://localhost/api/totp/setup", {
        method: "POST",
        body: JSON.stringify({ teamId: "team-1" }),
    });
}

describe("POST /api/totp/setup 레이트리밋", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockGetRole.mockResolvedValue({
            supabase: {},
            user: { email: "member@example.com" },
            role: "member",
        });
    });

    it("공유 카운터를 fail-closed 로 사용한다", async () => {
        mockSharedLimit.mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
        await POST(setupRequest());
        expect(mockSharedLimit).toHaveBeenCalledWith(expect.any(String), {
            limit: 5,
            windowMs: 5 * 60 * 1000,
            failClosed: true,
        });
    });

    it("공유 카운터가 거부하면 429 를 주고 시크릿을 만들지 않는다", async () => {
        mockSharedLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 42 });
        const res = await POST(setupRequest());
        expect(res.status).toBe(429);
        expect(res.headers.get("Retry-After")).toBe("42");
        expect(mockServiceClient).not.toHaveBeenCalled();
    });
});
