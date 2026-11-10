"use client";

import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchHomeData } from "@/features/home/api/homeApi";

export const homeKey = (teamId: string | null, member: string | null) =>
    ["home", teamId, member] as const;

export function useHomeDataQuery(
    teamId: string | null,
    member: string | null,
    isGuest: boolean,
    playerId: number | null,
) {
    return useQuery({
        queryKey: homeKey(teamId, member),
        queryFn: () => fetchHomeData(teamId!, member!, isGuest, playerId),
        enabled: Boolean(teamId && member),
    });
}

/** 재조회 트리거 — 기존 loadData() 호출부 호환용. 중복 요청 병합은 Query 담당 */
export function useReloadHomeData(
    teamId: string | null,
    member: string | null,
) {
    const queryClient = useQueryClient();
    return useCallback(
        () => queryClient.invalidateQueries({ queryKey: homeKey(teamId, member) }),
        [queryClient, teamId, member],
    );
}
