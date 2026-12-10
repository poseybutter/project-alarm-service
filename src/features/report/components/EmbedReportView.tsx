"use client";

import { useState, type ReactNode } from "react";
import { normalizeStatus } from "@/shared/constants";
import {
    STATUS_BRIEF_GROUPS,
    buildBriefProjects,
    buildBriefSections,
    cardStatusTagColor,
    filterTasksByStatus,
    isDoneTagged,
    summarizeProgress,
    taskCardLines,
    type BriefProject,
    type BriefSection,
    type BriefSectionView,
    type BriefTask,
    type CardLine,
} from "@/features/report/briefCards";
import {
    PROJECT_BADGE_LABEL,
    lineStyleKey,
    projectStyleKey,
    type EmbedStyles,
} from "@/features/report/embedStyles";
import ProgressOverview, { SectionProgress } from "./ProgressOverview";
import { STATUS_DOT_COLOR } from "./StatusFilterChips";

/**
 * 노션 임베드 업무 카드 화면 (docs/adr/리포트-노션-임베드.md)
 * - 맨 위 진행 요약(완료율·상태 비율·상태 카드)으로 진행 상황을 먼저 보여 주고, 상태 카드가 곧 필터다
 * - 카테고리별·담당자별 전환과 상태 필터는 브라우저 안에서만 한다 (요청·레이트리밋 없음)
 * - iframe 폭(노션 블록 폭)이 넓으면 칸을 나란히, 좁으면 한 줄로 떨어뜨린다
 * - 줄은 React 요소로 그린다 — HTML 문자열을 넣지 않는다. 꾸밈(db/V92)의 이모지·배지도 텍스트로만 넣는다
 * - 접기로 꾸민 칸·프로젝트는 <details> 로 접어 둔다 (스크립트 없이 노션 iframe 에서 열고 닫힘)
 * - edit 를 주면 임베드 편집기 미리보기 — 항목을 눌러 고른다. 토글한 항목은 편집기에서도 접혀 보인다
 */

const VIEWS: { key: BriefSectionView; label: string }[] = [
    { key: "type", label: "카테고리별" },
    { key: "member", label: "담당자별" },
    { key: "status", label: "상태별" },
];

/** 구분 배지 — 연한 면 + 진한 글자 */
const TYPE_BADGE: Record<string, string> = {
    프로젝트: "bg-violet-50 text-violet-700",
    유지보수: "bg-red-50 text-red-700",
    고도화: "bg-green-50 text-green-700",
    접근성: "bg-sky-50 text-sky-700",
    업무지원: "bg-blue-50 text-blue-700",
};

/** 꾸밈 배지 — 구분 배지보다 눈에 띄게 진한 면 */
const PROJECT_BADGE_CLASS = { new: "bg-blue-600 text-white", update: "bg-gray-900 text-white" } as const;

export type StyleTarget =
    | { kind: "project"; key: string; label: string }
    | { kind: "line"; key: string; label: string }
    | { kind: "section"; key: string; label: string };

export type EmbedEditMode = {
    selectedKey: string | null;
    onSelect: (target: StyleTarget) => void;
};

type BriefTaskProject = BriefProject<BriefTask>;

export function EmbedReportView({
    tasks,
    styles = {},
    edit,
}: {
    tasks: BriefTask[];
    styles?: EmbedStyles;
    edit?: EmbedEditMode;
}) {
    const [view, setView] = useState<BriefSectionView>("type");
    const [statuses, setStatuses] = useState<string[]>([]);
    const filtered = filterTasksByStatus(tasks, statuses);
    const sections = buildBriefSections(filtered, view);

    return (
        <div className="space-y-4">
            <ProgressOverview progress={summarizeProgress(tasks)} selected={statuses} onChange={setStatuses} />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                <div className="inline-flex rounded-xl bg-gray-100 p-1" role="group" aria-label="보기 기준">
                    {VIEWS.map((v) => (
                        <button
                            key={v.key}
                            type="button"
                            aria-pressed={view === v.key}
                            onClick={() => setView(v.key)}
                            className={`h-8 rounded-lg px-4 text-[15px] font-semibold transition-all ${
                                view === v.key ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-800"
                            }`}
                        >
                            {v.label}
                        </button>
                    ))}
                </div>
            </div>

            {sections.length === 0 ? (
                <p className="rounded-2xl bg-gray-50 py-12 text-center text-[15px] text-gray-400">고른 상태의 업무가 없어요</p>
            ) : (
                <div className="grid items-start gap-4 md:grid-cols-2">
                    {sections.map((section) => (
                        <Section
                            key={section.key}
                            section={section}
                            styles={styles}
                            edit={edit}
                            byStatus={view === "status"}
                            showProgress={statuses.length === 0 && view !== "status"}
                        />
                    ))}
                </div>
            )}
        </div>
    );
}

