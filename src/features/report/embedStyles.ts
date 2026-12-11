import {
    buildBriefProjects,
    buildBriefSections,
    briefTypeOf,
    taskCardLines,
    type BriefTask,
    type CardLine,
} from "@/features/report/briefCards";

/**
 * 노션 임베드 꾸밈 (db/V92 report_embed_styles.styles, docs/adr/리포트-노션-임베드.md)
 * 브라우저(편집기)·서버(검증·임베드 표시)가 같이 쓴다 — DOM·Node 전용 API 없음.
 * 꾸밈은 임베드에만 보이고 업무 원본은 바꾸지 않는다.
 */

export type ProjectBadge = "new" | "update";
/**
 * 글자 조각 — 한 줄을 서식이 같은 조각으로 나눈 것 (편집기 드래그 툴바·단축키 결과).
 * b 굵게 · i 기울임 · u 밑줄 · s 취소선 · h 숨김(노션에서 뺌, 편집기에만 흐리게)
 */
export type TextRun = { t: string; b?: true; i?: true; u?: true; s?: true; h?: true };
export const RUN_FLAGS = ["b", "i", "u", "s", "h"] as const;
export type RunFlag = (typeof RUN_FLAGS)[number];
/**
 * 팀장이 직접 넣은 줄 — 업무 원본에는 없고 임베드에만 보인다.
 * after: 이 줄 뒤에 붙는다 (업무 줄 키 또는 `x:<추가 줄 id>`). 없거나 사라진 줄이면 프로젝트 맨 끝
 */
export type ExtraLine = { id: string; runs: TextRun[]; after?: string; emoji?: string };
/** bold: 프로젝트명 굵게 (기본은 보통 굵기) */
export type ProjectStyle = { badge?: ProjectBadge; emoji?: string; bold?: true; toggle?: true; extra?: ExtraLine[] };
/**
 * hidden: 노션 임베드에서 이 줄을 뺀다 · runs: 노션에만 보일 글자·서식으로 바꾼다 (업무 원본은 그대로)
 * bold: 줄 전체 굵게 (runs 와 함께 쓸 수 있다)
 */
export type LineStyle = { bold?: true; emoji?: string; hidden?: true; runs?: TextRun[] };
export type SectionStyle = { toggle?: true };
export type EmbedStyles = {
    projects?: Record<string, ProjectStyle>;
    lines?: Record<string, LineStyle>;
    sections?: Record<string, SectionStyle>;
};

export const EMOJI_PALETTE = ["✅", "🔥", "🚀", "⚠️", "📌", "⭐", "🎉", "🛠️", "📢", "⏳", "💡", "❗"] as const;
export const PROJECT_BADGE_LABEL: Record<ProjectBadge, string> = { new: "New", update: "Update" };

// V92 check(64KB)와 같은 상한 — JSON 문자열 길이로 잰다 (jsonb 크기보다 보수적)
export const EMBED_STYLES_MAX_BYTES = 64 * 1024;
const LIMITS = { projects: 500, lines: 2000, sections: 50 } as const;
const KEY_MAX = 200;
const EMOJI_MAX_LENGTH = 16;
export const EXTRA_LINES_MAX = 20;
export const EXTRA_LINE_MAX_LENGTH = 300;
const RUNS_MAX = 50;
const EXTRA_ID = /^[a-z0-9]{1,16}$/;

/** 프로젝트 키 — 카테고리|프로젝트명. 담당자별 보기에서도 같은 키 */
export function projectStyleKey(p: { type: string | null; proj: string }): string {
    return `${briefTypeOf({ type: p.type ?? "" })}|${p.proj}`;
}

/** 줄 키 — 업무 id:줄 해시. 줄 글자를 고치면 꾸밈이 풀린다 (엉뚱한 줄에 붙지 않게) */
export function lineStyleKey(taskId: number, line: CardLine): string {
    return `${taskId}:${fnv1a(`${line.kind}\u0000${line.text}`)}`;
}

/** 32bit FNV-1a → 8자리 hex. 보안용이 아니라 줄 식별용 */
function fnv1a(text: string): string {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, "0");
}

