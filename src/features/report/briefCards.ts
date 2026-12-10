import type { Task } from "@/shared/types";
import { normalizeStatus } from "@/shared/constants";
import { taskWorkRange } from "@/features/tasks/weeklyWorkload";

/**
 * 주간 리포트 업무 카드 규칙 — 리포트 화면(src/app/report)과 노션 임베드(src/app/embed/report)가 같이 쓴다.
 * 브라우저·서버 어디서나 돌도록 DOM 에 기대지 않는다.
 */

/** 카드 규칙에 필요한 업무 컬럼 */
export type BriefTask = Pick<
    Task,
    | "id"
    | "member"
    | "type"
    | "proj"
    | "content"
    | "content_items"
    | "status"
    | "issue"
    | "is_plan"
    | "is_starred"
    | "start_date"
    | "end_date"
    | "work_start"
    | "work_end"
>;

/** 상태별 주간 브리핑 아코디언 정의 (status → briefings 컬럼) */
type StatusBriefCol =
    | "in_progress"
    | "waiting"
    | "not_started"
    | "delayed"
    | "done";
export const STATUS_BRIEF_GROUPS: {
    key: string;
    emoji: string;
    col: StatusBriefCol;
}[] = [
    { key: "진행중", emoji: "🔵", col: "in_progress" },
    { key: "시작 전", emoji: "⚪", col: "not_started" },
    { key: "대기", emoji: "🟡", col: "waiting" },
    { key: "지연/보류", emoji: "🔴", col: "delayed" },
    { key: "완료", emoji: "✅", col: "done" },
];

/** 구분(업무 유형)별 카드 정렬 순서 (목록에 없는 타입은 "기타"로 묶어 맨 뒤) */
export const TYPE_SORT_ORDER = [
    "프로젝트",
    "유지보수",
    "접근성",
    "고도화",
    "업무지원",
];

/** 카드 헤더 [타입] 인라인 텍스트 색상 (타입별) */
// 업무(tasks) 페이지 TYPE_COLORS와 동일 팔레트로 통일 (text 색만 사용)
export const TYPE_TEXT_COLOR: Record<string, string> = {
    프로젝트: "text-violet-700",
    유지보수: "text-red-700",
    고도화: "text-green-700",
    접근성: "text-sky-700",
    업무지원: "text-blue-700",
};

/** 카드 묶음용 구분 — TYPE_SORT_ORDER 밖이면 "기타" */
export function briefTypeOf(t: Pick<Task, "type">): string {
    return TYPE_SORT_ORDER.includes(t.type ?? "") ? (t.type as string) : "기타";
}

/**
 * 주간 리포트 기간 [from, to] (YYYY-MM-DD) 에 보이는 업무.
 * 실제 작업 범위(db/V84 work_start·work_end)가 기간과 겹치는 업무 + 미완료 계획 업무(기간과 무관).
 * 서버 조회 조건(.or)도 같은 규칙이다 — ReportPage loadTasks, 임베드 loadEmbedReport.
 */
export function isWeeklyReportTask(
    t: Pick<Task, "is_plan" | "status" | "start_date" | "end_date" | "work_start" | "work_end">,
    from: string,
    to: string,
): boolean {
    if (t.is_plan && t.status !== "완료") return true;
    const range = taskWorkRange(t);
    return !!range && range.start <= to && range.end >= from;
}

