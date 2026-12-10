"use client";

import { STATUS_BRIEF_GROUPS, type summarizeProgress } from "@/features/report/briefCards";
import { STATUS_DOT_COLOR } from "./StatusFilterChips";

type Progress = ReturnType<typeof summarizeProgress>;

/**
 * 임베드 진행 요약 — 완료율(큰 숫자) + 상태 비율 막대 + 상태 카드(누르면 필터).
 * 색만으로 뜻을 전하지 않도록 막대 조각·카드 모두 상태 이름과 숫자를 함께 둔다.
 * 상태 색은 dataviz 검증(CVD 인접 ΔE ≥ 13.9) 통과 값 — 시작 전 회색은 중립 의미로 채도 낮게 둔다
 */
export default function ProgressOverview({
    progress,
    selected,
    onChange,
}: {
    progress: Progress;
    selected: string[];
    onChange: (next: string[]) => void;
}) {
    const { total, done, rate, counts } = progress;
    const segments = STATUS_BRIEF_GROUPS.map((g) => ({ key: g.key, count: counts[g.key] ?? 0 })).filter((s) => s.count > 0);

    function toggle(key: string) {
        onChange(selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key]);
    }

    return (
        <section className="rounded-2xl bg-gray-50 p-5" aria-label="진행 요약">
            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
                <div>
                    <p className="text-sm font-semibold text-gray-500">이번 기간 완료율</p>
                    <p className="mt-1 flex items-baseline gap-2">
                        <span className="text-[44px] font-bold leading-none tracking-tight tabular-nums text-gray-900">{rate}%</span>
                        <span className="text-[15px] font-medium text-gray-500">
                            {total}건 중 <span className="tabular-nums">{done}</span>건 완료
                        </span>
                    </p>
                </div>
                {selected.length > 0 && (
                    <button
                        type="button"
                        onClick={() => onChange([])}
                        className="h-9 rounded-full bg-white px-3.5 text-[15px] font-semibold text-gray-700 shadow-sm hover:bg-gray-100"
                    >
                        전체 보기
                    </button>
                )}
            </div>

            {total > 0 && (
                <div className="mt-4 flex h-3 w-full gap-[2px] overflow-hidden rounded-full" role="img" aria-label={segmentsLabel(segments, total)}>
                    {segments.map((s) => (
                        <span
                            key={s.key}
                            title={`${s.key} ${s.count}건 (${Math.round((s.count / total) * 100)}%)`}
                            className={`h-full transition-opacity first:rounded-l-full last:rounded-r-full hover:opacity-80 ${STATUS_DOT_COLOR[s.key] ?? "bg-gray-300"} ${
                                selected.length > 0 && !selected.includes(s.key) ? "opacity-25" : ""
                            }`}
                            style={{ width: `${(s.count / total) * 100}%` }}
                        />
                    ))}
                </div>
            )}

            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5" role="group" aria-label="상태 필터">
                {STATUS_BRIEF_GROUPS.map((g) => {
                    const count = counts[g.key] ?? 0;
                    const on = selected.includes(g.key);
                    return (
                        <button
                            key={g.key}
                            type="button"
                            aria-pressed={on}
                            onClick={() => toggle(g.key)}
                            className={`rounded-xl px-3.5 py-3 text-left transition-all ${
                                on ? "bg-gray-900 text-white" : "bg-white text-gray-900 shadow-[0_1px_2px_rgba(0,0,0,0.04)] hover:bg-gray-100"
                            }`}
                        >
                            <span className={`flex items-center gap-1.5 text-[13px] font-semibold ${on ? "text-gray-300" : "text-gray-500"}`}>
                                <span className={`h-2 w-2 rounded-full ${STATUS_DOT_COLOR[g.key] ?? "bg-gray-300"}`} aria-hidden />
                                {g.key}
                            </span>
                            <span className={`mt-1 block text-[22px] font-bold leading-tight tabular-nums ${count === 0 && !on ? "text-gray-300" : ""}`}>
                                {count}
                            </span>
                        </button>
                    );
                })}
            </div>
        </section>
    );
}

/** 칸별 완료 막대 — 칸 제목 옆 */
export function SectionProgress({ progress }: { progress: Progress }) {
    if (progress.total === 0) return null;
    return (
        <span className="ml-auto flex items-center gap-2">
            <span className="text-[13px] font-medium tabular-nums text-gray-500">
                완료 {progress.done}/{progress.total}
            </span>
            <span
                className="h-1.5 w-16 overflow-hidden rounded-full bg-gray-200"
                role="meter"
                aria-valuenow={progress.rate}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="칸 완료율"
            >
                <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${progress.rate}%` }} />
            </span>
        </span>
    );
}

function segmentsLabel(segments: { key: string; count: number }[], total: number) {
    return `상태 비율: ${segments.map((s) => `${s.key} ${s.count}건 ${Math.round((s.count / total) * 100)}%`).join(", ")}`;
}