/** 이모지 한 글자만 — 일반 글자·HTML·여러 글자는 거부 */
export function isSingleEmoji(value: string): boolean {
    if (!value || value.length > EMOJI_MAX_LENGTH || value.trim() !== value) return false;
    const graphemes = [...new Intl.Segmenter("ko", { granularity: "grapheme" }).segment(value)];
    if (graphemes.length !== 1) return false;
    return /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(value);
}

export type ParseResult = { ok: true; styles: EmbedStyles } | { ok: false; error: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseMap<T extends object>(
    name: keyof typeof LIMITS,
    raw: unknown,
    parseItem: (item: Record<string, unknown>) => T | string,
): Record<string, T> | string {
    if (raw === undefined) return {};
    if (!isPlainObject(raw)) return `${name} 형식이 올바르지 않아요`;
    const entries = Object.entries(raw);
    if (entries.length > LIMITS[name]) return `${name} 항목이 너무 많아요 (최대 ${LIMITS[name]}개)`;
    const out: Record<string, T> = {};
    for (const [key, value] of entries) {
        if (!key || key.length > KEY_MAX) return `${name} 키가 올바르지 않아요`;
        if (!isPlainObject(value)) return `${name}.${key} 형식이 올바르지 않아요`;
        const parsed = parseItem(value);
        if (typeof parsed === "string") return `${name}.${key}: ${parsed}`;
        // 빈 꾸밈은 저장하지 않는다
        if (Object.keys(parsed).length > 0) out[key] = parsed;
    }
    return out;
}

function onlyKeys(item: Record<string, unknown>, allowed: string[]): string | null {
    const extra = Object.keys(item).find((k) => !allowed.includes(k));
    return extra ? `알 수 없는 항목 ${extra}` : null;
}

function parseEmoji(value: unknown): string | undefined | false {
    if (value === undefined || value === null || value === "") return undefined;
    return typeof value === "string" && isSingleEmoji(value) ? value : false;
}

function parseFlag(value: unknown): true | undefined | false {
    if (value === undefined || value === null || value === false) return undefined;
    return value === true ? true : false;
}

/** 줄바꿈·제어 문자는 공백으로 — 한 줄 불릿에 맞게 */
function cleanText(text: string): string {
    return text.replace(/[\u0000-\u001f\u007f]+/g, " ");
}

/** `**굵게**` 가 섞인 옛 글자(V92 첫 형식) → 글자 조각 */
export function textToRuns(text: string): TextRun[] {
    return normalizeRuns(
        cleanText(text)
            .split(/\*\*([\s\S]+?)\*\*/g)
            .map((t, i) => (i % 2 === 1 ? { t, b: true as const } : { t })),
    );
}

export function runsToPlain(runs: TextRun[]): string {
    return runs.map((r) => r.t).join("");
}

/** 노션에 보일 글자 (숨김 조각 뺌) */
export function visibleRuns(runs: TextRun[]): TextRun[] {
    return runs.filter((r) => !r.h);
}

/**
 * 조각 정리 — 빈 조각을 빼고, 서식이 같은 이웃 조각을 합치고, 줄 앞뒤 공백을 다듬는다.
 * 남는 글자가 없으면 빈 배열
 */
export function normalizeRuns(runs: TextRun[]): TextRun[] {
    const merged: TextRun[] = [];
    for (const run of runs) {
        const t = cleanText(run.t);
        if (!t) continue;
        const flags = Object.fromEntries(RUN_FLAGS.filter((f) => run[f]).map((f) => [f, true])) as Omit<TextRun, "t">;
        const last = merged[merged.length - 1];
        if (last && RUN_FLAGS.every((f) => Boolean(last[f]) === Boolean(flags[f]))) last.t += t;
        else merged.push({ t, ...flags });
    }
    if (merged.length) {
        merged[0].t = merged[0].t.replace(/^\s+/, "");
        merged[merged.length - 1].t = merged[merged.length - 1].t.replace(/\s+$/, "");
    }
    return merged.filter((r) => r.t);
}

/** 조각 검사 — 형식이 틀리면 오류 문구 */
function parseRuns(value: unknown): TextRun[] | string {
    if (!Array.isArray(value)) return "글자 형식이 올바르지 않아요";
    if (value.length > RUNS_MAX) return "서식이 너무 잘게 나뉘었어요";
    const runs: TextRun[] = [];
    for (const raw of value) {
        if (!isPlainObject(raw)) return "글자 형식이 올바르지 않아요";
        const bad = onlyKeys(raw, ["t", ...RUN_FLAGS]);
        if (bad) return bad;
        if (typeof raw.t !== "string") return "글자 형식이 올바르지 않아요";
        const run: TextRun = { t: raw.t };
        for (const f of RUN_FLAGS) {
            const flag = parseFlag(raw[f]);
            if (flag === false) return "서식 값이 올바르지 않아요";
            if (flag) run[f] = flag;
        }
        runs.push(run);
    }
    const normalized = normalizeRuns(runs);
    if (runsToPlain(normalized).length > EXTRA_LINE_MAX_LENGTH) return `한 줄은 ${EXTRA_LINE_MAX_LENGTH}자까지 쓸 수 있어요`;
    return normalized;
}

/** 줄 글자 — 새 형식(runs) 또는 옛 형식(text) */
function parseLineRuns(item: Record<string, unknown>): TextRun[] | undefined | string {
    if (item.runs !== undefined && item.runs !== null) return parseRuns(item.runs);
    if (item.text !== undefined && item.text !== null) {
        if (typeof item.text !== "string") return "글자 형식이 올바르지 않아요";
        const runs = textToRuns(item.text);
        if (runsToPlain(runs).length > EXTRA_LINE_MAX_LENGTH) return `한 줄은 ${EXTRA_LINE_MAX_LENGTH}자까지 쓸 수 있어요`;
        return runs;
    }
    return undefined;
}

/** 직접 넣은 줄 — 옛 형식({ text, bold })도 받는다. 글자가 없는 줄은 뺀다 */
function parseExtraLines(value: unknown): ExtraLine[] | string {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value)) return "추가 줄 형식이 올바르지 않아요";
    if (value.length > EXTRA_LINES_MAX) return `추가 줄은 ${EXTRA_LINES_MAX}개까지 넣을 수 있어요`;
    const out: ExtraLine[] = [];
    const ids = new Set<string>();
    for (const [index, raw] of value.entries()) {
        if (!isPlainObject(raw)) return "추가 줄 형식이 올바르지 않아요";
        const bad = onlyKeys(raw, ["id", "runs", "after", "emoji", "text", "bold"]);
        if (bad) return bad;

        let runs = parseLineRuns(raw);
        if (typeof runs === "string") return `추가 줄: ${runs}`;
        const bold = parseFlag(raw.bold);
        if (bold === false) return "굵게 값이 올바르지 않아요";
        // 옛 형식의 줄 전체 굵게 → 모든 조각 굵게
        if (bold && runs) runs = runs.map((r) => ({ ...r, b: true }));
        if (!runs?.length) continue;

        // 옛 형식에는 id 가 없다 — 순서로 만든다
        const id = raw.id === undefined ? `l${index}` : raw.id;
        if (typeof id !== "string" || !EXTRA_ID.test(id) || ids.has(id)) return "추가 줄 id 가 올바르지 않아요";
        ids.add(id);
        const line: ExtraLine = { id, runs };
        if (raw.after !== undefined && raw.after !== null) {
            if (typeof raw.after !== "string" || !raw.after || raw.after.length > KEY_MAX) return "추가 줄 위치가 올바르지 않아요";
            line.after = raw.after;
        }
        const emoji = parseEmoji(raw.emoji);
        if (emoji === false) return "이모지는 한 글자만 쓸 수 있어요";
        if (emoji) line.emoji = emoji;
        out.push(line);
    }
    return out;
}

