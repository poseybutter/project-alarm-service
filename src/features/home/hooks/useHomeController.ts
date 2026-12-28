"use client";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/components/AuthProvider";
import { supabase } from "@/infrastructure/supabase/client";
import { CALENDAR_WEEK_START_DOW } from "@/shared/constants";
import { buildWeekGrid } from "@/shared/utils/activityGrid";
import { readStorage, STORAGE_KEY_BUILDERS, writeStorage, removeStorage } from "@/shared/utils/browserStorage";
import { toSeoulYmd } from "@/shared/utils/toLocalYmd";
import { EXP_REWARDS, rpcAttendanceCheck } from "@/features/gamification/maple";
import { deleteTask, setTaskStatus, syncTeamCalendar } from "@/features/tasks/api/taskCommands";
import { TASK_MESSAGES } from "@/features/tasks/content/taskMessages";
import { useMyOpenQuestsQuery, useSetQuestDoneMutation } from "@/features/quests/hooks/useQuests";
import { fetchActivityCounts, fetchSeasonSnapshot, fetchWeeklyMvp } from "../api/homeApi";
import { HOME_COPY } from "../content/homeCopy";
import { buildHomeViewModel } from "../model/homeViewModel";
import type { HomeController } from "../model/homePort";
import { lastWeekRange } from "../model/weeklyMvp";
import { useHomeDataQuery, useReloadHomeData } from "./useHomeData";
import { useHomeUiState } from "./useHomeUiState";

/** 완료로 바꾼 업무가 사라지기 전 애니메이션 시간 (ms) */
const COMPLETE_ANIMATION_MS = 650;
const EMPTY: never[] = [];

// 모든 홈 조회 키는 ["home", teamId] 로 시작한다 — 점수가 바뀌면 이 접두사 하나로 함께 다시 불러온다
// (퀘스트 완료 mutation 도 이 접두사를 무효화한다)
export const homeTeamPrefix = (teamId: string | null) => ["home", teamId] as const;
export const homeActivityKey = (teamId: string | null, member: string | null) => ["home", teamId, member, "activity"] as const;
export const homeSeasonKey = (teamId: string | null) => ["home", teamId, "season"] as const;

/**
 * 홈 실제 연결 — 조회(Query)·실시간 구독·MVP·쓰기 명령을 HomeController 계약으로 묶는다.
 * 화면 값 계산은 buildHomeViewModel, 연출·확인 창은 useHomeUiState 가 맡는다.
 */
