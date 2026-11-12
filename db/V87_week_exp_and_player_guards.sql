-- V87: 지난주 EXP 보관·팀별 주간 초기화, 팀 관리자의 players.email 변경 차단, agent 테이블 team_id 기본값 제거
--
-- 문제
--   1. 주간 EXP 초기화 크론(vercel.json)이 UTC 해석으로 KST 화요일에 돌아 한 번도 성공하지 못했다 (week_exp 누적).
--      고쳐도 홈 MVP 팝업은 주 시작일에 week_exp 를 읽으므로, 같은 날 00:01 에 초기화되면 MVP 가 0 EXP 로 계산된다.
--   2. players UPDATE 정책(V28)은 팀 관리자에게 같은 팀 행 수정을 허용하고, 가드(V44·V64)는 email 변경을 막지 않는다.
--      email 을 다른 팀 사용자 주소로 바꾸면 sync_legacy_player_identity(V75) 가 그 사용자의 전역 프로필을 덮어쓰고
--      대기 요청 승인·멤버십 추가까지 일어난다 (다른 팀 사용자 데이터 변경).
--   3. agent 테이블(V13~V24)에 team_id default 'ud2' 가 남아, 서버가 team_id 를 빠뜨리면 새 팀 데이터가 첫 팀에 쌓인다.
--
-- 변경
--   1. players.last_week_exp (integer, 기본 0) — 주간 초기화 직전 week_exp. 점수 가드(V55) 보호 대상에 추가.
--      적용 시 week_exp 를 한 번 0 으로 맞춘다 (누적값으로 첫 MVP 가 뽑히지 않게 — 첫 MVP 는 적용일~다음 주 시작 기준).
--   2. public.reset_team_week_exp(team_id) — 한 팀의 week_exp → last_week_exp 이동 후 0. service_role 전용.
--      정책·생성 컬럼에서 쓰지 않으므로 authenticated 실행권을 회수해도 V86 같은 장애가 없다.
--   3. guard_player_foreign_profile_fields — service_role·JWT 없는 컨텍스트(크론·마이그레이션)가 아니면 email 변경 차단.
--      클라이언트에서 players.email 을 바꾸는 코드는 없다 (관리자 편집은 service_role 서버 경로).
--   4. agent 테이블 10개 team_id 기본값 제거 — 앱의 insert·upsert 15곳은 모두 team_id 를 명시한다.
--
-- 적용 순서: **이 파일을 먼저 적용한 뒤 앱을 배포한다.** 앱이 last_week_exp·reset_team_week_exp 를 쓰므로
--   먼저 배포하면 홈 MVP 조회와 주간 초기화 크론이 실패한다.
-- 잠금: players 컬럼 추가(기본값 상수라 즉시)·전체 update (행 수에 비례 — 수백 행이면 순간).
-- 롤백: 하단 "롤백" 주석 참고.

-- ═══ 사전 조회 (적용 전, 읽기 전용) ═══════════════════════════════════════════
-- select column_name, data_type, is_nullable, column_default from information_schema.columns
--  where table_schema = 'public' and table_name = 'players' and column_name in ('week_exp', 'last_week_exp');
--   → week_exp 있음, last_week_exp 없음
-- select table_name, column_default from information_schema.columns
--  where table_schema = 'public' and column_name = 'team_id' and column_default is not null;
--   → agent_* 테이블에 'ud2'::text
-- select count(*) filter (where coalesce(week_exp, 0) <> 0) from public.players;

begin;

-- ═══ 1. 지난주 EXP 보관 ══════════════════════════════════════════════════════
alter table public.players
    add column if not exists last_week_exp integer not null default 0;

-- 점수 가드에 last_week_exp 추가 (V55 정의 + 한 줄)
create or replace function public.players_guard_score_columns_fn()
returns trigger
language plpgsql
set search_path = public
as $$
begin
    if new.exp           is distinct from old.exp
       or new.level         is distinct from old.level
       or new.month_exp     is distinct from old.month_exp
       or new.week_exp      is distinct from old.week_exp
       or new.last_week_exp is distinct from old.last_week_exp
       or new.attend_last   is distinct from old.attend_last
       or new.attend_streak is distinct from old.attend_streak
       or new.icons         is distinct from old.icons
       or new.total_done    is distinct from old.total_done
       or new.urgent_done   is distinct from old.urgent_done
       or new.on_time_done  is distinct from old.on_time_done
    then
        -- 점수 RPC 가 트랜잭션 로컬로 켜는 우회 플래그 (V44 패턴)
        if coalesce(current_setting('app.score_write_bypass', true), '') = 'on' then
            return new;
        end if;
        -- service_role(서버 API)·JWT 없는 컨텍스트(크론·마이그레이션)는 허용
        if coalesce(auth.role(), 'none') in ('service_role', 'none') then
            return new;
        end if;
        raise exception '점수·출석 컬럼은 점수 RPC 를 통해서만 변경할 수 있습니다'
            using errcode = 'insufficient_privilege';
    end if;
    return new;
end;
$$;

-- 초기화가 한 번도 돌지 않아 week_exp 가 누적값 — 한 번 0 으로 맞춘다 (JWT 없는 컨텍스트라 가드 통과)
update public.players
   set week_exp = 0
 where coalesce(week_exp, 0) <> 0;

