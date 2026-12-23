import type { CSSProperties } from "react";

/**
 * 잔디 격자 — 행(요일)·열(주) 칸을 단계(level)로 칠한다. 계산은 호출한 쪽(activityGrid)이 하고 여기서는 그리기만.
 * 격자 전체가 그림 하나로 읽히고(aria-label), 칸마다 title 로 날짜·횟수를 보여 준다.
 */
export type HeatmapCell = { key: string; level: 0 | 1 | 2 | 3; title: string; today?: boolean };

export function ArcadeHeatmap({
    label,
    columnLabels,
    rows,
    summary,
    legend,
}: {
    label: string;
    columnLabels: readonly string[];
    rows: readonly { label: string; cells: readonly HeatmapCell[] }[];
    summary?: string;
    legend?: { less: string; more: string };
}) {
    const columns = columnLabels.length;
    return (
        <div className="arc-heat">
            <div className="arc-heat-scroll">
                <div className="arc-heat-grid" role="img" aria-label={label} style={{ "--arc-heat-cols": columns } as CSSProperties}>
                    <span />
                    {columnLabels.map((month, i) => (
                        <span key={`m${i}`} className="arc-heat-label">
                            {month}
                        </span>
                    ))}
                    {rows.map((row, r) => (
                        <Row key={`r${r}`} label={row.label} cells={row.cells} />
                    ))}
                </div>
            </div>
            {(summary || legend) && (
                <div className="arc-heat-foot">
                    {summary && <span>{summary}</span>}
                    {legend && (
                        <span className="arc-heat-legend">
                            {legend.less}
                            {([0, 1, 2, 3] as const).map((level) => (
                                <span key={level} aria-hidden="true" className="arc-heat-cell" data-level={level} />
                            ))}
                            {legend.more}
                        </span>
                    )}
                </div>
            )}
        </div>
    );
}

function Row({ label, cells }: { label: string; cells: readonly HeatmapCell[] }) {
    return (
        <>
            <span className="arc-heat-label">{label}</span>
            {cells.map((cell) => (
                <span key={cell.key} className="arc-heat-cell" data-level={cell.level} data-today={cell.today || undefined} title={cell.title} />
            ))}
        </>
    );
}
