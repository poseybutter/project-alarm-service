-- V82: 쓰지 않는 레거시 전역 판정 함수(is_admin·is_member·current_member_name) 삭제
--
-- 문제
--   세 함수는 저장소 밖(V1~V10 시기) 함수로, JWT email 로 players 를 찾아 판정한다.
--   - is_admin(): 팀을 구분하지 않는다 — 어느 한 팀 admin 이면 true. 새 정책에 쓰이면 다른 팀 데이터를 고칠 수 있다.
--   - is_member(): anon 도 실행 가능 (V55 회수 대상에서 빠짐). anon 은 email 이 없어 false 만 받는다.
--   - current_member_name(): 이름 기준 본인 판정 — 동명이인·다중 팀에서 틀린다 (ADR 팀-사용자-판정-기준).
--   V55 이후 판정은 팀 기준 함수(app_is_team_admin·app_member_team_ids 등)로 옮겼다.
--   운영 조회 (2026-11-11): 세 함수를 쓰는 RLS 정책·다른 public 함수 0건. src/ 에서도 호출 없음.
--
-- 변경
--   세 함수 삭제 (restrict — 의존하는 객체가 있으면 실패). 적용 직전에 정책·함수 본문·pg_depend 를 다시 검사해
--   하나라도 남아 있으면 중단한다.
--
-- 적용 순서: 순서 무관 (앱 변경 없음).
-- 롤백: 하단 "롤백" 주석 (운영 원래 정의 그대로).

-- ═══ 사전 조회 (적용 전, 읽기 전용) — 0행이어야 한다 ═══════════════════════════
-- select 'policy' as kind, tablename || '.' || policyname as target from pg_policies
--  where schemaname = 'public'
--    and (coalesce(qual, '') || coalesce(with_check, '')) ~ '(is_admin|is_member|current_member_name)\('
-- union all
-- select 'function', p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'public' and p.prosrc ~ '(is_admin|is_member|current_member_name)\('
--    and p.proname not in ('is_admin', 'is_member', 'current_member_name');

begin;

do $$
declare
    v_users text;
begin
    select string_agg(target, ', ') into v_users
      from (
            select tablename || '.' || policyname as target
              from pg_policies
             where schemaname = 'public'
               and (coalesce(qual, '') || coalesce(with_check, '')) ~ '(is_admin|is_member|current_member_name)\('
            union all
            select p.oid::regprocedure::text
              from pg_proc p
              join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public'
               and p.prosrc ~ '(is_admin|is_member|current_member_name)\('
               and p.proname not in ('is_admin', 'is_member', 'current_member_name')
            union all
            -- 뷰·기본값 등 카탈로그 의존 (함수 자체 정의 제외)
            select d.classid::regclass::text || ':' || d.objid
              from pg_depend d
             where d.refclassid = 'pg_proc'::regclass
               and d.refobjid in (
                   select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public'
                      and p.proname in ('is_admin', 'is_member', 'current_member_name')
                      and p.pronargs = 0
               )
               and d.deptype = 'n'
           ) users;

    if v_users is not null then
        raise exception 'V82 중단: 레거시 함수를 쓰는 객체가 있다: %', v_users;
    end if;
end;
$$;

drop function if exists public.is_admin();
drop function if exists public.is_member();
drop function if exists public.current_member_name();

do $$
begin
    if exists (
        select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public'
           and p.proname in ('is_admin', 'is_member', 'current_member_name')
           and p.pronargs = 0
    ) then
        raise exception 'V82 중단: 삭제되지 않은 함수가 있다';
    end if;
end;
$$;

commit;

-- ═══ 확인 쿼리 (적용 후) ════════════════════════════════════════════════════
-- select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'public' and p.proname in ('is_admin', 'is_member', 'current_member_name');
--   → 0행

-- ═══ 롤백 (운영 2026-11-11 정의 그대로) ═══════════════════════════════════════
-- create or replace function public.current_member_name()
--  returns text language sql stable security definer set search_path to 'public'
-- as $function$
--     select name from public.players where email = auth.jwt() ->> 'email' limit 1
-- $function$;
-- create or replace function public.is_admin()
--  returns boolean language sql stable security definer set search_path to 'public'
-- as $function$
--     select exists (
--         select 1 from public.players
--          where email = auth.jwt() ->> 'email' and role = 'admin'
--     )
-- $function$;
-- create or replace function public.is_member()
--  returns boolean language sql stable security definer set search_path to 'public'
-- as $function$
--     select exists (select 1 from public.players where email = auth.jwt() ->> 'email')
-- $function$;
-- revoke execute on function public.current_member_name(), public.is_admin() from public, anon;
-- grant execute on function public.current_member_name(), public.is_admin() to authenticated;
-- revoke execute on function public.is_member() from public;
-- grant execute on function public.is_member() to anon, authenticated;
