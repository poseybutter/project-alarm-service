"use client";

import { useId, useRef, type ReactNode } from "react";
import { ArcadeButton } from "./ArcadeButton";
import { ArcadeModal } from "./ArcadeModal";

/**
 * 삭제 확인 — 경고 창(alertdialog). 첫 포커스는 취소(실수로 Enter 를 눌러도 지우지 않게).
 * 제목 앞 빨간 ■ 은 「위험한 동작」 표시.
 * notice 는 지울 것이 없는 알림 — 확인 버튼으로만 닫힌다 (Esc·배경 클릭·닫기 버튼은 막는다).
 */
export function ArcadeConfirm({
    open,
    title,
    body,
    confirmLabel = "삭제",
    notice = false,
    onConfirm,
    onCancel,
}: {
    open: boolean;
    title: ReactNode;
    body: ReactNode;
    confirmLabel?: string;
    notice?: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}) {
    const cancelRef = useRef<HTMLButtonElement>(null);
    const bodyId = useId();
    return (
        <ArcadeModal
            open={open}
            onClose={notice ? () => {} : onCancel}
            closeDisabled={notice}
            role="alertdialog"
            width={520}
            title={title}
            describedBy={bodyId}
            initialFocusRef={cancelRef}
            headExtra={
                <span aria-hidden="true" style={{ color: "var(--color-arc-req)" }}>
                    ■
                </span>
            }
            footer={
                notice ? (
                    <ArcadeButton ref={cancelRef} variant="primary" onClick={onConfirm} style={{ marginLeft: "auto" }}>
                        {confirmLabel}
                    </ArcadeButton>
                ) : (
                    <>
                        <ArcadeButton ref={cancelRef} icon="close" onClick={onCancel} style={{ marginLeft: "auto" }}>
                            취소
                        </ArcadeButton>
                        <ArcadeButton variant="danger" icon="delete" onClick={onConfirm}>
                            {confirmLabel}
                        </ArcadeButton>
                    </>
                )
            }
        >
            <div id={bodyId} style={{ padding: "20px 40px", fontSize: 17, lineHeight: 1.6 }}>
                {body}
            </div>
        </ArcadeModal>
    );
}

/** 장식 기호 — 청록, 화면 읽기에서는 건너뜀 */
function Sym({ children }: { children: string }) {
    return (
        <span aria-hidden="true" className="arc-sym">
            {children}
        </span>
    );
}

/**
 * 놓치면 안 되는 알림 — 경고 창 + 흰 견본 상자.
 * 첫 줄은 「[{(태그:상태)}]」 모양으로, 기호는 청록·화면 읽기에서는 건너뜀.
 */
export function ArcadeAlertDialog({
    open,
    onClose,
    kind,
    tag,
    status,
    question,
    rows,
    secondary,
    primary,
}: {
    open: boolean;
    onClose: () => void;
    /** 맨 위 작은 줄 (예: 「접근성 미션 · 새 알림」) */
    kind: string;
    tag: string;
    status: string;
    question: string;
    rows?: { label: string; value: ReactNode }[];
    secondary?: { label: string; onClick: () => void };
    primary: { label: string; onClick: () => void };
}) {
    const descId = useId();
    return (
        <ArcadeModal
            open={open}
            onClose={onClose}
            role="alertdialog"
            width={600}
            describedBy={descId}
            headExtra={
                <span aria-hidden="true" className="arc-sym">
                    ■
                </span>
            }
            title={<span style={{ fontSize: 16 }}>{kind}</span>}
            footer={
                <>
                    {secondary && <ArcadeButton onClick={secondary.onClick}>{secondary.label}</ArcadeButton>}
                    <ArcadeButton variant="primary" onClick={primary.onClick} style={{ marginLeft: "auto" }}>
                        {primary.label}
                    </ArcadeButton>
                </>
            }
        >
            <div id={descId}>
            <div style={{ padding: "18px 28px 20px" }}>
                <p className="arc-alert-box">
                    <span className="arc-alert-headline">
                        <Sym>{"[{("}</Sym>
                        {tag}
                        <Sym>{":"}</Sym>
                        {status}
                        <Sym>{")}]"}</Sym>
                    </span>
                    <span className="arc-alert-question">
                        {question.replace(/[?¡¿]+$/, "")}
                        <Sym>{"¡¿"}</Sym>
                        <span className="arc-sr">?</span>
                    </span>
                </p>
            </div>
            {rows && rows.length > 0 && (
                <dl className="arc-form" style={{ margin: 0 }}>
                    {rows.map((row) => (
                        <div key={row.label} className="arc-row">
                            <dt className="arc-label" style={{ paddingTop: 0 }}>
                                {row.label}
                            </dt>
                            <dd style={{ margin: 0, fontSize: 17, lineHeight: 1.5 }}>{row.value}</dd>
                        </div>
                    ))}
                </dl>
            )}
            </div>
        </ArcadeModal>
    );
}
