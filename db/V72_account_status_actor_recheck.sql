-- V72: admin_set_account_status 호출자 재검증 (PR #107 리뷰)
--
-- 문제
--   V70 은 호출자가 조직 관리자인지 advisory lock 이전에만 확인한다. 호출자 B 의 계정이
--   정지되는 트랜잭션이 먼저 커밋돼도, 이미 검사를 통과한 B 의 요청은 계속 진행된다.
--
-- 변경
--   lock 획득 후 호출자가 여전히 조직 관리자이고 계정이 정지되지 않았는지 다시 확인한다.
--   나머지 동작은 V70 과 같다.
--
-- 전제: V70 적용 완료. 롤백: V70 §4 정의를 다시 적용.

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

    -- 위 검사는 lock 이전 스냅샷 — lock 이후 호출자 상태를 다시 확인한다
    if not exists (
        select 1
        from public.organization_admins oa
        join public.profiles ap on ap.email = oa.email
        where oa.email = v_actor
          and ap.account_suspended_at is null
    ) then
        raise exception '조직 관리자만 계정 상태를 변경할 수 있습니다.'
            using errcode = '42501';
    end if;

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
