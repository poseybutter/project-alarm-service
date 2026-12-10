import { describe, expect, it } from "vitest";
import { HISTORY_LIMIT, applyChange, createHistory, historyShortcut, redo, replacePresent, undo } from "./embedHistory";

const a = { sections: { s: { toggle: true as const } } };
const b = { projects: { p: { badge: "new" as const } } };

describe("embedHistory", () => {
    it("바꾸고 되돌리고 다시 실행", () => {
        let h = createHistory({});
        h = applyChange(h, () => a);
        h = applyChange(h, () => b);
        expect(h.present).toBe(b);
        h = undo(h);
        expect(h.present).toBe(a);
        h = undo(h);
        expect(h.present).toEqual({});
        expect(undo(h)).toBe(h);
        h = redo(h);
        expect(h.present).toBe(a);
        h = redo(h);
        expect(h.present).toBe(b);
        expect(redo(h)).toBe(h);
    });

    it("되돌린 뒤 새로 바꾸면 다시 실행 목록은 비운다", () => {
        let h = applyChange(applyChange(createHistory({}), () => a), () => b);
        h = applyChange(undo(h), () => ({}));
        expect(h.future).toEqual([]);
        expect(redo(h)).toBe(h);
    });

    it("값이 그대로면 단계를 쌓지 않는다", () => {
        const h = createHistory(a);
        expect(applyChange(h, (s) => s)).toBe(h);
    });

    it(`최대 ${HISTORY_LIMIT}단계`, () => {
        let h = createHistory({});
        for (let i = 0; i < HISTORY_LIMIT + 20; i++) h = applyChange(h, () => ({ sections: { [`s${i}`]: { toggle: true } } }));
        expect(h.past).toHaveLength(HISTORY_LIMIT);
    });

    it("replacePresent 는 단계로 치지 않는다", () => {
        const h = replacePresent(applyChange(createHistory({}), () => a), b);
        expect(h.present).toBe(b);
        expect(undo(h).present).toEqual({});
    });

    it("단축키 — Ctrl/⌘+Z 되돌리기, +Shift 또는 Ctrl+Y 다시 실행", () => {
        const k = (key: string, mod: Partial<Record<"ctrlKey" | "metaKey" | "shiftKey" | "altKey", boolean>> = {}) =>
            historyShortcut({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mod });
        expect(k("z", { ctrlKey: true })).toBe("undo");
        expect(k("z", { metaKey: true })).toBe("undo");
        expect(k("Z", { ctrlKey: true, shiftKey: true })).toBe("redo");
        expect(k("y", { ctrlKey: true })).toBe("redo");
        expect(k("z")).toBeNull();
        expect(k("z", { ctrlKey: true, altKey: true })).toBeNull();
    });
});
