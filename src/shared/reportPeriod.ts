/**
 * 주간 리포트 기간 — 팀 설정 teams.report_start_dow ~ report_end_dow (db/V88)
 *
 * 끝 요일(그룹회의일)이 기준이다. 시작은 지난 끝 요일(끝 - 7일)에 가장 가까운 시작 요일이다 (앞뒤 3일 안).
 *   예) 끝 11/19(목) → 목~목 11/12~11/19 · 수~목 11/11~11/19 · 금~목 11/13~11/19
 * 이번 기간은 끝 요일이 오늘이거나 오늘 이후 가장 가까운 기간이다 (그룹회의 당일까지 오늘 끝나는 기간을 보여 준다).
 */

/** 시작일부터 끝일까지 일수 (끝일 - 시작일). 목~목 7 · 수~목 8 · 금~목 6 */
export function reportPeriodSpanDays(startDow: number, endDow: number): number {
    let delta = (startDow - endDow + 7) % 7; // 지난 끝 요일에서 시작 요일까지 (뒤로 0~6일)
    if (delta > 3) delta -= 7;
    return 7 - delta;
}

/**
 * offset 번째 리포트 기간 (0 = 이번, -1 = 지난)
 * today 는 KST 오늘 날짜 (month 0~11, dow 0=일). 반환 Date 는 로컬 시각 기준 시작 00:00 · 끝 23:59:59.999
 */
export function getReportPeriod(
    today: { year: number; month: number; day: number; dow: number },
    offset: number,
    startDow: number,
    endDow: number,
): { start: Date; end: Date } {
    const daysToEnd = (endDow - today.dow + 7) % 7;
    const endDay = today.day + daysToEnd + offset * 7;
    const end = new Date(today.year, today.month, endDay, 23, 59, 59, 999);
    const start = new Date(today.year, today.month, endDay - reportPeriodSpanDays(startDow, endDow));
    return { start, end };
}

/** Asia/Seoul 기준 오늘 날짜 파츠 (getReportPeriod 의 today) — 서버(UTC)·브라우저 어디서나 같은 날짜 */
export function seoulToday(now: Date = new Date()) {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Seoul",
        year: "numeric", month: "numeric", day: "numeric",
        weekday: "short",
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    const dayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    return {
        year: Number(get("year")),
        month: Number(get("month")) - 1,
        day: Number(get("day")),
        dow: dayMap[get("weekday")] ?? 0,
    };
}
