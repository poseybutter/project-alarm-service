"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { InspectionTarget, TargetStatusInput } from "@/features/inspections/api/inspectionsApi";
import { formatCheckedAt, INSPECTION_STATUS_STYLES } from "@/features/inspections/inspectionStatus";
import InspectionStatusForm from "./InspectionStatusForm";

const POPOVER_WIDTH = 240;

/** 목록 행의 점검 상태 — 편집 가능하면 눌러서 상태·점검일·메모를 바꾼다 */
export default function InspectionTargetBadge({
    target,
    editable,
    today,
    saving,
    onSave,
}: {
    target: InspectionTarget;
    editable: boolean;
    today: string;
    saving: boolean;
    onSave: (input: TargetStatusInput) => Promise<void>;
}) {
    // 카드가 overflow-hidden 이라 팝오버는 body 포털 + fixed 위치
    const [anchor, setAnchor] = useState<{ top: number; left: number } | null>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const popoverRef = useRef<HTMLDivElement>(null);
    const open = anchor !== null;

    useEffect(() => {
        if (!open) return;
        function handleDown(e: MouseEvent) {
            const t = e.target as Node;
            if (popoverRef.current?.contains(t) || buttonRef.current?.contains(t)) return;
            setAnchor(null);
        }
        function handleScroll(e: Event) {
            if (popoverRef.current?.contains(e.target as Node)) return;
            setAnchor(null);
        }
        document.addEventListener("mousedown", handleDown);
        window.addEventListener("scroll", handleScroll, true);
        return () => {
            document.removeEventListener("mousedown", handleDown);
            window.removeEventListener("scroll", handleScroll, true);
        };
    }, [open]);

    function toggle() {
        if (open) return setAnchor(null);
        const rect = buttonRef.current?.getBoundingClientRect();
        if (!rect) return;
        const left = Math.max(16, Math.min(rect.right - POPOVER_WIDTH, window.innerWidth - POPOVER_WIDTH - 16));
        setAnchor({ top: rect.bottom + 4, left });
    }

    const meta = [formatCheckedAt(target.checked_at), target.status === "완료" ? target.updated_by_name : null]
        .filter(Boolean)
        .join(" ");
    const content = (
        <>
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${INSPECTION_STATUS_STYLES[target.status]}`}>
                {target.status}
            </span>
            {meta && <span className="hidden text-[10px] text-stone-400 sm:inline">{meta}</span>}
        </>
    );

    return (
        <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
            {editable ? (
                <button
                    ref={buttonRef}
                    type="button"
                    onClick={toggle}
                    aria-label={`점검 상태 ${target.status} — 바꾸기`}
                    aria-expanded={open}
                    title={target.note ?? undefined}
                    className="flex items-center gap-1 rounded-md px-1 py-0.5 hover:bg-stone-100"
                >
                    {content}
                </button>
            ) : (
                <span className="flex items-center gap-1 px-1 py-0.5" title={target.note ?? undefined}>
                    {content}
                </span>
            )}
            {anchor &&
                createPortal(
                    <div
                        ref={popoverRef}
                        style={{ top: anchor.top, left: anchor.left, width: POPOVER_WIDTH }}
                        className="fixed z-50 rounded-lg border border-stone-200 bg-white p-3 shadow-lg"
                    >
                        <InspectionStatusForm
                            initialStatus={target.status}
                            initialCheckedAt={target.checked_at}
                            initialNote={target.note}
                            showNote
                            today={today}
                            saving={saving}
                            onCancel={() => setAnchor(null)}
                            onSubmit={(input) => {
                                void onSave(input).then(() => setAnchor(null), () => {});
                            }}
                        />
                    </div>,
                    document.body,
                )}
        </div>
    );
}
