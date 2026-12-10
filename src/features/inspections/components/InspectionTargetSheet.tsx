"use client";

import type { InspectionTarget, TargetStatusInput } from "@/features/inspections/api/inspectionsApi";
import { INSPECTION_STATUS_STYLES } from "@/features/inspections/inspectionStatus";
import BottomSheet from "./BottomSheet";
import InspectionStatusForm from "./InspectionStatusForm";
import ProjectInspectionHistory from "./ProjectInspectionHistory";

const FORM_ID = "inspection-target-form";

/** 대상 하나의 상태·점검일·메모 + 이 프로젝트의 점검 이력 */
export default function InspectionTargetSheet({
    teamId,
    inspectionName,
    projectName,
    target,
    editable,
    today,
    busy,
    onSave,
    onRemove,
    onClose,
}: {
    teamId: string | null;
    inspectionName: string;
    projectName: string;
    target: InspectionTarget;
    /** 작성자이고 점검이 진행 중일 때 */
    editable: boolean;
    today: string;
    busy: boolean;
    onSave: (input: TargetStatusInput) => void;
    onRemove: () => void;
    onClose: () => void;
}) {
    return (
        <BottomSheet
            title={projectName}
            subtitle={inspectionName}
            onClose={onClose}
            footer={
                editable ? (
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            disabled={busy}
                            onClick={onRemove}
                            className="rounded-xl px-3 py-2.5 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                        >
                            대상에서 빼기
                        </button>
                        <button
                            type="submit"
                            form={FORM_ID}
                            disabled={busy}
                            className="ml-auto rounded-xl bg-stone-800 px-6 py-2.5 text-sm font-bold text-white disabled:opacity-50"
                        >
                            {busy ? "저장 중…" : "저장"}
                        </button>
                    </div>
                ) : undefined
            }
        >
            {editable ? (
                <InspectionStatusForm
                    formId={FORM_ID}
                    initialStatus={target.status}
                    initialCheckedAt={target.checked_at}
                    initialNote={target.note}
                    showNote
                    today={today}
                    onSubmit={onSave}
                />
            ) : (
                <dl className="space-y-3 text-sm">
                    <div className="flex items-center gap-3">
                        <dt className="w-16 shrink-0 text-stone-500">상태</dt>
                        <dd>
                            <span className={`rounded-lg px-2 py-1 text-xs font-bold ${INSPECTION_STATUS_STYLES[target.status]}`}>
                                {target.status}
                            </span>
                        </dd>
                    </div>
                    <div className="flex gap-3">
                        <dt className="w-16 shrink-0 text-stone-500">점검일</dt>
                        <dd className="text-stone-800">{target.checked_at ?? "-"}</dd>
                    </div>
                    {target.note && (
                        <div className="flex gap-3">
                            <dt className="w-16 shrink-0 text-stone-500">메모</dt>
                            <dd className="whitespace-pre-wrap text-stone-800">{target.note}</dd>
                        </div>
                    )}
                </dl>
            )}
            {target.updated_by_name && (
                <p className="mt-3 text-xs text-stone-400">
                    마지막 변경 {target.updated_at.slice(0, 10)} · {target.updated_by_name}
                </p>
            )}
            <ProjectInspectionHistory teamId={teamId} projectId={target.project_id} className="mt-6" />
        </BottomSheet>
    );
}
