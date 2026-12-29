import type { ContentItem, Project, Task } from "@/shared/types";
import { contentItemsPayload, contentItemsWorkRange, getContentItems } from "@/shared/utils/contentItems";

/**
 * 업무 수정·추가 폼 — 순수 함수. 업무 → 폼 값, 검증, 저장 내용, 프로젝트 목록, 업무 내용 줄 조작.
 * 화면(TaskEditor)은 폼 상태만 들고, 규칙은 모두 여기서 정한다. 기존 TaskEditModal 과 같은 규칙.
 */

export type TaskFormValues = {
    /** 담당자 — 새 업무에서만 고른다. 수정 저장에는 넣지 않는다 */
    member: string;
    type: string;
    proj: string;
    status: string;
    priority: string;
    /** 입력란은 없지만 저장할 때 그대로 유지한다 */
    issue: string;
    items: ContentItem[];
    /** 기간 (YYYY-MM-DD). 하루만 고르면 end 가 비고, 저장할 때 start 를 마감일로 쓴다 */
    start: string | null;
    end: string | null;
    /** 이번주 리포트 포함 */
    isPlan: boolean;
    /** 중요 프로젝트 */
    isStarred: boolean;
    showOnTeamCalendar: boolean;
};

export type TaskFormField = "member" | "type" | "proj" | "period";

/** 오류 문구 키 — 문구는 taskEditorCopy */
export type TaskFormErrorCode = "memberRequired" | "typeRequired" | "projectRequired" | "periodRequired" | "periodOrder" | "calendarNeedsPeriod";

export const EMPTY_ITEM: ContentItem = { text: "", workload: 0 };

export function taskToForm(task: Task): TaskFormValues {
    return {
        member: task.member || "",
        type: task.type || "",
        proj: task.proj || "",
        status: task.status || "대기",
        priority: task.priority || "",
        issue: task.issue || "",
        items: getContentItems(task),
        start: task.start_date || null,
        end: task.end_date || null,
        isPlan: task.is_plan ?? false,
        isStarred: task.is_starred ?? false,
        showOnTeamCalendar: task.show_on_team_calendar ?? false,
    };
}

/** 새 업무의 처음 값 — 팀 캘린더 표시는 켠 채로 시작한다 (입력란은 보이지 않는다) */
export function newTaskForm(member: string): TaskFormValues {
    return {
        member,
        type: "",
        proj: "",
        status: "대기",
        priority: "",
        issue: "",
        items: [{ ...EMPTY_ITEM }],
        start: null,
        end: null,
        isPlan: false,
        isStarred: false,
        showOnTeamCalendar: true,
    };
}

export function hasPeriod(form: Pick<TaskFormValues, "start" | "end">) {
    return Boolean(form.start || form.end);
}

/** 검증 — 통과하면 빈 객체. 프로젝트는 지금 팀 목록에 있어야 하고, 업무 캘린더 등록을 위해 기간이 필요하다 */
export type TaskFormErrors = Partial<Record<TaskFormField, TaskFormErrorCode>>;

export function validateTaskForm(form: TaskFormValues, projects: readonly Project[], { creating = false } = {}): TaskFormErrors {
    const errors: TaskFormErrors = {};
    // 새 업무는 담당자·구분도 필수 (수정은 기존 값을 그대로 둘 수 있다)
    if (creating && !form.member) errors.member = "memberRequired";
    if (creating && !form.type) errors.type = "typeRequired";
    if (!findProject(projects, form.proj)) errors.proj = "projectRequired";
    if (!hasPeriod(form)) errors.period = "periodRequired";
    else if (form.start && form.end && form.start > form.end) errors.period = "periodOrder";
    return errors;
}

/** 팀 캘린더 표시를 켤 수 있는지 — 기간이 있어야 일정을 만들 수 있다 */
export function canEnableTeamCalendar(form: Pick<TaskFormValues, "start" | "end">) {
    return hasPeriod(form);
}

/** 이름으로 프로젝트 — 보관된 프로젝트도 찾는다 (이미 보관 프로젝트에 묶인 업무도 저장할 수 있게, 기존과 같다) */
export function findProject(projects: readonly Project[], name: string) {
    return projects.find((p) => p.name === name) ?? null;
}

