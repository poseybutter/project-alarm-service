import type { EmbedStyles } from "@/features/report/embedStyles";

/**
 * 임베드 편집기 실행 취소·다시 실행 (Ctrl/⌘+Z · Ctrl/⌘+Shift+Z · Ctrl+Y).
 * 꾸밈을 바꾸는 한 번의 동작(메뉴 스위치, 줄 편집 끝, 줄 추가·삭제 등)이 한 단계다.
 * 줄을 고치는 중의 글자 단위 되돌리기는 줄 에디터(Tiptap)가 따로 맡는다.
 */

export const HISTORY_LIMIT = 100;

export type EmbedHistory = { past: EmbedStyles[]; present: EmbedStyles; future: EmbedStyles[] };

export function createHistory(initial: EmbedStyles): EmbedHistory {
    return { past: [], present: initial, future: [] };
}

/** 바꾸기 — 값이 그대로면 단계를 쌓지 않는다. 새로 바꾸면 다시 실행 목록은 비운다 */
export function applyChange(history: EmbedHistory, change: (styles: EmbedStyles) => EmbedStyles): EmbedHistory {
    const next = change(history.present);
    if (next === history.present) return history;
    return { past: [...history.past, history.present].slice(-HISTORY_LIMIT), present: next, future: [] };
}

export function undo(history: EmbedHistory): EmbedHistory {
    if (!history.past.length) return history;
    const previous = history.past[history.past.length - 1];
    return { past: history.past.slice(0, -1), present: previous, future: [history.present, ...history.future] };
}

export function redo(history: EmbedHistory): EmbedHistory {
    if (!history.future.length) return history;
    const [next, ...rest] = history.future;
    return { past: [...history.past, history.present], present: next, future: rest };
}

/** 저장 결과처럼 단계로 치지 않는 교체 — 되돌리기 목록은 그대로 둔다 */
export function replacePresent(history: EmbedHistory, styles: EmbedStyles): EmbedHistory {
    return { ...history, present: styles };
}

/** 단축키 판별 — 입력칸·줄 에디터 안에서는 그쪽이 쓴다 */
export function historyShortcut(e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">): "undo" | "redo" | null {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
    const key = e.key.toLowerCase();
    if (key === "z") return e.shiftKey ? "redo" : "undo";
    if (key === "y" && !e.shiftKey) return "redo";
    return null;
}
