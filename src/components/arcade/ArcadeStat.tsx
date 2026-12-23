import type { ReactNode } from "react";

/** 큰 숫자 + 작은 이름 칸 (예: 이번 달 EXP). 여러 개는 .arc-stats 로 묶는다 */
export function ArcadeStat({ value, label }: { value: ReactNode; label: ReactNode }) {
    return (
        <div className="arc-stat">
            <span className="arc-stat-value">{value}</span>
            <span className="arc-stat-label">{label}</span>
        </div>
    );
}