/** 업무 수정 저장 내용 (tasks UPDATE). 상태는 점수 때문에 RPC 로 따로 바꾼다 */
export function formToUpdate(form: TaskFormValues, projectId: number) {
    return {
        type: form.type,
        proj: form.proj,
        project_id: projectId,
        ...contentItemsPayload(form.items),
        priority: form.priority || null,
        start_date: form.start,
        // 하루만 고르면 시작일을 마감일로 쓴다 (기존 수정 창과 같다)
        end_date: form.end ?? form.start,
        issue: form.issue || null,
        is_plan: form.isPlan,
        is_starred: form.isStarred,
        show_on_team_calendar: form.showOnTeamCalendar,
    };
}

/** 새 업무 저장 내용 (tasks INSERT) — 상태는 「대기」로 시작한다 */
export function formToInsert(form: TaskFormValues, projectId: number, owner: { teamId: string; playerId: number | null }) {
    return { ...formToUpdate(form, projectId), member: form.member, player_id: owner.playerId, status: "대기", team_id: owner.teamId };
}

export type ProjectScope = "mine" | "all";

/** 고를 수 있는 프로젝트 — 보관 제외, 이름순. 「내 프로젝트」는 담당자(업무 주인)가 구성원·담당인 것 */
export function projectChoices(projects: readonly Project[], scope: ProjectScope, member: string): string[] {
    return projects
        .filter((p) => !p.is_archived)
        .filter((p) => scope === "all" || (member !== "" && ((p.members ?? []).includes(member) || p.member === member)))
        .map((p) => p.name)
        .sort((a, b) => a.localeCompare(b, "ko"));
}

/** 검색어에 맞는 프로젝트 — 공백 무시, 대소문자 무시, 부분 일치 */
export function filterChoices(choices: readonly string[], query: string) {
    const q = query.replace(/\s+/g, "").toLowerCase();
    if (!q) return [...choices];
    return choices.filter((name) => name.replace(/\s+/g, "").toLowerCase().includes(q));
}

// ── 업무 내용 줄 ────────────────────────────────────────────────

export function addItem(items: readonly ContentItem[]): ContentItem[] {
    return [...items, { ...EMPTY_ITEM }];
}

/** 줄을 지운다. 마지막 한 줄은 비운 줄로 남긴다 */
export function removeItem(items: readonly ContentItem[], index: number): ContentItem[] {
    const next = items.filter((_, i) => i !== index);
    return next.length > 0 ? next : [{ ...EMPTY_ITEM }];
}

export function moveItem(items: readonly ContentItem[], from: number, to: number): ContentItem[] {
    if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return [...items];
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    return next;
}

export function updateItem(items: readonly ContentItem[], index: number, patch: Partial<ContentItem>): ContentItem[] {
    return items.map((item, i) => {
        if (i !== index) return item;
        const merged = { ...item, ...patch };
        // 상태를 지우면 키를 없앤다 (저장 형식 유지)
        if (patch.status === undefined && "status" in patch) delete merged.status;
        return merged;
    });
}

/** 공수(분) ↔ 시간·분 */
export function splitMinutes(total: number) {
    const safe = Math.max(0, Math.round(total || 0));
    return { hours: Math.floor(safe / 60), minutes: safe % 60 };
}

export function joinMinutes(hours: number, minutes: number) {
    return Math.max(0, Math.round(hours || 0)) * 60 + Math.max(0, Math.round(minutes || 0));
}

/**
 * 업무 내용이 바뀌었을 때 폼에 반영 — 작업 기간 범위가 달라지면 기간을 그 범위로 채운다 (직접 고친 기간은 다음 변화 전까지 유지).
 */
export function applyItemsChange(form: TaskFormValues, nextItems: ContentItem[]): TaskFormValues {
    const before = contentItemsWorkRange(form.items);
    const after = contentItemsWorkRange(nextItems);
    const changed = after && !(before && before.start === after.start && before.end === after.end);
    return changed ? { ...form, items: nextItems, start: after.start, end: after.end } : { ...form, items: nextItems };
}
