"use client";

import { TasksScreen } from "../components/board/TasksScreen";
import { TaskEditor } from "../components/editor/TaskEditor";
import { useTasksFixture } from "./useTasksFixture";

/** 견본 데이터로 그린 업무 화면 (/dev/arcade/tasks) */
export function TasksFixtureScreen() {
    const { controller, projects, saveTask, createTask } = useTasksFixture();
    return (
        <TasksScreen
            controller={controller}
            renderAddTask={(c) => (
                <TaskEditor
                    create={{ members: c.filterMembers, defaultMember: c.filterMembers[0] ?? "" }}
                    projects={{ state: "ready", list: projects, retry: () => {} }}
                    onSubmit={async (form, projectId) => {
                        createTask(form, projectId);
                        c.actions.closeAdd();
                        return { ok: true };
                    }}
                    onClose={c.actions.closeAdd}
                />
            )}
            renderTaskEditor={(task, c) => (
                <TaskEditor
                    task={task}
                    projects={{ state: "ready", list: projects, retry: () => {} }}
                    onSubmit={async (form, projectId) => {
                        saveTask(task.id, form, projectId);
                        c.actions.closeTaskEditor();
                        return { ok: true };
                    }}
                    onDelete={() => c.actions.deleteTask(task.id)}
                    onClose={c.actions.closeTaskEditor}
                />
            )}
        />
    );
}
