"use client";

import { useCallback, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { useScreenFeedback } from "@/features/feedback/hooks/useScreenFeedback";
import { useShellStatus } from "@/features/shell/hooks/useShellStatus";
import { toSeoulYmd } from "@/shared/utils/toLocalYmd";
import type { TasksController } from "../model/tasksPort";
import { useTaskActions } from "./useTaskActions";
import { useTasksData } from "./useTasksData";

/** 업무 목록 실제 연결 — 팀 업무·실시간(useTasksData), 쓰기(useTaskActions), 연출·확인 창(useScreenFeedback) */
export function useTasksController() {
    const { member, members, assignableMembers, assignableMemberOptions, role, teamId, teams, canWrite, switchTeam, switchingTeam, teamSwitchError } = useAuth();
    const data = useTasksData(teamId);
    const ui = useScreenFeedback();
    const shellStatus = useShellStatus();
    const [editingTaskId, setEditingTaskId] = useState<number | null>(null);
    const [adding, setAdding] = useState(false);
    const closeTaskEditor = useCallback(() => setEditingTaskId(null), []);

    const { loadTasks } = data;
    const reload = useCallback(() => loadTasks(), [loadTasks]);
    const actions = useTaskActions({
        tasks: data.tasks,
        teamId,
        canWrite,
        ui,
        reloadAfterScore: reload,
        reloadAfterDelete: reload,
        onDeleted: closeTaskEditor,
    });

    // viewer·게스트는 읽기 전용, 팀 관리자는 모두, 그 밖에는 본인 업무만 고친다
    const canEdit = (owner: string) => canWrite && (role === "admin" || owner === member);
    const editing = data.tasks.find((t) => t.id === editingTaskId) ?? null;
    // 새 업무 담당자 후보 — 뷰어를 빼고, 관리자가 아니면 본인만
    const addable = assignableMemberOptions.map((o) => o.name).filter((name) => role === "admin" || name === member);

    const controller: TasksController = {
        status: data.loading ? "loading" : data.error && data.tasks.length === 0 ? "error" : "ready",
        error: data.error,
        today: toSeoulYmd(),
        tasks: data.tasks,
        members,
        filterMembers: assignableMembers,
        canWrite,
        canEdit,
        editingTask: editing && canEdit(editing.member) ? editing : null,
        adding: adding && canWrite,
        celebration: ui.celebration,
        confirm: ui.confirm,
        toast: ui.toast,
        team: { teams, currentTeamId: teamId, name: teams.find((t) => t.id === teamId)?.name ?? teamId ?? "", switching: switchingTeam, error: teamSwitchError },
        shellStatus,
        actions: {
            retry: () => void data.retry(),
            switchTeam: (id) => void switchTeam(id).catch(() => undefined),
            openAdd: () => setAdding(true),
            closeAdd: () => setAdding(false),
            changeTaskStatus: actions.changeTaskStatus,
            openTaskEditor: setEditingTaskId,
            closeTaskEditor,
            taskSaved: actions.taskSaved,
            deleteTask: actions.deleteTask,
            resolveConfirm: ui.resolveConfirm,
            dismissLevelUp: ui.dismissLevelUp,
            expGainDone: ui.expGainDone,
            dismissToast: ui.dismissToast,
        },
    };

    /** 옛 추가 창에 넘길 값 — 새 업무 창으로 바꾸면 없앤다 */
    const addTaskProps = {
        teamId,
        defaultMember: addable.includes(member || "") ? member || "" : (addable[0] ?? ""),
        assignableMembers: addable,
        memberOptions: assignableMemberOptions,
        projects: data.projects,
        onCreated: reload,
        onToast: ui.showToast,
    };

    return { controller, addTaskProps };
}
