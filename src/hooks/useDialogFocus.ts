import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE =
    'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * 모달 포커스 처리 — 열릴 때 첫 요소(또는 initialFocus)로 이동, Tab 순환, Esc 닫기, 닫히면 원래 위치로 복귀.
 * AdminModal 과 같은 규칙.
 */
export function useDialogFocus(
    open: boolean,
    containerRef: RefObject<HTMLElement | null>,
    onClose: () => void,
    initialFocusRef?: RefObject<HTMLElement | null>,
) {
    const onCloseRef = useRef(onClose);
    useEffect(() => {
        onCloseRef.current = onClose;
    }, [onClose]);

    useEffect(() => {
        if (!open) return;
        const previous = document.activeElement as HTMLElement | null;
        const items = () => Array.from(containerRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
        const timer = window.setTimeout(() => (initialFocusRef?.current ?? items()[0])?.focus(), 0);

        function onKeyDown(event: KeyboardEvent) {
            if (event.key === "Escape") {
                event.preventDefault();
                onCloseRef.current();
                return;
            }
            if (event.key !== "Tab") return;
            const list = items();
            if (list.length === 0) {
                event.preventDefault();
                return;
            }
            const first = list[0];
            const last = list[list.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        }

        document.addEventListener("keydown", onKeyDown);
        return () => {
            window.clearTimeout(timer);
            document.removeEventListener("keydown", onKeyDown);
            previous?.focus();
        };
    }, [open, containerRef, initialFocusRef]);
}
