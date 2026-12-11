-- V95: 주간 리포트 노션 임베드 — 끝난 기간은 저장본(스냅숏)으로 고정
--
-- 문제
--   주별 링크(V94)는 열 때마다 그 주 업무의 지금 상태를 읽는다.
--   지난주 업무를 이번 주에 「완료」로 바꾸면 지난주 회의록 노션 페이지의 임베드도 「완료」로 바뀐다.
--   팀은 회의록을 주마다 남기므로, 끝난 주는 그 주 모습 그대로 남아야 한다.
--   업무 상태 변경 이력은 남지 않아서, 지난 상태를 나중에 다시 계산할 수 없다 — 끝날 때 저장해야 한다.
--
-- 변경
--   1. public.report_embed_snapshots — 팀 × 리포트 기간(period_start)마다 한 행
--      - tasks (jsonb 배열): 그 기간 임베드 업무 카드 (앱의 BriefTask 열만 — 공수·캘린더 연동 열은 담지 않는다)
--      - 앱 서버가 매일 00:05(KST) 크론으로 "가장 최근에 끝난 기간"을 없을 때만 저장한다 (회의날 다음 날 고정)
--      - 팀 관리자는 「지금 상태로 다시 저장」으로 덮어쓸 수 있다 (앱 서버, 감사 로그)
--      - 끝난 기간에 저장본이 있으면 임베드·편집기는 저장본을, 진행 중인 기간은 지금처럼 최신 업무를 보여 준다
--   2. RLS 켜고 조회 정책만 둔다 — 팀 관리자가 자기 팀 행 조회 (V91·V92 와 같음)
--      쓰기는 앱 서버가 권한을 확인한 뒤 service role 로 한다 (브라우저 쓰기 권한 회수)
--
-- 적용 순서: 이 파일을 먼저 적용한 뒤 앱을 배포한다. (앱만 먼저 배포하면 저장본 조회·저장이 실패해 지금처럼 최신 업무를 보여 준다)
-- 롤백: drop table if exists public.report_embed_snapshots;   (다른 테이블·함수는 바꾸지 않는다)

-- ═══ 사전 조회 (적용 전, 읽기 전용) ═══════════════════════════════════════════
-- select to_regclass('public.report_embed_snapshots');   → null
-- select to_regprocedure('public.app_admin_team_ids()');   → 있음 (V64)

begin;

-- ═══ 1. 저장본 테이블 ═════════════════════════════════════════════════════════
create table if not exists public.report_embed_snapshots (
    team_id text not null references public.teams(id) on delete cascade,
    period_start date not null,
    period_end date not null,
    tasks jsonb not null default '[]'::jsonb,
    -- 크론 저장은 null, 「다시 저장」은 그 관리자
    taken_by uuid references public.profiles(id) on delete set null,
    taken_at timestamptz not null default now(),
    primary key (team_id, period_start),
    check (period_start <= period_end and period_end - period_start <= 14),
    check (jsonb_typeof(tasks) = 'array'),
    -- 한 주 업무 카드 상한 (앱 검사와 같은 2MB) — 앱을 거치지 않은 쓰기도 막는다
    check (pg_column_size(tasks) <= 2097152)
);

comment on table public.report_embed_snapshots is
    '주간 리포트 노션 임베드 저장본 (팀 × 끝난 리포트 기간). 끝난 기간은 이 업무 카드를 보여 준다';

-- ═══ 2. RLS — 팀 관리자 조회만 ════════════════════════════════════════════════
alter table public.report_embed_snapshots enable row level security;

revoke all on table public.report_embed_snapshots from public, anon, authenticated;
grant select on table public.report_embed_snapshots to authenticated;

drop policy if exists "report_embed_snapshots readable by team admins" on public.report_embed_snapshots;
create policy "report_embed_snapshots readable by team admins"
on public.report_embed_snapshots
for select
to authenticated
using (team_id in (select public.app_admin_team_ids()));

-- ═══ 3. 확인 ══════════════════════════════════════════════════════════════════
do $$
begin
    if has_table_privilege('anon', 'public.report_embed_snapshots', 'select') then
        raise exception 'V95 중단: anon 이 report_embed_snapshots 를 조회할 수 있다';
    end if;
    if has_table_privilege('authenticated', 'public.report_embed_snapshots', 'insert')
       or has_table_privilege('authenticated', 'public.report_embed_snapshots', 'update')
       or has_table_privilege('authenticated', 'public.report_embed_snapshots', 'delete') then
        raise exception 'V95 중단: authenticated 가 report_embed_snapshots 에 쓸 수 있다';
    end if;
end;
$$;

commit;

-- ═══ 적용 후 확인 (읽기 전용) ═════════════════════════════════════════════════
-- select to_regclass('public.report_embed_snapshots');   → report_embed_snapshots
-- select policyname, cmd, roles from pg_policies where tablename = 'report_embed_snapshots';   → select 1개 ({authenticated})
-- select grantee, privilege_type from information_schema.role_table_grants
--  where table_name = 'report_embed_snapshots' and grantee in ('anon', 'authenticated');   → authenticated SELECT 만
