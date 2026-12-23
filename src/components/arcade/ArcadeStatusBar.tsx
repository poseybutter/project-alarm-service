/**
 * 위쪽 상태 바 (좁은 화면) — 레벨·EXP 진행률·연속 출석·남은 미션. 넓은 화면에서는 같은 값이 도크에 있어 숨는다 (CSS).
 * 문구는 호출한 쪽이 넘긴다. 같은 값이 화면 다른 곳에도 있으면 hidden 으로 화면 읽기에서 뺀다.
 */
export function ArcadeStatusBar({
    level,
    exp,
    progress,
    items,
    hidden = false,
}: {
    /** 예: 「LV4」 */
    level: string;
    /** 예: 「EXP 62%」 */
    exp: string;
    progress: number;
    /** 오른쪽 작은 칸들 (예: 「🔥12」) */
    items: readonly { key: string; text: string; label?: string }[];
    hidden?: boolean;
}) {
    const clamped = Math.min(Math.max(Math.round(progress), 0), 100);
    return (
        <div className="arc-status" aria-hidden={hidden || undefined}>
            <span className="arc-status-level">{level}</span>
            <div className="arc-status-exp">
                <span>{exp}</span>
                <div className="arc-meter" data-size="sm">
                    <div className="arc-meter-fill" style={{ width: `${clamped}%` }} />
                </div>
            </div>
            {items.map((item) => (
                <span key={item.key} aria-label={item.label}>
                    {item.text}
                </span>
            ))}
        </div>
    );
}
