# 관리자 영역 아키텍처

> 버전 : v0.1.2\
> 수정일 : 2026.11.16

관련 문서: [API 명세서](api/API-명세서.md) · [에러 코드](api/에러-코드.md) · [DB 설계](erd/도메인-및-DB-설계.md) · [ADR](adr/)

## 1. 구조

```text
Browser
  -> /admin/*        Next.js 관리자 UI
  -> /api/admin/*    입력 검증
      -> src/features/admin/server    권한 판정·데이터 접근
          -> Supabase                 service role (서버 전용)
```

| 역할 | 위치 |
| --- | --- |
| UI | `src/app/admin`, `src/features/admin/components`, `src/features/admin/hooks` |
| API | `src/app/api/admin` |
| 권한·데이터 접근 | `src/features/admin/server` |
| 권한 키 목록 | `src/features/admin/permissions.ts` |

- 관리자 라우트와 컴포넌트는 Supabase 클라이언트를 직접 쓰지 않는다. 데이터 접근은 `adminRepository`·`roleRepository` 를 거친다.
- 조회 범위는 `?team=<team_id>` 로 받고, 변경 대상 팀은 본문 `teamId` 로 받는다. 매 요청 `requireAdminSession` 이 관리 범위를 다시 확인한다.
- `team` 을 생략하면 조직 관리자는 조직 전체, 그 외에는 관리 가능한 첫 팀이 범위가 된다.
- 현재 서버는 Next.js Route Handler 다.

## 2. 권한 모델

| 구분 | 저장 위치 | 범위 |
| --- | --- | --- |
| 앱 마스터 | `app_masters` (조직 관리자 행 필수, V89) | 조직 관리자 전부 + 소속 팀에서 꺼진 모듈 열람, 계정 정지 불가 |
| 조직 관리자 | `organization_admins` (이메일) | 모든 팀·모든 권한 |
| 팀 역할 | `team_memberships.role_id` → `roles`·`role_permissions` | 소속 팀에서 역할이 가진 권한 |

| 역할 | 권한 |
| --- | --- |
| `team_admin` (시스템) | 권한 키 전체 |
| `team_member`, `team_viewer` (시스템) | 없음. 관리자 영역 접근 불가 |
| 커스텀 역할 (팀별) | 지정한 권한. 권한이 하나라도 있으면 `admin.read` 가 자동 포함 |

- 관리자 영역 접근 조건은 활성 소속에 `admin.read` 가 있거나 조직 관리자인 것이다.
- 팀 생성·수정·보관·삭제와 계정 정지·복구는 조직 관리자만 한다. `teams.manage`·`members.manage` 만으로는 할 수 없다.
- 팀 역할은 조직 관리자로 승격되지 않는다.
- 관리자 콘솔은 조직 단위 등급(앱 마스터·조직 관리자)을 보기 전용으로 표시한다. 본인 등급은 콘솔 상단(앱 마스터 / 조직 관리자 / 팀 관리자)과 앱 프로필 메뉴(팀 역할까지)에, 구성원 목록 배지는 조직 관리자 이상에게만 보인다. 지정·해제는 SQL 로만 한다.

판정 기준이 두 곳이므로 `role_id` 와 `role` 을 항상 함께 갱신한다.

| 경로 | 기준 |
| --- | --- |
| 관리자 API (`requireAdminSession`, `hasAdminPermission`) | `role_id` 의 권한 |
| 일반 API (`getServerUserRole`), RLS (`app_is_team_admin`) | `team_memberships.role`. 커스텀 역할은 `member` |

## 3. 서버 방어 규칙

| 대상 | 규칙 |
| --- | --- |
| 활성 상태 | 계정과 소속이 모두 활성인 소속만 인정한다. 활성 소속이 없으면 조직 관리자도 403 이다. |
| 보관된 팀 | 관리 범위에서 제외되어 변경할 수 없다. |
| 본인 변경 | 본인 소속 정지·제거, 본인 계정 정지를 막는다. 본인 강등은 허용한다. |
| 마지막 관리자 | 팀의 마지막 활성 관리자는 강등·정지·제거할 수 없다. |
| 마지막 조직 관리자 | 계정을 정지할 수 없다. |
| 기본 소속 | 소속 제거 기능으로 지울 수 없다. |
| 권한 상승 | 호출자가 갖지 않은 권한을 역할에 넣거나 그런 역할을 부여할 수 없다. |
| 역할 | 시스템 역할은 수정·삭제할 수 없다. 배정된 역할은 삭제할 수 없다. |
| 접근 요청 | 팀 미지정 요청은 조직 관리자만, 팀 지정 요청은 그 팀의 `requests.review` 보유자만 처리한다. |
| 팀 삭제 | 연결 데이터가 있으면 영구 삭제할 수 없다. 보관을 쓴다. |
| 감사 | 관리자 변경은 `admin_audit_logs` 에 기록한다. |

