import { codeLinesText, type TerminalCodeLine } from "@/components/arcade/terminal";
import { advanceByChar, advanceByLetters, type BootTimelineDef } from "@/shared/utils/bootSequence";
import type { TerminalCommandRegistry } from "@/shared/utils/terminalCommands";

/**
 * 로그인 터미널 대본 — 화면에 나오는 문구·로고·설정 코드와 부팅 타임라인.
 * 화면(LoginScreen)은 이 데이터를 그리기만 한다. 문구·순서·속도는 여기서만 고친다.
 * 기준: 디자인 시안 「로그인 B안 — 터미널」.
 */

/** 타임라인 단계 id — 화면이 단계별 상태를 찾을 때 쓴다 */
export const LOGIN_STEP = {
    memory: "memory",
    logo: "logo",
    command: "command",
    commandText: "commandText",
    config: "config",
    configText: "configText",
    ask: "ask",
    actions: "actions",
    cursor: "cursor",
} as const;

/** 마지막 프롬프트에서 칠 수 있는 명령 (숨은 기능). 화면은 action 만 받아 실행한다 */
export type LoginCommandAction = "login";

const COMMANDS: TerminalCommandRegistry<LoginCommandAction> = {
    login: { action: "login" },
};

/** 시각표 (ms). 시안과 같은 흐름: 로고 → 명령 → 설정 코드 → 버튼 */
const TIMING = {
    memoryAt: 100,
    logoAt: 800,
    logoStepMs: 18,
    logoLettersPerStep: 3,
    commandAt: 3000,
    commandTypeAt: 3100,
    commandCharMs: 108,
    configAt: 3700,
    configTypeAt: 3800,
    configCharMs: 28,
    askAt: 4900,
    actionsAt: 5100,
    cursorAt: 5400,
    /** 버튼이 다 나온 뒤 누르라고 깜빡이기 시작하는 시각 */
    lureAt: 5600,
} as const;

const LOGO_ART = [
    "    ____     ____    ____        __    ______   ______  ______",
    "   / __ \\   / __ \\  / __ \\      / /   / ____/  / ____/ /_  __/",
    "  / /_/ /  / /_/ / / / / / __  / /   / __/    / /       / /",
    " / ____/  / _, _/ / /_/ / / /_/ /   / /___   / /___    / /",
    "/_/      /_/ |_|  \\____/  \\____/   /_____/   \\____/   /_/",
    "",
    "              ___     __     ___     ____     __  ___",
    "             /   |   / /    /   |   / __ \\   /  |/  /",
    "            / /| |  / /    / /| |  / /_/ /  / /|_/ /",
    "           / ___ | / /___ / ___ | / _, _/  / /  / /",
    "          /_/  |_|/_____//_/  |_|/_/ |_|  /_/  /_/",
].join("\n");

const ACTION_LABEL = "[1] Google 계정으로 로그인";

function configLines(hasJoinLink: boolean): TerminalCodeLine[] {
    const team: TerminalCodeLine = hasJoinLink
        ? [
              { kind: "key", text: "team" },
              { kind: "text", text: "    = " },
              { kind: "value", text: '"초대 링크"' },
              { kind: "comment", text: "   # 처음 로그인하면 가입을 요청해요" },
          ]
        : [
              { kind: "key", text: "team" },
              { kind: "text", text: "    = " },
              { kind: "value", text: "null" },
              { kind: "comment", text: "   # 로그인하면 팀을 불러와요" },
          ];
    return [
        [
            { kind: "prompt", text: "$ " },
            { kind: "text", text: "cat team-quest.config" },
        ],
        [
            { kind: "key", text: "player" },
            { kind: "text", text: "  = " },
            { kind: "value", text: '"guest"' },
        ],
        team,
        [
            { kind: "key", text: "auth" },
            { kind: "text", text: "    = [" },
            { kind: "value", text: '"google"' },
            { kind: "text", text: "]" },
        ],
        [
            { kind: "prompt", text: "$ " },
            { kind: "text", text: "connect --auth google" },
        ],
        [
            { kind: "key", text: "[ OK ] " },
            { kind: "text", text: "연결됨 → " },
            { kind: "value", text: ACTION_LABEL },
            { kind: "text", text: "을 누르세요" },
        ],
    ];
}

export type LoginScript = ReturnType<typeof buildLoginScript>;

/** 상황(팀 가입 링크 여부)에 맞춰 대본을 조립한다 */
export function buildLoginScript({ hasJoinLink }: { hasJoinLink: boolean }) {
    const config = configLines(hasJoinLink);
    const command = "login --team";

    const timeline: BootTimelineDef = {
        steps: [
            { id: LOGIN_STEP.memory, at: TIMING.memoryAt },
            {
                id: LOGIN_STEP.logo,
                at: TIMING.logoAt,
                typing: {
                    text: LOGO_ART,
                    interval: TIMING.logoStepMs,
                    advance: advanceByLetters(TIMING.logoLettersPerStep),
                },
            },
            { id: LOGIN_STEP.command, at: TIMING.commandAt },
            {
                id: LOGIN_STEP.commandText,
                at: TIMING.commandTypeAt,
                typing: { text: command, interval: TIMING.commandCharMs, advance: advanceByChar },
            },
            { id: LOGIN_STEP.config, at: TIMING.configAt },
            {
                id: LOGIN_STEP.configText,
                at: TIMING.configTypeAt,
                typing: { text: codeLinesText(config), interval: TIMING.configCharMs, advance: advanceByChar },
            },
            { id: LOGIN_STEP.ask, at: TIMING.askAt },
            { id: LOGIN_STEP.actions, at: TIMING.actionsAt },
            { id: LOGIN_STEP.cursor, at: TIMING.cursorAt },
        ],
        holdUntil: TIMING.lureAt,
    };

    return {
        prompt: "A:\\>",
        memoryCheck: "640 KB OK",
        logo: { label: "PROJECT ALARM", art: LOGO_ART },
        command,
        config: { label: "team-quest.config", lines: config },
        skipLabel: "[건너뛰기]",
        errorTag: "[ ERR ]",
        joinNotice: {
            tag: "[ INFO ]",
            text: "팀 가입 링크로 들어왔어요. 처음 로그인하면 이 팀에 가입 요청이 전달돼요.",
        },
        ask: "> 인증 방법을 선택하세요",
        action: { key: "ENTER", label: ACTION_LABEL },
        newbie: { tag: "NEWBIE", text: "처음이라면 관리자 승인 후 입장할 수 있어요" },
        internal: { strong: "내부 전용", text: "워크스페이스 — 외부 접근은 감사 로그에 기록됩니다." },
        shortcut: { key: "Enter", hint: "Enter login" },
        terminal: {
            label: "터미널 명령 입력",
            commands: COMMANDS,
            unknownMessage: "Bad command or file name",
        },
        timeline,
    } as const;
}
