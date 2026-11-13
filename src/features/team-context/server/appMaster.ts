import "server-only";

import { createServiceSupabaseClient } from "@/infrastructure/supabase/server";

/**
 * 앱 마스터 여부 (public.app_masters, db/V89) — 조직 관리자 위 등급.
 * 브라우저 역할은 테이블을 읽을 수 없어 service client 로 조회한다.
 * - 테이블 없음(V89 전) → false
 * - 그 밖의 조회 오류도 false (fail-closed — 꺼진 모듈이 열리지 않도록)
 */
export async function isAppMaster(email: string | null | undefined): Promise<boolean> {
    const normalized = email?.trim().toLowerCase();
    if (!normalized) return false;
    const { data, error } = await createServiceSupabaseClient()
        .from("app_masters")
        .select("email")
        .eq("email", normalized)
        .maybeSingle();
    if (error) {
        if (error.code !== "42P01" && error.code !== "PGRST205") {
            console.error("[app-master] 조회 실패", { code: error.code });
        }
        return false;
    }
    return data?.email === normalized;
}
