import { apiFetch } from "@/shared/api/client";
import type { BriefTask } from "@/features/report/briefCards";
import type { EmbedStyles } from "@/features/report/embedStyles";

// 임베드 꾸미기·주별 링크 관리 (src/app/api/admin/report-embed-styles, report-embed-token) — 순수 호출만
// offset: 이번 주 0, 지난주 -1 … (db/V94). 기간은 서버가 계산한다

export type EmbedPeriod = { from: string; to: string };

export type EmbedStudioData = {
    teamName: string;
    period: EmbedPeriod;
    tasks: BriefTask[];
    /** 담당자별 보기 순서 (관리자 화면 팀원 순서) */
    memberOrder: string[];
    /** 그 주 꾸밈 — 그 주에 저장한 것이 없으면 previous 에서 이어받은 것 */
    styles: EmbedStyles;
    /** 그 주에 저장한 시각 — null 이면 아직 저장 전(이어받는 중) */
    updatedAt: string | null;
    /** 앞선 주 중 가장 최근에 저장한 꾸밈 (이어받기 원본) */
    previous: { from: string; styles: EmbedStyles } | null;
    /** 회의날(기간 끝)이 지난 기간인가 (db/V95) */
    ended: boolean;
    /** 끝난 기간 저장본 시각 — tasks 가 저장본이면 그 시각, 아직 저장본이 없으면 null(지금 업무) */
    snapshotAt: string | null;
};

/** 활성 링크 — period 가 null 이면 V94 이전의 "이번 기간(자동)" 링크 */
export type EmbedTokenInfo = { id: number; period: EmbedPeriod | null; createdAt: string; lastUsedAt: string | null };

const team = (teamId: string) => `team=${encodeURIComponent(teamId)}`;
const stylesPath = (teamId: string, offset: number) => `/api/admin/report-embed-styles?${team(teamId)}&offset=${offset}`;
const tokenPath = "/api/admin/report-embed-token";

export function fetchEmbedStudio(teamId: string, offset: number) {
    return apiFetch<EmbedStudioData>(stylesPath(teamId, offset));
}

export function putEmbedStyles(teamId: string, offset: number, styles: EmbedStyles, expectedUpdatedAt: string | null) {
    return apiFetch<{ styles: EmbedStyles; updatedAt: string }>(stylesPath(teamId, offset), {
        method: "PUT",
        body: { styles, expectedUpdatedAt },
    });
}

export function fetchEmbedTokens(teamId: string, offset: number) {
    return apiFetch<{ tokens: EmbedTokenInfo[]; period: EmbedPeriod | null }>(`${tokenPath}?${team(teamId)}&offset=${offset}`);
}

/** 그 주 링크 발급·재발급 — 원문 토큰은 이 응답에서만 받는다 */
export function issueEmbedToken(teamId: string, offset: number) {
    return apiFetch<{ token: string; id: number; createdAt: string; period: EmbedPeriod }>(`${tokenPath}?${team(teamId)}`, {
        method: "POST",
        body: { offset },
    });
}

/** 끝난 기간 저장본을 지금 업무 상태로 다시 저장 (db/V95) */
export function retakeEmbedSnapshot(teamId: string, offset: number, period: EmbedPeriod) {
    const range = `from=${encodeURIComponent(period.from)}&to=${encodeURIComponent(period.to)}`;
    return apiFetch<{ takenAt: string; period: EmbedPeriod }>(
        `/api/admin/report-embed-snapshot?${team(teamId)}&offset=${offset}&${range}`,
        { method: "POST" },
    );
}

export function revokeEmbedToken(teamId: string, id: number) {
    return apiFetch<{ revoked: boolean }>(`${tokenPath}?${team(teamId)}&id=${id}`, { method: "DELETE" });
}
