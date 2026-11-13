-- V89: 앱 마스터 등급 (조직 관리자 위)
--
-- 문제
--   팀 모듈(세팅 정보 등)이 꺼진 팀에서는 조직 관리자도 그 기능을 볼 수 없다.
--   조직 관리자는 여러 명일 수 있어 조직 관리자에게 예외를 주면 모두에게 열린다.
--
-- 변경
--   등급: 앱 마스터 > 조직 관리자 > 팀 관리자 > 팀원 > 뷰어
--   1. public.app_masters(email) — 앱 마스터는 조직 관리자 행이 있어야 한다 (FK, 조직 관리자 권한을 그대로 쓴다)
--      브라우저 접근 없음 (RLS 켜고 정책 없음, anon·authenticated 권한 회수). 지정·해제는 SQL 로만 한다.
--   2. public.app_is_app_master() — 호출자 JWT 이메일이 앱 마스터인지 (identity_is_organization_admin 과 같은 방식)
--   3. app_team_module_enabled(V78) — 앱 마스터는 꺼진 모듈도 통과한다 (본인이 속한 팀에서만 — 팀 격리 정책은 그대로)
--      service_role 경로(크론)는 JWT 가 없어 예외가 적용되지 않는다 — 팀 설정 그대로
--   4. admin_set_account_status(V72) — 앱 마스터 계정은 정지할 수 없다 (나머지 동작은 V72 그대로)
--
-- 적용 순서: **이 파일을 먼저 적용한 뒤 앱을 배포한다.** (앱은 app_masters 가 없으면 앱 마스터 없음으로 동작한다)
-- 적용 후: 앱 마스터 지정은 하단 "지정" 주석을 이메일만 바꿔 실행한다 (이메일은 저장소에 쓰지 않는다).
-- 롤백: 하단 "롤백" 주석 참고.

-- ═══ 사전 조회 (적용 전, 읽기 전용) ═══════════════════════════════════════════
-- select email from public.organization_admins order by email;
-- select pg_get_functiondef('public.app_team_module_enabled(text, text)'::regprocedure);   → V78 정의

begin;

-- ═══ 1. 앱 마스터 테이블 ══════════════════════════════════════════════════════
create table if not exists public.app_masters (
    email text primary key references public.organization_admins(email) on delete cascade,
    created_at timestamptz not null default now(),
    check (email = lower(email))
);

alter table public.app_masters enable row level security;
revoke all on table public.app_masters from public, anon, authenticated;

-- ═══ 2. 앱 마스터 판정 ════════════════════════════════════════════════════════
create or replace function public.app_is_app_master()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1
        from public.app_masters am
        where am.email = lower(coalesce(auth.jwt() ->> 'email', ''))
    );
$$;

revoke all on function public.app_is_app_master() from public, anon;
grant execute on function public.app_is_app_master() to authenticated;

-- ═══ 3. 모듈 판정 — 앱 마스터 예외 ════════════════════════════════════════════
create or replace function public.app_team_module_enabled(p_team_id text, p_module text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select public.app_is_app_master() or case
        when not exists (select 1 from public.team_modules where team_id = p_team_id) then true
        else exists (
            select 1 from public.team_modules
             where team_id = p_team_id and module = p_module and enabled
        )
    end
$$;

revoke all on function public.app_team_module_enabled(text, text) from public, anon;
grant execute on function public.app_team_module_enabled(text, text) to authenticated;

-- ═══ 4. 계정 정지 — 앱 마스터 보호 (V72 정의 + 앱 마스터 검사) ═══════════════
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

    if p_suspend and exists (select 1 from public.app_masters am where am.email = v_email) then
        raise exception '앱 마스터 계정은 정지할 수 없습니다.' using errcode = '42501';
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

-- ═══ 5. 확인 ══════════════════════════════════════════════════════════════════
do $$
begin
    if has_table_privilege('authenticated', 'public.app_masters', 'select')
       or has_table_privilege('anon', 'public.app_masters', 'select') then
        raise exception 'V89 중단: 브라우저 역할이 app_masters 를 읽을 수 있다';
    end if;
    if not has_function_privilege('authenticated', 'public.app_team_module_enabled(text, text)', 'execute') then
        raise exception 'V89 중단: authenticated 가 app_team_module_enabled 를 실행할 수 없다 (모듈 가드 정책이 전부 실패한다)';
    end if;
    if not has_function_privilege('authenticated', 'public.app_is_app_master()', 'execute') then
        raise exception 'V89 중단: authenticated 가 app_is_app_master 를 실행할 수 없다';
    end if;
    if has_function_privilege('authenticated', 'public.admin_set_account_status(text, boolean, text)', 'execute') then
        raise exception 'V89 중단: authenticated 가 admin_set_account_status 를 실행할 수 있다';
    end if;
end;
$$;

commit;

-- ═══ 지정 (적용 후, 이메일만 바꿔 실행) ═══════════════════════════════════════
-- 조직 관리자 행이 먼저 있어야 한다 (없으면 FK 오류).
-- insert into public.app_masters (email) values (lower('여기에_이메일')) on conflict do nothing;
-- select email, created_at from public.app_masters;
-- 해제: delete from public.app_masters where email = lower('여기에_이메일');

-- ═══ 롤백 ═══════════════════════════════════════════════════════════════════
-- 앱을 먼저 이전 버전으로 되돌린 뒤 실행한다.
-- app_team_module_enabled: db/V78 의 2번 블록을 다시 실행 (앱 마스터 예외 제거)
-- admin_set_account_status: db/V72 를 다시 실행
-- drop function if exists public.app_is_app_master();
-- drop table if exists public.app_masters;
