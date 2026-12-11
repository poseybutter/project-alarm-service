import { apiFetch } from "@/shared/api/client";
import type { BriefTask } from "@/features/report/briefCards";
import type { EmbedStyles } from "@/features/report/embedStyles";

// 임베드 꾸미기·링크 관리 (src/app/api/admin/report-embed-styles, report-embed-token) — 순수 호출만

export type EmbedStudioData = {
    teamName: string;
    period: { from: string; to: string };
    tasks: BriefTask[];
    /** 담당자별 보기 순서 (관리자 화면 팀원 순서) */
    memberOrder: string[];
    styles: EmbedStyles;
    updatedAt: string | null;
    previous: { from: string; styles: EmbedStyles } | null;
};

export type EmbedTokenStatus = { createdAt: string; lastUsedAt: string | null } | null;

const stylesPath = (teamId: string) => `/api/admin/report-embed-styles?team=${encodeURIComponent(teamId)}`;
const tokenPath = (teamId: string) => `/api/admin/report-embed-token?team=${encodeURIComponent(teamId)}`;

export function fetchEmbedStudio(teamId: string) {
    return apiFetch<EmbedStudioData>(stylesPath(teamId));
}

export function putEmbedStyles(teamId: string, styles: EmbedStyles, expectedUpdatedAt: string | null) {
    return apiFetch<{ styles: EmbedStyles; updatedAt: string }>(stylesPath(teamId), {
        method: "PUT",
        body: { styles, expectedUpdatedAt },
    });
}

export async function fetchEmbedTokenStatus(teamId: string): Promise<EmbedTokenStatus> {
    return (await apiFetch<{ token: EmbedTokenStatus }>(tokenPath(teamId))).token;
}

/** 원문 토큰은 이 응답에서만 받는다 */
export function issueEmbedToken(teamId: string) {
    return apiFetch<{ token: string; createdAt: string }>(tokenPath(teamId), { method: "POST" });
}

export function revokeEmbedToken(teamId: string) {
    return apiFetch<unknown>(tokenPath(teamId), { method: "DELETE" });
}
