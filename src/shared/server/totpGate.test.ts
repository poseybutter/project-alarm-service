import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockValidateVerifyToken } = vi.hoisted(() => ({
    mockValidateVerifyToken: vi.fn(),
}));

vi.mock("@/shared/server/pinToken", () => ({
    validateVerifyToken: (...args: unknown[]) => mockValidateVerifyToken(...args),
}));

import { enforceTotp, TOTP_TOKEN_HEADER } from "./totpGate";

const TEAM = "team-a";
const svc = {} as SupabaseClient;

function requestWith(token?: string) {
    return new Request("http://localhost/api", {
        headers: token ? { [TOTP_TOKEN_HEADER]: token } : {},
    });
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe("enforceTotp", () => {
    it("토큰이 유효하면 통과한다", async () => {
        mockValidateVerifyToken.mockResolvedValue(true);

        const res = await enforceTotp(svc, requestWith("token"), TEAM, "p1");

        expect(res).toBeNull();
        expect(mockValidateVerifyToken).toHaveBeenCalledWith(svc, TEAM, "token", "p1");
    });

    it("토큰이 없으면 403 — 팀 설정과 무관하게 항상 요구한다", async () => {
        mockValidateVerifyToken.mockResolvedValue(false);

        const res = await enforceTotp(svc, requestWith(), TEAM, "p1");

        expect(res?.status).toBe(403);
    });

    it("토큰이 유효하지 않으면 403", async () => {
        mockValidateVerifyToken.mockResolvedValue(false);

        const res = await enforceTotp(svc, requestWith("bad"), TEAM, "p1");

        expect(res?.status).toBe(403);
    });

    it("profileId 가 없으면 검증 없이 403", async () => {
        const res = await enforceTotp(svc, requestWith("token"), TEAM, null);

        expect(res?.status).toBe(403);
        expect(mockValidateVerifyToken).not.toHaveBeenCalled();
    });

    it("시크릿 조회가 실패하면 503 (fail-closed)", async () => {
        mockValidateVerifyToken.mockRejectedValue(new Error("db down"));
        vi.spyOn(console, "error").mockImplementation(() => {});

        const res = await enforceTotp(svc, requestWith("token"), TEAM, "p1");

        expect(res?.status).toBe(503);
    });
});
