import { NextResponse, type NextRequest } from "next/server";
import {
    createServiceSupabaseClient,
    getServerCurrentTeamRole,
} from "@/infrastructure/supabase/server";
import { internalErrorResponse } from "@/shared/server/apiResponse";
import {
    consumeSharedRateLimit,
    rateLimitResponse,
    requestRateLimitKey,
} from "@/shared/server/rateLimit";
import { loadHolidays } from "@/features/tasks/server/holidays";

/** GET /api/holidays?year=2026 — 근무일 배분용 공휴일 (팀 캘린더 연결로 Google, 실패 시 코드 목록) */
export async function GET(req: NextRequest) {
    const { user, role, teamId } = await getServerCurrentTeamRole();
    if (!user?.email || !role || !teamId) {
        return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }

    const year = Number(req.nextUrl.searchParams.get("year"));
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
        return NextResponse.json({ message: "year 가 올바르지 않습니다" }, { status: 400 });
    }

    const rate = await consumeSharedRateLimit(
        requestRateLimitKey(req, "holidays", user.email),
        { limit: 30, windowMs: 60 * 1000 },
    );
    if (!rate.allowed) return rateLimitResponse(rate.retryAfterSeconds);

    try {
        return NextResponse.json(await loadHolidays(createServiceSupabaseClient(), teamId, year));
    } catch (err) {
        return internalErrorResponse("holidays", err);
    }
}
