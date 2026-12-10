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
/** 팀장이 직접 넣은 줄 — 업무 원본에는 없고 임베드에만 보인다 */
export type ExtraLine = { text: string; bold?: true };
/** bold: 프로젝트명 굵게 (기본은 보통 굵기) */
export type ProjectStyle = { badge?: ProjectBadge; emoji?: string; bold?: true; toggle?: true; extra?: ExtraLine[] };
/** hidden: 노션 임베드에서 이 줄을 뺀다 · text: 노션에만 보일 글자로 바꾼다 (업무 원본은 그대로) */
export type LineStyle = { bold?: true; emoji?: string; hidden?: true; text?: string };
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

/** 한 줄 글자 — 줄바꿈·제어 문자는 공백으로, 앞뒤 공백 정리. 글자가 아니거나 너무 길면 false */
function parseLineText(value: unknown): string | false {
    if (typeof value !== "string") return false;
    const text = value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
    return text.length > EXTRA_LINE_MAX_LENGTH ? false : text;
}

/** 직접 넣은 줄 — 글자만(화면은 텍스트로 그림), 앞뒤 공백 정리, 빈 줄은 뺀다 */
function parseExtraLines(value: unknown): ExtraLine[] | string {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value)) return "추가 줄 형식이 올바르지 않아요";
    if (value.length > EXTRA_LINES_MAX) return `추가 줄은 ${EXTRA_LINES_MAX}개까지 넣을 수 있어요`;
    const out: ExtraLine[] = [];
    for (const raw of value) {
        if (!isPlainObject(raw)) return "추가 줄 형식이 올바르지 않아요";
        const bad = onlyKeys(raw, ["text", "bold"]);
        if (bad) return bad;
        if (typeof raw.text !== "string") return "추가 줄 글자가 올바르지 않아요";
        const text = parseLineText(raw.text);
        if (text === false) return `추가 줄은 ${EXTRA_LINE_MAX_LENGTH}자까지 쓸 수 있어요`;
        const bold = parseFlag(raw.bold);
        if (bold === false) return "굵게 값이 올바르지 않아요";
        if (!text) continue;
        out.push(bold ? { text, bold } : { text });
    }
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
        const bad = onlyKeys(item, ["bold", "emoji", "hidden", "text"]);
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
        if (item.text !== undefined && item.text !== null) {
            const text = parseLineText(item.text);
            if (text === false) return `줄 글자는 ${EXTRA_LINE_MAX_LENGTH}자까지 쓸 수 있어요`;
            if (text) out.text = text;
        }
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

/**
 * 입력칸에서 고른 글자를 `**굵게**` 로 감싼다 (특정 단어만 굵게). 고른 글자가 없으면 null.
 * 고른 범위가 이미 굵은 부분에 조금이라도 걸치면(별표까지 고른 경우·일부만 고른 경우 포함) 그 굵게를 푼다.
 * 반환 start·end 는 바뀐 글자 기준 선택 범위.
 */
export function toggleBoldSelection(value: string, start: number, end: number): { value: string; start: number; end: number } | null {
    if (start === end) return null;
    const ranges = [...value.matchAll(/\*\*([\s\S]+?)\*\*/g)].map((m) => ({ from: m.index, to: m.index + m[0].length }));
    const hits = ranges.filter((r) => start < r.to && end > r.from);

    if (hits.length === 0) {
        return { value: `${value.slice(0, start)}**${value.slice(start, end)}**${value.slice(end)}`, start: start + 2, end: end + 2 };
    }

    // 걸친 굵게 구간의 앞뒤 별표(각 2자)를 지운다 — 뒤에서부터 지워 앞 위치가 밀리지 않게
    let out = value;
    for (const r of [...hits].reverse()) {
        out = out.slice(0, r.from) + out.slice(r.from + 2, r.to - 2) + out.slice(r.to);
    }
    // 지운 별표만큼 선택 위치를 당긴다
    const shift = (pos: number) =>
        pos -
        hits.reduce(
            (sum, r) => sum + Math.min(Math.max(pos - r.from, 0), 2) + Math.min(Math.max(pos - (r.to - 2), 0), 2),
            0,
        );
    const newStart = shift(start);
    const newEnd = Math.max(newStart, shift(end));
    return { value: out, start: newStart, end: newEnd };
}

export function countStyledItems(styles: EmbedStyles): number {
    return (
        Object.keys(styles.projects ?? {}).length +
        Object.keys(styles.lines ?? {}).length +
        Object.keys(styles.sections ?? {}).length
    );
}
