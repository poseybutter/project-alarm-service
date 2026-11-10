"use client";

import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/infrastructure/supabase/client";
import { myOpenQuestsKey } from "@/features/quests/hooks/useQuests";

// 채널 이름 충돌 방지 (useNotifications 와 같은 이유 — 같은 topic 재사용 시 subscribe 이후 .on() 오류)
let channelSeq = 0;

/**
 * 내 미완료 퀘스트 Realtime 반영 — 다른 화면·다른 창·다른 기기에서 바뀐 퀘스트를 다시 불러온다.
 * 퀘스트 펫과 퀘스트 작은 창(/quest-window)이 함께 쓴다. 필터 규칙은 홈 Realtime 구독과 같다.
 */
export function useQuestsRealtime(teamId: string | null, member: string | null) {
    const queryClient = useQueryClient();

    useEffect(() => {
        if (!teamId) return;
        const refresh = () => {
            void queryClient.invalidateQueries({ queryKey: myOpenQuestsKey(teamId, member) });
        };
        const teamFilter = `team_id=eq.${teamId}`;
        const channel = supabase
            .channel(`quest-mine-${++channelSeq}`)
            .on("postgres_changes", { event: "INSERT", schema: "public", table: "quests", filter: teamFilter }, refresh)
            .on("postgres_changes", { event: "UPDATE", schema: "public", table: "quests", filter: teamFilter }, refresh)
            // DELETE 페이로드에는 PK 만 있어 필터를 걸면 이벤트가 오지 않는다
            .on("postgres_changes", { event: "DELETE", schema: "public", table: "quests" }, refresh)
            .subscribe();
        return () => {
            supabase.removeChannel(channel).catch(console.error);
        };
    }, [member, queryClient, teamId]);
}
