import { NextResponse, type NextRequest } from "next/server";
import {
    createServiceSupabaseClient,
    getServerUserRole,
} from "@/infrastructure/supabase/server";
import { internalErrorResponse } from "@/shared/server/apiResponse";
import { hasRecentSignIn, reauthRequiredResponse } from "@/shared/server/recentSignIn";
import {
    requestRateLimitKey,
    consumeSharedRateLimit,
    rateLimitResponse,
} from "@/shared/server/rateLimit";
import { generateTotpSecret, getTotpUri } from "@/shared/server/totp";
import { encryptField } from "@/shared/server/fieldEncryption";
import { loadNormalizedIdentity } from "@/features/identity/server/identityRepository";
import QRCode from "qrcode";

type SetupBody = { teamId?: string };

/** POST — TOTP 셋업: 시크릿 생성 + QR data URL 반환 */
export async function POST(req: NextRequest) {
    let body: SetupBody;
    try {
        body = (await req.json()) as SetupBody;
    } catch {
        return NextResponse.json({ message: "Invalid JSON" }, { status: 400 });
    }

    const teamId = typeof body.teamId === "string" ? body.teamId.trim() : "";
    if (!teamId) {
        return NextResponse.json(
            { message: "teamId is required" },
            { status: 400 },
        );
    }

    const { supabase, user, role } = await getServerUserRole(teamId);
    if (!user?.email || !role) {
        return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }
    // 등록 전 계정은 세션 쿠키만 탈취해도 공격자가 자기 OTP 를 먼저 등록할 수 있다 —
    // 최근에 실제로 다시 로그인한 세션에서만 등록·확정을 허용한다
    if (!(await hasRecentSignIn(supabase))) return reauthRequiredResponse();

    // 인메모리 카운터는 서버리스 인스턴스마다 따로 세므로 배포 전체 공유 카운터로 판정한다
    const rl = await consumeSharedRateLimit(
        requestRateLimitKey(req, "totp-setup", `${teamId}:${user.email}`),
        { limit: 5, windowMs: 5 * 60 * 1000, failClosed: true },
    );
    if (!rl.allowed) return rateLimitResponse(rl.retryAfterSeconds);

    try {
        const svc = createServiceSupabaseClient();

        // 프로필 조회
        const identity = await loadNormalizedIdentity(svc, user.email);
        const profileId = identity?.profile?.id;
        if (!profileId) {
            return NextResponse.json(
                { message: "Profile not found" },
                { status: 404 },
            );
        }

        // 이미 검증 완료된 TOTP가 있으면 거부
        const { data: existing, error: existErr } = await svc
            .from("totp_secrets")
            .select("id, verified_at")
            .eq("profile_id", profileId)
            .eq("team_id", teamId)
            .maybeSingle();
        if (existErr) throw existErr;

        if (existing?.verified_at) {
            return NextResponse.json(
                { message: "이미 TOTP가 설정되어 있습니다." },
                { status: 409 },
            );
        }

        // 팀 이름 조회
        const { data: team } = await svc
            .from("teams")
            .select("name")
            .eq("id", teamId)
            .single();

        const secret = generateTotpSecret();
        const uri = getTotpUri(secret, user.email, team?.name ?? teamId);
        const qrDataUrl = await QRCode.toDataURL(uri, { width: 256, margin: 2 });

        // upsert (미검증 상태로 재생성 허용)
        const { error: upsertErr } = await svc.from("totp_secrets").upsert(
            {
                profile_id: profileId,
                team_id: teamId,
                encrypted_secret: encryptField(secret),
                verified_at: null,
                updated_at: new Date().toISOString(),
            },
            { onConflict: "profile_id,team_id" },
        );
        if (upsertErr) throw upsertErr;

        return NextResponse.json({ qrDataUrl, secret });
    } catch (error) {
        return internalErrorResponse("totp-setup", error);
    }
}
