"use client";

import { createContext, memo, useContext, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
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
    END_ANCHOR,
    EXTRA_LINES_MAX,
    PROJECT_BADGE_LABEL,
    arrangeExtraLines,
    extraAnchor,
    lineStyleKey,
    newExtraLineId,
    projectStyleKey,
    setStyleEntry,
    textToRuns,
    visibleRuns,
    type EmbedStyles,
    type ExtraLine,
    type LineStyle,
    type ProjectBadge,
    type ProjectStyle,
    type TextRun,
} from "@/features/report/embedStyles";
import { BlockMenu, EmojiPicker, MenuAction, MenuRow, Segmented, Switch } from "./EmbedBlockMenu";
import EmbedLineEditor from "./EmbedLineEditor";
import ProgressOverview, { SectionProgress } from "./ProgressOverview";
import { STATUS_DOT_COLOR } from "./StatusFilterChips";

/**
 * 노션 임베드 업무 카드 화면 (docs/adr/리포트-노션-임베드.md)
 * - 맨 위 상태별 업무 막대 — 색 조각을 누르면 툴팁, 툴팁에서 그 상태만 본다
 * - 카테고리별·담당자별·상태별 전환과 상태 필터는 브라우저 안에서만 한다 (요청·레이트리밋 없음)
 * - iframe 폭(노션 블록 폭)이 넓으면 칸을 나란히, 좁으면 한 줄로 떨어뜨린다
 * - 줄은 React 요소로 그린다 — HTML 문자열을 넣지 않는다. 꾸밈(db/V92)의 글자 조각·이모지·배지도 텍스트로만 넣는다
 * - 토글한 칸·프로젝트는 <details> 로 접어 둔다 (스크립트 없이 노션 iframe 에서 열고 닫힘)
 * - edit 를 주면 임베드 편집기 미리보기 — 줄을 누르면 그 자리에서 고치고(드래그 툴바·단축키), 왼쪽 ⋮⋮ 메뉴로 줄 설정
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

export type EmbedEditMode = {
    /** 꾸밈 바꾸기 — 편집기가 들고 있는 상태를 함수로 갱신 */
    update: (fn: (styles: EmbedStyles) => EmbedStyles) => void;
};

/**
 * 편집 화면 상태 — 지금 고치는 줄(active: 업무 줄 키 또는 x:<추가 줄 id>)과 열린 ⋮⋮ 메뉴(menu).
 * React 상태로 두면 바뀔 때마다 미리보기 전체(수백 줄)를 다시 그려 버벅인다.
 * 작은 저장소에 두고 줄마다 "내가 고치는 중인지"만 구독해, 바뀐 줄만 다시 그린다.
 */
type UiState = { active: string | null; menu: string | null };
type UiStore = {
    get: () => UiState;
    set: (patch: Partial<UiState>) => void;
    subscribe: (listener: () => void) => () => void;
};

function createUiStore(): UiStore {
    let state: UiState = { active: null, menu: null };
    const listeners = new Set<() => void>();
    return {
        get: () => state,
        set(patch) {
            state = { ...state, ...patch };
            listeners.forEach((l) => l());
        },
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
    };
}

/** 편집 기능 — 값이 바뀌지 않는 객체라 Context 로 내려도 줄들이 다시 그려지지 않는다 */
type EditState = EmbedEditMode & { ui: UiStore };

const EditContext = createContext<EditState | null>(null);
const useEdit = () => useContext(EditContext);
const IDLE_STORE = createUiStore();

/** 편집 화면 상태 중 필요한 값만 구독 — 선택 결과가 바뀔 때만 다시 그린다 */
function useUi<T>(select: (state: UiState) => T): T {
    const store = useEdit()?.ui ?? IDLE_STORE;
    return useSyncExternalStore(store.subscribe, () => select(store.get()), () => select(store.get()));
}

type BriefTaskProject = BriefProject<BriefTask>;
const NO_ORDER: readonly string[] = [];

