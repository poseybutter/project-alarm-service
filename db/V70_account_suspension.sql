-- V70: 계정 정지를 팀 소속 정지와 분리 — 조직 관리자가 직접 거는 계정 정지
--
-- 배경:
--  1. profiles.account_status 는 sync_legacy_player_identity(V63)가 players 행
--     상태로 매번 다시 계산한다. 관리자가 account_status 를 직접 바꿔도
--     players 의 이름·역할·상태가 바뀌는 순간 계산값으로 덮어써진다.
--  2. 그래서 "계정 정지"를 저장할 곳이 없었다. 소속을 전부 정지하면 계산 결과가
--     suspended 가 되는 것(번짐)이 유일한 계정 정지 경로였다.
--
-- 결정:
--  - profiles.account_suspended_at 이 있으면 계정 정지가 원본이다.
--    동기화 함수는 이 값이 있는 동안 account_status 를 'suspended' 로 유지한다.
--  - 계산 규칙(활성 소속이 없으면 suspended)은 바꾸지 않는다. 로그인 분기
--    (auth/callback)가 이 값에 기대고 있어, 바꾸면 소속이 모두 정지된 사용자가
--    팀 없이 앱에 들어오게 된다.
--  - 정지·복구는 admin_set_account_status RPC 로만 한다. 조직 관리자 확인,
--    본인 정지 차단, 마지막 조직 관리자 보호, 감사 로그를 한 트랜잭션에서 처리한다.
--
-- 기존 데이터: 지금 account_status = 'suspended' 인 계정에는 정지 표시를 남기지
-- 않는다(계산값으로 본다). 직접 정지로 남길 계정은 맨 아래 확인 SQL 로 고른 뒤
-- 수동으로 표시한다.

-- ═══ 1. 계정 정지 컬럼 ═════════════════════════════════════════════════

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

-- ═══ 3. 동기화가 계정 정지를 덮어쓰지 않도록 ═════════════════════════
-- V63 정의와 같고, profiles upsert 의 account_status 만 정지 표시를 존중한다.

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

-- ═══ 4. 계정 정지·복구 RPC ════════════════════════════════════════════
-- 오류 코드: 42501 조직 관리자 아님 / P0002 계정 없음 / 22023 규칙 위반
-- 반환: { changed, account_status }

create or replace function public.admin_set_account_status(
    p_email text,
    p_suspend boolean,
    p_actor_email text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_email text := lower(trim(coalesce(p_email, '')));
    v_actor text := lower(trim(coalesce(p_actor_email, '')));
    v_profile public.profiles%rowtype;
    v_next_status text;
begin
    if not exists (
        select 1 from public.organization_admins oa where oa.email = v_actor
    ) then
        raise exception '조직 관리자만 계정 상태를 변경할 수 있습니다.'
            using errcode = '42501';
    end if;

    if p_suspend and v_email = v_actor then
        raise exception '본인 계정은 직접 정지할 수 없습니다.' using errcode = '22023';
    end if;

    -- 동시 정지로 조직 관리자가 모두 정지되지 않도록 계정 정지를 직렬화
    perform pg_advisory_xact_lock(hashtext('admin_set_account_status'));

    select * into v_profile
    from public.profiles
    where email = v_email
    for update;

    if not found then
        raise exception '계정을 찾을 수 없습니다.' using errcode = 'P0002';
    end if;

    if p_suspend = (v_profile.account_suspended_at is not null) then
        return jsonb_build_object(
            'changed', false,
            'account_status', v_profile.account_status
        );
    end if;

    if p_suspend then
        if exists (
            select 1 from public.organization_admins oa where oa.email = v_email
        ) and not exists (
            select 1
            from public.organization_admins oa
            join public.profiles pr on pr.email = oa.email
            where oa.email <> v_email
              and pr.account_status = 'active'
        ) then
            raise exception '마지막 조직 관리자 계정은 정지할 수 없습니다. 다른 조직 관리자를 먼저 지정해 주세요.'
                using errcode = '22023';
        end if;

        v_next_status := 'suspended';
        update public.profiles
        set account_suspended_at = now(),
            account_suspended_by = v_actor,
            account_status = v_next_status
        where id = v_profile.id;
    else
        -- players 기준 계산값으로 되돌린다. players 행이 없으면 접근을 열지 않는다.
        v_next_status := coalesce(public.app_derived_account_status(v_email), 'pending');
        update public.profiles
        set account_suspended_at = null,
            account_suspended_by = null,
            account_status = v_next_status
        where id = v_profile.id;
    end if;

    insert into public.admin_audit_logs (
        actor_email, action, team_id, target_type, target_id, target_label,
        before_state, after_state
    ) values (
        v_actor,
        case when p_suspend then 'account.suspended' else 'account.restored' end,
        null,
        'profile',
        v_profile.id::text,
        v_profile.email,
        jsonb_build_object(
            'account_status', v_profile.account_status,
            'account_suspended_at', v_profile.account_suspended_at
        ),
        jsonb_build_object('account_status', v_next_status)
    );

    return jsonb_build_object('changed', true, 'account_status', v_next_status);
end;
$$;

revoke execute on function public.admin_set_account_status(text, boolean, text)
from public, anon, authenticated;
grant execute on function public.admin_set_account_status(text, boolean, text)
to service_role;

-- ═══ 적용 후 확인 (수동) ═══════════════════════════════════════════════
-- 1) 지금 suspended 인 계정과 소속 상태 — 직접 정지로 남길 계정을 고른다
-- select pr.email, pr.account_status,
--        count(tm.id) filter (where tm.status = 'active')    as active_memberships,
--        count(tm.id) filter (where tm.status = 'suspended') as suspended_memberships
--   from public.profiles pr
--   left join public.team_memberships tm on tm.profile_id = pr.id
--  where pr.account_status = 'suspended'
--  group by pr.email, pr.account_status
--  order by pr.email;
--
-- 2) 직접 정지로 남길 계정 표시 (이메일을 직접 채워 실행)
-- update public.profiles
--    set account_suspended_at = now(), account_suspended_by = '<조직 관리자 이메일>'
--  where email in ('<이메일>');
--
-- 3) 동기화가 정지를 덮어쓰지 않는지 — 정지 계정의 players 이름을 같은 값으로 갱신 후
-- update public.players set name = name where lower(email) = '<정지 계정 이메일>';
-- select account_status from public.profiles where email = '<정지 계정 이메일>';  -- suspended