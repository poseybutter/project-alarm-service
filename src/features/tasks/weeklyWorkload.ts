import type { Task } from "@/shared/types";

type WorkloadTask = Pick<Task, "start_date" | "end_date" | "workload" | "content_items">;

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
 * 업무 일정이 기간과 겹치는 업무 + 업무 일정이 비어 있는 업무(세부 항목에만 일정이 있을 수 있음).
 * 업무 일정이 기간 밖인데 세부 항목 일정만 기간 안인 업무는 받지 않는다 (리포트 주간 조회와 같은 한계).
 */
export function weekCandidateFilter(from: string, toExclusive: string) {
    return [
        `and(start_date.lt.${toExclusive},end_date.gte.${from})`,
        `and(start_date.is.null,end_date.lt.${toExclusive},end_date.gte.${from})`,
        `and(end_date.is.null,start_date.lt.${toExclusive},start_date.gte.${from})`,
        "and(start_date.is.null,end_date.is.null)",
    ].join(",");
}
