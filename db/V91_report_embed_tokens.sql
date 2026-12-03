-- V91: 주간 리포트 임베드 토큰 (노션 embed 용 읽기 전용 페이지)
--
-- 문제
--   노션 페이지 안에서 팀 주간 리포트 업무 카드를 보고 싶다.
--   앱 화면은 로그인과 iframe 차단(frame-ancestors 'none') 때문에 노션에 넣을 수 없다.
--
-- 변경
--   1. public.report_embed_tokens — 팀별 임베드 토큰. 원문은 저장하지 않고 SHA-256 해시(hex 64자)만 둔다
--      - 팀당 활성(revoked_at is null) 토큰은 1개. 재발급은 기존 행 폐기 후 새 행 추가
--      - last_used_at: 임베드 페이지 조회 시각 (유출 의심 판단용)
--   2. RLS 켜고 조회 정책만 둔다 — 팀 관리자가 자기 팀 행 조회
--      발급·폐기·사용 기록은 앱 서버가 팀 관리자 여부를 확인한 뒤 service role 로 한다 (브라우저 쓰기 권한 회수)
--   3. 모듈 가드는 걸지 않는다 — 리포트 모듈이 꺼져도 관리자는 토큰을 폐기할 수 있어야 한다
--      임베드 페이지가 모듈을 확인한다
--
-- 적용 순서: 이 파일을 먼저 적용한 뒤 앱을 배포한다.
-- 롤백: drop table if exists public.report_embed_tokens;   (다른 테이블·함수는 바꾸지 않는다)

-- ═══ 사전 조회 (적용 전, 읽기 전용) ═══════════════════════════════════════════
-- select to_regclass('public.report_embed_tokens');   → null
-- select to_regprocedure('public.app_admin_team_ids()');   → 있음 (V64)

begin;

-- ═══ 1. 토큰 테이블 ═══════════════════════════════════════════════════════════
create table if not exists public.report_embed_tokens (
    id bigint generated always as identity primary key,
    team_id text not null references public.teams(id) on delete cascade,
    token_hash text not null unique,
    created_by uuid references public.profiles(id) on delete set null,
    created_at timestamptz not null default now(),
    revoked_at timestamptz,
    last_used_at timestamptz,
    check (token_hash ~ '^[0-9a-f]{64}$')
);

-- 팀당 활성 토큰 1개
create unique index if not exists report_embed_tokens_team_active_key
    on public.report_embed_tokens (team_id)
    where revoked_at is null;

-- ═══ 2. RLS — 팀 관리자 조회만 ════════════════════════════════════════════════
alter table public.report_embed_tokens enable row level security;

revoke all on table public.report_embed_tokens from public, anon, authenticated;
grant select on table public.report_embed_tokens to authenticated;

drop policy if exists "report_embed_tokens readable by team admins" on public.report_embed_tokens;
create policy "report_embed_tokens readable by team admins"
on public.report_embed_tokens
for select
to authenticated
using (team_id in (select public.app_admin_team_ids()));

-- ═══ 3. 확인 ══════════════════════════════════════════════════════════════════
do $$
begin
    if has_table_privilege('anon', 'public.report_embed_tokens', 'select') then
        raise exception 'V91 중단: anon 이 report_embed_tokens 를 조회할 수 있다';
    end if;
    if has_table_privilege('authenticated', 'public.report_embed_tokens', 'insert')
       or has_table_privilege('authenticated', 'public.report_embed_tokens', 'update')
       or has_table_privilege('authenticated', 'public.report_embed_tokens', 'delete') then
        raise exception 'V91 중단: authenticated 가 report_embed_tokens 에 쓸 수 있다';
    end if;
end;
$$;

commit;

-- ═══ 적용 후 확인 (읽기 전용) ═════════════════════════════════════════════════
-- select policyname, cmd, roles from pg_policies where tablename = 'report_embed_tokens';   → select 1개
-- select grantee, privilege_type from information_schema.role_table_grants
--  where table_name = 'report_embed_tokens' and grantee in ('anon', 'authenticated');   → authenticated SELECT 만
