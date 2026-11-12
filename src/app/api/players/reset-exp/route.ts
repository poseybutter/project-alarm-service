/**
 * GET /api/players/reset-exp?type=monthly  → month_exp 전체 초기화 (매월 1일 00:01 KST)
 *   크론 표현식(UTC)으로는 KST 1일을 지정할 수 없어 매일 00:01 KST 에 호출하고, 1일이 아니면 건너뛴다 (200)
 * GET /api/players/reset-exp?type=weekly   → week_exp  전체 초기화 (매주 월요일 00:01 KST)
 *
 * 인증: Authorization: Bearer $CRON_SECRET
 */

import { NextResponse, type NextRequest } from "next/server";
import {
    consumeSharedRateLimit,
    rateLimitResponse,
    requestRateLimitKey,
} from "@/shared/server/rateLimit";
import { isCronAuthorized } from "@/shared/server/cronAuth";
import { createServiceSupabaseClient } from "@/infrastructure/supabase/server";


/** KST 기준 현재 날짜 (YYYY-MM-DD) */
function kstDateStr() {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Seoul",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(new Date());
}

export async function GET(req: NextRequest) {
    if (!isCronAuthorized(req)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // 시크릿 유출 시에도 파괴적 작업의 반복 실행을 막는 2차 방어선
    const rate = await consumeSharedRateLimit(
        requestRateLimitKey(req, "cron-reset-exp"),
        { limit: 5, windowMs: 5 * 60 * 1000 },
    );
    if (!rate.allowed) return rateLimitResponse(rate.retryAfterSeconds);

    const type = req.nextUrl.searchParams.get("type");
    if (type !== "monthly" && type !== "weekly") {
        return NextResponse.json(
            { error: "type 파라미터가 필요해요 (monthly | weekly)" },
            { status: 400 },
        );
    }

    // KST 기준 날짜 검증
    const kst = kstDateStr();
    const kstDay = Number(kst.slice(8, 10));
    // getDay() 대신 getUTCDay() — 런타임 타임존 의존 방지
    const kstDow = new Date(kst).getUTCDay(); // 0=일

    if (type === "monthly" && kstDay !== 1) {
        return NextResponse.json({ skipped: true, message: `KST 기준 오늘은 ${kst}(${kstDay}일)로 월 초기화 대상이 아닙니다` });
    }
    if (type === "weekly" && kstDow !== 1) {
        return NextResponse.json(
            { error: `KST 기준 오늘은 ${kst}(요일:${kstDow})로 주간 초기화 대상이 아닙니다` },
            { status: 400 },
        );
    }

    const supabase = createServiceSupabaseClient();
    const field = type === "monthly" ? "month_exp" : "week_exp";

    // 활성 팀별로 리셋하여 팀 간 격리 유지 + 팀별 결과 로깅
    const { data: teams, error: teamError } = await supabase
        .from("teams")
        .select("id")
        .eq("status", "active");
    if (teamError) {
        console.error(`[reset-exp] 팀 목록 조회 실패`, teamError);
        return NextResponse.json({ error: teamError.message }, { status: 500 });
    }

    let totalCount = 0;
    // 한 팀이 실패해도 나머지 팀은 초기화한다
    const failedTeams: string[] = [];
    for (const team of teams ?? []) {
        const { error, data } = await supabase
            .from("players")
            .update({ [field]: 0 })
            .eq("team_id", team.id)
            .select("id");
        const count = data?.length ?? 0;
        if (error) {
            console.error(`[reset-exp] ${type} 실패 (team: ${team.id})`, error);
            failedTeams.push(team.id);
            continue;
        }
        totalCount += count;
        console.log(`[reset-exp] ${type} team:${team.id} — ${count}명 초기화`);
    }

    if (failedTeams.length > 0) {
        return NextResponse.json(
            { error: `${type} EXP 초기화 일부 실패`, failedTeams, count: totalCount },
            { status: 500 },
        );
    }
    console.log(`[reset-exp] ${type} 완료 — 총 ${totalCount}명 초기화`);
    return NextResponse.json({ message: `${type} EXP 초기화 완료`, count: totalCount });
}
