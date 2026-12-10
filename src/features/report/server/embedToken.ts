import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { createServiceSupabaseClient } from "@/infrastructure/supabase/server";

/**
 * 주간 리포트 노션 임베드 토큰 (db/V91 report_embed_tokens, docs/adr/리포트-노션-임베드.md)
 * - 원문은 발급 응답에서 한 번만 내주고, DB 에는 SHA-256 해시(hex)만 둔다
 * - 팀당 활성 토큰 1개 (부분 유니크 인덱스). 재발급 = 기존 폐기 + 새 행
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

/** 관리 화면용 활성 토큰 상태 — 원문·해시는 내주지 않는다 */
export type EmbedTokenStatus = {
    createdAt: string;
    lastUsedAt: string | null;
} | null;

export async function loadEmbedTokenStatus(teamId: string): Promise<EmbedTokenStatus> {
    const service = createServiceSupabaseClient();
    const { data, error } = await service
        .from("report_embed_tokens")
        .select("created_at, last_used_at")
        .eq("team_id", teamId)
        .is("revoked_at", null)
        .maybeSingle();
    if (error) throw error;
    return data ? { createdAt: data.created_at, lastUsedAt: data.last_used_at } : null;
}

/** 활성 토큰 폐기. 폐기한 행이 있으면 true */
export async function revokeEmbedToken(teamId: string): Promise<boolean> {
    const service = createServiceSupabaseClient();
    const { data, error } = await service
        .from("report_embed_tokens")
        .update({ revoked_at: new Date().toISOString() })
        .eq("team_id", teamId)
        .is("revoked_at", null)
        .select("id");
    if (error) throw error;
    return (data ?? []).length > 0;
}

/**
 * 발급·재발급 — 기존 활성 토큰을 폐기하고 새 토큰을 만든다. 원문 토큰을 돌려준다.
 * 동시 발급으로 부분 유니크 인덱스(팀당 활성 1개)에 걸리면(23505) 한 번 더 폐기 후 넣는다.
 */
export async function issueEmbedToken(teamId: string, createdBy: string | null) {
    const service = createServiceSupabaseClient();
    for (let attempt = 0; attempt < 2; attempt += 1) {
        await revokeEmbedToken(teamId);
        const token = createEmbedToken();
        const { data, error } = await service
            .from("report_embed_tokens")
            .insert({ team_id: teamId, token_hash: hashEmbedToken(token), created_by: createdBy })
            .select("created_at")
            .single();
        if (!error) return { token, createdAt: data.created_at as string };
        if (error.code !== "23505") throw error;
    }
    throw new Error("report_embed_tokens: 활성 토큰 충돌이 반복됨");
}
