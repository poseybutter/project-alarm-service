"use client";

import { STATUS_BRIEF_GROUPS } from "@/features/report/briefCards";

/** 상태 점 색 — 이모지 대신 쓰는 단색 표시 (리포트 화면·임베드 공용) */
export const STATUS_DOT_COLOR: Record<string, string> = {
    진행중: "bg-blue-500",
    "시작 전": "bg-stone-300",
    대기: "bg-amber-400",
    "지연/보류": "bg-red-500",
    완료: "bg-emerald-500",
};

/**
 * 상태 필터 칩 — 여러 개를 켜고 끈다. 아무것도 안 켜면 전체.
 * 업무가 없는 상태는 흐리게 두되 누를 수는 있다 (다른 칸에는 있을 수 있음)
 */
export default function StatusFilterChips({
    selected,
    counts,
    onChange,
    size = "sm",
}: {
    selected: string[];
    counts: Record<string, number>;
    onChange: (next: string[]) => void;
    /** sm: 앱 리포트 화면 · md: 노션 임베드 */
    size?: "sm" | "md";
}) {
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    const chip = size === "md" ? "h-9 px-3.5 text-[15px]" : "h-7 px-2.5 text-xs";

    function toggle(key: string) {
        onChange(selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key]);
    }

    return (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="상태 필터">
            <button
                type="button"
                aria-pressed={selected.length === 0}
                onClick={() => onChange([])}
                className={`inline-flex items-center gap-1.5 rounded-full font-semibold transition-colors ${chip} ${
                    selected.length === 0 ? "bg-stone-900 text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200"
                }`}
            >
                전체 <span className="tabular-nums opacity-60">{total}</span>
            </button>
            {STATUS_BRIEF_GROUPS.map((g) => {
                const on = selected.includes(g.key);
                const count = counts[g.key] ?? 0;
                return (
                    <button
                        key={g.key}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggle(g.key)}
                        className={`inline-flex items-center gap-1.5 rounded-full font-semibold transition-colors ${chip} ${
                            on
                                ? "bg-stone-900 text-white"
                                : `bg-stone-100 hover:bg-stone-200 ${count === 0 ? "text-stone-400" : "text-stone-600"}`
                        }`}
                    >
                        <span className={`h-2 w-2 rounded-full ${STATUS_DOT_COLOR[g.key] ?? "bg-stone-300"}`} aria-hidden />
                        {g.key}
                        <span className="tabular-nums opacity-60">{count}</span>
                    </button>
                );
            })}
        </div>
    );
}
