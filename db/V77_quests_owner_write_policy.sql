-- V77: 퀘스트 수정·삭제를 본인 또는 팀 관리자로 제한, viewer 쓰기 차단
--
-- 문제
--   1. quests 정책이 V53 "quests accessible by active team members" (FOR ALL, 팀원이면 허용) 하나뿐이라
--      같은 팀원이 브라우저(anon key + 세션)로 남의 퀘스트 본문을 직접 UPDATE·DELETE 할 수 있다.
--      (상태 변경은 V63 트리거가 막고 set_quest_done RPC 로만 한다 — 이 파일과 무관)
--   2. viewer 도 팀원이라 화면에서 숨긴 쓰기(추가·수정·삭제)를 API 로 할 수 있다.
--
-- 변경
--   - SELECT: 팀원 (그대로 — /quests 팀 목록)
--   - INSERT: 쓰기 권한 팀원(admin·member). 팀원에게 퀘스트를 배정하는 /quests 기능은 유지
--   - UPDATE·DELETE: 쓰기 권한 팀원이면서 본인 퀘스트이거나 팀 관리자 (set_quest_done 과 같은 범위)
--   - 본인 판정은 활성 멤버십 기준 app_my_player_id (ADR: 팀 사용자 판정 기준).
--     app_my_player_id 는 authenticated 실행 권한이 없어 정책 전용 SECURITY DEFINER 함수로 감싼다.
--     players.status 로 판정하는 기존 app_owns_player_id 는 쓰지 않는다.
--
-- 전제: V53(app_member_team_ids·app_writer_team_ids), V64(app_admin_team_ids), V69(app_my_player_id) 적용 완료.
-- 적용 순서: 앱 배포와 무관 (앱 변경은 /quests 삭제 버튼 표시 조건뿐). 이 파일을 먼저 적용해도 된다.
-- 롤백: 하단 "롤백" 주석 참고.

-- ═══ 사전 조회 (적용 전, 읽기 전용) ═════════════════════════════════════
-- 1) quests 에 걸린 정책 — 저장소에 없는 레거시 정책(using true 등)이 있으면 아래 drop 목록에 추가해야 한다
-- select policyname, cmd, permissive, roles, qual, with_check
--   from pg_policies where schemaname = 'public' and tablename = 'quests' order by policyname;
--   → 기대: "quests accessible by active team members" 1행 (V47 "quests_gamification_module_guard" 는 있을 수도 있음)
--
-- 2) 필요한 함수가 운영에 있는지
-- select proname from pg_proc where pronamespace = 'public'::regnamespace
--    and proname in ('app_my_player_id', 'app_member_team_ids', 'app_writer_team_ids', 'app_admin_team_ids')
--  order by proname;
--   → 4행
--
-- 3) 변경 후 관리자만 고칠 수 있게 되는 퀘스트 — player_id 가 없고 같은 팀에 이름이 맞는 players 행도 없는 것
-- select count(*) filter (where q.player_id is null) as no_player_id,
--        count(*) filter (where q.player_id is null and not exists (
--            select 1 from public.players p where p.team_id = q.team_id and p.name = q.member)) as orphan,
--        count(*) as total
--   from public.quests q;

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

-- ═══ 2. quests 정책 재작성 ═════════════════════════════════════════════

drop policy if exists "quests accessible by active team members" on public.quests;
drop policy if exists "quests readable by active team members" on public.quests;
drop policy if exists "quests insertable by team writers" on public.quests;
drop policy if exists "quests updatable by owner or team admin" on public.quests;
drop policy if exists "quests deletable by owner or team admin" on public.quests;

create policy "quests readable by active team members"
on public.quests
for select
to authenticated
using (team_id in (select public.app_member_team_ids()));

create policy "quests insertable by team writers"
on public.quests
for insert
to authenticated
with check (team_id in (select public.app_writer_team_ids()));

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
--   → deletable(DELETE)·insertable(INSERT)·readable(SELECT)·updatable(UPDATE) 4행 (+ V47 가드가 있었다면 그대로)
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
-- drop policy if exists "quests readable by active team members" on public.quests;
-- drop policy if exists "quests insertable by team writers" on public.quests;
-- drop policy if exists "quests updatable by owner or team admin" on public.quests;
-- drop policy if exists "quests deletable by owner or team admin" on public.quests;
-- create policy "quests accessible by active team members"
-- on public.quests for all to authenticated
-- using (team_id in (select public.app_member_team_ids()))
-- with check (team_id in (select public.app_member_team_ids()));
-- drop function if exists public.app_owns_quest(text, bigint, text);
