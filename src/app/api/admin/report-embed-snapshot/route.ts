import { NextResponse, type NextRequest } from "next/server";
import { AdminApiError, requireAdminSession, writeAdminAudit } from "@/features/admin/server/adminRepository";
import { adminErrorResponse, readTeamId } from "@/features/admin/server/http";
import { parseWeekOffset } from "@/features/report/embedPeriod";
import { snapshotTeamPeriod } from "@/features/report/server/embedReport";
import { EmbedSnapshotTooLargeError } from "@/features/report/server/embedSnapshotRepository";
import { getServerUserRole } from "@/infrastructure/supabase/server";
import {
    consumeSharedRateLimit,
    rateLimitResponse,
    requestRateLimitKey,
} from "@/shared/server/rateLimit";

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/**
 * 끝난 기간 임베드 저장본 다시 저장 (db/V95, docs/adr/리포트-노션-임베드.md) — ?team=&offset=&from=&to=
 * from·to 는 편집기가 보고 있던 기간이다. 그 사이 날짜가 바뀌어 offset 이 다른 기간을 가리키면 409 로 거부한다.
 * 회의 뒤 정정할 게 있을 때 팀 관리자가 지금 업무 상태로 저장본을 덮어쓴다. 진행 중인 기간은 저장하지 않는다.
 * 토큰·꾸밈 관리와 같은 integrations.manage 권한. 노션 회의록에 보이는 내용이 바뀌므로 감사 로그를 남긴다.
 */
export async function POST(request: NextRequest) {
    try {
        const teamId = readTeamId(request.url);
        if (!teamId) throw new AdminApiError("팀을 선택해 주세요.", 400);
        const bootstrap = await requireAdminSession(teamId, "integrations.manage");
        const params = new URL(request.url).searchParams;
        const offset = parseWeekOffset(params.get("offset"));
        if (offset === null) throw new AdminApiError("주 선택이 올바르지 않습니다.", 400);
        const from = params.get("from") ?? "";
        const to = params.get("to") ?? "";
        if (!YMD.test(from) || !YMD.test(to)) throw new AdminApiError("기간이 올바르지 않습니다.", 400);

        const rate = await consumeSharedRateLimit(
            requestRateLimitKey(request, "report-embed-snapshot", bootstrap.identity.email),
            { limit: 10, windowMs: 60 * 1000 },
        );
        if (!rate.allowed) return rateLimitResponse(rate.retryAfterSeconds);

        const { profileId } = await getServerUserRole(teamId);
        const result = await snapshotTeamPeriod(teamId, offset, {
            takenBy: profileId,
            overwrite: true,
            expectedPeriod: { from, to },
        });
        if (result.status === "unavailable") throw new AdminApiError("리포트 기능이 꺼져 있거나 보관된 팀이에요.", 403);
        if (result.status === "period_changed") {
            throw new AdminApiError("날짜가 바뀌어 이 주 기간이 달라졌어요. 새로 불러와 주세요.", 409);
        }
        if (result.status === "not_ended") throw new AdminApiError("아직 진행 중인 기간이에요. 회의날이 지나면 저장돼요.", 400);
        if (result.status !== "saved") throw new AdminApiError("저장본을 저장하지 못했어요.", 500);

        await writeAdminAudit({
            actorEmail: bootstrap.identity.email,
            action: "report_embed_snapshot.retaken",
            teamId,
            targetType: "report_embed_snapshot",
            targetId: result.period.from,
            targetLabel: `주간 리포트 노션 임베드 저장본 ${result.period.from}~${result.period.to}`,
            afterState: { takenAt: result.takenAt, period: result.period },
        });
        return NextResponse.json(
            { takenAt: result.takenAt, period: result.period },
            { status: 201, headers: { "Cache-Control": "no-store" } },
        );
    } catch (error) {
        if (error instanceof EmbedSnapshotTooLargeError) {
            return NextResponse.json({ message: error.message }, { status: 413 });
        }
        return adminErrorResponse(error);
    }
}