function Section({
    section,
    styles,
    edit,
    byStatus,
    showProgress,
}: {
    section: BriefSection<BriefTask>;
    styles: EmbedStyles;
    edit?: EmbedEditMode;
    /** 상태별 칸 — 칸이 곧 상태라 안쪽 상태 묶음 없이 프로젝트만 나열 */
    byStatus: boolean;
    showProgress: boolean;
}) {
    const folded = Boolean(styles.sections?.[section.key]?.toggle);
    // 편집기에서 토글한 칸을 열어 보는 상태 (저장하지 않는다)
    const [peek, setPeek] = useState(false);
    const header = (
        <>
            {folded && !edit && <FoldIcon />}
            <span className="text-[17px] font-bold text-gray-900">{section.label}</span>
            <span className="text-[15px] font-semibold tabular-nums text-gray-400">{section.tasks.length}</span>
            {/* 필터 중에는 칸 완료율이 고른 상태 기준이라 헷갈려 숨긴다 */}
            {showProgress && <SectionProgress progress={summarizeProgress(section.tasks)} />}
        </>
    );
    const projects = buildBriefProjects(section.tasks);
    const body = byStatus ? (
        <div className="space-y-2">
            {projects.map((p) => (
                <ProjectCard key={p.proj} project={p} styles={styles} edit={edit} />
            ))}
        </div>
    ) : (
        <StatusGroups projects={projects} styles={styles} edit={edit} />
    );

    if (edit) {
        return (
            <section className="rounded-2xl bg-gray-50 p-2">
                <h2 className="flex items-center gap-1">
                    {folded && <PreviewFold open={peek} onToggle={() => setPeek((v) => !v)} label={section.label} />}
                    <Selectable
                        edit={edit}
                        target={{ kind: "section", key: section.key, label: `칸 · ${section.label}` }}
                        className="flex min-w-0 flex-1 items-center gap-2 rounded-xl px-3 pb-2 pt-3 text-left"
                    >
                        {header}
                    </Selectable>
                </h2>
                {(!folded || peek) && body}
            </section>
        );
    }
    if (folded) {
        return (
            <details className="group rounded-2xl bg-gray-50 p-2">
                <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-3 [&::-webkit-details-marker]:hidden">
                    {header}
                </summary>
                {body}
            </details>
        );
    }
    return (
        <section className="rounded-2xl bg-gray-50 p-2">
            <h2 className="flex items-center gap-2 px-3 pb-2 pt-3">{header}</h2>
            {body}
        </section>
    );
}

