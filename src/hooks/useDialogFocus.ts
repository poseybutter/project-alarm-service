import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE =
    'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** 열려 있는 모달 — 겹쳐 있으면 마지막(맨 위) 모달만 키와 포커스를 처리한다 */
type OpenDialog = { previous: HTMLElement | null };
const openDialogs: OpenDialog[] = [];
/** 첫 모달이 열리기 전의 배경 스크롤 값 — 마지막 모달이 닫힐 때 되돌린다 (닫는 순서와 무관하게) */
let overflowBeforeDialogs = "";

/**
 * 모달 포커스 처리 — 열릴 때 첫 요소(또는 initialFocus)로 이동, Tab 순환, 밖으로 나간 포커스 복구,
 * 배경 스크롤 잠금, Esc 닫기, 닫히면 원래 위치로 복귀.
 * AdminModal 과 같은 규칙.
 * 안쪽 요소가 Esc 를 먼저 처리했으면(preventDefault — 검색 목록, 끌어서 순서 바꾸기) 닫지 않는다.
 * 그 처리가 document 에 걸려 있어도 먼저 돌도록 keydown 은 window 에서 듣는다.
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
        const self: OpenDialog = { previous: document.activeElement as HTMLElement | null };
        // 정리할 때는 ref 가 이미 비어 있을 수 있어 열 때 잡아 둔다
        const opened = containerRef.current;
        if (openDialogs.length === 0) overflowBeforeDialogs = document.body.style.overflow;
        openDialogs.push(self);
        const isTop = () => openDialogs[openDialogs.length - 1] === self;
        const items = () => Array.from(containerRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
        const timer = window.setTimeout(() => (initialFocusRef?.current ?? items()[0])?.focus(), 0);

        function onKeyDown(event: KeyboardEvent) {
            if (!isTop()) return;
            if (event.key === "Escape") {
                if (event.defaultPrevented) return;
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

        // 모달 밖(예: 배경 위에 뜬 토스트)으로 포커스가 나가면 모달 안으로 되돌린다
        function onFocusIn(event: FocusEvent) {
            const container = containerRef.current;
            if (!isTop() || !container || container.contains(event.target as Node)) return;
            (items()[0] ?? container).focus();
        }

        // 모달이 열린 동안 배경 스크롤 잠금
        document.body.style.overflow = "hidden";

        window.addEventListener("keydown", onKeyDown);
        document.addEventListener("focusin", onFocusIn);
        return () => {
            window.clearTimeout(timer);
            const wasTop = isTop();
            const index = openDialogs.indexOf(self);
            openDialogs.splice(index, 1);
            window.removeEventListener("keydown", onKeyDown);
            document.removeEventListener("focusin", onFocusIn);
            if (openDialogs.length === 0) document.body.style.overflow = overflowBeforeDialogs;
            if (wasTop) {
                self.previous?.focus();
                return;
            }
            // 아래 창이 먼저 사라지면, 이 창 안을 복귀 대상으로 잡았던 위 창이 이 창의 복귀 대상을 이어받는다
            for (const above of openDialogs.slice(index)) {
                if (opened?.contains(above.previous)) above.previous = self.previous;
            }
        };
    }, [open, containerRef, initialFocusRef]);
}
