-- V81: OTP 실패 기록 함수(record_totp_failure)를 service_role 전용으로 되돌린다
--
-- 문제
--   V73 은 record_totp_failure 를 `revoke all ... from public` 후 service_role 에만 grant 했다.
--   그런데 Supabase 는 public 스키마의 새 함수에 anon·authenticated 실행권을 직접 준다 (default privileges).
--   from public 회수로는 이 직접 권한이 남아, 공개 anon key 만으로 id 를 차례로 넣어 호출하면
--   모든 사용자의 OTP 를 최대 24시간 잠글 수 있다 (데이터 노출은 아님, 서비스 방해).
--   운영 조회 (2026-11-11, db/audit/rls_static_audit.sql H·I): anon·authenticated 실행 가능 확인.
--
-- 변경
--   record_totp_failure(bigint) 실행권을 anon·authenticated 에서 회수 (service_role 은 유지).
--   앱은 /api/totp/verify 에서 service_role 클라이언트로만 호출한다 (src/shared/server/totp.ts recordTotpFailure).
--
-- 적용 순서: 순서 무관 (앱 변경 없음).
-- 롤백: 하단 "롤백" 주석 참고.

-- ═══ 사전 조회 (적용 전, 읽기 전용) ═══════════════════════════════════════════
-- select r.rolname,
--        has_function_privilege(r.rolname, 'public.record_totp_failure(bigint)', 'execute') as can_execute
--   from pg_roles r
--  where r.rolname in ('anon', 'authenticated', 'service_role');
--   → 적용 전: anon·authenticated·service_role 모두 true

begin;

revoke execute on function public.record_totp_failure(bigint) from public, anon, authenticated;
grant execute on function public.record_totp_failure(bigint) to service_role;

do $$
begin
    if has_function_privilege('anon', 'public.record_totp_failure(bigint)', 'execute')
       or has_function_privilege('authenticated', 'public.record_totp_failure(bigint)', 'execute') then
        raise exception 'V81 중단: record_totp_failure 실행권이 anon·authenticated 에 남아 있다';
    end if;
    if not has_function_privilege('service_role', 'public.record_totp_failure(bigint)', 'execute') then
        raise exception 'V81 중단: service_role 실행권이 없다';
    end if;
end;
$$;

commit;

-- ═══ 확인 쿼리 (적용 후) ════════════════════════════════════════════════════
-- 위 사전 조회를 다시 실행 → anon·authenticated false, service_role true
-- db/audit/rls_static_audit.sql 실행 → H·I 에 record_totp_failure(bigint) 행 없음

-- ═══ 롤백 ═══════════════════════════════════════════════════════════════════
-- grant execute on function public.record_totp_failure(bigint) to anon, authenticated;