/** 새 추가 줄 id — 식별용 (보안 용도 아님) */
export function newExtraLineId(): string {
    return Math.random().toString(36).slice(2, 10) || "x";
}

export const extraAnchor = (id: string) => `x:${id}`;

/**
 * 추가 줄 배치 — 업무 줄 키(baseKeys) 순서대로, 각 줄 뒤에 붙는 추가 줄(이어 붙은 추가 줄 포함)을 모은다.
 * 위치가 없거나 사라진 줄을 가리키는 추가 줄은 END 에 모은다.
 */
export const END_ANCHOR = "__end";
export function arrangeExtraLines(baseKeys: string[], extras: ExtraLine[]): Map<string, ExtraLine[]> {
    const ids = new Set(extras.map((e) => e.id));
    const base = new Set(baseKeys);
    const children = new Map<string, ExtraLine[]>();
    for (const e of extras) {
        const anchor =
            e.after && (base.has(e.after) || (e.after.startsWith("x:") && ids.has(e.after.slice(2)) && e.after !== extraAnchor(e.id)))
                ? e.after
                : END_ANCHOR;
        children.set(anchor, [...(children.get(anchor) ?? []), e]);
    }
    const placed = new Set<string>();
    const expand = (anchor: string): ExtraLine[] =>
        (children.get(anchor) ?? []).flatMap((e) => {
            if (placed.has(e.id)) return [];
            placed.add(e.id);
            return [e, ...expand(extraAnchor(e.id))];
        });
    const out = new Map<string, ExtraLine[]>();
    for (const key of baseKeys) {
        const list = expand(key);
        if (list.length) out.set(key, list);
    }
    const end = expand(END_ANCHOR);
    // 서로를 가리키는 고리처럼 어디에도 못 붙은 줄은 끝에
    const stray = extras.filter((e) => !placed.has(e.id));
    if (end.length || stray.length) out.set(END_ANCHOR, [...end, ...stray]);
    return out;
}

