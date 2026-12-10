import "server-only";

import { createServiceSupabaseClient } from "@/infrastructure/supabase/server";
import { parseEmbedStyles, type EmbedStyles } from "@/features/report/embedStyles";

/**
 * 임베드 꾸밈 조회·저장 (db/V92 report_embed_styles) — service role.
 * 브라우저는 이 테이블에 쓰기 권한이 없다. 쓰기는 꾸미기 API 가 팀 관리자 권한을 확인한 뒤에만 부른다.
 */

export type StoredEmbedStyles = { styles: EmbedStyles; updatedAt: string | null };

export class EmbedStylesConflictError extends Error {
    constructor() {
        super("다른 관리자가 먼저 저장했어요. 다시 불러온 뒤 저장해 주세요.");
        this.name = "EmbedStylesConflictError";
    }
}

/** 저장된 값도 검사한다 — 형식이 깨진 행은 빈 꾸밈으로 본다 */
function readStyles(raw: unknown): EmbedStyles {
    const parsed = parseEmbedStyles(raw ?? {});
    return parsed.ok ? parsed.styles : {};
}

export async function loadEmbedStyles(teamId: string, periodStart: string): Promise<StoredEmbedStyles> {
    const service = createServiceSupabaseClient();
    const { data, error } = await service
        .from("report_embed_styles")
        .select("styles, updated_at")
        .eq("team_id", teamId)
        .eq("period_start", periodStart)
        .maybeSingle();
    if (error) throw error;
    return { styles: readStyles(data?.styles), updatedAt: data?.updated_at ?? null };
}

/** 그 주보다 앞선 주 중 가장 최근에 저장한 꾸밈 — 이어받기 원본. 없으면 null */
export async function loadInheritableEmbedStyles(
    teamId: string,
    periodStart: string,
): Promise<{ from: string; styles: EmbedStyles } | null> {
    const service = createServiceSupabaseClient();
    const { data, error } = await service
        .from("report_embed_styles")
        .select("period_start, styles")
        .eq("team_id", teamId)
        .lt("period_start", periodStart)
        .order("period_start", { ascending: false })
        .limit(1)
        .maybeSingle();
    if (error) throw error;
    return data ? { from: String(data.period_start), styles: readStyles(data.styles) } : null;
}

/**
 * 그 주에 보일 꾸밈 — 그 주에 저장한 꾸밈이 있으면 그것, 없으면 앞선 주 중 가장 최근 저장분을 이어받는다.
 * (git 브랜치처럼 그 주를 저장하는 순간 그 주 스냅숏이 되고, 다른 주에는 영향이 없다)
 */
export async function resolveEmbedStyles(teamId: string, periodStart: string) {
    const [own, inherited] = await Promise.all([loadEmbedStyles(teamId, periodStart), loadInheritableEmbedStyles(teamId, periodStart)]);
    return {
        styles: own.updatedAt ? own.styles : (inherited?.styles ?? {}),
        /** 그 주에 저장한 행의 시각 — 없으면 이어받는 중 */
        updatedAt: own.updatedAt,
        inherited,
    };
}

/** 임베드 표시용 — 꾸밈을 못 읽어도 페이지는 꾸밈 없이 보여 준다 */
export async function loadEmbedStylesForDisplay(teamId: string, periodStart: string): Promise<EmbedStyles> {
    try {
        return (await resolveEmbedStyles(teamId, periodStart)).styles;
    } catch (error) {
        console.error("[report-embed] 꾸밈 조회 실패", { code: (error as { code?: string })?.code });
        return {};
    }
}

/**
 * 저장 — expectedUpdatedAt 으로 동시 저장을 막는다 (낙관적 잠금).
 * null 이면 새 행만 만들 수 있고, 값이 있으면 그 시각 그대로인 행만 바꾼다. 어긋나면 EmbedStylesConflictError.
 */
export async function saveEmbedStyles(input: {
    teamId: string;
    periodStart: string;
    styles: EmbedStyles;
    profileId: string | null;
    expectedUpdatedAt: string | null;
}): Promise<string> {
    const service = createServiceSupabaseClient();
    const row = { styles: input.styles, updated_by: input.profileId, updated_at: new Date().toISOString() };

    if (input.expectedUpdatedAt === null) {
        const { data, error } = await service
            .from("report_embed_styles")
            .insert({ team_id: input.teamId, period_start: input.periodStart, ...row })
            .select("updated_at")
            .single();
        if (error?.code === "23505") throw new EmbedStylesConflictError();
        if (error) throw error;
        return data.updated_at as string;
    }

    const { data, error } = await service
        .from("report_embed_styles")
        .update(row)
        .eq("team_id", input.teamId)
        .eq("period_start", input.periodStart)
        .eq("updated_at", input.expectedUpdatedAt)
        .select("updated_at");
    if (error) throw error;
    if (!data?.length) throw new EmbedStylesConflictError();
    return data[0].updated_at as string;
}
