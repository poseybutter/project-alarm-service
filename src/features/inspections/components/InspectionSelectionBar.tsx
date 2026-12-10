"use client";

import { useState } from "react";
import type { Inspection, TargetStatusInput } from "@/features/inspections/api/inspectionsApi";
import InspectionStatusForm from "./InspectionStatusForm";

/** 선택 모드 하단 바 — 대상 추가(아직 대상이 아닌 것), 상태 일괄 변경·대상에서 빼기(대상인 것) */
export default function InspectionSelectionBar({
    selectedCount,
    targetCount,
    inspection,
    openInspections,
    today,
    busy,
    onSelectAll,
    onAdd,
    onBulkStatus,
    onRemove,
    onCancel,
}: {
    selectedCount: number;
    /** 선택한 것 중 이미 대상인 개수 (점검 항목을 골랐을 때만 의미 있음) */
    targetCount: number;
    /** 필터에서 고른 점검 항목 — 없으면 추가할 항목을 여기서 고른다 */
    inspection: Inspection | null;
    openInspections: Inspection[];
    today: string;
    busy: boolean;
    onSelectAll: () => void;
    onAdd: (inspectionId: number) => void;
    onBulkStatus: (input: TargetStatusInput) => void;
    onRemove: () => void;
    onCancel: () => void;
}) {
    const [panel, setPanel] = useState<"none" | "add" | "status">("none");
    const addableCount = inspection ? selectedCount - targetCount : selectedCount;
    const closed = Boolean(inspection?.closed_at);
    const disabled = busy || closed;

    return (
        <div className="sticky bottom-3 z-20 mt-3 rounded-xl border border-stone-200 bg-white p-3 shadow-lg">
            {panel === "add" && !inspection && (
                <div className="mb-3 max-h-48 overflow-y-auto border-b border-stone-100 pb-2">
                    <p className="mb-1 text-[11px] font-medium text-stone-500">추가할 점검</p>
                    {openInspections.length === 0 ? (
                        <p className="py-2 text-xs text-stone-400">진행 중인 점검이 없어요. 「점검」 칩에서 새로 만들어 주세요</p>
                    ) : (
                        openInspections.map((i) => (
                            <button
                                key={i.id}
                                type="button"
                                disabled={busy}
                                onClick={() => { onAdd(i.id); setPanel("none"); }}
                                className="block w-full truncate rounded-md px-2 py-1.5 text-left text-xs text-stone-700 hover:bg-stone-50 disabled:opacity-50"
                            >
                                {i.name}
                            </button>
                        ))
                    )}
                </div>
            )}
            {panel === "status" && (
                <div className="mb-3 border-b border-stone-100 pb-3">
                    <p className="mb-2 text-[11px] font-medium text-stone-500">대상 {targetCount}개 상태 바꾸기</p>
                    <InspectionStatusForm
                        initialStatus="완료"
                        initialCheckedAt={today}
                        showNote={false}
                        today={today}
                        saving={busy}
                        onCancel={() => setPanel("none")}
                        onSubmit={(input) => { onBulkStatus(input); setPanel("none"); }}
                    />
                </div>
            )}
            <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-medium text-stone-700">{selectedCount}개 선택</span>
                <button type="button" onClick={onSelectAll} className="rounded-md px-2 py-1 text-[11px] text-stone-500 hover:bg-stone-100">
                    보이는 것 모두
                </button>
                <div className="ml-auto flex flex-wrap items-center gap-1.5">
                    {closed && <span className="text-[11px] text-stone-400">종료된 점검이에요</span>}
                    <button
                        type="button"
                        disabled={disabled || addableCount === 0}
                        onClick={() => (inspection ? onAdd(inspection.id) : setPanel(panel === "add" ? "none" : "add"))}
                        className="rounded-md bg-stone-800 px-2.5 py-1 text-[11px] font-bold text-white disabled:opacity-40"
                    >
                        점검 대상에 추가{addableCount > 0 && ` ${addableCount}`}
                    </button>
                    {inspection && (
                        <>
                            <button
                                type="button"
                                disabled={disabled || targetCount === 0}
                                onClick={() => setPanel(panel === "status" ? "none" : "status")}
                                className="rounded-md bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-white disabled:opacity-40"
                            >
                                상태 바꾸기{targetCount > 0 && ` ${targetCount}`}
                            </button>
                            <button
                                type="button"
                                disabled={disabled || targetCount === 0}
                                onClick={onRemove}
                                className="rounded-md px-2.5 py-1 text-[11px] text-red-600 hover:bg-red-50 disabled:opacity-40"
                            >
                                대상에서 빼기
                            </button>
                        </>
                    )}
                    <button type="button" onClick={onCancel} className="rounded-md px-2.5 py-1 text-[11px] text-stone-500 hover:bg-stone-100">
                        닫기
                    </button>
                </div>
            </div>
        </div>
    );
}
