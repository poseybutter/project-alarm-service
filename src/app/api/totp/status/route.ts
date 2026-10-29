import { NextResponse, type NextRequest } from "next/server";
import {
    createServiceSupabaseClient,
    getServerUserRole,
} from "@/infrastructure/supabase/server";
import { internalErrorResponse } from "@/shared/server/apiResponse";

/** GET — TOTP 상태 확인: 현재 유저 설정 여부 */
export async function GET(req: NextRequest) {
    const teamId = req.nextUrl.searchParams.get("teamId")?.trim();
    if (!teamId) {
        return NextResponse.json(
            { message: "teamId is required" },
            { status: 400 },
        );
    }

    const { user, role, profileId } = await getServerUserRole(teamId);
    if (!user?.email || !role) {
        return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }

    try {
        const svc = createServiceSupabaseClient();

        const { data: row, error: totpErr } = await svc
            .from("totp_secrets")
            .select("verified_at")
            .eq("profile_id", profileId)
            .eq("team_id", teamId)
            .maybeSingle();
        if (totpErr) throw totpErr;

        return NextResponse.json({
            // 세팅 정보는 팀 설정과 무관하게 항상 TOTP 필수 — 이전 버전 화면 호환용으로 남긴다
            teamRequiresTotp: true,
            userHasTotp: Boolean(row),
            setupComplete: Boolean(row?.verified_at),
        });
    } catch (error) {
        return internalErrorResponse("totp-status", error);
    }
}
