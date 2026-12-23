import type { ModuleKey } from "@/features/team-context/types";
import type { Player } from "@/shared/types";
import { calcLevel, expBar, getNextLevel } from "@/features/gamification/levels";
import { rankName } from "@/features/gamification/content/ranks";
import { SHELL_ACCOUNT, SHELL_HIDDEN_PATHS, type ShellNavItem } from "../content/shellNav";

/**
 * 공통 틀 판정 — 순수 함수. 경로·로그인·팀 모듈·권한을 넣으면 무엇을 보일지 돌려준다.
 */

/** 틀(도크)을 보일지 — 로그인이 끝나 사용자가 있고, 숨김 경로가 아닐 때 */
export function shouldShowShell({ pathname, loading, member }: { pathname: string; loading: boolean; member: string | null }) {
    if (loading || !member) return false;
    if ((SHELL_HIDDEN_PATHS.exact as readonly string[]).includes(pathname)) return false;
    return !SHELL_HIDDEN_PATHS.prefix.some((prefix) => pathname.startsWith(prefix));
}

/** 팀 모듈이 켜진 메뉴만 */
export function visibleNavItems(items: readonly ShellNavItem[], modules: ReadonlySet<ModuleKey>) {
    return items.filter((item) => item.module === null || modules.has(item.module));
}

/** 현재 화면인지 — 같은 경로이거나 그 아래 경로 (/home 과 루트 / 는 같은 홈) */
export function isCurrentPath(pathname: string, href: string) {
    if (href === "/home" && pathname === "/") return true;
    return pathname === href || pathname.startsWith(`${href}/`);
}

export type AccountMenuKey = keyof typeof SHELL_ACCOUNT.items;

/** 계정 메뉴 항목 — 에이전트는 모듈이 켜진 팀, 관리자 콘솔은 팀 관리자 이상(조직 등급 포함) */
export function accountMenuItems({
    modules,
    role,
    hasOrgGrade,
}: {
    modules: ReadonlySet<ModuleKey>;
    role: string;
    hasOrgGrade: boolean;
}): AccountMenuKey[] {
    const keys: AccountMenuKey[] = ["profile"];
    if (modules.has("agent")) keys.push("agents");
    if (role === "admin" || hasOrgGrade) keys.push("admin");
    keys.push("logout");
    return keys;
}

export type ShellStatus = {
    level: number;
    rank: string;
    /** 현재 랭크 구간 진행률 0~100 */
    progress: number;
    streak: number;
    /** 남은 미션(내 미완료 퀘스트) 수. 모르면 null */
    missions: number | null;
};

/** 도크·상태 바 값 — 게이미피케이션이 꺼졌거나 player 가 없으면 null (메뉴만 보인다) */
export function buildShellStatus({
    player,
    openQuests,
    gamification,
}: {
    player: Pick<Player, "exp" | "attend_streak"> | null;
    openQuests: number | null;
    gamification: boolean;
}): ShellStatus | null {
    if (!gamification || !player) return null;
    const level = calcLevel(player.exp).level;
    return {
        level,
        rank: rankName(level),
        progress: getNextLevel(player.exp) ? expBar(player.exp) : 100,
        streak: player.attend_streak || 0,
        missions: openQuests,
    };
}
