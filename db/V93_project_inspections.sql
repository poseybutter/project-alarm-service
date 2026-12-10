-- V93: 프로젝트 점검 항목·대상·이력
--
-- 문제
--   "카카오맵 조치"처럼 일부 프로젝트만 골라 점검하고, 언제 누가 점검했는지 남길 곳이 없다.
--   세팅 정보 커스텀 필드·업데이트 이력(V52)은 TOTP 뒤에 있어 목록 필터·내보내기에 쓸 수 없다.
--
-- 변경
--   1. public.project_inspections — 점검 항목 (일회성, 반복 점검이면 항목을 새로 만든다)
--      삭제하지 않고 closed_at 으로 종료한다 (종료된 항목의 대상은 수정 불가, 이력 보존)
--   2. public.project_inspection_targets — 항목 × 프로젝트 점검 상태
--      상태: 시작 전 / 진행중 / 완료 / 해당없음. 완료는 점검일 필수
--      team_id·updated_by_name·updated_at 은 트리거가 채운다 (화면 값 무시 — 위조 방지)
--   3. public.project_inspection_logs — 상태·점검일·메모 변경 이력. 트리거만 쓴다
--      대상 행을 지워도 이력은 남긴다 (target_id 만 null)
--   4. RLS — 조회는 팀 구성원 전체(뷰어 포함), 쓰기는 projects 와 같은 작성자(admin·member)
--
-- 적용 순서: 이 파일을 먼저 적용한 뒤 앱을 배포한다.
-- 롤백:
--   drop table if exists public.project_inspection_logs, public.project_inspection_targets, public.project_inspections;
--   drop function if exists public.app_inspection_actor_name(text), public.project_inspections_before_write(),
--       public.project_inspection_targets_before_write(), public.project_inspection_targets_after_write(),
--       public.project_inspection_targets_before_delete();

-- ═══ 사전 조회 (적용 전, 읽기 전용) ═══════════════════════════════════════════
-- select to_regclass('public.project_inspections');   → null
-- select to_regprocedure('public.app_member_team_ids()'), to_regprocedure('public.app_writer_team_ids()');   → 둘 다 있음 (V53·V64)
-- select data_type from information_schema.columns
--  where table_schema = 'public' and table_name = 'projects' and column_name in ('id', 'team_id');   → bigint, text

begin;

-- ═══ 1. 테이블 ════════════════════════════════════════════════════════════════
create table if not exists public.project_inspections (
    id bigint generated always as identity primary key,
    team_id text not null references public.teams(id) on delete cascade,
    name text not null check (char_length(btrim(name)) between 1 and 50),
    description text check (description is null or char_length(description) <= 500),
    created_by_name text,
    created_at timestamptz not null default now(),
    closed_at timestamptz,
    unique (team_id, name)
);

create table if not exists public.project_inspection_targets (
    id bigint generated always as identity primary key,
    inspection_id bigint not null references public.project_inspections(id) on delete cascade,
    project_id bigint not null references public.projects(id) on delete cascade,
    team_id text not null references public.teams(id) on delete cascade,
    status text not null default '시작 전'
        check (status in ('시작 전', '진행중', '완료', '해당없음')),
    checked_at date,
    note text check (note is null or char_length(note) <= 500),
    updated_by_name text,
    updated_at timestamptz not null default now(),
    unique (inspection_id, project_id),
    check (status <> '완료' or checked_at is not null)
);

create table if not exists public.project_inspection_logs (
    id bigint generated always as identity primary key,
    target_id bigint references public.project_inspection_targets(id) on delete set null,
    inspection_id bigint not null references public.project_inspections(id) on delete cascade,
    project_id bigint not null references public.projects(id) on delete cascade,
    team_id text not null references public.teams(id) on delete cascade,
    from_status text,
    to_status text not null,
    checked_at date,
    note text,
    changed_by_name text,
    changed_at timestamptz not null default now()
);

create index if not exists project_inspections_team_idx
    on public.project_inspections (team_id);
create index if not exists project_inspection_targets_team_idx
    on public.project_inspection_targets (team_id);
create index if not exists project_inspection_targets_project_idx
    on public.project_inspection_targets (project_id);
create index if not exists project_inspection_logs_project_idx
    on public.project_inspection_logs (project_id, changed_at desc);
create index if not exists project_inspection_logs_inspection_idx
    on public.project_inspection_logs (inspection_id);

