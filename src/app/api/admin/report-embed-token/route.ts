import { NextResponse, type NextRequest } from "next/server";
import {
  AdminApiError,
  requireAdminSession,
  writeAdminAudit,
} from "@/features/admin/server/adminRepository";
import { adminErrorResponse, readTeamId } from "@/features/admin/server/http";
import {
  issueEmbedToken,
  loadEmbedTokenStatus,
  revokeEmbedToken,
} from "@/features/report/server/embedToken";
import { getServerUserRole } from "@/infrastructure/supabase/server";
import {
  consumeSharedRateLimit,
  rateLimitResponse,
  requestRateLimitKey,
} from "@/shared/server/rateLimit";

/**
 * 주간 리포트 노션 임베드 토큰 관리 (db/V91, docs/adr/리포트-노션-임베드.md)
 * 팀 단위 연동이라 integrations.manage 권한(팀 관리자·조직 관리자)으로 판정한다.
 * report_embed_tokens 는 브라우저 쓰기 권한이 없어 권한 확인 뒤 service role 로 쓴다.
 */

async function requireTeam(request: NextRequest) {
  const teamId = readTeamId(request.url);
  if (!teamId) throw new AdminApiError("팀을 선택해 주세요.", 400);
  const bootstrap = await requireAdminSession(teamId, "integrations.manage");
  return { teamId, bootstrap };
}

export async function GET(request: NextRequest) {
  try {
    const { teamId } = await requireTeam(request);
    return NextResponse.json({ token: await loadEmbedTokenStatus(teamId) });
  } catch (error) {
    return adminErrorResponse(error);
  }
}

/** 발급·재발급 — 기존 활성 토큰은 폐기된다. 원문 토큰은 이 응답에서만 내준다 */
export async function POST(request: NextRequest) {
  try {
    const { teamId, bootstrap } = await requireTeam(request);
    const rate = await consumeSharedRateLimit(
      requestRateLimitKey(request, "report-embed-token", bootstrap.identity.email),
      { limit: 10, windowMs: 60 * 1000 },
    );
    if (!rate.allowed) return rateLimitResponse(rate.retryAfterSeconds);

    const { profileId } = await getServerUserRole(teamId);
    const before = await loadEmbedTokenStatus(teamId);
    const issued = await issueEmbedToken(teamId, profileId);
    await writeAdminAudit({
      actorEmail: bootstrap.identity.email,
      action: before ? "report_embed_token.reissued" : "report_embed_token.issued",
      teamId,
      targetType: "report_embed_token",
      targetId: teamId,
      targetLabel: "주간 리포트 노션 임베드",
      beforeState: before,
      afterState: { createdAt: issued.createdAt },
    });
    return NextResponse.json(
      { token: issued.token, createdAt: issued.createdAt },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return adminErrorResponse(error);
  }
}

/** 폐기 — 노션에 넣은 임베드가 바로 404 가 된다 */
export async function DELETE(request: NextRequest) {
  try {
    const { teamId, bootstrap } = await requireTeam(request);
    const rate = await consumeSharedRateLimit(
      requestRateLimitKey(request, "report-embed-token", bootstrap.identity.email),
      { limit: 10, windowMs: 60 * 1000 },
    );
    if (!rate.allowed) return rateLimitResponse(rate.retryAfterSeconds);

    const before = await loadEmbedTokenStatus(teamId);
    const revoked = await revokeEmbedToken(teamId);
    if (revoked) {
      await writeAdminAudit({
        actorEmail: bootstrap.identity.email,
        action: "report_embed_token.revoked",
        teamId,
        targetType: "report_embed_token",
        targetId: teamId,
        targetLabel: "주간 리포트 노션 임베드",
        beforeState: before,
      });
    }
    return NextResponse.json({ revoked });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
