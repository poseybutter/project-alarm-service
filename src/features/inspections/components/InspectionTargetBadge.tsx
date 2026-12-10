"use client";

import type { InspectionTarget } from "@/features/inspections/api/inspectionsApi";
import { formatCheckedAt, INSPECTION_STATUS_STYLES } from "@/features/inspections/inspectionStatus";

/** 목록 행의 점검 상태 — 누르면 상태 시트를 연다 */
export default function InspectionTargetBadge({
    target,
    onOpen,
}: {
    target: InspectionTarget;
    onOpen: () => void;
}) {
    const date = formatCheckedAt(target.checked_at);
    return (
        <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onOpen(); }}
            onKeyDown={(e) => e.stopPropagation()}
            aria-label={`점검 상태 ${target.status}${date ? `, 점검일 ${date}` : ""} — 자세히`}
            className={`flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold transition-opacity hover:opacity-80 ${INSPECTION_STATUS_STYLES[target.status]}`}
        >
            {target.status}
            {date && <span className="font-medium opacity-80">{date}</span>}
            <i className="ri-arrow-right-s-line" aria-hidden />
        </button>
    );
}
