/**
 * 팀 가입 링크 (/login?team=<팀 id>) — 팀 관리자가 공유하고, 신규 사용자가 로그인한 뒤 대기 화면에서 그 팀으로 가입을 요청한다.
 * Google 로그인 왕복 동안 팀 id 를 브라우저에 잠깐 보관한다 (POST /api/access-request 성공 시 지운다).
 */

const STORAGE_KEY = "join_team_request";
const TEAM_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export function isValidJoinTeamId(value: string | null | undefined): value is string {
    return !!value && TEAM_ID_PATTERN.test(value);
}

export function buildJoinTeamLink(origin: string, teamId: string) {
    const url = new URL("/login", origin);
    url.searchParams.set("team", teamId);
    return url.toString();
}

export function rememberJoinTeam(teamId: string | null | undefined) {
    if (!isValidJoinTeamId(teamId)) return;
    try {
        localStorage.setItem(STORAGE_KEY, teamId);
    } catch {
        /* 저장소 차단 — 대기 화면 안내로 대신한다 */
    }
}

export function readJoinTeam() {
    try {
        const value = localStorage.getItem(STORAGE_KEY);
        return isValidJoinTeamId(value) ? value : null;
    } catch {
        return null;
    }
}

export function forgetJoinTeam() {
    try {
        localStorage.removeItem(STORAGE_KEY);
    } catch {
        /* ignore */
    }
}