export function escapeHtml(s: string): string {
    return s
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

/** 이스케이프된 브리핑 조각에서 `**굵게**` → `<strong>` (자동문만 사용) */
export function briefingEscapedToHtmlWithBold(escapedWithBr: string): string {
    return escapedWithBr.replace(/\*\*([\s\S]+?)\*\*/g, "<strong>$1</strong>");
}

/** 카드 한 줄 — item: "⇒ 내용" (+ 세부 업무 상태), issue: 내용이 없을 때의 이슈/비고 "⚠️ 내용" */
export type CardLine =
    | { kind: "item"; text: string; status: string | null }
    | { kind: "issue"; text: string };

/**
 * 카드에 보일 줄 (원문 텍스트, `**굵게**` 표기 포함).
 * 세부 업무(content_items)가 있으면 그 목록, 없으면 content 의 줄. 둘 다 비면 이슈/비고 한 줄.
 */
// 리포트에는 일정(업무 기간·세부 업무 일정)을 쓰지 않는다 — 세부 업무 내용만
export function taskCardLines(t: Pick<Task, "content" | "content_items" | "issue">): CardLine[] {
    // 빈 항목을 먼저 걸러낸 배열을 기준으로 텍스트와 상태를 함께 만든다 (인덱스 어긋남 방지)
    const items = (t.content_items ?? []).filter((ci) => ci.text.trim());
    const lines: CardLine[] = items.length > 0
        ? items.map((ci) => ({ kind: "item", text: ci.text.trim(), status: ci.status ?? null }))
        : (t.content || "")
              .split("\n")
              .map((line) => line.trim())
              .filter(Boolean)
              .map((text) => ({ kind: "item", text, status: null }));
    if (lines.length > 0) return lines;
    // 이슈/비고 (구 형식: ⚠️ {이슈})
    const issue = t.issue ? String(t.issue).trim() : "";
    return issue ? [{ kind: "issue", text: issue }] : [];
}

/** 세부 업무 상태 꼬리표 색 — 진행중·상태 없음은 꼬리표를 달지 않는다 (null) */
export function cardStatusTagColor(status: string | null): string | null {
    if (!status || status === "진행중") return null;
    if (status === "완료") return "#16a34a";
    if (status === "지연/보류") return "#dc2626";
    return "#78716c";
}

/**
 * tasks.content(plain text) → 카드 Tiptap 에디터 초기 HTML.
 * 줄마다 "⇒ 내용", 이슈/비고는 ⇒ 보다 한 단계 안쪽으로 들여쓰기(non-breaking space 2칸).
 * (ProseMirror가 선행 일반 공백은 접으므로   사용)
 */
export function contentToCardHtml(t: Pick<Task, "content" | "content_items" | "issue">): string {
    const out = taskCardLines(t).map((line) => {
        const body = briefingEscapedToHtmlWithBold(escapeHtml(line.text));
        if (line.kind === "issue") return `\u00a0\u00a0⚠️ ${body}`;
        const color = cardStatusTagColor(line.status);
        const statusTag = color && line.status
            ? ` <span style="color:${color};font-size:11px"> — ${escapeHtml(line.status)}</span>`
            : "";
        return `⇒ ${body}${statusTag}`;
    });
    if (!out.length) return "<p></p>";
    return `<p>${out.join("<br>")}</p>`;
}

/** 상태 우선순위 (낮을수록 활성). STATUS_BRIEF_GROUPS 순서 = 진행중 > 시작 전 > 대기 > 지연/보류 > 완료 */
function statusRank(t: Pick<Task, "status">): number {
    const i = STATUS_BRIEF_GROUPS.findIndex(
        (s) => s.key === normalizeStatus(t.status),
    );
    return i === -1 ? STATUS_BRIEF_GROUPS.length : i;
}
const DONE_RANK = STATUS_BRIEF_GROUPS.findIndex((s) => s.key === "완료");

/**
 * 같은 프로젝트 업무를 하나로 묶는다.
 * bucket = 그 프로젝트 업무들 중 가장 활성인 상태(진행중 우선). 모두 완료면 완료.
 * 업무는 활성 → 완료 순으로 정렬. 같은 상태(bucket) 안에서는 ⭐ 핵심 프로젝트를 맨 위로.
 */
export function buildBriefProjects<T extends Pick<Task, "id" | "proj" | "status" | "is_starred" | "type" | "member">>(
    tasks: T[],
) {
    const map = new Map<string, T[]>();
    tasks.forEach((t) => {
        const arr = map.get(t.proj) ?? [];
        arr.push(t);
        map.set(t.proj, arr);
    });
    return [...map.entries()]
        .map(([proj, ts]) => {
            const sorted = [...ts].sort(
                (a, b) => statusRank(a) - statusRank(b) || a.id - b.id,
            );
            return {
                proj,
                tasks: sorted,
                bucket: Math.min(...ts.map(statusRank)),
                starred: ts.some((t) => t.is_starred),
                type: sorted[0]?.type ?? null,
                // 담당자: 중복 제거해 헤더에 한 번만 표기 (업무 등장 순서 유지)
                members: [...new Set(sorted.map((t) => t.member))],
            };
        })
        .sort(
            (a, b) =>
                a.bucket - b.bucket ||
                Number(b.starred) - Number(a.starred) ||
                a.tasks[0].id - b.tasks[0].id,
        );
}
export type BriefProject<T extends Pick<Task, "id" | "proj" | "status" | "is_starred" | "type" | "member"> = Task> =
    ReturnType<typeof buildBriefProjects<T>>[number];

/** 활성 프로젝트 카드 안에서 완료 업무를 "완료"로 표시할지 (프로젝트 전체가 완료면 굳이 표시 안 함) */
export function isDoneTagged(p: { bucket: number }, t: Pick<Task, "status">): boolean {
    return normalizeStatus(t.status) === "완료" && p.bucket !== DONE_RANK;
}

/** 상태 필터 키 — STATUS_BRIEF_GROUPS 의 key (진행중·시작 전·대기·지연/보류·완료) */
export type BriefStatusKey = (typeof STATUS_BRIEF_GROUPS)[number]["key"];

/**
 * 상태 필터 — 고른 상태의 업무만 남긴다 (업무 단위). 아무것도 안 고르면 전체.
 * 프로젝트 묶음(bucket)은 남은 업무로 다시 계산되므로, 「완료」만 고르면 완료 업무만 보인다.
 */
export function filterTasksByStatus<T extends Pick<Task, "status">>(tasks: T[], selected: readonly string[]): T[] {
    if (selected.length === 0) return tasks;
    const keys = new Set(selected);
    return tasks.filter((t) => keys.has(normalizeStatus(t.status)));
}

/** 상태별 업무 수 — 필터 칩 숫자 */
export function countTasksByStatus(tasks: Pick<Task, "status">[]): Record<string, number> {
    const counts: Record<string, number> = Object.fromEntries(STATUS_BRIEF_GROUPS.map((g) => [g.key, 0]));
    for (const t of tasks) {
        const key = normalizeStatus(t.status);
        if (key in counts) counts[key] += 1;
    }
    return counts;
}

/** 진행 요약 — 업무 단위 완료율(반올림 %)과 상태별 수. 목록 밖 상태는 total 에만 들어간다 */
export function summarizeProgress(tasks: Pick<Task, "status">[]) {
    const counts = countTasksByStatus(tasks);
    const total = tasks.length;
    const done = counts["완료"] ?? 0;
    return { total, done, rate: total > 0 ? Math.round((done / total) * 100) : 0, counts };
}

/** 임베드 화면 묶음 기준 — 카테고리별(리포트 화면과 같음) · 담당자별 · 상태별 */
export type BriefSectionView = "type" | "member" | "status";

/** 상태별 칸 제목 색 — 상태 점 색과 같은 계열 */
const STATUS_LABEL_CLASS: Record<string, string> = {
    진행중: "text-blue-700",
    "시작 전": "text-stone-600",
    대기: "text-amber-700",
    "지연/보류": "text-red-700",
    완료: "text-emerald-700",
};

export type BriefSection<T> = {
    key: string;
    label: string;
    labelClass: string;
    tasks: T[];
};

/**
 * 업무를 칸(섹션)으로 나눈다. 빈 칸은 뺀다.
 * - type: TYPE_SORT_ORDER 순서, 목록 밖은 "기타"로 맨 뒤
 * - member: 팀원 순서(memberOrder — 관리자 화면에서 저장한 순서) → 목록에 없는 이름은 뒤에 가나다순.
 *   여러 명이 맡은 프로젝트는 각 담당자 칸에 자기 업무만 들어간다
 * - status: STATUS_BRIEF_GROUPS 순서(진행중 → 완료). 한 프로젝트 업무가 여러 상태면 상태 칸마다 그 업무만 들어간다
 */
export function buildBriefSections<T extends Pick<Task, "type" | "member" | "status">>(
    tasks: T[],
    view: BriefSectionView,
    memberOrder: readonly string[] = [],
): BriefSection<T>[] {
    if (view === "status") {
        return STATUS_BRIEF_GROUPS.map((g) => ({
            key: `status:${g.key}`,
            label: g.key,
            labelClass: STATUS_LABEL_CLASS[g.key] ?? "text-stone-600",
            tasks: tasks.filter((t) => normalizeStatus(t.status) === g.key),
        })).filter((s) => s.tasks.length > 0);
    }
    if (view === "member") {
        const rank = new Map(memberOrder.map((name, i) => [name, i]));
        const members = [...new Set(tasks.map((t) => t.member))].sort((a, b) => {
            const ra = rank.get(a);
            const rb = rank.get(b);
            if (ra !== undefined && rb !== undefined) return ra - rb;
            if (ra !== undefined) return -1;
            if (rb !== undefined) return 1;
            return a.localeCompare(b, "ko");
        });
        return members.map((m) => ({
            key: `member:${m}`,
            label: `@${m}`,
            labelClass: "text-stone-700",
            tasks: tasks.filter((t) => t.member === m),
        }));
    }
    return [...TYPE_SORT_ORDER, "기타"]
        .map((type) => ({
            key: `type:${type}`,
            label: type,
            labelClass: TYPE_TEXT_COLOR[type] ?? "text-stone-600",
            tasks: tasks.filter((t) => briefTypeOf(t) === type),
        }))
        .filter((s) => s.tasks.length > 0);
}
