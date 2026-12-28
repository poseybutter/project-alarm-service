import type { ChangeEvent } from "react";
import { ArcadeSelect } from "@/components/arcade";
import type { ScreenPoint } from "@/features/feedback/model/screenFeedback";
import { TASK_STATUS_OPTIONS } from "@/shared/constants";
import { TASK_CARD_COPY } from "../../content/taskCardCopy";
import { taskStatusKey, taskTypeKey } from "../../content/taskStyleKeys";
import type { TaskSummary } from "../../model/taskSummary";

const COPY = TASK_CARD_COPY;
const STATUS_OPTIONS = TASK_STATUS_OPTIONS.map((value) => ({ value }));

/** 업무 카드 (홈·업무 화면 공통) — 제목을 누르면 수정 창, 상태는 바로 바꾼다. 읽기 전용이면 둘 다 막는다 */
export function TaskCard({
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
                    {COPY.icons.starred}
                </span>
            )}
            {task.type && (
                <span className="arc-task-type" data-type={taskTypeKey(task.type)}>
                    [{task.type}]
                </span>
            )}
            <span className="arc-task-title">{task.title}</span>
            {task.urgent && (
                <span className="arc-task-urgent">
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
        <article className="arc-task" data-urgent={task.urgent || undefined}>
            {readOnly ? (
                <div className="arc-task-head">{heading}</div>
            ) : (
                <button type="button" className="arc-task-head" aria-label={COPY.openAria(task.title)} onClick={() => onOpen(task.id)}>
                    {heading}
                </button>
            )}
            {task.lines.length > 0 && (
                <ul className="arc-task-lines">
                    {task.lines.map((line, i) => (
                        <li key={`${i}-${line.text}`} data-done={line.done || undefined}>
                            <span aria-hidden="true">{COPY.icons.bullet}</span>
                            <span className="arc-task-line-text">{line.text}</span>
                            {line.status && (
                                <span className="arc-task-chip" data-status={taskStatusKey(line.status)}>
                                    {line.status}
                                </span>
                            )}
                        </li>
                    ))}
                </ul>
            )}
            {task.issue && <p className="arc-task-issue">{COPY.issue(task.issue)}</p>}
            <div className="arc-task-foot">
                {task.workload && <span className="arc-task-muted">{task.workload}</span>}
                <span className="arc-task-due" data-alert={(task.due.kind !== "none" && task.due.alert) || undefined}>
                    {task.due.kind === "none" ? (task.workload ? "" : COPY.noPeriod) : task.due.text}
                </span>
                <ArcadeSelect
                    className="arc-task-status"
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
