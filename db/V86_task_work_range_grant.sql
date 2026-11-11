-- V86: 작업 범위 함수 실행 권한 복구 — V84 이후 업무 추가·날짜 수정 저장 실패
--
-- 문제
--   V84 가 task_ymd·task_work_range_bound 실행권을 public·anon·authenticated 에서 회수했다.
--   STORED 생성 컬럼(work_start·work_end)의 식은 쓰는 사용자 권한으로 실행되므로, 로그인 사용자가 업무를 추가하거나
--   날짜·세부 업무를 바꿔 저장하면 "permission denied for function task_work_range_bound" 로 실패한다.
--   (일회용 DB 검증을 superuser 로만 해 놓쳤다. authenticated 로 재현: insert·날짜 update 실패, 공수만 update 는 성공)
--
-- 변경
--   세 함수 실행권을 authenticated·service_role 에 준다. 날짜·jsonb 만 계산하는 IMMUTABLE 순수 함수라 테이블을 읽지 않는다.
--   anon 은 tasks 를 쓰지 않으므로 주지 않는다.
--
-- 적용 순서: 즉시 (앱 변경 없음).
-- 롤백: 하단 "롤백" 주석 (롤백하면 저장 실패가 다시 생긴다).

-- ═══ 사전 조회 (적용 전, 읽기 전용) ═══════════════════════════════════════════
-- select p.oid::regprocedure as fn, has_function_privilege('authenticated', p.oid, 'execute') as authenticated_can_execute
--   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'public' and p.proname in ('task_ymd', 'task_work_range_bound');
--   → 적용 전: 모두 false

begin;

grant execute on function public.task_ymd(text) to authenticated, service_role;
grant execute on function public.task_work_range_bound(date, date, jsonb, boolean) to authenticated, service_role;
grant execute on function public.task_work_range_bound(text, text, jsonb, boolean) to authenticated, service_role;

do $$
begin
    if not has_function_privilege('authenticated', 'public.task_work_range_bound(date, date, jsonb, boolean)', 'execute')
       or not has_function_privilege('authenticated', 'public.task_work_range_bound(text, text, jsonb, boolean)', 'execute')
       or not has_function_privilege('authenticated', 'public.task_ymd(text)', 'execute') then
        raise exception 'V86 중단: authenticated 실행권이 없다';
    end if;
end;
$$;

commit;

-- ═══ 확인 쿼리 (적용 후) ════════════════════════════════════════════════════
-- 위 사전 조회를 다시 실행 → 모두 true. 화면에서 업무 추가·날짜 수정 저장 확인

-- ═══ 롤백 ═══════════════════════════════════════════════════════════════════
-- revoke execute on function public.task_ymd(text) from authenticated, service_role;
-- revoke execute on function public.task_work_range_bound(date, date, jsonb, boolean) from authenticated, service_role;
-- revoke execute on function public.task_work_range_bound(text, text, jsonb, boolean) from authenticated, service_role;
