-- V75: 운영에 적용되지 않은 V61·V70 객체 복구
--
-- 문제
--   2026.11.02 운영 조회 결과 아래 객체가 어느 스키마에도 없다.
--     - public.admin_remove_team_membership (V61): 관리자 소속 제거가 503
--     - profiles.account_suspended_at·account_suspended_by (V70): 계정 정지가 실패
--     - public.app_derived_account_status (V70): 계정 복구가 실패
--   V72 가 다시 만든 admin_set_account_status 는 운영에 있어, V70 없이 V72 만 적용된 것으로 본다.
--
-- 변경
--   V70 §1~3 과 V61 의 admin_remove_team_membership 을 그대로 적용한다. 동작 변경은 없다.
--   V61 에 없던 함수 권한을 V63 과 같게 지정한다.
--   sync_legacy_player_identity 는 V63 과 두 곳만 다르다: 계산 함수 호출, 계정 정지 우선.
--
-- 범위 밖
--   guard_player_self_privileged_columns (V28): V44 guard_player_sensitive_fields 가 같은 컬럼을 막는다.
--
-- 적용 전: 롤백용으로 현재 동기화 함수 정의를 저장한다.
--   select pg_get_functiondef('public.sync_legacy_player_identity(bigint, boolean)'::regprocedure);
--
-- 롤백: 저장한 정의를 실행하고 아래를 실행한다. 정지한 계정이 있으면 먼저 복구한다.
--   drop function public.admin_remove_team_membership(uuid, text, text);
--   drop function public.app_derived_account_status(text);
--   alter table public.profiles drop column account_suspended_at, drop column account_suspended_by;
--
-- 기존 데이터: 변경하지 않는다. 새 컬럼은 모두 null 이다.

begin;

-- ═══ 0. 전제 확인 ═════════════════════════════════════════════════════

do $$
begin
    if to_regprocedure('public.sync_legacy_player_identity(bigint, boolean)') is null then
        raise exception 'V63 sync_legacy_player_identity 가 없습니다. 적용을 중단합니다.';
    end if;
    if to_regprocedure('public.admin_set_account_status(text, boolean, text)') is null then
        raise exception 'V72 admin_set_account_status 가 없습니다. 적용을 중단합니다.';
    end if;
end $$;

-- ═══ 1. 계정 정지 컬럼과 계정 상태 계산 (V70 §1~2) ═════════════════════

alter table public.profiles
    add column if not exists account_suspended_at timestamptz,
    add column if not exists account_suspended_by text;

comment on column public.profiles.account_suspended_at is
    '조직 관리자가 직접 건 계정 정지 시각. 값이 있으면 account_status 는 suspended 로 고정된다 (V70)';
comment on column public.profiles.account_suspended_by is
    '계정 정지를 건 조직 관리자 이메일 (V70)';

-- ═══ 2. players 기준 계정 상태 계산 ═══════════════════════════════════
-- V63 sync_legacy_player_identity 와 같은 우선순위. 행이 없으면 null.

create or replace function public.app_derived_account_status(p_email text)
returns text
language sql
stable
security definer
set search_path = public
as $$
    select case
        when bool_or(coalesce(p.status, 'active') = 'active') then 'active'
        when bool_or(p.status = 'pending') then 'pending'
        when bool_or(p.status = 'suspended') then 'suspended'
        else 'rejected'
    end
    from public.players p
    where lower(p.email) = lower(p_email)
    having count(*) > 0;
$$;

revoke execute on function public.app_derived_account_status(text)
from public, anon, authenticated;
grant execute on function public.app_derived_account_status(text) to service_role;

-- ═══ 2. 동기화가 계정 정지를 덮어쓰지 않도록 (V70 §3) ══════════════════

create or replace function public.sync_legacy_player_identity(
    p_player_id bigint,
    p_sync_role boolean default false
)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
    v_player public.players%rowtype;
    v_profile_id uuid;
    v_auth_user_id uuid;
    v_account_status text;
    v_role text;
    v_membership_status text;