-- ═══ 2. 팀별 주간 초기화 함수 ════════════════════════════════════════════════
create or replace function public.reset_team_week_exp(p_team_id text)
returns integer
language sql
security invoker
set search_path = public
as $$
    with updated as (
        update public.players
           set last_week_exp = coalesce(week_exp, 0),
               week_exp = 0
         where team_id = p_team_id
        returning 1
    )
    select count(*)::integer from updated
$$;

-- 생성 뒤 회수 (Supabase 기본 권한이 anon·authenticated 에 실행권을 준다)
revoke all on function public.reset_team_week_exp(text) from public, anon, authenticated;
grant execute on function public.reset_team_week_exp(text) to service_role;

-- ═══ 3. players.email 변경 차단 (V64 정의 + email 검사) ═══════════════════════
create or replace function public.guard_player_foreign_profile_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    if coalesce(current_setting('app.player_sync_bypass', true), '') = 'on' then
        return new;
    end if;

    -- service_role(서버 API)·JWT 없는 컨텍스트(크론·마이그레이션)는 허용
    if coalesce(auth.role(), 'none') in ('service_role', 'none') then
        return new;
    end if;

    -- email 은 전역 프로필·멤버십 동기화 키 — 팀 관리자도 바꿀 수 없다 (V87)
    if lower(coalesce(new.email, '')) is distinct from lower(coalesce(old.email, '')) then
        raise exception '이메일은 변경할 수 없습니다'
            using errcode = 'insufficient_privilege';
    end if;

    if lower(coalesce(old.email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')) then
        return new;
    end if;

    if new.name is distinct from old.name
       or new.avatar_url is distinct from old.avatar_url
       or new.bio is distinct from old.bio
       or new.job_role is distinct from old.job_role then
        raise exception '다른 팀원의 이름·아바타·소개는 변경할 수 없습니다'
            using errcode = 'insufficient_privilege';
    end if;
    return new;
end;
$$;

revoke all on function public.guard_player_foreign_profile_fields()
from public, anon, authenticated;

-- ═══ 4. agent 테이블 team_id 기본값 제거 ═════════════════════════════════════
alter table if exists public.agent_suggestions alter column team_id drop default;
alter table if exists public.agent_notification_deliveries alter column team_id drop default;
alter table if exists public.agent_member_webhooks alter column team_id drop default;
alter table if exists public.agent_personal_reminders alter column team_id drop default;
alter table if exists public.agent_calendar_connections alter column team_id drop default;
alter table if exists public.agent_calendar_events alter column team_id drop default;
alter table if exists public.agent_member_notification_settings alter column team_id drop default;
alter table if exists public.agent_team_calendar_settings alter column team_id drop default;
alter table if exists public.agent_member_calendar_settings alter column team_id drop default;
alter table if exists public.agent_accessibility_mission_snoozes alter column team_id drop default;

-- ═══ 적용 확인 (실패하면 전체 롤백) ═══════════════════════════════════════════
do $$
begin
    if not exists (
        select 1 from information_schema.columns
         where table_schema = 'public' and table_name = 'players' and column_name = 'last_week_exp'
    ) then
        raise exception 'V87 중단: players.last_week_exp 가 없다';
    end if;
    if has_function_privilege('authenticated', 'public.reset_team_week_exp(text)', 'execute')
       or has_function_privilege('anon', 'public.reset_team_week_exp(text)', 'execute') then
        raise exception 'V87 중단: reset_team_week_exp 를 anon·authenticated 가 실행할 수 있다';
    end if;
    if not has_function_privilege('service_role', 'public.reset_team_week_exp(text)', 'execute') then
        raise exception 'V87 중단: service_role 실행권이 없다';
    end if;
    if exists (
        select 1 from information_schema.columns
         where table_schema = 'public' and table_name like 'agent\_%'
           and column_name = 'team_id' and column_default is not null
    ) then
        raise exception 'V87 중단: agent 테이블 team_id 기본값이 남아 있다';
    end if;
end;
$$;

commit;

-- ═══ 확인 쿼리 (적용 후) ════════════════════════════════════════════════════
-- 위 사전 조회를 다시 실행 → last_week_exp 있음, agent_* 기본값 없음, week_exp 0 이 아닌 행 0
-- 화면: 본인 프로필 이름·아바타 수정, 업무 저장, 홈 출석이 그대로 되는지

-- ═══ 롤백 ═══════════════════════════════════════════════════════════════════
-- (앱을 먼저 되돌린 뒤 실행 — 앱이 last_week_exp·reset_team_week_exp 를 쓴다)
-- begin;
-- drop function if exists public.reset_team_week_exp(text);
-- -- players_guard_score_columns_fn · guard_player_foreign_profile_fields 는 V55·V64 정의를 다시 실행
-- alter table public.players drop column if exists last_week_exp;
-- -- agent_* team_id 기본값은 되살리지 않는다 (새 팀 데이터가 첫 팀에 쌓이는 원인)
-- commit;
-- week_exp 를 0 으로 맞춘 것은 되돌릴 수 없다 (적용 전 값이 필요하면 사전 조회 때 백업)
