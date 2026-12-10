"use client";

import { useState } from "react";
import type { TargetStatusInput } from "@/features/inspections/api/inspectionsApi";
import {
    INSPECTION_NOTE_MAX,
    INSPECTION_STATUSES,
    INSPECTION_STATUS_STYLES,
    resolveCheckedAt,
    type InspectionStatus,
} from "@/features/inspections/inspectionStatus";

/** 점검 상태·점검일(·메모) 입력 — 행 단위 편집과 일괄 변경이 함께 쓴다 */
export default function InspectionStatusForm({
    initialStatus,
    initialCheckedAt,
    initialNote,
    showNote,
    today,
    saving,
    onSubmit,
    onCancel,
}: {
    initialStatus: InspectionStatus;
    initialCheckedAt: string | null;
    initialNote?: string | null;
    /** 일괄 변경은 메모를 건드리지 않는다 */
    showNote: boolean;
    today: string;
    saving: boolean;
    onSubmit: (input: TargetStatusInput) => void;
    onCancel: () => void;
}) {
    const [status, setStatus] = useState<InspectionStatus>(initialStatus);
    const [checkedAt, setCheckedAt] = useState(initialCheckedAt ?? "");
    const [note, setNote] = useState(initialNote ?? "");

    function pickStatus(next: InspectionStatus) {
        setStatus(next);
        if (next === "완료" && !checkedAt) setCheckedAt(today);
    }

    function submit() {
        onSubmit({
            status,
            checkedAt: resolveCheckedAt(status, checkedAt, today),
            ...(showNote ? { note } : {}),
        });
    }

    return (
        <div className="space-y-2.5" onClick={(e) => e.stopPropagation()}>
            <div className="grid grid-cols-2 gap-1">
                {INSPECTION_STATUSES.map((s) => (
                    <button
                        key={s}
                        type="button"
                        onClick={() => pickStatus(s)}
                        aria-pressed={status === s}
                        className={`rounded-md px-2 py-1.5 text-[11px] font-medium transition-all ${INSPECTION_STATUS_STYLES[s]} ${
                            status === s ? "ring-2 ring-stone-800" : "opacity-70 hover:opacity-100"
                        }`}
                    >
                        {s}
                    </button>
                ))}
            </div>
            <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-stone-500">
                    점검일{status === "완료" && <span className="text-red-500"> *</span>}
                </span>
                <input
                    type="date"
                    value={checkedAt}
                    max={today}
                    onChange={(e) => setCheckedAt(e.target.value)}
                    className="w-full rounded-md border border-stone-200 px-2 py-1.5 text-xs"
                />
            </label>
            {showNote && (
                <label className="block">
                    <span className="mb-1 block text-[11px] font-medium text-stone-500">메모</span>
                    <textarea
                        value={note}
                        maxLength={INSPECTION_NOTE_MAX}
                        rows={2}
                        onChange={(e) => setNote(e.target.value)}
                        className="w-full resize-none rounded-md border border-stone-200 px-2 py-1.5 text-xs"
                    />
                </label>
            )}
            <div className="flex justify-end gap-1.5">
                <button type="button" onClick={onCancel} className="rounded-md px-2.5 py-1 text-[11px] text-stone-500 hover:bg-stone-100">
                    취소
                </button>
                <button
                    type="button"
                    disabled={saving}
                    onClick={submit}
                    className="rounded-md bg-stone-800 px-2.5 py-1 text-[11px] font-bold text-white disabled:opacity-50"
                >
                    {saving ? "저장 중…" : "저장"}
                </button>
            </div>
        </div>
    );
}
