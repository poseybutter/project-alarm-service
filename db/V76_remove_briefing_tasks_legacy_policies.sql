-- V76: briefing_tasks 의 팀 고정 레거시 정책 제거
--
-- 문제
--   운영에 저장소 밖에서 만든 정책이 남아 있다. V74 삭제 대상에도 없었다.
--     - "briefing_tasks read team"  (SELECT)
--     - "briefing_tasks write team" (ALL)
--   둘 다 team_id = 'ud2' 만 검사하고 허용 정책은 OR 로 묶인다. 그래서 로그인 사용자는
--   소속·역할과 무관하게 해당 행을 읽고 추가·수정·삭제할 수 있다.
--
-- 변경
--   두 정책을 지운다. V55 의 팀 범위 정책이 운영에 있는지 먼저 확인하고, 하나라도 없으면 중단한다.
--
-- 영향
--   ud2 팀도 다른 팀과 같은 규칙을 따른다. 쓰기는 viewer 를 뺀 팀원이면서
--   팀 관리자이거나 편집 시간(목요일 18시 전, KST)이어야 한다.
--
-- 범위 밖: "audit_logs insert own". 본인 이메일로만 추가할 수 있어 팀 격리와 무관하다.
--
-- 롤백 (팀 격리가 다시 무력화된다):
--   create policy "briefing_tasks read team" on public.briefing_tasks
--     for select to authenticated using (team_id = 'ud2');
--   create policy "briefing_tasks write team" on public.briefing_tasks
--     for all to authenticated using (team_id = 'ud2') with check (team_id = 'ud2');

begin;

-- ── 1. 팀 범위 정책 존재 확인 ──────────────────────────────────────────
do $$
declare
    v_missing text;
begin
    select string_agg(required.policy_name, ', ')
      into v_missing
      from (values
        ('briefing tasks readable by active team members'),
        ('briefing tasks writable by non-viewer team members'),
        ('briefing tasks updatable by non-viewer team members'),
        ('briefing tasks deletable by non-viewer team members')
      ) as required(policy_name)
     where not exists (
        select 1
          from pg_policies policy
         where policy.schemaname = 'public'
           and policy.tablename = 'briefing_tasks'
           and policy.policyname = required.policy_name
     );

    if v_missing is not null then
        raise exception 'V76 중단: 팀 범위 정책 없음: %', v_missing;
    end if;
end;
$$;

-- ── 2. 레거시 정책 제거 ────────────────────────────────────────────────
drop policy if exists "briefing_tasks read team" on public.briefing_tasks;
drop policy if exists "briefing_tasks write team" on public.briefing_tasks;

commit;

-- ═══ 적용 후 확인 (수동) ═══════════════════════════════════════════════
-- 4행이 나와야 하고, 모두 'briefing tasks ...' 정책이어야 한다
-- select policyname, cmd from pg_policies
--  where schemaname = 'public' and tablename = 'briefing_tasks'
--  order by policyname;
