-- V77: 퀘스트 수정·삭제를 본인 또는 팀 관리자로 제한
--
-- 문제
--   V55 §5 가 quests 정책을 읽기·추가·수정·삭제로 나누고 viewer 쓰기를 막았지만,
--   수정·삭제("quests updatable/deletable by team writers")는 쓰기 권한 팀원이면 누구나 통과한다.
--   그래서 같은 팀원이 브라우저(anon key + 세션)로 남의 퀘스트 본문을 직접 UPDATE·DELETE 할 수 있다.
--   (상태 변경은 V63 트리거가 막고 set_quest_done RPC 로만 한다 — 이 파일과 무관)
--
-- 변경
--   - SELECT·INSERT: V55 정책 그대로 (팀원 읽기, 쓰기 권한 팀원 추가 — /quests 배정 기능 유지)
--   - UPDATE·DELETE: 쓰기 권한 팀원이면서 본인 퀘스트이거나 팀 관리자 (set_quest_done 과 같은 범위)
--   - 본인 판정은 활성 멤버십 기준 app_my_player_id (ADR: 팀 사용자 판정 기준).
--     app_my_player_id 는 authenticated 실행 권한이 없어 정책 전용 SECURITY DEFINER 함수로 감싼다.
--     players.status 로 판정하는 기존 app_owns_player_id 는 쓰지 않는다.
--
-- 운영 사전 조회 (2026-11-10): quests 정책은 V55 의 4개(readable·writable·updatable·deletable)뿐이고
--   V47 모듈 가드·레거시 정책은 없다. 필요한 함수 4개 존재. 퀘스트 20건 중 player_id 없음 0건.
--
-- 전제: V53(app_writer_team_ids), V55(quests 정책 분리), V64(app_admin_team_ids), V69(app_my_player_id) 적용 완료.
-- 적용 순서: 앱 배포와 무관 (앱 변경은 /quests 삭제 버튼 표시 조건뿐). 이 파일을 먼저 적용해도 된다.
-- 롤백: 하단 "롤백" 주석 참고.

-- ═══ 1. 본인 퀘스트 판정 함수 ══════════════════════════════════════════
-- player_id 가 있으면 그것으로, 없으면(V68 이전 퀘스트) 같은 팀 내 이름으로 판정한다 (set_quest_done 과 같은 기준)
create or replace function public.app_owns_quest(p_team_id text, p_player_id bigint, p_member text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    with me as (
        select p.id, p.name
        from public.players p
        where p.id = public.app_my_player_id(p_team_id)
    )
    select exists (
        select 1
        from me
        where (p_player_id is not null and p_player_id = me.id)
           or (p_player_id is null and p_member = me.name)
    )
$$;

revoke all on function public.app_owns_quest(text, bigint, text) from public, anon;
grant execute on function public.app_owns_quest(text, bigint, text) to authenticated;

-- ═══ 2. 수정·삭제 정책 교체 ════════════════════════════════════════════

drop policy if exists "quests updatable by team writers" on public.quests;
drop policy if exists "quests deletable by team writers" on public.quests;
drop policy if exists "quests updatable by owner or team admin" on public.quests;
drop policy if exists "quests deletable by owner or team admin" on public.quests;

-- with check 도 같은 조건 — 남의 퀘스트를 내 것으로 바꾸거나 다른 팀으로 옮기는 수정도 막는다
create policy "quests updatable by owner or team admin"
on public.quests
for update
to authenticated
using (
    team_id in (select public.app_writer_team_ids())
    and (
        team_id in (select public.app_admin_team_ids())
        or public.app_owns_quest(team_id, player_id, member)
    )
)
with check (
    team_id in (select public.app_writer_team_ids())
    and (
        team_id in (select public.app_admin_team_ids())
        or public.app_owns_quest(team_id, player_id, member)
    )
);

create policy "quests deletable by owner or team admin"
on public.quests
for delete
to authenticated
using (
    team_id in (select public.app_writer_team_ids())
    and (
        team_id in (select public.app_admin_team_ids())
        or public.app_owns_quest(team_id, player_id, member)
    )
);

-- ═══ 확인 쿼리 (적용 후) ════════════════════════════════════════════
-- 1) 정책 목록
-- select policyname, cmd from pg_policies where schemaname = 'public' and tablename = 'quests' order by policyname;
--   → deletable by owner or team admin(DELETE)·readable(SELECT)·updatable by owner or team admin(UPDATE)·writable(INSERT) 4행
--
-- 2) 실제 권한 — 트랜잭션 안에서 사용자로 바꿔 시험하고 되돌린다. <...> 는 직접 채운다
-- begin;
-- set local role authenticated;
-- select set_config('request.jwt.claims', json_build_object('email', '<내 이메일>')::text, true);
-- update public.quests set content = content where id = <내 퀘스트 id> returning id;     -- → 1행
-- update public.quests set content = content where id = <같은 팀 남의 퀘스트 id> returning id;  -- → 0행 (팀 관리자면 1행)
-- select count(*) from public.quests where team_id = '<내 팀 id>';                      -- → 팀 전체 수 (읽기 유지)
-- rollback;

-- ═══ 롤백 ═══════════════════════════════════════════════════════════
-- V55 §5 의 수정·삭제 정책으로 되돌린다
-- drop policy if exists "quests updatable by owner or team admin" on public.quests;
-- drop policy if exists "quests deletable by owner or team admin" on public.quests;
-- create policy "quests updatable by team writers"
-- on public.quests for update to authenticated
-- using (team_id in (select public.app_writer_team_ids()))
-- with check (team_id in (select public.app_writer_team_ids()));
-- create policy "quests deletable by team writers"
-- on public.quests for delete to authenticated
-- using (team_id in (select public.app_writer_team_ids()));
-- drop function if exists public.app_owns_quest(text, bigint, text);