-- ═══ 2. 트리거 ════════════════════════════════════════════════════════════════
-- 현재 사용자의 팀 내 표시 이름 (players 기준, 없으면 이메일)
create or replace function public.app_inspection_actor_name(p_team_id text)
returns text
language sql
stable
security definer
set search_path = public
as $$
    select coalesce(
        (select p.name
           from public.players p
          where p.team_id = p_team_id
            and lower(p.email) = lower(auth.jwt() ->> 'email')
          limit 1),
        auth.jwt() ->> 'email'
    )
$$;

create or replace function public.project_inspections_before_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    new.name := btrim(new.name);
    if tg_op = 'INSERT' then
        new.created_by_name := public.app_inspection_actor_name(new.team_id);
        new.created_at := now();
        new.closed_at := null;
    else
        -- 팀·작성 정보 고정
        new.team_id := old.team_id;
        new.created_by_name := old.created_by_name;
        new.created_at := old.created_at;
    end if;
    return new;
end;
$$;

create or replace function public.project_inspection_targets_before_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    v_team_id text;
    v_closed_at timestamptz;
begin
    if tg_op = 'UPDATE'
       and (new.inspection_id <> old.inspection_id or new.project_id <> old.project_id) then
        raise exception '점검 대상의 항목·프로젝트는 바꿀 수 없습니다';
    end if;

    select i.team_id, i.closed_at into v_team_id, v_closed_at
      from public.project_inspections i
     where i.id = new.inspection_id;
    if v_closed_at is not null then
        raise exception '종료된 점검 항목은 수정할 수 없습니다';
    end if;
    if not exists (
        select 1 from public.projects pr
         where pr.id = new.project_id and pr.team_id = v_team_id
    ) then
        raise exception '점검 항목과 같은 팀의 프로젝트만 추가할 수 있습니다';
    end if;

    new.team_id := v_team_id;
    new.updated_by_name := public.app_inspection_actor_name(v_team_id);
    new.updated_at := now();
    return new;
end;
$$;

create or replace function public.project_inspection_targets_after_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    if tg_op = 'UPDATE'
       and new.status is not distinct from old.status
       and new.checked_at is not distinct from old.checked_at
       and new.note is not distinct from old.note then
        return null;
    end if;

    insert into public.project_inspection_logs
        (target_id, inspection_id, project_id, team_id, from_status, to_status, checked_at, note, changed_by_name)
    values
        (new.id, new.inspection_id, new.project_id, new.team_id,
         case when tg_op = 'UPDATE' then old.status end,
         new.status, new.checked_at, new.note, new.updated_by_name);
    return null;
end;
$$;

-- 종료된 항목은 대상 삭제도 막는다. 프로젝트·팀 삭제의 FK cascade(트리거 깊이 2 이상)는 통과
create or replace function public.project_inspection_targets_before_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    if pg_trigger_depth() = 1 and exists (
        select 1 from public.project_inspections i
         where i.id = old.inspection_id and i.closed_at is not null
    ) then
        raise exception '종료된 점검 항목은 수정할 수 없습니다';
    end if;
    return old;
end;
$$;

-- 트리거 함수는 실행 시 EXECUTE 권한을 검사하지 않는다. 직접 호출만 막고 authenticated 는 유지
revoke all on function public.app_inspection_actor_name(text) from public, anon;
grant execute on function public.app_inspection_actor_name(text) to authenticated;
revoke all on function public.project_inspections_before_write() from public, anon;
revoke all on function public.project_inspection_targets_before_write() from public, anon;
revoke all on function public.project_inspection_targets_after_write() from public, anon;
revoke all on function public.project_inspection_targets_before_delete() from public, anon;

drop trigger if exists project_inspections_before_write on public.project_inspections;
create trigger project_inspections_before_write
before insert or update on public.project_inspections
for each row execute function public.project_inspections_before_write();

drop trigger if exists project_inspection_targets_before_write on public.project_inspection_targets;
create trigger project_inspection_targets_before_write
before insert or update on public.project_inspection_targets
for each row execute function public.project_inspection_targets_before_write();

drop trigger if exists project_inspection_targets_after_write on public.project_inspection_targets;
create trigger project_inspection_targets_after_write
after insert or update on public.project_inspection_targets
for each row execute function public.project_inspection_targets_after_write();

drop trigger if exists project_inspection_targets_before_delete on public.project_inspection_targets;
create trigger project_inspection_targets_before_delete
before delete on public.project_inspection_targets
for each row execute function public.project_inspection_targets_before_delete();

