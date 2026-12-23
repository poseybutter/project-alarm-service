import { useId, type ReactNode } from "react";

/**
 * 화면 제목 프롬프트 — 「C:\[팀]> 화면 이름_」. 팀이 2개 이상이면 팀 이름 자리가 선택 상자(팀 전환), 1개면 글자.
 * 팀 목록·전환은 호출한 쪽이 넘긴다 (실제 화면은 AuthProvider, 견본은 가짜 팀).
 */
export function ArcadeTeamPrompt({
    teams,
    currentTeamId,
    teamName,
    screen,
    onSwitch,
    switching = false,
    error,
    switchLabel,
    headingLevel = 1,
}: {
    teams: readonly { id: string; name: string }[];
    currentTeamId: string | null;
    /** 팀이 하나일 때 보일 이름 (목록에 없을 때도) */
    teamName: string;
    screen: ReactNode;
    onSwitch?: (teamId: string) => void;
    switching?: boolean;
    error?: string | null;
    /** 선택 상자 이름 (화면 읽기) */
    switchLabel: string;
    headingLevel?: 1 | 2;
}) {
    const Heading = `h${headingLevel}` as const;
    const errorId = useId();
    const canSwitch = teams.length > 1 && currentTeamId !== null && onSwitch;
    return (
        <>
            <Heading className="arc-prompt">
                <span aria-hidden="true">C:\</span>
                {canSwitch ? (
                    <span className="arc-prompt-team" data-error={error ? true : undefined} title={error ?? undefined}>
                        <select
                            className="arc-prompt-select"
                            aria-label={switchLabel}
                            aria-describedby={error ? errorId : undefined}
                            value={currentTeamId}
                            disabled={switching}
                            onChange={(event) => onSwitch(event.target.value)}
                        >
                            {teams.map((team) => (
                                <option key={team.id} value={team.id}>
                                    {team.name}
                                </option>
                            ))}
                        </select>
                    </span>
                ) : (
                    <span>{teamName}</span>
                )}
                <span aria-hidden="true" className="arc-prompt-sep">
                    &gt;
                </span>
                {screen}
                <span className="arc-blink" aria-hidden="true">
                    _
                </span>
            </Heading>
            {canSwitch && error && (
                <p id={errorId} role="status" className="arc-prompt-error">
                    {error}
                </p>
            )}
        </>
    );
}
