import { NextResponse, type NextRequest } from "next/server";
import { AdminApiError, requireAdminSession } from "@/features/admin/server/adminRepository";
import { adminErrorResponse, readJsonObject, readTeamId } from "@/features/admin/server/http";
import { collectStyleKeys, keepStylesFor, parseEmbedStyles } from "@/features/report/embedStyles";
import { parseWeekOffset } from "@/features/report/embedPeriod";
import { loadTeamEmbedContext } from "@/features/report/server/embedReport";
import {
    EmbedStylesConflictError,
    resolveEmbedStyles,
    saveEmbedStyles,
} from "@/features/report/server/embedStylesRepository";
import { getServerUserRole } from "@/infrastructure/supabase/server";
import {
    consumeSharedRateLimit,
    rateLimitResponse,
    requestRateLimitKey,
} from "@/shared/server/rateLimit";

/**
 * 주간 리포트 노션 임베드 꾸밈 (db/V92, docs/adr/리포트-노션-임베드.md)
 * 토큰 관리와 같은 integrations.manage 권한. 주는 offset(이번 주 0, 지난주 -1 …, db/V94)으로 고르고 기간은 서버가 팀 리포트 요일로 계산한다.
 * 그 주에 저장한 꾸밈이 없으면 앞선 주 중 가장 최근 저장분을 이어받아 보여 주고, 저장하면 그 주 스냅숏이 된다.
 * report_embed_styles 는 브라우저 쓰기 권한이 없어 권한 확인 뒤 service role 로 쓴다. 감사 로그는 남기지 않는다 (모양만 바뀜).
 */

async function requireTeamContext(request: NextRequest) {
    const teamId = readTeamId(request.url);
    if (!teamId) throw new AdminApiError("팀을 선택해 주세요.", 400);
    const bootstrap = await requireAdminSession(teamId, "integrations.manage");
    const offset = parseWeekOffset(new URL(request.url).searchParams.get("offset"));
    if (offset === null) throw new AdminApiError("주 선택이 올바르지 않습니다.", 400);
    const context = await loadTeamEmbedContext(teamId, { offset });
    if (!context) throw new AdminApiError("리포트 기능이 꺼져 있거나 보관된 팀이에요.", 403);
    return { teamId, bootstrap, context };
}

/** 미리보기용 그 주 업무 + 그 주 꾸밈(저장분 또는 이어받은 것) */
export async function GET(request: NextRequest) {
    try {
        const { teamId, context } = await requireTeamContext(request);
        const resolved = await resolveEmbedStyles(teamId, context.from);
        return NextResponse.json(
            {
                teamName: context.teamName,
                period: { from: context.from, to: context.to },
                tasks: context.tasks,
                memberOrder: context.memberOrder,
                // 끝난 기간이면 저장본(db/V95) 업무 — snapshotAt 이 null 이면 아직 저장본이 없어 지금 업무
                ended: context.ended,
                snapshotAt: context.snapshotAt,
                styles: keepStylesFor(resolved.styles, collectStyleKeys(context.tasks)),
                // null 이면 그 주는 아직 저장 전 — previous 에서 이어받는 중
                updatedAt: resolved.updatedAt,
                previous: resolved.inherited,
            },
            { headers: { "Cache-Control": "no-store" } },
        );
    } catch (error) {
        return adminErrorResponse(error);
    }
}

/** 그 주 꾸밈 저장 — ?offset= · { styles, expectedUpdatedAt } */
export async function PUT(request: NextRequest) {
    try {
        const { teamId, bootstrap, context } = await requireTeamContext(request);
        const rate = await consumeSharedRateLimit(
            requestRateLimitKey(request, "report-embed-styles", bootstrap.identity.email),
            { limit: 30, windowMs: 60 * 1000 },
        );
        if (!rate.allowed) return rateLimitResponse(rate.retryAfterSeconds);

        const body = await readJsonObject(request);
        const expected = body.expectedUpdatedAt;
        if (expected !== null && typeof expected !== "string") {
            throw new AdminApiError("expectedUpdatedAt 형식이 올바르지 않습니다.", 400);
        }
        const parsed = parseEmbedStyles(body.styles);
        if (!parsed.ok) throw new AdminApiError(parsed.error, 400);

        // 지금 화면에 없는 항목(지워진 업무·바뀐 줄)의 꾸밈은 저장하지 않는다
        const styles = keepStylesFor(parsed.styles, collectStyleKeys(context.tasks));
        const { profileId } = await getServerUserRole(teamId);
        const updatedAt = await saveEmbedStyles({
            teamId,
            periodStart: context.from,
            styles,
            profileId,
            expectedUpdatedAt: expected,
        });
        return NextResponse.json({ styles, updatedAt }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
        if (error instanceof EmbedStylesConflictError) {
            return NextResponse.json({ message: error.message }, { status: 409 });
        }
        return adminErrorResponse(error);
    }
}
