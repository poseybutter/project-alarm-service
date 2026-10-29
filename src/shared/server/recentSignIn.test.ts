import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { hasRecentSignIn, RECENT_SIGN_IN_MS } from "./recentSignIn";

const NOW = Date.UTC(2026, 9, 29, 12, 0, 0);

function clientWith(result: { data: unknown; error: unknown }): SupabaseClient {
    return { auth: { getClaims: async () => result } } as unknown as SupabaseClient;
}

function claims(amr: unknown) {
    return clientWith({ data: { claims: { amr } }, error: null });
}

describe("hasRecentSignIn", () => {
    it("최근 로그인이면 통과한다", async () => {
        const ts = Math.floor((NOW - 60_000) / 1000);
        await expect(hasRecentSignIn(claims([{ method: "oauth", timestamp: ts }]), RECENT_SIGN_IN_MS, NOW)).resolves.toBe(true);
    });

    it("로그인이 오래됐으면 거부한다 (토큰 갱신만으로는 통과하지 못함)", async () => {
        const ts = Math.floor((NOW - RECENT_SIGN_IN_MS - 1000) / 1000);
        await expect(hasRecentSignIn(claims([{ method: "oauth", timestamp: ts }]), RECENT_SIGN_IN_MS, NOW)).resolves.toBe(false);
    });

    it("여러 인증 기록 중 가장 최근 것을 본다", async () => {
        const old = Math.floor((NOW - 3_600_000) / 1000);
        const recent = Math.floor((NOW - 30_000) / 1000);
        await expect(
            hasRecentSignIn(claims([{ method: "oauth", timestamp: old }, { method: "oauth", timestamp: recent }]), RECENT_SIGN_IN_MS, NOW),
        ).resolves.toBe(true);
    });

    it("timestamp 없는 형식(문자열 배열)이면 거부한다 (fail-closed)", async () => {
        await expect(hasRecentSignIn(claims(["oauth"]), RECENT_SIGN_IN_MS, NOW)).resolves.toBe(false);
    });

    it("amr 이 없으면 거부한다", async () => {
        await expect(hasRecentSignIn(claims(undefined), RECENT_SIGN_IN_MS, NOW)).resolves.toBe(false);
    });

    it("JWT 검증에 실패하면 거부한다", async () => {
        await expect(
            hasRecentSignIn(clientWith({ data: null, error: new Error("invalid") }), RECENT_SIGN_IN_MS, NOW),
        ).resolves.toBe(false);
    });
});
