-- V83: 세팅 정보·계정 정보를 팀 모듈로 분리
--
-- 문제
--   세팅 정보(프로젝트 상세의 접속 정보·개발 환경)와 계정 정보(관리 화면 탭)는 "관리(manage)" 모듈 안에 있어
--   팀마다 따로 끌 수 없다.
--
-- 변경
--   1. team_modules.module 에 'setting_info'·'credentials' 허용
--   2. 기존 팀은 지금 동작을 유지하도록 manage 모듈과 같은 값으로 두 모듈 행을 넣는다
--      (V78 규칙: 모듈 행이 있는 팀은 행이 없는 모듈을 꺼진 것으로 본다. 모듈 행이 하나도 없는 팀은 그대로 — 모두 켜짐)
--   판정은 app_team_module_enabled(V78) 와 앱 resolveEnabledModules 가 그대로 쓴다.
--   두 기능의 데이터는 모두 service_role API 로만 다룬다 (V73 이후 브라우저 직접 접근 없음) — RLS 가드는 필요 없고
--   서버 API(/api/project-fields/*, /api/member-credentials/*)가 모듈을 확인한다.
--
-- 적용 순서: **이 파일을 먼저 적용한 뒤 앱을 배포한다.**
--   앱이 팀 저장 때 두 모듈 행을 쓰므로, 먼저 배포하면 check 제약에 걸려 관리자 팀 저장이 실패하고
--   두 모듈 행이 없는 기존 팀에서는 세팅 정보·계정 정보가 사라진다.
-- 롤백: 하단 "롤백" 주석 참고.

-- ═══ 사전 조회 (적용 전, 읽기 전용) ═══════════════════════════════════════════
-- select con.conname, pg_get_constraintdef(con.oid) from pg_constraint con
--  where con.conrelid = 'public.team_modules'::regclass and con.contype = 'c';
--   → team_modules_module_check: module in (tasks, report, gamification, agent, manage, accessibility)
-- select team_id, module, enabled from public.team_modules where module = 'manage' order by team_id;

begin;

-- ═══ 1. 모듈 허용 ═════════════════════════════════════════════════════════════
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
    check (module in ('tasks', 'report', 'gamification', 'agent', 'manage', 'accessibility', 'setting_info', 'credentials'));

-- ═══ 2. 기존 팀 — manage 와 같은 값으로 시작 ═══════════════════════════════════
insert into public.team_modules (team_id, module, enabled)
select team_id, m.module, enabled
  from public.team_modules
 cross join (values ('setting_info'), ('credentials')) as m(module)
 where team_modules.module = 'manage'
on conflict (team_id, module) do nothing;

-- ═══ 3. 확인 — 모듈 행이 있는 팀은 두 모듈 행도 있어야 한다 ════════════════════
do $$
declare
    v_missing text;
begin
    select string_agg(distinct t.team_id || ':' || m.module, ', ') into v_missing
      from (select distinct team_id from public.team_modules) t
     cross join (values ('setting_info'), ('credentials')) as m(module)
     where not exists (
           select 1 from public.team_modules x
            where x.team_id = t.team_id and x.module = m.module
     )
       -- manage 행이 없는 팀은 원래 manage 가 꺼진 것과 같다 — 두 모듈도 행 없이 꺼진 채로 둔다
       and exists (select 1 from public.team_modules y where y.team_id = t.team_id and y.module = 'manage');
    if v_missing is not null then
        raise exception 'V83 중단: 모듈 행이 빠진 팀: %', v_missing;
    end if;
end;
$$;

commit;

-- ═══ 확인 쿼리 (적용 후) ════════════════════════════════════════════════════
-- select team_id,
--        bool_or(enabled) filter (where module = 'manage') as manage,
--        bool_or(enabled) filter (where module = 'setting_info') as setting_info,
--        bool_or(enabled) filter (where module = 'credentials') as credentials
--   from public.team_modules group by team_id order by team_id;
--   → 모든 팀에서 setting_info·credentials 가 manage 와 같다

-- ═══ 롤백 ═══════════════════════════════════════════════════════════════════
-- 앱을 먼저 이전 버전으로 되돌린 뒤 실행한다 (새 앱은 두 모듈 행을 쓴다).
-- delete from public.team_modules where module in ('setting_info', 'credentials');
-- alter table public.team_modules drop constraint if exists team_modules_module_check;
-- alter table public.team_modules
--     add constraint team_modules_module_check
--     check (module in ('tasks', 'report', 'gamification', 'agent', 'manage', 'accessibility'));
