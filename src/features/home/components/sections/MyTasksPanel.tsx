import Link from "next/link";
import { ArcadePanel } from "@/components/arcade";
import type { ScreenPoint } from "@/features/feedback/model/screenFeedback";
import { TaskCard } from "@/features/tasks/components/arcade/TaskCard";
import type { TaskSummary } from "@/features/tasks/model/taskSummary";
import { HOME_COPY, HOME_LINKS } from "../../content/homeCopy";

const COPY = HOME_COPY.tasks;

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