export function useHomeController(): HomeController {
    const auth = useAuth();
    const { member, playerId, teamId, teams, loading: authLoading, canWrite, modules, switchTeam, switchingTeam, teamSwitchError } = auth;
    const teamMembers = auth.assignableMembers;
    const isGuest = member === "GUEST";
    const gamification = modules.has("gamification");
    const tasksModule = modules.has("tasks");
    const today = toSeoulYmd();
    const ui = useHomeUiState();
    const queryClient = useQueryClient();

    const home = useHomeDataQuery(teamId, member, isGuest, playerId);
    const reloadHome = useReloadHomeData(teamId, member);
    // 점수(EXP·출석·완료)가 바뀌면 홈 데이터·잔디·시즌 순위를 함께 다시 불러온다
    const reloadScores = useCallback(
        () => queryClient.invalidateQueries({ queryKey: homeTeamPrefix(teamId) }),
        [queryClient, teamId],
    );
    const gameOn = Boolean(teamId && member && !isGuest && gamification);

    const grid = useMemo(() => buildWeekGrid(today), [today]);
    const activity = useQuery({
        queryKey: homeActivityKey(teamId, member),
        queryFn: () => fetchActivityCounts(teamId!, member!, grid.from, grid.to),
        enabled: gameOn,
    });
    const quests = useMyOpenQuestsQuery(gameOn ? teamId : null, member);
    const questDone = useSetQuestDoneMutation(teamId);
    const season = useQuery({
        queryKey: homeSeasonKey(teamId),
        queryFn: () => fetchSeasonSnapshot(teamId!),
        enabled: gameOn,
    });

    // 실시간 — INSERT/UPDATE 는 팀으로 거르고, DELETE 는 PK 만 와서 거르면 이벤트가 오지 않으므로 무필터
    const channelId = useId().replace(/[^a-zA-Z0-9]/g, "");
    useEffect(() => {
        if (!member || !teamId) return;
        const teamFilter = `team_id=eq.${teamId}`;
        let channel = supabase.channel(`home-realtime-${channelId}`);
        for (const table of ["players", "tasks"] as const) {
            channel = channel
                .on("postgres_changes", { event: "INSERT", schema: "public", table, filter: teamFilter }, () => void reloadScores())
                .on("postgres_changes", { event: "UPDATE", schema: "public", table, filter: teamFilter }, () => void reloadScores())
                .on("postgres_changes", { event: "DELETE", schema: "public", table }, () => void reloadScores());
        }
        channel = channel.on(
            "postgres_changes",
            { event: "*", schema: "public", table: "attendance", filter: `member=eq.${member}` },
            () => void queryClient.invalidateQueries({ queryKey: homeActivityKey(teamId, member) }),
        );
        channel.subscribe();
        return () => {
            supabase.removeChannel(channel).catch(console.error);
        };
    }, [member, teamId, reloadScores, queryClient, channelId]);

    // 지난주 MVP — 이번 주 첫 접속에 한 번, 닫은 주에는 다시 띄우지 않는다
    const { showMvp } = ui;
    useEffect(() => {
        if (!gameOn || authLoading || teamMembers.length === 0 || !teamId) return;
        const range = lastWeekRange(today, CALENDAR_WEEK_START_DOW);
        if (readStorage(STORAGE_KEY_BUILDERS.mvpDismissedWeek(teamId)) === range.thisWeekStart) return;
        const shownKey = STORAGE_KEY_BUILDERS.mvpShownInSession(teamId, range.thisWeekStart);
        if (readStorage(shownKey, "session")) return;
        writeStorage(shownKey, "1", "session");
        let cancelled = false;
        fetchWeeklyMvp(teamId, teamMembers, range)
            .then((mvp) => {
                if (!mvp) return removeStorage(shownKey, "session");
                if (!cancelled) showMvp(mvp);
            })
            .catch(() => removeStorage(shownKey, "session"));
        return () => {
            cancelled = true;
        };
    }, [gameOn, authLoading, teamMembers, teamId, today, showMvp]);

    const [attending, setAttending] = useState(false);
    const [editingTaskId, setEditingTaskId] = useState<number | null>(null);
    const myTasks = home.data?.myTasks ?? EMPTY;
    const player = home.data?.player ?? null;

    const view = useMemo(
        () =>
            home.data && member
                ? buildHomeViewModel({
                      member,
                      teamName: teams.find((t) => t.id === teamId)?.name ?? teamId ?? "",
                      isGuest,
                      canWrite,
                      modules: { gamification, tasks: tasksModule },
                      today,
                      player: home.data.player,
                      myTasks: home.data.myTasks,
                      myQuests: quests.data ?? [],
                      questsState: quests.data ? "ready" : quests.isError ? "error" : "loading",
                      questBusy: questDone.isPending,
                      teamTasks: home.data.guestTeamTasks,
                      teamMembers,
                      activityCounts: activity.data ?? {},
                      season: season.data?.season ?? null,
                      roster: season.data?.roster ?? [],
                  })
                : null,
        [home.data, member, teams, teamId, isGuest, canWrite, gamification, tasksModule, today, teamMembers, activity.data, season.data, quests.data, quests.isError, questDone.isPending],
    );

    const { showToast, celebrateScore, requestConfirm } = ui;

    const attend: HomeController["actions"]["attend"] = useCallback(
        (at) => {
            if (!player || !member || attending) return;
            if (player.attend_last === today) return showToast(HOME_COPY.toast.alreadyAttended);
            if (!teamId) return showToast(HOME_COPY.toast.noTeam);
            setAttending(true);
            rpcAttendanceCheck(member, teamId)
                .then((result) => {
                    if (!result.success) return showToast(result.message || HOME_COPY.toast.attendFailed);
                    celebrateScore(
                        { amount: result.exp || EXP_REWARDS.ATTEND, levelUp: result.levelUp, newLevel: result.newLv?.level ?? null },
                        "attend",
                        at,
                    );
                    if (!result.levelUp) showToast(HOME_COPY.toast.attended(result.exp, result.streak));
                    return reloadScores();
                })
                .finally(() => setAttending(false));
        },
        [player, member, attending, today, teamId, showToast, celebrateScore, reloadScores],
    );

    const changeTaskStatus: HomeController["actions"]["changeTaskStatus"] = useCallback(
        (taskId, status, at) => {
            const task = myTasks.find((t) => t.id === taskId);
            if (!task || !canWrite) return;
            void setTaskStatus(task, status).then((result) => {
                if (!result.ok) return showToast(result.message);
                const score = result.value;
                if (score.scored && score.sign > 0) {
                    celebrateScore(
                        { amount: score.amount, levelUp: score.levelUp, newLevel: score.newLv?.level ?? null },
                        task.priority === "긴급" ? "urgent" : "complete",
                        at,
                    );
                }
                if (task.show_on_team_calendar) {
                    void syncTeamCalendar(task.id).then((sync) => {
                        if (!sync.ok) showToast(sync.message);
                    });
                }
                // 완료는 사라지는 애니메이션이 끝난 뒤 목록을 다시 불러온다
                if (status === "완료" && task.status !== "완료") setTimeout(() => void reloadScores(), COMPLETE_ANIMATION_MS);
                else void reloadScores();
            });
        },
        [myTasks, canWrite, showToast, celebrateScore, reloadScores],
    );

    const completeMission: HomeController["actions"]["completeMission"] = useCallback(
        (questId, at) => {
            if (!member || !canWrite || questDone.isPending) return;
            questDone
                .mutateAsync({ id: questId, done: true, member })
                .then((score) => {
                    celebrateScore({ amount: score.scored ? score.amount : 0, levelUp: score.levelUp, newLevel: score.newLv?.level ?? null }, "quest", at);
                    if (!score.levelUp) showToast(score.scored ? HOME_COPY.toast.missionDone(score.amount) : HOME_COPY.toast.missionDoneNoExp);
                })
                .catch(() => showToast(HOME_COPY.toast.missionFailed));
        },
        [member, canWrite, questDone, celebrateScore, showToast],
    );

    const removeTask: HomeController["actions"]["deleteTask"] = useCallback(
        async (taskId) => {
            const task = myTasks.find((t) => t.id === taskId);
            if (!teamId || !task) return false;
            const confirmed = await requestConfirm({
                title: TASK_MESSAGES.deleteConfirmTitle,
                body: TASK_MESSAGES.deleteConfirmBody,
                confirmLabel: HOME_COPY.confirm.delete,
                danger: true,
            });
            if (!confirmed) return false;
            const result = await deleteTask(task, teamId, {
                confirmCalendarFailure: (message) =>
                    requestConfirm({
                        title: TASK_MESSAGES.deleteConfirmTitle,
                        body: `${message}\n${TASK_MESSAGES.calendarDeleteFailedConfirm}`,
                        confirmLabel: HOME_COPY.confirm.delete,
                        danger: true,
                    }),
            });
            if (!result.ok) {
                if (result.reason === "failed") showToast(result.message);
                return false;
            }
            setEditingTaskId(null);
            showToast(HOME_COPY.toast.deleted);
            void reloadHome();
            return true;
        },
        [teamId, myTasks, requestConfirm, showToast, reloadHome],
    );

    const status: HomeController["status"] =
        authLoading || (!home.data && !home.isError) ? "loading" : home.isError && !home.data ? "error" : "ready";

    return {
        status,
        retrying: home.isFetching,
        view,
        attending,
        editingTask: editingTaskId === null ? null : (myTasks.find((t) => t.id === editingTaskId) ?? null),
        celebration: ui.celebration,
        confirm: ui.confirm,
        toast: ui.toast,
        team: { teams, currentTeamId: teamId, switching: switchingTeam, error: teamSwitchError },
        actions: {
            retry: () => void home.refetch(),
            switchTeam: (id) => void switchTeam(id).catch(() => undefined),
            attend,
            changeTaskStatus,
            completeMission,
            retryMissions: () => void quests.refetch(),
            openTaskEditor: (taskId) => canWrite && setEditingTaskId(taskId),
            closeTaskEditor: () => setEditingTaskId(null),
            // 수정 창 저장은 상태(점수)도 바꿀 수 있다
            taskSaved: (outcome) => {
                if (outcome.levelUp) ui.celebrateScore({ amount: 0, levelUp: true, newLevel: outcome.newLevel }, "complete");
                if (outcome.warnings.length > 0) ui.showToast(outcome.warnings.join(" "));
                void reloadScores();
            },
            deleteTask: removeTask,
            resolveConfirm: ui.resolveConfirm,
            dismissLevelUp: ui.dismissLevelUp,
            dismissMvp: () => {
                if (teamId) writeStorage(STORAGE_KEY_BUILDERS.mvpDismissedWeek(teamId), lastWeekRange(today, CALENDAR_WEEK_START_DOW).thisWeekStart);
                ui.dismissMvp();
            },
            expGainDone: ui.expGainDone,
            dismissToast: ui.dismissToast,
        },
    };
}
