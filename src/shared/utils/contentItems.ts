import type { ContentItem, Task } from "@/shared/types";

/** Task에서 ContentItem 배열을 추출한다. content_items가 없으면 기존 content+workload에서 변환. */
export function getContentItems(
    task: Pick<Task, "content" | "workload" | "content_items">,
): ContentItem[] {
    if (task.content_items && task.content_items.length > 0) {
        return task.content_items;
    }
    const lines = (task.content || "").split("\n").filter((l) => l.trim());
    if (lines.length === 0) return [{ text: "", workload: task.workload || 0 }];
    return lines.map((text, i) => ({
        text,
        workload: i === 0 ? task.workload || 0 : 0,
    }));
}

/** ContentItem 배열 → Supabase 저장 페이로드 */
export function contentItemsPayload(items: ContentItem[]) {
    return {
        content_items: items,
        content: items.map((item) => item.text).join("\n"),
        workload: items.reduce((sum, item) => sum + (item.workload || 0), 0),
    };
}

/** 세부 업무 작업 기간의 가장 이른 시작 ~ 가장 늦은 끝 (YYYY-MM-DD). 한쪽만 있으면 그 날, 작업 기간이 하나도 없으면 null */
export function contentItemsWorkRange(items: ContentItem[]) {
    let start: string | null = null;
    let end: string | null = null;
    for (const item of items) {
        const a = item.start_date || item.end_date;
        const b = item.end_date || item.start_date;
        if (!a || !b) continue;
        const [s, e] = a <= b ? [a, b] : [b, a];
        if (!start || s < start) start = s;
        if (!end || e > end) end = e;
    }
    return start && end ? { start, end } : null;
}

/**
 * 세부 업무를 바꿨을 때 업무 기간에 채울 범위 (로컬 자정 Date).
 * 작업 기간 범위가 바뀐 경우에만 돌려준다 — 업무 기간을 직접 고치면 다음 작업 기간 변경 전까지 그 값을 유지한다.
 * 작업 기간을 모두 지우면 업무 기간은 그대로 둔다 (null).
 */
export function taskPeriodFromWorkRange(prev: ContentItem[], next: ContentItem[]) {
    const before = contentItemsWorkRange(prev);
    const after = contentItemsWorkRange(next);
    if (!after || (before && before.start === after.start && before.end === after.end)) return null;
    return { from: new Date(`${after.start}T00:00:00`), to: new Date(`${after.end}T00:00:00`) };
}
