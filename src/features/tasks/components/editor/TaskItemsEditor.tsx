"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
    DndContext,
    KeyboardSensor,
    PointerSensor,
    TouchSensor,
    closestCenter,
    useSensor,
    useSensors,
    type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArcadeSelect } from "@/components/arcade";
import type { ContentItem } from "@/shared/types";
import { TASK_STATUS_OPTIONS } from "@/shared/constants";
import { TASK_EDITOR_COPY } from "../../content/taskEditorCopy";
import { taskStatusKey } from "../../content/taskStyleKeys";
import { addItem, joinMinutes, moveItem, removeItem, splitMinutes, updateItem } from "../../model/taskForm";

const COPY = TASK_EDITOR_COPY.item;
const STATUS_OPTIONS = TASK_STATUS_OPTIONS.map((value) => ({ value }));
/** 새 줄에 상태를 붙일 때의 기본값 (기존 「+ 상태」와 같다) */
const DEFAULT_ITEM_STATUS = "진행중";

/**
 * 업무 내용 줄 편집 — 줄마다 순서(끌기·키보드), 내용, 상태, 공수(시간·분), 작업 기간, 삭제. 줄 조작 규칙은 taskForm.
 * 줄에는 안정된 id 가 없어 위치로 구분한다 (기존 TaskContentInputs 와 같다).
 */
export function TaskItemsEditor({ items, onChange, labelledBy }: { items: ContentItem[]; onChange: (items: ContentItem[]) => void; labelledBy: string }) {
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
        useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
    );
    const ids = items.map((_, i) => `item-${i}`);

    function onDragEnd(event: DragEndEvent) {
        const { active, over } = event;
        if (!over || active.id === over.id) return;
        onChange(moveItem(items, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))));
    }

    return (
        <div className="arc-items">
            <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={onDragEnd}
                accessibility={{
                    announcements: {
                        onDragStart: () => "",
                        onDragOver: () => "",
                        onDragCancel: () => "",
                        onDragEnd: ({ active, over }) =>
                            over ? COPY.reorderAnnounce(ids.indexOf(String(active.id)) + 1, ids.indexOf(String(over.id)) + 1) : "",
                    },
                }}
            >
                <SortableContext items={ids} strategy={verticalListSortingStrategy}>
                    <ul className="arc-items-list" aria-labelledby={labelledBy}>
                        {items.map((item, index) => (
                            <ItemRow
                                key={ids[index]}
                                id={ids[index]}
                                index={index}
                                item={item}
                                onPatch={(patch) => onChange(updateItem(items, index, patch))}
                                onRemove={() => onChange(removeItem(items, index))}
                            />
                        ))}
                    </ul>
                </SortableContext>
            </DndContext>
            <button type="button" className="arc-btn arc-items-add" onClick={() => onChange(addItem(items))}>
                {COPY.add}
            </button>
        </div>
    );
}

