import "server-only";

import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { validateVerifyToken } from "@/shared/server/pinToken";

/** 클라이언트가 TOTP verify 토큰을 실어 보내는 요청 헤더 (useProjectFields 와 동일) */
export const TOTP_TOKEN_HEADER = "x-totp-token";

/**
 * 세팅 정보 조회 API 에서 요청의 TOTP verify 토큰을 서버에서 검증한다.
 * 팀 설정과 무관하게 항상 요구한다 (docs/adr/세팅-정보-TOTP-필수.md).
 * 클라이언트 화면 잠금만으로는 API 직접 호출을 막을 수 없으므로 조회 API 에서도 확인한다.
 *
 * profileId 는 getServerUserRole 이 권한 판정과 함께 돌려준 값을 넘긴다 (신원 재조회 방지).
 *
 * - 통과: null
 * - 토큰 없음/만료/위조: 403
 * - TOTP 시크릿 조회 실패: 503 (fail-closed — 확인할 수 없으면 열지 않는다)
 */
export async function enforceTotp(
    svc: SupabaseClient,
    req: Request,
    teamId: string,
    profileId: string | null,
): Promise<NextResponse | null> {
    const token = req.headers.get(TOTP_TOKEN_HEADER)?.trim() || "";
    let valid = false;
    if (profileId) {
        try {
            valid = await validateVerifyToken(svc, teamId, token, profileId);
        } catch (secretError) {
            console.error("[totp-gate] TOTP 시크릿 조회 실패", secretError);
            return NextResponse.json(
                { message: "TOTP 설정을 확인하지 못했습니다." },
                { status: 503 },
            );
        }
    }
    if (!valid) {
        return NextResponse.json(
            { message: "TOTP verification required", totpRequired: true },
            { status: 403 },
        );
    }
    return null;
}
