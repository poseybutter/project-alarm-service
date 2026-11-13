import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveEnabledModules } from "@/features/team-context/modules";
import { ALL_MODULES, type ModuleKey } from "@/features/team-context/types";
import { isAppMaster } from "@/features/team-context/server/appMaster";

/**
 * 팀의 켜진 모듈을 조회한다 (api/team-context·에이전트 공용).
 * service_role 경로는 RLS 모듈 가드(db/V78)를 거치지 않으므로 서버 코드가 이 결과로 직접 거른다.
 * - team_modules 미적용 환경(테이블 없음)은 모든 모듈 켜짐
 * - 그 밖의 조회 오류는 fail-closed — 꺼진 모듈이 열리지 않도록 빈 목록
 */
export async function loadEnabledTeamModules(
    client: SupabaseClient,
    teamId: string,
): Promise<Set<ModuleKey>> {
    const { data, error } = await client
        .from("team_modules")
        .select("module, enabled")
        .eq("team_id", teamId);
    if (error) {
        if (error.code === "42P01" || error.code === "PGRST205") return new Set(ALL_MODULES);
        console.error("[team-modules] 조회 실패", { teamId, code: error.code });
        return new Set();
    }
    return new Set(resolveEnabledModules(data ?? []));
}

/**
 * 요청한 사용자에게 열리는 모듈 — 앱 마스터(db/V89)는 팀에서 꺼진 모듈도 모두 열린다.
 * 사용자 요청 API 에서 쓴다. 크론·팀 캘린더 동기화처럼 팀 전체에 영향을 주는 경로는 loadEnabledTeamModules 를 쓴다.
 */
export async function loadTeamModulesForUser(
    client: SupabaseClient,
    teamId: string,
    email: string | null | undefined,
): Promise<Set<ModuleKey>> {
    if (await isAppMaster(email)) return new Set(ALL_MODULES);
    return loadEnabledTeamModules(client, teamId);
}
