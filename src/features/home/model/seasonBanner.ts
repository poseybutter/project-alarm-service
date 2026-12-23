import type { Season } from "@/shared/types";
import { daysUntil } from "@/features/tasks/model/taskSummary";

/**
 * 시즌 배너 상태 판정 — 기존 SeasonBanner 와 같은 규칙을 순수 함수로.
 * 문구는 화면 콘텐츠(homeCopy)에서 phase 와 값으로 조립한다.
 */

/** 시즌 시작 뒤 이 일수까지는 「시작」 배너 */
export const SEASON_OPENING_DAYS = 14;
/** 종료까지 이 일수 이하이면 「막판」 배너 */
export const SEASON_FINAL_DAYS = 3;
/** 종료 뒤 이 일수까지는 MVP 이름을 보여 준다 */
export const SEASON_MVP_DAYS = 14;

export type SeasonStanding = {
    /** 팀 EXP 1위 이름 */
    leaderName: string | null;
    /** 내 순위 (1부터). 랭킹에 없으면 null */
    myRank: number | null;
    /** 1위와의 EXP 차이. 내가 없으면 null */
    gapToLeader: number | null;
};

export type SeasonBannerModel =
    | { phase: "opening"; label: string; subLabel: string | null; standing: SeasonStanding }
    | { phase: "running" | "final"; label: string; subLabel: string | null; daysLeft: number; standing: SeasonStanding }
    | { phase: "ended"; label: string; subLabel: string | null; mvpName: string | null };

export function buildSeasonStanding(roster: readonly { name: string; exp: number }[], me: string | null): SeasonStanding {
    if (roster.length === 0) return { leaderName: null, myRank: null, gapToLeader: null };
    const index = me ? roster.findIndex((p) => p.name === me) : -1;
    return {
        leaderName: roster[0].name,
        myRank: index >= 0 ? index + 1 : null,
        gapToLeader: index >= 0 ? roster[0].exp - roster[index].exp : null,
    };
}

/** 보여 줄 배너. 시즌이 없거나 시작 전이면 null */
export function buildSeasonBanner(season: Season | null, standing: SeasonStanding, today: string): SeasonBannerModel | null {
    if (!season) return null;
    const base = { label: season.label, subLabel: season.sub_label };
    const daysLeft = daysUntil(today, season.range_end);
    if (season.status === "ended" || daysLeft < 0) {
        const daysSinceEnd = -daysLeft;
        return {
            ...base,
            phase: "ended",
            mvpName: daysSinceEnd <= SEASON_MVP_DAYS ? (season.mvp_member ?? standing.leaderName) : null,
        };
    }
    const daysSinceStart = -daysUntil(today, season.range_start);
    if (daysSinceStart < 0) return null;
    if (daysSinceStart <= SEASON_OPENING_DAYS) return { ...base, phase: "opening", standing };
    return { ...base, phase: daysLeft <= SEASON_FINAL_DAYS ? "final" : "running", daysLeft, standing };
}