export function EmbedReportView({
    tasks,
    memberOrder = NO_ORDER,
    styles = {},
    edit,
}: {
    tasks: BriefTask[];
    /** 담당자별 보기 순서 — 관리자 화면에서 저장한 팀원 순서 */
    memberOrder?: readonly string[];
    styles?: EmbedStyles;
    edit?: EmbedEditMode;
}) {
    const [view, setView] = useState<BriefSectionView>("type");
    const [statuses, setStatuses] = useState<string[]>([]);
    const [ui] = useState(createUiStore);
    // 칸·프로젝트 묶음은 업무·보기·필터가 바뀔 때만 다시 만든다 (꾸밈만 바뀌면 그대로 — 아래 memo 가 이 참조를 쓴다)
    const sections = useMemo(
        () => buildBriefSections(filterTasksByStatus(tasks, statuses), view, memberOrder),
        [tasks, statuses, view, memberOrder],
    );
    const progress = useMemo(() => summarizeProgress(tasks), [tasks]);
    const update = edit?.update;
    const editState = useMemo(() => (update ? { update, ui } : null), [update, ui]);

    const body = (
        <div className="space-y-4">
            <ProgressOverview progress={progress} selected={statuses} onChange={setStatuses} />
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
                            byStatus={view === "status"}
                            showProgress={statuses.length === 0 && view !== "status"}
                        />
                    ))}
                </div>
            )}
        </div>
    );

    if (!editState) return body;
    return (
        <EditContext.Provider value={editState}>{body}</EditContext.Provider>
    );
}

