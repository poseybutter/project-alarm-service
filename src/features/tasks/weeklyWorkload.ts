import type { Task } from "@/shared/types";
import { addDaysYmd } from "@/shared/utils/holidays";
import { minutesWithin, taskEffortSegments } from "./effortAttribution";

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

/**
 * 업무 하나가 [from, toExclusive) 기간에 귀속되는 공수(분)와 추정 포함 여부.
 * 공수 달력과 같은 근무일 균등 배분 규칙이다 — docs/adr/공수-날짜-귀속-규칙.md (계획 업무는 0).
 * extraHolidays = 코드 목록 밖 공휴일 (useHolidays)
 */
export function workloadInRange(task: Task, from: string, toExclusive: string, extraHolidays?: ReadonlySet<string>) {
    const to = addDaysYmd(toExclusive, -1);
    let minutes = 0;
    let estimated = false;
    for (const seg of taskEffortSegments(task, extraHolidays)) {
        const share = minutesWithin(seg.days, from, to);
        if (share === 0) continue;
        minutes += share;
        // 기간 밖으로도 배분된 단위만 추정 — 기간 안에서 끝나면 합계는 입력 공수 그대로다
        estimated ||= seg.estimated && share !== seg.minutes;
    }
    return { minutes, estimated };
}

/**
 * 서버에서 받아올 후보 업무 필터 (PostgREST or 조건).
 * 실제 작업 범위(db/V84 work_start·work_end — 업무 기간 + 세부 업무 작업 기간)가 기간과 겹치는 업무.
 * 날짜가 전혀 없는 업무는 범위가 비어 후보가 아니다 (공수도 귀속되지 않음).
 */
export function weekCandidateFilter(from: string, toExclusive: string) {
    return `and(work_start.lt.${toExclusive},work_end.gte.${from})`;
}
