-- V79: 점수 RPC 에 게이미피케이션 모듈 확인 추가
--
-- 문제
--   set_task_status·set_quest_done·attendance_check 는 SECURITY DEFINER 라 V78 RLS 모듈 가드를 거치지 않는다.
--   그래서 게이미피케이션 모듈이 꺼진 팀에서도 퀘스트 완료·출석 체크가 API 로 되고 EXP 가 쌓이며,
--   업무를 완료할 때마다 EXP·완료 수·활동 기록이 쌓인다.
--
-- 변경 (판정은 V78 app_team_module_enabled — 화면·RLS 와 같은 규칙)
--   - set_quest_done   : 모듈이 꺼진 팀은 거부 (insufficient_privilege). 퀘스트 자체가 게이미피케이션 데이터
--   - attendance_check : 모듈이 꺼진 팀은 {success:false, message} 로 거부 (기존 응답 형식 그대로)
--   - set_task_status  : 업무 관리는 별개 기능이라 상태는 바꾸고, 점수만 건너뛴다 → {changed:true, scored:false}
--   나머지 본문은 V68 과 같다 (아래 정의는 V68 정의에 V79 블록만 넣은 것).
--
-- 운영 사전 조회 (2026-11-10): 세 함수의 운영 정의가 V68 과 같음을 확인
--   (줄바꿈만 CRLF 로 적용돼 있었고, CRLF 기준 길이·md5 가 일치).
-- 전제: V68(app_my_player_id 기준 본인 판정), V78(app_team_module_enabled) 적용 완료.
-- 적용 순서: 앱 배포와 무관 (앱 변경 없음 — 화면은 이미 오류·scored:false 응답을 처리한다).
-- 권한: create or replace 는 기존 실행 권한을 유지한다 (V55·V68 의 grant/revoke 그대로).
-- 롤백: 하단 "롤백" 주석 참고.

begin;

