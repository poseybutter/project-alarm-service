-- V88: 팀별 주간 리포트 기간(시작·끝 요일) + 업무별 브리핑 편집 제거
--
-- 문제
--   teams.week_start_dow(V85) 하나가 리포트 기간·브리핑 편집 허용 요일·프로필 "이번 주"·주간 EXP 초기화·MVP 팝업을 함께 정했다.
--   실제로 필요한 건 "그룹회의(끝 요일) 전에 팀 브리핑 기간을 팀마다 정하는 것"이고, 나머지 주는 일~토가 맞다.
--   업무별 브리핑 편집(briefing_tasks)은 저장본이 있으면 업무 화면에서 고친 내용을 리포트에서 가린다 — 업무에서 고치면 되므로 없앤다.
--
-- 변경
--   1. teams.report_start_dow·report_end_dow smallint (0=일 … 6=토, 기본 4=목) — 기존 팀은 week_start_dow 값으로 채운다 (목~목 그대로)
--      기간 계산 규칙은 src/shared/reportPeriod.ts (끝 요일 기준, 시작은 지난 끝 요일에 가장 가까운 시작 요일)
--   2. briefings 쓰기(insert·update·delete) — "관리자 또는 편집 허용 시간" → 팀 관리자만 (공지·확인해주세요·OKR 은 관리자 화면만 쓴다)
--   3. briefing_tasks 쓰기 정책 3개 삭제 — 앱이 더 쓰지 않는다. 기존 행과 읽기 정책은 그대로 둔다 (앱은 읽지 않음)
--   남겨 두는 것 (롤백 대비, 배포가 안정되면 다음 마이그레이션에서 정리):
--     teams.week_start_dow, app_briefing_edit_window_open() · app_briefing_edit_window_open(text)
--
-- 적용 순서: **이 파일을 먼저 적용한 뒤 앱을 배포한다.** 앱이 팀 저장 때 report_start_dow·report_end_dow 를 쓰므로
--   먼저 배포하면 관리자 팀 저장이 실패한다 (화면 조회는 컬럼이 없으면 목~목으로 동작한다).
--   적용 후 배포 전까지 이전 앱의 팀원 "편집" 저장은 거부된다 (관리자는 그대로).
-- 롤백: 하단 "롤백" 주석 참고.

-- ═══ 사전 조회 (적용 전, 읽기 전용) ═══════════════════════════════════════════
-- select id, name, week_start_dow from public.teams order by id;
-- select tablename, policyname, cmd, permissive from pg_policies
--  where schemaname = 'public' and tablename in ('briefings', 'briefing_tasks')
--  order by 1, 2;
--   → 각 테이블 readable·writable·updatable·deletable + *_module_guard (V80)
-- select count(*) from public.briefing_tasks;   → 남아 있는 업무별 편집 저장본 수 (지우지 않는다)

begin;

-- ═══ 1. 팀 리포트 기간 ════════════════════════════════════════════════════════
alter table public.teams
    add column if not exists report_start_dow smallint not null default 4,
    add column if not exists report_end_dow smallint not null default 4;

do $$
begin
    if not exists (
        select 1 from pg_constraint
         where conrelid = 'public.teams'::regclass and conname = 'teams_report_start_dow_check'
    ) then
        alter table public.teams
            add constraint teams_report_start_dow_check check (report_start_dow between 0 and 6);
    end if;
    if not exists (
        select 1 from pg_constraint
         where conrelid = 'public.teams'::regclass and conname = 'teams_report_end_dow_check'
    ) then
        alter table public.teams
            add constraint teams_report_end_dow_check check (report_end_dow between 0 and 6);
    end if;
end;
$$;

-- 지금 리포트는 week_start_dow 요일 ~ 다음 같은 요일 — 같은 기간이 되도록 시작·끝 모두 그 요일
update public.teams
   set report_start_dow = week_start_dow,
       report_end_dow = week_start_dow
 where report_start_dow is distinct from week_start_dow
    or report_end_dow is distinct from week_start_dow;

-- ═══ 2. briefings 쓰기 — 팀 관리자만 ══════════════════════════════════════════
drop policy if exists "briefings writable by non-viewer team members" on public.briefings;
drop policy if exists "briefings updatable by non-viewer team members" on public.briefings;
drop policy if exists "briefings deletable by non-viewer team members" on public.briefings;

