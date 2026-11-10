-- V80: 업무·리포트 모듈을 DB 에서도 지킨다
--
-- 문제
--   화면은 업무(tasks)·리포트(report) 모듈이 꺼지면 해당 화면을 숨기지만(ModuleGuard·하단 메뉴),
--   DB 는 막지 않아 모듈이 꺼진 팀의 팀원도 브라우저(anon key + 세션)로 업무·리포트 데이터를 직접 다룰 수 있다.
--   업무 상태 변경 RPC(set_task_status)도 SECURITY DEFINER 라 RLS 를 거치지 않는다.
--
-- 변경 (판정은 V78 app_team_module_enabled — 화면·RLS 와 같은 규칙)
--   1. RESTRICTIVE 가드 *_module_guard (기존 팀원·작성자 정책과 AND — V55 권한은 그대로)
--      - tasks: tasks
--      - report: briefings, briefing_tasks, assignments
--      projects 는 업무·관리·홈·퀘스트가 함께 쓰는 공통 데이터라 대상에서 뺀다.
--   2. set_task_status: 업무 모듈이 꺼진 팀은 거부 (insufficient_privilege). 본문은 V79 정의에 V80 블록만 넣은 것.
--   업무를 끄면 리포트의 주간 업무 집계·에이전트 브리핑·팀 캘린더 동기화·시즌 특별상에서도 업무가 빠진다
--   (service_role 경로는 앱 코드가 같은 규칙으로 거른다 — src/features/team-context/server/teamModules.ts).
--
-- 운영 사전 조회 (2026-11-10): 네 테이블은 V55 계열 PERMISSIVE 정책 4개씩만 있고 RESTRICTIVE 없음,
--   set_task_status 운영 정의는 V79 와 같음 (CRLF 기준 길이·md5 일치), 업무·리포트 모듈이 꺼진 팀 없음.
-- 전제: V78(app_team_module_enabled), V79(set_task_status) 적용 완료.
-- 적용 순서: 이 파일을 먼저 적용한 뒤 앱을 배포한다 (반대로 해도 깨지지는 않지만 그 사이 DB 가 열려 있다).
-- 권한: create or replace 는 기존 실행 권한을 유지한다.
-- 롤백: 하단 "롤백" 주석 참고.

begin;

-- ═══ 1. RESTRICTIVE 가드 ══════════════════════════════════════════════════════
do $$
declare
    g record;
begin
    for g in
        select * from (values
            ('tasks', 'tasks'),
            ('briefings', 'report'),
            ('briefing_tasks', 'report'),
            ('assignments', 'report')
        ) as v(tbl, module)
    loop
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

-- ═══ 2. set_task_status — 업무 모듈 확인 ═══════════════════════════════════════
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

    -- V80: 업무 모듈이 꺼진 팀은 업무 상태를 바꾸지 않는다 (db/V80 RLS 가드와 같은 판정)
    if not public.app_team_module_enabled(v_task.team_id, 'tasks') then
        raise exception 'tasks module disabled' using errcode = 'insufficient_privilege';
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

commit;

-- ═══ 확인 쿼리 (적용 후, 결과 표 하나) ════════════════════════════════════════
-- select '1_가드' as 구분, tablename as 대상, permissive || ' / ' || cmd as 내용
--   from pg_policies
--  where schemaname = 'public' and policyname like '%\_module\_guard'
--    and tablename in ('tasks', 'briefings', 'briefing_tasks', 'assignments')
-- union all
-- select '2_함수', p.proname,
--        (p.prosrc like '%''tasks''%' and p.prosrc like '%''gamification''%')::text
--   from pg_proc p
--  where p.pronamespace = 'public'::regnamespace and p.proname = 'set_task_status'
-- order by 1, 2;
--   → 1_가드 4행 모두 RESTRICTIVE / ALL, 2_함수 true

-- ═══ 롤백 ═══════════════════════════════════════════════════════════════════
-- drop policy if exists tasks_module_guard on public.tasks;
-- drop policy if exists briefings_module_guard on public.briefings;
-- drop policy if exists briefing_tasks_module_guard on public.briefing_tasks;
-- drop policy if exists assignments_module_guard on public.assignments;
-- set_task_status 는 db/V79_score_rpc_module_check.sql 의 정의를 다시 실행한다.
