"use client";

import { useCallback } from "react";
import type { ConfirmRequest, ExpGainKind, ScoreEffect, ScreenPoint } from "@/features/feedback/model/screenFeedback";
import type { Task } from "@/shared/types";
import { deleteTask, setTaskStatus, syncTeamCalendar } from "../api/taskCommands";
import { TASK_MESSAGES } from "../content/taskMessages";

/**
 * 업무 쓰기 → 화면 안내·연출 연결 (홈·업무 화면 공통). 쓰기 규칙은 taskCommands, 보여 주는 방법은 받은 ui 가 맡는다.
 */
export function useTaskActions({
    tasks,
    teamId,
    canWrite,
    ui,
    reloadAfterScore,
    reloadAfterDelete,
    onDeleted,
    completeDelayMs = 0,
}: {
    tasks: readonly Task[];
    teamId: string | null;
    canWrite: boolean;
    ui: {
        showToast: (message: string) => void;
        requestConfirm: (request: ConfirmRequest) => Promise<boolean>;
        celebrateScore: (effect: ScoreEffect, kind: ExpGainKind, at?: ScreenPoint) => void;
    };
    reloadAfterScore: () => unknown;
    reloadAfterDelete: () => unknown;
    onDeleted: () => void;
    /** 완료된 카드가 사라지는 연출을 기다렸다가 다시 불러온다 */
    completeDelayMs?: number;
}) {
    const { showToast, requestConfirm, celebrateScore } = ui;

    /** 놓치면 안 되는 안내 — 확인을 눌러야 닫힌다 */
    const notify = useCallback(
        (body: string) => void requestConfirm({ title: TASK_MESSAGES.noticeTitle, body, confirmLabel: TASK_MESSAGES.noticeOk, danger: false, notice: true }),
        [requestConfirm],
    );

    const changeTaskStatus = useCallback(
        (taskId: number, status: string, at?: ScreenPoint) => {
            const task = tasks.find((t) => t.id === taskId);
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
                // 캘린더 동기화는 공개를 켜므로, 캘린더에 표시한 업무만 다시 올린다
                if (task.show_on_team_calendar) {
                    void syncTeamCalendar(task.id).then((sync) => {
                        if (!sync.ok) showToast(sync.message);
                    });
                }
                if (status === "완료" && task.status !== "완료" && completeDelayMs > 0) setTimeout(() => void reloadAfterScore(), completeDelayMs);
                else void reloadAfterScore();
            });
        },
        [tasks, canWrite, showToast, celebrateScore, reloadAfterScore, completeDelayMs],
    );

    /** 수정 창 저장 뒤 — 뒤따른 일 실패 안내와 랭크업 */
    const taskSaved = useCallback(
        (outcome: { warnings: readonly string[]; levelUp: boolean; newLevel: number | null }) => {
            if (outcome.levelUp) celebrateScore({ amount: 0, levelUp: true, newLevel: outcome.newLevel }, "complete");
            if (outcome.warnings.length > 0) notify(outcome.warnings.join("\n"));
            void reloadAfterScore();
        },
        [celebrateScore, notify, reloadAfterScore],
    );

    /** 확인 창을 거쳐 지운다. 지웠으면 true */
    const removeTask = useCallback(
        async (taskId: number) => {
            const task = tasks.find((t) => t.id === taskId);
            if (!teamId || !task || !canWrite) return false;
            const request = { title: TASK_MESSAGES.deleteConfirmTitle, confirmLabel: TASK_MESSAGES.deleteConfirmLabel, danger: true };
            if (!(await requestConfirm({ ...request, body: TASK_MESSAGES.deleteConfirmBody }))) return false;
            const result = await deleteTask(task, teamId, {
                confirmCalendarFailure: (message) => requestConfirm({ ...request, body: `${message}\n${TASK_MESSAGES.calendarDeleteFailedConfirm}` }),
            });
            if (!result.ok) {
                if (result.reason === "failed") showToast(result.message);
                return false;
            }
            onDeleted();
            showToast(TASK_MESSAGES.deleted);
            void reloadAfterDelete();
            return true;
        },
        [tasks, teamId, canWrite, requestConfirm, showToast, onDeleted, reloadAfterDelete],
    );

    return { changeTaskStatus, taskSaved, deleteTask: removeTask };
}
