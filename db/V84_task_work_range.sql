-- V84: 업무의 실제 작업 범위(work_start·work_end) — 업무 기간 + 세부 업무 작업 기간
--
-- 문제
--   주간 공수(프로필 "이번 주 팀원별 공수")는 응답 상한(1000행)을 피하려고 서버에서 업무 기간(start_date·end_date)으로
--   이번 주 후보를 거른다. 업무 기간은 다른 주인데 세부 업무 작업 기간만 이번 주인 업무는 후보에서 빠져 공수가 0으로 보였다.
--   세부 업무 작업 기간은 content_items(jsonb) 안에 있어 PostgREST 필터로 범위를 비교할 수 없다.
--
-- 변경
--   1. public.task_work_range_bound(start, end, content_items, is_end) — 공수 귀속 규칙과 같은 범위
--      (docs/adr/공수-날짜-귀속-규칙.md): 작업 기간이 있는 세부 업무는 그 기간, 없는 항목·세부 업무가 없는 업무는 업무 기간.
--      각 구간은 한쪽 날짜만 있으면 그 날 하루, 시작>끝이면 뒤집어 본다. 전체의 가장 이른 시작 / 가장 늦은 끝.
--      잘못된 날짜 문자열은 무시한다.
--   2. tasks.work_start·work_end — 위 함수를 쓰는 STORED 생성 컬럼. 추가 시 기존 행도 계산되고 트리거는 돌지 않는다.
--      BEFORE 트리거(tasks_sync_content_items 등)가 content_items 를 바꾼 뒤에 계산된다.
--   3. (team_id, work_start, work_end) 인덱스
--   start_date·end_date 가 date 든 text 든 동작하도록 두 시그니처를 만든다 (기준 스키마가 저장소에 없음).
--
-- 적용 순서: **이 파일을 먼저 적용한 뒤 앱을 배포한다.** 앱이 work_start·work_end 로 조회하므로 먼저 배포하면
--   주간 공수 조회가 실패한다 (빈 목록).
-- 잠금: 생성 컬럼 추가는 tasks 를 다시 쓴다 (ACCESS EXCLUSIVE, 행 수에 비례 — 수천 행이면 순간).
-- 롤백: 하단 "롤백" 주석 참고.

-- ═══ 사전 조회 (적용 전, 읽기 전용) ═══════════════════════════════════════════
-- select column_name, data_type from information_schema.columns
--  where table_schema = 'public' and table_name = 'tasks'
--    and column_name in ('start_date', 'end_date', 'content_items', 'work_start', 'work_end');
--   → start_date·end_date (date 또는 text), content_items jsonb, work_* 없음
-- select count(*) from public.tasks;

begin;

-- ═══ 1. 범위 함수 ═════════════════════════════════════════════════════════════
-- 'YYYY-MM-DD' 만 날짜로 본다 (그 밖의 값은 null) — ISO 형식 해석은 DateStyle 과 무관해 IMMUTABLE 로 둘 수 있다
create or replace function public.task_ymd(p_value text)
returns date
language sql
immutable
parallel safe
set search_path = public
as $$
    select case when p_value ~ '^\d{4}-\d{2}-\d{2}$' then p_value::date end
$$;

create or replace function public.task_work_range_bound(
    p_start date,
    p_end date,
    p_items jsonb,
    p_is_end boolean
)
returns date
language sql
immutable
parallel safe
set search_path = public
as $$
    with task_range as (
        select coalesce(p_start, p_end) as s, coalesce(p_end, p_start) as e
    ),
    items as (
        select public.task_ymd(elem->>'start_date') as s, public.task_ymd(elem->>'end_date') as e
          from jsonb_array_elements(
                   case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end
               ) elem
    ),
    segments as (
        -- 세부 업무가 없으면 업무 기간
        select s, e from task_range
         where not exists (select 1 from items)
        union all
        -- 작업 기간이 있는 세부 업무는 그 기간 (한쪽만 있으면 그 날)
        select coalesce(s, e), coalesce(e, s) from items
         where s is not null or e is not null
        union all
        -- 작업 기간이 없는 세부 업무가 하나라도 있으면 업무 기간
        select s, e from task_range
         where exists (select 1 from items where s is null and e is null)
    )
    select case when p_is_end then max(greatest(s, e)) else min(least(s, e)) end
      from segments
     where s is not null and e is not null
$$;

create or replace function public.task_work_range_bound(
    p_start text,
    p_end text,
    p_items jsonb,
    p_is_end boolean
)
returns date
language sql
immutable
parallel safe
set search_path = public
as $$
    select public.task_work_range_bound(public.task_ymd(p_start), public.task_ymd(p_end), p_items, p_is_end)
$$;

revoke all on function public.task_ymd(text) from public, anon, authenticated;
revoke all on function public.task_work_range_bound(date, date, jsonb, boolean) from public, anon, authenticated;
revoke all on function public.task_work_range_bound(text, text, jsonb, boolean) from public, anon, authenticated;

-- ═══ 2. 생성 컬럼 ═════════════════════════════════════════════════════════════
alter table public.tasks
    add column if not exists work_start date
        generated always as (public.task_work_range_bound(start_date, end_date, content_items, false)) stored,
    add column if not exists work_end date
        generated always as (public.task_work_range_bound(start_date, end_date, content_items, true)) stored;

create index if not exists tasks_team_work_range_idx on public.tasks (team_id, work_start, work_end);

-- ═══ 3. 확인 ══════════════════════════════════════════════════════════════════
do $$
declare
    v_bad bigint;
begin
    -- 업무 기간이 있는 업무는 범위가 비면 안 된다
    select count(*) into v_bad
      from public.tasks
     where (start_date is not null or end_date is not null)
       and (work_start is null or work_end is null);
    if v_bad > 0 then
        raise exception 'V84 중단: 업무 기간이 있는데 작업 범위가 빈 업무 %건', v_bad;
    end if;
end;
$$;

commit;

-- ═══ 확인 쿼리 (적용 후) ════════════════════════════════════════════════════
-- select id, start_date, end_date, work_start, work_end from public.tasks
--  where work_start is distinct from least(start_date, end_date) or work_end is distinct from greatest(start_date, end_date)
--  order by id desc limit 20;
--   → 세부 업무 작업 기간이 업무 기간 밖에 있는 업무만 나온다 (범위가 넓어진 업무)

-- ═══ 롤백 ═══════════════════════════════════════════════════════════════════
-- 앱을 먼저 이전 버전으로 되돌린 뒤 실행한다 (새 앱은 work_start·work_end 로 조회한다).
-- drop index if exists public.tasks_team_work_range_idx;
-- alter table public.tasks drop column if exists work_end, drop column if exists work_start;
-- drop function if exists public.task_work_range_bound(text, text, jsonb, boolean);
-- drop function if exists public.task_work_range_bound(date, date, jsonb, boolean);
-- drop function if exists public.task_ymd(text);
