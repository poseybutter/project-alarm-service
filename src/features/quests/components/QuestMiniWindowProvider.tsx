"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@/components/AuthProvider";
import { useDocumentPip } from "@/hooks/useDocumentPip";
import QuestMiniWindow from "@/features/quests/components/QuestMiniWindow";

const MINI_WINDOW_SIZE = { width: 320, height: 440 };

type QuestMiniWindowContextType = {
    /** 브라우저가 지원하고, 로그인한 팀원이며, 게이미피케이션 모듈이 켜져 있을 때만 true */
    available: boolean;
    isOpen: boolean;
    toggle: () => void;
};

const QuestMiniWindowContext = createContext<QuestMiniWindowContextType>({
    available: false,
    isOpen: false,
    toggle: () => {},
});

/**
 * 퀘스트 미니창 Provider — 루트 레이아웃에 두어 페이지를 옮겨도 미니창이 닫히지 않게 한다.
 * 미니창 내용은 같은 React 트리의 portal 이라 로그인 세션·Query 캐시를 그대로 공유한다.
 */
export function QuestMiniWindowProvider({ children }: { children: ReactNode }) {
    const { member, teamId, modules } = useAuth();
    const { supported, pipWindow, open, close } = useDocumentPip();
    const available =
        supported && Boolean(member && teamId) && member !== "GUEST" && modules.has("gamification");

    // 로그아웃하거나 팀의 게이미피케이션 모듈이 꺼지면 열린 미니창을 닫는다
    useEffect(() => {
        if (!available && pipWindow) close();
    }, [available, close, pipWindow]);

    const toggle = useCallback(() => {
        if (pipWindow) {
            close();
            return;
        }
        open(MINI_WINDOW_SIZE).catch((error) => {
            console.error("[quest-mini-window] 미니창을 열지 못했습니다", error);
        });
    }, [close, open, pipWindow]);

    const value = useMemo(
        () => ({ available, isOpen: pipWindow !== null, toggle }),
        [available, pipWindow, toggle],
    );

    return (
        <QuestMiniWindowContext.Provider value={value}>
            {children}
            {available && pipWindow && createPortal(<QuestMiniWindow />, pipWindow.document.body)}
        </QuestMiniWindowContext.Provider>
    );
}

export function useQuestMiniWindow() {
    return useContext(QuestMiniWindowContext);
}

/** 홈 퀘스트 목록 머리의 미니창 버튼 — 쓸 수 없는 환경에서는 렌더하지 않는다 */
export function QuestMiniWindowButton() {
    const { available, isOpen, toggle } = useQuestMiniWindow();
    if (!available) return null;
    return (
        <button
            type="button"
            onClick={toggle}
            aria-pressed={isOpen}
            title="다른 창 위에 항상 떠 있는 퀘스트 미니창"
            className="rounded border border-amber-700/40 px-2.5 py-1 text-xs font-bold text-amber-800 hover:bg-amber-100 transition-colors"
        >
            {isOpen ? "미니창 닫기" : "📌 미니창"}
        </button>
    );
}
