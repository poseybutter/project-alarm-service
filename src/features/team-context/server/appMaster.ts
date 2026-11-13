import "server-only";

import { createServiceSupabaseClient } from "@/infrastructure/supabase/server";
import type { OrgGrade } from "@/features/team-context/types";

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

/**
 * 조직 단위 등급 (보기·콘솔 링크용) — 앱 마스터 > 조직 관리자 > null.
 * 권한 판정은 각 경로가 따로 한다 (관리자 API 는 requireAdminSession). 조회 오류는 null.
 */
export async function loadOrgGrade(email: string | null | undefined): Promise<OrgGrade | null> {
    const normalized = email?.trim().toLowerCase();
    if (!normalized) return null;
    const [appMaster, { data, error }] = await Promise.all([
        isAppMaster(normalized),
        createServiceSupabaseClient()
            .from("organization_admins")
            .select("email")
            .eq("email", normalized)
            .maybeSingle(),
    ]);
    if (error) {
        if (error.code !== "42P01" && error.code !== "PGRST205") {
            console.error("[org-grade] 조회 실패", { code: error.code });
        }
        return null;
    }
    const organizationAdmin = data?.email === normalized;
    // app_masters 는 organization_admins FK — 조직 관리자가 아니면 앱 마스터로 보지 않는다
    if (organizationAdmin && appMaster) return "app_master";
    return organizationAdmin ? "organization_admin" : null;
}
