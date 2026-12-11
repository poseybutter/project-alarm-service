-- V94: 주간 리포트 노션 임베드 — 주별 링크
--
-- 문제
--   주간회의 노션 페이지마다 그 주 리포트를 넣어야 한다. 지금 링크(V91)는 팀당 1개이고 늘 "이번 기간"을 보여 줘서,
--   지난 주 회의 페이지의 임베드도 이번 주 내용으로 바뀐다.
--
-- 변경
--   1. report_embed_tokens 에 period_start·period_end(date) 를 더한다 — 그 주에 고정된 링크
--      - 발급할 때 앱 서버가 팀 리포트 요일(V88)로 계산해 넣는다. 팀이 요일을 바꿔도 이미 발급한 링크의 기간은 그대로
--      - 링크는 열 때마다 그 주의 최신 업무를 보여 준다 (스냅숏 아님)
--      - 기존 행(기간 null)은 지금처럼 "이번 기간(자동)" 링크로 계속 동작한다. 새 발급은 주별로만 한다 (앱이 막음)
--   2. "팀당 활성 토큰 1개" → "팀 × 기간당 활성 1개" (자동 링크는 팀당 1개 그대로)
--   3. RLS·권한은 바꾸지 않는다 (V91: 팀 관리자 조회만, 쓰기는 앱 서버 service role)
--
-- 적용 순서: 이 파일을 먼저 적용한 뒤 앱을 배포한다. (앱 배포 전에 적용해도 기존 링크·발급은 그대로 동작)
-- 롤백:
--   drop index if exists public.report_embed_tokens_team_period_active_key;
--   drop index if exists public.report_embed_tokens_team_current_active_key;
--   -- 주별 링크를 모두 폐기한 뒤에만: create unique index report_embed_tokens_team_active_key on public.report_embed_tokens (team_id) where revoked_at is null;
--   alter table public.report_embed_tokens drop constraint if exists report_embed_tokens_period_check,
--       drop column if exists period_start, drop column if exists period_end;

-- ═══ 사전 조회 (적용 전, 읽기 전용) ═══════════════════════════════════════════
-- select column_name from information_schema.columns
--  where table_schema = 'public' and table_name = 'report_embed_tokens' and column_name like 'period_%';   → 0행
-- select indexname from pg_indexes where tablename = 'report_embed_tokens';   → report_embed_tokens_team_active_key 포함

begin;

-- ═══ 1. 기간 열 ═══════════════════════════════════════════════════════════════
alter table public.report_embed_tokens
    add column if not exists period_start date,
    add column if not exists period_end date;

do $$
begin
    if not exists (
        select 1 from pg_constraint
         where conname = 'report_embed_tokens_period_check'
           and conrelid = 'public.report_embed_tokens'::regclass
    ) then
        -- 둘 다 비었거나(자동 링크) 둘 다 있고, 시작 ≤ 끝, 한 주 기간(최대 14일)
        alter table public.report_embed_tokens
            add constraint report_embed_tokens_period_check check (
                (period_start is null and period_end is null)
                or (period_start is not null and period_end is not null
                    and period_start <= period_end
                    and period_end - period_start <= 14)
            );
    end if;
end;
$$;

-- ═══ 2. 활성 토큰 유일성 ══════════════════════════════════════════════════════
drop index if exists public.report_embed_tokens_team_active_key;

-- 자동(이번 기간) 링크 — 팀당 1개
create unique index if not exists report_embed_tokens_team_current_active_key
    on public.report_embed_tokens (team_id)
    where revoked_at is null and period_start is null;

-- 주별 링크 — 팀 × 기간당 1개
create unique index if not exists report_embed_tokens_team_period_active_key
    on public.report_embed_tokens (team_id, period_start)
    where revoked_at is null and period_start is not null;

-- ═══ 3. 확인 ══════════════════════════════════════════════════════════════════
do $$
begin
    if has_table_privilege('anon', 'public.report_embed_tokens', 'select') then
        raise exception 'V94 중단: anon 이 report_embed_tokens 를 조회할 수 있다';
    end if;
    if has_table_privilege('authenticated', 'public.report_embed_tokens', 'insert')
       or has_table_privilege('authenticated', 'public.report_embed_tokens', 'update')
       or has_table_privilege('authenticated', 'public.report_embed_tokens', 'delete') then
        raise exception 'V94 중단: authenticated 가 report_embed_tokens 에 쓸 수 있다';
    end if;
end;
$$;

commit;

-- ═══ 적용 후 확인 (읽기 전용) ═════════════════════════════════════════════════
-- select column_name, data_type from information_schema.columns
--  where table_name = 'report_embed_tokens' and column_name like 'period_%';   → period_start·period_end date
-- select indexname from pg_indexes where tablename = 'report_embed_tokens' order by 1;
--   → report_embed_tokens_team_current_active_key · report_embed_tokens_team_period_active_key (team_active_key 없음)
-- select grantee, privilege_type from information_schema.role_table_grants
--  where table_name = 'report_embed_tokens' and grantee in ('anon', 'authenticated');   → authenticated SELECT 만
