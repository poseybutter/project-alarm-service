"use client";

import { useId, useState, type KeyboardEvent } from "react";
import { runTerminalCommand, type TerminalCommandRegistry } from "@/shared/utils/terminalCommands";
import { TerminalCursor, TerminalLine } from "./Terminal";

type HistoryEntry = { id: number; input: string; lines: readonly string[] };

/**
 * 입력되는 프롬프트 줄 — 명령을 치고 Enter 로 실행한다. 지난 입력과 출력은 위에 쌓인다.
 * 입력칸은 투명하게 겹쳐 두고 글자·블록 커서는 터미널 글씨로 그린다.
 * 자동 포커스하지 않는다 (눌러야 입력). 한글 조합 중 Enter 는 무시한다.
 * 동작 명령(action)을 실행하면 그 줄에 입력을 남긴 채 잠근다.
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
    // 동작 명령을 실행한 뒤에는 그 줄을 그대로 두고 입력을 잠근다 (화면 전환 등을 기다리는 동안 새 프롬프트를 띄우지 않는다)
    const [running, setRunning] = useState<string | null>(null);
    const locked = disabled || running !== null;

    function record(input: string, lines: readonly string[]) {
        setHistory((prev) => [...prev, { id: (prev.at(-1)?.id ?? 0) + 1, input, lines }].slice(-maxHistory));
    }

    function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
        if (event.key !== "Enter" || event.nativeEvent.isComposing || locked) return;
        event.preventDefault();
        const result = runTerminalCommand(commands, value);
        if (result.type === "action") {
            setRunning(value);
            onAction(result.action);
            return;
        }
        setValue("");
        switch (result.type) {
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
                {prompt} <span className="arc-term-typed">{running ?? value}</span>
                {running === null && <TerminalCursor />}
                <input
                    id={inputId}
                    className="arc-term-prompt-input"
                    aria-label={label}
                    value={value}
                    disabled={disabled}
                    readOnly={running !== null}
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
