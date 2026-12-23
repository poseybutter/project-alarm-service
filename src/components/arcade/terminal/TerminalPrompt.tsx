"use client";

import { useId, useState, type KeyboardEvent } from "react";
import { runTerminalCommand, type TerminalCommandRegistry } from "@/shared/utils/terminalCommands";
import { TerminalCursor, TerminalLine } from "./Terminal";

type HistoryEntry = { id: number; input: string; lines: readonly string[] };

/**
 * 입력되는 프롬프트 줄 — 명령을 치고 Enter 로 실행한다. 지난 입력과 출력은 위에 쌓인다.
 * 입력칸은 투명하게 겹쳐 두고 글자·블록 커서는 터미널 글씨로 그린다.
 * 자동 포커스하지 않는다 (눌러야 입력). 한글 조합 중 Enter 는 무시한다.
 */
export function TerminalPrompt<A extends string>({
    prompt,
    label,
    commands,
    unknownMessage,
    onAction,
    disabled = false,
    maxHistory = 5,
    shown,
}: {
    prompt: string;
    /** 입력칸 이름 (화면 읽기용) */
    label: string;
    commands: TerminalCommandRegistry<A>;
    /** 모르는 명령일 때 출력 줄 */
    unknownMessage: string;
    onAction: (action: A) => void;
    disabled?: boolean;
    /** 위에 남겨 둘 지난 입력 수 */
    maxHistory?: number;
    shown?: boolean;
}) {
    const inputId = useId();
    const [value, setValue] = useState("");
    const [history, setHistory] = useState<HistoryEntry[]>([]);

    function record(input: string, lines: readonly string[]) {
        setHistory((prev) => [...prev, { id: (prev.at(-1)?.id ?? 0) + 1, input, lines }].slice(-maxHistory));
    }

    function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
        if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        const result = runTerminalCommand(commands, value);
        setValue("");
        switch (result.type) {
            case "action":
                record(value, []);
                onAction(result.action);
                break;
            case "output":
                record(value, result.lines);
                break;
            case "unknown":
                record(value, [unknownMessage]);
                break;
            case "empty":
                record("", []);
                break;
        }
    }

    return (
        <div className="arc-term-prompt" {...(shown === false ? { "data-shown": "false" } : {})}>
            {history.map((entry) => (
                <div key={entry.id}>
                    <TerminalLine>
                        {prompt} <span className="arc-term-typed">{entry.input}</span>
                    </TerminalLine>
                    {entry.lines.map((line, i) => (
                        <TerminalLine key={i} role="status">
                            {line}
                        </TerminalLine>
                    ))}
                </div>
            ))}
            <label htmlFor={inputId} className="arc-term-prompt-line">
                {prompt} <span className="arc-term-typed">{value}</span>
                <TerminalCursor />
                <input
                    id={inputId}
                    className="arc-term-prompt-input"
                    aria-label={label}
                    value={value}
                    disabled={disabled}
                    onChange={(event) => setValue(event.target.value)}
                    onKeyDown={onKeyDown}
                    autoComplete="off"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    enterKeyHint="go"
                />
            </label>
        </div>
    );
}
