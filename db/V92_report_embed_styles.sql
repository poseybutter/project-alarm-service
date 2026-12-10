-- V92: 주간 리포트 노션 임베드 꾸밈 (팀 관리자가 리포트 화면 모달에서 꾸민 내용)
--
-- 문제
--   팀장이 매주 리포트를 노션에 복사한 뒤 New·Update 배지, 굵게, 이모지를 손으로 붙인다.
--   임베드 화면(V91 토큰 주소)에 이 꾸밈을 저장해 두면 복사·편집 없이 노션에서 바로 볼 수 있다.
--
-- 변경
--   1. public.report_embed_styles — 팀 × 리포트 기간(period_start)마다 한 행
--      - styles (jsonb) 형식은 앱 서버가 저장 전에 검사한다
--          projects: { "<카테고리>|<프로젝트명>": { badge: "new"|"update", emoji, toggle } }
--          lines:    { "<업무 id>:<줄 해시>": { bold, emoji } }
--          sections: { "<칸 key>": { toggle } }
--      - 꾸밈은 노션 임베드에만 보인다. 업무 원본(tasks)과 앱 리포트 화면은 바꾸지 않는다
--      - 기간이 바뀌면 새 행이다. 지난 기간 꾸밈 불러오기는 앱이 지난 행을 읽어 복사한다
--   2. RLS 켜고 조회 정책만 둔다 — 팀 관리자가 자기 팀 행 조회 (V91 과 같음)
--      저장은 앱 서버가 팀 관리자 여부를 확인한 뒤 service role 로 한다 (브라우저 쓰기 권한 회수)
--   3. 모듈 가드는 걸지 않는다 — 임베드 페이지가 리포트 모듈을 확인한다 (V91 과 같음)
--
-- 적용 순서: 이 파일을 먼저 적용한 뒤 앱을 배포한다.
-- 롤백: drop table if exists public.report_embed_styles;   (다른 테이블·함수는 바꾸지 않는다)

-- ═══ 사전 조회 (적용 전, 읽기 전용) ═══════════════════════════════════════════
-- select to_regclass('public.report_embed_styles');   → null
-- select to_regclass('public.report_embed_tokens');   → 있음 (V91)
-- select to_regprocedure('public.app_admin_team_ids()');   → 있음 (V64)

begin;

-- ═══ 1. 꾸밈 테이블 ═══════════════════════════════════════════════════════════
create table if not exists public.report_embed_styles (
    team_id text not null references public.teams(id) on delete cascade,
    period_start date not null,
    styles jsonb not null default '{}'::jsonb,
    updated_by uuid references public.profiles(id) on delete set null,
    updated_at timestamptz not null default now(),
    primary key (team_id, period_start),
    check (jsonb_typeof(styles) = 'object'),
    -- 앱 검사(64KB)와 같은 상한 — 앱을 거치지 않은 쓰기도 막는다
    check (pg_column_size(styles) <= 65536)
);

comment on table public.report_embed_styles is
    '주간 리포트 노션 임베드 꾸밈 (팀 × 리포트 기간). 형식은 앱 서버가 검사한다';

-- ═══ 2. RLS — 팀 관리자 조회만 ════════════════════════════════════════════════
alter table public.report_embed_styles enable row level security;

revoke all on table public.report_embed_styles from public, anon, authenticated;
grant select on table public.report_embed_styles to authenticated;

drop policy if exists "report_embed_styles readable by team admins" on public.report_embed_styles;
create policy "report_embed_styles readable by team admins"
on public.report_embed_styles
for select
to authenticated
using (team_id in (select public.app_admin_team_ids()));

-- ═══ 3. 확인 ══════════════════════════════════════════════════════════════════
do $$
begin
    if has_table_privilege('anon', 'public.report_embed_styles', 'select') then
        raise exception 'V92 중단: anon 이 report_embed_styles 를 조회할 수 있다';
    end if;
    if has_table_privilege('authenticated', 'public.report_embed_styles', 'insert')
       or has_table_privilege('authenticated', 'public.report_embed_styles', 'update')
       or has_table_privilege('authenticated', 'public.report_embed_styles', 'delete') then
        raise exception 'V92 중단: authenticated 가 report_embed_styles 에 쓸 수 있다';
    end if;
end;
$$;

commit;

-- ═══ 적용 후 확인 (읽기 전용) ═════════════════════════════════════════════════
-- select policyname, cmd, roles from pg_policies where tablename = 'report_embed_styles';   → select 1개
-- select grantee, privilege_type from information_schema.role_table_grants
--  where table_name = 'report_embed_styles' and grantee in ('anon', 'authenticated');   → authenticated SELECT 만
