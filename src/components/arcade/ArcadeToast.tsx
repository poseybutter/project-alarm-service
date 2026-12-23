"use client";

import { useEffect, useRef } from "react";

/** 검은 토스트 — ✓ + 문구 + ✕. duration(ms) 뒤 자동으로 닫힌다 (0 이면 자동으로 닫지 않음) */
export function ArcadeToast({
    message,
    onClose,
    duration = 3000,
}: {
    message: string | null;
    onClose: () => void;
    duration?: number;
}) {
    const onCloseRef = useRef(onClose);
    useEffect(() => {
        onCloseRef.current = onClose;
    }, [onClose]);

    useEffect(() => {
        if (!message || duration <= 0) return;
        const timer = window.setTimeout(() => onCloseRef.current(), duration);
        return () => window.clearTimeout(timer);
    }, [message, duration]);

    return (
        <div role="status" aria-live="polite" aria-atomic="true">
            {message && (
                <div className="arc-toast">
                    <span aria-hidden="true" style={{ color: "#7EE29B" }}>
                        ✓
                    </span>
                    <span style={{ flex: "1 1 auto" }}>{message}</span>
                    <button type="button" aria-label="알림 닫기" className="arc-toast-close" onClick={onClose}>
                        ✕
                    </button>
                </div>
            )}
        </div>
    );
}
