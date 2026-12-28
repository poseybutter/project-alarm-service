"use client";

import { useEffect, useRef } from "react";
import { useAuth } from "@/components/AuthProvider";
import type { Task } from "@/shared/types";
import { saveTask } from "../../api/taskCommands";
import { useTaskProjects } from "../../hooks/useTaskProjects";
import { TaskEditor } from "./TaskEditor";

/** 저장 뒤 화면에 알릴 것 — 뒤따른 일(상태·캘린더) 실패 안내와 랭크업 */
export type TaskSavedOutcome = { warnings: readonly string[]; levelUp: boolean; newLevel: number | null };

/**
 * 업무 수정 창 실제 연결 — 팀 프로젝트 조회와 저장 명령(taskCommands.saveTask)을 TaskEditor 에 잇는다.
 * 쓰기 권한이 없으면 열지 않는다 (기존 수정 창과 같다).
 */
export function TaskEditorDialog({
    task,
    onSaved,
    onDelete,
    onClose,
}: {
    task: Task;
    onSaved: (outcome: TaskSavedOutcome) => void;
    onDelete?: () => Promise<boolean>;
    onClose: () => void;
}) {
    const { teamId, canWrite } = useAuth();
    const projects = useTaskProjects(teamId);
    // 저장 중에도 창이 사라질 수 있다(다른 곳에서 업무 삭제 등) — 사라진 창의 저장 완료가 새 창을 닫지 않게 한다
    const mounted = useRef(false);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);
    if (!canWrite || !teamId) return null;

    return (
        <TaskEditor
            task={task}
            projects={{
                state: projects.data ? "ready" : projects.isError ? "error" : "loading",
                list: projects.data ?? [],
                retry: () => void projects.refetch(),
            }}
            onSubmit={async (form, projectId) => {
                const result = await saveTask(task, teamId, form, projectId);
                if (!result.ok) return result;
                onSaved({ warnings: result.warnings, levelUp: Boolean(result.score?.levelUp), newLevel: result.score?.newLv?.level ?? null });
                if (mounted.current) onClose();
                return { ok: true };
            }}
            onDelete={onDelete}
            onClose={onClose}
        />
    );
}
