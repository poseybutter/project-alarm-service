-- V96: 주간 리포트 임베드 저장본 — 키에 기간 끝날(period_end) 포함
--
-- 문제
--   V95 의 기본 키는 (team_id, period_start) 다.
--   조직 관리자가 리포트 시작 요일은 그대로 두고 끝 요일만 바꾸면, 시작일이 같고 끝날이 다른 기간이 생긴다.
--   이때 새 기간 저장본이 이전 기간 저장본을 덮어쓰고, 이전 주 링크가 다른 기간의 업무 카드를 보여 준다.
--
-- 변경
--   기본 키를 (team_id, period_start, period_end) 로 바꾼다. 앱은 조회·저장 모두 두 날짜로 찾는다.
--   기존 행은 (team_id, period_start) 로 이미 유일하므로 새 키도 만족한다. RLS 정책·권한은 바꾸지 않는다.
--
-- 적용 순서: 이 파일을 먼저 적용한 뒤 앱을 배포한다.
--   (앱만 먼저 배포하면 저장 upsert 가 맞는 키를 찾지 못해 크론·「다시 저장」이 실패한다. 임베드 조회는 영향 없음)
-- 롤백: 행이 (team_id, period_start) 로 유일할 때만 —
--   alter table public.report_embed_snapshots drop constraint report_embed_snapshots_pkey;
--   alter table public.report_embed_snapshots add primary key (team_id, period_start);

-- ═══ 사전 조회 (적용 전, 읽기 전용) ═══════════════════════════════════════════
-- select conname from pg_constraint
--  where conrelid = 'public.report_embed_snapshots'::regclass and contype = 'p';   → report_embed_snapshots_pkey
-- select count(*) from public.report_embed_snapshots;

begin;

alter table public.report_embed_snapshots drop constraint report_embed_snapshots_pkey;
alter table public.report_embed_snapshots
    add constraint report_embed_snapshots_pkey primary key (team_id, period_start, period_end);

-- ═══ 확인 ═════════════════════════════════════════════════════════════════════
do $$
declare
    key_columns text[];
begin
    select array_agg(a.attname::text order by k.ord)
      into key_columns
      from pg_constraint c
      cross join lateral unnest(c.conkey) with ordinality as k(attnum, ord)
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
     where c.conrelid = 'public.report_embed_snapshots'::regclass and c.contype = 'p';
    if key_columns is distinct from array['team_id', 'period_start', 'period_end'] then
        raise exception 'V96 중단: 기본 키가 %', key_columns;
    end if;
end;
$$;

commit;
