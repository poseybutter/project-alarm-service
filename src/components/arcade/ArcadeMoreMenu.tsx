"use client";

import { useEffect, useRef, useState } from "react";
import { ArcadeIcon, type ArcadeIconName } from "./ArcadeIcons";

export type ArcadeMoreItem = {
    icon: ArcadeIconName;
    label: string;
    onSelect: () => void;
    /** 삭제처럼 위험한 동작은 진한 빨강 */
    danger?: boolean;
};

/**
 * ⋯ 더보기 메뉴 (참고 블로그 button-comment-more). 누르면 ⋯ 가 ✕ 로 바뀌고 왼쪽에 아이콘 버튼 묶음이 나온다.
 * 바깥 클릭·Esc 로 닫히고, Esc 는 ⋯ 버튼으로 포커스를 돌려준다.
 */
export function ArcadeMoreMenu({ label, items }: { label: string; items: ArcadeMoreItem[] }) {
    const [open, setOpen] = useState(false);
    const wrapRef = useRef<HTMLDivElement>(null);
    const toggleRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (!open) return;
        function onPointer(event: PointerEvent) {
            if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
        }
        function onKey(event: KeyboardEvent) {
            if (event.key === "Escape") {
                setOpen(false);
                toggleRef.current?.focus();
            }
        }
        document.addEventListener("pointerdown", onPointer);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("pointerdown", onPointer);
            document.removeEventListener("keydown", onKey);
        };
    }, [open]);

    return (
        <div ref={wrapRef} className="arc-dd-wrap">
            {open && (
                <div className="arc-dd" role="group" aria-label={`${label} 작업`}>
                    {items.map((item) => (
                        <button
                            key={item.label}
                            type="button"
                            className="arc-dd-btn"
                            aria-label={item.label}
                            title={item.label}
                            style={item.danger ? { color: "var(--color-arc-danger)" } : undefined}
                            onClick={() => {
                                // 누른 항목이 사라지기 전에 ⋯ 로 포커스를 옮겨, 이어서 연 모달이 닫힐 때 돌아올 곳을 남긴다
                                toggleRef.current?.focus();
                                setOpen(false);
                                item.onSelect();
                            }}
                        >
                            <ArcadeIcon name={item.icon} />
                        </button>
                    ))}
                </div>
            )}
            <button
                ref={toggleRef}
                type="button"
                className="arc-dd-more"
                aria-expanded={open}
                aria-label={`${label} 작업 더보기`}
                title="더보기"
                onClick={() => setOpen((v) => !v)}
            >
                <ArcadeIcon name="more" className="arc-on-more" />
                <ArcadeIcon name="close" className="arc-on-close" />
            </button>
        </div>
    );
}
