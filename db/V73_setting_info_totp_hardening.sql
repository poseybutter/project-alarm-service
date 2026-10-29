-- V73: 세팅 정보 TOTP 우회 차단·이력 위조 방지·OTP 실패 잠금
--
-- 문제
--   1. project_field_values / project_field_history / project_field_audit_logs 를 팀원이
--      브라우저(anon key + 세션)로 직접 SELECT 할 수 있어, 서버 API 의 TOTP 검사를 건너뛴다.
--      project_field_definitions 는 직접 INSERT/UPDATE/DELETE 도 가능해 값·이력 cascade 삭제가
--      TOTP 없이 된다. (화면 코드는 이 테이블을 직접 쓰지 않는다 — 모두 /api/project-fields 경유)
--   2. 프로젝트 삭제는 세팅 정보(값)까지 cascade 로 지우는데 RLS 만 통과하면 TOTP 없이 된다.
--   3. 고정 필드(PM·개발자 등) 변경 이력을 화면이 POST 로 보내 기록해, 구성원이 가짜 이력을 넣을 수 있다.
--   4. OTP 코드 대입이 5분 5회 한도만으로 막혀 장기간 시도하면 맞힐 확률이 누적된다.
--
-- 변경
--   1. 위 테이블의 anon·authenticated 직접 접근 회수 (definitions 는 SELECT 만 유지 — 라벨뿐)
--   2. projects DELETE 권한 회수 — 삭제는 /api/projects (TOTP 검증, service_role) 만
--   3. projects UPDATE 트리거로 고정 필드 이력을 DB 가 직접 기록 (변경자 = JWT email)
--   4. totp_secrets 에 연속 실패 횟수·잠금 시각 추가, 5회마다 잠금 시간을 두 배로 늘린다 (최대 24시간)
--
-- 적용 순서: 이 파일을 먼저 적용한 뒤 앱을 배포한다.
--   (앱이 failed_attempts·locked_until 컬럼과 record_totp_failure 를 쓰므로 먼저 배포하면 OTP 인증이 실패한다)
-- 롤백: 하단 "롤백" 주석 참고.

-- ═══ 1. 세팅 정보 테이블 직접 접근 차단 ═══════════════════════════════

drop policy if exists "pfv_select_team_member" on public.project_field_values;
revoke all on table public.project_field_values from anon, authenticated;

drop policy if exists "pfh_select_team_member" on public.project_field_history;
revoke all on table public.project_field_history from anon, authenticated;

drop policy if exists "pfal_select_team_member" on public.project_field_audit_logs;
revoke all on table public.project_field_audit_logs from anon, authenticated;

drop policy if exists "pfd_insert_non_viewer" on public.project_field_definitions;
drop policy if exists "pfd_update_non_viewer" on public.project_field_definitions;
drop policy if exists "pfd_delete_non_viewer" on public.project_field_definitions;
drop policy if exists "pfd_insert_team_member" on public.project_field_definitions;
drop policy if exists "pfd_update_team_member" on public.project_field_definitions;
drop policy if exists "pfd_delete_team_member" on public.project_field_definitions;
revoke insert, update, delete, truncate on table public.project_field_definitions from anon, authenticated;

-- ═══ 2. 프로젝트 삭제는 서버 API 로만 ═══════════════════════════════════

revoke delete, truncate on table public.projects from anon, authenticated;

-- ═══ 3. 고정 필드 변경 이력을 DB 가 기록 ═══════════════════════════════

create or replace function public.record_project_fixed_field_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    v_actor text := coalesce(nullif(lower(auth.jwt() ->> 'email'), ''), 'system');
    v_now timestamptz := now();
begin
    insert into public.project_field_history (
        team_id, project_id, field_def_id, field_label,
        old_value, new_value, is_secret, action, changed_by, changed_at
    )
    select
        new.team_id, new.id, 0, f.label,
        f.old_v, f.new_v, false,
        case when f.old_v is null then 'create' else 'update' end,
        v_actor, v_now
    from (values
        ('프로젝트명', nullif(old.name::text, ''), nullif(new.name::text, '')),
        ('고객사', nullif(old.client::text, ''), nullif(new.client::text, '')),
        ('PM', nullif(old.pm::text, ''), nullif(new.pm::text, '')),
        ('개발자', nullif(old.developer::text, ''), nullif(new.developer::text, '')),
        ('디자이너', nullif(old.designer::text, ''), nullif(new.designer::text, '')),
        ('빈도', nullif(old.frequency::text, ''), nullif(new.frequency::text, '')),
        ('이전 담당자', nullif(old.prev_member::text, ''), nullif(new.prev_member::text, '')),
        ('비고', nullif(old.note::text, ''), nullif(new.note::text, ''))
    ) as f(label, old_v, new_v)
    where f.old_v is distinct from f.new_v;
    return new;
end;
$$;

revoke all on function public.record_project_fixed_field_history() from public;

drop trigger if exists projects_fixed_field_history on public.projects;
create trigger projects_fixed_field_history
    after update on public.projects
    for each row
    execute function public.record_project_fixed_field_history();

-- ═══ 4. OTP 연속 실패 잠금 ══════════════════════════════════════════

alter table public.totp_secrets
    add column if not exists failed_attempts integer not null default 0,
    add column if not exists locked_until timestamptz;

-- 실패 1회를 원자적으로 기록한다. 5회째마다 잠금: 15분 → 30분 → 1시간 → … (최대 24시간).
-- 성공(consumeTotpStep)하면 앱이 failed_attempts 를 0 으로 되돌린다.
create or replace function public.record_totp_failure(p_secret_id bigint)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
    v_locked_until timestamptz;
begin
    update public.totp_secrets
       set failed_attempts = failed_attempts + 1,
           locked_until = case
               when (failed_attempts + 1) % 5 = 0 then
                   now() + least(
                       interval '24 hours',
                       interval '15 minutes' * power(2, (failed_attempts + 1) / 5 - 1)
                   )
               else locked_until
           end,
           updated_at = now()
     where id = p_secret_id
    returning locked_until into v_locked_until;
    return v_locked_until;
end;
$$;

revoke all on function public.record_totp_failure(bigint) from public;
grant execute on function public.record_totp_failure(bigint) to service_role;

-- ═══ 확인 쿼리 (적용 후) ════════════════════════════════════════════
-- select grantee, table_name, privilege_type from information_schema.role_table_grants
--  where table_schema = 'public' and grantee in ('anon', 'authenticated')
--    and table_name in ('project_field_values', 'project_field_history', 'project_field_audit_logs',
--                       'project_field_definitions', 'projects')
--  order by table_name, grantee, privilege_type;
--   → project_field_values/history/audit_logs 는 0행, definitions 는 SELECT 만, projects 에 DELETE 없음

-- ═══ 롤백 ═══════════════════════════════════════════════════════════
-- drop trigger if exists projects_fixed_field_history on public.projects;
-- drop function if exists public.record_project_fixed_field_history();
-- drop function if exists public.record_totp_failure(bigint);
-- alter table public.totp_secrets drop column if exists failed_attempts, drop column if exists locked_until;
-- grant delete on table public.projects to authenticated;
-- 테이블 권한·정책은 V52 §5·§6, V59 의 정의를 다시 적용
