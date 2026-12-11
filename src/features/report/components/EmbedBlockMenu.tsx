"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { EMOJI_PALETTE, isSingleEmoji } from "@/features/report/embedStyles";

/**
 * 임베드 편집기의 줄·프로젝트·칸 왼쪽 손잡이(⋮⋮) 메뉴 — 노션 블록 메뉴처럼 그 자리에서 연다.
 * 서식(B·I·U·S·숨김)은 글자를 드래그하면 뜨는 툴바(EmbedLineEditor)에서, 줄 단위 설정은 여기서 한다.
 */
export function BlockMenu({
    label,
    open,
    onOpenChange,
    children,
}: {
    label: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    children: ReactNode;
}) {
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        function down(e: MouseEvent) {
            if (ref.current && !ref.current.contains(e.target as Node)) onOpenChange(false);
        }
        function key(e: KeyboardEvent) {
            if (e.key === "Escape") onOpenChange(false);
        }
        document.addEventListener("mousedown", down);
        document.addEventListener("keydown", key);
        return () => {
            document.removeEventListener("mousedown", down);
            document.removeEventListener("keydown", key);
        };
    }, [open, onOpenChange]);

    return (
        <div ref={ref} className="relative shrink-0">
            <button
                type="button"
                aria-label={`${label} 메뉴`}
                aria-expanded={open}
                onClick={() => onOpenChange(!open)}
                className={`grid h-7 w-5 place-items-center rounded text-gray-400 transition-opacity hover:bg-gray-100 hover:text-gray-700 focus-visible:opacity-100 ${
                    open ? "bg-gray-100 text-gray-700 opacity-100" : "opacity-0 group-hover/row:opacity-100 max-sm:opacity-60"
                }`}
            >
                <i className="ri-draggable text-base" aria-hidden />
            </button>
            {open && (
                <div
                    role="menu"
                    aria-label={`${label} 메뉴`}
                    className="absolute left-0 top-full z-30 mt-1 w-72 space-y-3 rounded-xl border border-gray-200 bg-white p-3 text-left shadow-xl"
                >
                    {children}
                </div>
            )}
        </div>
    );
}

export function MenuRow({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-semibold text-gray-600">{label}</span>
            {children}
        </div>
    );
}

export function MenuAction({ onClick, danger, children }: { onClick: () => void; danger?: boolean; children: ReactNode }) {
    return (
        <button
            type="button"
            role="menuitem"
            onClick={onClick}
            className={`flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-sm font-medium ${
                danger ? "text-red-600 hover:bg-red-50" : "text-gray-700 hover:bg-gray-100"
            }`}
        >
            {children}
        </button>
    );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label: string }) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            aria-label={label}
            onClick={() => onChange(!checked)}
            className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${checked ? "bg-blue-600" : "bg-gray-300"}`}
        >
            <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? "left-[1.125rem]" : "left-0.5"}`} />
        </button>
    );
}

export function Segmented({
    value,
    options,
    onChange,
}: {
    value: string;
    options: { value: string; label: string }[];
    onChange: (value: string) => void;
}) {
    return (
        <div className="inline-flex rounded-lg bg-gray-100 p-0.5">
            {options.map((o) => (
                <button
                    key={o.value || "none"}
                    type="button"
                    aria-pressed={value === o.value}
                    onClick={() => onChange(o.value)}
                    className={`h-7 rounded-md px-2.5 text-[13px] font-semibold transition-all ${
                        value === o.value ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-800"
                    }`}
                >
                    {o.label}
                </button>
            ))}
        </div>
    );
}

/** 이모지 — 팔레트 12개 + 직접 1개 */
export function EmojiPicker({ value, onChange }: { value: string; onChange: (emoji: string) => void }) {
    const [custom, setCustom] = useState("");
    const [error, setError] = useState("");
    const inPalette = (EMOJI_PALETTE as readonly string[]).includes(value);

    function applyCustom() {
        const trimmed = custom.trim();
        if (!isSingleEmoji(trimmed)) return setError("이모지 한 글자만 넣을 수 있어요");
        setError("");
        setCustom("");
        onChange(trimmed);
    }

    return (
        <div className="space-y-1.5">
            <span className="text-sm font-semibold text-gray-600">이모지</span>
            <div className="flex flex-wrap gap-1">
                <button
                    type="button"
                    aria-pressed={!value}
                    onClick={() => onChange("")}
                    className={`h-8 rounded-lg px-2 text-xs font-medium ${!value ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}
                >
                    없음
                </button>
                {EMOJI_PALETTE.map((e) => (
                    <button
                        key={e}
                        type="button"
                        aria-pressed={value === e}
                        aria-label={`이모지 ${e}`}
                        onClick={() => onChange(e)}
                        className={`h-8 w-8 rounded-lg text-base ${value === e ? "bg-blue-100 ring-2 ring-blue-500" : "bg-gray-100 hover:bg-gray-200"}`}
                    >
                        {e}
                    </button>
                ))}
                {value && !inPalette && (
                    <span className="grid h-8 w-8 place-items-center rounded-lg bg-blue-100 text-base ring-2 ring-blue-500" title="직접 넣은 이모지">
                        {value}
                    </span>
                )}
            </div>
            <div className="flex items-center gap-1.5">
                <input
                    value={custom}
                    onChange={(e) => { setCustom(e.target.value); setError(""); }}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) applyCustom(); }}
                    placeholder="직접 넣기 (1개)"
                    aria-label="이모지 직접 넣기"
                    className="h-8 min-w-0 flex-1 rounded-lg border border-gray-200 px-2 text-sm"
                />
                <button type="button" onClick={applyCustom} disabled={!custom.trim()} className="h-8 rounded-lg bg-gray-100 px-2.5 text-xs font-semibold text-gray-700 hover:bg-gray-200 disabled:opacity-40">
                    적용
                </button>
            </div>
            {error && <p className="text-xs text-red-600">{error}</p>}
        </div>
    );
}
