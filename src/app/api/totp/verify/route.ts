import { NextResponse, type NextRequest } from "next/server";
import {
    createServiceSupabaseClient,
    getServerUserRole,
} from "@/infrastructure/supabase/server";
import { internalErrorResponse } from "@/shared/server/apiResponse";
import {
    requestRateLimitKey,
    consumeSharedRateLimit,
    rateLimitResponse,
} from "@/shared/server/rateLimit";
import {
    consumeTotpStep,
    recordTotpFailure,
    totpLockRemainingSeconds,
    verifyTotpCodeStep,
} from "@/shared/server/totp";
import { decryptField } from "@/shared/server/fieldEncryption";
import { issueVerifyToken } from "@/shared/server/pinToken";
import { loadNormalizedIdentity } from "@/features/identity/server/identityRepository";

type VerifyBody = { teamId?: string; code?: string };

function totpLockedResponse(retryAfterSeconds: number) {
    const minutes = Math.ceil(retryAfterSeconds / 60);
    return NextResponse.json(
        { message: `OTP 코드를 여러 번 잘못 입력해 ${minutes}분 동안 잠겼습니다.` },
        { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } },
    );
}

/** POST — 런타임 TOTP 검증: 코드 확인 후 HMAC 토큰 발급 */
export async function POST(req: NextRequest) {
    let body: VerifyBody;
    try {
        body = (await req.json()) as VerifyBody;
    } catch {
        return NextResponse.json({ message: "Invalid JSON" }, { status: 400 });
    }

    const teamId = typeof body.teamId === "string" ? body.teamId.trim() : "";
    const code = typeof body.code === "string" ? body.code.trim() : "";
    if (!teamId || !code) {
        return NextResponse.json(
            { message: "teamId and code are required" },
            { status: 400 },
        );
    }

    const { user, role } = await getServerUserRole(teamId);
    if (!user?.email || !role) {
        return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }

    // 유저별 rate limit — 한 사람의 실패가 다른 팀원에게 영향 주지 않도록
    const rlKey = requestRateLimitKey(req, "totp-verify", `${teamId}:${user.email}`);
    const rl = await consumeSharedRateLimit(rlKey, {
        limit: 5,
        windowMs: 5 * 60 * 1000,
        failClosed: true,
    });
    if (!rl.allowed) return rateLimitResponse(rl.retryAfterSeconds);

    try {
        const svc = createServiceSupabaseClient();

        const identity = await loadNormalizedIdentity(svc, user.email);
        const profileId = identity?.profile?.id;
        if (!profileId) {
            return NextResponse.json(
                { message: "Profile not found" },
                { status: 404 },
            );
        }

        // 검증 완료된 TOTP 시크릿 조회
        const { data: row, error } = await svc
            .from("totp_secrets")
            .select("id, encrypted_secret, locked_until")
            .eq("profile_id", profileId)
            .eq("team_id", teamId)
            .not("verified_at", "is", null)
            .maybeSingle();

        if (error) throw error;
        if (!row) {
            return NextResponse.json(
                { ok: false, message: "TOTP가 설정되지 않았습니다.", needSetup: true },
            );
        }

        // 연속 실패로 잠겨 있으면 코드를 확인하지 않는다 (대입 공격 누적 차단)
        const lockedSeconds = totpLockRemainingSeconds(row.locked_until);
        if (lockedSeconds > 0) return totpLockedResponse(lockedSeconds);

        const secret = decryptField(row.encrypted_secret);
        const step = verifyTotpCodeStep(secret, code);

        if (step === null) {
            const lockedUntil = await recordTotpFailure(svc, row.id);
            const newlyLocked = totpLockRemainingSeconds(lockedUntil);
            if (newlyLocked > 0) return totpLockedResponse(newlyLocked);
            return NextResponse.json({ ok: false, message: "코드가 올바르지 않습니다." });
        }

        // 재사용 방지 — 이미 사용한 time-step(같은 코드 또는 더 이전 코드)은 거부
        if (!(await consumeTotpStep(svc, row.id, step))) {
            return NextResponse.json({
                ok: false,
                message: "이미 사용된 코드입니다. 다음 코드를 입력해주세요.",
            });
        }

        const token = issueVerifyToken(teamId, profileId, row.id);
        return NextResponse.json({ ok: true, token });
    } catch (error) {
        return internalErrorResponse("totp-verify", error);
    }
}
