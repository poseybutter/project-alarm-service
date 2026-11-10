"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import QuestTodoPanel from "@/features/quests/components/QuestTodoPanel";
import { QUEST_WINDOW_CHANNEL, storeDetachedSize } from "@/features/quests/components/questPortal";
import { useQuestsRealtime } from "@/features/quests/hooks/useQuestsRealtime";

/**
 * 퀘스트 작은 창(/quest-window) — Safari·Firefox PC 에서 포털 버튼이 window.open 으로 연다.
 * - 패널만 창 가득 보여주고, 메뉴·펫은 띄우지 않는다 (Nav·QuestPet 이 이 경로를 제외)
 * - 독립된 창이라 본창을 최소화하거나 다른 페이지로 옮겨도 남는다. 항상 위에 뜨지는 않는다
 * - 닫힐 때 창 크기를 저장하고 본창의 펫에 알린다
 */
export default function QuestWindowPage() {
    const { member, teamId } = useAuth();
    const router = useRouter();
    useQuestsRealtime(teamId, member);

    useEffect(() => {
        const onPageHide = () => {
            storeDetachedSize({ width: window.innerWidth, height: window.innerHeight });
            if (typeof BroadcastChannel === "undefined") return;
            const channel = new BroadcastChannel(QUEST_WINDOW_CHANNEL);
            channel.postMessage({ type: "closed" });
            channel.close();
        };
        window.addEventListener("pagehide", onPageHide);
        return () => window.removeEventListener("pagehide", onPageHide);
    }, []);

    function returnToApp() {
        // 본창을 앞으로 가져오고 작은 창을 닫는다 (본창이 이미 닫혔으면 닫기만 한다)
        window.opener?.focus();
        window.close();
        // 주소로 직접 연 탭은 스크립트로 닫을 수 없으므로 홈으로 보낸다
        setTimeout(() => {
            if (!window.closed) router.push("/home");
        }, 100);
    }

    return (
        <div className="h-dvh">
            <QuestTodoPanel detached onClose={returnToApp} />
        </div>
    );
}
