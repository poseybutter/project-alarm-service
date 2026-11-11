"use client";

import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { fetchHolidays } from "@/features/tasks/api/holidaysApi";

/**
 * 근무일 배분용 공휴일 — 보이는 해와 앞뒤 해 (월에 걸친 업무가 연도를 넘을 수 있음).
 * 실패·로딩 중에는 빈 집합 → 코드 목록(holidays.ts)만으로 계산된다.
 */
export function useHolidays(teamId: string | null, year: number) {
    const years = [year - 1, year, year + 1];
    const results = useQueries({
        queries: years.map((y) => ({
            queryKey: ["holidays", teamId, y] as const,
            queryFn: () => fetchHolidays(y),
            enabled: Boolean(teamId),
            staleTime: 12 * 60 * 60 * 1000,
            retry: 1,
        })),
    });
    const datesKey = results.map((r) => r.data?.dates.join(",") ?? "").join("|");
    const dates = useMemo(() => new Set(datesKey.split(/[|,]/).filter(Boolean)), [datesKey]);
    // 응답이 없으면(로딩·실패) 코드 목록 이름을 쓴다 — staticHolidayName
    const namesKey = results.map((r) => JSON.stringify(r.data?.names ?? {})).join("|");
    const names = useMemo(
        () => new Map(namesKey.split("|").flatMap((json) => Object.entries(JSON.parse(json) as Record<string, string>))),
        [namesKey],
    );
    const current = results[1]?.data;
    return { dates, names, source: current?.source ?? null, reason: current?.reason };
}
