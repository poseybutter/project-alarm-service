"use client";

import { useEffect, useRef, useState } from "react";
import type { Inspection } from "@/features/inspections/api/inspectionsApi";
import { INSPECTION_NAME_MAX, validateInspectionName } from "@/features/inspections/inspectionStatus";

/** 점검 항목 칩 — 항목 고르기·새로 만들기·종료/다시 열기 (필터 줄의 FilterChip 과 같은 모양) */
export default function InspectionPicker({
    inspections,
    selectedId,
    onSelect,
    canWrite,
    onCreate,
    onToggleClosed,
}: {
    inspections: Inspection[];
    selectedId: number | null;
    onSelect: (id: number | null) => void;
    canWrite: boolean;
    /** 만든 항목을 돌려준다. 실패하면 오류 문구를 throw */
    onCreate: (name: string) => Promise<Inspection>;
    onToggleClosed: (inspection: Inspection) => Promise<void>;
}) {
    const [open, setOpen] = useState(false);
    const [showClosed, setShowClosed] = useState(false);
    const [creating, setCreating] = useState(false);
    const [name, setName] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        function handle(e: MouseEvent) {
            if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
        }
        document.addEventListener("mousedown", handle);
        return () => document.removeEventListener("mousedown", handle);
    }, [open]);

    const selected = inspections.find((i) => i.id === selectedId) ?? null;
    const openItems = inspections.filter((i) => !i.closed_at);
    const closedItems = inspections.filter((i) => i.closed_at);

    function close() {
        setOpen(false);
        setCreating(false);
        setName("");
        setError("");
    }

    async function submitCreate() {
        const message = validateInspectionName(name, inspections.map((i) => i.name));
        if (message) return setError(message);
        setBusy(true);
        try {
            const created = await onCreate(name.trim());
            onSelect(created.id);
            close();
        } catch (err) {
            setError(err instanceof Error ? err.message : "점검을 만들지 못했어요");
        } finally {
            setBusy(false);
        }
    }

    async function toggleClosed() {
        if (!selected) return;
        setBusy(true);
        try {
            await onToggleClosed(selected);
            close();
        } finally {
            setBusy(false);
        }
    }

    function item(i: Inspection) {
        const active = i.id === selectedId;
        return (
            <button
                key={i.id}
                type="button"
                onClick={() => { onSelect(i.id); close(); }}
                className={`block w-full truncate px-3 py-1.5 text-left text-xs transition-colors ${
                    active ? "bg-amber-50 font-bold text-amber-700" : "text-stone-600 hover:bg-stone-50"
                }`}
            >
                {i.name}
                {i.closed_at && <span className="ml-1 text-[10px] font-normal text-stone-400">종료</span>}
            </button>
        );
    }

    return (
        <div className="relative" ref={ref}>
            <button
                type="button"
                onClick={() => (open ? close() : setOpen(true))}
                className={`max-w-[12rem] truncate rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                    selected ? "bg-stone-800 text-white" : "bg-stone-100 text-stone-500 hover:bg-stone-200"
                }`}
            >
                {selected ? `점검: ${selected.name}` : "점검"}{" "}
                <i className={`ri-arrow-${open ? "up" : "down"}-s-line text-[10px] ml-0.5`} aria-hidden />
            </button>
            {open && (
                <div className="absolute left-0 top-full z-30 mt-1 w-56 overflow-hidden rounded-lg border border-stone-200 bg-white py-1 shadow-lg">
                    <button
                        type="button"
                        onClick={() => { onSelect(null); close(); }}
                        className={`block w-full px-3 py-1.5 text-left text-xs transition-colors ${
                            selectedId === null ? "bg-amber-50 font-bold text-amber-700" : "text-stone-600 hover:bg-stone-50"
                        }`}
                    >
                        선택 안 함
                    </button>
                    <div className="max-h-56 overflow-y-auto">
                        {openItems.map(item)}
                        {closedItems.length > 0 && (
                            <button
                                type="button"
                                onClick={() => setShowClosed((v) => !v)}
                                className="block w-full px-3 py-1.5 text-left text-[11px] text-stone-400 hover:bg-stone-50"
                            >
                                종료된 점검 {closedItems.length}개 {showClosed ? "접기" : "보기"}
                            </button>
                        )}
                        {showClosed && closedItems.map(item)}
                    </div>
                    {canWrite && (
                        <div className="mt-1 border-t border-stone-100 pt-1">
                            {creating ? (
                                <div className="px-3 py-2">
                                    <input
                                        autoFocus
                                        value={name}
                                        maxLength={INSPECTION_NAME_MAX}
                                        onChange={(e) => { setName(e.target.value); setError(""); }}
                                        onKeyDown={(e) => {
                                            if (e.key === "Enter" && !e.nativeEvent.isComposing) void submitCreate();
                                            if (e.key === "Escape") setCreating(false);
                                        }}
                                        placeholder="예: 카카오맵 조치"
                                        aria-label="새 점검 이름"
                                        className="w-full rounded-md border border-stone-200 px-2 py-1.5 text-xs focus:border-amber-300 focus:outline-none"
                                    />
                                    {error && <p className="mt-1 text-[11px] text-red-600">{error}</p>}
                                    <div className="mt-2 flex justify-end gap-1.5">
                                        <button type="button" onClick={() => setCreating(false)} className="rounded-md px-2 py-1 text-[11px] text-stone-500 hover:bg-stone-100">
                                            취소
                                        </button>
                                        <button type="button" disabled={busy} onClick={() => void submitCreate()} className="rounded-md bg-stone-800 px-2 py-1 text-[11px] font-bold text-white disabled:opacity-50">
                                            만들기
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <button type="button" onClick={() => setCreating(true)} className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-xs text-stone-600 hover:bg-stone-50">
                                    <i className="ri-add-line" aria-hidden />새 점검
                                </button>
                            )}
                            {selected && !creating && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void toggleClosed()}
                                    className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-xs text-stone-600 hover:bg-stone-50 disabled:opacity-50"
                                >
                                    <i className={selected.closed_at ? "ri-lock-unlock-line" : "ri-lock-line"} aria-hidden />
                                    {selected.closed_at ? "점검 다시 열기" : "점검 종료"}
                                </button>
                            )}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
