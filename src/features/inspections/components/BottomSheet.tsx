"use client";

import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** 점검 바텀시트 — 기존 모달(FieldHistoryPanel 등)과 같은 하단 시트 모양, Esc·바깥 클릭으로 닫는다 */
export default function BottomSheet({
    title,
    subtitle,
    onClose,
    footer,
    children,
}: {
    title: string;
    subtitle?: string;
    onClose: () => void;
    /** 시트 아래 고정 영역 (저장 버튼 등) */
    footer?: ReactNode;
    children: ReactNode;
}) {
    useEffect(() => {
        function handle(e: KeyboardEvent) {
            if (e.key === "Escape") onClose();
        }
        document.addEventListener("keydown", handle);
        return () => document.removeEventListener("keydown", handle);
    }, [onClose]);

    return createPortal(
        <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/40"
            style={{ marginBottom: "var(--nav-height)" }}
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label={title}
                className="flex max-h-[calc(100dvh-var(--nav-height,0px)-1rem)] w-full max-w-2xl flex-col rounded-t-2xl bg-white"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-5">
                    <div className="min-w-0">
                        <h2 className="truncate text-base font-bold text-stone-800">{title}</h2>
                        {subtitle && <p className="mt-0.5 truncate text-sm text-stone-500">{subtitle}</p>}
                    </div>
                    <button type="button" onClick={onClose} className="text-2xl leading-none text-stone-400" aria-label="닫기">
                        ×
                    </button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
                {footer && <div className="border-t border-stone-100 px-5 py-3">{footer}</div>}
            </div>
        </div>,
        document.body,
    );
}
