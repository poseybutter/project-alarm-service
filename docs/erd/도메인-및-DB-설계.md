# 도메인 및 DB 설계

> 버전 : v0.2.0\
> 수정일 : 2026.12.15

`public` 스키마의 테이블·관계·RLS·함수를 정리한다. 설계 배경은 [설계 결정](../설계-결정.md), 접근 경로는 [아키텍처](../아키텍처.md)에 있다.

| 항목 | 내용 |
| --- | --- |
| 기준 | 운영 DB 조회(2026.11.02) + 이후 적용한 V75~V96 마이그레이션 파일 |
| 조회 범위 | 컬럼·제약·인덱스·RLS 정책·함수 시그니처. 함수 본문·뷰·트리거 연결은 제외 |
| 초기 스키마 | `db/` 는 V11 부터라 초기 테이블의 `CREATE TABLE` 이 없다. 현재 구조는 이 문서가 기준 |
| 검증 | `src/shared/server/db-docs-sync.test.ts` 가 `db/` 에서 만든 테이블이 3장 목록에 있는지 검사 |

## 1. 공통 규칙

| 항목 | 규칙 |
| --- | --- |
| DB | Supabase PostgreSQL. 앱 테이블은 `public` 스키마 |
| 변경 | `db/V<번호>_<설명>.sql` 로만 한다. 스키마를 바꾸면 같은 PR 에서 이 문서를 고친다 |
| 팀 구분 | `team_id`(text). `teams` FK 가 있는 테이블과 없는 테이블이 섞여 있다 |
| 사용자 참조 | 신규 기준은 `profile_id`. 레거시 업무 테이블은 `player_id` 와 이름 사본 `member` 를 함께 둔다 ([D2](../설계-결정.md#d2-players-호환을-유지하는-단계적-정규화), [D3](../설계-결정.md#d3-팀-안의-사용자-판정은-활성-멤버십)) |
| 암호문 | `encrypted_*` 컬럼은 서버에서 암호화한 값이다 |
| RLS | 모든 테이블에서 켜져 있다. 정책이 없는 테이블은 service role 로만 접근한다 |
| 표기 | NULL 칸의 N 은 NOT NULL, Y 는 NULL 허용이다. 타입은 PostgreSQL 내부 이름이며 `_text` 는 `text[]` 이다 |
| 미확인 | 기본값이 빈 `id` 의 identity 여부는 조회 항목에 없었다 |

## 2. ERD

관계선은 실제 FK 만 그린다. 속성은 `id`·키 컬럼·`team_id` 만 적는다 (전체 컬럼은 4장). `team_id` 는 FK 가 없는 테이블도 있다.

### 2.1 식별·권한

```mermaid
erDiagram
    auth_users |o--o| profiles : auth_user_id
    profiles ||--o{ team_memberships : joins
    teams ||--o{ team_memberships : contains
    roles ||--o{ team_memberships : grants
    teams |o--o{ roles : owns
    roles ||--o{ role_permissions : has
    permissions ||--o{ role_permissions : included
    profiles ||--o{ access_requests : requests
    teams |o--o{ access_requests : targets
    profiles ||--o{ totp_secrets : enrolls
    teams ||--o{ totp_secrets : scopes
    profiles ||--o{ member_credentials : owns
    teams ||--o{ member_credentials : scopes
    teams ||--o{ team_modules : enables
    teams |o--o{ invitations : invites
    teams |o--o{ admin_audit_logs : records
    organization_admins ||--o| app_masters : promotes
    profiles {
        uuid id
        uuid auth_user_id FK,UK
        text email UK
        int8 legacy_primary_player_id UK
    }
    team_memberships {
        uuid id
        uuid profile_id FK
        text team_id FK
        int8 legacy_player_id UK
        uuid role_id FK
    }
    teams {
        text id
    }
    roles {
        uuid id
        text team_id FK
    }
    role_permissions {
        uuid role_id FK
        text permission_key FK
    }
    access_requests {
        uuid id
        uuid profile_id FK
        text assigned_team_id FK
    }
    totp_secrets {
        int8 id
        uuid profile_id FK
        text team_id FK
    }
    member_credentials {
        int8 id
        text team_id FK
        uuid profile_id FK
    }
    team_modules {
        text team_id FK
    }
    invitations {
        int8 id
        text team_id FK
        text code UK
    }
    admin_audit_logs {
        uuid id
        text team_id FK
    }
    app_masters {
        text email PK,FK
    }
```

### 2.2 업무·보고

```mermaid
erDiagram
    players |o--o{ tasks : assigned
    projects |o--o{ tasks : groups
    players |o--o{ quests : owns
    projects |o--o{ quests : groups
    tasks |o--o{ quests : splits
    players |o--o{ attendance : checks
    players |o--o{ accessibility : assigned
    projects |o--o{ accessibility : targets
    briefings |o--o{ briefing_tasks : includes
    tasks |o--o{ briefing_tasks : reported
    teams |o--o{ briefing_tasks : scopes
    projects |o--o{ project_field_definitions : defines
    teams ||--o{ project_field_definitions : scopes
    project_field_definitions ||--o{ project_field_values : fills
    projects ||--o{ project_field_values : stores
    teams ||--o{ project_field_values : scopes
    teams ||--o{ report_embed_tokens : embeds
    profiles |o--o{ report_embed_tokens : issues
    teams ||--o{ report_embed_styles : decorates
    profiles |o--o{ report_embed_styles : edits
    teams ||--o{ report_embed_snapshots : freezes
    profiles |o--o{ report_embed_snapshots : retakes
    teams ||--o{ project_inspections : scopes
    project_inspections ||--o{ project_inspection_targets : targets
    projects ||--o{ project_inspection_targets : inspected
    project_inspection_targets |o--o{ project_inspection_logs : records
    players {
        int8 id
        text team_id
    }
    tasks {
        int8 id
        text team_id
        int8 player_id FK
        int8 project_id FK
    }
    projects {
        int8 id
        text team_id
    }
    quests {
        int8 id
        int4 task_id FK
        text team_id
        int8 player_id FK
        int8 project_id FK
    }
    attendance {
        int4 id
        text team_id
        int8 player_id FK
    }
    accessibility {
        int8 id
        text team_id
        int8 project_id FK
        int8 player_id FK
    }
    briefings {
        int8 id
        text team_id
    }
    briefing_tasks {
        int8 id
        int8 briefing_id FK
        int8 task_id FK
        text team_id FK
    }
    teams {
        text id
    }
    project_field_definitions {
        int8 id
        text team_id FK
        int8 project_id FK
    }
    project_field_values {
        int8 id
        text team_id FK
        int8 project_id FK
        int8 field_def_id FK
    }
    report_embed_tokens {
        int8 id
        text team_id FK,UK
        text token_hash UK
        uuid created_by FK
    }
    profiles {
        uuid id
        uuid auth_user_id FK,UK
        text email UK
        int8 legacy_primary_player_id UK
    }
    report_embed_styles {
        text team_id PK,FK
        date period_start PK
        uuid updated_by FK
    }
    report_embed_snapshots {
        text team_id PK,FK
        date period_start PK
        uuid taken_by FK
    }
    project_inspections {
        int8 id
        text team_id FK
    }
    project_inspection_targets {
        int8 id
        int8 inspection_id FK
        int8 project_id FK
        text team_id FK
    }
    project_inspection_logs {
        int8 id
        int8 target_id FK
        int8 inspection_id FK
        int8 project_id FK
        text team_id FK
    }
```

### 2.3 게임화·알림

```mermaid
erDiagram
    teams ||--o{ seasons : runs
    seasons ||--o{ season_records : ranks
    seasons ||--o{ season_awards : awards
    teams ||--o{ season_records : scopes
    teams ||--o{ season_awards : scopes
    players |o--o{ season_records : earns
    players |o--o{ season_awards : earns
    players ||--o{ level_up_notification_events : levels
    players |o--o{ notification_reads : reads
    notifications |o--o{ notification_reads : read
    agent_suggestions |o--o{ agent_notification_deliveries : delivers
    players |o--o{ refresh_tokens : legacy
    teams {
        text id
    }
    seasons {
        int4 id
        text team_id FK
    }
    season_records {
        int4 id
        int4 season_id FK
        text team_id FK
        int8 player_id FK
    }
    season_awards {
        int4 id
        int4 season_id FK
        text team_id FK
        int8 player_id FK
    }
    players {
        int8 id
        text team_id
    }
    level_up_notification_events {
        int8 id
        text team_id
        int8 player_id FK
    }
    notification_reads {
        int8 id
        int8 player_id FK
        int8 notification_id FK
    }
    notifications {
        int8 id
    }
    agent_suggestions {
        int8 id
        text team_id
    }
    agent_notification_deliveries {
        int8 id
        text team_id
        int8 suggestion_id FK
    }
    refresh_tokens {
        int8 id
        int8 player_id FK
        text token UK
    }
```

`agent_*` 테이블의 `team_id` 와 `member`·`email` 은 FK 가 없다.

## 3. 테이블 목록

| 테이블 | 분류 | 컬럼 수 | 목적 |
| --- | --- | ---: | --- |
| `profiles` | 식별·권한 | 13 | 사람 단위 계정. Supabase Auth 사용자와 1:1 |
| `teams` | 식별·권한 | 14 | 팀 |
| `team_memberships` | 식별·권한 | 11 | 프로필의 팀 소속과 역할. 사용자 판정 기준 |
| `players` | 식별·권한 | 23 | 팀별 구성원 레거시 행. 점수·업무 참조 대상 |
| `organization_admins` | 식별·권한 | 3 | 조직 관리자 이메일 목록 |
| `app_masters` | 식별·권한 | 2 | 앱 마스터 이메일 목록. 조직 관리자 중 지정 |
| `roles` | 식별·권한 | 10 | 시스템·팀 역할 |
| `permissions` | 식별·권한 | 6 | 권한 키 목록 |
| `role_permissions` | 식별·권한 | 3 | 역할-권한 연결 |
| `access_requests` | 식별·권한 | 13 | 팀 접근 요청과 심사 |
| `team_modules` | 식별·권한 | 3 | 팀별 기능 사용 여부 |
| `totp_secrets` | 식별·권한 | 10 | 프로필·팀별 TOTP 시크릿(암호문)과 잠금 상태 |
| `member_credentials` | 식별·권한 | 10 | 구성원 계정 정보(비밀번호 암호문) |
| `member_credential_audit_logs` | 식별·권한 | 6 | 계정 정보 열람·변경 감사 로그 |
| `invitations` | 식별·권한 | 11 | 초대 코드 |
| `invite_attempts` | 식별·권한 | 3 | 초대 코드 시도 기록 |
| `refresh_tokens` | 식별·권한 | 5 | 레거시 리프레시 토큰 |
| `projects` | 업무·보고 | 17 | 프로젝트 |
| `tasks` | 업무·보고 | 29 | 업무 |
| `quests` | 업무·보고 | 13 | 개인 퀘스트 |
| `attendance` | 업무·보고 | 7 | 일별 출석·활동 수 |
| `accessibility` | 업무·보고 | 15 | 접근성 심사 항목 |
| `assignments` | 업무·보고 | 10 | 담당 배정 |
| `briefings` | 업무·보고 | 18 | 주간 보고 |
| `briefing_tasks` | 업무·보고 | 7 | 주간 보고에 넣은 업무별 편집본. V88 부터 앱이 쓰지 않음 |
| `report_embed_tokens` | 업무·보고 | 9 | 노션 임베드용 팀 리포트 토큰(해시). 주별 링크(기간). V91·V94 |
| `report_embed_styles` | 업무·보고 | 5 | 노션 임베드 꾸밈(팀 × 리포트 기간, 그 주 저장분이 없으면 앞선 주를 이어받음). V92 |
| `report_embed_snapshots` | 업무·보고 | 6 | 노션 임베드 끝난 기간 저장본(팀 × 리포트 기간 업무 카드). V95 |
| `project_inspections` | 업무·보고 | 7 | 프로젝트 점검 항목(일회성). V93 |
| `project_inspection_targets` | 업무·보고 | 9 | 점검 항목별 대상 프로젝트와 상태·점검일. V93 |
| `project_inspection_logs` | 업무·보고 | 11 | 점검 상태·점검일·메모 변경 이력(트리거 기록). V93 |
| `project_field_definitions` | 업무·보고 | 11 | 프로젝트 커스텀 필드 정의 |
| `project_field_values` | 업무·보고 | 8 | 프로젝트 커스텀 필드 값 |
| `project_field_history` | 업무·보고 | 12 | 프로젝트 필드 변경 이력 |
| `project_field_audit_logs` | 업무·보고 | 7 | secret 필드 열람·변경 감사 로그 |
| `seasons` | 게임화 | 9 | 팀별 시즌 |
| `season_records` | 게임화 | 10 | 시즌 최종 순위 |
| `season_awards` | 게임화 | 9 | 시즌 수상 |
| `level_up_notification_events` | 게임화 | 8 | 레벨업 알림 대기열 |
| `agent_suggestions` | 에이전트·알림 | 16 | 에이전트 제안 |
| `agent_notification_deliveries` | 에이전트·알림 | 12 | 알림 발송 기록 |
| `agent_member_notification_settings` | 에이전트·알림 | 10 | 구성원 알림 설정 |
| `agent_member_webhooks` | 에이전트·알림 | 7 | 구성원 Google Chat 웹훅 |
| `agent_team_webhooks` | 에이전트·알림 | 5 | 팀 Google Chat 웹훅 |
| `agent_calendar_connections` | 에이전트·알림 | 12 | 구성원 Google Calendar 연결 토큰 |
| `agent_calendar_events` | 에이전트·알림 | 13 | 동기화한 캘린더 일정 |
| `agent_member_calendar_settings` | 에이전트·알림 | 6 | 구성원별 캘린더 ID |
| `agent_team_calendar_settings` | 에이전트·알림 | 8 | 팀 공용 캘린더 설정과 재동기화 잠금 |
| `agent_personal_reminders` | 에이전트·알림 | 11 | 개인 리마인더 |
| `agent_accessibility_mission_snoozes` | 에이전트·알림 | 8 | 접근성 미션 다시 알림 |
| `notifications` | 에이전트·알림 | 6 | 팀 구분 없는 버전 공지 |
| `notification_reads` | 에이전트·알림 | 4 | 공지 읽음 기록 |
| `audit_logs` | 운영·감사 | 6 | 로그인 등 사용자 행동 로그 |
| `admin_audit_logs` | 운영·감사 | 10 | 관리자 변경 감사 로그 |
| `rate_limit_counters` | 운영·감사 | 3 | 공유 레이트리밋 카운터 |
| `relation_migration_exceptions` | 운영·감사 | 8 | 관계 컬럼 이전 중 매칭 실패 기록 |

## 4. 테이블 상세

### 4.1 식별·권한

#### profiles — 사람 단위 계정. Supabase Auth 사용자와 1:1

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | uuid | N | `gen_random_uuid()` |
| auth_user_id | uuid | Y |  |
| email | text | N |  |
| display_name | text | N |  |
| avatar_url | text | Y |  |
| bio | text | Y |  |
| job_role | text | Y |  |
| account_status | text | N | `'pending'` |
| legacy_primary_player_id | int8 | Y |  |
| created_at | timestamptz | N | `now()` |
| updated_at | timestamptz | N | `now()` |
| account_suspended_at | timestamptz | Y |  |
| account_suspended_by | text | Y |  |

- FK: `auth_user_id` → `auth.users.id` (SET NULL)
- UNIQUE: `auth_user_id` · `email` · `legacy_primary_player_id`
- CHECK: `account_status` IN (active, pending, suspended, rejected) · `email` 은 소문자

#### teams — 팀

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | text | N |  |
| name | text | N |  |
| domain | text | Y |  |
| created_at | timestamptz | Y | `now()` |
| icon | text | Y |  |
| description | text | Y |  |
| status | text | N | `'active'` |
| updated_at | timestamptz | N | `now()` |
| archived_at | timestamptz | Y |  |
| settings_pin_updated_at | timestamptz | Y |  |
| totp_required | bool | N | `false` |
| week_start_dow | int2 | N | `4` |
| report_start_dow | int2 | N | `4` |
| report_end_dow | int2 | N | `4` |

- CHECK: `week_start_dow`·`report_start_dow`·`report_end_dow` BETWEEN 0 AND 6 (0=일 … 6=토)
- 비고: `week_start_dow`(V85)는 V88 부터 리포트 기간·편집 허용 판정에 쓰지 않고 롤백 대비로 남겨 둔다. 리포트 기간은 `report_start_dow`·`report_end_dow`(V88)가 정한다

#### team_memberships — 프로필의 팀 소속과 역할. 사용자 판정 기준

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | uuid | N | `gen_random_uuid()` |
| profile_id | uuid | N |  |
| team_id | text | N |  |
| role | text | N | `'member'` |
| status | text | N | `'active'` |
| is_default | bool | N | `false` |
| legacy_player_id | int8 | Y |  |
| joined_at | timestamptz | N | `now()` |
| updated_at | timestamptz | N | `now()` |
| role_id | uuid | N | `default_team_membership_role_id()` |
| sort_order | int4 | N |  |

- FK: `profile_id` → `profiles.id` (CASCADE) · `team_id` → `teams.id` (RESTRICT) · `role_id` → `roles.id` (RESTRICT)
- UNIQUE: `(profile_id, team_id)` · `legacy_player_id` · `profile_id WHERE is_default`
- CHECK: `role` IN (admin, member, viewer) · `status` IN (active, suspended)
- 인덱스: `(team_id, sort_order, id)` · `role_id` · `(team_id, status)`

#### players — 팀별 구성원 레거시 행. 점수·업무 참조 대상

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| name | text | N |  |
| exp | int4 | Y | `0` |
| month_exp | int4 | Y | `0` |
| level | int4 | Y | `1` |
| icons | _text | Y | `'{}'` |
| attend_last | text | Y |  |
| attend_streak | int4 | Y | `0` |
| created_at | timestamptz | Y | `now()` |
| avatar_url | text | Y |  |
| total_done | int4 | Y | `0` |
| urgent_done | int4 | Y | `0` |
| on_time_done | int4 | Y | `0` |
| role | text | Y | `'member'` |
| week_exp | int4 | Y | `0` |
| team_id | text | Y |  |
| email | text | Y |  |
| password | text | Y |  |
| status | text | Y | `'active'` |
| bio | text | Y |  |
| job_role | text | Y |  |
| sort_order | int4 | N |  |
| last_week_exp | int4 | N | `0` |

- UNIQUE: `(team_id, lower(email)) WHERE team_id IS NOT NULL` · `(team_id, name)`
- 인덱스: `(team_id, sort_order, id)`
- 비고: `team_id` 에 FK 없음. `last_week_exp`(V87)는 주간 초기화 직전 `week_exp` 이며 점수 가드 대상이다. `email` 은 service_role·JWT 없는 컨텍스트가 아니면 바꿀 수 없습니다(V87 `guard_player_foreign_profile_fields`)

#### organization_admins — 조직 관리자 이메일 목록

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| email | text | N |  |
| assigned_by | text | Y |  |
| created_at | timestamptz | N | `now()` |

- CHECK: `email` 은 소문자

#### app_masters — 앱 마스터 이메일 목록. 조직 관리자 중 지정

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| email | text | N |  |
| created_at | timestamptz | N | `now()` |

- PK: `email`
- FK: `email` → `organization_admins.email` (CASCADE)
- CHECK: `email` 은 소문자
- 비고: V89. anon·authenticated 권한을 회수했고 정책이 없다. 지정·해제는 SQL 로만 한다

#### roles — 시스템·팀 역할

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | uuid | N | `gen_random_uuid()` |
| team_id | text | Y |  |
| role_key | text | N |  |
| name | text | N |  |
| description | text | Y |  |
| is_system | bool | N | `false` |
| status | text | N | `'active'` |
| created_by_email | text | Y |  |
| created_at | timestamptz | N | `now()` |
| updated_at | timestamptz | N | `now()` |

- FK: `team_id` → `teams.id` (RESTRICT)
- UNIQUE: `(COALESCE(team_id, '__system__'), role_key)`
- CHECK: 시스템 역할은 `team_id` NULL · `role_key` 정규식 · `status` IN (active, archived)
- 인덱스: `(team_id, status)`

#### permissions — 권한 키 목록

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| key | text | N |  |
| name | text | N |  |
| description | text | Y |  |
| category | text | N |  |
| risk_level | text | N | `'normal'` |
| created_at | timestamptz | N | `now()` |

- CHECK: `risk_level` IN (normal, sensitive, critical)

#### role_permissions — 역할-권한 연결

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| role_id | uuid | N |  |
| permission_key | text | N |  |
| created_at | timestamptz | N | `now()` |

- FK: `role_id` → `roles.id` (CASCADE) · `permission_key` → `permissions.key` (RESTRICT)

#### access_requests — 팀 접근 요청과 심사

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | uuid | N | `gen_random_uuid()` |
| profile_id | uuid | N |  |
| requested_team_id | text | Y |  |
| assigned_team_id | text | Y |  |
| requested_role | text | N | `'member'` |
| assigned_role | text | Y |  |
| reason | text | Y |  |
| status | text | N | `'pending'` |
| source | text | N | `'google_oauth'` |
| reviewed_by_email | text | Y |  |
| requested_at | timestamptz | N | `now()` |
| reviewed_at | timestamptz | Y |  |
| updated_at | timestamptz | N | `now()` |

- FK: `profile_id` → `profiles.id` (CASCADE) · `requested_team_id`, `assigned_team_id` → `teams.id` (SET NULL)
- UNIQUE: `profile_id WHERE status = 'pending'`
- CHECK: `status` IN (pending, approved, rejected, cancelled) · `requested_role` IN (member, viewer) · `assigned_role` IN (admin, member, viewer)
- 인덱스: `(requested_team_id, status)` · `(status, requested_at DESC)`

#### team_modules — 팀별 기능 사용 여부

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| team_id | text | N |  |
| module | text | N |  |
| enabled | bool | N | `true` |

- FK: `team_id` → `teams.id` (CASCADE)
- CHECK: `module` IN (tasks, report, gamification, agent, manage, accessibility, setting_info, credentials) — `accessibility` 는 V78, `setting_info`·`credentials` 는 V83
- 비고: 팀에 모듈 행이 하나도 없으면 모든 모듈이 켜진 것으로 본다. 행이 있으면 행이 없는 모듈은 꺼진 것으로 봅니다(`app_team_module_enabled`)

#### totp_secrets — 프로필·팀별 TOTP 시크릿(암호문)과 잠금 상태

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| profile_id | uuid | N |  |
| team_id | text | N |  |
| encrypted_secret | text | N |  |
| verified_at | timestamptz | Y |  |
| created_at | timestamptz | N | `now()` |
| updated_at | timestamptz | N | `now()` |
| last_used_step | int8 | Y |  |
| failed_attempts | int4 | N | `0` |
| locked_until | timestamptz | Y |  |

- FK: `profile_id` → `profiles.id` (CASCADE) · `team_id` → `teams.id` (CASCADE)
- UNIQUE: `(profile_id, team_id)`

#### member_credentials — 구성원 계정 정보(비밀번호 암호문)

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| team_id | text | N |  |
| profile_id | uuid | N |  |
| label | text | N |  |
| login_id | text | Y |  |
| encrypted_pw | text | Y |  |
| notes | text | Y |  |
| sort_order | int4 | N | `0` |
| created_at | timestamptz | N | `now()` |
| updated_at | timestamptz | N | `now()` |

- FK: `team_id` → `teams.id` (CASCADE) · `profile_id` → `profiles.id` (CASCADE)
- 인덱스: `(team_id, profile_id, sort_order)`

#### member_credential_audit_logs — 계정 정보 열람·변경 감사 로그

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| team_id | text | N |  |
| credential_id | int8 | N |  |
| action | text | N |  |
| actor_email | text | N |  |
| created_at | timestamptz | N | `now()` |

- CHECK: `action` IN (view, create, update, delete)
- 인덱스: `(team_id, created_at DESC)`
- 비고: 이력 보존을 위해 FK 없음

#### invitations — 초대 코드

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N | `시퀀스` |
| team_id | text | Y |  |
| code | text | N |  |
| expires_at | timestamptz | N |  |
| used | bool | Y | `false` |
| created_by | text | Y |  |
| created_at | timestamptz | Y | `now()` |
| issued_by | text | Y |  |
| issued_at | timestamptz | N | `now()` |
| used_by | text | Y |  |
| used_at | timestamptz | Y |  |

- FK: `team_id` → `teams.id`
- UNIQUE: `code`
- 인덱스: `lower(code)` · `(used, expires_at)` · `team_id`

#### invite_attempts — 초대 코드 시도 기록

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| ip | text | N |  |
| attempted_at | timestamptz | N | `now()` |

- 인덱스: `(ip, attempted_at DESC)`

#### refresh_tokens — 레거시 리프레시 토큰

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N | `시퀀스` |
| player_id | int8 | Y |  |
| token | text | N |  |
| expires_at | timestamptz | N |  |
| created_at | timestamptz | Y | `now()` |

- FK: `player_id` → `players.id` (CASCADE)
- UNIQUE: `token`

### 4.2 업무·보고

#### projects — 프로젝트

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| name | text | N |  |
| client | text | Y |  |
| type | text | Y |  |
| created_at | timestamptz | N | `now()` |
| member | text | Y |  |
| language | text | Y |  |
| pm | text | Y |  |
| developer | text | Y |  |
| designer | text | Y |  |
| prev_member | text | Y |  |
| frequency | text | Y |  |
| note | text | Y |  |
| members | _text | Y | `'{}'` |
| is_archived | bool | Y | `false` |
| team_id | text | Y |  |
| field_order | jsonb | Y |  |

- UNIQUE: `(team_id, name)`
- 인덱스: `team_id`
- 비고: `team_id` 에 FK 없음

#### tasks — 업무

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| member | text | Y |  |
| type | text | Y |  |
| proj | text | Y |  |
| content | text | Y |  |
| status | text | N | `'대기'` |
| progress | int4 | N | `0` |
| workload | int4 | N | `0` |
| start_date | date | Y |  |
| end_date | date | Y |  |
| priority | text | Y | `''` |
| issue | text | Y | `''` |
| created_at | timestamptz | N | `now()` |
| is_plan | bool | Y | `false` |
| is_starred | bool | Y | `false` |
| is_excluded_today | bool | Y | `false` |
| team_id | text | Y |  |
| player_id | int8 | Y |  |
| project_id | int8 | Y |  |
| show_on_team_calendar | bool | N | `true` |
| team_calendar_event_id | text | Y |  |
| team_calendar_synced_at | timestamptz | Y |  |
| team_calendar_sync_error | text | Y |  |
| team_calendar_id | text | Y |  |
| content_items | jsonb | Y |  |
| team_calendar_item_event_ids | jsonb | Y |  |
| was_on_time | bool | Y |  |
| work_start | date | Y | 생성 컬럼 |
| work_end | date | Y | 생성 컬럼 |

- FK: `player_id` → `players.id` · `project_id` → `projects.id` (SET NULL)
- 인덱스: `player_id` (2개) · `project_id` · `(team_id, created_at DESC)` · `(team_id, member)` · `(team_id, player_id)` · `(team_id, project_id)` · `(team_id, team_calendar_event_id)` · `(team_id, work_start, work_end)`
- 비고: `team_id` 에 FK 없음. `member`·`proj` 는 이름 사본. `work_start`·`work_end`(V84)는 `task_work_range_bound(start_date, end_date, content_items, …)` 로 계산하는 STORED 생성 컬럼으로, 업무 기간과 세부 업무 작업 기간을 합친 범위이다. 쓰는 사용자가 식을 실행하므로 authenticated 실행권이 필요합니다(V86)

#### quests — 개인 퀘스트

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| member | text | N |  |
| proj | text | Y |  |
| content | text | N |  |
| status | text | N |  |
| end_date | date | Y |  |
| created_at | timestamptz | N | `now()` |
| task_id | int4 | Y |  |
| memo | text | Y |  |
| order_index | int4 | Y | `0` |
| team_id | text | Y |  |
| player_id | int8 | Y |  |
| project_id | int8 | Y |  |

- FK: `player_id` → `players.id` · `project_id` → `projects.id` (SET NULL) · `task_id` → `tasks.id` (SET NULL)
- 인덱스: `player_id` (2개) · `project_id` · `(team_id, member)` · `(team_id, player_id)` · `(team_id, project_id)`
- 비고: `task_id` 는 int4 인데 `tasks.id` 는 int8

#### attendance — 일별 출석·활동 수

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int4 | N | `시퀀스` |
| member | text | N |  |
| date | date | N |  |
| activity_count | int4 | Y | `1` |
| created_at | timestamptz | Y | `now()` |
| team_id | text | Y |  |
| player_id | int8 | Y |  |

- FK: `player_id` → `players.id`
- UNIQUE: `(team_id, member, date)`
- 인덱스: `player_id` (2개) · `(team_id, player_id)`

#### accessibility — 접근성 심사 항목

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| proj | text | N |  |
| member | text | Y |  |
| start_date | date | Y |  |
| end_date | date | Y |  |
| inspection_status | text | Y | `'미신청'` |
| note | text | Y |  |
| created_at | timestamptz | Y | `now()` |
| is_new | bool | Y | `false` |
| team_id | text | Y |  |
| project_id | int8 | Y |  |
| previous_inspection_status | text | Y |  |
| status_updated_at | timestamptz | Y |  |
| status_updated_by | text | Y |  |
| player_id | int8 | Y |  |

- FK: `player_id` → `players.id` (SET NULL) · `project_id` → `projects.id` (SET NULL)
- 인덱스: `player_id` · `project_id` · `(team_id, member)` · `(team_id, player_id)` · `(team_id, project_id)`

#### assignments — 담당 배정

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| type | text | N | `'프로젝트'` |
| name | text | N |  |
| members | _text | Y | `'{}'` |
| url | text | Y |  |
| period_note | text | Y |  |
| status | text | N | `'진행중'` |
| sort_order | int4 | Y | `0` |
| created_at | timestamptz | Y | `now()` |
| team_id | text | Y |  |

#### briefings — 주간 보고

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| week_start | date | N |  |
| project | text | Y |  |
| maintenance | text | Y |  |
| etc | text | Y |  |
| edited_by | text | Y |  |
| updated_at | timestamptz | Y | `now()` |
| notice | text | Y |  |
| is_locked | bool | Y | `false` |
| plan | text | Y |  |
| checklist | text | Y |  |
| okr | text | Y |  |
| team_id | text | N | `'ud2'` |
| in_progress | text | Y |  |
| waiting | text | Y |  |
| not_started | text | Y |  |
| done | text | Y |  |
| delayed | text | Y |  |

- UNIQUE: `(team_id, week_start)`
- 인덱스: `(team_id, updated_at DESC)`

#### briefing_tasks — 주간 보고에 넣은 업무

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| briefing_id | int8 | Y |  |
| task_id | int8 | Y |  |
| edited_content | text | Y |  |
| team_id | text | Y |  |
| created_at | timestamptz | Y | `now()` |
| updated_at | timestamptz | Y | `now()` |

- FK: `briefing_id` → `briefings.id` (CASCADE) · `task_id` → `tasks.id` (CASCADE) · `team_id` → `teams.id`
- UNIQUE: `(briefing_id, task_id)`
- 인덱스: `briefing_id` · `team_id`
- 비고: V88 이 업무별 브리핑 편집을 없애 쓰기 정책을 지웠다. 기존 행과 읽기 정책은 남아 있고 앱은 읽지 않는다

#### report_embed_tokens — 노션 임베드용 팀 리포트 토큰 (V91, 주별 링크 V94)

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N | identity |
| team_id | text | N |  |
| token_hash | text | N |  |
| created_by | uuid | Y |  |
| created_at | timestamptz | N | `now()` |
| revoked_at | timestamptz | Y |  |
| last_used_at | timestamptz | Y |  |
| period_start | date | Y |  |
| period_end | date | Y |  |

- FK: `team_id` → `teams.id` (CASCADE) · `created_by` → `profiles.id` (SET NULL)
- UNIQUE: `token_hash` · `team_id` WHERE `revoked_at IS NULL AND period_start IS NULL` (자동 링크 팀당 1개) · `(team_id, period_start)` WHERE `revoked_at IS NULL AND period_start IS NOT NULL` (주별 링크 팀 × 주당 1개) — V94 가 V91 의 팀당 1개 인덱스를 바꿈
- CHECK: `token_hash` 는 SHA-256 hex 64자 · 기간은 둘 다 비거나 둘 다 있고 `period_start ≤ period_end`, 14일 이내
- 비고: 원문 토큰은 저장하지 않는다. 발급·폐기·`last_used_at` 기록은 서버가 service role 로 한다. 리포트 모듈 가드는 없고 임베드 페이지가 모듈을 확인한다. 기간이 있는 링크는 그 주에 고정되어, 진행 중인 주는 열 때마다 그 주의 최신 업무를, 회의날이 지난 주는 저장본(`report_embed_snapshots`, V95)을 보여 주고, 기간이 없는 행은 V94 이전에 만든 "이번 기간(자동)" 링크이다. 새 발급은 주별로만 한다

#### report_embed_styles — 노션 임베드 꾸밈 (V92)

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| team_id | text | N |  |
| period_start | date | N |  |
| styles | jsonb | N | `{}` |
| updated_by | uuid | Y |  |
| updated_at | timestamptz | N | `now()` |

- PK: `team_id` · `period_start`
- FK: `team_id` → `teams.id` (CASCADE) · `updated_by` → `profiles.id` (SET NULL)
- CHECK: `styles` 는 JSON 객체, 64KB 이하
- 비고: 팀 관리자가 리포트 화면 모달에서 꾸민 배지·굵게·이모지·토글이다. 노션 임베드에만 보이고 업무 원본은 바꾸지 않는다. 형식은 앱 서버가 검사하고 저장은 서버가 service role 로 한다

#### report_embed_snapshots — 노션 임베드 끝난 기간 저장본 (V95)

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| team_id | text | N |  |
| period_start | date | N |  |
| period_end | date | N |  |
| tasks | jsonb | N | `[]` |
| taken_by | uuid | Y |  |
| taken_at | timestamptz | N | `now()` |

- PK: `team_id` · `period_start` · `period_end` (V96)
- FK: `team_id` → `teams.id` (CASCADE) · `taken_by` → `profiles.id` (SET NULL)
- CHECK: `period_start ≤ period_end`, 14일 이내 · `tasks` 는 JSON 배열, 2MB 이하
- 비고: 업무 상태 이력이 없어서, 회의날이 지난 기간의 임베드 업무 카드를 저장해 둔다. 크론(매일 00:05 KST)이 가장 최근에 끝난 기간을 없을 때만 저장하고(`taken_by` null), 팀 관리자가 「지금 상태로 다시 저장」으로 덮어쓴다. 저장은 서버가 service role 로 한다. 리포트 모듈 가드는 없고 임베드 페이지가 모듈을 확인한다

#### project_inspections — 프로젝트 점검 항목 (V93)

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N | identity |
| team_id | text | N |  |
| name | text | N |  |
| description | text | Y |  |
| created_by_name | text | Y |  |
| created_at | timestamptz | N | `now()` |
| closed_at | timestamptz | Y |  |

- FK: `team_id` → `teams.id` (CASCADE)
- UNIQUE: `(team_id, name)`
- CHECK: `name` 1~50자 · `description` 500자 이하
- 비고: 반복 점검이면 항목을 새로 만든다. 삭제 권한 없이 `closed_at` 으로 종료한다. 작성자·팀·시각은 트리거가 고정한다

#### project_inspection_targets — 점검 대상 프로젝트 (V93)

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N | identity |
| inspection_id | int8 | N |  |
| project_id | int8 | N |  |
| team_id | text | N |  |
| status | text | N | `'시작 전'` |
| checked_at | date | Y |  |
| note | text | Y |  |
| updated_by_name | text | Y |  |
| updated_at | timestamptz | N | `now()` |

- FK: `inspection_id` → `project_inspections.id` (CASCADE) · `project_id` → `projects.id` (CASCADE) · `team_id` → `teams.id` (CASCADE)
- UNIQUE: `(inspection_id, project_id)`
- CHECK: `status` IN (시작 전, 진행중, 완료, 해당없음) · 완료면 `checked_at` 필수 · `note` 500자 이하
- 인덱스: `team_id` · `project_id`
- 비고: `team_id`·`updated_by_name`·`updated_at` 은 트리거가 채운다. 점검 항목과 다른 팀 프로젝트는 거부하고, 종료된 항목의 대상은 추가·수정·삭제를 막는다 (FK cascade 삭제는 허용)

#### project_inspection_logs — 점검 변경 이력 (V93)

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N | identity |
| target_id | int8 | Y |  |
| inspection_id | int8 | N |  |
| project_id | int8 | N |  |
| team_id | text | N |  |
| from_status | text | Y |  |
| to_status | text | N |  |
| checked_at | date | Y |  |
| note | text | Y |  |
| changed_by_name | text | Y |  |
| changed_at | timestamptz | N | `now()` |

- FK: `target_id` → `project_inspection_targets.id` (SET NULL) · `inspection_id` → `project_inspections.id` (CASCADE) · `project_id` → `projects.id` (CASCADE) · `team_id` → `teams.id` (CASCADE)
- 인덱스: `(project_id, changed_at DESC)` · `inspection_id`
- 비고: 대상 추가와 상태·점검일·메모 변경 시 트리거만 기록한다. 대상을 빼도 이력은 남는다

#### project_field_definitions — 프로젝트 커스텀 필드 정의

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| team_id | text | N |  |
| name | text | N |  |
| label | text | N |  |
| field_type | text | N | `'text'` |
| sort_order | int4 | N | `0` |
| is_required | bool | N | `false` |
| options | jsonb | Y |  |
| created_at | timestamptz | N | `now()` |
| updated_at | timestamptz | N | `now()` |
| project_id | int8 | Y |  |

- FK: `team_id` → `teams.id` (CASCADE) · `project_id` → `projects.id` (CASCADE)
- UNIQUE: `(project_id, name)`
- CHECK: `field_type` IN (text, url, secret, textarea, select)
- 인덱스: `(project_id, sort_order)` · `(team_id, sort_order)`

#### project_field_values — 프로젝트 커스텀 필드 값

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| team_id | text | N |  |
| project_id | int8 | N |  |
| field_def_id | int8 | N |  |
| value | text | Y |  |
| encrypted_value | text | Y |  |
| created_at | timestamptz | N | `now()` |
| updated_at | timestamptz | N | `now()` |

- FK: `team_id` → `teams.id` (CASCADE) · `project_id` → `projects.id` (CASCADE) · `field_def_id` → `project_field_definitions.id` (CASCADE)
- UNIQUE: `(project_id, field_def_id)`
- 인덱스: `(team_id, project_id)`

#### project_field_history — 프로젝트 필드 변경 이력

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| team_id | text | N |  |
| project_id | int8 | N |  |
| field_def_id | int8 | N |  |
| revision | int4 | N | `1` |
| old_value | text | Y |  |
| new_value | text | Y |  |
| is_secret | bool | N | `false` |
| action | text | N |  |
| changed_by | text | N |  |
| changed_at | timestamptz | N | `now()` |
| field_label | text | Y |  |

- CHECK: `action` IN (create, update, delete)
- 인덱스: `(project_id, changed_at DESC)` · `(team_id, changed_at DESC)`
- 비고: 이력 보존을 위해 FK 없음

#### project_field_audit_logs — secret 필드 열람·변경 감사 로그

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| team_id | text | N |  |
| project_id | int8 | N |  |
| field_def_id | int8 | N |  |
| action | text | N |  |
| actor_email | text | N |  |
| created_at | timestamptz | N | `now()` |

- CHECK: `action` IN (view, update, delete)
- 인덱스: `(team_id, created_at DESC)`

### 4.3 게임화

#### seasons — 팀별 시즌

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int4 | N | `시퀀스` |
| team_id | text | N |  |
| label | text | N |  |
| sub_label | text | Y |  |
| range_start | date | N |  |
| range_end | date | N |  |
| status | text | N | `'active'` |
| mvp_member | text | Y |  |
| created_at | timestamptz | Y | `now()` |

- FK: `team_id` → `teams.id` (CASCADE)
- UNIQUE: `team_id WHERE status = 'active'`
- CHECK: `status` IN (active, ended)
- 인덱스: `status` · `team_id`

#### season_records — 시즌 최종 순위

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int4 | N | `시퀀스` |
| season_id | int4 | N |  |
| team_id | text | N |  |
| member | text | N |  |
| rank | int4 | N |  |
| exp | int4 | N | `0` |
| level | int4 | N | `1` |
| level_name | text | N |  |
| created_at | timestamptz | Y | `now()` |
| player_id | int8 | Y |  |

- FK: `season_id` → `seasons.id` (CASCADE) · `team_id` → `teams.id` (CASCADE) · `player_id` → `players.id` (SET NULL)
- UNIQUE: `(season_id, member)`
- 인덱스: `player_id` · `season_id` · `team_id`

#### season_awards — 시즌 수상

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int4 | N | `시퀀스` |
| season_id | int4 | N |  |
| team_id | text | N |  |
| icon | text | N |  |
| title | text | N |  |
| member | text | N |  |
| metric | text | N |  |
| created_at | timestamptz | Y | `now()` |
| player_id | int8 | Y |  |

- FK: `season_id` → `seasons.id` (CASCADE) · `team_id` → `teams.id` (CASCADE) · `player_id` → `players.id` (SET NULL)
- UNIQUE: `(season_id, title)`
- 인덱스: `player_id` · `season_id`

#### level_up_notification_events — 레벨업 알림 대기열

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| team_id | text | N |  |
| player_id | int8 | N |  |
| level | int4 | N |  |
| status | text | N | `'pending'` |
| failure_code | text | Y |  |
| created_at | timestamptz | N | `now()` |
| sent_at | timestamptz | Y |  |

- FK: `player_id` → `players.id` (CASCADE)
- UNIQUE: `(team_id, player_id, level)`
- CHECK: `level` > 0 · `status` IN (pending, sending, sent)
- 인덱스: `(team_id, status, created_at)`

### 4.4 에이전트·알림

V87 이 `agent_*` 테이블 10개(`agent_team_webhooks` 제외)의 `team_id` 기본값 `'ud2'` 를 지웠다. 앱은 `team_id` 를 직접 넣는다.

#### agent_suggestions — 에이전트 제안

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| team_id | text | N |  |
| agent_type | text | N |  |
| title | text | N |  |
| summary | text | N |  |
| severity | text | N | `'info'` |
| dedupe_key | text | Y |  |
| status | text | N | `'pending'` |
| target_table | text | Y |  |
| target_id | int8 | Y |  |
| payload | jsonb | N | `'{}'` |
| evidence | jsonb | N | `'{}'` |
| created_by | text | Y |  |
| reviewed_by | text | Y |  |
| reviewed_at | timestamptz | Y |  |
| created_at | timestamptz | N | `now()` |

- UNIQUE: `(team_id, dedupe_key)`
- CHECK: `agent_type` IN (weekly_briefing, task_quality, accessibility_reminder, workload_balance, notification) · `severity` IN (info, low, medium, high, critical) · `status` IN (pending, approved, dismissed, applied)
- 인덱스: `(team_id, agent_type, created_at DESC)` · `(target_table, target_id)` · `(team_id, status, created_at DESC)`

#### agent_notification_deliveries — 알림 발송 기록

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| team_id | text | N |  |
| suggestion_id | int8 | Y |  |
| agent_type | text | N |  |
| target_table | text | Y |  |
| target_id | int8 | Y |  |
| dedupe_key | text | Y |  |
| channel | text | N |  |
| recipient_member | text | Y |  |
| payload | jsonb | N | `'{}'` |
| sent_by | text | Y |  |
| sent_at | timestamptz | N | `now()` |

- FK: `suggestion_id` → `agent_suggestions.id` (SET NULL)
- UNIQUE: `(team_id, dedupe_key) WHERE dedupe_key LIKE 'morning-briefing:%'`
- CHECK: `channel` IN (personal_dm, team_room)
- 인덱스: `(team_id, dedupe_key, sent_at DESC)` · `(target_table, target_id)` · `(team_id, sent_at DESC)`

#### agent_member_notification_settings — 구성원 알림 설정

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| team_id | text | N |  |
| member | text | N |  |
| email | text | N |  |
| morning_send_time | time | N | `'09:00:00'` |
| calendar_reminder_minutes | int4 | N | `15` |
| morning_enabled | bool | N | `true` |
| calendar_reminder_enabled | bool | N | `true` |
| created_at | timestamptz | N | `now()` |
| updated_at | timestamptz | N | `now()` |

- UNIQUE: `(team_id, email)` · `(team_id, member)`

#### agent_member_webhooks — 구성원 Google Chat 웹훅

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| team_id | text | N |  |
| member | text | N |  |
| email | text | N |  |
| webhook_url | text | N |  |
| created_at | timestamptz | N | `now()` |
| updated_at | timestamptz | N | `now()` |

- UNIQUE: `(team_id, email)` · `(team_id, member)`

#### agent_team_webhooks — 팀 Google Chat 웹훅

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| team_id | text | N |  |
| webhook_url | text | N |  |
| updated_by | text | Y |  |
| created_at | timestamptz | N | `now()` |
| updated_at | timestamptz | N | `now()` |

#### agent_calendar_connections — 구성원 Google Calendar 연결 토큰

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| team_id | text | N |  |
| member | text | N |  |
| email | text | N |  |
| google_email | text | Y |  |
| access_token | text | Y |  |
| refresh_token | text | Y |  |
| token_type | text | Y |  |
| scope | text | Y |  |
| expires_at | timestamptz | Y |  |
| connected_at | timestamptz | N | `now()` |
| updated_at | timestamptz | N | `now()` |

- UNIQUE: `(team_id, email)` · `(team_id, member)`

#### agent_calendar_events — 동기화한 캘린더 일정

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| team_id | text | N |  |
| member | text | N |  |
| email | text | N |  |
| google_event_id | text | N |  |
| calendar_id | text | N | `'primary'` |
| title | text | N |  |
| starts_at | timestamptz | Y |  |
| ends_at | timestamptz | Y |  |
| all_day | bool | N | `false` |
| location | text | Y |  |
| html_link | text | Y |  |
| synced_at | timestamptz | N | `now()` |

- UNIQUE: `(team_id, email, calendar_id, google_event_id)`
- 인덱스: `(team_id, member, starts_at)`

#### agent_member_calendar_settings — 구성원별 캘린더 ID

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| team_id | text | N |  |
| member | text | N |  |
| calendar_id | text | N |  |
| created_at | timestamptz | N | `now()` |
| updated_at | timestamptz | N | `now()` |

- UNIQUE: `(team_id, member)`

#### agent_team_calendar_settings — 팀 공용 캘린더 설정과 재동기화 잠금

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| team_id | text | N |  |
| calendar_id | text | N |  |
| connection_email | text | N |  |
| created_at | timestamptz | N | `now()` |
| updated_at | timestamptz | N | `now()` |
| resync_locked_until | timestamptz | Y |  |
| resync_execution_id | text | Y |  |

- UNIQUE: `team_id`

#### agent_personal_reminders — 개인 리마인더

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| team_id | text | N |  |
| member | text | N |  |
| email | text | N |  |
| title | text | N |  |
| note | text | Y |  |
| remind_at | timestamptz | Y |  |
| due_date | date | Y |  |
| status | text | N | `'active'` |
| created_at | timestamptz | N | `now()` |
| updated_at | timestamptz | N | `now()` |

- CHECK: `status` IN (active, done, deleted)
- 인덱스: `(team_id, email, status, remind_at)`

#### agent_accessibility_mission_snoozes — 접근성 미션 다시 알림

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| team_id | text | N |  |
| member | text | N |  |
| email | text | N |  |
| snooze_key | text | N |  |
| snoozed_until | timestamptz | N |  |
| created_at | timestamptz | N | `now()` |
| updated_at | timestamptz | N | `now()` |

- UNIQUE: `(team_id, email, snooze_key)`
- 인덱스: `(team_id, email, snoozed_until)`

#### notifications — 팀 구분 없는 버전 공지

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| version | text | N |  |
| title | text | N |  |
| body | text | N |  |
| commit_sha | text | Y |  |
| created_at | timestamptz | N | `now()` |

- 인덱스: `created_at DESC`

#### notification_reads — 공지 읽음 기록

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| player_id | int8 | Y |  |
| notification_id | int8 | Y |  |
| read_at | timestamptz | N | `now()` |

- FK: `player_id` → `players.id` (CASCADE) · `notification_id` → `notifications.id` (CASCADE)
- UNIQUE: `(player_id, notification_id)`
- 인덱스: `player_id` (2개)

### 4.5 운영·감사

#### audit_logs — 로그인 등 사용자 행동 로그

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| email | text | Y |  |
| action | text | N |  |
| ip | text | Y |  |
| user_agent | text | Y |  |
| created_at | timestamptz | N | `now()` |

- 인덱스: `created_at` (2개) · `action` · `email`

#### admin_audit_logs — 관리자 변경 감사 로그

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | uuid | N | `gen_random_uuid()` |
| team_id | text | Y |  |
| actor_email | text | N |  |
| action | text | N |  |
| target_type | text | N |  |
| target_id | text | N |  |
| target_label | text | Y |  |
| before_state | jsonb | Y |  |
| after_state | jsonb | Y |  |
| created_at | timestamptz | N | `now()` |

- FK: `team_id` → `teams.id` (SET NULL)
- 인덱스: `created_at DESC` · `(team_id, created_at DESC)`

#### rate_limit_counters — 공유 레이트리밋 카운터

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| key | text | N |  |
| count | int4 | N |  |
| reset_at | timestamptz | N |  |

#### relation_migration_exceptions — 관계 컬럼 이전 중 매칭 실패 기록

| 컬럼 | 타입 | NULL | 기본값 |
| --- | --- | --- | --- |
| id | int8 | N |  |
| table_name | text | N |  |
| row_id | int8 | N |  |
| relation_type | text | N |  |
| team_id | text | Y |  |
| legacy_value | text | Y |  |
| reason | text | N |  |
| created_at | timestamptz | N | `now()` |

- UNIQUE: `(table_name, row_id, relation_type)`
- CHECK: `table_name` IN (tasks, quests, attendance, accessibility) · `relation_type` IN (player, project)

## 5. RLS 정책

`app_member_team_ids()` 는 활성 소속 팀, `app_writer_team_ids()` 는 viewer 를 뺀 쓰기 가능 팀, `app_admin_team_ids()` 는 관리 팀을 돌려준다. 정책의 대상 역할은 모두 `authenticated` 이다.

아래 표는 허용(PERMISSIVE) 정책이다. 이와 별도로 RESTRICTIVE 모듈 가드 `<테이블>_module_guard`(FOR ALL)가 `app_team_module_enabled(team_id, 모듈)` 을 AND 로 더해, 모듈이 꺼진 팀의 행은 위 조건을 만족해도 읽고 쓸 수 없다. 앱 마스터는 본인이 속한 팀에서 꺼진 모듈도 통과합니다(V89).

| 모듈 | 가드가 걸린 테이블 |
| --- | --- |
| `gamification` (V78) | `quests`, `seasons`, `season_records`, `season_awards`, `attendance` |
| `accessibility` (V78) | `accessibility`, `agent_accessibility_mission_snoozes` |
| `tasks` (V80) | `tasks` |
| `report` (V80) | `briefings`, `briefing_tasks`, `assignments` |

`projects` 는 여러 모듈이 함께 쓰는 데이터라 가드가 없다. `setting_info`·`credentials`(V83) 데이터는 service role API 로만 다루고 서버가 모듈을 확인한다.

| 테이블 | 조회 | 쓰기 |
| --- | --- | --- |
| `accessibility`, `assignments`, `tasks` | 활성 팀원 | 팀 writer (추가·수정·삭제) |
| `quests` | 활성 팀원 | 추가: 팀 writer. 수정·삭제: 팀 writer 중 본인 퀘스트(`app_owns_quest`) 또는 팀 관리자 (V77) |
| `projects` | 활성 팀원 | 팀 writer (추가·수정). 삭제는 V73 이 권한을 회수해 서버 API 로만 |
| `attendance` | 활성 팀원 | 정책 없음 (RPC 경유) |
| `briefings` | 활성 팀원 | 팀 writer 중 팀 관리자 (추가·수정·삭제, V88) |
| `briefing_tasks` | 활성 팀원 | 정책 없음 (V88 이 삭제. V76 이 `team_id = 'ud2'` 레거시 정책 제거) |
| `report_embed_tokens` | 팀 관리자 (V91) | 정책 없음 (service role API 경유) |
| `report_embed_styles` | 팀 관리자 (V92) | 정책 없음 (service role API 경유) |
| `report_embed_snapshots` | 팀 관리자 (V95) | 정책 없음 (service role 크론·API 경유) |
| `project_inspections` | 활성 팀원 (V93) | 팀 writer (추가·수정). 삭제 권한 없음 (종료로 대체) |
| `project_inspection_targets` | 활성 팀원 (V93) | 팀 writer (추가·수정·삭제) |
| `project_inspection_logs` | 활성 팀원 (V93) | 정책 없음 (트리거 기록) |
| `players` | 본인 또는 활성 팀원 | 추가: 본인 pending. 수정: 본인·팀 관리자. 삭제: 팀 관리자 |
| `profiles` | 본인 또는 조회 권한 있는 관리자 | 정책 없음 |
| `team_memberships` | 본인·조직 관리자·팀 관리자 | 정책 없음 |
| `teams` | 활성 팀원 | 조직 관리자 |
| `roles` | 시스템 역할 또는 범위 내 구성원 | 정책 없음 |
| `role_permissions` | 조회 가능한 역할의 연결 | 정책 없음 |
| `permissions` | 로그인 사용자 전체 | 정책 없음 |
| `organization_admins` | 본인 행 | 정책 없음 |
| `access_requests` | 본인·조직 관리자·팀 관리자 | 추가: 본인 pending |
| `team_modules`, `seasons`, `season_records`, `season_awards`, `project_field_definitions` | 활성 팀원 | 정책 없음 |
| `notifications` | 로그인 사용자 전체 | `ud2` 팀 관리자 |
| `notification_reads` | 본인 | 본인 |
| `agent_accessibility_mission_snoozes` | 본인·팀 관리자 | 추가·수정·삭제: 본인 |
| `agent_personal_reminders` | 본인·팀 관리자 | 추가·수정: 본인 |
| `audit_logs` | `ud2` 팀 관리자 | 추가: 본인 이메일 |
| `admin_audit_logs` | 조직 관리자·해당 팀 관리자 | 정책 없음 |

### 5.1 정책 없는 테이블 (service_role 전용)

`agent_calendar_connections`, `agent_calendar_events`, `agent_member_calendar_settings`, `agent_member_notification_settings`, `agent_member_webhooks`, `agent_notification_deliveries`, `agent_suggestions`, `agent_team_calendar_settings`, `agent_team_webhooks`, `app_masters`, `invitations`, `invite_attempts`, `level_up_notification_events`, `member_credential_audit_logs`, `member_credentials`, `project_field_audit_logs`, `project_field_history`, `project_field_values`, `rate_limit_counters`, `refresh_tokens`, `relation_migration_exceptions`, `totp_secrets`

## 6. 함수

`*` 는 `SECURITY DEFINER` 이다.

| 분류 | 함수 |
| --- | --- |
| 권한 판정 | `app_admin_team_ids`\*, `app_briefing_edit_window_open`, `app_briefing_edit_window_open(text)`\*, `app_current_email`, `app_is_app_master`\*, `app_is_team_admin`\*, `app_is_team_member`\*, `app_is_team_writer`\*, `app_member_team_ids`\*, `app_my_player_id`\*, `app_owns_player_id`\*, `app_owns_quest`\*, `app_team_module_enabled`\*, `app_writer_team_ids`\*, `identity_admin_can_read_profile`\*, `identity_is_organization_admin`\*, `identity_owns_profile`\* |
| 점수·업무 RPC | `attendance_check`\*, `set_quest_done`\*, `set_task_status`\*, `append_player_icon`\*, `close_season`\*, `reset_week_exp`, `reset_team_week_exp`, `_apply_exp`\*, `_bump_activity`\*, `_calc_level`, `_level_name`, `_weekdays_between` |
| 생성 컬럼 계산 | `task_ymd`, `task_work_range_bound(date, date, jsonb, boolean)`, `task_work_range_bound(text, text, jsonb, boolean)` |
| 관리자 RPC | `admin_add_team_membership`\*, `admin_delete_role`\*, `admin_member_last_activity`\*, `admin_remove_team_membership`\*, `admin_reorder_team_members`\*, `admin_save_role`\*, `admin_set_account_status`\*, `admin_update_member_access`\* |
| 공용 RPC | `app_derived_account_status`\*, `consume_rate_limit`\*, `record_totp_failure`\*, `purge_expired_agent_security_data`\*, `default_team_membership_role_id`\*, `refresh_legacy_identity_for_email`\*, `sync_legacy_player_identity`\* |
| 트리거 | `_sync_member_id`\*, `_sync_member_proj_ids`\*, `_sync_project_id`\*, `assign_player_sort_order`\*, `assign_team_membership_sort_order`\*, `capture_level_up_notification_event`\*, `clear_default_membership_from_legacy_player`\*, `clear_level_up_events_on_level_drop`\*, `guard_direct_status_change_fn`, `guard_player_foreign_profile_fields`\*, `guard_player_sensitive_fields`\*, `normalize_audit_log_team_id`\*, `players_guard_score_columns_fn`, `prevent_referenced_player_team_change`\*, `prevent_referenced_project_team_change`\*, `propagate_player_reference_name`\*, `propagate_project_reference_name`\*, `record_project_fixed_field_history`\*, `seed_initial_team_season`\*, `set_identity_updated_at`, `sync_default_membership_to_legacy_player`\*, `sync_legacy_membership_role_binding`\*, `sync_legacy_player_identity_trigger`\*, `sync_player_reference`\*, `sync_project_reference`\*, `tasks_sync_content_items`, `validate_project_field_definition_scope`\*, `validate_project_field_value_scope`\* |
| 마이그레이션 감사 | `audit_v31_identity_membership`\*, `audit_v32_roles_permissions`\*, `audit_v33_team_context`\*, `audit_v34_readiness`\*, `audit_v34_work_relations`\*, `audit_v38_server_only_agent_tables`\* |

V76 이후 함수 변경:

| 마이그레이션 | 함수 변경 |
| --- | --- |
| V77 | `app_owns_quest(text, bigint, text)` 추가 — 활성 멤버십 기준 본인 퀘스트 판정. authenticated 실행 |
| V78 | `app_team_module_enabled(text, text)` 추가 — 팀 모듈 판정. authenticated 실행 |
| V79·V80 | `set_task_status`·`set_quest_done`·`attendance_check` 본문에 모듈 확인 추가. 게이미피케이션이 꺼지면 `set_quest_done`·`attendance_check` 는 거부, `set_task_status` 는 점수만 건너뜀. 업무 모듈이 꺼지면 `set_task_status` 거부 |
| V81 | `record_totp_failure` 실행권을 anon·authenticated 에서 회수 — service role 전용 |
| V82 | `is_admin`·`is_member`·`current_member_name` 삭제 |
| V84·V86 | `task_ymd`·`task_work_range_bound` 추가. V84 가 실행권을 회수해 업무 저장이 실패했고 V86 이 authenticated·service role 에 다시 줌 |
| V85 | `app_briefing_edit_window_open(text)` 추가 — 팀별 편집 허용 판정. V88 이후 정책에서 쓰지 않으며, 무인자 판정과 함께 롤백 대비로 남김 |
| V87 | `reset_team_week_exp(text)` 추가 — service role 전용. `players_guard_score_columns_fn` 에 `last_week_exp`, `guard_player_foreign_profile_fields` 에 `email` 변경 차단 추가 |
| V89 | `app_is_app_master()` 추가 — authenticated 실행. `app_team_module_enabled` 가 앱 마스터를 통과시킴. `admin_set_account_status` 가 앱 마스터 계정 정지를 거부(service role 전용 유지) |
| V90 | `admin_member_last_activity(text[])` 추가 — service role 전용, 읽기 전용. 이메일별 `auth.users.last_sign_in_at` 과 `auth.sessions` 마지막 갱신 시각을 돌려줌 (앱 마스터 멤버 화면) |

## 7. 저장소와 운영의 차이

| 항목 | 내용 |
| --- | --- |
| 초기 테이블 | `players`, `tasks`, `projects`, `quests`, `attendance`, `accessibility`, `assignments`, `briefings`, `briefing_tasks`, `audit_logs`, `notifications`, `notification_reads` 의 `CREATE TABLE` 이 `db/` 에 없다 |
| 레거시 정책 | `audit_logs insert own` 은 `db/` 에 없다. `briefing_tasks read team`, `briefing_tasks write team` 은 V76 이 지웠다 |
| 함수 | `reset_week_exp` 는 `db/` 에 없다. 팀별 주간 초기화는 V87 `reset_team_week_exp` 이다. `guard_player_self_privileged_columns`(V28)는 운영에 없고, 같은 컬럼을 `guard_player_sensitive_fields` 가 막는다 |
| 기본값 | `agent_member_notification_settings.morning_send_time` 은 운영 `09:00`, V19·V20 은 `08:30` 이다 |
| pg_cron | `reset-week-exp`(`0 0 * * 1`), `accessibility-auto-reset`(`0 0 * * *`)는 `db/` 에 없다. `purge-expired-agent-security-data`, `purge-rate-limit-counters` 는 `db/` 에 있다 |
| 미사용 | `refresh_tokens` 는 `src` 에서 쓰지 않는다 |
