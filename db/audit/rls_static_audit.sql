-- RLS 정적 점검 — 팀 격리를 무너뜨리는 정책·함수·뷰 구조를 찾는다
--
-- 목적
--   V74(저장소 밖 true 정책)처럼 "정책 구조상 뚫린 곳"을 카탈로그만 읽어 찾는다.
--   실제 차단 동작(다른 팀 행 조회·쓰기·RPC)은 확인하지 못한다 — 그건 일회용 DB 에서 하는 동작 테스트 몫이다.
--
-- 실행
--   Supabase 대시보드 > SQL Editor 에 이 파일 전체를 붙여 넣고 실행한다. 결과 표 하나가 나온다.
--   읽기 전용이다 (SELECT 하나, 객체를 만들거나 바꾸지 않음). 마이그레이션이 아니라 V 번호가 없다.
--   행이 없으면 통과. 행마다 심각도·점검·대상·내용을 보고 판단한다.
--
-- 심각도
--   1_높음  팀 격리가 깨졌을 가능성이 크다 — 바로 확인
--   2_검토  의도한 것일 수 있다 — 근거를 확인하고 의도면 아래 "의도된 예외"에 적는다
--   3_참고  위험은 아니지만 목록으로 알아둘 것 (RLS 켜짐 + 정책 없음 = service_role 전용)
--
-- 점검 항목
--   A rls_disabled           public 테이블인데 RLS 가 꺼져 있다
--   B open_policy            anon·authenticated(또는 public)에 조건이 true 인 PERMISSIVE 정책
--   C no_condition_policy    USING·WITH CHECK 가 모두 없는 PERMISSIVE 정책 (참고 — 아무 행도 통과시키지 않는 죽은 정책, 2026-11-11 확인)
--   D anon_policy            anon(또는 public) 역할에 열린 정책 — 앱은 로그인 전용
--   E team_policy_no_scope   team_id 가 있는 테이블의 PERMISSIVE 정책인데 팀·본인 조건 함수를 쓰지 않는다
--   F module_guard_missing   V78·V80 모듈 가드(RESTRICTIVE + app_team_module_enabled)가 없다
--   G definer_no_search_path SECURITY DEFINER 함수에 search_path 고정이 없다
--   H definer_anon_execute   anon 이 실행할 수 있는 SECURITY DEFINER 함수
--   I definer_no_auth_check  authenticated 가 실행할 수 있는 SECURITY DEFINER 함수인데 본문에 auth.uid()·app_ 판정이 없다
--   J view_bypasses_rls      anon·authenticated 가 읽을 수 있는 뷰인데 security_invoker 가 꺼져 있다 (소유자 권한으로 RLS 우회)
--   K matview_readable       anon·authenticated 가 읽을 수 있는 materialized view (RLS 자체가 없음)
--   L rls_no_policy          RLS 켜짐 + 정책 없음 (참고)
--
-- 의도된 예외 (확인 후 여기에 적는다 — 2_검토 행을 정리할 때 근거로 쓴다)
--   B notifications read all          팀 구분 없는 버전 공지 (V74 에서 유지 결정) → 3_참고 로 표시
--   B permissions readable by members 권한 목록 조회용 (V74 에서 유지 결정) → 3_참고 로 표시
--   E admin_audit_logs·agent_accessibility_mission_snoozes·players — auth.jwt() email 로 본인·관리자를 판정 (2026-11-11 확인)
--   H app_*·identity_* 판정 함수 — anon 은 jwt 가 없어 false·빈 결과만 받는다
--
-- 주의: revoke ... from public 만으로는 anon·authenticated 실행권이 남는다.
--   Supabase 는 public 스키마 새 함수에 anon·authenticated 실행권을 직접 준다 (default privileges).
--   service_role 전용 함수는 from public, anon, authenticated 로 회수한다.