-- ═══ 3. RLS — 조회 팀 구성원, 쓰기 작성자(admin·member) ══════════════════════
alter table public.project_inspections enable row level security;
alter table public.project_inspection_targets enable row level security;
alter table public.project_inspection_logs enable row level security;

revoke all on table public.project_inspections from public, anon, authenticated;
revoke all on table public.project_inspection_targets from public, anon, authenticated;
revoke all on table public.project_inspection_logs from public, anon, authenticated;
grant select, insert, update on table public.project_inspections to authenticated;
grant select, insert, update, delete on table public.project_inspection_targets to authenticated;
grant select on table public.project_inspection_logs to authenticated;

drop policy if exists "project_inspections readable by team members" on public.project_inspections;
create policy "project_inspections readable by team members"
on public.project_inspections
for select
to authenticated
using (team_id in (select public.app_member_team_ids()));

drop policy if exists "project_inspections insertable by team writers" on public.project_inspections;
create policy "project_inspections insertable by team writers"
on public.project_inspections
for insert
to authenticated
with check (team_id in (select public.app_writer_team_ids()));

drop policy if exists "project_inspections updatable by team writers" on public.project_inspections;
create policy "project_inspections updatable by team writers"
on public.project_inspections
for update
to authenticated
using (team_id in (select public.app_writer_team_ids()))
with check (team_id in (select public.app_writer_team_ids()));

drop policy if exists "project_inspection_targets readable by team members" on public.project_inspection_targets;
create policy "project_inspection_targets readable by team members"
on public.project_inspection_targets
for select
to authenticated
using (team_id in (select public.app_member_team_ids()));

-- insert 의 team_id 는 before 트리거가 항목 기준으로 채운 뒤 검사된다
drop policy if exists "project_inspection_targets insertable by team writers" on public.project_inspection_targets;
create policy "project_inspection_targets insertable by team writers"
on public.project_inspection_targets
for insert
to authenticated
with check (team_id in (select public.app_writer_team_ids()));

drop policy if exists "project_inspection_targets updatable by team writers" on public.project_inspection_targets;
create policy "project_inspection_targets updatable by team writers"
on public.project_inspection_targets
for update
to authenticated
using (team_id in (select public.app_writer_team_ids()))
with check (team_id in (select public.app_writer_team_ids()));

drop policy if exists "project_inspection_targets deletable by team writers" on public.project_inspection_targets;
create policy "project_inspection_targets deletable by team writers"
on public.project_inspection_targets
for delete
to authenticated
using (team_id in (select public.app_writer_team_ids()));

drop policy if exists "project_inspection_logs readable by team members" on public.project_inspection_logs;
create policy "project_inspection_logs readable by team members"
on public.project_inspection_logs
for select
to authenticated
using (team_id in (select public.app_member_team_ids()));

-- ═══ 4. 확인 ══════════════════════════════════════════════════════════════════
do $$
declare
    t text;
begin
    foreach t in array array['project_inspections', 'project_inspection_targets', 'project_inspection_logs'] loop
        if not (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass) then
            raise exception 'V93 중단: % RLS 꺼짐', t;
        end if;
        if has_table_privilege('anon', 'public.' || t, 'select') then
            raise exception 'V93 중단: anon 이 % 를 조회할 수 있다', t;
        end if;
    end loop;
    if has_table_privilege('authenticated', 'public.project_inspection_logs', 'insert')
       or has_table_privilege('authenticated', 'public.project_inspection_logs', 'update')
       or has_table_privilege('authenticated', 'public.project_inspection_logs', 'delete') then
        raise exception 'V93 중단: authenticated 가 project_inspection_logs 에 쓸 수 있다';
    end if;
    if has_table_privilege('authenticated', 'public.project_inspections', 'delete') then
        raise exception 'V93 중단: authenticated 가 project_inspections 를 지울 수 있다';
    end if;
end;
$$;

commit;

-- ═══ 적용 후 확인 (읽기 전용) ═════════════════════════════════════════════════
-- select tablename, policyname, cmd from pg_policies
--  where tablename like 'project_inspection%' order by 1, 3;
--   → inspections select·insert·update / targets select·insert·update·delete / logs select
-- select grantee, table_name, privilege_type from information_schema.role_table_grants
--  where table_name like 'project_inspection%' and grantee in ('anon', 'authenticated') order by 2, 3;
--   → anon 없음, logs 는 authenticated SELECT 만
