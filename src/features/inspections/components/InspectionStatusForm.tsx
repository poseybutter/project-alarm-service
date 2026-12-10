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

/** 점검 상태·점검일(·메모) 입력 — 단건 시트와 일괄 시트가 함께 쓴다. 저장 버튼은 시트 footer 에 둔다 */
export default function InspectionStatusForm({
    formId,
    initialStatus,
    initialCheckedAt,
    initialNote,
    showNote,
    today,
    onSubmit,
}: {
    /** footer 의 저장 버튼과 연결하는 form id */
    formId: string;
    initialStatus: InspectionStatus;
    initialCheckedAt: string | null;
    initialNote?: string | null;
    /** 일괄 변경은 메모를 건드리지 않는다 */
    showNote: boolean;
    today: string;
    onSubmit: (input: TargetStatusInput) => void;
}) {
    const [status, setStatus] = useState<InspectionStatus>(initialStatus);
    const [checkedAt, setCheckedAt] = useState(initialCheckedAt ?? "");
    const [note, setNote] = useState(initialNote ?? "");

    function pickStatus(next: InspectionStatus) {
        setStatus(next);
        if (next === "완료" && !checkedAt) setCheckedAt(today);
    }

    return (
        <form
            id={formId}
            className="space-y-4"
            onSubmit={(e) => {
                e.preventDefault();
                onSubmit({
                    status,
                    checkedAt: resolveCheckedAt(status, checkedAt, today),
                    ...(showNote ? { note } : {}),
                });
            }}
        >
            <fieldset>
                <legend className="mb-2 text-sm font-medium text-stone-600">상태</legend>
                <div className="grid grid-cols-2 gap-2">
                    {INSPECTION_STATUSES.map((s) => (
                        <button
                            key={s}
                            type="button"
                            onClick={() => pickStatus(s)}
                            aria-pressed={status === s}
                            className={`rounded-xl py-3 text-sm font-bold transition-all ${INSPECTION_STATUS_STYLES[s]} ${
                                status === s ? "ring-2 ring-stone-800 ring-offset-1" : "opacity-60 hover:opacity-100"
                            }`}
                        >
                            {status === s && <i className="ri-check-line mr-1" aria-hidden />}
                            {s}
                        </button>
                    ))}
                </div>
            </fieldset>
            <label className="block">
                <span className="mb-2 block text-sm font-medium text-stone-600">
                    점검일{status === "완료" && <span className="text-red-500"> *</span>}
                </span>
                <input
                    type="date"
                    value={checkedAt}
                    max={today}
                    required={status === "완료"}
                    onChange={(e) => setCheckedAt(e.target.value)}
                    className="w-full rounded-xl border border-stone-200 px-3 py-2.5 text-sm"
                />
            </label>
            {showNote && (
                <label className="block">
                    <span className="mb-2 block text-sm font-medium text-stone-600">메모</span>
                    <textarea
                        value={note}
                        maxLength={INSPECTION_NOTE_MAX}
                        rows={3}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="조치 내용, 확인한 URL 등"
                        className="w-full resize-none rounded-xl border border-stone-200 px-3 py-2.5 text-sm"
                    />
                </label>
            )}
        </form>
    );
}
