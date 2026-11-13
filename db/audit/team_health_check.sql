-- 팀 상태 점검 — 한 팀의 구성원·설정·데이터 연결이 앱이 기대하는 상태인지 확인한다
--
-- 목적
--   새 팀을 열거나 구성원을 넣은 뒤 "로그인·업무·리포트·공수·브리핑이 이 팀에서 정상으로 돌 조건"을 데이터로 확인한다.
--   기준: docs/adr/팀-사용자-판정-기준.md (활성 구성원 = 활성 멤버십 + 활성 계정, 멤버십마다 같은 팀 players 행 연결)
--
-- 실행
--   1. 아래 params 의 '여기에_팀ID_또는_팀이름' 을 점검할 팀의 id 나 이름으로 바꾼다.
--   2. Supabase 대시보드 > SQL Editor 에 전체를 붙여 넣고 실행한다. 결과 표 하나가 나온다.
--   읽기 전용이다 (SELECT 하나, 객체를 만들거나 바꾸지 않음). 마이그레이션이 아니라 V 번호가 없다.
--
-- 판정
--   1_문제  앱 동작이 깨지는 상태 — 바로 고친다
--   2_확인  의도일 수 있다 — 맞는지 확인한다
--   3_정보  현황 (구성원 목록·설정값)

with params as (
    select t.id as team_id
      from public.teams t
     where t.id = '여기에_팀ID_또는_팀이름' or t.name = '여기에_팀ID_또는_팀이름'
     limit 1
),
team as (
    select t.* from public.teams t join params p on p.team_id = t.id
),
members as (
    select tm.id as membership_id, tm.role, tm.role_id, tm.status as membership_status, tm.is_default,
           tm.legacy_player_id, pr.id as profile_id, pr.email, pr.display_name, pr.account_status,
           pr.account_suspended_at, pr.auth_user_id,
           pl.id as player_id, pl.team_id as player_team_id, pl.name as player_name, pl.status as player_status
      from public.team_memberships tm
      join params p on p.team_id = tm.team_id
      join public.profiles pr on pr.id = tm.profile_id
      left join public.players pl on pl.id = tm.legacy_player_id
),
active_members as (
    select * from members where membership_status = 'active' and account_status = 'active'
),
modules as (
    select m.module, m.enabled from public.team_modules m join params p on p.team_id = m.team_id
),
module_on as (
    -- 행이 없으면 켜짐으로 본다 (src/features/team-context/modules.ts — 모듈 행이 하나도 없는 팀은 전부 켜짐)
    select k.module,
           coalesce((select enabled from modules where module = k.module),
                    not exists (select 1 from modules)) as enabled
      from unnest(array['tasks','report','gamification','agent','manage','accessibility','setting_info','credentials']) as k(module)
),
checks as (
    -- ═══ 팀 ═══════════════════════════════════════════════════════════════
    select '1_문제' as 판정, '팀' as 구분, '팀을 찾지 못함' as 항목,
           'params 의 팀 id·이름을 확인' as 내용
     where not exists (select 1 from team)
    union all
    select case when status = 'active' then '3_정보' else '1_문제' end, '팀', '팀 상태',
           format('%s (%s) status=%s, 주간 시작 요일=%s (0=일 … 4=목 … 6=토)', name, id, status, week_start_dow)
      from team
    union all
    select '3_정보', '팀', '꺼진 모듈',
           coalesce(string_agg(module, ', ' order by module), '없음 (모두 켜짐)')
      from module_on where not enabled
    union all
    -- ═══ 구성원 ═════════════════════════════════════════════════════════
    select '3_정보', '구성원', coalesce(player_name, display_name),
           format('%s · 역할=%s · 멤버십=%s · 계정=%s · 기본 팀=%s · 로그인 이력=%s',
                  email, role, membership_status, account_status,
                  case when is_default then '예' else '아니오' end,
                  case when auth_user_id is null then '없음' else '있음' end)
      from members
    union all
    select '1_문제', '구성원', '관리자 없음', '활성 구성원 중 role=admin 이 없다 — 팀 설정·가입 승인을 할 사람이 없음'
     where exists (select 1 from team)
       and not exists (select 1 from active_members where role = 'admin')
    union all
    select '1_문제', '구성원', coalesce(player_name, display_name),
           'players 행이 연결되지 않음 (legacy_player_id 없음) — 출석·업무 상태 변경·점수가 실패한다'
      from active_members where legacy_player_id is null
    union all
    select '1_문제', '구성원', coalesce(player_name, display_name),
           format('연결된 players 행 이상 — id=%s team_id=%s status=%s (같은 팀·active 여야 함)',
                  coalesce(player_id::text, '없음'), coalesce(player_team_id, 'null'), coalesce(player_status, 'null'))
      from active_members
     where legacy_player_id is not null
       and (player_id is null or player_team_id is distinct from (select team_id from params) or player_status is distinct from 'active')
    union all
    select '1_문제', '구성원', coalesce(player_name, display_name), 'role_id 없음 — 권한 판정이 실패할 수 있다'
      from active_members where role_id is null
    union all
    select '2_확인', '구성원', coalesce(player_name, display_name),
           format('멤버십은 %s 인데 계정 상태가 %s — 활성 구성원에서 빠진다%s', membership_status, account_status,
                  case when account_suspended_at is not null then ' (조직 관리자가 계정 정지)' else '' end)
      from members where membership_status = 'active' and account_status <> 'active'
    union all
    select '1_문제', '구성원', name, format('같은 팀에 같은 이름 %s명 — 업무·공수가 이름으로 묶여 섞인다', cnt)
      from (select pl.name, count(*) as cnt
              from public.players pl join params p on p.team_id = pl.team_id
             where pl.status = 'active' group by pl.name having count(*) > 1) d
    union all
    select '2_확인', '구성원', m.email,
           format('기본 팀 표시가 %s개 — 정확히 1개여야 로그인 직후 팀이 정해진다', d.cnt)
      from (select tm.profile_id, count(*) filter (where tm.is_default) as cnt
              from public.team_memberships tm
             where tm.status = 'active'
               and tm.profile_id in (select profile_id from active_members)
             group by tm.profile_id) d
      join active_members m on m.profile_id = d.profile_id
     where d.cnt <> 1
    union all
    select '2_확인', '구성원', pl.name,
           format('players 는 active 인데 이 팀 활성 멤버십이 없음 (%s) — 레거시 행이거나 멤버십 누락', pl.email)
      from public.players pl join params p on p.team_id = pl.team_id
     where pl.status = 'active'
       and not exists (select 1 from members m where m.player_id = pl.id and m.membership_status = 'active')
    union all
    select '3_정보', '가입 요청', pl.name,
           format('%s — 이 팀으로 가입 요청 대기 중 (관리자 > 접근 요청에서 승인)', pl.email)
      from public.players pl join params p on p.team_id = pl.team_id
     where pl.status = 'pending'
    union all
    -- ═══ 데이터 연결 ═══════════════════════════════════════════════════
    select '1_문제', '업무', member,
           format('담당자 이름이 활성 구성원에 없음 — 업무 %s건 (이름 변경·퇴장·오타)', cnt)
      from (select t.member, count(*) as cnt
              from public.tasks t join params p on p.team_id = t.team_id
             where t.member is not null
               and t.member not in (select coalesce(player_name, display_name) from active_members)
             group by t.member) o
    union all
    select '1_문제', '업무', '다른 팀 players 를 가리키는 업무',
           format('%s건 — tasks.player_id 가 다른 팀 행', count(*))
      from public.tasks t join params p on p.team_id = t.team_id
      join public.players pl on pl.id = t.player_id
     where pl.team_id is distinct from t.team_id
    having count(*) > 0
    union all
    select case when count(*) = 0 then '2_확인' else '3_정보' end, '업무', '프로젝트 수',
           case when count(*) = 0 then '0개 — 업무 등록에 프로젝트가 필수라 아무도 업무를 만들 수 없다'
                else format('%s개', count(*)) end
      from public.projects pj join params p on p.team_id = pj.team_id
    union all
    select '3_정보', '업무', '업무 수', format('%s건 (계획 %s건)', count(*), count(*) filter (where t.is_plan))
      from public.tasks t join params p on p.team_id = t.team_id
    union all
    -- ═══ 게이미피케이션 ═══════════════════════════════════════════════
    select '2_확인', '시즌', '진행 중 시즌 없음',
           '게이미피케이션이 켜졌는데 active 시즌이 없다 — 명예의 전당·시즌 배너가 비고 시즌 종료 크론도 건너뛴다 (V42 teams_seed_initial_season 트리거 확인)'
     where exists (select 1 from module_on where module = 'gamification' and enabled)
       and exists (select 1 from team)
       and not exists (select 1 from public.seasons s join params p on p.team_id = s.team_id where s.status = 'active')
    union all
    select '3_정보', '시즌', label, format('%s ~ %s', range_start, range_end)
      from public.seasons s join params p on p.team_id = s.team_id where s.status = 'active'
    union all
    -- ═══ 알림 에이전트 ═════════════════════════════════════════════════
    select '2_확인', '알림', coalesce(m.player_name, m.display_name),
           '개인 Google Chat 웹훅 없음 — 아침 브리핑을 받지 못한다 (missing_webhook)'
      from active_members m
     where exists (select 1 from module_on where module = 'agent' and enabled)
       and not exists (select 1 from public.agent_member_webhooks w
                        join params p on p.team_id = w.team_id where lower(w.email) = lower(m.email))
    union all
    select '2_확인', '알림', coalesce(m.player_name, m.display_name),
           format('아침 브리핑 꺼짐 또는 발송 시간 %s — 10:00 이후면 크론이 보내지 못한다', s.morning_send_time)
      from active_members m
      join public.agent_member_notification_settings s
        on s.team_id = (select team_id from params) and lower(s.email) = lower(m.email)
     where exists (select 1 from module_on where module = 'agent' and enabled)
       and (not s.morning_enabled or s.morning_send_time > time '10:00')
    union all
    select '2_확인', '알림', s.member,
           format('알림 설정 이름(%s)이 활성 구성원 이름과 다름 — 이름 변경 후 남은 설정일 수 있다', s.member)
      from public.agent_member_notification_settings s join params p on p.team_id = s.team_id
      join active_members m on lower(m.email) = lower(s.email)
     where s.member is distinct from coalesce(m.player_name, m.display_name)
    union all
    select '3_정보', '알림', '팀 대화방 웹훅',
           case when exists (select 1 from public.agent_team_webhooks w join params p on p.team_id = w.team_id)
                then '설정됨' else '없음 — 레벨업·팀 알림이 팀 대화방으로 가지 않는다' end
     where exists (select 1 from team)
    union all
    select '3_정보', '알림', '팀 캘린더',
           coalesce((select format('연결됨 (%s)', c.connection_email)
                       from public.agent_team_calendar_settings c join params p on p.team_id = c.team_id),
                    '연결 안 됨 — 팀 일정·업무 캘린더 동기화를 쓰지 않음 (공휴일은 코드 목록으로 계산)')
     where exists (select 1 from team)
)
-- 팀을 못 찾으면 집계 행(프로젝트 0개·모듈 모두 켜짐 등)이 실제 상태처럼 보이므로 그 한 줄만 낸다
select 판정, 구분, 항목, 내용
  from checks
 where exists (select 1 from team) or 항목 = '팀을 찾지 못함'
 order by 판정, 구분, 항목;
