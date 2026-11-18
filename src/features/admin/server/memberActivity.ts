import "server-only";

import type { createServiceSupabaseClient } from "@/infrastructure/supabase/server";

export type MemberLastActivity = {
  lastSignInAt: string | null;
  lastActiveAt: string | null;
};

type ActivityRow = {
  email: string | null;
  last_sign_in_at: string | null;
  last_active_at: string | null;
};

/**
 * 멤버 마지막 로그인·접속 시각 (db/V90 admin_member_last_activity, service_role 전용).
 * 호출 전에 앱 마스터 여부를 확인한다 — 이 함수는 권한을 판정하지 않는다.
 * 함수 없음(V90 전)·조회 오류는 빈 맵 — 시각만 빠지고 멤버 목록은 그대로 보인다.
 */
export async function loadMemberLastActivity(
  service: ReturnType<typeof createServiceSupabaseClient>,
  emails: string[],
): Promise<Map<string, MemberLastActivity>> {
  const result = new Map<string, MemberLastActivity>();
  const normalized = [...new Set(emails.map((email) => email.trim().toLowerCase()))].filter(Boolean);
  if (normalized.length === 0) return result;

  const { data, error } = await service.rpc("admin_member_last_activity", {
    p_emails: normalized,
  });
  if (error) {
    if (error.code !== "42883" && error.code !== "PGRST202") {
      console.error("[admin] 마지막 접속 조회 실패", { code: error.code });
    }
    return result;
  }
  for (const row of (data ?? []) as ActivityRow[]) {
    if (!row.email) continue;
    result.set(row.email.toLowerCase(), {
      lastSignInAt: row.last_sign_in_at ?? null,
      lastActiveAt: row.last_active_at ?? null,
    });
  }
  return result;
}
