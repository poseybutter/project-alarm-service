/**
 * 주별 임베드 링크·꾸밈의 주 고르기 (db/V94) — 이번 주 0, 지난주 -1 …
 * 기간은 서버가 팀 리포트 요일로 계산한다. 클라이언트는 몇 주 전·후인지만 보낸다.
 */

export const WEEK_OFFSET_MIN = -52;
export const WEEK_OFFSET_MAX = 4;

/** 쿼리·본문의 offset — 정수이고 범위 안이면 그 값, 비었으면 0, 그 밖은 null(잘못된 요청) */
export function parseWeekOffset(raw: unknown): number | null {
    if (raw === undefined || raw === null || raw === "") return 0;
    const value = typeof raw === "string" ? Number(raw) : raw;
    if (typeof value !== "number" || !Number.isInteger(value)) return null;
    if (value < WEEK_OFFSET_MIN || value > WEEK_OFFSET_MAX) return null;
    return value;
}

/** 2026-12-03 → 12/3(목) */
export function formatEmbedDay(ymd: string): string {
    const [y, m, d] = ymd.split("-").map(Number);
    const dow = ["일", "월", "화", "수", "목", "금", "토"][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    return `${m}/${d}(${dow})`;
}

/** 2026-12-03 ~ 2026-12-10 → 12/3(목) ~ 12/10(목) — 리포트 화면 기간 표기와 같다 */
export function formatEmbedPeriod(from: string, to: string): string {
    return `${formatEmbedDay(from)} ~ ${formatEmbedDay(to)}`;
}
