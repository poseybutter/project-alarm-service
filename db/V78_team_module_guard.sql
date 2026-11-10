-- V78: 팀 모듈을 DB 에서도 지킨다 — 게이미피케이션 가드 + 접근성 모듈 분리
--
-- 문제
--   1. 화면은 팀 모듈이 꺼지면 해당 기능을 숨기지만 DB 는 막지 않는다. V47 의 게이미피케이션 RESTRICTIVE
--      가드는 운영에 없다(2026-11-02·2026-11-10 조회). 그래서 모듈이 꺼진 팀의 팀원도 브라우저
--      (anon key + 세션)로 퀘스트·시즌·출석 데이터를 직접 읽고 쓸 수 있다.
--   2. V47 은 "gamification 행이 enabled=true" 일 때만 통과시켜, 모듈 행이 하나도 없는 팀(화면은 모든
--      모듈 켜짐으로 본다)을 막는다. 화면 판정(api/team-context)과 어긋난다.
--   3. 접근성은 "관리(manage)" 모듈 안에 섞여 있어 팀마다 따로 끌 수 없다.
--
-- 변경
--   1. team_modules.module 에 'accessibility' 허용. 기존 팀은 지금 동작을 유지하도록 manage 모듈과 같은 값으로
--      accessibility 행을 넣는다 (모듈 행이 하나도 없는 팀은 그대로 — 화면이 모든 모듈 켜짐으로 본다).
--   2. app_team_module_enabled(team_id, module) — 화면과 같은 판정:
--      팀에 모듈 행이 하나도 없으면 켜짐, 있으면 그 모듈 행이 enabled=true 일 때만 켜짐.
--   3. RESTRICTIVE 가드 (기존 팀원·작성자 정책과 AND 로 묶인다 — V55·V77 권한은 그대로)
--      - gamification: quests, seasons, season_records, season_awards, attendance
--      - accessibility: accessibility, agent_accessibility_mission_snoozes
--   service_role(크론·관리자 API·에이전트)과 SECURITY DEFINER 점수 RPC 는 RLS 를 거치지 않는다.
--   에이전트 경로는 앱 코드에서 같은 규칙으로 모듈을 확인한다 (src/features/team-context/server/teamModules.ts).
--
-- 적용 순서: **이 파일을 먼저 적용한 뒤 앱을 배포한다.**
--   앱이 팀 생성·수정 때 'accessibility' 모듈 행을 쓰므로, 먼저 배포하면 check 제약에 걸려 팀 저장이 실패하고
--   accessibility 행이 없는 기존 팀에서는 접근성이 사라진다.
-- 롤백: 하단 "롤백" 주석 참고.

-- ═══ 사전 조회 (적용 전, 읽기 전용) — 결과 표 하나 ════════════════════════════
-- select '1_모듈행없는팀' as 구분, t.id as 팀, '' as 내용
--   from public.teams t
--  where not exists (select 1 from public.team_modules m where m.team_id = t.id)
-- union all
-- select '2_꺼진모듈', team_id, module from public.team_modules where not enabled
-- union all
-- select '3_기존가드', tablename, policyname from pg_policies
--  where schemaname = 'public' and permissive = 'RESTRICTIVE'
--    and tablename in ('quests', 'seasons', 'season_records', 'season_awards', 'attendance',
--                      'accessibility', 'agent_accessibility_mission_snoozes')
-- order by 1, 2, 3;

begin;

-- ═══ 1. 접근성 모듈 허용 ══════════════════════════════════════════════════════
-- V39 의 이름 없는 check 제약을 이름과 무관하게 찾아 교체한다
do $$
declare
    c record;
begin
    for c in
        select con.conname
          from pg_constraint con
         where con.conrelid = 'public.team_modules'::regclass
           and con.contype = 'c'
           and pg_get_constraintdef(con.oid) ilike '%module%'
    loop
        execute format('alter table public.team_modules drop constraint %I', c.conname);
    end loop;
end;
$$;

alter table public.team_modules
    add constraint team_modules_module_check
    check (module in ('tasks', 'report', 'gamification', 'agent', 'manage', 'accessibility'));

