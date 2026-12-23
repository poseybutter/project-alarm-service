"use client";

import { useEffect, useId } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/components/AuthProvider";
import { supabase } from "@/infrastructure/supabase/client";
import type { Player } from "@/shared/types";
import { useMyOpenQuestsQuery } from "@/features/quests/hooks/useQuests";
import { buildShellStatus, type ShellStatus } from "../model/shellModel";

/**
 * 도크·상태 바 값 — 내 player(레벨·EXP·연속 출석)와 남은 퀘스트 수.
 * 조회 키를 ["home", teamId, …] 아래에 두어, 홈에서 출석·완료로 점수가 바뀌면 함께 다시 불러온다.
 * 다른 화면(업무 등)에서 점수가 바뀌는 경우는 내 player 행 실시간 변경으로 다시 불러온다.
 */
export const shellPlayerKey = (teamId: string | null, member: string | null) => ["home", teamId, "shell-player", member] as const;

type ShellPlayer = Pick<Player, "exp" | "attend_streak">;

async function fetchShellPlayer(teamId: string, member: string, playerId: number | null): Promise<ShellPlayer | null> {
    // 본인 player 는 멤버십 연결 행(playerId)으로 찾고, 이름은 폴백으로만 (homeApi 와 같은 기준)
    const query = supabase.from("players").select("exp, attend_streak");
    const { data, error } = await (playerId != null ? query.eq("id", playerId) : query.eq("team_id", teamId).eq("name", member)).maybeSingle();
    if (error) throw error;
    return (data as ShellPlayer | null) ?? null;
}

export function useShellStatus(): ShellStatus | null {
    const { member, teamId, playerId, modules } = useAuth();
    const gamification = modules.has("gamification");
    const enabled = Boolean(teamId && member && member !== "GUEST" && gamification);
    const player = useQuery({
        queryKey: shellPlayerKey(teamId, member),
        queryFn: () => fetchShellPlayer(teamId!, member!, playerId),
        enabled,
    });
    const quests = useMyOpenQuestsQuery(enabled ? teamId : null, member);

    // 도크는 모든 화면에 붙어 있으므로 어느 화면에서 점수가 바뀌어도 따라가게 내 player 행을 구독한다
    const queryClient = useQueryClient();
    const channelId = useId().replace(/[^a-zA-Z0-9]/g, "");
    useEffect(() => {
        if (!enabled) return;
        const filter = playerId != null ? `id=eq.${playerId}` : `team_id=eq.${teamId}`;
        const channel = supabase
            .channel(`shell-player-${channelId}`)
            .on("postgres_changes", { event: "UPDATE", schema: "public", table: "players", filter }, () => {
                void queryClient.invalidateQueries({ queryKey: shellPlayerKey(teamId, member) });
            })
            .subscribe();
        return () => {
            supabase.removeChannel(channel).catch(console.error);
        };
    }, [enabled, playerId, teamId, member, channelId, queryClient]);
    return buildShellStatus({ player: player.data ?? null, openQuests: quests.data ? quests.data.length : null, gamification: enabled });
}
