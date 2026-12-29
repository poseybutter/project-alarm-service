"use client";

import { useCallback, useState } from "react";
import { useScreenFeedback } from "@/features/feedback/hooks/useScreenFeedback";
import type { Project, Task } from "@/shared/types";
import { toSeoulYmd } from "@/shared/utils/toLocalYmd";
import { TASK_MESSAGES } from "../content/taskMessages";
import { formToInsert, formToUpdate, type TaskFormValues } from "../model/taskForm";
import type { TasksController } from "../model/tasksPort";
import { buildTasksFixture, FIXTURE_MEMBERS } from "./tasksFixture";

function buildProjects(tasks: readonly Task[]): Project[] {
    return [...new Set(tasks.map((t) => t.proj))].map(
        (name, i) => ({ id: i + 1, name, members: tasks.filter((t) => t.proj === name).map((t) => t.member), member: null, is_archived: false }) as unknown as Project,
    );
}

/**
 * 업무 화면 견본 연결 — 실제 연결과 같은 계약을 메모리 데이터로 흉내 낸다. 새로고침하면 처음으로 돌아간다.
 */
export function useTasksFixture() {
    const today = toSeoulYmd();
    const [tasks, setTasks] = useState(() => buildTasksFixture(today));
    // 업무를 모두 지워도 프로젝트 후보는 남는다
    const [projects] = useState(() => buildProjects(buildTasksFixture(today)));
    const [editingTaskId, setEditingTaskId] = useState<number | null>(null);
    const [adding, setAdding] = useState(false);
    const ui = useScreenFeedback();
    const { requestConfirm, showToast } = ui;

    const deleteTask = useCallback(
        async (taskId: number) => {
            const ok = await requestConfirm({ title: TASK_MESSAGES.deleteConfirmTitle, body: TASK_MESSAGES.deleteConfirmBody, confirmLabel: TASK_MESSAGES.deleteConfirmLabel, danger: true });
            if (!ok) return false;
            setTasks((list) => list.filter((t) => t.id !== taskId));
            setEditingTaskId(null);
            showToast(TASK_MESSAGES.deleted);
            return true;
        },
        [requestConfirm, showToast],
    );

    const saveTask = useCallback((taskId: number, form: TaskFormValues, projectId: number) => {
        setTasks((list) => list.map((t) => (t.id === taskId ? { ...t, ...formToUpdate(form, projectId), status: form.status } : t)));
    }, []);

    const createTask = useCallback((form: TaskFormValues, projectId: number) => {
        setTasks((list) => [{ ...list[0], ...formToInsert(form, projectId, { teamId: "fixture", playerId: null }), id: Math.max(0, ...list.map((t) => t.id)) + 1 }, ...list]);
    }, []);

    const controller: TasksController = {
        status: "ready",
        error: null,
        today,
        tasks,
        members: FIXTURE_MEMBERS,
        filterMembers: FIXTURE_MEMBERS,
        canWrite: true,
        canEdit: () => true,
        editingTask: tasks.find((t) => t.id === editingTaskId) ?? null,
        adding,
        celebration: ui.celebration,
        confirm: ui.confirm,
        toast: ui.toast,
        team: { teams: [], currentTeamId: null, name: "우리팀", switching: false, error: null },
        shellStatus: null,
        actions: {
            retry: () => {},
            switchTeam: () => {},
            openAdd: () => setAdding(true),
            closeAdd: () => setAdding(false),
            changeTaskStatus: (taskId, status, at) => {
                const task = tasks.find((t) => t.id === taskId);
                if (status === "완료" && task && at) ui.celebrateScore({ amount: task.priority === "긴급" ? 100 : 50, levelUp: false, newLevel: null }, "complete", at);
                setTasks((list) => list.map((t) => (t.id === taskId ? { ...t, status } : t)));
            },
            openTaskEditor: setEditingTaskId,
            closeTaskEditor: () => setEditingTaskId(null),
            taskSaved: () => {},
            deleteTask,
            resolveConfirm: ui.resolveConfirm,
            dismissLevelUp: ui.dismissLevelUp,
            expGainDone: ui.expGainDone,
            dismissToast: ui.dismissToast,
        },
    };

    return { controller, projects, saveTask, createTask };
}
