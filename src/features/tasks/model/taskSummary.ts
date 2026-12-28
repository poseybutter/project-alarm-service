import type { ContentItem, Task } from "@/shared/types";
import { normalizeStatus } from "@/shared/constants";
import { formatWorkload } from "@/shared/utils/utils";

/**
 * 업무 한 건의 화면 요약 — 목록 카드(홈·업무 화면)가 같은 규칙을 쓰도록 순수 함수로 둔다.
 * 오늘 날짜를 인자로 받아 시간에 의존하지 않는다.
 */

/** 마감 강조 기준 — 마감까지 이 일수 이하이면 강조 (지난 마감 포함) */
export const TASK_DUE_ALERT_DAYS = 7;

export type TaskDue =
    | { kind: "none" }
    | { kind: "range" | "deadline"; text: string; daysLeft: number; alert: boolean };

export type TaskContentLine = { text: string; status: string | null; done: boolean };

export type TaskSummary = {
    id: number;
    title: string;
    type: string | null;
    status: string;
    starred: boolean;
    urgent: boolean;
    /** 지연·보류 상태 */
    delayed: boolean;
    /** 이번주 리포트 포함 */
    plan: boolean;
    issue: string | null;
    workload: string | null;
    due: TaskDue;
    lines: TaskContentLine[];
};

function parseYmd(iso: string) {
    const [y, m, d] = iso.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
}

/** today 에서 target 까지 남은 일수 (지났으면 음수) */
export function daysUntil(today: string, target: string) {
    return Math.round((parseYmd(target) - parseYmd(today)) / 86_400_000);
}

/** 「D-3」 · 「D-day」 · 「D+2」 */
export function ddayLabel(daysLeft: number) {
    if (daysLeft === 0) return "D-day";
    return daysLeft > 0 ? `D-${daysLeft}` : `D+${Math.abs(daysLeft)}`;
}

/** 「12/01」 */
function monthDay(iso: string) {
    return iso.slice(5).replace("-", "/");
}

export function taskDue(task: Pick<Task, "start_date" | "end_date">, today: string): TaskDue {
    if (!task.end_date) return { kind: "none" };
    const daysLeft = daysUntil(today, task.end_date);
    const alert = daysLeft <= TASK_DUE_ALERT_DAYS;
    const period = task.start_date ? `${monthDay(task.start_date)} ~ ${monthDay(task.end_date)}` : `~${monthDay(task.end_date)}`;
    return {
        kind: task.start_date ? "range" : "deadline",
        text: `${period} · ${ddayLabel(daysLeft)}`,
        daysLeft,
        alert,
    };
}

/** 업무 내용 줄 — 항목형(content_items)이 있으면 그것, 없으면 본문을 줄 단위로 */
export function taskContentLines(task: Pick<Task, "content" | "content_items">): TaskContentLine[] {
    const items = (task.content_items ?? []) as ContentItem[];
    if (items.length > 0) {
        return items
            .filter((item) => item.text.trim())
            .map((item) => ({ text: item.text, status: item.status ?? null, done: item.status === "완료" }));
    }
    return (task.content ?? "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((text) => ({ text, status: null, done: false }));
}

export function summarizeTask(task: Task, today: string): TaskSummary {
    return {
        id: task.id,
        title: task.proj,
        type: task.type || null,
        status: task.status,
        starred: Boolean(task.is_starred),
        urgent: task.priority === "긴급",
        delayed: normalizeStatus(task.status) === "지연/보류",
        plan: Boolean(task.is_plan),
        issue: task.issue || null,
        workload: task.workload > 0 ? formatWorkload(task.workload) : null,
        due: taskDue(task, today),
        lines: taskContentLines(task),
    };
}
