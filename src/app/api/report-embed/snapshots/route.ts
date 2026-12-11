/**
 * GET /api/report-embed/snapshots — 크론 (매일 00:05 KST, vercel.json)
 *
 * 팀마다 가장 최근에 끝난 리포트 기간(회의날이 지난 기간)의 임베드 업무 카드를 저장본(db/V95)으로 저장한다.
 * 이미 저장본이 있으면 건드리지 않아서 여러 번 돌아도 처음 저장본이 남는다 (빠진 날은 다음 날 채운다).
 *
 * 인증: Authorization: Bearer $CRON_SECRET
 */

export const maxDuration = 60;

import { NextResponse, type NextRequest } from "next/server";
import { createServiceSupabaseClient } from "@/infrastructure/supabase/server";
import { isCronAuthorized } from "@/shared/server/cronAuth";
import {
    consumeSharedRateLimit,
    rateLimitResponse,
    requestRateLimitKey,
} from "@/shared/server/rateLimit";
import { snapshotTeamPeriod } from "@/features/report/server/embedReport";

export async function GET(req: NextRequest) {
    if (!isCronAuthorized(req)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const rate = await consumeSharedRateLimit(requestRateLimitKey(req, "cron-report-embed-snapshots"), {
        limit: 5,
        windowMs: 5 * 60 * 1000,
    });
    if (!rate.allowed) return rateLimitResponse(rate.retryAfterSeconds);

    const service = createServiceSupabaseClient();
    const { data: teams, error } = await service.from("teams").select("id").eq("status", "active");
    if (error) {
        console.error("[report-embed-snapshots] 팀 목록 조회 실패", { code: error.code });
        return NextResponse.json({ error: "팀 목록을 읽지 못했어요" }, { status: 500 });
    }

    const results: Record<string, string> = {};
    const failed: string[] = [];
    // 한 팀이 실패해도 나머지 팀은 저장한다
    for (const team of teams ?? []) {
        const teamId = String(team.id);
        try {
            // offset -1 = 가장 최근에 끝난 기간 (이번 기간은 회의날이 오늘이거나 이후인 기간)
            const result = await snapshotTeamPeriod(teamId, -1, { takenBy: null, overwrite: false });
            results[teamId] = result.status === "unavailable" ? result.status : `${result.status}:${result.period.from}`;
        } catch (err) {
            console.error("[report-embed-snapshots] 저장 실패", { teamId, code: (err as { code?: string })?.code });
            failed.push(teamId);
        }
    }

    return NextResponse.json({ results, failed }, { status: failed.length ? 500 : 200 });
}