begin
    select * into v_player
    from public.players
    where id = p_player_id;

    if not found or v_player.email is null then
        return;
    end if;

    select u.id into v_auth_user_id
    from auth.users u
    where lower(u.email) = lower(v_player.email)
    order by u.created_at
    limit 1;

    v_account_status := public.app_derived_account_status(v_player.email);

    insert into public.profiles (
        auth_user_id,
        email,
        display_name,
        avatar_url,
        bio,
        job_role,
        account_status,
        legacy_primary_player_id
    )
    values (
        v_auth_user_id,
        lower(v_player.email),
        coalesce(nullif(trim(v_player.name), ''), split_part(v_player.email, '@', 1)),
        v_player.avatar_url,
        v_player.bio,
        v_player.job_role,
        coalesce(v_account_status, 'pending'),
        v_player.id
    )
    on conflict (email) do update
    set auth_user_id = coalesce(public.profiles.auth_user_id, excluded.auth_user_id),
        display_name = excluded.display_name,
        avatar_url = excluded.avatar_url,
        bio = excluded.bio,
        job_role = excluded.job_role,
        -- 조직 관리자가 건 계정 정지는 계산값보다 우선한다 (V70)
        account_status = case
            when public.profiles.account_suspended_at is not null then 'suspended'
            else excluded.account_status
        end,
        legacy_primary_player_id = coalesce(
            public.profiles.legacy_primary_player_id,
            excluded.legacy_primary_player_id
        )
    returning id into v_profile_id;

    delete from public.team_memberships
    where legacy_player_id = v_player.id
      and (
          v_player.team_id is null
          or team_id is distinct from v_player.team_id
          or coalesce(v_player.status, 'active') not in ('active', 'suspended')
      );

    if v_player.team_id is not null
       and coalesce(v_player.status, 'active') in ('active', 'suspended') then
        v_role := case
            when v_player.role = 'admin' then 'admin'
            else 'member'
        end;
        v_membership_status := case
            when v_player.status = 'suspended' then 'suspended'
            else 'active'
        end;

        insert into public.team_memberships (
            profile_id,
            team_id,
            role,
            role_id,
            status,
            is_default,
            legacy_player_id
        )
        values (
            v_profile_id,
            v_player.team_id,
            v_role,
            (
                select role.id
                from public.roles role
                where role.team_id is null
                  and role.role_key = case
                      when v_role = 'admin' then 'team_admin'
                      else 'team_member'
                  end
            ),
            v_membership_status,
            not exists (
                select 1
                from public.team_memberships tm
                where tm.profile_id = v_profile_id
                  and tm.is_default
            ),
            v_player.id
        )
        on conflict (profile_id, team_id) do update
        set role = case
                when p_sync_role then excluded.role
                else public.team_memberships.role
            end,
            role_id = case
                when p_sync_role
                    then coalesce(excluded.role_id, public.team_memberships.role_id)
                else public.team_memberships.role_id
            end,
            status = excluded.status,
            legacy_player_id = coalesce(
                public.team_memberships.legacy_player_id,
                excluded.legacy_player_id
            );
    end if;

    if v_player.status = 'pending' then
        insert into public.access_requests (
            profile_id,
            requested_team_id,
            requested_role,
            status,
            source
        )
        values (
            v_profile_id,
            v_player.team_id,
            'member',
            'pending',
            'legacy_players'
        )
        on conflict (profile_id) where status = 'pending' do update
        set requested_team_id = excluded.requested_team_id,
            updated_at = now();
    elsif v_player.status = 'active' then
        update public.access_requests
        set status = 'approved',
            assigned_team_id = v_player.team_id,
            assigned_role = v_role,
            reviewed_at = coalesce(reviewed_at, now())
        where profile_id = v_profile_id
          and status = 'pending';
    elsif v_player.status = 'rejected' then
        update public.access_requests
        set status = 'rejected',
            reviewed_at = coalesce(reviewed_at, now())
        where profile_id = v_profile_id
          and status = 'pending';
    end if;
