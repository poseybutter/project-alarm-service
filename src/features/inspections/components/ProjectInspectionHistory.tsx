"use client";

import { useProjectInspectionLogsQuery } from "@/features/inspections/hooks/useInspections";
import { INSPECTION_STATUS_STYLES } from "@/features/inspections/inspectionStatus";

/** 프로젝트 점검 이력 — 기록이 없으면 아무것도 그리지 않는다 */
export default function ProjectInspectionHistory({
    teamId,
    projectId,
    className = "",
}: {
    teamId: string | null;
    projectId: number;
    className?: string;
}) {
    const { data: logs = [], isError } = useProjectInspectionLogsQuery(teamId, projectId);

    if (isError) {
        return <p className={`text-sm text-red-600 ${className}`}>점검 이력을 불러오지 못했어요</p>;
    }
    if (logs.length === 0) return null;

    return (
        <section className={className}>
            <h3 className="mb-2 text-sm font-bold text-stone-600">점검 이력</h3>
            <ol className="space-y-2">
                {logs.map((log) => (
                    <li key={log.id} className="rounded-xl border border-stone-100 bg-stone-50/60 px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5 text-sm">
                            <span className="font-medium text-stone-800">{log.project_inspections?.name ?? "삭제된 점검"}</span>
                            {log.from_status && (
                                <>
                                    <span className={`rounded-md px-1.5 py-0.5 text-xs font-bold ${INSPECTION_STATUS_STYLES[log.from_status]}`}>
                                        {log.from_status}
                                    </span>
                                    <i className="ri-arrow-right-line text-stone-300" aria-hidden />
                                </>
                            )}
                            <span className={`rounded-md px-1.5 py-0.5 text-xs font-bold ${INSPECTION_STATUS_STYLES[log.to_status]}`}>
                                {log.to_status}
                            </span>
                        </div>
                        <p className="mt-1 text-xs text-stone-500">
                            {log.changed_at.slice(0, 10)}
                            {log.changed_by_name && ` · ${log.changed_by_name}`}
                            {log.checked_at && ` · 점검일 ${log.checked_at}`}
                        </p>
                        {log.note && <p className="mt-1 whitespace-pre-wrap text-sm text-stone-600">{log.note}</p>}
                    </li>
                ))}
            </ol>
        </section>
    );
}
