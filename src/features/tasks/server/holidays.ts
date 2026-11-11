import "server-only";

import type { createServiceSupabaseClient } from "@/infrastructure/supabase/server";
import {
    fetchKoreanHolidayEvents,
    getTeamCalendarAccessToken,
    type GoogleCalendarConnection,
    type GoogleHolidayEvent,
} from "@/infrastructure/google-calendar";
import { staticHolidayName, staticHolidays } from "@/shared/utils/holidays";

export type HolidayResult = {
    year: number;
    /** google = 팀 캘린더 연결로 받은 값 + 코드 목록, static = 코드 목록만 */
    source: "google" | "static";
    /** 근무일 배분에서 뺄 날짜 (YYYY-MM-DD, 정렬) */
    dates: string[];
    /** 날짜 → 공휴일 이름 (Google 이름 우선, 없으면 코드 목록 이름) */
    names: Record<string, string>;
    /** 비교용 — Google 에만 있는 공휴일 / 코드 목록에만 있는 공휴일 */
    googleOnly: string[];
    staticOnly: string[];
    /** 공휴일이 아니라 기념일로 보고 뺀 일정 */
    excluded: GoogleHolidayEvent[];
    /** static 으로 대체한 이유 */
    reason?: string;
};

/** "대한민국의 휴일" 일정 중 공휴일만 (설명란이 "공휴일" — 나머지는 기념일) */
export function isPublicHolidayEvent(event: GoogleHolidayEvent) {
    return /공휴일|public holiday/i.test(event.description);
}

function staticNames(year: number) {
    const names: Record<string, string> = {};
    for (const date of staticHolidays(year)) names[date] = staticHolidayName(date) ?? "공휴일";
    return names;
}

/** Google 은 대체공휴일을 "쉬는 날 삼일절"처럼 부른다 — 달력 칸이 좁아 코드 목록과 같은 "대체공휴일"로 */
export function displayHolidayName(name: string) {
    return name.startsWith("쉬는 날") ? "대체공휴일" : name;
}

export function mergeHolidays(year: number, events: GoogleHolidayEvent[]): HolidayResult {
    const publicEvents = events.filter(isPublicHolidayEvent);
    const google = new Set(publicEvents.map((e) => e.date));
    const fallback = new Set(staticHolidays(year));
    const names = staticNames(year);
    for (const e of publicEvents) if (e.name) names[e.date] = displayHolidayName(e.name);
    return {
        year,
        source: "google",
        // 코드 목록(월력요항 기준)은 항상 포함 — Google 은 임시공휴일 등 빠진 날을 채운다
        dates: [...new Set([...google, ...fallback])].sort(),
        names,
        googleOnly: [...google].filter((d) => !fallback.has(d)).sort(),
        staticOnly: [...fallback].filter((d) => !google.has(d)).sort(),
        excluded: events.filter((e) => !isPublicHolidayEvent(e)),
    };
}

export function staticHolidayResult(year: number, reason: string): HolidayResult {
    return { year, source: "static", dates: staticHolidays(year), names: staticNames(year), googleOnly: [], staticOnly: [], excluded: [], reason };
}

// 공휴일은 팀과 무관 — 연도별로 인스턴스 메모리에 반나절 캐시 (Google 성공 결과만)
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const cache = new Map<number, { at: number; value: HolidayResult }>();

type ServiceClient = ReturnType<typeof createServiceSupabaseClient>;

/** 팀 캘린더 연결 토큰으로 Google 공휴일을 받는다. 연결이 없거나 실패하면 코드 목록 */
export async function loadHolidays(supabase: ServiceClient, teamId: string, year: number): Promise<HolidayResult> {
    const cached = cache.get(year);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;

    const { data: setting, error: settingError } = await supabase
        .from("agent_team_calendar_settings")
        .select("connection_email")
        .eq("team_id", teamId)
        .maybeSingle();
    if (settingError) throw settingError;
    if (!setting?.connection_email) return staticHolidayResult(year, "팀 캘린더 미연결");

    const { data: connection, error: connectionError } = await supabase
        .from("agent_calendar_connections")
        .select("member, email, access_token, refresh_token, expires_at")
        .eq("team_id", teamId)
        .eq("email", setting.connection_email)
        .maybeSingle();
    if (connectionError) throw connectionError;
    if (!connection) return staticHolidayResult(year, "팀 캘린더 연결 계정 없음");

    try {
        const accessToken = await getTeamCalendarAccessToken(supabase, teamId, connection as GoogleCalendarConnection);
        const value = mergeHolidays(year, await fetchKoreanHolidayEvents(accessToken, year));
        cache.set(year, { at: Date.now(), value });
        return value;
    } catch (err) {
        console.error("[holidays:google]", err);
        return staticHolidayResult(year, "Google 캘린더 조회 실패");
    }
}
