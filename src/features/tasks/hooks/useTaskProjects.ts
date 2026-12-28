"use client";

import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/infrastructure/supabase/client";
import type { Project } from "@/shared/types";
import { normalizeProject } from "@/shared/utils/utils";

export const taskProjectsKey = (teamId: string | null) => ["task-projects", teamId] as const;

/** 팀 프로젝트 전체 (보관 포함 — 보관 프로젝트에 묶인 업무도 저장할 수 있게). 고를 수 있는 목록은 taskForm.projectChoices */
export async function fetchTaskProjects(teamId: string): Promise<Project[]> {
    const { data, error } = await supabase.from("projects").select("*").eq("team_id", teamId).order("name");
    if (error) throw error;
    return (data ?? []).map((row) => normalizeProject(row as Record<string, unknown>));
}

export function useTaskProjects(teamId: string | null) {
    return useQuery({ queryKey: taskProjectsKey(teamId), queryFn: () => fetchTaskProjects(teamId!), enabled: Boolean(teamId) });
}
