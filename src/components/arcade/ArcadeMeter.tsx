/** 줄무늬 진행 막대 — EXP 등. value 는 0~100 */
export function ArcadeMeter({
    value,
    label,
    size = "md",
    tone = "exp",
}: {
    value: number;
    /** 화면 읽기 이름 (예: 「에이스 랭크 진행률 62%」) */
    label: string;
    size?: "sm" | "md";
    tone?: "exp" | "gold";
}) {
    const clamped = Math.min(Math.max(Math.round(value), 0), 100);
    return (
        <div
            className="arc-meter"
            data-size={size}
            data-tone={tone}
            role="progressbar"
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={clamped}
        >
            <div className="arc-meter-fill" style={{ width: `${clamped}%` }} />
        </div>
    );
}