with
policy_rows as (
    select p.tablename,
           p.policyname,
           p.permissive,
           p.cmd,
           p.roles,
           coalesce(p.qual, '') as qual,
           coalesce(p.with_check, '') as with_check
      from pg_policies p
     where p.schemaname = 'public'
),
client_policies as (
    -- 브라우저(anon key + 세션)가 타는 역할에 걸린 정책
    select *
      from policy_rows
     where roles && array['public', 'anon', 'authenticated']::name[]
),
team_tables as (
    select c.relname as tablename
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid
     where n.nspname = 'public'
       and c.relkind in ('r', 'p')
       and a.attname = 'team_id'
       and not a.attisdropped
),
module_guard_expected(tablename, module) as (
    values
        ('quests', 'gamification'),
        ('seasons', 'gamification'),
        ('season_records', 'gamification'),
        ('season_awards', 'gamification'),
        ('attendance', 'gamification'),
        ('accessibility', 'accessibility'),
        ('agent_accessibility_mission_snoozes', 'accessibility'),
        ('tasks', 'tasks'),
        ('briefings', 'report'),
        ('briefing_tasks', 'report'),
        ('assignments', 'report')
),
definer_functions as (
    select p.oid,
           p.oid::regprocedure::text as signature,
           p.prosrc,
           coalesce(p.proconfig, '{}'::text[]) as proconfig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prosecdef
       and p.prokind = 'f'
       and p.prorettype <> 'trigger'::regtype
       -- 확장이 만든 함수는 제외
       and not exists (
           select 1 from pg_depend d
            where d.classid = 'pg_proc'::regclass
              and d.objid = p.oid
              and d.deptype = 'e'
       )
),
findings(severity, check_name, target, detail) as (
    -- A
    select '1_높음', 'A rls_disabled', c.relname::text, 'RLS 꺼짐'
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relkind in ('r', 'p')
       and not c.relrowsecurity

    union all
    -- B
    select case when policyname = any (intended_open_policies) then '3_참고' else '1_높음' end,
           'B open_policy', tablename || '.' || policyname,
           cmd || ' / ' || array_to_string(roles, ',')
           || ' / using=' || coalesce(nullif(qual, ''), '-')
           || ' / check=' || coalesce(nullif(with_check, ''), '-')
           || case when policyname = any (intended_open_policies) then ' / 의도된 예외(V74)' else '' end
      from client_policies,
           (select array['notifications read all', 'permissions readable by members']::name[]
                   as intended_open_policies) x
     where permissive = 'PERMISSIVE'
       and (btrim(qual) in ('true', '(true)') or btrim(with_check) in ('true', '(true)'))

    union all
    -- C
    select '3_참고', 'C no_condition_policy', tablename || '.' || policyname,
           cmd || ' / ' || array_to_string(roles, ',')
      from client_policies
     where permissive = 'PERMISSIVE'
       and qual = ''
       and with_check = ''

    union all
    -- D
    select '2_검토', 'D anon_policy', tablename || '.' || policyname,
           cmd || ' / ' || array_to_string(roles, ',') || ' / ' || permissive
      from policy_rows
     where roles && array['public', 'anon']::name[]

    union all
    -- E
    select '2_검토', 'E team_policy_no_scope', cp.tablename || '.' || cp.policyname,
           cp.cmd || ' / using=' || coalesce(nullif(cp.qual, ''), '-')
           || ' / check=' || coalesce(nullif(cp.with_check, ''), '-')
      from client_policies cp
      join team_tables tt on tt.tablename = cp.tablename
     where cp.permissive = 'PERMISSIVE'
       and (cp.qual || ' ' || cp.with_check) !~
           'app_(member|writer|admin)_team_ids|app_is_team_(member|admin|writer)|app_owns_|app_my_player_id|auth\.uid\(\)'

    union all
    -- F
    select '1_높음', 'F module_guard_missing', e.tablename, e.module || ' 모듈 가드 없음'
      from module_guard_expected e
     where to_regclass('public.' || e.tablename) is not null
       and not exists (
           select 1 from policy_rows pr
            where pr.tablename = e.tablename
              and pr.permissive = 'RESTRICTIVE'
              and (pr.qual || ' ' || pr.with_check) like '%app_team_module_enabled%'
       )

    union all
    -- G
    select '1_높음', 'G definer_no_search_path', f.signature, 'set search_path 없음'
      from definer_functions f
     where not exists (select 1 from unnest(f.proconfig) cfg where cfg like 'search_path=%')

    union all
    -- H
    select '2_검토', 'H definer_anon_execute', f.signature, 'anon 실행 가능'
      from definer_functions f
     where has_function_privilege('anon', f.oid, 'execute')

    union all
    -- I
    -- 호출자 판정 = auth.uid()·auth.jwt()·request.jwt 설정 또는 그것을 쓰는 판정 함수(app_*·identity_*) 호출
    select '2_검토', 'I definer_no_auth_check', f.signature, '본문에 호출자 판정 없음'
      from definer_functions f
     where has_function_privilege('authenticated', f.oid, 'execute')
       and f.prosrc !~ 'auth\.(uid|jwt)\(\)|request\.jwt|app_[a-z_]+\(|identity_[a-z_]+\('

    union all
    -- J
    select '1_높음', 'J view_bypasses_rls', c.relname::text, 'security_invoker 꺼짐'
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relkind = 'v'
       and not coalesce(
           (select option_value::boolean
              from pg_options_to_table(c.reloptions)
             where option_name = 'security_invoker'),
           false)
       and (has_table_privilege('anon', c.oid, 'select')
            or has_table_privilege('authenticated', c.oid, 'select'))

    union all
    -- K
    select '1_높음', 'K matview_readable', c.relname::text, 'materialized view 는 RLS 없음'
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relkind = 'm'
       and (has_table_privilege('anon', c.oid, 'select')
            or has_table_privilege('authenticated', c.oid, 'select'))

    union all
    -- L
    select '3_참고', 'L rls_no_policy', c.relname::text, 'service_role 전용'
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relkind in ('r', 'p')
       and c.relrowsecurity
       and not exists (select 1 from policy_rows pr where pr.tablename = c.relname)
)
select severity as 심각도, check_name as 점검, target as 대상, detail as 내용
  from findings
 order by severity, check_name, target;
