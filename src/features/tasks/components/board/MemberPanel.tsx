import { ArcadePanel } from "@/components/arcade";
import type { ScreenPoint } from "@/features/feedback/model/screenFeedback";
import { formatWorkload } from "@/shared/utils/utils";
import { TASKS_COPY } from "../../content/tasksCopy";
import { BOARD_GROUP_LIMIT, splitGroup, type TaskBoardGroup, type TaskBoardView } from "../../model/taskBoard";
import { TaskCard } from "../arcade/TaskCard";

const COPY = TASKS_COPY.group;

/** 담당자 한 사람의 업무 — 급한 순으로 4건까지, 나머지는 펼쳐 본다. 펼침 상태는 부르는 쪽이 든다 */
export function MemberPanel({
    group,
    view,
    expanded,
    openCards,
    canEdit,
    onToggleGroup,
    onToggleCard,
    onOpen,
    onStatus,
}: {
    group: TaskBoardGroup;
    view: TaskBoardView;
    expanded: boolean;
    openCards: ReadonlySet<number>;
    canEdit: boolean;
    onToggleGroup: () => void;
    onToggleCard: (taskId: number) => void;
    onOpen: (taskId: number) => void;
    onStatus: (taskId: number, status: string, at: ScreenPoint) => void;
}) {
    const { visible, hiddenCount, hiddenUrgent } = splitGroup(group.tasks, expanded);
    return (
        <ArcadePanel
            title={<span aria-label={COPY.aria(group.name)}>{group.name}</span>}
            icon={<span className="arc-tasks-face">{group.name.slice(0, 1)}</span>}
            meta={COPY.count(group.tasks.length, formatWorkload(group.workload))}
        >
            <div className="arc-tasks-cards">
                {group.tasks.length > BOARD_GROUP_LIMIT && <p className="arc-task-muted">{COPY.sortHint}</p>}
                {visible.map((task) => (
                    <TaskCard
                        key={task.id}
                        task={task}
                        readOnly={!canEdit}
                        onOpen={onOpen}
                        onStatus={onStatus}
                        board={{
                            open: view === "detail" || openCards.has(task.id),
                            collapsible: view === "simple",
                            onToggle: () => onToggleCard(task.id),
                        }}
                    />
                ))}
                {hiddenCount > 0 && (
                    <button type="button" className="arc-btn arc-tasks-more" aria-expanded={expanded} onClick={onToggleGroup}>
                        {expanded ? COPY.less : COPY.more(hiddenCount)}
                        {hiddenUrgent > 0 && <span className="arc-tasks-urgent">{COPY.hiddenUrgent(hiddenUrgent)}</span>}
                    </button>
                )}
            </div>
        </ArcadePanel>
    );
}