-- 지금까지 접근성은 manage 모듈을 따랐다 — 같은 값으로 시작한다
insert into public.team_modules (team_id, module, enabled)
select team_id, 'accessibility', enabled
  from public.team_modules
 where module = 'manage'
on conflict (team_id, module) do nothing;

-- ═══ 2. 모듈 판정 함수 ════════════════════════════════════════════════════════
create or replace function public.app_team_module_enabled(p_team_id text, p_module text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select case
        when not exists (select 1 from public.team_modules where team_id = p_team_id) then true
        else exists (
            select 1 from public.team_modules
             where team_id = p_team_id and module = p_module and enabled
        )
    end
$$;

revoke all on function public.app_team_module_enabled(text, text) from public, anon;
grant execute on function public.app_team_module_enabled(text, text) to authenticated;

-- ═══ 3. RESTRICTIVE 가드 ══════════════════════════════════════════════════════
do $$
declare
    g record;
begin
    for g in
        select * from (values
            ('quests', 'gamification'),
            ('seasons', 'gamification'),
            ('season_records', 'gamification'),
            ('season_awards', 'gamification'),
            ('attendance', 'gamification'),
            ('accessibility', 'accessibility'),
            ('agent_accessibility_mission_snoozes', 'accessibility')
        ) as v(tbl, module)
    loop
        -- V47 이름(운영에 있으면)과 이 파일의 이름을 모두 지우고 다시 만든다
        execute format('drop policy if exists %I on public.%I', g.tbl || '_gamification_module_guard', g.tbl);
        execute format('drop policy if exists %I on public.%I', g.tbl || '_module_guard', g.tbl);
        execute format(
            'create policy %I on public.%I as restrictive for all to authenticated '
            'using (public.app_team_module_enabled(team_id, %L)) '
            'with check (public.app_team_module_enabled(team_id, %L))',
            g.tbl || '_module_guard', g.tbl, g.module, g.module
        );
    end loop;
end;
$$;

commit;

-- ═══ 확인 쿼리 (적용 후) ════════════════════════════════════════════════════
-- 1) 가드 7개
-- select tablename, policyname, permissive, cmd from pg_policies
--  where schemaname = 'public' and policyname like '%\_module\_guard' order by tablename;
--   → 7행, 모두 RESTRICTIVE / ALL
--
-- 2) 접근성 모듈 행 — manage 와 같은 값이어야 한다
-- select m.team_id, m.enabled as manage, a.enabled as accessibility
--   from public.team_modules m
--   left join public.team_modules a on a.team_id = m.team_id and a.module = 'accessibility'
--  where m.module = 'manage' order by m.team_id;
--
-- 3) 판정 함수 — 켜진 팀 true, 꺼진 팀 false, 모듈 행 없는 팀 true
-- select t.id, public.app_team_module_enabled(t.id, 'gamification') as gamification,
--        public.app_team_module_enabled(t.id, 'accessibility') as accessibility
--   from public.teams t order by t.id;

-- ═══ 롤백 ═══════════════════════════════════════════════════════════════════
-- 앱을 먼저 되돌린 뒤 실행한다 (앱이 accessibility 행을 쓰는 동안 제약을 되돌리면 팀 저장이 실패한다)
-- drop policy if exists quests_module_guard on public.quests;
-- drop policy if exists seasons_module_guard on public.seasons;
-- drop policy if exists season_records_module_guard on public.season_records;
-- drop policy if exists season_awards_module_guard on public.season_awards;
-- drop policy if exists attendance_module_guard on public.attendance;
-- drop policy if exists accessibility_module_guard on public.accessibility;
-- drop policy if exists agent_accessibility_mission_snoozes_module_guard on public.agent_accessibility_mission_snoozes;
-- drop function if exists public.app_team_module_enabled(text, text);
-- delete from public.team_modules where module = 'accessibility';
-- alter table public.team_modules drop constraint team_modules_module_check;
-- alter table public.team_modules add constraint team_modules_module_check
--   check (module in ('tasks', 'report', 'gamification', 'agent', 'manage'));
