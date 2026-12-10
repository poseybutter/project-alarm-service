"use client";

import type { Inspection } from "@/features/inspections/api/inspectionsApi";
import {
    INSPECTION_STATUSES,
    type InspectionStatus,
    type summarizeTargets,
    type TargetFilter,
} from "@/features/inspections/inspectionStatus";

/** 선택한 점검 요약 — 진행률·상태 탭·대상 추가/여러 개 바꾸기/종료 */
export default function InspectionPanel({
    inspection,
    summary,
    filter,
    onFilter,
    canWrite,
    selectMode,
    onAdd,
    onToggleSelectMode,
    onToggleClosed,
}: {
    inspection: Inspection;
    summary: ReturnType<typeof summarizeTargets>;
    filter: TargetFilter;
    onFilter: (filter: TargetFilter) => void;
    canWrite: boolean;
    selectMode: boolean;
    onAdd: () => void;
    onToggleSelectMode: () => void;
    onToggleClosed: () => void;
}) {
    const closed = Boolean(inspection.closed_at);
    const editable = canWrite && !closed;
    const percent = summary.applicable > 0 ? Math.round((summary.done / summary.applicable) * 100) : 0;
    const tabs: { value: TargetFilter; label: string; count: number }[] = [
        { value: "", label: "전체", count: summary.total },
        ...INSPECTION_STATUSES.map((s: InspectionStatus) => ({ value: s, label: s, count: summary.counts[s] })),
    ];

    return (
        <section className="mb-3 rounded-xl border border-stone-200 bg-white p-4" aria-label={`점검 ${inspection.name}`}>
            <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                    <h2 className="flex items-center gap-2 text-base font-bold text-stone-800">
                        <span className="truncate">{inspection.name}</span>
                        {closed && <span className="shrink-0 rounded-md bg-stone-100 px-1.5 py-0.5 text-xs font-medium text-stone-500">종료</span>}
                    </h2>
                    <p className="mt-0.5 text-sm text-stone-500">
                        완료 {summary.done} / {summary.applicable}
                        {summary.counts["해당없음"] > 0 && ` (해당없음 ${summary.counts["해당없음"]} 제외)`}
                    </p>
                </div>
                {canWrite && (
                    <button
                        type="button"
                        onClick={onToggleClosed}
                        className="shrink-0 rounded-lg px-2 py-1 text-sm text-stone-500 hover:bg-stone-100"
                    >
                        {closed ? "다시 열기" : "점검 종료"}
                    </button>
                )}
            </div>

            <div
                className="mt-3 h-2 overflow-hidden rounded-full bg-stone-100"
                role="progressbar"
                aria-valuenow={percent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="점검 진행률"
            >
                <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${percent}%` }} />
            </div>

            <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="점검 상태">
                {tabs.map((t) => (
                    <button
                        key={t.label}
                        type="button"
                        role="tab"
                        aria-selected={filter === t.value}
                        onClick={() => onFilter(t.value)}
                        className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${
                            filter === t.value ? "bg-stone-800 text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200"
                        }`}
                    >
                        {t.label} <span className="opacity-70">{t.count}</span>
                    </button>
                ))}
            </div>

            {editable && (
                <div className="mt-3 grid grid-cols-2 gap-2">
                    <button
                        type="button"
                        onClick={onAdd}
                        className="flex items-center justify-center gap-1 rounded-xl bg-stone-800 py-2.5 text-sm font-bold text-white"
                    >
                        <i className="ri-add-line" aria-hidden />대상 추가
                    </button>
                    <button
                        type="button"
                        disabled={summary.total === 0}
                        onClick={onToggleSelectMode}
                        aria-pressed={selectMode}
                        className={`flex items-center justify-center gap-1 rounded-xl py-2.5 text-sm font-bold transition-colors disabled:opacity-40 ${
                            selectMode ? "bg-amber-500 text-white" : "bg-amber-50 text-amber-700 hover:bg-amber-100"
                        }`}
                    >
                        <i className="ri-checkbox-multiple-line" aria-hidden />
                        {selectMode ? "선택 끝내기" : "여러 개 바꾸기"}
                    </button>
                </div>
            )}
        </section>
    );
}
