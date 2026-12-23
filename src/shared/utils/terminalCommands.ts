/**
 * 터미널 명령 해석 — 입력 한 줄을 명령 목록과 맞춰 결과를 돌려주는 순수 함수.
 * 명령 목록은 화면 대본(content)에 두고, 실행(로그인 등)은 결과의 action 을 받은 화면이 맡는다.
 */

export type TerminalCommandDef<A extends string> =
    /** 화면 동작 실행 */
    | { action: A }
    /** 줄 출력 */
    | { output: readonly string[] };

export type TerminalCommandRegistry<A extends string> = Readonly<Record<string, TerminalCommandDef<A>>>;

export type TerminalCommandResult<A extends string> =
    | { type: "empty" }
    | { type: "unknown"; input: string }
    | { type: "action"; action: A }
    | { type: "output"; lines: readonly string[] };

/** 명령 이름 비교 기준 — 앞뒤 공백 무시, 대소문자 무시 */
export function normalizeCommand(input: string) {
    return input.trim().toLowerCase();
}

export function runTerminalCommand<A extends string>(
    registry: TerminalCommandRegistry<A>,
    input: string,
): TerminalCommandResult<A> {
    const name = normalizeCommand(input);
    if (!name) return { type: "empty" };
    if (!Object.hasOwn(registry, name)) return { type: "unknown", input: input.trim() };
    const command = registry[name];
    return "action" in command ? { type: "action", action: command.action } : { type: "output", lines: command.output };
}
