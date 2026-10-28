import { NextResponse, type NextRequest } from "next/server";
import {
    createServiceSupabaseClient,
    getServerUserRole,
} from "@/infrastructure/supabase/server";
import { internalErrorResponse } from "@/shared/server/apiResponse";
import { decryptField } from "@/shared/server/fieldEncryption";
import { validateVerifyToken } from "@/shared/server/pinToken";
import { loadNormalizedIdentity } from "@/features/identity/server/identityRepository";
import {
    requestRateLimitKey,
    consumeSharedRateLimit,
    rateLimitResponse,
} from "@/shared/server/rateLimit";

/** 배치 복호화 1회 최대 필드 수 — 대량 유출·DoS 방지 */
const MAX_BATCH_FIELDS = 50;

type RevealBody = {
    teamId?: string;
    projectId?: number;
    fieldDefId?: number;
    /** 배치 모드 — 여러 필드를 한 번에 복호화 */
    fieldDefIds?: number[];
    /** TOTP verify에서 발급받은 HMAC 토큰 */
    totpToken?: string;
};

/** POST — 암호화된 secret 필드 값을 복호화하여 반환 + 감사 로그 기록 */
export async function POST(req: NextRequest) {
    let body: RevealBody;
    try {
        body = (await req.json()) as RevealBody;
    } catch {
        return NextResponse.json({ message: "Invalid JSON" }, { status: 400 });
    }

    const teamId = body.teamId?.trim();
    const projectId = body.projectId as number;
    const fieldDefId = body.fieldDefId;
    const fieldDefIds = body.fieldDefIds;
    const isBatch = Array.isArray(fieldDefIds) && fieldDefIds.length > 0;

    if (
        !teamId ||
        !Number.isInteger(projectId) ||
        (!Number.isInteger(fieldDefId) && !isBatch)
    ) {
        return NextResponse.json(
            { message: "teamId, projectId, fieldDefId(s) are required" },
            { status: 400 },
        );
    }
    if (isBatch) {
        if (!fieldDefIds.every((id) => Number.isInteger(id))) {
            return NextResponse.json(
                { message: "fieldDefIds must be integers" },
                { status: 400 },
            );
        }
        if (new Set(fieldDefIds).size > MAX_BATCH_FIELDS) {
            return NextResponse.json(
                { message: `fieldDefIds는 최대 ${MAX_BATCH_FIELDS}개까지 요청할 수 있습니다.` },
                { status: 400 },
            );
        }
    }

    // 인증
    const { user, role } = await getServerUserRole(teamId);
    if (!user?.email || !role) {
        return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }
    // viewer 는 secret 값을 볼 수 없다
    if (role === "viewer") {
        return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    }

    const svc = createServiceSupabaseClient();
    const ids = isBatch ? [...new Set(fieldDefIds)] : [fieldDefId!];

    // 서로 독립인 조회를 한 번에 보내 왕복 횟수를 줄인다. 판정 순서(rate limit → TOTP)는
    // 그대로이고, 암호문은 모든 검사를 통과한 뒤에만 복호화한다.
    // rate limit — 인증 후, 유저별 키. 인스턴스 간 공유되는 DB 카운터로 확정하고
    // DB 장애 시에는 거부(fail-closed)한다.
    const rlKey = requestRateLimitKey(req, "secret-reveal", `${teamId}:${user.email}`);
    const [rl, teamRes, identityRes, rowsRes] = await Promise.allSettled([
        consumeSharedRateLimit(rlKey, {
            limit: 10,
            windowMs: 5 * 60 * 1000,
            failClosed: true,
        }),
        svc
            .from("teams")
            .select("totp_required")
            .eq("id", teamId)
            .maybeSingle(),
        loadNormalizedIdentity(svc, user.email),
        svc
            .from("project_field_values")
            .select("field_def_id, encrypted_value")
            .eq("team_id", teamId)
            .eq("project_id", projectId)
            .in("field_def_id", ids),
    ]);
    // consumeSharedRateLimit 은 throw 하지 않지만, 혹시 실패하면 fail-closed 로 거부한다
    if (rl.status === "rejected") return rateLimitResponse(30);
    if (!rl.value.allowed) return rateLimitResponse(rl.value.retryAfterSeconds);

    try {
        if (teamRes.status === "rejected") throw teamRes.reason;
        const { data: teamData, error: teamErr } = teamRes.value;
        if (teamErr) throw teamErr;
        const totpRequired = teamData?.totp_required ?? false;

        // TOTP 토큰 검증 — 토큰 유무와 무관하게 항상 서버 검증 실행
        if (totpRequired) {
            if (identityRes.status === "rejected") throw identityRes.reason;
            const identity = identityRes.value;
            const profileId = identity?.profile?.id;
            const totpToken = body.totpToken?.trim() || "";
            if (!profileId || !(await validateVerifyToken(svc, teamId, totpToken, profileId))) {
                return NextResponse.json(
                    { message: "TOTP verification required" },
                    { status: 403 },
                );
            }
        }

        if (rowsRes.status === "rejected") throw rowsRes.reason;
        const { data: rows, error } = rowsRes.value;
        if (error) throw error;

        // ── 배치 모드 ──
        if (isBatch) {
            const result: Record<number, string> = {};
            const auditRows: {
                team_id: string;
                project_id: number;
                field_def_id: number;
                action: string;
                actor_email: string;
            }[] = [];
            for (const row of rows ?? []) {
                if (!row.encrypted_value) continue;
                result[row.field_def_id] = decryptField(row.encrypted_value);
                auditRows.push({
                    team_id: teamId,
                    project_id: projectId,
                    field_def_id: row.field_def_id,
                    action: "view",
                    actor_email: user.email,
                });
            }
            // 감사 로그를 남기지 못하면 값을 내주지 않는다 (fail-closed)
            if (auditRows.length > 0) {
                const { error: auditErr } = await svc.from("project_field_audit_logs").insert(auditRows);
                if (auditErr) throw auditErr;
            }
            return NextResponse.json({ values: result });
        }

        // ── 단건 모드 ──
        const row = rows?.[0];
        if (!row?.encrypted_value) {
            return NextResponse.json(
                { message: "Secret not found" },
                { status: 404 },
            );
        }

        const plaintext = decryptField(row.encrypted_value);

        const { error: auditErr } = await svc.from("project_field_audit_logs").insert({
            team_id: teamId,
            project_id: projectId,
            field_def_id: fieldDefId!,
            action: "view",
            actor_email: user.email,
        });
        // 감사 로그를 남기지 못하면 값을 내주지 않는다 (fail-closed)
        if (auditErr) throw auditErr;

        return NextResponse.json({ value: plaintext });
    } catch (error) {
        return internalErrorResponse("pf-secret-reveal", error);
    }
}
