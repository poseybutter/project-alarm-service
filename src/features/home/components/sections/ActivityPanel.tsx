import { ArcadeHeatmap, ArcadePanel } from "@/components/arcade";
import { HOME_COPY } from "../../content/homeCopy";
import type { ActivityModel } from "../../model/homeViewModel";

const COPY = HOME_COPY.activity;

/** 활동 기록 — 최근 16주 평일 잔디 */
export function ActivityPanel({ activity }: { activity: ActivityModel }) {
    return (
        <ArcadePanel title={COPY.title} icon={HOME_COPY.icons.activity} meta={COPY.range}>
            <ArcadeHeatmap
                label={COPY.aria(activity.todayCount, activity.activeDays)}
                columnLabels={activity.monthLabels}
                rows={activity.rows.map((row) => ({
                    label: row.label,
                    cells: row.cells.map((cell) => ({ key: cell.date, level: cell.level, title: cell.title, today: cell.today })),
                }))}
                summary={COPY.summary(activity.todayCount, activity.activeDays)}
                legend={{ less: COPY.less, more: COPY.more }}
            />
        </ArcadePanel>
    );
}
