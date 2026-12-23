import type { KeyboardEvent, ReactNode } from "react";

const STEP: Readonly<Record<string, number>> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/**
 * 하나만 고르는 칩 묶음 (라디오 그룹) — 방향키로 포커스와 선택을 함께 옮기고, Tab 은 선택된 칩에만 멈춘다.
 * 아무것도 고르지 않았으면 첫 칩이 Tab 자리. 칩 앞 표시(색 점 등)는 renderMark 로.
 */
export function ArcadeChipGroup({
    label,
    labelledBy,
    options,
    value,
    onChange,
    disabled = false,
    renderMark,
}: {
    /** 묶음 이름 (labelledBy 가 없을 때) */
    label?: string;
    labelledBy?: string;
    options: readonly { value: string; label?: ReactNode }[];
    value: string;
    onChange: (value: string) => void;
    disabled?: boolean;
    renderMark?: (value: string) => ReactNode;
}) {
    const selectedIndex = options.findIndex((o) => o.value === value);
    const tabIndexOf = (i: number) => (i === (selectedIndex >= 0 ? selectedIndex : 0) ? 0 : -1);

    function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
        const step = STEP[event.key];
        if (!step) return;
        event.preventDefault();
        const next = (index + step + options.length) % options.length;
        onChange(options[next].value);
        (event.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
    }

    return (
        <div role="radiogroup" aria-label={labelledBy ? undefined : label} aria-labelledby={labelledBy} className="arc-chips">
            {options.map((option, i) => (
                <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={option.value === value}
                    tabIndex={tabIndexOf(i)}
                    disabled={disabled}
                    className="arc-chip"
                    onClick={() => onChange(option.value)}
                    onKeyDown={(event) => onKeyDown(event, i)}
                >
                    {renderMark?.(option.value)}
                    {option.label ?? option.value}
                </button>
            ))}
        </div>
    );
}
