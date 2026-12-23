import type { Player, Quest, Season, Task } from "@/shared/types";
import { EXP_REWARDS, calcLevel, expBar, getNextLevel } from "@/features/gamification/levels";
import { rankName } from "@/features/gamification/content/ranks";
import { ACHIEVEMENT_TITLES } from "@/features/gamification/titles";
import { ACTIVITY_GRID, activityLevel, activityTooltip, buildWeekGrid, type ActivityLevel } from "@/shared/utils/activityGrid";
import { daysUntil, ddayLabel, summarizeTask, TASK_DUE_ALERT_DAYS, type TaskSummary } from "@/features/tasks/model/taskSummary";
import { buildSeasonBanner, buildSeasonStanding, type SeasonBannerModel } from "./seasonBanner";

/**
 * 홈 화면 모델 — 원본 데이터(조회 결과·팀 설정·권한·오늘)를 화면이 그릴 값으로 바꾸는 순수 함수.
 * 화면(HomeScreen)은 이 결과만 그린다. 실제 조회든 견본이든 같은 입력이면 같은 화면이다.
 */

export const DONE_STATUS = "완료";

export type HomeSource = {
    member: string;
    teamName: string;
    isGuest: boolean;
    canWrite: boolean;
    modules: { gamification: boolean; tasks: boolean };
    /** KST 오늘 (YYYY-MM-DD) */
    today: string;
    player: Player | null;
    myTasks: readonly Task[];
    /** 내 미완료 퀘스트 (일일 미션) */
    myQuests: readonly Quest[];
    /** 미션 조회 상태 — 실패를 빈 목록으로 보이지 않게 따로 둔다 */
    questsState: "loading" | "error" | "ready";
    /** 미션 완료 요청 처리 중 */
    questBusy: boolean;
    /** 게스트 화면용 팀 전체 업무 */
    teamTasks: readonly Task[];
    /** 게스트 화면의 팀원 순서 */
    teamMembers: readonly string[];
    /** 날짜별 활동 수 (잔디) */
    activityCounts: Readonly<Record<string, number>>;
    season: Season | null;
    /** 팀 EXP 내림차순 */
    roster: readonly { name: string; exp: number }[];
};

export type CharacterModel = {
    name: string;
    avatarUrl: string | null;
    level: number;
    rank: string;
    exp: number;
    /** 다음 랭크까지 남은 EXP. 마지막 랭크면 null */
    expToNext: number | null;
    /** 현재 랭크 구간 진행률 0~100 */
    progress: number;
    monthExp: number;
    streak: number;
    attended: boolean;
};

export type ActivityCell = { date: string; count: number; level: ActivityLevel; title: string; today: boolean };

export type ActivityModel = {
    monthLabels: string[];
    rows: { label: string; cells: ActivityCell[] }[];
    todayCount: number;
    activeDays: number;
};

/** 일일 미션 — 내 미완료 퀘스트. 완료하면 set_quest_done RPC 가 EXP 를 준다 */
export type MissionModel = {
    state: "loading" | "error" | "ready";
    /** 완료 요청 처리 중 — 버튼을 잠근다 */
    busy: boolean;
    items: { id: number; title: string; project: string | null; due: string | null; reward: number }[];
    readOnly: boolean;
};

export type AchievementModel = {
    items: { id: string; icon: string; name: string; desc: string; earned: boolean }[];
    earned: number;
    total: number;
};

export type GuestModel = {
    members: { name: string; doing: number; done: number; starred: boolean }[];
    urgent: { id: number; title: string; member: string; dday: string }[];
};

export type HomeViewModel = {
    mode: "member" | "guest";
    memberName: string;
    teamName: string;
    season: SeasonBannerModel | null;
    /** 게이미피케이션이 켜진 팀에서만. player 가 없으면 notConfigured */
    character: { state: "ready"; value: CharacterModel } | { state: "notConfigured" } | null;
    /** 출석 버튼 — 쓰기 권한·게이미피케이션·player 가 있을 때만 */
    canAttend: boolean;
    activity: ActivityModel | null;
    missions: MissionModel | null;
    /** 업적 — 플레이어 기록으로 판정 (프로필 칭호와 같은 기준) */
    achievements: AchievementModel | null;
    /** 업무 모듈이 켜진 팀에서만 (회원 화면) */
    myTasks: { items: TaskSummary[]; readOnly: boolean } | null;
    /** 업무 모듈이 켜진 팀의 게스트 화면 */
    guest: GuestModel | null;
};

