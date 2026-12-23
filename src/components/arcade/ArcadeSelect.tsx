import type { SelectHTMLAttributes } from "react";

/**
 * 기본 선택 상자(native select) — 키보드·화면 읽기·모바일 선택 창을 브라우저에 맡긴다.
 * 전역 스타일이 select 의 기본 모양(화살표)을 지우므로 감싼 칸에 아래 화살표를 그린다.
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
        <span className={`arc-select-wrap ${className}`}>
            <select className="arc-select" data-tone={tone} {...rest}>
                {options.map((option) => (
                    <option key={option.value} value={option.value}>
                        {option.label ?? option.value}
                    </option>
                ))}
            </select>
        </span>
    );
}
