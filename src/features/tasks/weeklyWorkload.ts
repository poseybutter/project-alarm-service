import type { Task } from "@/shared/types";

type WorkloadTask = Pick<Task, "start_date" | "end_date" | "workload" | "content_items">;

/**
 * 업무의 실제 작업 범위 [start, end] (YYYY-MM-DD) — db/V84 work_start·work_end (업무 기간 + 세부 업무 작업 기간).
 * 컬럼을 받지 않은 행(V84 전·일부 select)은 업무 기간으로 대신한다. 날짜가 전혀 없으면 null.
 */
export function taskWorkRange(task: Pick<Task, "start_date" | "end_date" | "work_start" | "work_end">) {
    const hasWorkColumns = task.work_start !== undefined || task.work_end !== undefined;
    const s = hasWorkColumns ? task.work_start || task.work_end : task.start_date || task.end_date;
    const e = hasWorkColumns ? task.work_end || task.work_start : task.end_date || task.start_date;
    return s && e ? { start: s.slice(0, 10), end: e.slice(0, 10) } : null;
}

/** [s, e] 가 [from, toExclusive) 와 겹치는지 (YYYY-MM-DD). 한쪽 날짜만 있으면 그 날 하루로 본다. */
function overlaps(
    start: string | null | undefined,
    end: string | null | undefined,
    from: string,
    toExclusive: string,
) {
    const s = start || end;
    const e = end || start;
    return !!s && !!e && s < toExclusive && e >= from;
}

/**
 * 업무 하나가 [from, toExclusive) 기간에 차지하는 공수(분).
 * 프로필 공수 달력과 같은 기준이다 — 개별 일정이 있는 세부 항목은 그 일정으로, 없는 항목은 업무 일정으로 판정한다.
 * 기간에 걸치면 항목 공수 전체를 센다 (기간 비율로 나누지 않음 — 리포트 주간 집계와 같은 규칙).
 */
export function workloadInRange(task: WorkloadTask, from: string, toExclusive: string) {
    const items = task.content_items && task.content_items.length > 0 ? task.content_items : null;
    if (!items) {
        return overlaps(task.start_date, task.end_date, from, toExclusive) ? task.workload || 0 : 0;
    }
    const taskOverlaps = overlaps(task.start_date, task.end_date, from, toExclusive);
    return items.reduce((sum, ci) => {
        const hasOwnDates = !!(ci.start_date || ci.end_date);
        const counted = hasOwnDates
            ? overlaps(ci.start_date, ci.end_date, from, toExclusive)
            : taskOverlaps;
        return counted ? sum + (ci.workload || 0) : sum;
    }, 0);
}

/**
 * 서버에서 받아올 후보 업무 필터 (PostgREST or 조건).
 * 실제 작업 범위(db/V84 work_start·work_end — 업무 기간 + 세부 업무 작업 기간)가 기간과 겹치는 업무.
 * 날짜가 전혀 없는 업무는 범위가 비어 후보가 아니다 (공수도 귀속되지 않음).
 */
export function weekCandidateFilter(from: string, toExclusive: string) {
    return `and(work_start.lt.${toExclusive},work_end.gte.${from})`;
}