function ItemRow({
    id,
    index,
    item,
    onPatch,
    onRemove,
}: {
    id: string;
    index: number;
    item: ContentItem;
    onPatch: (patch: Partial<ContentItem>) => void;
    onRemove: () => void;
}) {
    const n = index + 1;
    const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
    const { hours, minutes } = splitMinutes(item.workload);

    return (
        <li
            ref={setNodeRef}
            className="arc-item"
            data-dragging={isDragging || undefined}
            style={{ transform: CSS.Transform.toString(transform), transition }}
        >
            <button type="button" ref={setActivatorNodeRef} className="arc-item-handle" aria-label={COPY.reorder} {...attributes} {...listeners}>
                {COPY.handleIcon}
            </button>
            <span aria-hidden="true" className="arc-item-no">
                {n}
            </span>
            <div className="arc-item-body">
                <input
                    className="arc-input"
                    aria-label={COPY.textLabel(n)}
                    placeholder={index === 0 ? COPY.placeholder : undefined}
                    value={item.text}
                    onChange={(event) => onPatch({ text: event.target.value })}
                />
                <div className="arc-item-meta">
                    {item.status ? (
                        <ArcadeSelect
                            options={STATUS_OPTIONS}
                            value={item.status}
                            tone={taskStatusKey(item.status)}
                            aria-label={COPY.statusLabel(n)}
                            onChange={(event) => onPatch({ status: event.target.value })}
                        />
                    ) : (
                        <button type="button" className="arc-chip" onClick={() => onPatch({ status: DEFAULT_ITEM_STATUS })}>
                            {COPY.addStatus}
                        </button>
                    )}
                    <span className="arc-item-workload">
                        {COPY.workload}
                        <input
                            className="arc-input arc-item-num"
                            type="number"
                            inputMode="numeric"
                            min={0}
                            aria-label={COPY.hoursLabel(n)}
                            value={hours || ""}
                            onChange={(event) => onPatch({ workload: joinMinutes(Number(event.target.value), minutes) })}
                        />
                        {COPY.hours}
                        <input
                            className="arc-input arc-item-num"
                            type="number"
                            inputMode="numeric"
                            min={0}
                            max={59}
                            aria-label={COPY.minutesLabel(n)}
                            value={minutes || ""}
                            onChange={(event) => onPatch({ workload: joinMinutes(hours, Number(event.target.value)) })}
                        />
                        {COPY.minutes}
                    </span>
                    <ItemPeriod index={index} start={item.start_date ?? null} end={item.end_date ?? null} onChange={(start_date, end_date) => onPatch({ start_date, end_date })} />
                </div>
            </div>
            <button type="button" className="arc-btn arc-item-remove" aria-label={COPY.remove} onClick={onRemove}>
                {COPY.removeIcon}
            </button>
        </li>
    );
}

/** 「📅 12/15~12/24」 칩 — 누르면 시작·끝 날짜 입력 두 칸이 열린다. Esc·적용으로 닫는다 */
function ItemPeriod({ index, start, end, onChange }: { index: number; start: string | null; end: string | null; onChange: (start: string | null, end: string | null) => void }) {
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState({ start: start ?? "", end: end ?? "" });
    const panelId = useId();
    const wrapRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const text = start || end ? `${(start ?? end)!.slice(5).replace("-", "/")}~${(end ?? start)!.slice(5).replace("-", "/")}` : COPY.periodEmpty;

    useEffect(() => {
        if (!open) return;
        function onPointer(event: PointerEvent) {
            if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
        }
        function onKey(event: KeyboardEvent) {
            if (event.key === "Escape") {
                event.stopPropagation();
                setOpen(false);
                triggerRef.current?.focus();
            }
        }
        document.addEventListener("pointerdown", onPointer);
        document.addEventListener("keydown", onKey, true);
        return () => {
            document.removeEventListener("pointerdown", onPointer);
            document.removeEventListener("keydown", onKey, true);
        };
    }, [open]);

    function apply(next: { start: string; end: string }) {
        onChange(next.start || null, next.end || null);
        setOpen(false);
        triggerRef.current?.focus();
    }

    return (
        <div className="arc-item-period" ref={wrapRef}>
            <button
                ref={triggerRef}
                type="button"
                className="arc-chip"
                aria-expanded={open}
                aria-controls={open ? panelId : undefined}
                aria-label={COPY.periodLabel(index + 1, text)}
                onClick={() => {
                    setDraft({ start: start ?? "", end: end ?? "" });
                    setOpen((v) => !v);
                }}
            >
                <span aria-hidden="true">{COPY.periodIcon} </span>
                {text}
            </button>
            {open && (
                <div id={panelId} role="group" aria-label={COPY.periodTitle} className="arc-item-period-panel">
                    <p className="arc-item-period-help">{COPY.periodHelp}</p>
                    <label>
                        {COPY.periodStart}
                        <input className="arc-input" type="date" value={draft.start} max={draft.end || undefined} onChange={(e) => setDraft((d) => ({ ...d, start: e.target.value }))} />
                    </label>
                    <label>
                        {COPY.periodEnd}
                        <input className="arc-input" type="date" value={draft.end} min={draft.start || undefined} onChange={(e) => setDraft((d) => ({ ...d, end: e.target.value }))} />
                    </label>
                    <div className="arc-item-period-actions">
                        <button type="button" className="arc-btn" onClick={() => apply({ start: "", end: "" })}>
                            {COPY.periodClear}
                        </button>
                        <button type="button" className="arc-btn arc-btn-primary" onClick={() => apply(draft)}>
                            {COPY.periodDone}
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
