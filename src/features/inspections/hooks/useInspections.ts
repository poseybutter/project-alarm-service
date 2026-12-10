"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
    deleteInspectionTargets,
    fetchInspections,
    fetchInspectionTargets,
    fetchProjectInspectionLogs,
    insertInspection,
    insertInspectionTargets,
    setInspectionClosed,
    updateInspectionTargets,
    type TargetStatusInput,
} from "@/features/inspections/api/inspectionsApi";

const inspectionsKey = (teamId: string | null) => ["inspections", teamId] as const;
const targetsKey = (teamId: string | null, inspectionId: number | null) =>
    ["inspections", teamId, "targets", inspectionId] as const;
// 이력은 대상 변경마다 트리거가 쌓으므로 대상 mutation 에서 함께 무효화
const logsKeyPrefix = (teamId: string | null) => ["inspections", teamId, "logs"] as const;

export function useInspectionsQuery(teamId: string | null) {
    return useQuery({
        queryKey: inspectionsKey(teamId),
        queryFn: () => fetchInspections(teamId!),
        enabled: Boolean(teamId),
    });
}

export function useInspectionTargetsQuery(teamId: string | null, inspectionId: number | null) {
    return useQuery({
        queryKey: targetsKey(teamId, inspectionId),
        queryFn: () => fetchInspectionTargets(teamId!, inspectionId!),
        enabled: Boolean(teamId && inspectionId),
    });
}

export function useProjectInspectionLogsQuery(teamId: string | null, projectId: number) {
    return useQuery({
        queryKey: [...logsKeyPrefix(teamId), projectId] as const,
        queryFn: () => fetchProjectInspectionLogs(teamId!, projectId),
        enabled: Boolean(teamId),
    });
}

export function useCreateInspectionMutation(teamId: string | null) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (name: string) => insertInspection(teamId!, name),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: inspectionsKey(teamId) }),
    });
}

export function useCloseInspectionMutation(teamId: string | null) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, closed }: { id: number; closed: boolean }) => setInspectionClosed(teamId!, id, closed),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: inspectionsKey(teamId) }),
    });
}

/** 대상 추가·상태 변경·삭제 */
export function useInspectionTargetMutations(teamId: string | null) {
    const queryClient = useQueryClient();
    const invalidate = () =>
        Promise.all([
            queryClient.invalidateQueries({ queryKey: ["inspections", teamId, "targets"] }),
            queryClient.invalidateQueries({ queryKey: logsKeyPrefix(teamId) }),
        ]);

    const add = useMutation({
        mutationFn: ({ inspectionId: id, projectIds }: { inspectionId: number; projectIds: number[] }) =>
            insertInspectionTargets(id, projectIds),
        onSuccess: invalidate,
    });
    const update = useMutation({
        mutationFn: ({ targetIds, input }: { targetIds: number[]; input: TargetStatusInput }) =>
            updateInspectionTargets(teamId!, targetIds, input),
        onSuccess: invalidate,
    });
    const remove = useMutation({
        mutationFn: (targetIds: number[]) => deleteInspectionTargets(teamId!, targetIds),
        onSuccess: invalidate,
    });

    return { add, update, remove };
}
