import { supabase } from "@/infrastructure/supabase/client";
import type { InspectionStatus } from "@/features/inspections/inspectionStatus";

// 쓰기 주체·팀·시각은 DB 트리거가 채운다 (db/V93) — 여기서 보내지 않는다

export type Inspection = {
    id: number;
    team_id: string;
    name: string;
    description: string | null;
    created_by_name: string | null;
    created_at: string;
    closed_at: string | null;
};

export type InspectionTarget = {
    id: number;
    inspection_id: number;
    project_id: number;
    team_id: string;
    status: InspectionStatus;
    checked_at: string | null;
    note: string | null;
    updated_by_name: string | null;
    updated_at: string;
};

export type InspectionLog = {
    id: number;
    inspection_id: number;
    project_id: number;
    from_status: InspectionStatus | null;
    to_status: InspectionStatus;
    checked_at: string | null;
    note: string | null;
    changed_by_name: string | null;
    changed_at: string;
    project_inspections: { name: string } | null;
};

/** 팀 점검 항목 (최신순) */
export async function fetchInspections(teamId: string): Promise<Inspection[]> {
    const { data, error } = await supabase
        .from("project_inspections")
        .select("*")
        .eq("team_id", teamId)
        .order("created_at", { ascending: false });
    if (error) throw error;
    return (data as Inspection[]) ?? [];
}

export async function fetchInspectionTargets(teamId: string, inspectionId: number): Promise<InspectionTarget[]> {
    const { data, error } = await supabase
        .from("project_inspection_targets")
        .select("*")
        .eq("team_id", teamId)
        .eq("inspection_id", inspectionId);
    if (error) throw error;
    return (data as InspectionTarget[]) ?? [];
}

/** 프로젝트 점검 이력 (최신순) */
export async function fetchProjectInspectionLogs(teamId: string, projectId: number): Promise<InspectionLog[]> {
    const { data, error } = await supabase
        .from("project_inspection_logs")
        .select("*, project_inspections(name)")
        .eq("team_id", teamId)
        .eq("project_id", projectId)
        .order("changed_at", { ascending: false })
        .limit(50);
    if (error) throw error;
    return (data as InspectionLog[]) ?? [];
}

export async function insertInspection(teamId: string, name: string): Promise<Inspection> {
    const { data, error } = await supabase
        .from("project_inspections")
        .insert([{ team_id: teamId, name: name.trim() }])
        .select("*")
        .single();
    if (error) throw error;
    return data as Inspection;
}

export async function setInspectionClosed(teamId: string, id: number, closed: boolean): Promise<void> {
    const { data, error } = await supabase
        .from("project_inspections")
        .update({ closed_at: closed ? new Date().toISOString() : null })
        .eq("id", id)
        .eq("team_id", teamId)
        .select("id");
    if (error) throw error;
    assertAffected(data, 1);
}

/** RLS 차단은 오류 없이 0행 — 바뀐 행 수가 모자라면 실패로 본다 */
function assertAffected(rows: unknown[] | null, expected: number) {
    if ((rows?.length ?? 0) < expected) {
        throw new Error("일부 항목을 저장하지 못했어요. 권한이나 최신 상태를 확인해 주세요");
    }
}

/** 대상 추가 — 이미 대상인 프로젝트는 건너뛴다 */
export async function insertInspectionTargets(inspectionId: number, projectIds: number[]): Promise<void> {
    if (projectIds.length === 0) return;
    const { error } = await supabase
        .from("project_inspection_targets")
        .upsert(
            projectIds.map((projectId) => ({ inspection_id: inspectionId, project_id: projectId })),
            { onConflict: "inspection_id,project_id", ignoreDuplicates: true },
        );
    if (error) throw error;
}

export type TargetStatusInput = {
    status: InspectionStatus;
    checkedAt: string | null;
    /** undefined 면 메모를 바꾸지 않는다 (일괄 변경) */
    note?: string | null;
};

export async function updateInspectionTargets(
    teamId: string,
    targetIds: number[],
    input: TargetStatusInput,
): Promise<void> {
    if (targetIds.length === 0) return;
    const patch: Record<string, unknown> = { status: input.status, checked_at: input.checkedAt };
    if (input.note !== undefined) patch.note = input.note?.trim() || null;
    const { data, error } = await supabase
        .from("project_inspection_targets")
        .update(patch)
        .eq("team_id", teamId)
        .in("id", targetIds)
        .select("id");
    if (error) throw error;
    assertAffected(data, targetIds.length);
}

export async function deleteInspectionTargets(teamId: string, targetIds: number[]): Promise<void> {
    if (targetIds.length === 0) return;
    const { data, error } = await supabase
        .from("project_inspection_targets")
        .delete()
        .eq("team_id", teamId)
        .in("id", targetIds)
        .select("id");
    if (error) throw error;
    assertAffected(data, targetIds.length);
}
