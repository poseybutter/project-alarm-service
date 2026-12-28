import { useId, type ReactNode } from "react";

/** 켜고 끄는 스위치 — 이름은 굵게, 설명은 아래 작은 글씨. 설명은 aria-describedby 로 연결한다 */
export function ArcadeSwitch({
    checked,
    onChange,
    label,
    help,
    disabled = false,
}: {
    checked: boolean;
    onChange: (checked: boolean) => void;
    label: ReactNode;
    help?: ReactNode;
    disabled?: boolean;
}) {
    const labelId = useId();
    const helpId = useId();
    return (
        <div className="arc-switch">
            <button
                type="button"
                role="switch"
                aria-checked={checked}
                aria-labelledby={labelId}
                aria-describedby={help ? helpId : undefined}
                disabled={disabled}
                className="arc-switch-track"
                onClick={() => onChange(!checked)}
            >
                <span className="arc-switch-thumb" />
            </button>
            <span className="arc-switch-text">
                <b id={labelId}>{label}</b>
                {help && (
                    <span id={helpId} className="arc-switch-help">
                        {help}
                    </span>
                )}
            </span>
        </div>
    );
}
