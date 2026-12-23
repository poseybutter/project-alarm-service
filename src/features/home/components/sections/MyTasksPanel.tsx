import type { ChangeEvent } from "react";
import Link from "next/link";
import { ArcadePanel, ArcadeSelect } from "@/components/arcade";
import { TASK_STATUS_OPTIONS } from "@/shared/constants";
import { taskStatusKey, taskTypeKey } from "@/features/tasks/content/taskStyleKeys";
import type { TaskSummary } from "@/features/tasks/model/taskSummary";
import { HOME_COPY, HOME_LINKS } from "../../content/homeCopy";
import type { ScreenPoint } from "../../model/homePort";

const COPY = HOME_COPY.tasks;
const STATUS_OPTIONS = TASK_STATUS_OPTIONS.map((value) => ({ value }));

/** 내 업무 — 진행 중 업무 카드. 제목을 누르면 수정 창, 상태는 바로 바꾼다 */
export function MyTasksPanel({
    items,
    readOnly,
    onOpen,
    onStatus,
}: {
    items: readonly TaskSummary[];
    readOnly: boolean;
    onOpen: (taskId: number) => void;
    onStatus: (taskId: number, status: string, at: ScreenPoint) => void;
}) {
    return (
        <ArcadePanel
            title={COPY.title}
            icon={HOME_COPY.icons.tasks}
            meta={COPY.count(items.length)}
            actions={
                <Link href={HOME_LINKS.tasks} className="arc-home-more">
                    {COPY.viewAll} <span aria-hidden="true">&gt;</span>
                </Link>
            }
        >
            {items.length === 0 ? (
                <p className="arc-home-empty">{COPY.empty}</p>
            ) : (
                <div className="arc-home-tasks">
                    {items.map((task) => (
                        <TaskCard key={task.id} task={task} readOnly={readOnly} onOpen={onOpen} onStatus={onStatus} />
                    ))}
                </div>
            )}
        </ArcadePanel>
    );
}

function TaskCard({
    task,
    readOnly,
    onOpen,
    onStatus,
}: {
    task: TaskSummary;
    readOnly: boolean;
    onOpen: (taskId: number) => void;
    onStatus: (taskId: number, status: string, at: ScreenPoint) => void;
}) {
    const heading = (
        <>
            {task.starred && (
                <span title={COPY.starred} role="img" aria-label={COPY.starred}>
                    {HOME_COPY.icons.starred}
                </span>
            )}
            {task.type && (
                <span className="arc-home-task-type" data-type={taskTypeKey(task.type)}>
                    [{task.type}]
                </span>
            )}
            <span className="arc-home-task-title">{task.title}</span>
            {task.urgent && (
                <span className="arc-home-task-urgent">
                    <span className="arc-blink" aria-hidden="true">
                        !
                    </span>
                    {COPY.urgent}
                </span>
            )}
        </>
    );

    function changeStatus(event: ChangeEvent<HTMLSelectElement>) {
        const rect = event.currentTarget.getBoundingClientRect();
        onStatus(task.id, event.currentTarget.value, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
    }

    return (
        <article className="arc-home-task" data-urgent={task.urgent || undefined}>
            {readOnly ? (
                <div className="arc-home-task-head">{heading}</div>
            ) : (
                <button type="button" className="arc-home-task-head" aria-label={COPY.openAria(task.title)} onClick={() => onOpen(task.id)}>
                    {heading}
                </button>
            )}
            {task.lines.length > 0 && (
                <ul className="arc-home-task-lines">
                    {task.lines.map((line, i) => (
                        <li key={`${i}-${line.text}`} data-done={line.done || undefined}>
                            <span aria-hidden="true">{HOME_COPY.icons.bullet}</span>
                            <span className="arc-home-task-line-text">{line.text}</span>
                            {line.status && (
                                <span className="arc-home-chip" data-status={taskStatusKey(line.status)}>
                                    {line.status}
                                </span>
                            )}
                        </li>
                    ))}
                </ul>
            )}
            {task.issue && <p className="arc-home-task-issue">{COPY.issue(task.issue)}</p>}
            <div className="arc-home-task-foot">
                {task.workload && <span className="arc-home-task-muted">{task.workload}</span>}
                <span className="arc-home-task-due" data-alert={(task.due.kind !== "none" && task.due.alert) || undefined}>
                    {task.due.kind === "none" ? (task.workload ? "" : COPY.noPeriod) : task.due.text}
                </span>
                <ArcadeSelect
                    className="arc-home-task-status"
                    options={STATUS_OPTIONS}
                    value={task.status}
                    tone={taskStatusKey(task.status)}
                    disabled={readOnly}
                    aria-label={COPY.statusAria(task.title, task.status)}
                    onChange={changeStatus}
                />
            </div>
        </article>
    );
}
