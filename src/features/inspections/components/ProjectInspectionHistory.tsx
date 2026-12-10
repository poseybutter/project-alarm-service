"use client";

import { useProjectInspectionLogsQuery } from "@/features/inspections/hooks/useInspections";
import { INSPECTION_STATUS_STYLES } from "@/features/inspections/inspectionStatus";

/** 펼친 프로젝트의 점검 이력 — 기록이 없으면 아무것도 그리지 않는다 */
export default function ProjectInspectionHistory({
    teamId,
    projectId,
}: {
    teamId: string | null;
    projectId: number;
}) {
    const { data: logs = [], isError } = useProjectInspectionLogsQuery(teamId, projectId);

    if (isError) {
        return <p className="px-4 pb-3 text-[11px] text-red-600">점검 이력을 불러오지 못했어요</p>;
    }
    if (logs.length === 0) return null;

    return (
        <div className="mx-4 mb-4 rounded-lg border border-stone-100 bg-stone-50/60 px-3 py-2">
            <p className="mb-1.5 text-[11px] font-bold text-stone-500">점검 이력</p>
            <ul className="space-y-1">
                {logs.map((log) => (
                    <li key={log.id} className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-stone-600">
                        <span className="font-mono text-stone-400">{log.changed_at.slice(0, 10)}</span>
                        <span className="font-medium text-stone-700">{log.project_inspections?.name ?? "삭제된 점검"}</span>
                        {log.from_status && (
                            <>
                                <span className={`rounded px-1 ${INSPECTION_STATUS_STYLES[log.from_status]}`}>{log.from_status}</span>
                                <i className="ri-arrow-right-line text-stone-300" aria-hidden />
                            </>
                        )}
                        <span className={`rounded px-1 ${INSPECTION_STATUS_STYLES[log.to_status]}`}>{log.to_status}</span>
                        {log.checked_at && <span className="text-stone-400">점검일 {log.checked_at}</span>}
                        {log.changed_by_name && <span className="text-stone-400">· {log.changed_by_name}</span>}
                        {log.note && <span className="w-full pl-[4.5rem] text-stone-500">{log.note}</span>}
                    </li>
                ))}
            </ul>
        </div>
    );
}
