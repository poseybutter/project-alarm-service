"use client";

import { useCallback, useMemo, useState } from "react";
import { EXP_REWARDS, calcLevel } from "@/features/gamification/levels";
import { TASK_MESSAGES } from "@/features/tasks/content/taskMessages";
import { toSeoulYmd } from "@/shared/utils/toLocalYmd";
import { HOME_COPY } from "../content/homeCopy";
import { buildHomeViewModel, type HomeSource } from "../model/homeViewModel";
import type { HomeController } from "../model/homePort";
import { useHomeUiState } from "../hooks/useHomeUiState";
import { formToUpdate, type TaskFormValues } from "@/features/tasks/model/taskForm";
import { buildHomeFixture, FIXTURE_TEAMS } from "./homeFixture";

/**
 * 홈 견본 연결 — 실제 연결(useHomeController)과 같은 계약을 메모리 데이터로 흉내 낸다.
 * 출석·상태 변경·삭제는 이 화면 안에서만 바뀌고 새로고침하면 처음으로 돌아간다.
 */
/** 견본 전용 — 수정 창 저장을 메모리에 반영 (실제 연결의 saveTask 자리) */
export type HomeFixtureController = HomeController & { fixture: { saveTask: (taskId: number, form: TaskFormValues, projectId: number) => void } };

export function useHomeFixture(variant: "member" | "guest" = "member"): HomeFixtureController {
    const today = toSeoulYmd();
    const [source, setSource] = useState<HomeSource>(() => buildHomeFixture(today, variant));
    const [editingTaskId, setEditingTaskId] = useState<number | null>(null);
    // 견본 팀 두 개 — 제목의 팀 전환 선택 상자를 볼 수 있게 (이름만 바뀐다)
    const [teamId, setTeamId] = useState<string>(FIXTURE_TEAMS[0].id);
    const ui = useHomeUiState();
    const teamName = FIXTURE_TEAMS.find((t) => t.id === teamId)?.name ?? source.teamName;
    const view = useMemo(() => buildHomeViewModel({ ...source, teamName }), [source, teamName]);
    const { showToast, celebrateScore, requestConfirm } = ui;

    const attend: HomeController["actions"]["attend"] = useCallback(
        (at) => {
            const player = source.player;
            if (!player) return;
            if (player.attend_last === today) return showToast(HOME_COPY.toast.alreadyAttended);
            const exp = player.exp + EXP_REWARDS.ATTEND;
            const levelUp = calcLevel(exp).level > calcLevel(player.exp).level;
            const streak = player.attend_streak + 1;
            setSource((s) => ({
                ...s,
                player: s.player && { ...s.player, exp, month_exp: s.player.month_exp + EXP_REWARDS.ATTEND, attend_last: today, attend_streak: streak },
                activityCounts: { ...s.activityCounts, [today]: (s.activityCounts[today] ?? 0) + 1 },
            }));
            celebrateScore({ amount: EXP_REWARDS.ATTEND, levelUp, newLevel: calcLevel(exp).level }, "attend", at);
            if (!levelUp) showToast(HOME_COPY.toast.attended(EXP_REWARDS.ATTEND, streak));
        },
        [source.player, today, showToast, celebrateScore],
    );

    const changeTaskStatus: HomeController["actions"]["changeTaskStatus"] = useCallback(
        (taskId, status, at) => {
            const task = source.myTasks.find((t) => t.id === taskId);
            if (!task) return;
            const entersDone = status === "완료" && task.status !== "완료";
            const player = source.player;
            if (entersDone && player) {
                const amount = task.priority === "긴급" ? EXP_REWARDS.URGENT : EXP_REWARDS.COMPLETE;
                const exp = player.exp + amount;
                const newLevel = calcLevel(exp).level;
                celebrateScore({ amount, levelUp: newLevel > calcLevel(player.exp).level, newLevel }, task.priority === "긴급" ? "urgent" : "complete", at);
                setSource((s) => ({
                    ...s,
                    player: s.player && { ...s.player, exp, month_exp: s.player.month_exp + amount, total_done: s.player.total_done + 1 },
                }));
            }
            setSource((s) => ({ ...s, myTasks: s.myTasks.map((t) => (t.id === taskId ? { ...t, status } : t)) }));
        },
        [source.myTasks, source.player, celebrateScore],
    );

    const completeMission: HomeController["actions"]["completeMission"] = useCallback(
        (questId, at) => {
            const player = source.player;
            if (!player || !source.myQuests.some((q) => q.id === questId)) return;
            const exp = player.exp + EXP_REWARDS.QUEST;
            const newLevel = calcLevel(exp).level;
            const levelUp = newLevel > calcLevel(player.exp).level;
            setSource((s) => ({
                ...s,
                myQuests: s.myQuests.filter((q) => q.id !== questId),
                player: s.player && { ...s.player, exp, month_exp: s.player.month_exp + EXP_REWARDS.QUEST },
            }));
            celebrateScore({ amount: EXP_REWARDS.QUEST, levelUp, newLevel }, "quest", at);
            if (!levelUp) showToast(HOME_COPY.toast.missionDone(EXP_REWARDS.QUEST));
        },
        [source.player, source.myQuests, celebrateScore, showToast],
    );

    const deleteTask: HomeController["actions"]["deleteTask"] = useCallback(
        async (taskId) => {
            const confirmed = await requestConfirm({
                title: TASK_MESSAGES.deleteConfirmTitle,
                body: TASK_MESSAGES.deleteConfirmBody,
                confirmLabel: TASK_MESSAGES.deleteConfirmLabel,
                danger: true,
            });
            if (!confirmed) return false;
            setSource((s) => ({ ...s, myTasks: s.myTasks.filter((t) => t.id !== taskId) }));
            setEditingTaskId(null);
            showToast(HOME_COPY.toast.deleted);
            return true;
        },
        [requestConfirm, showToast],
    );

    const saveTask = useCallback((taskId: number, form: TaskFormValues, projectId: number) => {
        const update = formToUpdate(form, projectId);
        setSource((s) => ({ ...s, myTasks: s.myTasks.map((t) => (t.id === taskId ? { ...t, ...update, status: form.status } : t)) }));
        showToast(HOME_COPY.toast.saved);
    }, [showToast]);

    return {
        fixture: { saveTask },
        status: "ready",
        retrying: false,
        view,
        attending: false,
        editingTask: editingTaskId === null ? null : (source.myTasks.find((t) => t.id === editingTaskId) ?? null),
        celebration: ui.celebration,
        confirm: ui.confirm,
        toast: ui.toast,
        team: { teams: variant === "guest" ? [] : FIXTURE_TEAMS, currentTeamId: teamId, switching: false, error: null },
        actions: {
            retry: () => {},
            switchTeam: setTeamId,
            attend,
            changeTaskStatus,
            completeMission,
            retryMissions: () => {},
            openTaskEditor: (taskId) => source.canWrite && setEditingTaskId(taskId),
            closeTaskEditor: () => setEditingTaskId(null),
            taskSaved: () => {},
            deleteTask,
            resolveConfirm: ui.resolveConfirm,
            dismissLevelUp: ui.dismissLevelUp,
            dismissMvp: ui.dismissMvp,
            expGainDone: ui.expGainDone,
            dismissToast: ui.dismissToast,
        },
    };
}
