"use client";

import { useMemo } from "react";
import {
    TerminalAction,
    TerminalActions,
    TerminalAsciiTitle,
    TerminalCode,
    TerminalCodeAction,
    TerminalCommand,
    TerminalFrame,
    TerminalLine,
    TerminalPrompt,
} from "@/components/arcade/terminal";
import { useBootSequence } from "@/hooks/useBootSequence";
import { useGlobalShortcut } from "@/hooks/useGlobalShortcut";
import { copyrightNotice } from "@/shared/appInfo";
import { STORAGE_KEYS } from "@/shared/utils/browserStorage";
import { LOGIN_STEP, buildLoginScript } from "../content/loginScript";

/**
 * 로그인 화면 — 터미널 부품 + 로그인 대본 조합. 문구·순서는 content/loginScript.ts.
 * 오류·팀 가입 링크가 있으면 연출 없이 바로 보여 준다 (안내를 기다리게 하지 않는다).
 */
export function LoginScreen({
    errorMessage,
    hasJoinLink,
    onLogin,
}: {
    errorMessage: string | null;
    hasJoinLink: boolean;
    onLogin: () => void;
}) {
    const script = useMemo(() => buildLoginScript({ hasJoinLink }), [hasJoinLink]);
    const boot = useBootSequence(script.timeline, {
        skip: Boolean(errorMessage) || hasJoinLink,
        persistKey: STORAGE_KEYS.loginBootSeen,
    });
    const step = (id: string) => boot.steps[id];

    useGlobalShortcut(script.shortcut.key, onLogin, { enabled: boot.done });

    return (
        <TerminalFrame
            footer={
                <>
                    <span>{script.shortcut.hint}</span>
                    <span aria-hidden="true">·</span>
                    <span>{copyrightNotice()}</span>
                </>
            }
        >
            <TerminalLine gap="md" shown={step(LOGIN_STEP.memory).shown}>
                {script.memoryCheck}
            </TerminalLine>

            <TerminalAsciiTitle
                label={script.logo.label}
                art={script.logo.art}
                visibleChars={step(LOGIN_STEP.logo).chars}
                shown={step(LOGIN_STEP.logo).shown}
            />

            <TerminalCommand
                prompt={script.prompt}
                command={script.command}
                visibleChars={step(LOGIN_STEP.commandText).chars}
                gap="sm"
                shown={step(LOGIN_STEP.command).shown}
            />

            <TerminalCode
                label={script.config.label}
                lines={script.config.lines}
                visibleChars={step(LOGIN_STEP.configText).chars}
                shown={step(LOGIN_STEP.config).shown}
                action={
                    boot.done ? undefined : (
                        <TerminalCodeAction onClick={boot.skip}>{script.skipLabel}</TerminalCodeAction>
                    )
                }
            />

            {errorMessage && (
                <TerminalLine variant="error" box="solid" gap="md" tag={script.errorTag} role="alert">
                    {errorMessage}
                </TerminalLine>
            )}
            {hasJoinLink && (
                <TerminalLine variant="info" box="dashed" gap="md" tag={script.joinNotice.tag}>
                    {script.joinNotice.text}
                </TerminalLine>
            )}

            <TerminalLine gap="md" shown={step(LOGIN_STEP.ask).shown}>
                {script.ask}
            </TerminalLine>

            <TerminalActions shown={step(LOGIN_STEP.actions).shown}>
                <TerminalAction keyLabel={script.action.key} lure={boot.done} onClick={onLogin}>
                    {script.action.label}
                </TerminalAction>
                <TerminalLine variant="warn" box="dashed" tag={script.newbie.tag} tagBadge>
                    {script.newbie.text}
                </TerminalLine>
                <TerminalLine variant="muted">
                    <strong>{script.internal.strong}</strong> {script.internal.text}
                </TerminalLine>
            </TerminalActions>

            <TerminalPrompt
                prompt={script.prompt}
                label={script.terminal.label}
                commands={script.terminal.commands}
                unknownMessage={script.terminal.unknownMessage}
                onAction={(action) => {
                    if (action === "login") onLogin();
                }}
                disabled={!boot.done}
                shown={step(LOGIN_STEP.cursor).shown}
            />
        </TerminalFrame>
    );
}
