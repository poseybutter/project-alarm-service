"use client";

import { useId, useRef, type FormHTMLAttributes, type ReactNode, type RefObject } from "react";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { ArcadeIcon } from "./ArcadeIcons";

/**
 * #bbb 모달 창. 머리(제목 + 깜빡이는 _ + 닫기) · 본문 · 바닥 버튼 줄.
 * 본문은 ArcadeForm/ArcadeFormRow 격자 폼을 넣는다. 바닥은 보조 버튼 왼쪽, primary 오른쪽.
 */
export function ArcadeModal({
    open,
    onClose,
    closeDisabled,
    title,
    role = "dialog",
    width = 760,
    footer,
    describedBy,
    initialFocusRef,
    headExtra,
    children,
}: {
    open: boolean;
    onClose: () => void;
    /** 닫기 버튼을 잠근다 (예: 저장 중). Esc·배경 클릭은 onClose 쪽에서 막는다 */
    closeDisabled?: boolean;
    title: ReactNode;
    role?: "dialog" | "alertdialog";
    width?: number;
    footer?: ReactNode;
    describedBy?: string;
    initialFocusRef?: RefObject<HTMLElement | null>;
    /** 제목 앞에 붙는 표시 (예: 빨간 ■) */
    headExtra?: ReactNode;
    children?: ReactNode;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const titleId = useId();
    useDialogFocus(open, ref, onClose, initialFocusRef);

    if (!open) return null;
    return (
        <div
            className="arc-backdrop"
            onMouseDown={(event) => {
                if (event.target === event.currentTarget) onClose();
            }}
        >
            <div
                ref={ref}
                role={role}
                aria-modal="true"
                aria-labelledby={titleId}
                aria-describedby={describedBy}
                className="arc-modal"
                style={{ maxWidth: width }}
            >
                <div className="arc-modal-head">
                    {headExtra}
                    <h2 id={titleId} className="arc-modal-title">
                        {title}
                    </h2>
                    <button
                        type="button"
                        aria-label="닫기"
                        onClick={onClose}
                        disabled={closeDisabled}
                        className="arc-btn"
                        style={{ marginLeft: "auto", minWidth: 44, padding: 0 }}
                    >
                        <ArcadeIcon name="close" size={20} />
                    </button>
                </div>
                {children}
                {footer && <div className="arc-modal-foot">{footer}</div>}
            </div>
        </div>
    );
}

/** 격자 폼 — 왼쪽 라벨 150px / 오른쪽 입력 */
export function ArcadeForm({ children, ...rest }: FormHTMLAttributes<HTMLFormElement>) {
    return (
        <form className="arc-form" noValidate {...rest}>
            {children}
        </form>
    );
}

/** 폼 한 줄. required 는 라벨 옆 빨간 * (화면 읽기용 「필수」 포함), help 는 아주 짧게 */
export function ArcadeFormRow({
    label,
    htmlFor,
    required,
    help,
    error,
    errorId,
    children,
}: {
    label: ReactNode;
    htmlFor?: string;
    required?: boolean;
    help?: ReactNode;
    error?: ReactNode;
    errorId?: string;
    children: ReactNode;
}) {
    const Label = htmlFor ? "label" : "span";
    return (
        <div className="arc-row">
            <Label className="arc-label" {...(htmlFor ? { htmlFor } : {})}>
                {label}
                {required && (
                    <>
                        <span aria-hidden="true" className="arc-req">
                            *
                        </span>
                        <span className="arc-sr">(필수)</span>
                    </>
                )}
                {help && <small>{help}</small>}
            </Label>
            <div>
                {children}
                {error && (
                    <p id={errorId} className="arc-error" role="alert">
                        {error}
                    </p>
                )}
            </div>
        </div>
    );
}
