/**
 * 지난주 MVP 판정 — 순수 함수. 조회는 homeApi.fetchWeeklyMvp.
 * 점수 = 지난주 EXP(last_week_exp, db/V87) + 지난주 완료 업무 수 × MVP_TASK_POINTS. 동점이면 EXP 가 높은 쪽.
 * 후보는 활성 구성원만 (판정 원본은 활성 멤버십, 설계 결정 D3).
 */

export type WeeklyMvp = { name: string; weekExp: number; taskCount: number };

/** MVP 완료 업무 1건 점수 */
export const MVP_TASK_POINTS = 50;

export function pickWeeklyMvp(
    players: readonly { name: string; weekExp: number }[],
    completedBy: readonly (string | null)[],
    activeMembers: readonly string[],
): WeeklyMvp | null {
    const counts = new Map<string, number>();
    for (const m of completedBy) if (m) counts.set(m, (counts.get(m) ?? 0) + 1);
    const active = new Set(activeMembers);
    let best: (WeeklyMvp & { score: number }) | null = null;
    for (const p of players) {
        if (active.size > 0 && !active.has(p.name)) continue;
        const taskCount = counts.get(p.name) ?? 0;
        const score = p.weekExp + taskCount * MVP_TASK_POINTS;
        if (!best || score > best.score || (score === best.score && p.weekExp > best.weekExp)) {
            best = { name: p.name, weekExp: p.weekExp, taskCount, score };
        }
    }
    return best && { name: best.name, weekExp: best.weekExp, taskCount: best.taskCount };
}

function addDays(ymd: string, days: number) {
    const date = new Date(`${ymd}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

/** today 가 든 주의 시작일 (weekStartDow: 0=일요일) */
export function weekStartOf(today: string, weekStartDow: number) {
    const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
    return addDays(today, -((dow - weekStartDow + 7) % 7));
}

/** 지난주 범위와 이번 주 시작일 (팝업을 주마다 한 번 띄우는 기준) */
export function lastWeekRange(today: string, weekStartDow: number) {
    const thisWeekStart = weekStartOf(today, weekStartDow);
    return { thisWeekStart, from: addDays(thisWeekStart, -7), to: addDays(thisWeekStart, -1) };
}