/** 저장 전 검사·정리 — 형식이 틀리면 오류 문구, 맞으면 빈 꾸밈을 뺀 결과 */
export function parseEmbedStyles(input: unknown): ParseResult {
    if (!isPlainObject(input)) return { ok: false, error: "꾸밈 형식이 올바르지 않아요" };
    const extra = onlyKeys(input, ["projects", "lines", "sections"]);
    if (extra) return { ok: false, error: extra };

    const projects = parseMap<ProjectStyle>("projects", input.projects, (item) => {
        const bad = onlyKeys(item, ["badge", "emoji", "bold", "toggle", "extra"]);
        if (bad) return bad;
        const out: ProjectStyle = {};
        if (item.badge !== undefined && item.badge !== null) {
            if (item.badge !== "new" && item.badge !== "update") return "배지는 New·Update 만 쓸 수 있어요";
            out.badge = item.badge;
        }
        const emoji = parseEmoji(item.emoji);
        if (emoji === false) return "이모지는 한 글자만 쓸 수 있어요";
        if (emoji) out.emoji = emoji;
        const projectBold = parseFlag(item.bold);
        if (projectBold === false) return "굵게 값이 올바르지 않아요";
        if (projectBold) out.bold = projectBold;
        const toggle = parseFlag(item.toggle);
        if (toggle === false) return "토글 값이 올바르지 않아요";
        if (toggle) out.toggle = toggle;
        const extra = parseExtraLines(item.extra);
        if (typeof extra === "string") return extra;
        if (extra.length) out.extra = extra;
        return out;
    });
    if (typeof projects === "string") return { ok: false, error: projects };

    const lines = parseMap<LineStyle>("lines", input.lines, (item) => {
        const bad = onlyKeys(item, ["bold", "emoji", "hidden", "runs", "text"]);
        if (bad) return bad;
        const out: LineStyle = {};
        const bold = parseFlag(item.bold);
        if (bold === false) return "굵게 값이 올바르지 않아요";
        if (bold) out.bold = bold;
        const emoji = parseEmoji(item.emoji);
        if (emoji === false) return "이모지는 한 글자만 쓸 수 있어요";
        if (emoji) out.emoji = emoji;
        const hidden = parseFlag(item.hidden);
        if (hidden === false) return "숨기기 값이 올바르지 않아요";
        if (hidden) out.hidden = hidden;
        const runs = parseLineRuns(item);
        if (typeof runs === "string") return runs;
        if (runs?.length) out.runs = runs;
        return out;
    });
    if (typeof lines === "string") return { ok: false, error: lines };

    const sections = parseMap<SectionStyle>("sections", input.sections, (item) => {
        const bad = onlyKeys(item, ["toggle"]);
        if (bad) return bad;
        const toggle = parseFlag(item.toggle);
        if (toggle === false) return "토글 값이 올바르지 않아요";
        return toggle ? { toggle } : {};
    });
    if (typeof sections === "string") return { ok: false, error: sections };

    const styles = compactStyles({ projects, lines, sections });
    if (JSON.stringify(styles).length > EMBED_STYLES_MAX_BYTES) return { ok: false, error: "꾸밈이 너무 커요" };
    return { ok: true, styles };
}

