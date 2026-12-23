import { useEffect, useRef } from "react";

/** 이 요소에 포커스가 있으면 단축키를 양보한다 (그 요소의 기본 동작이 우선) */
const INTERACTIVE = 'a[href], button, input, select, textarea, summary, [contenteditable=""], [contenteditable="true"], [role="button"], [role="link"], [role="textbox"]';

export function isInteractiveFocus(element: Element | null): boolean {
    if (!element || element === document.body || element === document.documentElement) return false;
    return element.matches(INTERACTIVE);
}

/**
 * 화면 전체 단축키 하나 — 보조키 없이 `key` 를 눌렀을 때만.
 * 한글 조합 중, 길게 누름, 다른 처리가 막은 이벤트, 입력·버튼 등에 포커스가 있을 때는 무시한다.
 */
export function useGlobalShortcut(key: string, handler: () => void, { enabled = true }: { enabled?: boolean } = {}) {
    const handlerRef = useRef(handler);
    useEffect(() => {
        handlerRef.current = handler;
    }, [handler]);

    useEffect(() => {
        if (!enabled) return;
        function onKeyDown(event: KeyboardEvent) {
            if (event.key !== key || event.repeat || event.isComposing || event.defaultPrevented) return;
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            if (isInteractiveFocus(document.activeElement)) return;
            event.preventDefault();
            handlerRef.current();
        }
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [key, enabled]);
}