end;
$$;

revoke execute on function public.sync_legacy_player_identity(bigint, boolean)
from public, anon, authenticated;
grant execute on function public.sync_legacy_player_identity(bigint, boolean)
to service_role;

-- ═══ 3. 소속 제거 RPC (V61) ═══════════════════════════════════════════

create or replace function public.admin_remove_team_membership(
    p_membership_id uuid,
    p_team_id       text,
    p_actor_email   text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_membership    record;
    v_profile       record;
    v_admin_count   int;
    v_deleted_count int;
    v_before_state  jsonb;
begin
    -- 멤버십 조회 (FOR UPDATE 잠금)
    select tm.id, tm.team_id, tm.role, tm.status, tm.is_default, tm.legacy_player_id,
           pr.email as profile_email, pr.display_name as profile_display_name
    into v_membership
    from public.team_memberships tm
    join public.profiles pr on pr.id = tm.profile_id
    where tm.id = p_membership_id
    for update of tm;

    if not found or v_membership.team_id <> p_team_id then
        raise exception '멤버십을 찾을 수 없습니다.' using errcode = 'P0002';
    end if;

    if v_membership.is_default then
        raise exception '기본 소속은 이 기능으로 제거할 수 없습니다.' using errcode = '22023';
    end if;

    -- 마지막 관리자 보호
    if v_membership.role = 'admin' then
        select count(*) into v_admin_count
        from public.team_memberships
        where team_id = p_team_id
          and role = 'admin'
          and status = 'active';

        if v_admin_count <= 1 then
            raise exception '팀의 마지막 관리자는 제거할 수 없습니다.' using errcode = '22023';
        end if;
    end if;

    v_before_state := jsonb_build_object(
        'id', v_membership.id,
        'team_id', v_membership.team_id,
        'role', v_membership.role,
        'status', v_membership.status,
        'is_default', v_membership.is_default,
        'legacy_player_id', v_membership.legacy_player_id
    );

    -- team_memberships 삭제
    delete from public.team_memberships
    where id = p_membership_id
      and team_id = p_team_id
      and is_default = false;

    get diagnostics v_deleted_count = row_count;
    if v_deleted_count = 0 then
        raise exception '멤버십을 찾을 수 없습니다.' using errcode = 'P0002';
    end if;

    -- players row 삭제 (있는 경우) — 실패 시 트랜잭션 전체 롤백
    if v_membership.legacy_player_id is not null then
        delete from public.players
        where id = v_membership.legacy_player_id
          and team_id = p_team_id;
    end if;

    -- 감사 로그
    if p_actor_email is not null then
        insert into public.admin_audit_logs (team_id, actor_email, action, target_type, target_id, target_label, before_state)
        values (p_team_id, p_actor_email, 'membership.removed', 'team_membership',
                p_membership_id::text,
                coalesce(v_membership.profile_display_name, v_membership.profile_email),
                v_before_state);
    end if;

    return v_before_state;
end;
$$;

revoke execute on function public.admin_remove_team_membership(uuid, text, text)
from public, anon, authenticated;
grant execute on function public.admin_remove_team_membership(uuid, text, text)
to service_role;

commit;

-- ═══ 적용 후 확인 (수동) ═══════════════════════════════════════════════
-- 1) 객체 3건 + 컬럼 2건이 나와야 한다
-- select 'function' as kind, proname::text as name
--   from pg_proc
--  where pronamespace = 'public'::regnamespace
--    and proname in ('admin_remove_team_membership', 'app_derived_account_status')
-- union all
-- select 'column', column_name::text
--   from information_schema.columns
--  where table_schema = 'public' and table_name = 'profiles'
--    and column_name like 'account_suspended%';
--
-- 2) 화면: 관리자 > 구성원에서 기본 소속이 아닌 소속 제거, 계정 정지·복구
