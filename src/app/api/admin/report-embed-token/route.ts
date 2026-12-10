import { NextResponse, type NextRequest } from "next/server";
import {
  AdminApiError,
  requireAdminSession,
  writeAdminAudit,
} from "@/features/admin/server/adminRepository";
import { adminErrorResponse, readJsonObject, readTeamId } from "@/features/admin/server/http";
import { parseWeekOffset } from "@/features/report/embedPeriod";
import { loadTeamWeekPeriod } from "@/features/report/server/embedReport";
import {
  issueEmbedToken,
  listEmbedTokens,
  revokeEmbedTokenById,
} from "@/features/report/server/embedToken";
import { getServerUserRole } from "@/infrastructure/supabase/server";
import {
  consumeSharedRateLimit,
  rateLimitResponse,
  requestRateLimitKey,
} from "@/shared/server/rateLimit";

/**
 * 주간 리포트 노션 임베드 주별 링크 관리 (db/V91·V94, docs/adr/리포트-노션-임베드.md)
 * 팀 단위 연동이라 integrations.manage 권한(팀 관리자·조직 관리자)으로 판정한다.
 * report_embed_tokens 는 브라우저 쓰기 권한이 없어 권한 확인 뒤 service role 로 쓴다.
 * 새 발급은 주별로만 한다 — 기간은 서버가 offset(이번 주 0, 지난주 -1 …)과 팀 리포트 요일로 계산한다.
 * 리포트 모듈이 꺼져도 링크는 관리(특히 폐기)할 수 있어야 하므로 모듈은 확인하지 않는다 (임베드 페이지가 확인).
 */

async function requireTeam(request: NextRequest) {
  const teamId = readTeamId(request.url);
  if (!teamId) throw new AdminApiError("팀을 선택해 주세요.", 400);
  const bootstrap = await requireAdminSession(teamId, "integrations.manage");
  return { teamId, bootstrap };
}

async function rateLimit(request: NextRequest, email: string) {
  const rate = await consumeSharedRateLimit(requestRateLimitKey(request, "report-embed-token", email), {
    limit: 10,
    windowMs: 60 * 1000,
  });
  return rate.allowed ? null : rateLimitResponse(rate.retryAfterSeconds);
}

/** 활성 링크 목록 + (offset 을 주면) 그 주 기간 */
export async function GET(request: NextRequest) {
  try {
    const { teamId } = await requireTeam(request);
    const offset = parseWeekOffset(new URL(request.url).searchParams.get("offset"));
    if (offset === null) throw new AdminApiError("주 선택이 올바르지 않습니다.", 400);
    const [tokens, period] = await Promise.all([listEmbedTokens(teamId), loadTeamWeekPeriod(teamId, offset)]);
    return NextResponse.json({ tokens, period }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return adminErrorResponse(error);
  }
}

/** 그 주 링크 발급·재발급 — { offset }. 그 주의 기존 활성 링크는 폐기된다. 원문 토큰은 이 응답에서만 내준다 */
export async function POST(request: NextRequest) {
  try {
    const { teamId, bootstrap } = await requireTeam(request);
    const limited = await rateLimit(request, bootstrap.identity.email);
    if (limited) return limited;

    const body = await readJsonObject(request);
    const offset = parseWeekOffset(body.offset);
    if (offset === null) throw new AdminApiError("주 선택이 올바르지 않습니다.", 400);
    const period = await loadTeamWeekPeriod(teamId, offset);
    if (!period) throw new AdminApiError("선택한 팀을 관리할 권한이 없습니다.", 403);

    const { profileId } = await getServerUserRole(teamId);
    const issued = await issueEmbedToken(teamId, profileId, period);
    await writeAdminAudit({
      actorEmail: bootstrap.identity.email,
      action: issued.replaced ? "report_embed_token.reissued" : "report_embed_token.issued",
      teamId,
      targetType: "report_embed_token",
      targetId: String(issued.id),
      targetLabel: `주간 리포트 노션 임베드 ${period.from}~${period.to}`,
      beforeState: issued.replaced,
      afterState: { createdAt: issued.createdAt, period },
    });
    return NextResponse.json(
      { token: issued.token, id: issued.id, createdAt: issued.createdAt, period },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return adminErrorResponse(error);
  }
}

/** 링크 하나 폐기 — ?id= */
export async function DELETE(request: NextRequest) {
  try {
    const { teamId, bootstrap } = await requireTeam(request);
    const limited = await rateLimit(request, bootstrap.identity.email);
    if (limited) return limited;

    const id = Number(new URL(request.url).searchParams.get("id"));
    if (!Number.isSafeInteger(id) || id <= 0) throw new AdminApiError("폐기할 링크를 선택해 주세요.", 400);
    const revoked = await revokeEmbedTokenById(teamId, id);
    if (revoked) {
      await writeAdminAudit({
        actorEmail: bootstrap.identity.email,
        action: "report_embed_token.revoked",
        teamId,
        targetType: "report_embed_token",
        targetId: String(id),
        targetLabel: revoked.period
          ? `주간 리포트 노션 임베드 ${revoked.period.from}~${revoked.period.to}`
          : "주간 리포트 노션 임베드 (이번 기간 자동)",
        beforeState: revoked,
      });
    }
    return NextResponse.json({ revoked: Boolean(revoked) });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