/** 상태 → 프로젝트 (리포트 화면 카드와 같은 묶음·순서) */
function StatusGroups({ projects, styles, edit }: { projects: BriefTaskProject[]; styles: EmbedStyles; edit?: EmbedEditMode }) {
    return (
        <div className="space-y-3">
            {STATUS_BRIEF_GROUPS.map((g, r) => {
                const projs = projects.filter((p) => p.bucket === r);
                if (!projs.length) return null;
                return (
                    <div key={g.key}>
                        <div className="flex items-center gap-2 px-3 pb-2 pt-1">
                            <span className={`h-2 w-2 rounded-full ${STATUS_DOT_COLOR[g.key] ?? "bg-gray-300"}`} aria-hidden />
                            <span className="text-sm font-semibold text-gray-600">{g.key}</span>
                            <span className="text-sm tabular-nums text-gray-400">{projs.length}</span>
                        </div>
                        <div className="space-y-2">
                            {projs.map((p) => (
                                <ProjectCard key={p.proj} project={p} styles={styles} edit={edit} />
                            ))}
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

function ProjectCard({ project: p, styles, edit }: { project: BriefTaskProject; styles: EmbedStyles; edit?: EmbedEditMode }) {
    const key = projectStyleKey(p);
    const style = styles.projects?.[key] ?? {};
    const folded = Boolean(style.toggle);
    // 편집기에서 토글한 프로젝트를 열어 보는 상태 (저장하지 않는다)
    const [peek, setPeek] = useState(false);

    // 배지 → ⭐(핵심) → 꾸밈 이모지 → 프로젝트명 → @담당자를 한 줄에. 이름은 기본 보통 굵기, 팀장이 굵게로 꾸민다
    const header = (
        <>
            <div className="flex flex-wrap items-center gap-1.5">
                {folded && !edit && <FoldIcon />}
                {style.badge && (
                    <span className={`rounded-md px-1.5 py-0.5 text-xs font-bold ${PROJECT_BADGE_CLASS[style.badge]}`}>
                        {PROJECT_BADGE_LABEL[style.badge]}
                    </span>
                )}
                {p.type && (
                    <span className={`rounded-md px-1.5 py-0.5 text-xs font-semibold ${TYPE_BADGE[p.type] ?? "bg-gray-100 text-gray-600"}`}>
                        {p.type}
                    </span>
                )}
                <h3 className={`text-base leading-snug text-gray-900 ${style.bold ? "font-bold" : "font-medium"}`}>
                    {p.starred && (
                        <span className="mr-1" role="img" aria-label="핵심 프로젝트">
                            ⭐
                        </span>
                    )}
                    {style.emoji && <span className="mr-1">{style.emoji}</span>}
                    {p.proj}
                </h3>
                {p.members.length > 0 && (
                    <span className="text-[13px] font-medium text-gray-500">{p.members.map((m) => `@${m}`).join(" ")}</span>
                )}
            </div>
        </>
    );

    const extra = style.extra ?? [];
    const lines = (
        <div className="mt-2.5 space-y-2">
            {p.tasks.map((t) => {
                // 임베드에서는 숨긴 줄을 빼고, 편집기에서는 흐리게 남겨 다시 켤 수 있게 한다
                const cardLines = taskCardLines(t).filter(
                    (line) => edit || !styles.lines?.[lineStyleKey(t.id, line)]?.hidden,
                );
                const taskDone = normalizeStatus(t.status) === "완료";
                return (
                    <div key={t.id} className="space-y-1">
                        {isDoneTagged(p, t) && (
                            <span className="inline-block rounded-md bg-emerald-50 px-1.5 py-0.5 text-xs font-semibold text-emerald-700">
                                완료
                            </span>
                        )}
                        {cardLines.length > 0 && (
                            <ul className="space-y-1">
                                {cardLines.map((line, i) => (
                                    <CardLineItem key={i} taskId={t.id} taskDone={taskDone} line={line} styles={styles} edit={edit} />
                                ))}
                            </ul>
                        )}
                    </div>
                );
            })}
            {extra.length > 0 && (
                <ul className="space-y-1" aria-label="직접 추가한 줄">
                    {extra.map((line, i) => (
                        <li key={i} className={`flex gap-2 text-[15px] leading-relaxed text-gray-700 ${line.bold ? "font-semibold text-gray-900" : ""}`}>
                            <span className="mt-[0.6em] h-1 w-1 shrink-0 rounded-full bg-gray-400" aria-hidden />
                            <span className="min-w-0">
                                <BoldText text={line.text} />
                            </span>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );

    const cardClass = "rounded-xl bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]";
    if (edit) {
        return (
            <article className={cardClass}>
                <div className="-mx-2 -mt-1.5 flex items-start gap-1">
                    {folded && <PreviewFold open={peek} onToggle={() => setPeek((v) => !v)} label={p.proj} />}
                    <Selectable edit={edit} target={{ kind: "project", key, label: p.proj }} className="block min-w-0 flex-1 rounded-lg px-2 pb-1 pt-1.5 text-left">
                        {header}
                    </Selectable>
                </div>
                {/* 토글을 켜면 노션처럼 업무 목록이 접힌다 — ▸ 로 열어 보며 줄을 고칠 수 있다 */}
                {(!folded || peek) && lines}
            </article>
        );
    }
    if (folded) {
        return (
            <details className={`group ${cardClass}`}>
                <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">{header}</summary>
                {lines}
            </details>
        );
    }
    return (
        <article className={cardClass}>
            {header}
            {lines}
        </article>
    );
}

/**
 * 리포트 카드 줄 — 업무 줄은 점(꾸밈 이모지가 있으면 이모지), 이슈 줄은 연한 주황 면.
 * 완료된 업무·세부 항목은 가운데 취소선. 꾸밈 text 가 있으면 그 글자로 보인다 (업무 원본은 그대로)
 */
function CardLineItem({
    taskId,
    taskDone,
    line,
    styles,
    edit,
}: {
    taskId: number;
    taskDone: boolean;
    line: CardLine;
    styles: EmbedStyles;
    edit?: EmbedEditMode;
}) {
    const key = lineStyleKey(taskId, line);
    const style = styles.lines?.[key] ?? {};
    const text = style.text ?? line.text;
    // 숨긴 줄은 편집기에만 흐리게 보인다 (임베드에서는 부모가 뺀다)
    const boldClass = `${style.bold ? "font-semibold text-gray-900" : ""} ${style.hidden ? "opacity-35" : ""}`;

    let content: ReactNode;
    if (line.kind === "issue") {
        content = (
            <span className={`block rounded-lg bg-orange-50 px-2.5 py-1.5 text-[15px] leading-relaxed text-orange-800 ${boldClass}`}>
                {style.emoji ? <span className="mr-1">{style.emoji}</span> : <span className="mr-1 font-semibold">이슈</span>}
                <BoldText text={text} />
                {edit && style.hidden && <HiddenChip />}
            </span>
        );
    } else {
        const color = cardStatusTagColor(line.status);
        const done = taskDone || line.status === "완료";
        content = (
            <span className={`flex gap-2 text-[15px] leading-relaxed text-gray-700 ${boldClass}`}>
                {style.emoji ? (
                    <span className="shrink-0">{style.emoji}</span>
                ) : (
                    <span className="mt-[0.6em] h-1 w-1 shrink-0 rounded-full bg-gray-400" aria-hidden />
                )}
                <span className="min-w-0">
                    <span className={done ? "text-gray-400 line-through decoration-gray-400" : ""}>
                        <BoldText text={text} />
                    </span>
                    {edit && style.hidden && <HiddenChip />}
                    {color && (
                        <span className="ml-1.5 whitespace-nowrap text-[13px] font-medium" style={{ color }}>
                            {line.status}
                        </span>
                    )}
                </span>
            </span>
        );
    }

    if (!edit) return <li>{content}</li>;
    return (
        <li>
            <Selectable edit={edit} target={{ kind: "line", key, label: line.text }} className="-mx-1.5 block w-[calc(100%+0.75rem)] rounded-lg px-1.5 py-0.5 text-left">
                {content}
            </Selectable>
        </li>
    );
}

/** 편집기에서 누를 수 있는 영역 — 고른 항목은 진한 테두리 */
function Selectable({
    edit,
    target,
    className,
    children,
}: {
    edit: EmbedEditMode;
    target: StyleTarget;
    className: string;
    children: ReactNode;
}) {
    const selected = edit.selectedKey === `${target.kind}:${target.key}`;
    return (
        <button
            type="button"
            aria-pressed={selected}
            onClick={() => edit.onSelect(target)}
            className={`${className} outline-none transition-shadow ${
                selected ? "ring-2 ring-blue-500" : "hover:ring-2 hover:ring-blue-200 focus-visible:ring-2 focus-visible:ring-blue-300"
            }`}
        >
            {children}
        </button>
    );
}

/** 편집기 미리보기에서 토글한 항목을 열고 닫는 버튼 — 저장되는 값(토글 켜짐)과는 따로 */
function PreviewFold({ open, onToggle, label }: { open: boolean; onToggle: () => void; label: string }) {
    return (
        <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-label={`${label} ${open ? "접기" : "펼치기"}`}
            className="mt-1.5 grid h-7 w-7 shrink-0 place-items-center rounded-md text-gray-500 hover:bg-gray-100"
        >
            <span className={`transition-transform ${open ? "rotate-90" : ""}`} aria-hidden>
                ▸
            </span>
        </button>
    );
}

function HiddenChip() {
    return <span className="ml-1.5 whitespace-nowrap rounded bg-gray-200 px-1 text-xs font-semibold text-gray-600 no-underline">숨김</span>;
}

function FoldIcon() {
    return (
        <span className="text-gray-400 transition-transform group-open:rotate-90" aria-hidden>
            ▸
        </span>
    );
}

/** `**굵게**` 표기만 살린다 */
function BoldText({ text }: { text: string }) {
    return text
        .split(/\*\*([\s\S]+?)\*\*/g)
        .map((part, i) => (i % 2 === 1 ? <strong key={i} className="font-semibold text-gray-900">{part}</strong> : part));
}
