import { describe, it, expect } from "vitest";
import {
    advanceByChar,
    advanceByLetters,
    bootStateAt,
    bootStateKey,
    compileTimeline,
    type BootTimelineDef,
} from "./bootSequence";

/** 부팅 연출 엔진 — 시간만 넣어 상태를 확인한다 */

const def: BootTimelineDef = {
    steps: [
        { id: "title", at: 100 },
        { id: "type", at: 200, typing: { text: "abcd", interval: 10 } },
    ],
    holdUntil: 300,
};

describe("compileTimeline", () => {
    it("끝 시각은 가장 늦은 타이핑 끝과 holdUntil 중 큰 값", () => {
        expect(compileTimeline(def).endAt).toBe(300);
        expect(compileTimeline({ ...def, holdUntil: undefined }).endAt).toBe(240);
    });
});

describe("bootStateAt", () => {
    const timeline = compileTimeline(def);

    it("시작 전에는 아무것도 보이지 않는다", () => {
        const state = bootStateAt(timeline, 0);
        expect(state.steps.title.shown).toBe(false);
        expect(state.steps.type).toEqual({ shown: false, chars: 0, typing: false });
        expect(state.done).toBe(false);
    });

    it("나타나기 단계는 at 부터 보인다", () => {
        expect(bootStateAt(timeline, 99).steps.title.shown).toBe(false);
        expect(bootStateAt(timeline, 100).steps.title.shown).toBe(true);
    });

    it("타이핑은 interval 마다 한 걸음 늘고, 끝나면 typing 이 꺼진다", () => {
        expect(bootStateAt(timeline, 200).steps.type).toEqual({ shown: true, chars: 0, typing: true });
        expect(bootStateAt(timeline, 225).steps.type.chars).toBe(2);
        expect(bootStateAt(timeline, 240).steps.type).toEqual({ shown: true, chars: 4, typing: false });
        expect(bootStateAt(timeline, 9999).steps.type.chars).toBe(4);
    });

    it("holdUntil 전까지는 끝나지 않는다", () => {
        expect(bootStateAt(timeline, 299).done).toBe(false);
        expect(bootStateAt(timeline, 300).done).toBe(true);
    });

    it("Infinity 는 건너뛴 상태 — 전부 보이고 끝났다", () => {
        const state = bootStateAt(timeline, Infinity);
        expect(state.done).toBe(true);
        expect(state.steps.title.shown).toBe(true);
        expect(state.steps.type).toEqual({ shown: true, chars: 4, typing: false });
    });
});

describe("advance 규칙", () => {
    it("advanceByChar 는 한 글자씩, 끝을 넘지 않는다", () => {
        expect(advanceByChar("ab", 0)).toBe(1);
        expect(advanceByChar("ab", 2)).toBe(2);
    });

    it("advanceByLetters 는 공백을 건너뛰고 글자 n 개씩, 줄바꿈에서 멈춘다", () => {
        const step = advanceByLetters(2);
        expect(step("  ab cd", 0)).toBe(4);
        expect(step("a\nbc", 0)).toBe(2);
    });

    it("멈춘 규칙도 끝까지 간다 (무한 반복 방지)", () => {
        const stuck = compileTimeline({ steps: [{ id: "x", at: 0, typing: { text: "abc", interval: 1, advance: () => 0 } }] });
        expect(bootStateAt(stuck, Infinity).steps.x.chars).toBe(3);
    });
});

describe("bootStateKey", () => {
    it("보이는 상태가 같으면 같은 열쇠, 다르면 다른 열쇠", () => {
        const timeline = compileTimeline(def);
        expect(bootStateKey(bootStateAt(timeline, 201))).toBe(bootStateKey(bootStateAt(timeline, 205)));
        expect(bootStateKey(bootStateAt(timeline, 205))).not.toBe(bootStateKey(bootStateAt(timeline, 215)));
    });
});
