"use client";

import { useState } from "react";
import type { TargetStatusInput } from "@/features/inspections/api/inspectionsApi";
import BottomSheet from "./BottomSheet";
import InspectionStatusForm from "./InspectionStatusForm";

const FORM_ID = "inspection-bulk-form";

/** 여러 개 바꾸기 — 하단 고정 바 + 상태 일괄 변경 시트 */
export default function InspectionSelectionBar({
    selectedCount,
    visibleCount,
    today,
    busy,
    onSelectAll,
    onBulkStatus,
    onRemove,
    onCancel,
}: {
    selectedCount: number;
    visibleCount: number;
    today: string;
    busy: boolean;
    onSelectAll: () => void;
    /** 성공하면 resolve — 시트를 닫는다 */
    onBulkStatus: (input: TargetStatusInput) => Promise<void>;
    onRemove: () => void;
    onCancel: () => void;
}) {
    const [sheetOpen, setSheetOpen] = useState(false);
    const allSelected = visibleCount > 0 && selectedCount >= visibleCount;

    return (
        <>
            <div
                className="fixed inset-x-0 z-40 px-4"
                // 하단 도크를 피해 그 위에 뜬다 (도크가 없으면 --nav-height)
                style={{ bottom: "calc(var(--dock-clearance, var(--nav-height, 0px)) + 0.75rem)" }}
            >
                <div className="mx-auto flex max-w-2xl items-center gap-2 rounded-2xl bg-stone-900 px-4 py-3 text-white shadow-xl">
                    <span className="text-sm font-bold">{selectedCount}개 선택</span>
                    <button
                        type="button"
                        onClick={onSelectAll}
                        disabled={allSelected}
                        className="rounded-lg px-2 py-1 text-sm text-stone-300 hover:bg-white/10 disabled:opacity-40"
                    >
                        모두 선택
                    </button>
                    <div className="ml-auto flex items-center gap-1.5">
                        <button
                            type="button"
                            disabled={busy || selectedCount === 0}
                            onClick={onRemove}
                            className="rounded-lg px-2.5 py-1.5 text-sm text-red-300 hover:bg-white/10 disabled:opacity-40"
                        >
                            빼기
                        </button>
                        <button
                            type="button"
                            disabled={busy || selectedCount === 0}
                            onClick={() => setSheetOpen(true)}
                            className="rounded-lg bg-amber-500 px-3 py-1.5 text-sm font-bold text-white disabled:opacity-40"
                        >
                            상태 바꾸기
                        </button>
                        <button type="button" onClick={onCancel} className="rounded-lg px-2 py-1.5 text-sm text-stone-300 hover:bg-white/10" aria-label="선택 끝내기">
                            <i className="ri-close-line text-base" aria-hidden />
                        </button>
                    </div>
                </div>
            </div>
            {sheetOpen && (
                <BottomSheet
                    title={`${selectedCount}개 상태 바꾸기`}
                    subtitle="메모는 바뀌지 않아요"
                    onClose={() => setSheetOpen(false)}
                    footer={
                        <button
                            type="submit"
                            form={FORM_ID}
                            disabled={busy}
                            className="w-full rounded-xl bg-stone-800 py-3 text-sm font-bold text-white disabled:opacity-50"
                        >
                            {busy ? "저장 중…" : `${selectedCount}개 저장`}
                        </button>
                    }
                >
                    <InspectionStatusForm
                        formId={FORM_ID}
                        initialStatus="완료"
                        initialCheckedAt={today}
                        showNote={false}
                        today={today}
                        onSubmit={(input) => {
                            void onBulkStatus(input).then(() => setSheetOpen(false), () => {});
                        }}
                    />
                </BottomSheet>
            )}
        </>
    );
}
