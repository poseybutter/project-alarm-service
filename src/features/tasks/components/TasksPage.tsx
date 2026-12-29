"use client";

import dynamic from "next/dynamic";
import AuthGuard from "@/components/AuthGuard";
import { useAuth } from "@/components/AuthProvider";
import { useTasksController } from "../hooks/useTasksController";
import { TasksScreen } from "./board/TasksScreen";

// 열 때만 필요한 창은 첫 로드 번들에서 뺀다
const TaskCreateDialog = dynamic(() => import("./editor/TaskCreateDialog").then((m) => m.TaskCreateDialog), { ssr: false });
const TaskEditorDialog = dynamic(() => import("./editor/TaskEditorDialog").then((m) => m.TaskEditorDialog), { ssr: false });

/** 업무 라우트 — 실제 연결만. 화면은 TasksScreen (팀 전환은 화면 제목, 메뉴·알림·계정은 공통 틀 도크) */
export default function TasksPage() {
    const { teamId } = useAuth();
    // 팀을 바꾸면 필터·펼침·열린 창을 처음으로
    return (
        <AuthGuard>
            <TasksRoute key={teamId ?? ""} />
        </AuthGuard>
    );
}

function TasksRoute() {
    const controller = useTasksController();
    return (
        <TasksScreen
            controller={controller}
            renderTaskEditor={(task, c) => (
                <TaskEditorDialog task={task} onClose={c.actions.closeTaskEditor} onSaved={c.actions.taskSaved} onDelete={() => c.actions.deleteTask(task.id)} />
            )}
            renderAddTask={(c) => <TaskCreateDialog onClose={c.actions.closeAdd} onCreated={c.actions.taskSaved} />}
        />
    );
}
