-- V74: 팀 격리를 무력화하는 레거시 RLS 정책 제거
--
-- 문제
--   운영 DB에 저장소 밖에서 만든 정책이 남아 있다. 허용 정책은 OR 로 묶이므로
--   V28·V37·V53·V55 의 팀 범위 정책이 있어도 다음 접근이 통과한다.
--     - 로그인 사용자: 소속과 무관하게 업무 테이블 조회, 일부 추가·수정·삭제
--     - 비로그인 사용자: invitations·teams 조회, invite_attempts 전체 접근
--   attendance 쓰기는 RPC 단일화(V55)도 우회한다.
--
-- 변경
--   레거시 정책 37개를 지운다. 대상의 팀 범위 정책이 운영에 있는지 먼저 확인하고,
--   하나라도 없으면 전체를 중단한다.
--
-- 유지
--   notifications read all: 팀 구분 없는 버전 공지. 운영 테이블에 team_id 가 없다.
--   permissions readable by members: 권한 목록 조회용.
--
-- 영향
--   viewer 는 프로젝트·업무·주간 보고를 수정할 수 없다 (V37 의 의도).
--   팀 소속이 없는 조직 관리자는 브라우저 직접 조회로 팀 데이터를 볼 수 없다.
--   관리자 화면은 service role API 를 쓰므로 영향이 없다.
--   invitations·invite_attempts 는 src 에서 쓰지 않으며 운영 0행이다.
--
-- 범위 밖: anon 테이블 권한 회수, 운영에 없는 V47 가드 재적용, avatars 정책.
--
-- 롤백: 적용 전 저장한 정책 백업을 실행한다. 팀 격리가 다시 무력화된다.

begin;

-- ── 1. 팀 범위 정책 존재 확인 ───────────────────────────────────────
do $$
declare
    v_missing text;
begin
    select string_agg(required.table_name || '.' || required.policy_name, ', ')
      into v_missing
      from (values
        ('accessibility', 'accessibility readable by active team members'),
        ('accessibility', 'accessibility writable by team writers'),
        ('accessibility', 'accessibility updatable by team writers'),
        ('accessibility', 'accessibility deletable by team writers'),
        ('assignments', 'assignments readable by active team members'),
        ('assignments', 'assignments writable by team writers'),
        ('assignments', 'assignments updatable by team writers'),
        ('assignments', 'assignments deletable by team writers'),
        ('attendance', 'attendance readable by active team members'),
        ('briefings', 'briefings readable by active team members'),
        ('briefings', 'briefings writable by non-viewer team members'),
        ('briefings', 'briefings updatable by non-viewer team members'),
        ('players', 'players readable by self or active team members'),
        ('players', 'players insertable by self as pending'),
        ('players', 'players updatable by self or admins'),
        ('projects', 'projects readable by active team members'),
        ('projects', 'projects writable by team writers'),
        ('projects', 'projects updatable by team writers'),
        ('quests', 'quests readable by active team members'),
        ('quests', 'quests writable by team writers'),
        ('quests', 'quests updatable by team writers'),
        ('quests', 'quests deletable by team writers'),
        ('tasks', 'tasks readable by active team members'),
        ('tasks', 'tasks writable by team writers'),
        ('tasks', 'tasks updatable by team writers'),
        ('tasks', 'tasks deletable by team writers'),
        ('teams', 'teams readable by active members')
      ) as required(table_name, policy_name)
     where not exists (
        select 1
          from pg_policies policy
         where policy.schemaname = 'public'
           and policy.tablename = required.table_name
           and policy.policyname = required.policy_name
     );

    if v_missing is not null then
        raise exception 'V74 중단: 팀 범위 정책 없음: %', v_missing;
    end if;
end;
$$;

-- ── 2. 레거시 정책 제거 ─────────────────────────────────────────────
drop policy if exists "acc_select" on public.accessibility;
drop policy if exists "acc_insert" on public.accessibility;
drop policy if exists "acc_update" on public.accessibility;
drop policy if exists "acc_delete" on public.accessibility;

drop policy if exists "assignments_select" on public.assignments;
drop policy if exists "assignments_insert" on public.assignments;
drop policy if exists "assignments_update" on public.assignments;
drop policy if exists "assignments_delete" on public.assignments;

drop policy if exists "briefings_select" on public.briefings;
drop policy if exists "briefings_insert" on public.briefings;
drop policy if exists "briefings_update" on public.briefings;

drop policy if exists "projects_select" on public.projects;
drop policy if exists "projects_insert" on public.projects;
drop policy if exists "projects_update" on public.projects;
drop policy if exists "projects_delete" on public.projects;

drop policy if exists "authenticated can all" on public.attendance;

drop policy if exists "tasks_select" on public.tasks;
drop policy if exists "tasks_insert" on public.tasks;
drop policy if exists "tasks_update" on public.tasks;
drop policy if exists "tasks_delete" on public.tasks;

drop policy if exists "quests_select" on public.quests;
drop policy if exists "quests_insert" on public.quests;
drop policy if exists "quests_update" on public.quests;
drop policy if exists "quests_delete" on public.quests;

drop policy if exists "players_select" on public.players;
drop policy if exists "players_update" on public.players;
drop policy if exists "players update admin" on public.players;
drop policy if exists "players insert self pending" on public.players;
drop policy if exists "players read own or admin" on public.players;

drop policy if exists "teams read" on public.teams;
drop policy if exists "teams_select" on public.teams;
drop policy if exists "teams write admin" on public.teams;

drop policy if exists "invitations read" on public.invitations;
drop policy if exists "invitations write admin" on public.invitations;
drop policy if exists "invitations update admin or self-use" on public.invitations;
drop policy if exists "invitations delete admin" on public.invitations;

drop policy if exists "invite_attempts open" on public.invite_attempts;

-- ── 3. 잔존 정책 확인 ───────────────────────────────────────────────
do $$
declare
    v_remaining text;
begin
    select string_agg(tablename || '.' || policyname, ', ')
      into v_remaining
      from pg_policies
     where schemaname = 'public'
       and roles && array['anon', 'authenticated', 'public']::name[]
       and (qual = 'true' or with_check = 'true')
       and policyname not in ('notifications read all', 'permissions readable by members');

    if v_remaining is not null then
        raise exception 'V74 중단: 무조건 통과 정책 잔존: %', v_remaining;
    end if;
end;
$$;

commit;