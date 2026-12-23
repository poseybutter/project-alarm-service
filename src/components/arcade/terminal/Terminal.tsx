import type { ElementType, ReactNode } from "react";

/**
 * 터미널 부품 — 시안 「로그인 B안 — 터미널」. 색은 terminal.css(토큰), 보이는 시점은 `shown` 으로 받는다.
 * `shown={false}` 는 자리를 지킨 채 숨긴다 (부팅 연출 중 레이아웃이 흔들리지 않게).
 */

/** 보이는 시점 속성 — 정하지 않으면 항상 보인다 */
function shownAttr(shown: boolean | undefined) {
    return shown === false ? { "data-shown": "false" } : {};
}

/** 지금 글자까지만 자른다. visibleChars 가 없으면 전부 */
export function sliceVisible(text: string, visibleChars: number | undefined) {
    return visibleChars === undefined ? text : text.slice(0, Math.max(visibleChars, 0));
}

/** 깜빡이는 블록 커서 — 장식이라 화면 읽기에서 건너뛴다 */
export function TerminalCursor() {
    return (
        <span aria-hidden="true" className="arc-blink">
            █
        </span>
    );
}

/** 모니터 틀(베젤) + 화면 + 주사선 + 바닥 줄 */
export function TerminalFrame({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
    return (
        <div className="arc-term">
            <div className="arc-term-bezel">
                <main className="arc-term-screen">
                    <div aria-hidden="true" className="arc-term-scan" />
                    {children}
                </main>
            </div>
            {footer && <div className="arc-term-foot">{footer}</div>}
        </div>
    );
}

export type TerminalLineVariant = "default" | "bright" | "muted" | "info" | "warn" | "error";

/** 터미널 한 줄 — variant 로 색, box 로 테두리, tag 로 앞머리 표시 */
export function TerminalLine({
    as: Tag = "p",
    variant = "default",
    box,
    tag,
    tagBadge = false,
    gap,
    shown,
    role,
    children,
}: {
    as?: ElementType;
    variant?: TerminalLineVariant;
    box?: "solid" | "dashed";
    /** 앞머리 (예: 「[ ERR ]」, 「NEWBIE.TXT」) */
    tag?: string;
    /** 앞머리를 색이 채워진 이름표로 */
    tagBadge?: boolean;
    /** 아래 여백 */
    gap?: "sm" | "md" | "lg";
    shown?: boolean;
    role?: string;
    children: ReactNode;
}) {
    return (
        <Tag
            className="arc-term-line"
            data-variant={variant === "default" ? undefined : variant}
            data-box={box}
            data-gap={gap}
            role={role}
            {...shownAttr(shown)}
        >
            {tag && (
                <>
                    <span className="arc-term-tag" data-badge={tagBadge || undefined}>
                        {tagBadge ? <span>{tag}</span> : tag}
                    </span>{" "}
                </>
            )}
            {children}
        </Tag>
    );
}

/** 프롬프트 + 타이핑되는 명령 (예: 「A:\> login --team」) */
export function TerminalCommand({
    prompt,
    command,
    visibleChars,
    gap,
    shown,
}: {
    prompt: string;
    command?: string;
    visibleChars?: number;
    gap?: "sm" | "md" | "lg";
    shown?: boolean;
}) {
    return (
        <TerminalLine gap={gap} shown={shown}>
            {prompt}{" "}
            {command === undefined ? (
                <TerminalCursor />
            ) : (
                <span className="arc-term-typed">{sliceVisible(command, visibleChars)}</span>
            )}
        </TerminalLine>
    );
}

/** 아스키 아트 제목 — 화면 읽기는 label 만 읽는다 */
export function TerminalAsciiTitle({
    label,
    art,
    visibleChars,
    shown,
}: {
    label: string;
    art: string;
    visibleChars?: number;
    shown?: boolean;
}) {
    const rows = art.split("\n");
    const typed = sliceVisible(art, visibleChars).split("\n");
    const typing = visibleChars !== undefined && visibleChars < art.length;
    return (
        <h1 className="arc-term-ascii" aria-label={label} {...shownAttr(shown)}>
            <span className="arc-term-ascii-art" aria-hidden="true">
                {rows.map((_, i) => (
                    <span key={i} className="arc-term-ascii-row">
                        {typed[i] ?? ""}
                        {typing && i === typed.length - 1 && <TerminalCursor />}
                    </span>
                ))}
            </span>
        </h1>
    );
}

export type TerminalCodeKind = "key" | "value" | "comment" | "text" | "prompt";
export type TerminalCodeToken = { kind: TerminalCodeKind; text: string };
export type TerminalCodeLine = readonly TerminalCodeToken[];

/** 코드 줄들을 타이핑 텍스트 하나로 — 줄 끝마다 한 칸(줄바꿈)을 센다. 타임라인의 typing.text 로 쓴다 */
export function codeLinesText(lines: readonly TerminalCodeLine[]) {
    return lines.map((line) => line.map((token) => token.text).join("")).join("\n");
}

type TypedCodeRow = { tokens: TerminalCodeToken[]; caret: boolean };

/** visibleChars 까지 타이핑된 줄들과 커서 위치 — 줄 끝마다 한 칸을 센다 (codeLinesText 와 같은 셈) */
export function typedCodeRows(lines: readonly TerminalCodeLine[], visibleChars?: number): TypedCodeRow[] {
    const total = codeLinesText(lines).length;
    const typed = visibleChars ?? total;
    let left = typed;
    let caretPlaced = false;
    return lines.map((line, i) => {
        const tokens: TerminalCodeToken[] = [];
        for (const token of line) {
            if (left <= 0) break;
            const text = token.text.slice(0, left);
            left -= text.length;
            tokens.push({ kind: token.kind, text });
        }
        const caret = !caretPlaced && (left <= 0 || (typed >= total && i === lines.length - 1));
        if (caret) caretPlaced = true;
        left -= 1;
        return { tokens, caret };
    });
}

/** 줄 번호가 붙은 코드 상자 — 토큰 kind 별 색, visibleChars 까지 타이핑 */
export function TerminalCode({
    label,
    lines,
    visibleChars,
    action,
    shown,
}: {
    label: string;
    lines: readonly TerminalCodeLine[];
    visibleChars?: number;
    /** 오른쪽 위 버튼 자리 (예: 건너뛰기) */
    action?: ReactNode;
    shown?: boolean;
}) {
    const rows = typedCodeRows(lines, visibleChars);

    return (
        <div className="arc-term-code" {...shownAttr(shown)}>
            <span aria-hidden="true" className="arc-term-code-label">
                [ {label} ]
            </span>
            {action}
            <div aria-hidden="true">
                {rows.map((row, i) => (
                    <div key={i} className="arc-term-code-row">
                        <span className="arc-term-code-no">{i + 1}</span>
                        {row.tokens.map((token, j) => (
                            <span key={j} data-kind={token.kind}>
                                {token.text}
                            </span>
                        ))}
                        {row.caret && <TerminalCursor />}
                    </div>
                ))}
            </div>
        </div>
    );
}

/** 코드 상자 오른쪽 위 작은 버튼 */
export function TerminalCodeAction({ onClick, children }: { onClick: () => void; children: ReactNode }) {
    return (
        <button type="button" className="arc-term-code-action" onClick={onClick}>
            {children}
        </button>
    );
}

/** 주 버튼 묶음 */
export function TerminalActions({ shown, children }: { shown?: boolean; children: ReactNode }) {
    return (
        <div className="arc-term-actions" {...shownAttr(shown)}>
            {children}
        </div>
    );
}

/** 주 버튼 — 키캡 + 라벨 + ▶. lure 면 누르라고 깜빡인다 */
export function TerminalAction({
    keyLabel,
    lure = false,
    onClick,
    children,
}: {
    keyLabel?: string;
    lure?: boolean;
    onClick: () => void;
    children: ReactNode;
}) {
    return (
        <button type="button" className="arc-term-action" data-lure={lure || undefined} onClick={onClick}>
            {keyLabel && (
                <span aria-hidden="true" className="arc-term-action-key">
                    {keyLabel}
                </span>
            )}
            <span className="arc-term-action-label">{children}</span>
            <span aria-hidden="true" className="arc-term-action-arrow">
                ▶
            </span>
        </button>
    );
}
