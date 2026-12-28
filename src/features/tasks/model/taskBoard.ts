import type { Task } from "@/shared/types";
import { normalizeStatus } from "@/shared/constants";
import { summarizeTask, type TaskContentLine, type TaskSummary } from "./taskSummary";

/**
 * 업무 목록 화면의 규칙 — 필터·담당자 묶음·정렬·접기. 순수 함수.
 * 완료 업무는 목록에 보이지 않는다. 팀원 목록에 없는 담당자(정지·이름 변경)의 업무는 숨기지 않고 「기타」로 모은다.
 */

/** 담당자 묶음에서 펼치기 전에 보이는 카드 수 */
export const BOARD_GROUP_LIMIT = 4;
/** 「간단히」 보기에서 카드 하나에 보이는 남은 줄 수 */
export const BOARD_SIMPLE_LINES = 3;

export type TaskBoardFilters = { member: string; project: string; priority: string };
export const EMPTY_FILTERS: TaskBoardFilters = { member: "", project: "", priority: "" };

export type TaskBoardView = "simple" | "detail";

export type TaskBoardGroup = {
    key: string;
    name: string;
    /** 팀원 목록에 없는 담당자 모음 */
    other: boolean;
    tasks: TaskSummary[];
    /** 합계 공수 (분) */
    workload: number;
};

export function openTasks(tasks: readonly Task[]) {
    return tasks.filter((t) => normalizeStatus(t.status) !== "완료");
}

export function filterTasks(tasks: readonly Task[], filters: TaskBoardFilters) {
    return tasks.filter(
        (t) =>
            (!filters.member || t.member === filters.member) &&
            (!filters.project || t.proj === filters.project) &&
            (!filters.priority || t.priority === filters.priority),
    );
}

/** 급한 정도 — 0 긴급, 1 마감 지남, 2 마감 임박, 3 나머지 */
export function urgencyRank(task: TaskSummary) {
    if (task.urgent) return 0;
    if (task.due.kind === "none") return 3;
    if (task.due.daysLeft < 0) return 1;
    return task.due.alert ? 2 : 3;
}

const daysOf = (task: TaskSummary) => (task.due.kind === "none" ? Number.MAX_SAFE_INTEGER : task.due.daysLeft);

/** 긴급 → 마감 지남 → 마감 임박 → 나머지. 같으면 마감이 빠른 순, 그다음 받은 순서 */
export function sortByUrgency(tasks: readonly TaskSummary[]) {
    return [...tasks].sort((a, b) => urgencyRank(a) - urgencyRank(b) || daysOf(a) - daysOf(b));
}

export function buildTaskGroups({
    tasks,
    members,
    filters,
    today,
    otherName,
}: {
    tasks: readonly Task[];
    members: readonly string[];
    filters: TaskBoardFilters;
    today: string;
    otherName: string;
}): TaskBoardGroup[] {
    const shown = filterTasks(openTasks(tasks), filters);
    const memberSet = new Set(members);
    const group = (key: string, name: string, other: boolean, list: Task[]): TaskBoardGroup => ({
        key,
        name,
        other,
        tasks: sortByUrgency(list.map((t) => summarizeTask(t, today))),
        workload: list.reduce((sum, t) => sum + (t.workload || 0), 0),
    });
    const groups = members.map((m) => group(`member:${m}`, m, false, shown.filter((t) => t.member === m)));
    groups.push(group("other", otherName, true, shown.filter((t) => !memberSet.has(t.member))));
    return groups.filter((g) => g.tasks.length > 0);
}

/** 접기 전후에 보일 카드와, 숨은 것 중 급한 업무 수 */
export function splitGroup(tasks: readonly TaskSummary[], expanded: boolean) {
    const hidden = tasks.slice(BOARD_GROUP_LIMIT);
    return {
        visible: expanded ? [...tasks] : tasks.slice(0, BOARD_GROUP_LIMIT),
        hiddenCount: hidden.length,
        hiddenUrgent: expanded ? 0 : hidden.filter((t) => urgencyRank(t) <= 2).length,
    };
}

/** 카드의 업무 내용 — 「간단히」는 남은 줄 앞부분만, 펼치면 전부 */
export function cardLines(lines: readonly TaskContentLine[], open: boolean) {
    const rest = lines.filter((l) => !l.done);
    const done = lines.length - rest.length;
    return {
        shown: open ? [...lines] : rest.slice(0, BOARD_SIMPLE_LINES),
        done,
        total: lines.length,
        /** 접었을 때 가려지는 남은 줄 수 */
        more: Math.max(rest.length - BOARD_SIMPLE_LINES, 0),
    };
}

export function projectOptions(tasks: readonly Task[]) {
    return [...new Set(openTasks(tasks).map((t) => t.proj).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ko"));
}
