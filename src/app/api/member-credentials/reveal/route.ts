import { NextResponse, type NextRequest } from "next/server";
import {
    createServiceSupabaseClient,
    getServerUserRole,
} from "@/infrastructure/supabase/server";
import { internalErrorResponse } from "@/shared/server/apiResponse";
import { decryptField } from "@/shared/server/fieldEncryption";
import { validateVerifyToken } from "@/shared/server/pinToken";
import {
    requestRateLimitKey,
    consumeSharedRateLimit,
    rateLimitResponse,
} from "@/shared/server/rateLimit";
import { hasAdminPermission } from "@/features/admin/server/adminRepository";
import { loadTeamModulesForUser } from "@/features/team-context/server/teamModules";

type RevealBody = {
    teamId?: string;
    credentialId?: number;
    totpToken?: string;
};

/** POST — 팀원 자격증명 비밀번호 복호화 (TOTP 토큰 필수) */
export async function POST(req: NextRequest) {
    let body: RevealBody;
    try {
        body = (await req.json()) as RevealBody;
    } catch {
        return NextResponse.json({ message: "Invalid JSON" }, { status: 400 });
    }

    const teamId = body.teamId?.trim();
    const credentialId = body.credentialId as number;
    const totpToken = body.totpToken?.trim();

    // 입력 검증 — totpToken도 필수 파라미터로 취급
    if (!teamId || !Number.isInteger(credentialId) || !totpToken) {
        return NextResponse.json(
            { message: "teamId, credentialId, totpToken are required" },
            { status: 400 },
        );
    }

    // 인증
    const { user, role, profileId } = await getServerUserRole(teamId);
    if (!user?.email || !role) {
        return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }
    // 뷰어는 운영 현황만 본다 — 세팅 정보·계정 정보는 조회도 막는다
    if (role === "viewer") {
        return NextResponse.json({ message: "뷰어는 계정 정보를 볼 수 없습니다" }, { status: 403 });
    }

    // rate limit — 인증 후, 유저별 키. 인스턴스 간 공유되는 DB 카운터로 확정하고
    // DB 장애 시에는 거부(fail-closed)한다.
    const rlKey = requestRateLimitKey(req, "mc-reveal", `${teamId}:${user.email}`);
    const rl = await consumeSharedRateLimit(rlKey, {
        limit: 10,
        windowMs: 5 * 60 * 1000,
        failClosed: true,
    });
    if (!rl.allowed) return rateLimitResponse(rl.retryAfterSeconds);

    try {
        const svc = createServiceSupabaseClient();
        // 모듈이 꺼진 팀은 막는다 (db/V83 — service_role 은 RLS 를 거치지 않는다)
        if (!(await loadTeamModulesForUser(svc, teamId, user.email)).has("credentials")) {
            return NextResponse.json({ message: "계정 정보를 쓰지 않는 팀입니다" }, { status: 403 });
        }

        // TOTP 토큰 서버 검증과 자격증명 조회는 서로 독립이므로 함께 보내 왕복을 줄인다.
        // 조회한 행은 TOTP 검증을 통과한 뒤에만 쓴다.
        const [tokenValid, { data: row, error }] = await Promise.all([
            profileId ? validateVerifyToken(svc, teamId, totpToken, profileId) : false,
            svc
                .from("member_credentials")
                .select("profile_id, encrypted_pw")
                .eq("id", credentialId)
                .eq("team_id", teamId)
                .maybeSingle(),
        ]);
        if (!tokenValid) {
            return NextResponse.json(
                { message: "TOTP token invalid or expired" },
                { status: 403 },
            );
        }

        // 소유권 확인 + 복호화
        if (error) throw error;
        if (!row?.encrypted_pw) {
            return NextResponse.json(
                { message: "Password not found" },
                { status: 404 },
            );
        }

        // IDOR 방지: 본인 자격증명이거나 관리 권한(members.manage) 보유자만 열람 가능
        if (
            String(row.profile_id) !== profileId &&
            !(await hasAdminPermission(teamId, "members.manage"))
        ) {
            return NextResponse.json(
                { message: "Forbidden" },
                { status: 403 },
            );
        }

        const password = decryptField(row.encrypted_pw);

        // 감사 로그
        const { error: auditErr } = await svc.from("member_credential_audit_logs").insert({
            team_id: teamId,
            credential_id: credentialId,
            action: "view",
            actor_email: user.email,
        });
        // 감사 로그를 남기지 못하면 비밀번호를 내주지 않는다 (fail-closed)
        if (auditErr) throw auditErr;

        return NextResponse.json({ password });
    } catch (error) {
        return internalErrorResponse("mc-reveal", error);
    }
}
