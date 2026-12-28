"use client";

import { useState, type ReactNode } from "react";
import { ArcadeButton, ArcadeStatusBar, ArcadeTeamPrompt } from "@/components/arcade";
import { ScreenFeedback } from "@/features/feedback/components/ScreenFeedback";
import { SHELL_COPY } from "@/features/shell/content/shellNav";
import type { Task } from "@/shared/types";
import { TASKS_COPY } from "../../content/tasksCopy";
import { buildTaskGroups, EMPTY_FILTERS, openTasks, projectOptions, type TaskBoardFilters, type TaskBoardView } from "../../model/taskBoard";
import type { TasksController } from "../../model/tasksPort";
import { MemberPanel } from "./MemberPanel";
import { TaskFilterPanel } from "./TaskFilterPanel";

const toggle = <T,>(set: ReadonlySet<T>, value: T) => {
    const next = new Set(set);
    if (!next.delete(value)) next.add(value);
    return next;
};

/**
 * 업무 목록 화면 — TasksController 계약만 받아 그린다 (실제 연결·견본 연결 공통). 필터·보기·펼침은 화면 상태.
 * 수정·추가 창은 renderTaskEditor·renderAddTask 로 받는다.
 */
export function TasksScreen({
    controller,
    renderTaskEditor,
    renderAddTask,
}: {
    controller: TasksController;
    renderTaskEditor?: (task: Task, controller: TasksController) => ReactNode;
    renderAddTask?: (controller: TasksController) => ReactNode;
}) {
    const { status, actions, shellStatus, team } = controller;
    const [filters, setFilters] = useState<TaskBoardFilters>(EMPTY_FILTERS);
    const [view, setView] = useState<TaskBoardView>("simple");
    const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(new Set());
    const [openCards, setOpenCards] = useState<ReadonlySet<number>>(new Set());

    const all = openTasks(controller.tasks);
    const groups = buildTaskGroups({ tasks: all, members: controller.members, filters, today: controller.today, otherName: TASKS_COPY.group.other });
    const memberCounts = controller.filterMembers.map((name) => ({ name, count: all.filter((t) => t.member === name).length }));

    return (
        <div className="arc-root arc-home">
            <main className="arc-home-main">
                {shellStatus && (
                    <ArcadeStatusBar
                        level={SHELL_COPY.level(shellStatus.level)}
                        exp={SHELL_COPY.exp(shellStatus.progress)}
                        progress={shellStatus.progress}
                        items={[
                            { key: "streak", text: `${SHELL_COPY.streak.icon}${shellStatus.streak}` },
                            ...(shellStatus.missions !== null ? [{ key: "missions", text: `${SHELL_COPY.missions.icon}${shellStatus.missions}` }] : []),
                        ]}
                    />
                )}
                <div className="arc-home-top">
                    <ArcadeTeamPrompt
                        teams={team.teams}
                        currentTeamId={team.currentTeamId}
                        teamName={team.name}
                        screen={TASKS_COPY.screenName}
                        onSwitch={actions.switchTeam}
                        switching={team.switching}
                        error={team.error}
                        switchLabel={TASKS_COPY.teamSwitch}
                    />
                </div>
                <TaskFilterPanel
                    total={all.length}
                    canWrite={controller.canWrite}
                    onAdd={actions.openAdd}
                    members={memberCounts}
                    projects={projectOptions(all)}
                    filters={filters}
                    onFilters={setFilters}
                    view={view}
                    onView={(next) => {
                        setView(next);
                        setOpenCards(new Set());
                    }}
                />
                {status === "loading" && <p className="arc-home-loading">{TASKS_COPY.loading}</p>}
                {controller.error && (
                    <div role="alert" className="arc-tasks-error">
                        <span>{controller.error}</span>
                        <ArcadeButton onClick={actions.retry}>{TASKS_COPY.error.retry}</ArcadeButton>
                    </div>
                )}
                {status === "ready" && groups.length === 0 && (
                    <p className="arc-tasks-empty">{all.length === 0 ? TASKS_COPY.empty : TASKS_COPY.emptyFiltered}</p>
                )}
                {status === "ready" && (
                    <div className="arc-tasks-grid">
                        {groups.map((group) => (
                            <MemberPanel
                                key={group.key}
                                group={group}
                                view={view}
                                expanded={openGroups.has(group.key)}
                                openCards={openCards}
                                canEdit={controller.canEdit(group.other ? "" : group.name)}
                                onToggleGroup={() => setOpenGroups((s) => toggle(s, group.key))}
                                onToggleCard={(id) => setOpenCards((s) => toggle(s, id))}
                                onOpen={actions.openTaskEditor}
                                onStatus={actions.changeTaskStatus}
                            />
                        ))}
                    </div>
                )}
            </main>

            {controller.editingTask && renderTaskEditor?.(controller.editingTask, controller)}
            {controller.adding && renderAddTask?.(controller)}

            <ScreenFeedback
                celebration={controller.celebration}
                confirm={controller.confirm}
                toast={controller.toast}
                onResolveConfirm={actions.resolveConfirm}
                onDismissLevelUp={actions.dismissLevelUp}
                onExpGainDone={actions.expGainDone}
                onDismissToast={actions.dismissToast}
            />
        </div>
    );
}
