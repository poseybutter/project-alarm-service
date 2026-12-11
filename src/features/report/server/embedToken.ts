import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { createServiceSupabaseClient } from "@/infrastructure/supabase/server";

/**
 * 주간 리포트 노션 임베드 토큰 (db/V91 report_embed_tokens, docs/adr/리포트-노션-임베드.md)
 * - 원문은 발급 응답에서 한 번만 내주고, DB 에는 SHA-256 해시(hex)만 둔다
 * - 팀 × 주당 활성 링크 1개 (V94 부분 유니크 인덱스). 재발급 = 그 주 기존 폐기 + 새 행
 * - 브라우저에는 쓰기 권한이 없어 발급·폐기·사용 기록은 service role 로 한다 — 호출 전에 권한을 확인할 것
 */

/** 32바이트 난수 base64url → 43자 */
const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function createEmbedToken() {
    return randomBytes(TOKEN_BYTES).toString("base64url");
}

/** 형식이 아닌 값은 DB 조회 없이 거른다 */
export function isEmbedTokenFormat(value: string) {
    return TOKEN_PATTERN.test(value);
}

export function hashEmbedToken(token: string) {
    return createHash("sha256").update(token).digest("hex");
}

/**
 * 관리 화면용 활성 링크 — 원문·해시는 내주지 않는다.
 * period 가 null 이면 V94 이전에 만든 "이번 기간(자동)" 링크, 아니면 그 주에 고정된 링크 (db/V94)
 */
export type EmbedTokenInfo = {
    id: number;
    period: { from: string; to: string } | null;
    createdAt: string;
    lastUsedAt: string | null;
};

type TokenRow = { id: number; period_start: string | null; period_end: string | null; created_at: string; last_used_at: string | null };

function toInfo(row: TokenRow): EmbedTokenInfo {
    return {
        id: row.id,
        period: row.period_start && row.period_end ? { from: row.period_start, to: row.period_end } : null,
        createdAt: row.created_at,
        lastUsedAt: row.last_used_at,
    };
}

/** 팀의 활성 링크 — 최근 주부터, 자동 링크는 맨 앞 */
export async function listEmbedTokens(teamId: string): Promise<EmbedTokenInfo[]> {
    const service = createServiceSupabaseClient();
    const { data, error } = await service
        .from("report_embed_tokens")
        .select("id, period_start, period_end, created_at, last_used_at")
        .eq("team_id", teamId)
        .is("revoked_at", null)
        .order("period_start", { ascending: false, nullsFirst: true });
    if (error) throw error;
    return ((data ?? []) as TokenRow[]).map(toInfo);
}

/** 그 주의 활성 링크 폐기. 폐기한 행이 있으면 그 정보 */
async function revokePeriodToken(teamId: string, periodStart: string): Promise<EmbedTokenInfo | null> {
    const service = createServiceSupabaseClient();
    const { data, error } = await service
        .from("report_embed_tokens")
        .update({ revoked_at: new Date().toISOString() })
        .eq("team_id", teamId)
        .eq("period_start", periodStart)
        .is("revoked_at", null)
        .select("id, period_start, period_end, created_at, last_used_at");
    if (error) throw error;
    const rows = (data ?? []) as TokenRow[];
    return rows.length ? toInfo(rows[0]) : null;
}

/** 링크 하나 폐기 (팀 범위 안에서만). 폐기한 행 정보 또는 null */
export async function revokeEmbedTokenById(teamId: string, id: number): Promise<EmbedTokenInfo | null> {
    const service = createServiceSupabaseClient();
    const { data, error } = await service
        .from("report_embed_tokens")
        .update({ revoked_at: new Date().toISOString() })
        .eq("team_id", teamId)
        .eq("id", id)
        .is("revoked_at", null)
        .select("id, period_start, period_end, created_at, last_used_at");
    if (error) throw error;
    const rows = (data ?? []) as TokenRow[];
    return rows.length ? toInfo(rows[0]) : null;
}

/**
 * 그 주 링크 발급·재발급 — 그 주의 기존 활성 링크를 폐기하고 새 링크를 만든다. 원문 토큰을 돌려준다.
 * 새 발급은 주별로만 한다 (자동 링크는 V94 이전에 만든 것만 남는다).
 * 동시 발급으로 부분 유니크 인덱스(팀 × 기간당 활성 1개)에 걸리면(23505) 한 번 더 폐기 후 넣는다.
 */
export async function issueEmbedToken(teamId: string, createdBy: string | null, period: { from: string; to: string }) {
    const service = createServiceSupabaseClient();
    let replaced: EmbedTokenInfo | null = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
        replaced = (await revokePeriodToken(teamId, period.from)) ?? replaced;
        const token = createEmbedToken();
        const { data, error } = await service
            .from("report_embed_tokens")
            .insert({
                team_id: teamId,
                token_hash: hashEmbedToken(token),
                created_by: createdBy,
                period_start: period.from,
                period_end: period.to,
            })
            .select("id, created_at")
            .single();
        if (!error) return { token, id: data.id as number, createdAt: data.created_at as string, replaced };
        if (error.code !== "23505") throw error;
    }
    throw new Error("report_embed_tokens: 활성 토큰 충돌이 반복됨");
}
