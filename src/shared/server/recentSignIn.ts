import "server-only";

import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";

/** OTP 등록처럼 세션을 탈취당하면 피해가 큰 작업에 요구하는 최근 로그인 시간 */
export const RECENT_SIGN_IN_MS = 10 * 60 * 1000;

/**
 * 세션의 마지막 로그인 시각(검증된 JWT 의 amr timestamp)이 maxAgeMs 안인지 확인한다.
 * 토큰 갱신(refresh)으로는 amr timestamp 가 바뀌지 않으므로, 쿠키만 탈취한 공격자는
 * 실제로 다시 로그인(Google OAuth)하지 않는 한 통과하지 못한다.
 * 확인할 수 없으면(형식 불명·검증 실패) false — fail-closed.
 */
export async function hasRecentSignIn(
    supabase: SupabaseClient,
    maxAgeMs = RECENT_SIGN_IN_MS,
    now = Date.now(),
): Promise<boolean> {
    const { data, error } = await supabase.auth.getClaims();
    if (error || !data?.claims) return false;
    const amr: unknown = data.claims.amr;
    if (!Array.isArray(amr)) return false;
    const latest = amr.reduce<number>((max, entry) => {
        const ts =
            entry && typeof entry === "object" && typeof (entry as { timestamp?: unknown }).timestamp === "number"
                ? (entry as { timestamp: number }).timestamp
                : 0;
        return ts > max ? ts : max;
    }, 0);
    if (!latest) return false;
    return now - latest * 1000 <= maxAgeMs;
}

/** 최근 로그인이 아니면 재로그인을 요구하는 403 응답 — 화면은 reauthRequired 로 구분한다 */
export function reauthRequiredResponse() {
    return NextResponse.json(
        {
            message: "보안을 위해 다시 로그인한 뒤 OTP를 등록해주세요.",
            reauthRequired: true,
        },
        { status: 403 },
    );
}