계정 정지 기준은 [팀 사용자 판정 ADR](adr/팀-사용자-판정-기준.md)을 따른다.

## 4. 데이터 쓰기 경로

정규화 원칙은 [단계적 DB 정규화 ADR](adr/단계적-DB-정규화.md), 사용자 판정 기준은 [팀 사용자 판정 ADR](adr/팀-사용자-판정-기준.md)에 있다.

| 작업 | 경로 |
| --- | --- |
| 신규 가입 | `players` 행(`pending`, `team_id` NULL) 생성 |
| 접근 요청 조회·승인·거절 | `players` 조회·갱신 후 트리거 동기화. `access_requests` 에 검토자 기록 |
| 구성원 `role` 변경 | `players` 갱신 후 트리거 동기화 |
| 구성원 `roleId`·상태 변경 | `admin_update_member_access` RPC |
| `players` 행 없는 소속 변경 | `team_memberships` 직접 갱신 |
| 소속 추가·제거 | `admin_add_team_membership`, `admin_remove_team_membership` RPC |
| 구성원 순서·계정 정지 | `admin_reorder_team_members`, `admin_set_account_status` RPC |
| 역할 저장·삭제 | `admin_save_role`, `admin_delete_role` RPC |

- 구성원 조회는 `team_memberships`·`profiles` 기준이고, 레벨·경험치만 `players` 에서 보완한다.
- `players.role` 은 `admin`·`member` 만 쓴다. `viewer` 는 `member` 로 기록한다.

## 5. 팀 컨텍스트

| 항목 | 동작 |
| --- | --- |
| `current_team_id` | HTTP-only 쿠키. 활성 소속이고 활성 팀일 때만 인정한다. 로그아웃 시 만료된다. |
| 일반 API | `getServerCurrentTeamRole` 로 쿠키의 팀을 쓴다. |
| 관리자 API | 쿠키를 쓰지 않고 1장의 `team`·`teamId` 를 쓴다. |
| 크론 | 쿠키가 없어 활성 팀 전체를 순회한다. [아침 알림 에이전트](agent-notification-plan.md) 참고. |
| `briefings` | `(team_id, week_start)` 로 유일하다. |

## 6. 업무 관계 컬럼 (V34)

| 테이블 | FK | 이름 사본 |
| --- | --- | --- |
| `tasks`, `quests`, `accessibility` | `player_id`, `project_id` | `member`, `proj` |
| `attendance` | `player_id` | `member` |

- FK 는 모두 NULL 을 허용한다.
- 업무·퀘스트 저장 경로는 FK 와 이름 사본을 함께 보낸다. 트리거(`sync_player_reference`, `sync_project_reference`)가 두 값을 맞춘다.
- 구성원·프로젝트 이름 변경은 트리거(`propagate_player_reference_name`, `propagate_project_reference_name`)가 이름 사본에 전파한다.
- 연결 대상을 못 찾은 과거 행은 `relation_migration_exceptions` 에 남긴다.
- 알림 조회는 `member` 이름 사본을 쓴다. 이름 사본 조회가 남아 있는 동안 `member`·`proj` 를 제거하거나 FK 를 `NOT NULL` 로 바꾸지 않는다.

## 7. 정합성 감사 도구

`.env.local` 의 service role 키로 감사 RPC 를 한 번 호출한다. 이상 항목이 있으면 종료 코드 1 이다.

| 명령 | RPC |
| --- | --- |
| `node tools/verify-v31.mjs` ~ `verify-v33.mjs` | `audit_v31_identity_membership`, `audit_v32_roles_permissions`, `audit_v33_team_context` |
| `node tools/verify-v34.mjs` | `audit_v34_work_relations` |
| `node tools/audit-v34-readiness.mjs` | `audit_v34_readiness` |

최신 감사 결과는 `미확인` 이다.