drop policy if exists "briefings writable by team admins" on public.briefings;
create policy "briefings writable by team admins"
on public.briefings for insert to authenticated
with check (
    team_id in (select public.app_writer_team_ids())
    and public.app_is_team_admin(team_id)
);

drop policy if exists "briefings updatable by team admins" on public.briefings;
create policy "briefings updatable by team admins"
on public.briefings for update to authenticated
using (
    team_id in (select public.app_writer_team_ids())
    and public.app_is_team_admin(team_id)
)
with check (
    team_id in (select public.app_writer_team_ids())
    and public.app_is_team_admin(team_id)
);

drop policy if exists "briefings deletable by team admins" on public.briefings;
create policy "briefings deletable by team admins"
on public.briefings for delete to authenticated
using (
    team_id in (select public.app_writer_team_ids())
    and public.app_is_team_admin(team_id)
);

-- ═══ 3. briefing_tasks 쓰기 정책 삭제 ═════════════════════════════════════════
drop policy if exists "briefing tasks writable by non-viewer team members" on public.briefing_tasks;
drop policy if exists "briefing tasks updatable by non-viewer team members" on public.briefing_tasks;
drop policy if exists "briefing tasks deletable by non-viewer team members" on public.briefing_tasks;

-- ═══ 4. 확인 ══════════════════════════════════════════════════════════════════
do $$
declare
    v_count int;
begin
    if exists (
        select 1 from public.teams
         where report_start_dow is distinct from week_start_dow
            or report_end_dow is distinct from week_start_dow
    ) then
        raise exception 'V88 중단: 리포트 요일이 week_start_dow 와 다른 팀이 있다';
    end if;

    select count(*) into v_count
      from pg_policies
     where schemaname = 'public' and tablename in ('briefings', 'briefing_tasks')
       and (coalesce(qual, '') || coalesce(with_check, '')) like '%app_briefing_edit_window_open%';
    if v_count <> 0 then
        raise exception 'V88 중단: 편집 허용 시간을 쓰는 브리핑 정책이 남아 있다 (%)', v_count;
    end if;

    -- 허용(permissive) 쓰기 정책이 하나라도 남으면 팀원이 briefing_tasks 를 쓸 수 있다
    select count(*) into v_count
      from pg_policies
     where schemaname = 'public' and tablename = 'briefing_tasks'
       and permissive = 'PERMISSIVE' and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL');
    if v_count <> 0 then
        raise exception 'V88 중단: briefing_tasks 에 허용 쓰기 정책이 남아 있다 (%)', v_count;
    end if;

    -- briefings 허용 쓰기 정책은 관리자 판정 3개뿐이어야 한다
    select count(*) into v_count
      from pg_policies
     where schemaname = 'public' and tablename = 'briefings'
       and permissive = 'PERMISSIVE' and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL');
    if v_count <> 3 then
        raise exception 'V88 중단: briefings 허용 쓰기 정책이 3개가 아니다 (%)', v_count;
    end if;
    select count(*) into v_count
      from pg_policies
     where schemaname = 'public' and tablename = 'briefings'
       and permissive = 'PERMISSIVE' and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
       and (coalesce(qual, '') || coalesce(with_check, '')) like '%app_is_team_admin(team_id)%';
    if v_count <> 3 then
        raise exception 'V88 중단: 관리자 판정을 쓰는 briefings 쓰기 정책이 3개가 아니다 (%)', v_count;
    end if;
end;
$$;

commit;

-- ═══ 확인 쿼리 (적용 후) ════════════════════════════════════════════════════
-- select id, name, week_start_dow, report_start_dow, report_end_dow from public.teams order by id;   → 세 값 같음
-- 위 사전 조회의 pg_policies 를 다시 실행
--   → briefings: readable + writable·updatable·deletable by team admins + module_guard
--   → briefing_tasks: readable + module_guard (쓰기 정책 없음)

-- ═══ 롤백 ═══════════════════════════════════════════════════════════════════
-- 앱을 먼저 이전 버전으로 되돌린 뒤 실행한다.
-- 정책: drop policy if exists "briefings writable by team admins" on public.briefings; (updatable·deletable 도)
--       → db/V85 의 3번 블록을 그대로 다시 실행 (briefings·briefing_tasks 쓰기 정책 6개 복구)
-- alter table public.teams drop constraint if exists teams_report_start_dow_check;
-- alter table public.teams drop constraint if exists teams_report_end_dow_check;
-- alter table public.teams drop column if exists report_start_dow;
-- alter table public.teams drop column if exists report_end_dow;
