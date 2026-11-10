import { ALL_MODULES, type ModuleKey } from "@/features/team-context/types";

export type TeamModuleRow = { module: string; enabled: boolean };

/**
 * 팀의 켜진 모듈 — db/V78 app_team_module_enabled 와 같은 규칙.
 * 팀에 모듈 행이 하나도 없으면 모든 모듈이 켜진 것으로 보고, 있으면 enabled 행의 모듈만 켜진 것으로 본다.
 */
export function resolveEnabledModules(rows: TeamModuleRow[]): ModuleKey[] {
    if (rows.length === 0) return [...ALL_MODULES];
    return rows
        .filter((row) => row.enabled && (ALL_MODULES as string[]).includes(row.module))
        .map((row) => row.module as ModuleKey);
}
