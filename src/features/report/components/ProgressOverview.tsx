"use client";

import { useEffect, useRef, useState } from "react";
import { STATUS_BRIEF_GROUPS, type summarizeProgress } from "@/features/report/briefCards";
import { STATUS_DOT_COLOR } from "./StatusFilterChips";

type Progress = ReturnType<typeof summarizeProgress>;

/**
 * 임베드 상태별 업무 요약 — 상태 비율 막대만 둔다.
 * 색 조각을 누르면(또는 키보드로 고르면) 위에 툴팁으로 상태 이름·건수·비율을 보여 주고, 툴팁에서 그 상태만 볼 수 있다.
 * 색만으로 뜻을 전하지 않도록 툴팁·화면 낭독용 라벨에 상태 이름을 둔다.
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
    const { total, counts } = progress;
    const segments = STATUS_BRIEF_GROUPS.map((g) => ({ key: g.key, count: counts[g.key] ?? 0 })).filter((s) => s.count > 0);
    const [openKey, setOpenKey] = useState<string | null>(null);
    const barRef = useRef<HTMLDivElement>(null);

    // 막대 밖을 누르면 툴팁을 닫는다
    useEffect(() => {
        if (!openKey) return;
        function handle(e: MouseEvent) {
            if (barRef.current && !barRef.current.contains(e.target as Node)) setOpenKey(null);
        }
        document.addEventListener("mousedown", handle);
        return () => document.removeEventListener("mousedown", handle);
    }, [openKey]);

    function toggle(key: string) {
        onChange(selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key]);
    }

    return (
        <section className="rounded-2xl bg-gray-50 p-5" aria-label="상태별 업무">
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                <p className="flex items-baseline gap-2">
                    <span className="text-[17px] font-bold text-gray-900">상태별 업무</span>
                    <span className="text-[15px] font-medium text-gray-500">
                        총 <span className="tabular-nums">{total}</span>건
                    </span>
                </p>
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
                // 툴팁이 막대 위로 나오도록 overflow 를 자르지 않고, 양 끝 조각만 둥글게 한다
                <div ref={barRef} className="mt-3 flex h-4 w-full gap-[2px]" role="group" aria-label={segmentsLabel(segments, total)}>
                    {segments.map((s) => {
                        const percent = Math.round((s.count / total) * 100);
                        const open = openKey === s.key;
                        const on = selected.includes(s.key);
                        // 양 끝 조각은 툴팁을 막대 안쪽으로 붙여 화면 밖으로 넘치지 않게
                        const edge = segments.length > 1 && s === segments[0] ? "start" : segments.length > 1 && s === segments[segments.length - 1] ? "end" : "center";
                        return (
                            <div key={s.key} className="relative h-full" style={{ width: `${(s.count / total) * 100}%` }}>
                                <button
                                    type="button"
                                    aria-expanded={open}
                                    aria-label={`${s.key} ${s.count}건 ${percent}%`}
                                    onClick={() => setOpenKey(open ? null : s.key)}
                                    className={`block h-full w-full transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-900 ${
                                        STATUS_DOT_COLOR[s.key] ?? "bg-gray-300"
                                    } ${s === segments[0] ? "rounded-l-full" : ""} ${s === segments[segments.length - 1] ? "rounded-r-full" : ""} ${
                                        selected.length > 0 && !on ? "opacity-25" : ""
                                    }`}
                                />
                                {open && (
                                    <div
                                        role="tooltip"
                                        className={`absolute bottom-full z-20 mb-2 w-max max-w-[14rem] rounded-xl ${edge === "start" ? "left-0" : edge === "end" ? "right-0" : "left-1/2 -translate-x-1/2"} bg-gray-900 px-3 py-2 text-white shadow-lg`}
                                    >
                                        <p className="flex items-center gap-1.5 text-sm font-semibold">
                                            <span className={`h-2 w-2 rounded-full ${STATUS_DOT_COLOR[s.key] ?? "bg-gray-300"}`} aria-hidden />
                                            {s.key}
                                            <span className="tabular-nums font-medium text-gray-300">
                                                {s.count}건 · {percent}%
                                            </span>
                                        </p>
                                        <button
                                            type="button"
                                            onClick={() => { toggle(s.key); setOpenKey(null); }}
                                            className="mt-1.5 w-full rounded-lg bg-white/10 px-2 py-1 text-[13px] font-semibold hover:bg-white/20"
                                        >
                                            {on ? "필터에서 빼기" : "이 상태만 보기"}
                                        </button>
                                        <span className={`absolute top-full border-x-[6px] ${edge === "start" ? "left-3" : edge === "end" ? "right-3" : "left-1/2 -translate-x-1/2"} border-t-[6px] border-x-transparent border-t-gray-900`} aria-hidden />
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
            {selected.length > 0 && (
                <p className="mt-3 text-[15px] text-gray-500">
                    <span className="font-semibold text-gray-800">{selected.join(", ")}</span>만 보는 중
                </p>
            )}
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
