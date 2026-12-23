import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TerminalLine, codeLinesText, typedCodeRows, type TerminalCodeLine } from "./Terminal";
import { TerminalPrompt } from "./TerminalPrompt";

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

describe("TerminalPrompt", () => {
    const setup = (onAction = vi.fn()) => {
        render(
            <TerminalPrompt
                prompt="A:\>"
                label="명령 입력"
                commands={{ login: { action: "login" } }}
                unknownMessage="Bad command or file name"
                onAction={onAction}
            />,
        );
        return { input: screen.getByRole("textbox", { name: "명령 입력" }), onAction };
    };

    it("동작 명령은 실행한 뒤 그 줄에 입력을 남기고 잠근다 (새 프롬프트 없음)", () => {
        const { input, onAction } = setup();
        fireEvent.change(input, { target: { value: "login" } });
        fireEvent.keyDown(input, { key: "Enter" });
        expect(onAction).toHaveBeenCalledWith("login");
        expect(input).toHaveAttribute("readonly");
        expect(screen.getAllByText("login")).toHaveLength(1);

        fireEvent.keyDown(input, { key: "Enter" });
        expect(onAction).toHaveBeenCalledTimes(1);
    });

    it("대소문자·공백이 달라도 같은 명령으로 실행한다", () => {
        const { input, onAction } = setup();
        fireEvent.change(input, { target: { value: " Login " } });
        fireEvent.keyDown(input, { key: "Enter" });
        expect(onAction).toHaveBeenCalledWith("login");
    });

    it("모르는 명령은 안내 줄을 남긴다", () => {
        const { input, onAction } = setup();
        fireEvent.change(input, { target: { value: "dir" } });
        fireEvent.keyDown(input, { key: "Enter" });
        expect(onAction).not.toHaveBeenCalled();
        expect(screen.getByText("Bad command or file name")).toBeTruthy();
        expect(screen.getByText("dir")).toBeTruthy();
    });

    it("한글 조합 중 Enter 는 무시한다", () => {
        const { input, onAction } = setup();
        fireEvent.change(input, { target: { value: "login" } });
        fireEvent.keyDown(input, { key: "Enter", isComposing: true });
        expect(onAction).not.toHaveBeenCalled();
    });
});
