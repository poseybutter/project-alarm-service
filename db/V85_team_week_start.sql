-- V85: 팀마다 주간 시작 요일 (주간 회의 요일이 팀마다 다름)
--
-- 문제
--   주간 브리핑·리포트·프로필 "이번 주"가 모든 팀 목요일 시작으로 고정이다 (src/shared/constants REPORT_WEEK_START_DOW).
--   브리핑 편집 허용 시간(app_briefing_edit_window_open, V55)도 "목요일 18시 전"으로 고정이라 팀마다 다른 회의 요일에 맞출 수 없다.
--
-- 변경
--   1. teams.week_start_dow smallint (0=일 … 6=토, 기본 4=목) — 기존 팀은 목요일 그대로
--   2. app_briefing_edit_window_open(p_team_id) — 그 팀의 시작 요일 18시(KST) 전이면 true (V55 무인자 판정의 팀별판)
--   3. briefings·briefing_tasks 쓰기 정책(insert·update·delete)이 팀별 판정을 쓰도록 다시 만든다 — 나머지 조건은 V55 그대로
--   무인자 app_briefing_edit_window_open() 은 롤백 대비로 남긴다 (정책에서는 쓰지 않음).
--
-- 적용 순서: **이 파일을 먼저 적용한 뒤 앱을 배포한다.** 앱이 팀 저장 때 week_start_dow 를 쓰므로 먼저 배포하면 관리자 팀 저장이 실패한다.
--   (화면 조회는 컬럼이 없으면 목요일로 동작한다)
-- 롤백: 하단 "롤백" 주석 참고.

-- ═══ 사전 조회 (적용 전, 읽기 전용) ═══════════════════════════════════════════
-- select tablename, policyname, cmd from pg_policies
--  where schemaname = 'public' and tablename in ('briefings', 'briefing_tasks')
--    and (coalesce(qual, '') || coalesce(with_check, '')) like '%app_briefing_edit_window_open%'
--  order by 1, 2;
--   → 6건 (각 테이블 writable·updatable·deletable by non-viewer team members)

begin;

-- ═══ 1. 팀 설정 ═══════════════════════════════════════════════════════════════
alter table public.teams
    add column if not exists week_start_dow smallint not null default 4;

do $$
begin
    if not exists (
        select 1 from pg_constraint
         where conrelid = 'public.teams'::regclass and conname = 'teams_week_start_dow_check'
    ) then
        alter table public.teams
            add constraint teams_week_start_dow_check check (week_start_dow between 0 and 6);
    end if;
end;
$$;

-- ═══ 2. 팀별 편집 허용 판정 ═══════════════════════════════════════════════════
-- teams 는 RLS 대상일 수 있어 정책 안에서 읽도록 SECURITY DEFINER (요일 하나만 읽는다)
create or replace function public.app_briefing_edit_window_open(p_team_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select extract(dow from (now() at time zone 'Asia/Seoul'))
               = coalesce((select t.week_start_dow from public.teams t where t.id = p_team_id), 4)
       and extract(hour from (now() at time zone 'Asia/Seoul')) < 18
$$;

revoke all on function public.app_briefing_edit_window_open(text) from public, anon;
grant execute on function public.app_briefing_edit_window_open(text) to authenticated;

-- ═══ 3. 브리핑 쓰기 정책 — 팀별 판정으로 교체 ════════════════════════════════
do $$
declare t text; label text;
begin
    foreach t in array array['briefings', 'briefing_tasks']
    loop
        label := replace(t, '_', ' ');
        execute format(
            'drop policy if exists "%s writable by non-viewer team members" on public.%I',
            label, t);
        execute format($p$
            create policy "%s writable by non-viewer team members"
            on public.%I for insert to authenticated
            with check (
                team_id in (select public.app_writer_team_ids())
                and (public.app_is_team_admin(team_id)
                     or public.app_briefing_edit_window_open(team_id))
            )
        $p$, label, t);
        execute format(
            'drop policy if exists "%s updatable by non-viewer team members" on public.%I',
            label, t);
        execute format($p$
            create policy "%s updatable by non-viewer team members"
            on public.%I for update to authenticated
            using (
                team_id in (select public.app_writer_team_ids())
                and (public.app_is_team_admin(team_id)
                     or public.app_briefing_edit_window_open(team_id))
            )
            with check (
                team_id in (select public.app_writer_team_ids())
                and (public.app_is_team_admin(team_id)
                     or public.app_briefing_edit_window_open(team_id))
            )
        $p$, label, t);
        execute format(
            'drop policy if exists "%s deletable by non-viewer team members" on public.%I',
            label, t);
        execute format($p$
            create policy "%s deletable by non-viewer team members"
            on public.%I for delete to authenticated
            using (
                team_id in (select public.app_writer_team_ids())
                and (public.app_is_team_admin(team_id)
                     or public.app_briefing_edit_window_open(team_id))
            )
        $p$, label, t);
    end loop;
end $$;

-- ═══ 4. 확인 ══════════════════════════════════════════════════════════════════
do $$
declare
    v_count int;
begin
    select count(*) into v_count
      from pg_policies
     where schemaname = 'public' and tablename in ('briefings', 'briefing_tasks')
       and (coalesce(qual, '') || coalesce(with_check, '')) like '%app_briefing_edit_window_open(team_id)%';
    if v_count <> 6 then
        raise exception 'V85 중단: 팀별 판정을 쓰는 브리핑 정책이 6개가 아니다 (%)', v_count;
    end if;
end;
$$;

commit;

-- ═══ 확인 쿼리 (적용 후) ════════════════════════════════════════════════════
-- select id, name, week_start_dow from public.teams order by id;   → 모두 4 (목)
-- 위 사전 조회를 다시 실행 → 6건 모두 app_briefing_edit_window_open(team_id)

-- ═══ 롤백 ═══════════════════════════════════════════════════════════════════
-- 앱을 먼저 이전 버전으로 되돌린 뒤 실행한다.
-- 정책: 위 3번 블록을 app_briefing_edit_window_open(team_id) → app_briefing_edit_window_open() 으로 바꿔 실행 (V55 정의)
-- drop function if exists public.app_briefing_edit_window_open(text);
-- alter table public.teams drop constraint if exists teams_week_start_dow_check;
-- alter table public.teams drop column if exists week_start_dow;
