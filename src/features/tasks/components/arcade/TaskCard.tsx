import type { ChangeEvent } from "react";
import { ArcadeButton, ArcadeMeter, ArcadeSelect } from "@/components/arcade";
import type { ScreenPoint } from "@/features/feedback/model/screenFeedback";
import { normalizeStatus, TASK_STATUS_OPTIONS } from "@/shared/constants";
import { TASK_CARD_COPY } from "../../content/taskCardCopy";
import { taskStatusKey, taskTypeKey } from "../../content/taskStyleKeys";
import { cardLines } from "../../model/taskBoard";
import type { TaskSummary } from "../../model/taskSummary";

const COPY = TASK_CARD_COPY;
const STATUS_OPTIONS = TASK_STATUS_OPTIONS.map((value) => ({ value }));

/**
 * 업무 카드 (홈·업무 화면 공통) — 제목을 누르면 수정 창, 상태는 바로 바꾼다. 읽기 전용이면 둘 다 막는다.
 * board 를 넘기면 업무 화면 모양: 진행률·「간단히/자세히」·리포트 표시·수정 버튼·지연 강조. 홈은 줄을 모두 보인다.
 */
export function TaskCard({
    task,
    readOnly,
    onOpen,
    onStatus,
    board,
}: {
    task: TaskSummary;
    readOnly: boolean;
    onOpen: (taskId: number) => void;
    onStatus: (taskId: number, status: string, at: ScreenPoint) => void;
    /** collapsible 은 「간단히」 보기 — 가려진 줄이 있으면 펼침 버튼을 보인다 */
    board?: { open: boolean; collapsible: boolean; onToggle: () => void };
}) {
    const lines = board ? cardLines(task.lines, board.open) : null;
    const shown = lines ? lines.shown : task.lines;
    const toggleable = Boolean(board?.collapsible && lines && (lines.done > 0 || lines.more > 0));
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

    // 옛 상태값(예: 「이슈 및 대기」)은 지금 이름으로 보인다
    const status = normalizeStatus(task.status);

    function changeStatus(event: ChangeEvent<HTMLSelectElement>) {
        const rect = event.currentTarget.getBoundingClientRect();
        onStatus(task.id, event.currentTarget.value, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
    }

    return (
        <article className="arc-task" data-urgent={task.urgent || undefined} data-delayed={(board && task.delayed) || undefined}>
            {readOnly ? (
                <div className="arc-task-head">{heading}</div>
            ) : (
                <button type="button" className="arc-task-head" aria-label={COPY.openAria(task.title)} onClick={() => onOpen(task.id)}>
                    {heading}
                </button>
            )}
            {lines && lines.total > 0 && (
                <div className="arc-task-progress">
                    <ArcadeMeter size="sm" value={(lines.done / lines.total) * 100} label={COPY.progressAria(lines.done, lines.total)} />
                    <span aria-hidden="true">
                        {lines.done}/{lines.total}
                    </span>
                </div>
            )}
            {shown.length > 0 && (
                <ul className="arc-task-lines">
                    {shown.map((line, i) => (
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
            {toggleable && board && lines && (
                <button type="button" className="arc-btn arc-task-toggle" aria-expanded={board.open} onClick={board.onToggle}>
                    {board.open ? COPY.collapse : COPY.expand(lines.done, lines.more)}
                </button>
            )}
            {task.issue && <p className="arc-task-issue">{COPY.issue(task.issue)}</p>}
            <div className="arc-task-foot">
                {board && task.plan && <span className="arc-task-plan">{COPY.plan}</span>}
                {task.workload && <span className="arc-task-muted">{task.workload}</span>}
                <span className="arc-task-due" data-alert={(task.due.kind !== "none" && task.due.alert) || undefined}>
                    {task.due.kind === "none" ? (task.workload ? "" : COPY.noPeriod) : task.due.text}
                </span>
                <div className="arc-task-actions">
                    <ArcadeSelect
                        className="arc-task-status"
                        options={STATUS_OPTIONS}
                        value={status}
                        tone={taskStatusKey(status)}
                        disabled={readOnly}
                        aria-label={COPY.statusAria(task.title, status)}
                        onChange={changeStatus}
                    />
                    {board && !readOnly && (
                        <ArcadeButton aria-label={COPY.openAria(task.title)} onClick={() => onOpen(task.id)}>
                            {COPY.edit}
                        </ArcadeButton>
                    )}
                </div>
            </div>
        </article>
    );
}