export function buildCharacter(player: Player, member: string, today: string): CharacterModel {
    const level = calcLevel(player.exp);
    const next = getNextLevel(player.exp);
    return {
        name: member,
        avatarUrl: player.avatar_url,
        level: level.level,
        rank: rankName(level.level),
        exp: player.exp,
        expToNext: next ? next.exp - player.exp : null,
        progress: next ? expBar(player.exp) : 100,
        monthExp: player.month_exp || 0,
        streak: player.attend_streak || 0,
        attended: player.attend_last === today,
    };
}

export function buildActivity(counts: Readonly<Record<string, number>>, today: string): ActivityModel {
    const { grid, monthLabels } = buildWeekGrid(today);
    let activeDays = 0;
    const rows = grid.map((dates, r) => ({
        label: ACTIVITY_GRID.rowLabels[r] ?? "",
        cells: dates.map<ActivityCell>((date) => {
            const count = counts[date] ?? 0;
            if (count > 0) activeDays++;
            return { date, count, level: activityLevel(count), title: activityTooltip(date, count), today: date === today };
        }),
    }));
    return { monthLabels, rows, todayCount: counts[today] ?? 0, activeDays };
}

/** 업적 달성 여부 — 판정 기준은 gamification/titles 의 ACHIEVEMENT_TITLES */
export function buildAchievements(player: Player): AchievementModel {
    const items = ACHIEVEMENT_TITLES.map((t) => ({ id: t.id, icon: t.icon, name: t.name, desc: t.desc, earned: Boolean(t.condition?.(player)) }));
    return { items, earned: items.filter((i) => i.earned).length, total: items.length };
}

export function buildGuest(tasks: readonly Task[], members: readonly string[], today: string): GuestModel {
    const open = (t: Task) => t.status !== DONE_STATUS;
    return {
        members: members.map((name) => {
            const mine = tasks.filter((t) => t.member === name);
            return {
                name,
                doing: mine.filter(open).length,
                done: mine.length - mine.filter(open).length,
                starred: mine.some((t) => open(t) && t.is_starred),
            };
        }),
        urgent: tasks
            .filter((t) => open(t) && t.end_date && daysUntil(today, t.end_date) <= TASK_DUE_ALERT_DAYS)
            .map((t) => ({ t, days: daysUntil(today, t.end_date!) }))
            .sort((a, b) => a.days - b.days)
            .map(({ t, days }) => ({ id: t.id, title: t.proj, member: t.member, dday: ddayLabel(days) })),
    };
}

export function buildHomeViewModel(source: HomeSource): HomeViewModel {
    const { member, today, player, modules } = source;
    const isMember = !source.isGuest;
    const gamify = isMember && modules.gamification;
    return {
        mode: isMember ? "member" : "guest",
        memberName: member,
        teamName: source.teamName,
        season: gamify ? buildSeasonBanner(source.season, buildSeasonStanding(source.roster, member), today) : null,
        character: !gamify ? null : player ? { state: "ready", value: buildCharacter(player, member, today) } : { state: "notConfigured" },
        canAttend: gamify && source.canWrite && player !== null,
        activity: gamify && player ? buildActivity(source.activityCounts, today) : null,
        achievements: gamify && player ? buildAchievements(player) : null,
        missions:
            gamify && player
                ? {
                      state: source.questsState,
                      busy: source.questBusy,
                      items: source.myQuests.map((q) => ({ id: q.id, title: q.content, project: q.proj, due: q.end_date, reward: EXP_REWARDS.QUEST })),
                      readOnly: !source.canWrite,
                  }
                : null,
        myTasks:
            isMember && modules.tasks
                ? {
                      items: source.myTasks.filter((t) => t.status !== DONE_STATUS).map((t) => summarizeTask(t, today)),
                      readOnly: !source.canWrite,
                  }
                : null,
        guest: !isMember && modules.tasks ? buildGuest(source.teamTasks, source.teamMembers, today) : null,
    };
}
