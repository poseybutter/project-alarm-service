/**
 * 활동 기록(잔디) 격자 — 오늘이 든 주의 월요일 기준, 최근 N주 × 평일(월~금).
 * 날짜는 UTC 로 계산해 시간대에 흔들리지 않는다. 화면 표시는 이 결과만 그린다.
 */

export const ACTIVITY_GRID = {
    weeks: 16,
    weekdays: 5,
    /** 칸 단계 경계 — 활동 수가 이 값 이하이면 해당 단계 (0 은 따로) */
    levelBounds: [2, 5] as const,
    monthShort: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const,
    rowLabels: ["Mon", "", "Wed", "", "Fri"] as const,
} as const;

export type ActivityLevel = 0 | 1 | 2 | 3;

function parseYmdUtc(iso: string): Date {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d));
}

function toYmdUtc(date: Date): string {
    return date.toISOString().slice(0, 10);
}

function mondayOfWeek(iso: string): Date {
    const date = parseYmdUtc(iso);
    const dow = date.getUTCDay();
    date.setUTCDate(date.getUTCDate() + (dow === 0 ? -6 : 1 - dow));
    return date;
}

/** grid[행=요일][열=주] 날짜와 열마다 달이 바뀔 때만 붙는 달 이름 */
export function buildWeekGrid(today: string, weeks: number = ACTIVITY_GRID.weeks, weekdays: number = ACTIVITY_GRID.weekdays) {
    const anchor = mondayOfWeek(today);
    const grid: string[][] = Array.from({ length: weekdays }, (_, r) =>
        Array.from({ length: weeks }, (_, c) => {
            const date = new Date(anchor);
            date.setUTCDate(anchor.getUTCDate() + (c - (weeks - 1)) * 7 + r);
            return toYmdUtc(date);
        }),
    );
    let prevMonth: number | null = null;
    const monthLabels = grid[0].map((iso, c) => {
        const month = parseYmdUtc(iso).getUTCMonth();
        const label = c === 0 || month !== prevMonth ? ACTIVITY_GRID.monthShort[month] : "";
        prevMonth = month;
        return label;
    });
    return { grid, monthLabels, from: grid[0][0], to: grid[weekdays - 1][weeks - 1] };
}

export function activityLevel(count: number): ActivityLevel {
    if (count <= 0) return 0;
    const [low, mid] = ACTIVITY_GRID.levelBounds;
    if (count <= low) return 1;
    if (count <= mid) return 2;
    return 3;
}

/** 칸 안내 문구 (GitHub 형식) */
export function activityTooltip(iso: string, count: number): string {
    const date = parseYmdUtc(iso);
    const day = `${ACTIVITY_GRID.monthShort[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()}`;
    if (count === 0) return `No contributions on ${day}.`;
    return `${count} contribution${count === 1 ? "" : "s"} on ${day}.`;
}