create or replace function public.set_task_status(p_task_id bigint, p_status text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
    v_me      text;
    v_task    public.tasks%rowtype;
    v_prev    text;
    v_sign    int := 0;
    v_amount  int;
    v_urgent  boolean;
    v_on_time boolean;
    v_player  public.players%rowtype;
    v_exp     jsonb;
begin
    if p_status is null or p_status not in
        ('완료', '진행중', '대기', '시작 전', '지연/보류', '이슈 및 대기')
    then
        raise exception 'invalid status: %', p_status using errcode = 'check_violation';
    end if;

    select * into v_task from public.tasks where id = p_task_id;
    if not found then
        raise exception 'task % not found', p_task_id using errcode = 'no_data_found';
    end if;

    -- 권한: 그 팀에서의 본인 업무 또는 그 팀의 관리자
    -- V68: 활성 멤버십 기준 본인 판정 (players.status 는 보지 않음)
    select name into v_me from public.players
        where id = public.app_my_player_id(v_task.team_id);
    if not (public.app_is_team_admin(v_task.team_id)
            or (v_me is not null and v_task.member = v_me)) then
        raise exception 'forbidden' using errcode = 'insufficient_privilege';
    end if;

    v_prev := v_task.status;
    if v_prev is not distinct from p_status then
        return jsonb_build_object('changed', false);
    end if;
    update public.tasks set status = p_status where id = p_task_id;

    -- V79: 게이미피케이션 모듈이 꺼진 팀은 상태만 바꾸고 점수(EXP·완료 수·정시 여부·활동 기록)는 건드리지 않는다
    if not public.app_team_module_enabled(v_task.team_id, 'gamification') then
        return jsonb_build_object('changed', true, 'scored', false);
    end if;

    -- 점수 영향: 완료 진입(+) / 완료 이탈(-) 만 의미 있음
    if    p_status = '완료' and v_prev   <> '완료' then v_sign := 1;
    elsif v_prev   = '완료' and p_status <> '완료' then v_sign := -1;
    else  return jsonb_build_object('changed', true, 'scored', false);
    end if;

    -- ★ 서버가 직접 도출 — 클라 입력 신뢰 안 함
    v_urgent  := v_task.priority = '긴급';
    v_amount  := case when v_urgent then 100 else 50 end;

    if v_sign = 1 then
        -- 완료 진입: 현재 시점 기준 정시 여부를 계산하고 tasks 에 보존
        v_on_time := v_task.end_date is not null
                     and v_task.end_date >= (now() at time zone 'Asia/Seoul')::date;
        update public.tasks set was_on_time = v_on_time where id = p_task_id;
    else
        -- 완료 해제: 완료 시점에 저장한 값으로 되돌려야 카운터가 정확하다.
        -- V55 이전에 완료된 업무는 was_on_time 이 NULL 이므로 현재 시점으로 재계산한다.
        if v_task.was_on_time is not null then
            v_on_time := v_task.was_on_time;
        else
            v_on_time := v_task.end_date is not null
                         and v_task.end_date >= (now() at time zone 'Asia/Seoul')::date;
        end if;
        update public.tasks set was_on_time = null where id = p_task_id;
    end if;

    select * into v_player from public.players
        where team_id = v_task.team_id and name = v_task.member for update;
    if not found then
        return jsonb_build_object('changed', true, 'scored', false);
    end if;

    -- 점수 가드 우회 (이 트랜잭션 안에서만)
    perform set_config('app.score_write_bypass', 'on', true);

    update public.players set
        total_done   = greatest(0, total_done   + v_sign),
        urgent_done  = greatest(0, urgent_done  + (case when v_urgent  then v_sign else 0 end)),
        on_time_done = greatest(0, on_time_done + (case when v_on_time then v_sign else 0 end))
    where id = v_player.id;

    v_exp := public._apply_exp(v_player.id, v_sign * v_amount);
    perform public._bump_activity(v_task.member, v_task.team_id, v_sign);

    return jsonb_build_object('changed', true, 'scored', true,
                              'amount', v_amount, 'sign', v_sign) || v_exp;
end; $function$;

create or replace function public.set_quest_done(p_quest_id bigint, p_done boolean)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
    v_me     text;
    v_quest  public.quests%rowtype;
    v_prev_done boolean;
    v_sign   int;
    v_player public.players%rowtype;
    v_exp    jsonb;
begin
    select * into v_quest from public.quests where id = p_quest_id;
    if not found then
        raise exception 'quest % not found', p_quest_id using errcode = 'no_data_found';
    end if;

    -- V79: 퀘스트는 게이미피케이션 데이터 — 모듈이 꺼진 팀은 완료·되돌리기 모두 거부한다
    if not public.app_team_module_enabled(v_quest.team_id, 'gamification') then
        raise exception 'gamification module disabled' using errcode = 'insufficient_privilege';
    end if;

    -- V68: 활성 멤버십 기준 본인 판정 (players.status 는 보지 않음)
    select name into v_me from public.players
        where id = public.app_my_player_id(v_quest.team_id);
    if not (public.app_is_team_admin(v_quest.team_id)
            or (v_me is not null and v_quest.member = v_me)) then
        raise exception 'forbidden' using errcode = 'insufficient_privilege';
    end if;

    v_prev_done := v_quest.status = '완료';
    if v_prev_done = p_done then
        return jsonb_build_object('changed', false);
    end if;

    update public.quests set status = case when p_done then '완료' else '대기' end
        where id = p_quest_id;

    v_sign := case when p_done then 1 else -1 end;

    select * into v_player from public.players
        where team_id = v_quest.team_id and name = v_quest.member for update;
    if not found then
        return jsonb_build_object('changed', true, 'scored', false);
    end if;

    perform set_config('app.score_write_bypass', 'on', true);

    v_exp := public._apply_exp(v_player.id, v_sign * 10);   -- QUEST = 10
    perform public._bump_activity(v_quest.member, v_quest.team_id, v_sign);

    return jsonb_build_object('changed', true, 'scored', true,
                              'amount', 10, 'sign', v_sign) || v_exp;
end; $function$;

create or replace function public.attendance_check(p_team_id text default null)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
    v_email      text;
    v_player     record;
    v_today      date := (current_timestamp at time zone 'Asia/Seoul')::date;
    v_yesterday  date := (current_timestamp at time zone 'Asia/Seoul')::date - 1;
    v_new_streak int;
    v_new_exp    int;
    v_old_level  int;
    v_new_level  int;
    v_level_up   bool := false;
begin
    v_email := auth.jwt() ->> 'email';
    if v_email is null then
        return json_build_object('success', false, 'message', '인증 정보가 없습니다.');
    end if;

    -- V68: 활성 멤버십 기준 본인 판정. 팀 미지정이면 기본 소속 팀
    select * into v_player
    from public.players
    where id = public.app_my_player_id(p_team_id);

    if not found then
        return json_build_object('success', false, 'message', '플레이어 정보를 찾을 수 없습니다.');
    end if;

    -- V79: 게이미피케이션 모듈이 꺼진 팀은 출석·EXP 를 쌓지 않는다 (응답 형식은 그대로)
    if not public.app_team_module_enabled(v_player.team_id, 'gamification') then
        return json_build_object('success', false, 'message', '이 팀은 출석 기능을 쓰지 않아요.');
    end if;

    if v_player.attend_last::date = v_today then
        return json_build_object(
            'success', false,
            'message', '오늘은 이미 출석했어요.',
            'streak',  v_player.attend_streak,
            'exp',     0,
            'levelUp', false
        );
    end if;

    if v_player.attend_last::date = v_yesterday then
        v_new_streak := coalesce(v_player.attend_streak, 0) + 1;
    else
        v_new_streak := 1;
    end if;

    v_new_exp   := coalesce(v_player.exp, 0) + 20;
    v_old_level := coalesce(v_player.level, 1);
    v_new_level := private.calc_level(v_new_exp);
    v_level_up  := v_new_level > v_old_level;

    perform set_config('app.score_write_bypass', 'on', true);

    update public.players
    set
        exp           = v_new_exp,
        month_exp     = coalesce(month_exp, 0) + 20,
        week_exp      = coalesce(week_exp,  0) + 20,
        level         = v_new_level,
        attend_last   = v_today,
        attend_streak = v_new_streak
    where id = v_player.id;

    insert into public.attendance (team_id, member, date, activity_count)
    values (v_player.team_id, v_player.name, v_today, 1)
    on conflict (team_id, member, date)
    do update set activity_count = public.attendance.activity_count + 1;

    if v_level_up then
        return json_build_object(
            'success',   true,
            'streak',    v_new_streak,
            'exp',       20,
            'levelUp',   true,
            'newLevel',  v_new_level,
            'levelName', private.level_name(v_new_level)
        );
    else
        return json_build_object(
            'success', true,
            'streak',  v_new_streak,
            'exp',     20,
            'levelUp', false
        );
    end if;

exception
    when undefined_function or insufficient_privilege then
        raise;  -- 구조적 오류는 숨기지 않고 호출자에게 전파한다.
    when others then
        raise log 'attendance_check failed: % (%)', sqlerrm, sqlstate;
        -- V68: 원인 추적용 sqlstate 를 함께 돌려준다 (메시지 원문은 로그에만)
        return json_build_object('success', false, 'message', '출석 처리 중 오류가 발생했습니다. (' || sqlstate || ')');
end;
$$;

commit;

-- ═══ 확인 쿼리 (적용 후) ════════════════════════════════════════════
-- 1) 세 함수에 모듈 확인이 들어갔는지 — 3행 모두 true
-- select p.proname, p.prosrc like '%app_team_module_enabled%' as module_check
--   from pg_proc p
--  where p.pronamespace = 'public'::regnamespace
--    and p.proname in ('set_task_status', 'set_quest_done', 'attendance_check')
--  order by p.proname;
--
-- 2) 실행 권한이 그대로인지 — authenticated 만 EXECUTE (anon·public 없음)
-- select routine_name, grantee, privilege_type
--   from information_schema.routine_privileges
--  where routine_schema = 'public'
--    and routine_name in ('set_task_status', 'set_quest_done', 'attendance_check')
--  order by routine_name, grantee;

-- ═══ 롤백 ═══════════════════════════════════════════════════════════
-- db/V68_membership_identity_basis.sql 의 set_task_status·set_quest_done·attendance_check 정의를 다시 실행한다.
