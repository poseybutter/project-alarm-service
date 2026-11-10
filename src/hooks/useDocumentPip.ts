"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

/**
 * Document Picture-in-Picture API — 다른 창 위에 항상 떠 있는 작은 창.
 * Chrome·Edge 데스크톱(116+)만 지원하고 TypeScript DOM 타입에 아직 없어 필요한 부분만 선언한다.
 */
type DocumentPictureInPicture = {
    requestWindow: (options?: { width?: number; height?: number }) => Promise<Window>;
};

export type PipSize = { width: number; height: number };

function getPipApi(): DocumentPictureInPicture | null {
    if (typeof window === "undefined") return null;
    const api = (window as Window & { documentPictureInPicture?: DocumentPictureInPicture })
        .documentPictureInPicture;
    return api ?? null;
}

export function isDocumentPipSupported() {
    return getPipApi() !== null;
}

/**
 * 본창의 스타일시트를 미니창 문서에 복사한다.
 * 미니창은 빈 문서로 열리므로 Tailwind·폰트 CSS 가 없으면 화면이 깨진다.
 * link 는 절대 주소로 바꿔 넣어 미니창 문서의 기준 주소와 무관하게 불러온다.
 */
export function copyStyles(target: Document, source: Document = document) {
    for (const node of source.querySelectorAll<HTMLLinkElement | HTMLStyleElement>(
        'link[rel="stylesheet"], style',
    )) {
        const clone = node.cloneNode(true) as HTMLLinkElement | HTMLStyleElement;
        if (clone instanceof HTMLLinkElement) clone.href = (node as HTMLLinkElement).href;
        target.head.appendChild(clone);
    }
}

// 지원 여부는 바뀌지 않으므로 구독할 이벤트가 없다
const subscribeNoop = () => () => {};

/**
 * 미니창 열기·닫기 훅.
 * - 서버 렌더와 첫 하이드레이션에서는 supported=false 로 맞춰 불일치를 피한다
 * - 사용자가 미니창의 닫기 버튼을 누르면 pagehide 로 상태를 비운다
 * - 닫힐 때의 창 크기를 onClosed 로 알려 다음에 같은 크기로 열 수 있게 한다 (크기 조절은 창 모서리를 끌어서 한다)
 * - requestWindow 는 클릭 같은 사용자 동작 안에서만 호출할 수 있다
 */
export function useDocumentPip() {
    const supported = useSyncExternalStore(subscribeNoop, isDocumentPipSupported, () => false);
    const [pipWindow, setPipWindow] = useState<Window | null>(null);

    const open = useCallback(
        async (size: PipSize, onClosed?: (lastSize: PipSize) => void) => {
            if (pipWindow) {
                pipWindow.focus();
                return pipWindow;
            }
            const api = getPipApi();
            if (!api) return null;
            const win = await api.requestWindow(size);
            win.document.documentElement.lang = "ko";
            copyStyles(win.document);
            win.addEventListener(
                "pagehide",
                () => {
                    onClosed?.({ width: win.innerWidth, height: win.innerHeight });
                    setPipWindow(null);
                },
                { once: true },
            );
            setPipWindow(win);
            return win;
        },
        [pipWindow],
    );

    const close = useCallback(() => {
        pipWindow?.close();
        setPipWindow(null);
    }, [pipWindow]);

    // 훅을 쓰는 컴포넌트가 사라지면 미니창도 함께 닫는다
    useEffect(() => {
        if (!pipWindow) return;
        return () => pipWindow.close();
    }, [pipWindow]);

    return { supported, pipWindow, open, close };
}
