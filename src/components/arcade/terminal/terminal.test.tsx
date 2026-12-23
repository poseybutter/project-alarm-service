import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { TerminalLine, codeLinesText, typedCodeRows, type TerminalCodeLine } from "./Terminal";

/** 터미널 부품 — 타이핑 계산과 줄 속성 */

const lines: TerminalCodeLine[] = [
    [
        { kind: "key", text: "ab" },
        { kind: "value", text: "cd" },
    ],
    [{ kind: "text", text: "ef" }],
];

describe("typedCodeRows", () => {
    it("codeLinesText 는 줄 끝마다 한 칸(줄바꿈)을 센다", () => {
        expect(codeLinesText(lines)).toBe("abcd\nef");
    });

    it("보인 글자까지 토큰을 자르고 커서는 타이핑 중인 줄에 둔다", () => {
        const rows = typedCodeRows(lines, 3);
        expect(rows[0].tokens).toEqual([
            { kind: "key", text: "ab" },
            { kind: "value", text: "c" },
        ]);
        expect(rows[0].caret).toBe(true);
        expect(rows[1]).toEqual({ tokens: [], caret: false });
    });

    it("줄바꿈 한 칸을 지나야 다음 줄이 시작된다", () => {
        expect(typedCodeRows(lines, 5)[1].tokens).toEqual([]);
        expect(typedCodeRows(lines, 6)[1].tokens).toEqual([{ kind: "text", text: "e" }]);
    });

    it("다 보이면 커서는 마지막 줄 끝에 남는다", () => {
        const rows = typedCodeRows(lines);
        expect(rows.map((r) => r.caret)).toEqual([false, true]);
    });
});

describe("TerminalLine", () => {
    it("variant·box·순서 대기 상태를 속성으로 남기고, 앞머리를 붙인다", () => {
        render(
            <TerminalLine variant="error" box="solid" tag="[ ERR ]" shown={false} role="alert">
                실패
            </TerminalLine>,
        );
        const line = screen.getByRole("alert", { hidden: true });
        expect(line.dataset.variant).toBe("error");
        expect(line.dataset.box).toBe("solid");
        expect(line.dataset.shown).toBe("false");
        expect(line.textContent).toBe("[ ERR ] 실패");
    });

    it("기본 variant 와 보이는 상태는 속성을 남기지 않는다", () => {
        render(<TerminalLine>보통</TerminalLine>);
        const line = screen.getByText("보통");
        expect(line.dataset.variant).toBeUndefined();
        expect(line.dataset.shown).toBeUndefined();
    });
});