/** 빈 묶음을 뺀다 — 저장·비교용 */
export function compactStyles(styles: EmbedStyles): EmbedStyles {
    const out: EmbedStyles = {};
    if (styles.projects && Object.keys(styles.projects).length) out.projects = styles.projects;
    if (styles.lines && Object.keys(styles.lines).length) out.lines = styles.lines;
    if (styles.sections && Object.keys(styles.sections).length) out.sections = styles.sections;
    return out;
}

/** 지금 업무로 만들 수 있는 키 — 카테고리별·담당자별·상태별 칸 모두 */
export function collectStyleKeys(tasks: BriefTask[]) {
    const projects = new Set<string>();
    const lines = new Set<string>();
    for (const p of buildBriefProjects(tasks)) projects.add(projectStyleKey(p));
    for (const t of tasks) for (const line of taskCardLines(t)) lines.add(lineStyleKey(t.id, line));
    const sections = new Set(
        (["type", "member", "status"] as const).flatMap((view) => buildBriefSections(tasks, view)).map((s) => s.key),
    );
    return { projects, lines, sections };
}

/** 지금 화면에 있는 항목의 꾸밈만 남긴다 — 저장 정리, 지난 기간 불러오기 */
export function keepStylesFor(styles: EmbedStyles, keys: ReturnType<typeof collectStyleKeys>): EmbedStyles {
    const pick = <T>(map: Record<string, T> | undefined, allowed: Set<string>) =>
        Object.fromEntries(Object.entries(map ?? {}).filter(([k]) => allowed.has(k)));
    return compactStyles({
        projects: pick(styles.projects, keys.projects),
        lines: pick(styles.lines, keys.lines),
        sections: pick(styles.sections, keys.sections),
    });
}

/** 지난 기간 꾸밈 불러오기 — 지금 항목에 있는 것만, 지금 꾸민 것이 우선 */
export function mergePreviousStyles(current: EmbedStyles, previous: EmbedStyles, tasks: BriefTask[]): EmbedStyles {
    const carried = keepStylesFor(previous, collectStyleKeys(tasks));
    return compactStyles({
        projects: { ...carried.projects, ...current.projects },
        lines: { ...carried.lines, ...current.lines },
        sections: { ...carried.sections, ...current.sections },
    });
}

/** 한 항목 꾸밈 바꾸기 — 빈 꾸밈이면 지운다 */
export function setStyleEntry<K extends keyof EmbedStyles>(
    styles: EmbedStyles,
    kind: K,
    key: string,
    value: NonNullable<EmbedStyles[K]>[string],
): EmbedStyles {
    const map = { ...(styles[kind] ?? {}) } as Record<string, object>;
    const cleaned = Object.fromEntries(
        Object.entries(value as Record<string, unknown>).filter(
            ([, v]) => v !== undefined && v !== false && v !== "" && !(Array.isArray(v) && v.length === 0),
        ),
    );
    if (Object.keys(cleaned).length) map[key] = cleaned;
    else delete map[key];
    return compactStyles({ ...styles, [kind]: map });
}

export function countStyledItems(styles: EmbedStyles): number {
    return (
        Object.keys(styles.projects ?? {}).length +
        Object.keys(styles.lines ?? {}).length +
        Object.keys(styles.sections ?? {}).length
    );
}
