import type { SelectHTMLAttributes } from "react";

/**
 * 기본 선택 상자(native select) — 키보드·화면 읽기·모바일 선택 창을 브라우저에 맡긴다.
 * tone 은 data-tone 으로 넘겨 CSS 가 바탕색을 고르게 한다 (예: 업무 상태 키).
 */
export function ArcadeSelect({
    options,
    tone,
    className = "",
    ...rest
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, "children"> & {
    options: readonly { value: string; label?: string }[];
    tone?: string;
}) {
    return (
        <select className={`arc-select ${className}`} data-tone={tone} {...rest}>
            {options.map((option) => (
                <option key={option.value} value={option.value}>
                    {option.label ?? option.value}
                </option>
            ))}
        </select>
    );
}