function Section({
    section,
    styles,
    byStatus,
    showProgress,
}: {
    section: BriefSection<BriefTask>;
    styles: EmbedStyles;
    /** 상태별 칸 — 칸이 곧 상태라 안쪽 상태 묶음 없이 프로젝트만 나열 */
    byStatus: boolean;
    showProgress: boolean;
}) {
    const edit = useEdit();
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
    const projects = useMemo(() => buildBriefProjects(section.tasks), [section.tasks]);
    const menuId = `s:${section.key}`;
    const menuOpen = useUi((s) => s.menu === menuId);
    const body = byStatus ? (
        <div className="space-y-2">
            {projects.map((p) => (
                <ProjectCard key={p.proj} project={p} projectStyle={styles.projects?.[projectStyleKey(p)]} lineStyles={styles.lines} />
            ))}
        </div>
    ) : (
        <StatusGroups projects={projects} styles={styles} />
    );

    if (edit) {
        return (
            <section className="rounded-2xl bg-gray-50 p-2">
                <h2 className="group/row flex items-center gap-1 px-1 pb-2 pt-2">
                    <BlockMenu label={`칸 ${section.label}`} open={menuOpen} onOpenChange={(o) => edit.ui.set({ menu: o ? menuId : null })}>
                        <MenuRow label="토글 (노션에서 접힘)">
                            <Switch
                                label="토글"
                                checked={folded}
                                onChange={(on) => edit.update((s) => setStyleEntry(s, "sections", section.key, { toggle: on || undefined }))}
                            />
                        </MenuRow>
                    </BlockMenu>
                    {folded && <PreviewFold open={peek} onToggle={() => setPeek((v) => !v)} label={section.label} />}
                    <span className="flex min-w-0 flex-1 items-center gap-2">{header}</span>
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
function StatusGroups({ projects, styles }: { projects: BriefTaskProject[]; styles: EmbedStyles }) {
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
                                <ProjectCard key={p.proj} project={p} projectStyle={styles.projects?.[projectStyleKey(p)]} lineStyles={styles.lines} />
                            ))}
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

type LineStyles = EmbedStyles["lines"];

/** 프로젝트의 업무 줄과 키 — 프로젝트 묶음(memo)이 같으면 다시 계산하지 않는다 */
const projectLinesCache = new WeakMap<BriefTaskProject, { task: BriefTask; lines: CardLine[]; keys: string[] }[]>();
function projectLines(p: BriefTaskProject) {
    let cached = projectLinesCache.get(p);
    if (!cached) {
        cached = p.tasks.map((task) => {
            const lines = taskCardLines(task);
            return { task, lines, keys: lines.map((line) => lineStyleKey(task.id, line)) };
        });
        projectLinesCache.set(p, cached);
    }
    return cached;
}

/** 이 프로젝트 줄의 꾸밈이 하나도 안 바뀌었으면 다시 그리지 않는다 */
function sameProjectProps(
    prev: { project: BriefTaskProject; projectStyle?: ProjectStyle; lineStyles: LineStyles },
    next: { project: BriefTaskProject; projectStyle?: ProjectStyle; lineStyles: LineStyles },
) {
    if (prev.project !== next.project || prev.projectStyle !== next.projectStyle) return false;
    if (prev.lineStyles === next.lineStyles) return true;
    return projectLines(next.project).every(({ keys }) => keys.every((k) => prev.lineStyles?.[k] === next.lineStyles?.[k]));
}

const ProjectCard = memo(function ProjectCard({
    project: p,
    projectStyle,
    lineStyles,
}: {
    project: BriefTaskProject;
    projectStyle?: ProjectStyle;
    lineStyles: LineStyles;
}) {
    const edit = useEdit();
    const key = projectStyleKey(p);
    const style = projectStyle ?? {};
    const folded = Boolean(style.toggle);
    const menuId = `p:${key}`;
    const menuOpen = useUi((s) => s.menu === menuId);
    // 편집기에서 토글한 프로젝트를 열어 보는 상태 (저장하지 않는다)
    const [peek, setPeek] = useState(false);
    const extras = style.extra ?? [];

    // 배지 → ⭐(핵심) → 꾸밈 이모지 → 프로젝트명 → @담당자를 한 줄에. 이름은 기본 보통 굵기, 팀장이 굵게로 꾸민다
    const header = (
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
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
            {p.members.length > 0 && <span className="text-[13px] font-medium text-gray-500">{p.members.map((m) => `@${m}`).join(" ")}</span>}
        </div>
    );

    // 업무 줄 순서대로 키를 모아, 각 줄 뒤에 붙는 추가 줄을 배치한다
    const taskLines = projectLines(p);
    const baseKeys = taskLines.flatMap(({ keys }) => keys);
    const placed = arrangeExtraLines(baseKeys, extras);

    const renderExtras = (anchor: string) =>
        (placed.get(anchor) ?? []).map((e) => <ExtraLineItem key={e.id} projectKey={key} line={e} />);

    const lines = (
        <div className="mt-2.5 space-y-2">
            {taskLines.map(({ task: t, lines: cardLines, keys }) => {
                const taskDone = normalizeStatus(t.status) === "완료";
                // 임베드에서는 숨긴 줄을 빼고, 편집기에서는 흐리게 남겨 다시 켤 수 있게 한다
                const isShown = (i: number) => Boolean(edit) || !lineStyles?.[keys[i]]?.hidden;
                return (
                    <div key={t.id} className="space-y-1">
                        {isDoneTagged(p, t) && (
                            <span className="inline-block rounded-md bg-emerald-50 px-1.5 py-0.5 text-xs font-semibold text-emerald-700">완료</span>
                        )}
                        {cardLines.length > 0 && (
                            <ul className="space-y-1">
                                {cardLines.map((line, i) =>
                                    isShown(i)
                                        ? [
                                              <CardLineItem
                                                  key={`l${i}`}
                                                  lineKey={keys[i]}
                                                  projectKey={key}
                                                  taskDone={taskDone}
                                                  line={line}
                                                  lineStyle={lineStyles?.[keys[i]]}
                                              />,
                                              ...renderExtras(keys[i]),
                                          ]
                                        : [],
                                )}
                                {/* 숨긴 줄 뒤에 붙은 추가 줄은 숨긴 줄 없이도 보인다 */}
                                {cardLines.flatMap((_, i) => (isShown(i) ? [] : renderExtras(keys[i])))}
                            </ul>
                        )}
                    </div>
                );
            })}
            {placed.has(END_ANCHOR) && <ul className="space-y-1">{renderExtras(END_ANCHOR)}</ul>}
            {edit && <AddLineButton projectKey={key} count={extras.length} />}
        </div>
    );

    const cardClass = "rounded-xl bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]";
    if (edit) {
        const setProject = (patch: Partial<ProjectStyle>) =>
            edit.update((s) => setStyleEntry(s, "projects", key, { ...(s.projects?.[key] ?? {}), ...patch }));
        return (
            <article className={cardClass}>
                <div className="group/row -ml-5 flex items-start gap-0.5">
                    <BlockMenu label={`프로젝트 ${p.proj}`} open={menuOpen} onOpenChange={(o) => edit.ui.set({ menu: o ? menuId : null })}>
                        <MenuRow label="배지">
                            <Segmented
                                value={style.badge ?? ""}
                                options={[
                                    { value: "", label: "없음" },
                                    { value: "new", label: PROJECT_BADGE_LABEL.new },
                                    { value: "update", label: PROJECT_BADGE_LABEL.update },
                                ]}
                                onChange={(v) => setProject({ badge: (v || undefined) as ProjectBadge | undefined })}
                            />
                        </MenuRow>
                        <MenuRow label="이름 굵게">
                            <Switch label="이름 굵게" checked={Boolean(style.bold)} onChange={(on) => setProject({ bold: on || undefined })} />
                        </MenuRow>
                        <MenuRow label="토글 (노션에서 접힘)">
                            <Switch label="토글" checked={folded} onChange={(on) => setProject({ toggle: on || undefined })} />
                        </MenuRow>
                        <EmojiPicker value={style.emoji ?? ""} onChange={(emoji) => setProject({ emoji: emoji || undefined })} />
                    </BlockMenu>
                    {folded && <PreviewFold open={peek} onToggle={() => setPeek((v) => !v)} label={p.proj} />}
                    <div className="min-w-0 flex-1 pt-0.5">{header}</div>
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
}, sameProjectProps);

/** 추가 줄 넣기 — Enter 를 누르지 않고도 프로젝트 끝에 줄을 더한다 */
function AddLineButton({ projectKey, count }: { projectKey: string; count: number }) {
    const edit = useEdit()!;
    if (count >= EXTRA_LINES_MAX) return null;
    return (
        <button
            type="button"
            onClick={() => insertExtraLine(edit, projectKey, undefined)}
            className="ml-3 text-[13px] font-medium text-gray-400 hover:text-gray-700"
        >
            + 줄 추가
        </button>
    );
}

/** 새 추가 줄을 after 뒤에 넣고 바로 고치는 상태로 */
function insertExtraLine(edit: EditState, projectKey: string, after: string | undefined) {
    const id = newExtraLineId();
    edit.update((s) => {
        const project = s.projects?.[projectKey] ?? {};
        const extra = project.extra ?? [];
        if (extra.length >= EXTRA_LINES_MAX) return s;
        // 빈 줄은 저장 때 빠진다 — 편집 중 자리만 잡는다
        return setStyleEntry(s, "projects", projectKey, { ...project, extra: [...extra, { id, runs: [], ...(after ? { after } : {}) }] });
    });
    edit.ui.set({ active: extraAnchor(id), menu: null });
}

function sameRuns(a: TextRun[], b: TextRun[]) {
    return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * 업무 카드 줄 — 업무 줄은 점(꾸밈 이모지가 있으면 이모지), 이슈 줄은 연한 주황 면.
 * 완료된 업무·세부 항목은 가운데 취소선. 꾸밈 runs 가 있으면 그 글자·서식으로 보인다 (업무 원본은 그대로)
 */
const CardLineItem = memo(function CardLineItem({
    lineKey,
    projectKey,
    taskDone,
    line,
    lineStyle,
}: {
    lineKey: string;
    projectKey: string;
    taskDone: boolean;
    line: CardLine;
    lineStyle?: LineStyle;
}) {
    const edit = useEdit();
    const style = lineStyle ?? {};
    const originalRuns = useMemo(() => textToRuns(line.text), [line.text]);
    const runs = style.runs ?? originalRuns;
    const done = line.kind === "item" && (taskDone || line.status === "완료");
    const editing = useUi((s) => s.active === lineKey);
    const menuId = `l:${lineKey}`;
    const menuOpen = useUi((s) => s.menu === menuId);

    const setLine = (patch: Partial<LineStyle>) =>
        edit?.update((s) => setStyleEntry(s, "lines", lineKey, { ...(s.lines?.[lineKey] ?? {}), ...patch }));
    const commit = (next: TextRun[]) => setLine({ runs: next.length && !sameRuns(next, originalRuns) ? next : undefined });

    const text = editing ? (
        <EmbedLineEditor
            initialRuns={runs}
            ariaLabel="업무 줄 고치기"
            onCommit={(next) => {
                commit(next);
                edit!.ui.set({ active: null });
            }}
            onEnter={(next) => {
                commit(next);
                insertExtraLine(edit!, projectKey, lineKey);
            }}
        />
    ) : (
        <span className={done ? "text-gray-400 line-through decoration-gray-400" : ""}>
            <RunsText runs={runs} edit={Boolean(edit)} />
        </span>
    );

    const rowClass = `${style.bold ? "font-semibold text-gray-900" : ""} ${style.hidden ? "opacity-35" : ""}`;
    let content: ReactNode;
    if (line.kind === "issue") {
        content = (
            <span className={`block min-w-0 flex-1 rounded-lg bg-orange-50 px-2.5 py-1.5 text-[15px] leading-relaxed text-orange-800 ${rowClass}`}>
                {style.emoji ? <span className="mr-1">{style.emoji}</span> : <span className="mr-1 font-semibold">이슈</span>}
                {text}
                {edit && style.hidden && <HiddenChip />}
            </span>
        );
    } else {
        const color = cardStatusTagColor(line.status);
        content = (
            <span className={`flex min-w-0 flex-1 gap-2 text-[15px] leading-relaxed text-gray-700 ${rowClass}`}>
                {style.emoji ? (
                    <span className="shrink-0">{style.emoji}</span>
                ) : (
                    <span className="mt-[0.6em] h-1 w-1 shrink-0 rounded-full bg-gray-400" aria-hidden />
                )}
                <span className="min-w-0 flex-1">
                    {text}
                    {edit && style.hidden && <HiddenChip />}
                    {color && !editing && (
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
        <li className="group/row -ml-5 flex items-start gap-0.5">
            <BlockMenu label="업무 줄" open={menuOpen} onOpenChange={(o) => edit.ui.set({ menu: o ? menuId : null })}>
                <MenuRow label="노션에서 숨기기">
                    <Switch label="숨기기" checked={Boolean(style.hidden)} onChange={(on) => setLine({ hidden: on || undefined })} />
                </MenuRow>
                <MenuRow label="줄 전체 굵게">
                    <Switch label="줄 전체 굵게" checked={Boolean(style.bold)} onChange={(on) => setLine({ bold: on || undefined })} />
                </MenuRow>
                <EmojiPicker value={style.emoji ?? ""} onChange={(emoji) => setLine({ emoji: emoji || undefined })} />
                {style.runs && (
                    <MenuAction onClick={() => { setLine({ runs: undefined }); edit.ui.set({ menu: null }); }}>
                        <i className="ri-arrow-go-back-line" aria-hidden />
                        업무 원본 글자로 되돌리기
                    </MenuAction>
                )}
            </BlockMenu>
            <EditableArea editing={editing} onStart={() => edit.ui.set({ menu: null, active: lineKey })}>
                {content}
            </EditableArea>
        </li>
    );
});

/** 팀장이 직접 넣은 줄 — 숨김 조각은 노션에서 빠지고, 남는 글자가 없으면 줄째 안 보인다 */
const ExtraLineItem = memo(function ExtraLineItem({ projectKey, line }: { projectKey: string; line: ExtraLine }) {
    const edit = useEdit();
    const anchor = extraAnchor(line.id);
    const editing = useUi((s) => s.active === anchor);
    const menuId = `l:${anchor}`;
    const menuOpen = useUi((s) => s.menu === menuId);
    if (!edit && !visibleRuns(line.runs).length) return null;

    const updateExtra = (fn: (extra: ExtraLine[]) => ExtraLine[]) =>
        edit?.update((s) => {
            const project = s.projects?.[projectKey] ?? {};
            return setStyleEntry(s, "projects", projectKey, { ...project, extra: fn(project.extra ?? []) });
        });
    const remove = () => {
        // 지운 줄 뒤에 붙어 있던 줄은 지운 줄의 자리를 이어받는다
        updateExtra((list) => list.filter((e) => e.id !== line.id).map((e) => (e.after === anchor ? { ...e, after: line.after } : e)));
        edit?.ui.set({ active: null });
    };
    const save = (runs: TextRun[]) => updateExtra((list) => list.map((e) => (e.id === line.id ? { ...e, runs } : e)));

    const content = (
        <span className="flex min-w-0 flex-1 gap-2 text-[15px] leading-relaxed text-gray-700">
            {line.emoji ? <span className="shrink-0">{line.emoji}</span> : <span className="mt-[0.6em] h-1 w-1 shrink-0 rounded-full bg-gray-400" aria-hidden />}
            <span className="min-w-0 flex-1">
                {editing ? (
                    <EmbedLineEditor
                        initialRuns={line.runs}
                        ariaLabel="추가 줄 고치기"
                        onCommit={(runs) => {
                            if (runs.length) save(runs);
                            else remove();
                            edit!.ui.set({ active: null });
                        }}
                        onEnter={(runs) => {
                            if (runs.length) {
                                save(runs);
                                insertExtraLine(edit!, projectKey, anchor);
                            } else remove();
                        }}
                        onDeleteEmpty={remove}
                    />
                ) : (
                    <RunsText runs={line.runs} edit={Boolean(edit)} />
                )}
            </span>
        </span>
    );

    if (!edit) return <li>{content}</li>;
    return (
        <li className="group/row -ml-5 flex items-start gap-0.5">
            <BlockMenu label="추가 줄" open={menuOpen} onOpenChange={(o) => edit.ui.set({ menu: o ? menuId : null })}>
                <EmojiPicker
                    value={line.emoji ?? ""}
                    onChange={(emoji) => updateExtra((list) => list.map((e) => (e.id === line.id ? { ...e, emoji: emoji || undefined } : e)))}
                />
                <MenuAction danger onClick={() => { remove(); edit.ui.set({ menu: null }); }}>
                    <i className="ri-delete-bin-line" aria-hidden />
                    줄 삭제
                </MenuAction>
            </BlockMenu>
            <EditableArea editing={editing} onStart={() => edit.ui.set({ menu: null, active: anchor })}>
                {content}
            </EditableArea>
        </li>
    );
});

/** 누르면 그 자리에서 고치기 시작 — 고치는 중에는 에디터가 입력을 받는다 */
function EditableArea({ editing, onStart, children }: { editing: boolean; onStart: () => void; children: ReactNode }) {
    if (editing) return <div className="min-w-0 flex-1">{children}</div>;
    return (
        <div
            role="button"
            tabIndex={0}
            aria-label="눌러서 고치기"
            onClick={onStart}
            onKeyDown={(e) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    onStart();
                }
            }}
            className="flex min-w-0 flex-1 cursor-text rounded-md px-1 outline-none hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-blue-300"
        >
            {children}
        </div>
    );
}

/** 글자 조각 — 굵게·기울임·밑줄·취소선. 숨김 조각은 노션에서 빼고 편집기에만 흐린 점선 */
function RunsText({ runs, edit }: { runs: TextRun[]; edit: boolean }) {
    if (!runs.length) return edit ? <span className="text-gray-300">(빈 줄)</span> : null;
    return (
        <>
            {runs.map((r, i) => {
                if (r.h && !edit) return null;
                const cls = [
                    r.b && "font-semibold text-gray-900",
                    r.i && "italic",
                    r.u && "underline underline-offset-2",
                    r.s && "line-through",
                    r.h && "embed-hidden",
                ]
                    .filter(Boolean)
                    .join(" ");
                return cls ? (
                    <span key={i} className={cls}>
                        {r.t}
                    </span>
                ) : (
                    <span key={i}>{r.t}</span>
                );
            })}
        </>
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
            className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-gray-500 hover:bg-gray-100"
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
