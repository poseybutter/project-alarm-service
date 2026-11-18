-- V90: 멤버 마지막 접속·로그인 시각 조회 (앱 마스터 멤버 화면용)
--
-- 문제
--   앱 마스터가 멤버별 최근 사용 여부를 볼 방법이 없다.
--   로그인·세션 정보는 auth 스키마에 있어 PostgREST 로 읽을 수 없다.
--
-- 변경
--   1. public.admin_member_last_activity(p_emails text[]) — 이메일별 시각을 돌려준다 (읽기 전용)
--      - last_sign_in_at : auth.users.last_sign_in_at (실제 로그인 시각, 토큰 갱신으로는 바뀌지 않는다)
--      - last_active_at  : auth.sessions 의 가장 늦은 refreshed_at·updated_at (앱을 열어 두면 토큰 갱신마다 바뀐다)
--                          세션이 없으면(로그아웃·만료) last_sign_in_at 으로 대신한다
--   2. 실행은 service_role 만 — 앱 서버가 앱 마스터 여부를 확인한 뒤 호출한다 (listAdminMembers)
--      기존 정책·함수 권한은 바꾸지 않는다
--
-- 적용 순서: 이 파일을 먼저 적용한 뒤 앱을 배포한다. (앱은 함수가 없으면 시각 없음으로 표시한다)
-- 롤백: drop function if exists public.admin_member_last_activity(text[]);

-- ═══ 사전 조회 (적용 전, 읽기 전용) ═══════════════════════════════════════════
-- select column_name, data_type from information_schema.columns
--  where table_schema = 'auth' and table_name = 'sessions'
--    and column_name in ('user_id', 'updated_at', 'refreshed_at');   → 세 행

begin;

-- ═══ 1. 조회 함수 ═════════════════════════════════════════════════════════════
create or replace function public.admin_member_last_activity(p_emails text[])
returns table (
    email text,
    last_sign_in_at timestamptz,
    last_active_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
    select
        lower(u.email)::text as email,
        u.last_sign_in_at,
        coalesce(
            (
                -- refreshed_at 은 time zone 없는 UTC 값이다
                select max(greatest(s.updated_at, s.refreshed_at at time zone 'UTC'))
                from auth.sessions s
                where s.user_id = u.id
            ),
            u.last_sign_in_at
        ) as last_active_at
    from auth.users u
    where lower(u.email) = any (
        select lower(trim(e)) from unnest(coalesce(p_emails, '{}'::text[])) as e
    );
$$;

revoke all on function public.admin_member_last_activity(text[]) from public, anon, authenticated;
grant execute on function public.admin_member_last_activity(text[]) to service_role;

-- ═══ 2. 확인 ══════════════════════════════════════════════════════════════════
do $$
begin
    if has_function_privilege('authenticated', 'public.admin_member_last_activity(text[])', 'execute')
       or has_function_privilege('anon', 'public.admin_member_last_activity(text[])', 'execute') then
        raise exception 'V90 중단: 브라우저 역할이 admin_member_last_activity 를 실행할 수 있다';
    end if;
    if not has_function_privilege('service_role', 'public.admin_member_last_activity(text[])', 'execute') then
        raise exception 'V90 중단: service_role 이 admin_member_last_activity 를 실행할 수 없다';
    end if;
end;
$$;

commit;

-- ═══ 적용 후 확인 (읽기 전용) ═════════════════════════════════════════════════
-- select * from public.admin_member_last_activity(array[lower('여기에_이메일')]);
