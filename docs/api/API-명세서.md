# API 명세서

> 버전 : v0.1.7\
> 수정일 : 2026.12.15

`src/app/api/**/route.ts` 기준 현재 동작입니다. 라우트를 바꾸면 같은 PR 에서 고칩니다. `api-docs-sync.test.ts` 가 총괄표·상세 절을 실제 핸들러와 대조합니다.

## 0. 공통 규약

### 0.1 기본 규칙

| 항목 | 값 |
| --- | --- |
| Base URL | `/api` (버전 접두사 없음) |
| 표기 | JSON UTF-8. 키 표기는 라우트마다 camelCase·snake_case 가 섞여 있어 절마다 적힌 그대로 따릅니다 |
| 성공 응답 | 응답 객체를 그대로 반환합니다. 봉투(`data`) 형식은 없습니다 |
| 오류 응답 | [에러 코드](에러-코드.md) 참고 |
| 호출 경로 | 브라우저 코드는 `src/shared/api/client.ts` 의 `apiFetch` 를 경유합니다 |

### 0.2 인증

`src/proxy.ts` 는 `/api` 를 제외하므로 인증은 핸들러마다 직접 합니다. `src/app/api/route-auth-guard.test.ts` 가 인증 없는 요청이 거부되는지 검사합니다.

| 방식 | 코드 | 설명 |
| --- | --- | --- |
| 로그인 세션 | `getServerUser` | Supabase 세션 쿠키 |
| 팀 역할 | `getServerUserRole`, `getServerCurrentTeamRole` | 세션 + 지정 팀 또는 현재 팀의 역할 |
| 관리자 권한 | `requireAdminSession` | 세션 + 관리자 권한 키 + 팀 관리 범위 |
| 크론 | `isCronAuthorized` | `Authorization: Bearer <CRON_SECRET>` 고정 시간 비교. 운영에서 시크릿이 없으면 거부 |
| TOTP | 라우트별 | 세션과 별개로 민감 정보 접근 시 요구. 기준은 [ADR](../adr/세팅-정보-TOTP-필수.md) |
| 팀 모듈 | `loadTeamModulesForUser`, `loadEnabledTeamModules` | 인증 뒤 팀의 켜진 모듈을 확인해 꺼져 있으면 `403`. 아래 0.6 참고 |
| 공개 | — | `auth/logout`, `auth/clear-session`, `csp-report` 만 인증 없이 열려 있습니다 |

"활성 구성원" 은 활성 소속과 활성 계정(`profiles.account_status = active`)을 함께 뜻합니다. 계정이 정지된 사용자는 `resolveTeamMember`·`listActiveTeamMembers` 결과에서 빠지므로, 이 두 함수로 구성원을 찾는 라우트에서는 `Player not found` 등 "구성원 없음" 응답을 받고 브리핑 수신자·일정 참석자에서도 빠집니다.

### 0.3 레이트리밋

`src/shared/server/rateLimit.ts` 의 `consumeSharedRateLimit` 을 씁니다. 초과하면 `429`, `Retry-After`(초) 헤더, `요청이 너무 많습니다. 잠시 후 다시 시도해주세요.` 를 반환합니다. 상세 절의 오류 표에는 다시 적지 않습니다.

### 0.4 크론 일정

`vercel.json` 에 정의되어 있습니다. 일정은 UTC 기준입니다.

| 경로 | 일정 (UTC) | KST 실행 시각 |
| --- | --- | --- |
| `/api/agents/notifications/morning` | `30 23 * * 0-4` | 평일 08:30 |
| `/api/agents/notifications/morning?run=retry-0900` | `0 0 * * 1-5` | 평일 09:00 (재시도) |
| `/api/agents/notifications/morning?run=retry-1000` | `0 1 * * 1-5` | 평일 10:00 (재시도) |
| `/api/seasons/close` | `59 14 * * *` | 매일 23:59 |
| `/api/players/reset-exp?type=monthly` | `1 15 * * *` | 매일 00:01 |
| `/api/players/reset-exp?type=weekly` | `1 15 * * *` | 매일 00:01 |
| `/api/report-embed/snapshots` | `5 15 * * *` | 매일 00:05 |

- 아침 브리핑의 `run` 쿼리는 크론 항목을 구분하는 값이며 핸들러는 읽지 않습니다. 재시도 실행도 같은 처리를 하므로 발송 시각이 지났는데 아직 받지 못한 멤버(앞선 실행이 시간 예산으로 건너뛴 멤버 포함)에게 보내고, 이미 보낸 멤버는 발송 이력으로 건너뜁니다.
- 크론 표현식(UTC)으로는 KST 날짜를 지정할 수 없어 `reset-exp` 는 매일 호출됩니다. 핸들러가 `monthly` 는 KST 1일, `weekly` 는 KST 일요일(`CALENDAR_WEEK_START_DOW`)에만 초기화하고, 그 밖의 날은 `200` + `skipped: true` 로 끝냅니다.

### 0.5 상세 절 읽는 법

- `관련 테이블·RPC` 는 업무 코드가 쓰는 것만 적습니다. 인증 헬퍼 내부 조회는 뺍니다.
- RPC 가 내는 메시지는 `db/` 파일 기준입니다.

### 0.6 팀 모듈 가드

service_role 클라이언트는 RLS 모듈 가드(db/V78·V80·V83)를 거치지 않으므로, 서버 라우트가 `src/features/team-context/server/teamModules.ts` 로 팀 모듈을 직접 확인합니다.

| 함수 | 쓰는 곳 | 동작 |
| --- | --- | --- |
| `loadTeamModulesForUser(client, teamId, email)` | 사용자 요청 라우트 | 앱 마스터(`app_masters`, db/V89)는 팀에서 꺼진 모듈도 모두 열림. 그 외는 `loadEnabledTeamModules` 와 같음 |
| `loadEnabledTeamModules(client, teamId)` | 크론, 팀 캘린더 동기화, `agents/calendar/sync` | 앱 마스터 예외 없음 |

- 팀에 `team_modules` 행이 하나도 없으면 모든 모듈이 켜진 것으로 봅니다. 테이블이 없는 환경(`42P01`, `PGRST205`)도 모두 켜짐입니다.
- 그 밖의 조회 오류는 빈 목록(모두 꺼짐)으로 처리합니다. `app_masters` 조회 오류는 앱 마스터가 아닌 것으로 봅니다.
- 모듈 키와 라우트

| 모듈 키 | 꺼졌을 때 막는 라우트 | message |
| --- | --- | --- |
| `accessibility` | `accessibility-mission-snoozes` | `접근성 관리를 쓰지 않는 팀입니다` |
| `setting_info` | `project-fields/definitions`, `project-fields/values`, `project-fields/secrets/reveal` | `세팅 정보를 쓰지 않는 팀입니다` |
| `credentials` | `member-credentials`, `member-credentials/reveal` | `계정 정보를 쓰지 않는 팀입니다` |
| `agent` | `agents/calendar/sync`, `agents/notifications`, `agents/notifications/me`, `agents/notifications/send`, `agents/notifications/test`, `agents/suggestions` (GET·POST) | `알림 에이전트를 쓰지 않는 팀입니다` |
| `tasks` | `agents/team-calendar/tasks/resync`, `agents/team-calendar/tasks/{id}` (POST) | `업무 관리를 쓰지 않는 팀입니다` |

- 브리핑을 만드는 라우트(`agents/calendar/sync`, `agents/notifications`, `agents/notifications/me`, `agents/notifications/test`, 아침 브리핑)는 꺼진 모듈의 항목을 빼고 만듭니다: `tasks` 꺼짐 → 업무, `accessibility` 꺼짐 → 접근성, `gamification` 꺼짐 → 퀘스트.
- 크론은 오류 대신 건너뜁니다: 아침 브리핑은 `agent` 가 꺼진 팀에 보내지 않고, 시즌 종료는 `tasks` 가 꺼진 팀의 업무 기반 특별상을 집계하지 않습니다.

## 1. API 총괄표

| Method | Path | 기능 | 인증 | 분류 |
| --- | --- | --- | --- | --- |
| POST | `/api/auth/clear-session` | 세션 쿠키 정리 | 공개 | 인증·세션 |
| POST | `/api/auth/logout` | 로그아웃 | 공개 (쿠키 세션이 있으면 사용, 세션 유무를 검사해 거부하지 않음) | 인증·세션 |
| GET | `/api/auth/me` | 현재 사용자 상태 조회 | 로그인 세션 `getServerUser` | 인증·세션 |
| GET | `/api/access-request` | 내 가입 요청 팀 조회 | 로그인 세션 `getServerUser` | 인증·세션 |
| POST | `/api/access-request` | 가입 요청 팀 지정 | 로그인 세션 `getServerUser`. 세션 이메일의 승인 대기(`pending`) `players`… | 인증·세션 |
| POST | `/api/totp/reset` | 팀원 TOTP 초기화 | 로그인 세션 + 해당 팀 활성 구성원 + `members.manage` 권한 (`getServerUser… | TOTP |
| POST | `/api/totp/setup` | TOTP 등록 시작 | 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)` + 최근 10분 … | TOTP |
| GET | `/api/totp/status` | TOTP 등록 상태 조회 | 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)` | TOTP |
| POST | `/api/totp/verify` | TOTP 코드 검증 | 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)` | TOTP |
| POST | `/api/totp/verify-setup` | TOTP 등록 확정 | 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)` + 최근 10분 … | TOTP |
| POST | `/api/accessibility-mission-snoozes` | 접근성 미션 다시 알림 저장 | 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)`. 대상 항목의 담… | 팀·프로젝트 업무 |
| DELETE | `/api/accessibility-mission-snoozes` | 접근성 미션 다시 알림 해제 | 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)`. 대상 항목의 담… | 팀·프로젝트 업무 |
| GET | `/api/holidays` | 근무일 배분용 공휴일 조회 | 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 … | 팀·프로젝트 업무 |
| GET | `/api/member-credentials` | 팀원 자격증명 목록 조회 | 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)`, `viewer`… | 팀·프로젝트 업무 |
| POST | `/api/member-credentials` | 팀원 자격증명 추가 | 로그인 세션 + 해당 팀 활성 구성원 + `members.manage` 권한 (`getServerUser… | 팀·프로젝트 업무 |
| PATCH | `/api/member-credentials` | 팀원 자격증명 수정 | 로그인 세션 + 해당 팀 활성 구성원 + `members.manage` 권한 (`getServerUser… | 팀·프로젝트 업무 |
| DELETE | `/api/member-credentials` | 팀원 자격증명 삭제 | 로그인 세션 + 해당 팀 활성 구성원 + `members.manage` 권한 (`getServerUser… | 팀·프로젝트 업무 |
| POST | `/api/member-credentials/reveal` | 팀원 자격증명 비밀번호 열람 | 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)`, `viewer`… | 팀·프로젝트 업무 |
| GET | `/api/project-fields/definitions` | 프로젝트 필드 정의 목록 조회 | 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)`, `viewer`… | 팀·프로젝트 업무 |
| POST | `/api/project-fields/definitions` | 프로젝트 필드 정의 추가 | 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)`, `viewer`… | 팀·프로젝트 업무 |
| PATCH | `/api/project-fields/definitions` | 필드 정의 수정 또는 순서 일괄 변경 | 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)`, `viewer`… | 팀·프로젝트 업무 |
| DELETE | `/api/project-fields/definitions` | 필드 정의 삭제 | 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)`, `viewer`… | 팀·프로젝트 업무 |
| GET | `/api/project-fields/history` | 프로젝트 필드 변경 이력 조회 | 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)` + `x-totp… | 팀·프로젝트 업무 |
| POST | `/api/project-fields/secrets/reveal` | secret 필드 값 열람 | 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)`, `viewer`… | 팀·프로젝트 업무 |
| GET | `/api/project-fields/values` | 프로젝트 필드 값 목록 조회 | 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)` + `x-totp… | 팀·프로젝트 업무 |
| PUT | `/api/project-fields/values` | 프로젝트 필드 값 일괄 저장 | 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)`, `viewer`… | 팀·프로젝트 업무 |
| DELETE | `/api/projects` | 프로젝트 삭제 | 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)`, `viewer`… | 팀·프로젝트 업무 |
| GET | `/api/team-context` | 현재 팀 컨텍스트 조회 | 로그인 세션 `getServerUser`, 활성 프로필과 활성 팀 소속 필요 | 팀·프로젝트 업무 |
| PUT | `/api/team-context` | 현재 팀 전환 | 로그인 세션 `getServerUser`, 활성 프로필과 대상 팀의 활성 소속 필요 | 팀·프로젝트 업무 |
| GET | `/api/players/reset-exp` | 월간·주간 EXP 초기화 (크론) | `Authorization: Bearer <크론 시크릿>` `isCronAuthorized`. 시크릿 미… | 크론 배치 |
| GET | `/api/report-embed/snapshots` | 끝난 리포트 기간 임베드 저장본 저장 (크론) | `Authorization: Bearer <크론 시크릿>` `isCronAuthorized`. 시크릿 미… | 크론 배치 |
| GET | `/api/seasons/close` | 활성 시즌 종료 (크론) | `Authorization: Bearer <크론 시크릿>` `isCronAuthorized`. 시크릿 미… | 크론 배치 |
| POST | `/api/seasons/close` | 활성 시즌 종료 | `Authorization: Bearer <크론 시크릿>` `isCronAuthorized`. 시크릿 미… | 크론 배치 |
| GET | `/api/admin/bootstrap` | 관리자 세션 정보 조회 | 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "admin.read")`. … | 관리자 |
| GET | `/api/admin/dashboard` | 대시보드 조회 | 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "admin.read")`. … | 관리자 |
| GET | `/api/admin/integrations` | 연동 현황 조회 | 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "integrations.re… | 관리자 |
| GET | `/api/admin/logs` | 감사 로그 조회 | 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "audit.read")`. … | 관리자 |
| GET | `/api/admin/members` | 구성원 조회 | 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "members.read")`… | 관리자 |
| POST | `/api/admin/members` | 다른 팀에 구성원 소속 추가 | 쿠키 세션 + 관리자 세션 `requireAdminSession(teamId, "members.manag… | 관리자 |
| PATCH | `/api/admin/members` | 구성원 순서·계정 상태·소속 변경 | 쿠키 세션 + 모드별 관리자 세션. | 관리자 |
| DELETE | `/api/admin/members` | 팀 소속 제거 | 쿠키 세션 + 관리자 세션 `requireAdminSession(teamId, "members.manag… | 관리자 |
| POST | `/api/admin/report-embed-snapshot` | 리포트 노션 임베드 저장본 다시 저장 | 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "integrations.manage")… | 관리자 |
| GET | `/api/admin/report-embed-styles` | 리포트 노션 임베드 꾸밈 조회 | 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "integrations.manage")… | 관리자 |
| PUT | `/api/admin/report-embed-styles` | 리포트 노션 임베드 꾸밈 저장 | 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "integrations.manage")… | 관리자 |
| GET | `/api/admin/report-embed-token` | 리포트 노션 임베드 주별 링크 목록 | 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "integrations.manage")… | 관리자 |
| POST | `/api/admin/report-embed-token` | 리포트 노션 임베드 주별 링크 발급·재발급 | 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "integrations.manage")… | 관리자 |
| DELETE | `/api/admin/report-embed-token` | 리포트 노션 임베드 링크 폐기 | 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "integrations.manage")… | 관리자 |
| GET | `/api/admin/requests` | 접근 요청 조회 | 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "requests.review… | 관리자 |
| PATCH | `/api/admin/requests` | 접근 요청 승인·거절 | 쿠키 세션 + 관리자 세션 `requireAdminSession(승인이면 teamId, 거절이면 null… | 관리자 |
| GET | `/api/admin/roles` | 역할·권한 카탈로그 조회 | 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "roles.read")`. … | 관리자 |
| POST | `/api/admin/roles` | 역할 저장 | 쿠키 세션 + 관리자 세션 `requireAdminSession(teamId, "roles.manage"… | 관리자 |
| PATCH | `/api/admin/roles` | 역할 저장 | 쿠키 세션 + 관리자 세션 `requireAdminSession(teamId, "roles.manage"… | 관리자 |
| DELETE | `/api/admin/roles` | 역할 삭제 | 쿠키 세션 + 관리자 세션 `requireAdminSession(null)` 로 어느 scope 든 `r… | 관리자 |
| GET | `/api/admin/teams` | 팀 목록 조회 | 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "teams.read")`. … | 관리자 |
| POST | `/api/admin/teams` | 팀 생성 | 쿠키 세션 + 관리자 세션 `requireAdminSession(null, "teams.manage")`… | 관리자 |
| PATCH | `/api/admin/teams` | 팀 수정 | 쿠키 세션 + 관리자 세션 `requireAdminSession(null, "teams.manage")`… | 관리자 |
| DELETE | `/api/admin/teams` | 팀 영구 삭제 | 쿠키 세션 + 관리자 세션 `requireAdminSession(null, "teams.manage")`… | 관리자 |
| GET | `/api/agents/calendar/callback` | Google Calendar OAuth 콜백 | 로그인 세션 + 쿠키 `google_calendar_oauth_team` 의 팀 역할 `getServer… | 에이전트·알림 |
| GET | `/api/agents/calendar/connect` | Google Calendar OAuth 시작 | 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 … | 에이전트·알림 |
| GET | `/api/agents/calendar/status` | 내 캘린더 연결 상태 조회 | 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 … | 에이전트·알림 |
| DELETE | `/api/agents/calendar/status` | 내 캘린더 연결 해제 | 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 … | 에이전트·알림 |
| POST | `/api/agents/calendar/sync` | 오늘 캘린더 동기화와 브리핑 제안 생성 | 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 … | 에이전트·알림 |
| POST | `/api/agents/notifications` | 팀 알림 제안 생성 | 로그인 세션 + 현재 팀 `getServerCurrentTeamRole` + 관리자 세션 `require… | 에이전트·알림 |
| POST | `/api/agents/notifications/me` | 내 브리핑 제안 갱신 | 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 … | 에이전트·알림 |
| GET | `/api/agents/notifications/morning` | 아침 브리핑 일괄 발송 | cron `CRON_SECRET`. `isCronAuthorized` 가 `Authorization` 헤… | 에이전트·알림 |
| POST | `/api/agents/notifications/morning` | 아침 브리핑 일괄 발송 | cron `CRON_SECRET`. `isCronAuthorized` 가 `Authorization` 헤… | 에이전트·알림 |
| POST | `/api/agents/notifications/send` | 승인된 알림 제안 발송 | 로그인 세션 + 현재 팀 `getServerCurrentTeamRole` + 관리자 세션 `require… | 에이전트·알림 |
| POST | `/api/agents/notifications/test` | 내 테스트 브리핑 발송 | 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 … | 에이전트·알림 |
| GET | `/api/agents/settings` | 알림·캘린더 설정 조회 | 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 … | 에이전트·알림 |
| PUT | `/api/agents/settings` | 알림·캘린더 설정 저장 | 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 … | 에이전트·알림 |
| GET | `/api/agents/suggestions` | 에이전트 제안 목록 조회 | 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 … | 에이전트·알림 |
| POST | `/api/agents/suggestions` | 에이전트 제안 저장 | 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` + 관리자 세션 `requ… | 에이전트·알림 |
| PATCH | `/api/agents/suggestions/{id}` | 제안 상태 변경·카드 항목 편집 | 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 … | 에이전트·알림 |
| POST | `/api/agents/team-calendar/events` | 팀 캘린더 일정 등록 | 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 … | 에이전트·알림 |
| POST | `/api/agents/team-calendar/tasks/resync` | 팀 캘린더 업무 일괄 재동기화 | 두 경로. ① cron `CRON_SECRET` 인증(`Authorization: Bearer <CRON… | 에이전트·알림 |
| POST | `/api/agents/team-calendar/tasks/{id}` | 업무를 팀 캘린더에 동기화 | 로그인 세션 + 업무가 속한 팀의 역할 `getServerUserRole(task.team_id)` (v… | 에이전트·알림 |
| DELETE | `/api/agents/team-calendar/tasks/{id}` | 업무의 팀 캘린더 일정 삭제 | 로그인 세션 + 업무가 속한 팀의 역할 `getServerUserRole(task.team_id)` (v… | 에이전트·알림 |
| GET | `/api/agents/team-webhook` | 팀 대화방 웹훅 상태 조회 | 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` + 관리자 세션 `requ… | 에이전트·알림 |
| PUT | `/api/agents/team-webhook` | 팀 대화방 웹훅 저장 | 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` + 관리자 세션 `requ… | 에이전트·알림 |
| DELETE | `/api/agents/team-webhook` | 팀 대화방 웹훅 삭제 | 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` + 관리자 세션 `requ… | 에이전트·알림 |
| GET | `/api/agents/webhook` | 개인 웹훅 상태 조회 | 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 … | 에이전트·알림 |
| PUT | `/api/agents/webhook` | 개인 웹훅 저장 | 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 … | 에이전트·알림 |
| DELETE | `/api/agents/webhook` | 개인 웹훅 삭제 | 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 … | 에이전트·알림 |
| POST | `/api/notify` | 레벨업 알림 발송 | 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 … | 에이전트·알림 |
| POST | `/api/csp-report` | CSP 위반 보고 수집 | 공개 | 보안 보고 |

## 2. 인증·세션

### POST /api/auth/clear-session — 세션 쿠키 정리

- 인증: 공개
- 설명: 로컬 범위 `signOut` 을 시도하고, 실패해도 무시한 뒤 인증·세션 쿠키와 선택 팀 쿠키를 만료시킵니다.
- 요청 본문: 없음
- 성공 응답: `200` + `{ ok: boolean }`
- 오류: 핸들러가 반환하는 오류 응답 없음
- 관련 테이블·RPC: 없음

### POST /api/auth/logout — 로그아웃

- 인증: 공개 (쿠키 세션이 있으면 사용, 세션 유무를 검사해 거부하지 않음)
- 설명: 세션 사용자가 있으면 마스킹한 IP·브라우저 계열과 함께 감사 로그를 남기고(실패해도 계속 진행) `signOut()` 을 실행한 뒤 인증·세션 쿠키와 선택 팀 쿠키를 만료시킵니다. `signOut` 실패 시에도 쿠키는 만료시킵니다.
- 요청 본문: 없음
- 성공 응답: `200` + `{ ok: boolean }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 500 | `signOut` 이 오류 반환 | `로그아웃 처리에 실패했습니다.` |

- 관련 테이블·RPC: `audit_logs`

### GET /api/auth/me — 현재 사용자 상태 조회

- 인증: 로그인 세션 `getServerUser`
- 설명: 프로필의 이메일·표시 이름·계정 상태를 반환합니다. 프로필을 불러오지 못하면 세션 이메일 기준 값과 `pending` 상태를 반환합니다.
- 요청 본문: 없음
- 성공 응답: `200` + `{ email: string, name: string, status: "active" | "pending" | "suspended" | "rejected" }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 세션 없음 또는 이메일 없음 | `인증되지 않았어요` |

- 관련 테이블·RPC: `profiles`, `team_memberships`

### GET /api/access-request — 내 가입 요청 팀 조회

- 인증: 로그인 세션 `getServerUser`
- 설명: 세션 이메일과 정확히 같은(원문 또는 소문자) `status = pending` 인 `players` 행 중 id 가 가장 작은 행을 찾아, 그 행의 `team_id` 를 가입 요청 팀으로 반환합니다. 조회는 service client 로 합니다. 팀 목록은 내려주지 않습니다.
- 요청 본문: 없음
- 성공 응답: `200` + `{ status: "pending" | "not_pending", requestedTeam: { id: string, name: string } | null }`. 대기 행이 없으면 `not_pending` + `null`. 대기 행의 `team_id` 가 없거나 그 팀이 활성 팀이 아니면 `pending` + `null`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 세션 없음 또는 이메일 없음 | `인증되지 않았어요` |
| 500 | 조회 예외 | `요청을 처리하지 못했습니다.` + `requestId` |

- 관련 테이블·RPC: `players`, `teams`

### POST /api/access-request — 가입 요청 팀 지정

- 인증: 로그인 세션 `getServerUser`. 세션 이메일의 승인 대기(`pending`) `players` 행이 있어야 함
- 레이트리밋: 사용자 이메일당 10회/10분 (`access-request-team`, `consumeSharedRateLimit`). 카운터 장애 시 통과
- 설명: 팀 가입 링크(`/login?team=<id>`)로 들어온 사용자의 가입 요청 팀을 지정합니다. 대기 행의 `team_id` 가 요청 팀과 다르면 service client 로 `status = pending` 조건을 걸어 갱신합니다. 같으면 갱신하지 않고 성공으로 응답합니다. 대상 팀은 활성 팀이어야 합니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| teamId | 예 | string | 요청할 팀 ID. 앞뒤 공백 제거 후 1~64자 |

- 성공 응답: `200` + `{ status: "pending", requestedTeam: { id: string, name: string } }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | JSON 파싱 실패, teamId 가 문자열이 아니거나 비었거나 64자 초과 | `팀 정보가 올바르지 않아요` |
| 401 | 세션 없음 또는 이메일 없음 | `인증되지 않았어요` |
| 404 | 팀이 없거나 활성 팀이 아님 | `가입 링크의 팀을 찾을 수 없어요. 관리자에게 링크를 다시 받아 주세요.` |
| 409 | 승인 대기 행 없음 | `가입 요청 대기 상태가 아니에요` |
| 409 | 갱신 직전에 승인·거절되어 0행 갱신 | `요청 상태가 바뀌어 처리하지 못했어요` |
| 500 | 조회·갱신 예외 | `요청을 처리하지 못했습니다.` + `requestId` |

- 관련 테이블·RPC: `players`, `teams`, `consume_rate_limit`

## 3. TOTP

### POST /api/totp/reset — 팀원 TOTP 초기화

- 인증: 로그인 세션 + 해당 팀 활성 구성원 + `members.manage` 권한 (`getServerUserRole` + `hasAdminPermission`, 조직 관리자 포함)
- 설명: 대상 구성원의 해당 팀 TOTP 시크릿 행을 삭제합니다. 행이 없어도 성공으로 응답합니다. 시크릿 행이 사라지면 그 행에 묶인 기존 verify 토큰도 무효가 됩니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| teamId | 예 | string | 팀 ID |
| targetProfileId | 조건부 | string | 대상 프로필 ID. `targetEmail` 보다 우선 |
| targetEmail | 조건부 | string | 대상 이메일. `targetProfileId` 가 없을 때 필수 |

- 성공 응답: `200` + `{ ok: boolean }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | JSON 파싱 실패 | `Invalid JSON` |
| 400 | teamId 없음 또는 대상 식별자 둘 다 없음 | `teamId and (targetProfileId or targetEmail) are required` |
| 403 | 세션 없음, 해당 팀 활성 구성원 아님, 또는 권한 없음 | `Admin access required` |
| 404 | targetEmail 에 해당하는 프로필 없음 | `Profile not found` |
| 500 | 조회·삭제 예외 | `요청을 처리하지 못했습니다.` + `requestId` |

- 관련 테이블·RPC: `totp_secrets`, `profiles`, `team_memberships`, `teams`, `organization_admins`, `roles`, `role_permissions`

### POST /api/totp/setup — TOTP 등록 시작

- 인증: 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)` + 최근 10분 안의 실제 로그인 (`hasRecentSignIn`, JWT `amr` timestamp)
- 레이트리밋: 팀·사용자별 5회/5분, 공유 카운터. 카운터 장애 시 거부 (429, `Retry-After` 30초)
- 설명: 새 TOTP 시크릿을 만들어 미검증 상태로 upsert 하고 QR 이미지와 시크릿 원문을 반환합니다. 미검증 시크릿이 있으면 새 값으로 덮어씁니다. 팀별로 따로 등록합니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| teamId | 예 | string | 팀 ID |

- 성공 응답: `200` + `{ qrDataUrl: string, secret: string }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | JSON 파싱 실패 | `Invalid JSON` |
| 400 | teamId 없음 또는 문자열이 아님 | `teamId is required` |
| 401 | 세션 없음 또는 해당 팀 활성 구성원 아님 | `Unauthorized` |
| 403 | 최근 로그인이 아니거나 확인 불가 (`reauthRequired: true` 동봉) | `보안을 위해 다시 로그인한 뒤 OTP를 등록해주세요.` |
| 404 | 프로필 없음 | `Profile not found` |
| 409 | 이미 검증 완료된 TOTP 존재 | `이미 TOTP가 설정되어 있습니다.` |
| 500 | 조회·생성·저장 예외 | `요청을 처리하지 못했습니다.` + `requestId` |

- 관련 테이블·RPC: `totp_secrets`, `teams`, `profiles`, `team_memberships`, `consume_rate_limit`

### GET /api/totp/status — TOTP 등록 상태 조회

- 인증: 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)`
- 설명: 현재 사용자의 해당 팀 TOTP 등록 상태를 반환합니다. `teamRequiresTotp` 는 항상 true 이고, `userHasTotp` 는 미검증 행이 있어도 true 입니다.

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| teamId | 예 | string | 팀 ID |

- 성공 응답: `200` + `{ teamRequiresTotp: boolean, userHasTotp: boolean, setupComplete: boolean }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | teamId 없음 | `teamId is required` |
| 401 | 세션 없음 또는 해당 팀 활성 구성원 아님 | `Unauthorized` |
| 500 | 조회 예외 | `요청을 처리하지 못했습니다.` + `requestId` |

- 관련 테이블·RPC: `totp_secrets`, `profiles`, `team_memberships`, `teams`

### POST /api/totp/verify — TOTP 코드 검증

- 인증: 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)`
- 레이트리밋: 팀·사용자별 5회/5분(성공 요청 포함), 공유 카운터. 카운터 장애 시 거부 (429, `Retry-After` 30초)
- 설명: 등록 완료된 시크릿으로 코드를 검증하고 5분 유효한 verify 토큰을 발급합니다. 틀린 코드는 실패 횟수에 쌓여 5회째마다 15분부터 두 배로 늘어나는 잠금(최대 24시간)이 걸리고, 성공하면 초기화됩니다. 같은 time-step 이하의 코드는 재사용으로 거부합니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| teamId | 예 | string | 팀 ID |
| code | 예 | string | OTP 코드 |

- 성공 응답: `200` + `{ ok: boolean, token: string }`. 코드 실패도 `200` 이며 `{ ok: false, message: string, needSetup?: boolean }` 형식
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 200 | 검증 완료된 시크릿 없음 (`ok: false`, `needSetup: true`) | `TOTP가 설정되지 않았습니다.` |
| 200 | 코드 불일치 (`ok: false`) | `코드가 올바르지 않습니다.` |
| 200 | 이미 사용한 코드 (`ok: false`) | `이미 사용된 코드입니다. 다음 코드를 입력해주세요.` |
| 400 | JSON 파싱 실패 | `Invalid JSON` |
| 400 | teamId·code 없음 또는 문자열이 아님 | `teamId and code are required` |
| 401 | 세션 없음 또는 해당 팀 활성 구성원 아님 | `Unauthorized` |
| 404 | 프로필 없음 | `Profile not found` |
| 429 | 연속 실패로 잠김 (`Retry-After` 헤더) | `OTP 코드를 여러 번 잘못 입력해 <분>분 동안 잠겼습니다.` (동적) |
| 500 | 조회·복호화·실패 기록 예외 | `요청을 처리하지 못했습니다.` + `requestId` |

- 관련 테이블·RPC: `totp_secrets`, `record_totp_failure`, `profiles`, `team_memberships`, `teams`, `consume_rate_limit`

### POST /api/totp/verify-setup — TOTP 등록 확정

- 인증: 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)` + 최근 10분 안의 실제 로그인 (`hasRecentSignIn`, JWT `amr` timestamp)
- 레이트리밋: 팀·사용자별 5회/5분(성공 요청 포함), 공유 카운터. 카운터 장애 시 거부 (429, `Retry-After` 30초)
- 설명: 미검증 시크릿으로 첫 코드를 확인하고 `verified_at` 을 기록합니다. verify 토큰은 발급하지 않습니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| teamId | 예 | string | 팀 ID |
| code | 예 | string | OTP 코드 |

- 성공 응답: `200` + `{ ok: boolean }`. 코드 실패도 `200` 이며 `{ ok: false, message: string }` 형식
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 200 | 코드 불일치 (`ok: false`) | `코드가 올바르지 않습니다.` |
| 200 | 이미 사용한 코드 (`ok: false`) | `이미 사용된 코드입니다. 다음 코드를 입력해주세요.` |
| 400 | JSON 파싱 실패 | `Invalid JSON` |
| 400 | teamId·code 없음 또는 문자열이 아님 | `teamId and code are required` |
| 401 | 세션 없음 또는 해당 팀 활성 구성원 아님 | `Unauthorized` |
| 403 | 최근 로그인이 아니거나 확인 불가 (`reauthRequired: true` 동봉) | `보안을 위해 다시 로그인한 뒤 OTP를 등록해주세요.` |
| 404 | 프로필 없음 | `Profile not found` |
| 404 | 미검증 시크릿 없음 | `TOTP 셋업을 먼저 진행해주세요.` |
| 500 | 조회·복호화·저장 예외 | `요청을 처리하지 못했습니다.` + `requestId` |

- 관련 테이블·RPC: `totp_secrets`, `profiles`, `team_memberships`, `teams`, `consume_rate_limit`

## 4. 팀·프로젝트 업무

### POST /api/accessibility-mission-snoozes — 접근성 미션 다시 알림 저장

- 인증: 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)`. 대상 항목의 담당자 본인이거나 `members.manage` 권한 보유자만 (`hasAdminPermission`, 조직 관리자 포함) + 팀 `accessibility` 모듈 켜짐 (`loadTeamModulesForUser`, 앱 마스터는 예외)
- 설명: 접근성 항목 담당자 기준으로 스누즈 키별 다시 알림 시각을 upsert 합니다. `snoozedUntil` 이 미래인지는 검사하지 않습니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| teamId | 예 | string | 팀 ID |
| accessibilityId | 예 | number | 접근성 항목 ID. `Number()` 변환 후 0보다 커야 함 |
| keys | 예 | string[] | 스누즈 키. 공백 제거·중복 제거 후 1개 이상. 각 키는 `row:<id>` 이거나 `<id>:` 로 시작해야 함 |
| snoozedUntil | 예 | string | `new Date()` 로 해석 가능한 날짜 |

- 성공 응답: `200` + `{ ok: boolean }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | JSON 파싱 실패 또는 본문이 null | `Invalid JSON` |
| 400 | teamId 없음 | `teamId is required` |
| 400 | accessibilityId 가 유한한 양수가 아님 | `accessibilityId is required` |
| 400 | 유효한 keys 없음 | `keys are required` |
| 400 | snoozedUntil 누락 또는 날짜 아님 | `snoozedUntil must be a valid date` |
| 400 | 키가 대상 항목 형식이 아님 | `Invalid snooze key` |
| 401 | 세션 없음 또는 해당 팀 활성 구성원 아님 | `Unauthorized` |
| 403 | 팀에서 `accessibility` 모듈이 꺼짐 (앱 마스터 제외) | `접근성 관리를 쓰지 않는 팀입니다` |
| 403 | 본인 항목이 아니고 `members.manage` 권한 없음 | `Forbidden` |
| 404 | 해당 팀에 접근성 항목 없음 | `Accessibility item not found` |
| 404 | 항목 담당자가 활성 구성원 중에 없거나 이메일 없음 | `Target member email not found` |
| 500 | 조회·저장 예외 | `다시 알림 설정을 저장하지 못했습니다.` + `requestId` |

- 관련 테이블·RPC: `accessibility`, `agent_accessibility_mission_snoozes`, `team_memberships`, `profiles`, `players`, `teams`, `organization_admins`, `roles`, `role_permissions`

### DELETE /api/accessibility-mission-snoozes — 접근성 미션 다시 알림 해제

- 인증: 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)`. 대상 항목의 담당자 본인이거나 `members.manage` 권한 보유자만 (`hasAdminPermission`, 조직 관리자 포함) + 팀 `accessibility` 모듈 켜짐 (`loadTeamModulesForUser`, 앱 마스터는 예외)
- 설명: 담당자 이메일과 팀 기준으로 지정한 스누즈 키 행을 삭제합니다. 일치하는 행이 없어도 성공으로 응답합니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| teamId | 예 | string | 팀 ID |
| accessibilityId | 예 | number | 접근성 항목 ID. `Number()` 변환 후 0보다 커야 함 |
| keys | 예 | string[] | 스누즈 키. 공백 제거·중복 제거 후 1개 이상. 각 키는 `row:<id>` 이거나 `<id>:` 로 시작해야 함 |

- 성공 응답: `200` + `{ ok: boolean }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | JSON 파싱 실패 또는 본문이 null | `Invalid JSON` |
| 400 | teamId 없음 | `teamId is required` |
| 400 | accessibilityId 가 유한한 양수가 아님 | `accessibilityId is required` |
| 400 | 유효한 keys 없음 | `keys are required` |
| 400 | 키가 대상 항목 형식이 아님 | `Invalid snooze key` |
| 401 | 세션 없음 또는 해당 팀 활성 구성원 아님 | `Unauthorized` |
| 403 | 팀에서 `accessibility` 모듈이 꺼짐 (앱 마스터 제외) | `접근성 관리를 쓰지 않는 팀입니다` |
| 403 | 본인 항목이 아니고 `members.manage` 권한 없음 | `Forbidden` |
| 404 | 해당 팀에 접근성 항목 없음 | `Accessibility item not found` |
| 404 | 항목 담당자가 활성 구성원 중에 없거나 이메일 없음 | `Target member email not found` |
| 500 | 조회·삭제 예외 | `다시 알림 설정을 해제하지 못했습니다.` + `requestId` |

- 관련 테이블·RPC: `accessibility`, `agent_accessibility_mission_snoozes`, `team_memberships`, `profiles`, `players`, `teams`, `organization_admins`, `roles`, `role_permissions`

### GET /api/holidays — 근무일 배분용 공휴일 조회

- 인증: 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 없음, 팀 모듈 확인 없음)
- 레이트리밋: 사용자 이메일당 30회/1분 (`holidays`, `consumeSharedRateLimit`). 카운터 장애 시 통과
- 설명: 공수 근무일 배분에서 뺄 공휴일을 반환합니다. 현재 팀의 팀 캘린더 설정(`agent_team_calendar_settings.connection_email`)과 그 계정의 캘린더 연결이 있으면, 그 연결 토큰으로 Google 공개 캘린더 "대한민국의 휴일" 의 그해 일정을 읽어 코드 내장 공휴일 목록(`src/shared/utils/holidays`)과 합칩니다. 토큰이 만료됐으면 갱신해 연결 행에 저장합니다. 설명란이 공휴일인 일정만 공휴일로 보고 나머지(기념일)는 `excluded` 로 돌려줍니다. Google 이름이 `쉬는 날` 로 시작하면 `대체공휴일` 로 표시합니다. 팀 캘린더 미연결·연결 계정 없음·Google 조회 실패면 코드 목록만 반환합니다(`source: "static"`, `reason` 에 이유). Google 결과는 연도별로 서버 인스턴스 메모리에 12시간 캐시하며, 캐시는 팀을 구분하지 않습니다. 크론에서 호출하지 않습니다.

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| year | 예 | number | 연도. 2000~2100 정수 |

- 성공 응답: `200` + `{ year: number, source: "google" | "static", dates: string[], names: Record<string, string>, googleOnly: string[], staticOnly: string[], excluded: { date: string, name: string, description: string }[], reason?: string }`. `dates` 는 `YYYY-MM-DD` 정렬 목록(코드 목록은 항상 포함), `names` 는 날짜별 이름(Google 이름 우선). `reason` 은 `팀 캘린더 미연결`, `팀 캘린더 연결 계정 없음`, `Google 캘린더 조회 실패` 중 하나이며 `static` 일 때만 있음
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | year 가 없거나 2000~2100 정수가 아님 | `year 가 올바르지 않습니다` |
| 401 | 로그인·이메일·역할·현재 팀 없음 | `Unauthorized` |
| 500 | 팀 캘린더 설정·연결 조회 예외 | `요청을 처리하지 못했습니다.` + `requestId` |

- 관련 테이블·RPC: `agent_team_calendar_settings`, `agent_calendar_connections`, `consume_rate_limit`

### GET /api/member-credentials — 팀원 자격증명 목록 조회

- 인증: 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)`, `viewer` 제외 + 팀 `credentials` 모듈 켜짐 (`loadTeamModulesForUser`, 앱 마스터는 예외). TOTP 요구 없음
- 설명: 팀 활성 구성원과 구성원별 자격증명 목록을 반환합니다. 비밀번호는 내려주지 않고 존재 여부만 반환하며, 메모는 본인 것이거나 `members.manage` 권한 보유자일 때만 내려주고 그 외에는 null 입니다.

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| teamId | 예 | string | 팀 ID |

- 성공 응답: `200` + `{ members: { profileId: string, displayName: string, email: string, avatarUrl: string \| null, credentials: { id: number, label: string, hasPassword: boolean, notes: string \| null, sortOrder: number, updatedAt: string }[] }[] }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | teamId 없음 | `teamId is required` |
| 401 | 세션 없음 또는 해당 팀 활성 구성원 아님 | `Unauthorized` |
| 403 | 역할이 `viewer` | `뷰어는 계정 정보를 볼 수 없습니다` |
| 403 | 팀에서 `credentials` 모듈이 꺼짐 (앱 마스터 제외) | `계정 정보를 쓰지 않는 팀입니다` |
| 500 | 권한 판정·조회 예외 | `요청을 처리하지 못했습니다.` + `requestId` |

- 관련 테이블·RPC: `team_memberships`, `profiles`, `member_credentials`, `teams`, `organization_admins`, `roles`, `role_permissions`

### POST /api/member-credentials — 팀원 자격증명 추가

- 인증: 로그인 세션 + 해당 팀 활성 구성원 + `members.manage` 권한 (`getServerUserRole` + `hasAdminPermission`, 조직 관리자 포함) + 팀 `credentials` 모듈 켜짐 (`loadTeamModulesForUser`, 앱 마스터는 예외)
- 설명: 해당 팀 활성 구성원에게 자격증명을 추가합니다. 비밀번호는 암호화해 저장합니다. 감사 로그 실패는 서버 로그만 남기고 성공으로 응답합니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| teamId | 예 | string | 팀 ID |
| profileId | 예 | string | 대상 구성원 프로필 ID. 해당 팀 활성 구성원이어야 함 |
| label | 예 | string | 항목 이름 |
| password | 아니오 | string | 비밀번호. 공백뿐이면 null 저장 |
| notes | 아니오 | string | 메모. 공백뿐이면 null 저장 |

- 성공 응답: `200` + `{ ok: boolean, id: number }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | JSON 파싱 실패 | `Invalid JSON` |
| 400 | teamId·profileId·label 중 없음 | `teamId, profileId, label are required` |
| 400 | 대상이 해당 팀 활성 구성원이 아님 | `profileId is not a member of this team` |
| 403 | 세션 없음, 해당 팀 활성 구성원 아님, 또는 권한 없음 | `Admin access required` |
| 403 | 팀에서 `credentials` 모듈이 꺼짐 (앱 마스터 제외) | `계정 정보를 쓰지 않는 팀입니다` |
| 500 | 조회·저장 예외 | `요청을 처리하지 못했습니다.` + `requestId` |

- 관련 테이블·RPC: `member_credentials`, `member_credential_audit_logs`, `team_memberships`, `profiles`, `teams`, `organization_admins`, `roles`, `role_permissions`

### PATCH /api/member-credentials — 팀원 자격증명 수정

- 인증: 로그인 세션 + 해당 팀 활성 구성원 + `members.manage` 권한 (`getServerUserRole` + `hasAdminPermission`, 조직 관리자 포함) + 팀 `credentials` 모듈 켜짐 (`loadTeamModulesForUser`, 앱 마스터는 예외)
- 설명: 보낸 필드만 갱신합니다. 일치하는 행이 없어도 성공으로 응답합니다. 감사 로그 실패는 서버 로그만 남기고 성공으로 응답합니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| teamId | 예 | string | 팀 ID |
| id | 예 | number | 자격증명 ID |
| label | 아니오 | string | 항목 이름. 빈 값 검사 없음 |
| password | 아니오 | string | 비밀번호. 공백뿐이면 비밀번호를 null 로 지움 |
| notes | 아니오 | string | 메모. 공백뿐이면 null 로 지움 |

- 성공 응답: `200` + `{ ok: boolean }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | JSON 파싱 실패 | `Invalid JSON` |
| 400 | teamId·id 없음 | `teamId and id are required` |
| 403 | 세션 없음, 해당 팀 활성 구성원 아님, 또는 권한 없음 | `Admin access required` |
| 403 | 팀에서 `credentials` 모듈이 꺼짐 (앱 마스터 제외) | `계정 정보를 쓰지 않는 팀입니다` |
| 500 | 저장 예외 | `요청을 처리하지 못했습니다.` + `requestId` |

- 관련 테이블·RPC: `member_credentials`, `member_credential_audit_logs`, `profiles`, `team_memberships`, `teams`, `organization_admins`, `roles`, `role_permissions`

### DELETE /api/member-credentials — 팀원 자격증명 삭제

- 인증: 로그인 세션 + 해당 팀 활성 구성원 + `members.manage` 권한 (`getServerUserRole` + `hasAdminPermission`, 조직 관리자 포함) + 팀 `credentials` 모듈 켜짐 (`loadTeamModulesForUser`, 앱 마스터는 예외)
- 설명: 자격증명을 삭제합니다. 일치하는 행이 없어도 성공으로 응답합니다. 감사 로그 실패는 서버 로그만 남기고 성공으로 응답합니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| teamId | 예 | string | 팀 ID |
| id | 예 | number | 자격증명 ID |

- 성공 응답: `200` + `{ ok: boolean }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | JSON 파싱 실패 | `Invalid JSON` |
| 400 | teamId·id 없음 | `teamId and id are required` |
| 403 | 세션 없음, 해당 팀 활성 구성원 아님, 또는 권한 없음 | `Admin access required` |
| 403 | 팀에서 `credentials` 모듈이 꺼짐 (앱 마스터 제외) | `계정 정보를 쓰지 않는 팀입니다` |
| 500 | 삭제 예외 | `요청을 처리하지 못했습니다.` + `requestId` |

- 관련 테이블·RPC: `member_credentials`, `member_credential_audit_logs`, `profiles`, `team_memberships`, `teams`, `organization_admins`, `roles`, `role_permissions`

### POST /api/member-credentials/reveal — 팀원 자격증명 비밀번호 열람

- 인증: 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)`, `viewer` 제외 + 팀 `credentials` 모듈 켜짐 (`loadTeamModulesForUser`, 앱 마스터는 예외) + 본문의 TOTP verify 토큰. 본인 자격증명이 아니면 `members.manage` 권한 필요 (`hasAdminPermission`, 조직 관리자 포함)
- 레이트리밋: 팀·사용자별 10회/5분, 공유 카운터. 카운터 장애 시 거부 (429, `Retry-After` 30초)
- 설명: 비밀번호를 복호화해 평문으로 반환합니다. 감사 로그를 남기지 못하면 값을 내주지 않습니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| teamId | 예 | string | 팀 ID |
| credentialId | 예 | number | 자격증명 ID. 정수 |
| totpToken | 예 | string | `POST /api/totp/verify` 가 발급한 토큰 (유효 5분) |

- 성공 응답: `200` + `{ password: string }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | JSON 파싱 실패 | `Invalid JSON` |
| 400 | teamId·totpToken 없음 또는 credentialId 가 정수가 아님 | `teamId, credentialId, totpToken are required` |
| 401 | 세션 없음 또는 해당 팀 활성 구성원 아님 | `Unauthorized` |
| 403 | 역할이 `viewer` | `뷰어는 계정 정보를 볼 수 없습니다` |
| 403 | 팀에서 `credentials` 모듈이 꺼짐 (앱 마스터 제외) | `계정 정보를 쓰지 않는 팀입니다` |
| 403 | 토큰 없음·만료·위조, 또는 TOTP 초기화·재설정으로 무효 | `TOTP token invalid or expired` |
| 403 | 본인 것이 아니고 `members.manage` 권한 없음 | `Forbidden` |
| 404 | 행이 없거나 저장된 비밀번호 없음 | `Password not found` |
| 500 | 토큰 검증·조회·복호화·감사 로그 예외 | `요청을 처리하지 못했습니다.` + `requestId` |

- 관련 테이블·RPC: `member_credentials`, `member_credential_audit_logs`, `totp_secrets`, `profiles`, `team_memberships`, `teams`, `organization_admins`, `roles`, `role_permissions`, `consume_rate_limit`

### GET /api/project-fields/definitions — 프로젝트 필드 정의 목록 조회

- 인증: 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)`, `viewer` 제외 + 팀 `setting_info` 모듈 켜짐 (`loadTeamModulesForUser`, 앱 마스터는 예외). TOTP 요구 없음
- 설명: 프로젝트의 필드 정의를 `sort_order` 순으로 반환합니다. 값은 포함하지 않습니다.

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| teamId | 예 | string | 팀 ID |
| projectId | 예 | string | 프로젝트 ID. 숫자 여부 검증 없이 `Number()` 변환 |

- 성공 응답: `200` + 배열 `{ id: number, team_id: string, project_id: number, name: string, label: string, field_type: string, sort_order: number, is_required: boolean, options: unknown, created_at: string, updated_at: string }[]`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | teamId·projectId 없음 | `teamId and projectId are required` |
| 401 | 세션 없음 또는 해당 팀 활성 구성원 아님 | `Unauthorized` |
| 403 | 역할이 `viewer` | `뷰어는 세팅 정보를 볼 수 없습니다` |
| 403 | 팀에서 `setting_info` 모듈이 꺼짐 (앱 마스터 제외) | `세팅 정보를 쓰지 않는 팀입니다` |
| 500 | 조회 예외 | `요청을 처리하지 못했습니다.` + `requestId` |

- 관련 테이블·RPC: `project_field_definitions`, `profiles`, `team_memberships`, `teams`

### POST /api/project-fields/definitions — 프로젝트 필드 정의 추가

- 인증: 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)`, `viewer` 제외 + 팀 `setting_info` 모듈 켜짐 (`loadTeamModulesForUser`, 앱 마스터는 예외). TOTP 요구 없음
- 설명: 프로젝트에 필드 정의를 추가합니다. `name` 이 없으면 label 에서 만들고, `sort_order` 가 없으면 현재 최댓값 + 1 을 씁니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| teamId | 예 | string | 팀 ID |
| projectId | 예 | number | 프로젝트 ID. 정수 |
| label | 예 | string | 표시 이름 |
| name | 아니오 | string | 필드 키. 기본값은 label 슬러그, 그것도 비면 `field_<시각>` |
| field_type | 아니오 | string | `text`, `url`, `secret`, `textarea`, `select`. 기본 `text` |
| sort_order | 아니오 | number | 정렬 순서 |
| is_required | 아니오 | boolean | 필수 여부. 기본 false |
| options | 아니오 | unknown | 필드 옵션. 기본 null |

- 성공 응답: `201` + 생성된 정의 행 `{ id: number, team_id: string, project_id: number, name: string, label: string, field_type: string, sort_order: number, is_required: boolean, options: unknown, created_at: string, updated_at: string }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | JSON 파싱 실패 | `Invalid JSON` |
| 400 | teamId 없음 또는 projectId 가 정수가 아님 | `teamId and projectId are required` |
| 400 | label 없음 | `label is required` |
| 400 | 허용되지 않은 field_type | `Invalid field_type: <입력값>` (동적) |
| 401 | 세션 없음 또는 해당 팀 활성 구성원 아님 | `Unauthorized` |
| 403 | 역할이 `viewer` | `Forbidden` |
| 403 | 팀에서 `setting_info` 모듈이 꺼짐 (앱 마스터 제외) | `세팅 정보를 쓰지 않는 팀입니다` |
| 404 | 해당 팀에 프로젝트 없음 | `Project not found` |
| 409 | 같은 프로젝트에 같은 name 존재 (`23505`) | `이미 같은 이름의 필드가 존재합니다.` |
| 500 | 조회·저장 예외 | `요청을 처리하지 못했습니다.` + `requestId` |

- 관련 테이블·RPC: `project_field_definitions`, `projects`, `profiles`, `team_memberships`, `teams`

### PATCH /api/project-fields/definitions — 필드 정의 수정 또는 순서 일괄 변경

- 인증: 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)`, `viewer` 제외 + 팀 `setting_info` 모듈 켜짐 (`loadTeamModulesForUser`, 앱 마스터는 예외) + `x-totp-token` 헤더의 TOTP verify 토큰 (`enforceTotp`)
- 설명: `reorder` 배열이 있으면 순서만 일괄 변경하고, 없으면 `id` 행의 보낸 필드만 갱신합니다. `reorder` 에서 일치하지 않는 id 는 오류 없이 지나갑니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| teamId | 예 | string | 팀 ID |
| reorder | 아니오 | { id: number, sort_order: number }[] | 순서 일괄 변경 |
| id | 조건부 | number | 수정할 정의 ID. `reorder` 가 없으면 필수 |
| label | 아니오 | string | 표시 이름. 빈 값 검사 없음 |
| name | 아니오 | string | 필드 키. 빈 값 검사 없음 |
| field_type | 아니오 | string | `text`, `url`, `secret`, `textarea`, `select` |
| sort_order | 아니오 | number | 정렬 순서 |
| is_required | 아니오 | boolean | 필수 여부 |
| options | 아니오 | unknown | 필드 옵션 |

- 성공 응답: `reorder` 는 `200` + `{ ok: boolean }`, 단건 수정은 `200` + 갱신된 정의 행 `{ id: number, team_id: string, project_id: number, name: string, label: string, field_type: string, sort_order: number, is_required: boolean, options: unknown, created_at: string, updated_at: string }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | JSON 파싱 실패 | `Invalid JSON` |
| 400 | teamId 없음 | `teamId is required` |
| 400 | `reorder` 가 없고 id 없음 | `id is required` |
| 400 | 허용되지 않은 field_type | `Invalid field_type: <입력값>` (동적) |
| 401 | 세션 없음 또는 해당 팀 활성 구성원 아님 | `Unauthorized` |
| 403 | 역할이 `viewer` | `Forbidden` |
| 403 | 팀에서 `setting_info` 모듈이 꺼짐 (앱 마스터 제외) | `세팅 정보를 쓰지 않는 팀입니다` |
| 403 | TOTP 토큰 없음·만료·위조 (`totpRequired: true` 동봉) | `TOTP verification required` |
| 500 | 저장 예외. 일치하는 행 없음(`.single()`)과 name 중복도 여기로 옴 | `요청을 처리하지 못했습니다.` + `requestId` |
| 503 | TOTP 시크릿 조회 실패 | `TOTP 설정을 확인하지 못했습니다.` |

- 관련 테이블·RPC: `project_field_definitions`, `totp_secrets`, `profiles`, `team_memberships`, `teams`

### DELETE /api/project-fields/definitions — 필드 정의 삭제

- 인증: 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)`, `viewer` 제외 + 팀 `setting_info` 모듈 켜짐 (`loadTeamModulesForUser`, 앱 마스터는 예외) + `x-totp-token` 헤더의 TOTP verify 토큰 (`enforceTotp`)
- 설명: 필드 정의를 삭제합니다. 일치하는 행이 없어도 성공으로 응답합니다. 값(`project_field_values`)은 FK cascade 로 함께 지워집니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| teamId | 예 | string | 팀 ID |
| id | 예 | number | 정의 ID |

- 성공 응답: `200` + `{ ok: boolean }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | JSON 파싱 실패 | `Invalid JSON` |
| 400 | teamId·id 없음 | `teamId and id are required` |
| 401 | 세션 없음 또는 해당 팀 활성 구성원 아님 | `Unauthorized` |
| 403 | 역할이 `viewer` | `Forbidden` |
| 403 | 팀에서 `setting_info` 모듈이 꺼짐 (앱 마스터 제외) | `세팅 정보를 쓰지 않는 팀입니다` |
| 403 | TOTP 토큰 없음·만료·위조 (`totpRequired: true` 동봉) | `TOTP verification required` |
| 500 | 삭제 예외 | `요청을 처리하지 못했습니다.` + `requestId` |
| 503 | TOTP 시크릿 조회 실패 | `TOTP 설정을 확인하지 못했습니다.` |

- 관련 테이블·RPC: `project_field_definitions`, `totp_secrets`, `profiles`, `team_memberships`, `teams`

### GET /api/project-fields/history — 프로젝트 필드 변경 이력 조회

- 인증: 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)` + `x-totp-token` 헤더의 TOTP verify 토큰 (`enforceTotp`). `viewer` 제외. 팀 모듈 확인 없음
- 설명: 프로젝트 변경 이력을 `changed_at`·`id` 내림차순으로 30건씩 반환합니다. `field_label` 이 비어 있으면 정의의 label, 그것도 없으면 `필드 #<id>` 로 채웁니다.

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| teamId | 예 | string | 팀 ID |
| projectId | 예 | string | 프로젝트 ID. 정수 문자열 |
| cursor | 아니오 | string | 이전 응답의 `nextCursor`. 이 id 미만의 행만 조회 |

- 성공 응답: `200` + `{ items: { id: number, team_id: string, project_id: number, field_def_id: number, revision: number, old_value: string \| null, new_value: string \| null, is_secret: boolean, action: string, changed_by: string, changed_at: string, field_label: string }[], nextCursor: number \| null }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | teamId·projectId 없음 또는 projectId 가 정수가 아님 | `teamId and projectId are required` |
| 400 | cursor 가 정수가 아님 | `cursor must be a number` |
| 401 | 세션 없음 또는 해당 팀 활성 구성원 아님 | `Unauthorized` |
| 403 | 역할이 `viewer` | `뷰어는 세팅 정보를 볼 수 없습니다` |
| 403 | TOTP 토큰 없음·만료·위조 (`totpRequired: true` 동봉) | `TOTP verification required` |
| 500 | 조회 예외 | `요청을 처리하지 못했습니다.` + `requestId` |
| 503 | TOTP 시크릿 조회 실패 | `TOTP 설정을 확인하지 못했습니다.` |

- 관련 테이블·RPC: `project_field_history`, `project_field_definitions`, `totp_secrets`, `profiles`, `team_memberships`, `teams`

### POST /api/project-fields/secrets/reveal — secret 필드 값 열람

- 인증: 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)`, `viewer` 제외 + 팀 `setting_info` 모듈 켜짐 (`loadTeamModulesForUser`, 앱 마스터는 예외) + 본문의 TOTP verify 토큰
- 레이트리밋: 팀·사용자별 10회/5분, 공유 카운터. 카운터 장애 시 거부 (429, `Retry-After` 30초)
- 설명: secret 값을 복호화해 평문으로 반환합니다. `fieldDefIds` 가 비어 있지 않으면 배치 모드이고 값이 없는 필드는 결과에서 빠집니다. 감사 로그를 남기지 못하면 값을 내주지 않습니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| teamId | 예 | string | 팀 ID |
| projectId | 예 | number | 프로젝트 ID. 정수 |
| fieldDefId | 조건부 | number | 단건 모드의 정의 ID. 정수. `fieldDefIds` 가 없을 때 필수 |
| fieldDefIds | 조건부 | number[] | 배치 모드의 정의 ID 목록. 정수, 중복 제거 후 최대 50개. `fieldDefId` 가 없을 때 필수 |
| totpToken | 사실상 예 | string | `POST /api/totp/verify` 가 발급한 토큰 (유효 5분). 없으면 400 이 아니라 403 |

- 성공 응답: 단건 `200` + `{ value: string }`, 배치 `200` + `{ values: Record<number, string> }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | JSON 파싱 실패 | `Invalid JSON` |
| 400 | teamId 없음, projectId 가 정수가 아님, 또는 fieldDefId·fieldDefIds 둘 다 유효하지 않음 | `teamId, projectId, fieldDefId(s) are required` |
| 400 | fieldDefIds 에 정수가 아닌 값 | `fieldDefIds must be integers` |
| 400 | fieldDefIds 가 50개 초과 | `fieldDefIds는 최대 50개까지 요청할 수 있습니다.` |
| 401 | 세션 없음 또는 해당 팀 활성 구성원 아님 | `Unauthorized` |
| 403 | 역할이 `viewer` | `Forbidden` |
| 403 | 팀에서 `setting_info` 모듈이 꺼짐 (앱 마스터 제외) | `세팅 정보를 쓰지 않는 팀입니다` |
| 403 | 토큰 없음·만료·위조 (`totpRequired` 없음) | `TOTP verification required` |
| 404 | 단건 모드에서 값 없음 | `Secret not found` |
| 500 | 토큰 검증·조회·복호화·감사 로그 예외 | `요청을 처리하지 못했습니다.` + `requestId` |

- 관련 테이블·RPC: `project_field_values`, `project_field_audit_logs`, `totp_secrets`, `profiles`, `team_memberships`, `teams`, `consume_rate_limit`

### GET /api/project-fields/values — 프로젝트 필드 값 목록 조회

- 인증: 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)` + `x-totp-token` 헤더의 TOTP verify 토큰 (`enforceTotp`). `viewer` 제외 + 팀 `setting_info` 모듈 켜짐 (`loadTeamModulesForUser`, 앱 마스터는 예외)
- 설명: 필드 값을 반환합니다. `projectId` 가 없으면 팀 전체 값을 반환합니다. secret 값은 `value` 를 null 로 두고 `has_secret` 만 true 로 표시합니다.

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| teamId | 예 | string | 팀 ID |
| projectId | 아니오 | string | 프로젝트 ID. 숫자 문자열 |

- 성공 응답: `200` + 배열 `{ id: number, project_id: number, field_def_id: number, value: string \| null, has_secret: boolean, updated_at: string }[]`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | teamId 없음 | `teamId is required` |
| 400 | projectId 가 숫자가 아님 | `projectId must be a number` |
| 401 | 세션 없음 또는 해당 팀 활성 구성원 아님 | `Unauthorized` |
| 403 | 역할이 `viewer` | `뷰어는 세팅 정보를 볼 수 없습니다` |
| 403 | 팀에서 `setting_info` 모듈이 꺼짐 (앱 마스터 제외) | `세팅 정보를 쓰지 않는 팀입니다` |
| 403 | TOTP 토큰 없음·만료·위조 (`totpRequired: true` 동봉) | `TOTP verification required` |
| 500 | 조회 예외 | `요청을 처리하지 못했습니다.` + `requestId` |
| 503 | TOTP 시크릿 조회 실패 | `TOTP 설정을 확인하지 못했습니다.` |

- 관련 테이블·RPC: `project_field_values`, `totp_secrets`, `profiles`, `team_memberships`, `teams`

### PUT /api/project-fields/values — 프로젝트 필드 값 일괄 저장

- 인증: 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)`, `viewer` 제외 + 팀 `setting_info` 모듈 켜짐 (`loadTeamModulesForUser`, 앱 마스터는 예외) + `x-totp-token` 헤더의 TOTP verify 토큰 (`enforceTotp`)
- 설명: 필드별로 순차 저장하고 변경분을 이력에 기록합니다. 해당 프로젝트의 정의가 아닌 필드는 건너뜁니다. secret 은 암호화해 저장하고, 빈 값이 오면 기존 값을 유지합니다. 이력의 secret 값은 마스킹 문자열입니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| teamId | 예 | string | 팀 ID |
| projectId | 예 | number | 프로젝트 ID. 정수 검증 없음 |
| fields | 예 | { field_def_id: number, value: string \| null }[] | 저장할 필드 값 |

- 성공 응답: `200` + `{ ok: boolean, changedCount: number }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | JSON 파싱 실패 | `Invalid JSON` |
| 400 | teamId·projectId 없음 또는 fields 가 배열이 아님 | `teamId, projectId, fields are required` |
| 401 | 세션 없음 또는 해당 팀 활성 구성원 아님 | `Unauthorized` |
| 403 | 역할이 `viewer` | `Forbidden` |
| 403 | 팀에서 `setting_info` 모듈이 꺼짐 (앱 마스터 제외) | `세팅 정보를 쓰지 않는 팀입니다` |
| 403 | TOTP 토큰 없음·만료·위조 (`totpRequired: true` 동봉) | `TOTP verification required` |
| 500 | 조회·저장·암호화·이력 기록 예외 | `요청을 처리하지 못했습니다.` + `requestId` |
| 503 | TOTP 시크릿 조회 실패 | `TOTP 설정을 확인하지 못했습니다.` |

- 관련 테이블·RPC: `project_field_definitions`, `project_field_values`, `project_field_history`, `totp_secrets`, `profiles`, `team_memberships`, `teams`

### DELETE /api/projects — 프로젝트 삭제

- 인증: 로그인 세션 + 해당 팀 활성 구성원 `getServerUserRole(teamId)`, `viewer` 제외 + `x-totp-token` 헤더의 TOTP verify 토큰 (`enforceTotp`)
- 설명: 프로젝트를 삭제합니다. 필드 정의·값은 FK cascade 로 함께 지워집니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| teamId | 예 | string | 팀 ID |
| projectId | 예 | number | 프로젝트 ID. 정수 |

- 성공 응답: `200` + `{ ok: boolean }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | JSON 파싱 실패 | `Invalid JSON` |
| 400 | teamId 없음 또는 projectId 가 정수가 아님 | `teamId and projectId are required` |
| 401 | 세션 없음 또는 해당 팀 활성 구성원 아님 | `Unauthorized` |
| 403 | 역할이 `viewer` | `Forbidden` |
| 403 | TOTP 토큰 없음·만료·위조 (`totpRequired: true` 동봉) | `TOTP verification required` |
| 404 | 해당 팀에 프로젝트 없음 | `Project not found` |
| 500 | 삭제 예외 | `요청을 처리하지 못했습니다.` + `requestId` |
| 503 | TOTP 시크릿 조회 실패 | `TOTP 설정을 확인하지 못했습니다.` |

- 관련 테이블·RPC: `projects`, `totp_secrets`, `profiles`, `team_memberships`, `teams`

### GET /api/team-context — 현재 팀 컨텍스트 조회

- 인증: 로그인 세션 `getServerUser`, 활성 프로필과 활성 팀 소속 필요
- 설명: 선택 팀 쿠키의 팀, 기본 팀, 첫 번째 팀 순으로 팀을 골라 소속 팀·구성원·역할·활성 모듈·조직 등급·리포트 기간을 반환하고 선택 팀 쿠키를 다시 설정합니다. 쿠키의 팀에 소속되지 않았으면 오류 없이 다음 후보로 넘어갑니다.
- 요청 본문: 없음
- 성공 응답: `200` + `{ teamId: string, teams: { id: string, name: string, role: string, isDefault: boolean }[], members: string[], memberOptions: { id: number \| null, name: string, role: string }[], member: string, playerId: number \| null, avatarUrl: string \| null, role: string, modules: string[], isAppMaster: boolean, orgGrade: "app_master" \| "organization_admin" \| null, masterOnlyModules: string[], reportStartDow: number, reportEndDow: number }`. `memberOptions[].role` 은 팀 역할(`admin`·`member`·`viewer`). 앱 마스터면 `modules` 는 전체 모듈이고 팀에서 꺼진 모듈은 `masterOnlyModules` 에 따로 담깁니다. `orgGrade` 는 앱 마스터 > 조직 관리자 순이며 조회 오류는 `null`. `reportStartDow`·`reportEndDow` 는 팀 주간 리포트 기간 요일(0=일 … 6=토, `teams.report_start_dow`·`report_end_dow`, db/V88)이고 값이 없거나 0~6 정수가 아니면 4(목)
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 세션 없음 또는 이메일 없음 | `Unauthorized` |
| 403 | 프로필 없음 또는 계정 비활성 | `No active profile` |
| 403 | 활성 소속 없음 | `No active team membership` |
| 403 | 소속 팀 중 활성 팀 없음 | `No active team` |
| 500 | 처리 중 예외 | `Failed to load team context` |

- 관련 테이블·RPC: `profiles`, `team_memberships`, `teams`, `team_modules`, `players`, `organization_admins`, `app_masters`

### PUT /api/team-context — 현재 팀 전환

- 인증: 로그인 세션 `getServerUser`, 활성 프로필과 대상 팀의 활성 소속 필요
- 설명: 요청한 팀의 컨텍스트를 반환하고 선택 팀 쿠키를 그 팀으로 설정합니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| teamId | 예 | string | 전환할 팀 ID |

- 성공 응답: `200` + `{ teamId: string, teams: { id: string, name: string, role: string, isDefault: boolean }[], members: string[], memberOptions: { id: number \| null, name: string, role: string }[], member: string, playerId: number \| null, avatarUrl: string \| null, role: string, modules: string[], isAppMaster: boolean, orgGrade: "app_master" \| "organization_admin" \| null, masterOnlyModules: string[], reportStartDow: number, reportEndDow: number }`. `memberOptions[].role` 은 팀 역할(`admin`·`member`·`viewer`). 앱 마스터면 `modules` 는 전체 모듈이고 팀에서 꺼진 모듈은 `masterOnlyModules` 에 따로 담깁니다. `orgGrade` 는 앱 마스터 > 조직 관리자 순이며 조회 오류는 `null`. `reportStartDow`·`reportEndDow` 는 팀 주간 리포트 기간 요일(0=일 … 6=토, `teams.report_start_dow`·`report_end_dow`, db/V88)이고 값이 없거나 0~6 정수가 아니면 4(목)
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | teamId 없음 또는 문자열이 아님 | `teamId is required` |
| 401 | 세션 없음 또는 이메일 없음 | `Unauthorized` |
| 403 | 프로필 없음 또는 계정 비활성 | `No active profile` |
| 403 | 활성 소속 없음 | `No active team membership` |
| 403 | 소속 팀 중 활성 팀 없음 | `No active team` |
| 403 | 대상 팀의 활성 구성원이 아님 | `Not a member of this team` |
| 500 | JSON 파싱 실패 포함 처리 중 예외 | `Failed to switch team` |

- 관련 테이블·RPC: `profiles`, `team_memberships`, `teams`, `team_modules`, `players`, `organization_admins`, `app_masters`

## 5. 크론 배치

### GET /api/players/reset-exp — 월간·주간 EXP 초기화 (크론)

- 인증: `Authorization: Bearer <크론 시크릿>` `isCronAuthorized`. 시크릿 미설정 시 개발 환경에서만 통과, 프로덕션은 거부
- 레이트리밋: 라우트 전체 5회/5분, 공유 카운터. 카운터 장애 시 통과
- 설명: 크론이 매일 호출합니다(0.4 참고). `monthly` 는 KST 1일에만 활성 팀별로 `players.month_exp` 를 0 으로 갱신합니다. `weekly` 는 KST 일요일(`CALENDAR_WEEK_START_DOW = 0`)에만 활성 팀별로 `reset_team_week_exp` RPC(db/V87)를 호출해 `week_exp` 를 `last_week_exp` 로 옮긴 뒤 0 으로 만듭니다. 대상 날짜가 아니면 아무것도 바꾸지 않고 `200` + `skipped: true` 로 응답합니다. 한 팀이 실패해도 나머지 팀은 계속 초기화하고, 실패한 팀이 있으면 끝에 `500` 으로 응답합니다.

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| type | 예 | `monthly` \| `weekly` | 초기화 주기 |

- 성공 응답: `200` + `{ message: string, count: number }` (`count` 는 초기화한 인원 합계). 대상 날짜가 아니면 `200` + `{ skipped: true, message: string }` (`KST 기준 오늘은 <날짜>(<일>일)로 월 초기화 대상이 아닙니다` 또는 `KST 기준 오늘은 <날짜>로 주 초기화(일요일) 대상이 아닙니다`, 동적)
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | type 이 `monthly`·`weekly` 가 아님 | `error: "type 파라미터가 필요해요 (monthly \| weekly)"` |
| 401 | 크론 인증 실패 | `error: "Unauthorized"` |
| 500 | 팀 목록 조회 실패 | `error: "<DB 오류 메시지 그대로>"` (동적) |
| 500 | 일부 팀 초기화 실패 (나머지 팀은 처리됨, `failedTeams: string[]`, `count: number` 동봉) | `error: "<type> EXP 초기화 일부 실패"` (동적) |

- 관련 테이블·RPC: `teams`, `players`, `reset_team_week_exp`, `consume_rate_limit`

### GET /api/report-embed/snapshots — 끝난 리포트 기간 임베드 저장본 저장 (크론)

- 인증: `Authorization: Bearer <크론 시크릿>` `isCronAuthorized`. 시크릿 미설정 시 개발 환경에서만 통과, 프로덕션은 거부
- 레이트리밋: 라우트 전체 5회/5분, 공유 카운터. 카운터 장애 시 통과
- 설명: 크론이 매일 00:05(KST) 호출합니다(0.4 참고). 활성 팀마다 **가장 최근에 끝난 리포트 기간**(offset -1, 회의날이 어제 이전인 기간)의 임베드 업무 카드를 지금 상태로 `report_embed_snapshots`(db/V95)에 저장합니다. 이미 저장본이 있으면 건드리지 않아서 여러 번 돌아도 처음 저장본이 남고, 하루 빠지면 다음 날 채웁니다. 보관된 팀·리포트 모듈 꺼진 팀은 건너뜁니다. 한 팀이 실패해도 나머지 팀은 계속 저장하고, 실패한 팀이 있으면 `500` 으로 응답합니다. 기준은 [ADR](../adr/리포트-노션-임베드.md).
- 요청 본문: 없음
- 성공 응답: `200` + `{ results: { [teamId]: "saved:<기간 시작>" | "exists:<기간 시작>" | "unavailable" }, failed: [] }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 크론 인증 실패 | `error: "Unauthorized"` |
| 429 | 레이트리밋 초과 (`Retry-After` 헤더) | `요청이 너무 많습니다. 잠시 후 다시 시도해주세요.` |
| 500 | 팀 목록 조회 실패 | `error: "팀 목록을 읽지 못했어요"` |
| 500 | 일부 팀 저장 실패 (나머지 팀은 처리됨) | `{ results, failed: string[] }` |

- 관련 테이블·RPC: `teams`, `team_modules`, `team_memberships`, `tasks`, `report_embed_snapshots`, `consume_rate_limit`

### GET /api/seasons/close — 활성 시즌 종료 (크론)

- 인증: `Authorization: Bearer <크론 시크릿>` `isCronAuthorized`. 시크릿 미설정 시 개발 환경에서만 통과, 프로덕션은 거부
- 레이트리밋: 라우트 전체 5회/5분, 공유 카운터. 카운터 장애 시 통과
- 설명: `POST` 핸들러를 그대로 호출합니다 (Vercel Cron 용). 시즌별 결과는 아래 `POST` 와 같습니다.

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| force | 아니오 | string | `true` 이면 종료일과 무관하게 활성 시즌 전부 종료 |

- 성공 응답: `200` + `{ message: string, results: string[] }`. 시즌별 실패도 `200` 이며 `results` 항목으로만 알림
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 크론 인증 실패 | `error: "Unauthorized"` |
| 500 | 종료 대상 시즌 조회 실패 | `error: "<DB 오류 메시지 그대로>"` (동적) |

- 관련 테이블·RPC: `seasons`, `team_memberships`, `players`, `tasks`, `team_modules`, `close_season`, `append_player_icon`, `consume_rate_limit`

### POST /api/seasons/close — 활성 시즌 종료

- 인증: `Authorization: Bearer <크론 시크릿>` `isCronAuthorized`. 시크릿 미설정 시 개발 환경에서만 통과, 프로덕션은 거부
- 레이트리밋: 라우트 전체 5회/5분, 공유 카운터. 카운터 장애 시 통과
- 설명: 종료일이 지난 활성 시즌(KST 기준)별로 EXP 순위와 특별상을 계산해 `close_season` RPC 로 저장하고, 수상 칭호를 `players.icons` 에 추가합니다. 팀에서 `tasks` 모듈이 꺼져 있으면(`loadEnabledTeamModules`) 업무를 조회하지 않아 업무 기반 특별상이 집계되지 않습니다. 대상이 없으면 `results` 가 빈 배열입니다. 칭호 추가 실패는 서버 로그만 남깁니다.

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| force | 아니오 | string | `true` 이면 종료일과 무관하게 활성 시즌 전부 종료 |

- 성공 응답: `200` + `{ message: string, results: string[] }`. 시즌별 실패도 `200` 이며 `results` 항목으로만 알림
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 크론 인증 실패 | `error: "Unauthorized"` |
| 500 | 종료 대상 시즌 조회 실패 | `error: "<DB 오류 메시지 그대로>"` (동적) |

- 관련 테이블·RPC: `seasons`, `team_memberships`, `players`, `tasks`, `team_modules`, `close_season`, `append_player_icon`, `consume_rate_limit`

## 6. 관리자

### GET /api/admin/bootstrap — 관리자 세션 정보 조회

- 인증: 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "admin.read")`. `team` 이 없으면 첫 scope(조직 관리자는 조직 전체, 그 외는 첫 관리 팀) 기준.
- 설명: 호출자의 신원, 접근 가능한 scope 목록, 현재 scope 를 돌려준다.

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| team | 아니오 | string | 대상 팀 ID. 앞뒤 공백 제거, 빈 값은 미지정으로 처리 |

- 요청 본문: 없음
- 성공 응답: `200` + `{ identity: AdminIdentity, scopes: AdminScope[], currentScope: AdminScope }`. 타입은 `src/features/admin/types.ts`. `identity` 는 `{ email, name, avatarUrl, isOrganizationAdmin, isAppMaster }` 이며 `isAppMaster` 는 조직 관리자이면서 `app_masters`(db/V89)에 있을 때만 true (조회 오류는 false). 앱 마스터라도 관리자 권한 판정은 조직 관리자와 같습니다
- 오류: (모든 행 `{ message, requestId }`)

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 세션이 없거나 사용자 이메일 없음 | `로그인이 필요합니다.` |
| 403 | 활성 소속 없음 (조직 관리자도 동일) | `활성화된 소속이 없습니다.` |
| 403 | 조직 관리자가 아니고 `admin.read` 보유 소속 없음 | `관리자 권한이 없습니다.` |
| 403 | 요청 팀이 허용 범위 밖이거나 보관된 팀 | `선택한 팀을 관리할 권한이 없습니다.` |
| 403 | 팀 미지정이고 관리 가능한 scope 없음 | `관리 가능한 팀이 없습니다.` |
| 500 | 그 외 예외 (DB 오류 등) | `관리자 요청을 처리하지 못했습니다.` |

- 관련 테이블·RPC: profiles, team_memberships, roles, role_permissions, organization_admins, app_masters, teams

### GET /api/admin/dashboard — 대시보드 조회

- 인증: 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "admin.read")`. `team` 이 없으면 첫 scope 기준.
- 설명: 현재 scope 의 구성원·대기 요청·프로젝트·미완료 업무 집계, 팀 요약, 최근 감사 로그 8건을 돌려준다. 조직 범위의 팀 요약은 활성 팀만 포함한다.

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| team | 아니오 | string | 대상 팀 ID. 앞뒤 공백 제거, 빈 값은 미지정으로 처리 |

- 요청 본문: 없음
- 성공 응답: `200` + `{ generatedAt: string, totals: { members: number, pendingRequests: number, suspendedMembers: number, activeProjects: number, openTasks: number }, teams: AdminTeam[], recentActivity: AdminActivity[] }`
- 오류: (모든 행 `{ message, requestId }`)

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 세션이 없거나 사용자 이메일 없음 | `로그인이 필요합니다.` |
| 403 | 활성 소속 없음 (조직 관리자도 동일) | `활성화된 소속이 없습니다.` |
| 403 | 조직 관리자가 아니고 `admin.read` 보유 소속 없음 | `관리자 권한이 없습니다.` |
| 403 | 요청 팀이 허용 범위 밖이거나 보관된 팀 | `선택한 팀을 관리할 권한이 없습니다.` |
| 403 | 팀 미지정이고 관리 가능한 scope 없음 | `관리 가능한 팀이 없습니다.` |
| 500 | 그 외 예외 (DB 오류 등) | `관리자 요청을 처리하지 못했습니다.` |

- 관련 테이블·RPC: profiles, team_memberships, roles, role_permissions, organization_admins, teams, players, projects, tasks, admin_audit_logs

### GET /api/admin/integrations — 연동 현황 조회

- 인증: 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "integrations.read")`. `team` 이 없으면 첫 scope 기준.
- 설명: 현재 scope 의 팀 캘린더 설정과 캘린더 연결 행, 웹훅·알림 설정 건수를 돌려준다. 웹훅 URL 은 조회하지 않는다. 테이블이 없으면(`42P01`) 빈 목록으로 처리한다.

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| team | 아니오 | string | 대상 팀 ID. 앞뒤 공백 제거, 빈 값은 미지정으로 처리 |

- 요청 본문: 없음
- 성공 응답: `200` + `{ teamCalendars: { team_id, calendar_id, connection_email, updated_at }[], calendarConnections: { team_id, email, google_email, connected_at, updated_at }[], webhookCount: number, notificationCount: number, morningEnabledCount: number }`
- 오류: (모든 행 `{ message, requestId }`)

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 세션이 없거나 사용자 이메일 없음 | `로그인이 필요합니다.` |
| 403 | 활성 소속 없음 (조직 관리자도 동일) | `활성화된 소속이 없습니다.` |
| 403 | 조직 관리자가 아니고 `admin.read` 보유 소속 없음 | `관리자 권한이 없습니다.` |
| 403 | 요청 팀이 허용 범위 밖이거나 보관된 팀 | `선택한 팀을 관리할 권한이 없습니다.` |
| 403 | 팀 미지정이고 관리 가능한 scope 없음 | `관리 가능한 팀이 없습니다.` |
| 403 | 현재 scope 에 `integrations.read` 없음 | `이 작업을 수행할 권한이 없습니다.` |
| 500 | 그 외 예외 (DB 오류 등) | `관리자 요청을 처리하지 못했습니다.` |

- 관련 테이블·RPC: profiles, team_memberships, roles, role_permissions, organization_admins, teams, agent_team_calendar_settings, agent_calendar_connections, agent_member_webhooks, agent_member_notification_settings

### GET /api/admin/logs — 감사 로그 조회

- 인증: 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "audit.read")`. `team` 이 없으면 첫 scope 기준.
- 설명: 현재 scope 의 감사 로그를 최신순으로 최대 100건 돌려준다. 페이지네이션은 없고, 테이블이 없으면(`42P01`) 빈 배열이다.

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| team | 아니오 | string | 대상 팀 ID. 앞뒤 공백 제거, 빈 값은 미지정으로 처리 |

- 요청 본문: 없음
- 성공 응답: `200` + `{ logs: AdminActivity[] }`
- 오류: (모든 행 `{ message, requestId }`)

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 세션이 없거나 사용자 이메일 없음 | `로그인이 필요합니다.` |
| 403 | 활성 소속 없음 (조직 관리자도 동일) | `활성화된 소속이 없습니다.` |
| 403 | 조직 관리자가 아니고 `admin.read` 보유 소속 없음 | `관리자 권한이 없습니다.` |
| 403 | 요청 팀이 허용 범위 밖이거나 보관된 팀 | `선택한 팀을 관리할 권한이 없습니다.` |
| 403 | 팀 미지정이고 관리 가능한 scope 없음 | `관리 가능한 팀이 없습니다.` |
| 403 | 현재 scope 에 `audit.read` 없음 | `이 작업을 수행할 권한이 없습니다.` |
| 500 | 그 외 예외 (DB 오류 등) | `관리자 요청을 처리하지 못했습니다.` |

- 관련 테이블·RPC: profiles, team_memberships, roles, role_permissions, organization_admins, teams, admin_audit_logs

### GET /api/admin/members — 구성원 조회

- 인증: 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "members.read")`. `team` 이 없으면 첫 scope(조직 관리자는 조직 전체, 그 외는 첫 관리 팀) 기준.
- 설명: 현재 scope 의 팀 소속을 `team_memberships`·`profiles` 기준으로 `sort_order`, `id` 순서로 돌려준다. 레벨·경험치는 `players` 에서 보완한다. 호출자가 조직 관리자면 구성원별 `orgGrade`(`app_master` / `organization_admin` / null, 보기 전용 표시)를 채우고, 그 외에는 모두 null 이다. 등급 테이블 조회 오류는 등급 없이(null) 응답한다. 호출자가 앱 마스터면 구성원별 `lastSignInAt`(마지막 로그인)·`lastActiveAt`(마지막 세션 토큰 갱신, 세션이 없으면 로그인 시각)을 `admin_member_last_activity`(db/V90, service role)로 채우고, 그 외에는 RPC 를 부르지 않고 null 이다. RPC 가 없거나 실패하면 시각만 null 로 응답한다.

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| team | 아니오 | string | 대상 팀 ID. 앞뒤 공백 제거, 빈 값은 미지정으로 처리 |

- 요청 본문: 없음
- 성공 응답: `200` + `{ members: AdminMember[] }`. `lastSignInAt`·`lastActiveAt` 은 ISO 시각 문자열 또는 null
- 오류: (모든 행 `{ message, requestId }`)

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 세션이 없거나 사용자 이메일 없음 | `로그인이 필요합니다.` |
| 403 | 활성 소속 없음 (조직 관리자도 동일) | `활성화된 소속이 없습니다.` |
| 403 | 조직 관리자가 아니고 `admin.read` 보유 소속 없음 | `관리자 권한이 없습니다.` |
| 403 | 요청 팀이 허용 범위 밖이거나 보관된 팀 | `선택한 팀을 관리할 권한이 없습니다.` |
| 403 | 팀 미지정이고 관리 가능한 scope 없음 | `관리 가능한 팀이 없습니다.` |
| 403 | 현재 scope 에 `members.read` 없음 | `이 작업을 수행할 권한이 없습니다.` |
| 500 | 그 외 예외 (DB 오류 등) | `관리자 요청을 처리하지 못했습니다.` |

- 관련 테이블·RPC: profiles, team_memberships, roles, role_permissions, organization_admins, app_masters, teams, players, admin_member_last_activity

### POST /api/admin/members — 다른 팀에 구성원 소속 추가

- 인증: 쿠키 세션 + 관리자 세션 `requireAdminSession(teamId, "members.manage")` + 부여할 역할의 권한 전체 보유(`assertCanAssignRole`, `admin` 은 전체 권한 필요).
- 설명: 로그인 이력이 있는 활성 프로필을 대상 팀에 추가한다. 이메일은 앞뒤 공백 제거 후 소문자로 바꿔 조회하며, 추가·감사 로그는 RPC 한 트랜잭션에서 처리한다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| email | 예 | string | 추가할 사용자의 이메일 |
| teamId | 예 | string | 추가할 팀 ID |
| role | 아니오 | `admin` / `viewer` / `member` | 그 외 값·미지정은 `member` 로 처리 |

- 성공 응답: `200` + `{ membership: { id: string, team_id: string, role: string, status: string, is_default: boolean, legacy_player_id: number } }` (`legacy_player_id` 는 V64 RPC 반환값 기준, TS 캐스트에는 없음)
- 오류: (행에 표시가 없으면 `{ message, requestId }`)

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | 본문이 올바른 JSON 이 아님 | `요청 본문이 올바른 JSON이 아닙니다.` |
| 400 | 본문이 JSON 객체가 아님 | `요청 본문 형식이 올바르지 않습니다.` |
| 400 | `email` 또는 `teamId` 가 문자열이 아님 (`{ message }` 만, requestId 없음) | `잘못된 멤버십 추가 요청입니다.` |
| 400 | RPC 입력 검증 실패 (`22023`) | 동적: RPC 메시지 전달. V64 정의 기준 `유효하지 않은 역할입니다: <role>` |
| 401 | 세션이 없거나 사용자 이메일 없음 | `로그인이 필요합니다.` |
| 403 | 활성 소속 없음 (조직 관리자도 동일) | `활성화된 소속이 없습니다.` |
| 403 | 조직 관리자가 아니고 `admin.read` 보유 소속 없음 | `관리자 권한이 없습니다.` |
| 403 | 요청 팀이 허용 범위 밖이거나 보관된 팀 | `선택한 팀을 관리할 권한이 없습니다.` |
| 403 | `teamId` 가 빈 문자열이고 관리 가능한 scope 없음 | `관리 가능한 팀이 없습니다.` |
| 403 | 현재 scope 에 `members.manage` 없음 | `이 작업을 수행할 권한이 없습니다.` |
| 403 | 호출자가 보유하지 않은 권한이 역할에 포함됨 | `보유하지 않은 권한이 포함된 역할은 부여할 수 없습니다.` |
| 404 | 해당 이메일의 프로필 없음 | `로그인 이력이 있는 사용자만 다른 팀에 추가할 수 있습니다.` |
| 409 | 프로필 계정 상태가 `active` 가 아님 | `활성 상태 사용자만 다른 팀에 추가할 수 있습니다.` |
| 409 | 이미 해당 팀 소속 (사전 조회 또는 RPC `23505`) | `이미 해당 팀 소속입니다.` |
| 409 | 팀 안에 같은 이름의 구성원 존재 (`players_team_name_uidx`) | 동적: `해당 팀에 같은 이름(<표시 이름>)의 구성원이 이미 있습니다. 표시 이름을 바꾼 뒤 다시 추가해 주세요.` |
| 500 | 그 외 예외 (DB 오류, RPC `P0002` 등) | `관리자 요청을 처리하지 못했습니다.` |
| 503 | 프로필 스키마 미적용 | `V31 정규화 마이그레이션이 필요합니다.` |
| 503 | RPC 미존재 (`42883`, `PGRST202`) | `멤버십 추가 기능을 사용하려면 V61 마이그레이션이 필요합니다.` |

- 관련 테이블·RPC: profiles, team_memberships, roles, role_permissions, organization_admins, teams, admin_add_team_membership

### PATCH /api/admin/members — 구성원 순서·계정 상태·소속 변경

- 인증: 쿠키 세션 + 모드별 관리자 세션.
  - 순서 변경: `requireAdminSession(teamId, "members.manage")`
  - 계정 상태: `requireAdminSession(null, "members.manage")` + 조직 관리자만 (RPC 에서 재확인)
  - 소속 변경: `requireAdminSession(teamId, "members.manage")` + 부여할 역할의 권한 전체 보유(`assertCanAssignRole`)
- 설명: 본문으로 모드를 나눈다. `action: "reorder"` 는 순서 변경, 그 외 `scope: "account"` 는 사람 단위 계정 정지·복구, 나머지는 팀 소속의 역할·상태 변경이다. 소속 변경은 `players` 행이 있으면 그 경로로, 없으면 `membershipId` 로 `team_memberships` 를 직접 고친다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| action | 아니오 | string | `reorder` 면 순서 변경 모드. 다른 값은 모드 판별에서 무시 |
| scope | 아니오 | string | `account` 면 계정 상태 모드 (`action` 이 `reorder` 가 아닐 때). 다른 값은 무시 |
| teamId | 조건부 | string | 순서 변경·소속 변경에서 필수. 순서 변경은 공백만 있어도 거부 |
| order | 조건부 | `{ membershipId?: string, playerId?: number, sortOrder: number }[]` | 순서 변경에서 필수. 비어 있으면 안 되고 `sortOrder` 는 0..n-1 순열. 팀 활성 구성원 전체와 일치해야 함(RPC 검증) |
| email | 조건부 | string | 계정 상태에서 필수. 공백만 있으면 거부 |
| status | 조건부 | `active` / `suspended` | 계정 상태에서 필수. 소속 변경에서는 선택이며 다른 값은 무시 |
| id | 조건부 | integer | 소속 변경에서 필수 (`players.id`). `0` 은 `membershipId` 가 있을 때만 허용 |
| membershipId | 아니오 | string | 소속 변경에서 `players` 행이 없는 구성원의 멤버십 ID. `players` 행이 있으면 쓰지 않음 |
| role | 아니오 | `admin` / `member` | 소속 변경 역할. 그 외 값(`viewer` 포함)은 무시. `roleId` 와 동시 지정 불가 |
| roleId | 아니오 | string | 소속 변경에 배정할 역할 ID. 문자열이 아니면 무시 |

- 성공 응답:
  - 순서 변경: `200` + `{ ok: true }`
  - 계정 상태: `200` + `{ account: { changed: boolean, account_status: string } }`
  - 소속 변경: `200` + `{ member: { id, name, email, team_id, role, status } | null }` (`players` 행이 없는 구성원을 고치면 `null`)
- 오류: (행에 표시가 없으면 `{ message, requestId }`)

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | 공통: 본문이 올바른 JSON 이 아님 | `요청 본문이 올바른 JSON이 아닙니다.` |
| 400 | 공통: 본문이 JSON 객체가 아님 | `요청 본문 형식이 올바르지 않습니다.` |
| 400 | 순서: `teamId` 가 없거나 공백 (`{ message }` 만, requestId 없음) | `잘못된 순서 변경 요청입니다.` |
| 400 | 순서: `order` 가 배열이 아니거나 비어 있음 (`{ message }` 만) | `순서 목록이 비어 있거나 올바르지 않습니다.` |
| 400 | 순서: 항목이 객체가 아님 (`{ message }` 만) | `순서 목록 항목이 올바르지 않습니다.` |
| 400 | 순서: `membershipId`·양수 `playerId` 둘 다 없음 (`{ message }` 만) | `구성원 식별자가 없는 항목이 있습니다.` |
| 400 | 순서: `membershipId` 또는 `playerId` 중복 (`{ message }` 만) | `중복된 구성원이 포함되어 있습니다.` |
| 400 | 순서: `sortOrder` 가 정수가 아님 (`{ message }` 만) | `순서 값은 정수여야 합니다.` |
| 400 | 순서: `sortOrder` 가 범위 밖 (`{ message }` 만) | `순서 값은 0부터 연속된 정수여야 합니다.` |
| 400 | 순서: `sortOrder` 중복 (`{ message }` 만) | `중복된 순서 값이 있습니다.` |
| 400 | 순서: RPC 검증 실패 (`22023`) | 동적: RPC 메시지 전달. V49 정의 기준 `멤버십 ID가 없거나 형식이 올바르지 않은 항목이 있습니다.`, `순서 목록이 팀의 활성 구성원 전체와 일치하지 않습니다.` 등 |
| 400 | 계정: `email` 또는 `status` 가 잘못됨 (`{ message }` 만) | `잘못된 계정 상태 변경 요청입니다.` |
| 400 | 소속: `id` 가 잘못됐거나 `teamId` 가 문자열이 아님 (`{ message }` 만) | `잘못된 구성원 변경 요청입니다.` |
| 400 | 소속: 변경할 값 없음 | `변경할 항목이 없습니다.` |
| 400 | 소속: `role` 과 `roleId` 동시 지정 | `roleId와 role은 함께 변경할 수 없습니다.` |
| 400 | 소속: 역할이 없거나 비활성이거나 다른 팀 역할 | `이 팀에 배정할 수 없는 역할입니다.` |
| 400 | 소속: `players` 행의 팀이 `teamId` 와 다름 | `선택한 팀의 구성원이 아닙니다.` |
| 401 | 공통: 세션이 없거나 사용자 이메일 없음 | `로그인이 필요합니다.` |
| 403 | 공통: 활성 소속 없음 (조직 관리자도 동일) | `활성화된 소속이 없습니다.` |
| 403 | 공통: 조직 관리자가 아니고 `admin.read` 보유 소속 없음 | `관리자 권한이 없습니다.` |
| 403 | 순서·소속: 요청 팀이 허용 범위 밖이거나 보관된 팀 | `선택한 팀을 관리할 권한이 없습니다.` |
| 403 | 공통: 팀 미지정(빈 문자열 포함)이고 관리 가능한 scope 없음 | `관리 가능한 팀이 없습니다.` |
| 403 | 공통: 현재 scope 에 `members.manage` 없음 | `이 작업을 수행할 권한이 없습니다.` |
| 403 | 계정: 조직 관리자가 아님 | `조직 관리자만 계정 상태를 변경할 수 있습니다.` |
| 403 | 계정: RPC 권한 재확인 실패 (`42501`) | 동적: RPC 메시지 전달. V72 정의 기준 `조직 관리자만 계정 상태를 변경할 수 있습니다.` |
| 403 | 소속: 호출자가 보유하지 않은 권한이 역할에 포함됨 | `보유하지 않은 권한이 포함된 역할은 부여할 수 없습니다.` |
| 404 | 계정: 계정 없음 (RPC `P0002`) | `계정을 찾을 수 없습니다.` |
| 404 | 소속: `players` 행도 `membershipId` 도 없거나, 멤버십이 해당 팀에 없음 | `구성원을 찾을 수 없습니다.` |
| 409 | 계정: 본인 계정 정지 | `본인 계정은 직접 정지할 수 없습니다.` |
| 409 | 계정: RPC 검증 실패 (`22023`) | 동적: RPC 메시지 전달. V72 정의 기준 `마지막 조직 관리자 계정은 정지할 수 없습니다. 다른 조직 관리자를 먼저 지정해 주세요.`, `본인 계정은 직접 정지할 수 없습니다.` |
| 409 | 소속: 본인 소속 정지 | `본인 소속은 직접 정지할 수 없습니다.` |
| 409 | 소속: 팀의 마지막 관리자를 강등·정지 | `팀의 마지막 관리자는 강등하거나 정지할 수 없습니다. 다른 관리자를 먼저 지정해 주세요.` |
| 500 | 공통: 그 외 예외 (DB 오류, `admin_update_member_access` 의 `22023`·`P0002` 등) | `관리자 요청을 처리하지 못했습니다.` |
| 503 | 순서: RPC 미존재 (`42883`, `PGRST202`) | `구성원 순서 변경 기능을 사용하려면 V49 마이그레이션이 필요합니다.` |
| 503 | 계정: RPC 미존재 (`42883`, `PGRST202`) | `계정 정지 기능을 사용하려면 V70 마이그레이션이 필요합니다.` |
| 503 | 소속: 역할 스키마 미적용 (`roleId` 경로) | `V32 역할·권한 마이그레이션이 필요합니다.` |
| 503 | 소속: `role` 지정 시 시스템 역할 행 없음 (`players` 행 없는 구성원) | `시스템 역할을 찾을 수 없습니다.` |

- 관련 테이블·RPC: profiles, team_memberships, roles, role_permissions, organization_admins, teams, players, admin_audit_logs, admin_reorder_team_members, admin_set_account_status, admin_update_member_access

### DELETE /api/admin/members — 팀 소속 제거

- 인증: 쿠키 세션 + 관리자 세션 `requireAdminSession(teamId, "members.manage")`.
- 설명: 두 번째 이상의 팀 소속을 제거한다. 본인 소속은 제거할 수 없고, 기본 소속과 마지막 관리자는 RPC 가 거부한다. 입력은 Query 가 아니라 요청 본문으로 받는다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| membershipId | 예 | string | 제거할 멤버십 ID |
| teamId | 예 | string | 멤버십이 속한 팀 ID |

- 성공 응답: `204` 본문 없음
- 오류: (행에 표시가 없으면 `{ message, requestId }`)

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | 본문이 올바른 JSON 이 아님 | `요청 본문이 올바른 JSON이 아닙니다.` |
| 400 | 본문이 JSON 객체가 아님 | `요청 본문 형식이 올바르지 않습니다.` |
| 400 | `membershipId` 또는 `teamId` 가 문자열이 아님 (`{ message }` 만, requestId 없음) | `잘못된 멤버십 제거 요청입니다.` |
| 401 | 세션이 없거나 사용자 이메일 없음 | `로그인이 필요합니다.` |
| 403 | 활성 소속 없음 (조직 관리자도 동일) | `활성화된 소속이 없습니다.` |
| 403 | 조직 관리자가 아니고 `admin.read` 보유 소속 없음 | `관리자 권한이 없습니다.` |
| 403 | 요청 팀이 허용 범위 밖이거나 보관된 팀 | `선택한 팀을 관리할 권한이 없습니다.` |
| 403 | `teamId` 가 빈 문자열이고 관리 가능한 scope 없음 | `관리 가능한 팀이 없습니다.` |
| 403 | 현재 scope 에 `members.manage` 없음 | `이 작업을 수행할 권한이 없습니다.` |
| 404 | 멤버십이 없거나 해당 팀 소속이 아님 (사전 조회 또는 RPC `P0002`) | `멤버십을 찾을 수 없습니다.` |
| 409 | 본인 멤버십 제거 | `자신의 멤버십은 직접 제거할 수 없습니다.` |
| 409 | RPC 검증 실패 (`22023`) | 동적: RPC 메시지 전달. V61 정의 기준 `기본 소속은 이 기능으로 제거할 수 없습니다.`, `팀의 마지막 관리자는 제거할 수 없습니다.` |
| 500 | 그 외 예외 (DB 오류 등) | `관리자 요청을 처리하지 못했습니다.` |
| 503 | RPC 미존재 (`42883`, `PGRST202`) | `멤버십 제거 기능을 사용하려면 V61 마이그레이션이 필요합니다.` |

- 관련 테이블·RPC: profiles, team_memberships, roles, role_permissions, organization_admins, teams, admin_remove_team_membership

### POST /api/admin/report-embed-snapshot — 리포트 노션 임베드 저장본 다시 저장

- 인증: 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "integrations.manage")`. `team` 필수.
- 설명: 회의날이 지난 `offset` 주의 임베드 저장본(`report_embed_snapshots`, db/V95)을 지금 업무 상태로 덮어쓴다. 저장본이 없으면 새로 만든다. 회의 뒤 정정할 게 있을 때 리포트 화면 「임베드」 모달에서 쓴다. 진행 중인 기간(회의날 당일 포함)은 저장하지 않는다. 노션 회의록에 보이는 내용이 바뀌므로 감사 로그 `report_embed_snapshot.retaken` 을 남긴다. 꾸밈(`report_embed_styles`)은 바꾸지 않는다. 기준은 [ADR](../adr/리포트-노션-임베드.md).
- 레이트리밋: 사용자 이메일 기준 1분 10회

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| team | 예 | string | 대상 팀 ID. 앞뒤 공백 제거 |
| offset | 아니요 | integer | 이번 주 0, 지난주 -1 … (-52~4, 기본 0 — 이번 주는 진행 중이라 400) |
| from | 예 | `YYYY-MM-DD` | 편집기가 보던 기간 시작일 |
| to | 예 | `YYYY-MM-DD` | 편집기가 보던 기간 끝날 |

- 요청 본문: 없음
- 성공 응답: `201` + `{ takenAt: string, period: { from, to } }` (`Cache-Control: no-store`)
- 오류: (413·429 외 모든 행 `{ message, requestId }`)

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | `team` 없음 | `팀을 선택해 주세요.` |
| 400 | `offset` 이 정수가 아니거나 범위 밖 | `주 선택이 올바르지 않습니다.` |
| 400 | `from`·`to` 없음 또는 형식 오류 | `기간이 올바르지 않습니다.` |
| 400 | 진행 중인 기간 | `아직 진행 중인 기간이에요. 회의날이 지나면 저장돼요.` |
| 401 | 세션이 없거나 사용자 이메일 없음 | `로그인이 필요합니다.` |
| 403 | 관리자 세션·권한 (꾸밈 조회와 같음) | `GET /api/admin/report-embed-styles` 표 참고 |
| 403 | 리포트 모듈 꺼짐 또는 보관된 팀 | `리포트 기능이 꺼져 있거나 보관된 팀이에요.` |
| 409 | `offset` 으로 계산한 기간이 `from`·`to` 와 다름 (자정을 넘겨 요청 등). 저장하지 않음 | `날짜가 바뀌어 이 주 기간이 달라졌어요. 새로 불러와 주세요.` |
| 413 | 업무 카드가 2MB 를 넘음 | `이 기간 업무가 너무 많아 저장본을 만들 수 없어요.` (`{ message }`) |
| 429 | 레이트리밋 초과 (`Retry-After` 헤더) | `요청이 너무 많습니다. 잠시 후 다시 시도해주세요.` |
| 500 | 그 외 예외 (DB 오류 등) | `관리자 요청을 처리하지 못했습니다.` |

- 관련 테이블·RPC: profiles, team_memberships, roles, role_permissions, organization_admins, teams, team_modules, tasks, report_embed_snapshots, admin_audit_logs, consume_rate_limit

### GET /api/admin/report-embed-styles — 리포트 노션 임베드 꾸밈 조회

- 인증: 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "integrations.manage")`. `team` 필수.
- 설명: 리포트 화면 「임베드」 모달용. 임베드 페이지와 같은 서버 로더(`loadTeamEmbedContext`)로 팀의 `offset` 주 업무 카드와 그 주 꾸밈(`report_embed_styles`)을 돌려준다. 기간은 팀 리포트 요일(V88)로 서버가 계산한다. **꾸밈 이어받기**: 그 주에 저장한 행이 없으면 그보다 앞선 주 중 가장 최근에 저장한 행을 이어받아 `styles` 로 준다(`updatedAt` 은 null). 저장된 꾸밈은 `parseEmbedStyles` 로 다시 검사해 형식이 깨진 행은 빈 꾸밈으로 보고, 지금 업무 카드에 없는 항목의 꾸밈은 뺀다. 기준은 [ADR](../adr/리포트-노션-임베드.md).

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| team | 예 | string | 대상 팀 ID. 앞뒤 공백 제거 |
| offset | 아니요 | integer | 이번 주 0, 지난주 -1 … (-52~4, 기본 0) |

- 요청 본문: 없음
- 성공 응답: `200` + `{ teamName, period: { from, to }, tasks: BriefTask[], memberOrder: string[], ended: boolean, snapshotAt: string | null, styles, updatedAt: string | null, previous: { from, styles } | null }` (`Cache-Control: no-store`). `ended` 는 회의날(기간 끝)이 지났는지, `snapshotAt` 은 `tasks` 가 끝난 기간 저장본(db/V95)이면 그 저장 시각(null 이면 지금 업무). `memberOrder` 는 담당자별 보기 순서(관리자 화면에서 저장한 팀원 순서, 이름만 — 임베드 페이지도 같은 순서). `updatedAt` 은 그 주에 저장한 시각(null 이면 이어받는 중). `previous` 는 앞선 주 중 가장 최근에 저장한 꾸밈(이어받기 원본)
- 오류: (모든 행 `{ message, requestId }`)

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | `team` 없음 | `팀을 선택해 주세요.` |
| 400 | `offset` 이 정수가 아니거나 범위 밖 | `주 선택이 올바르지 않습니다.` |
| 401 | 세션이 없거나 사용자 이메일 없음 | `로그인이 필요합니다.` |
| 403 | 활성 소속 없음 (조직 관리자도 동일) | `활성화된 소속이 없습니다.` |
| 403 | 조직 관리자가 아니고 `admin.read` 보유 소속 없음 | `관리자 권한이 없습니다.` |
| 403 | 요청 팀이 허용 범위 밖이거나 보관된 팀 | `선택한 팀을 관리할 권한이 없습니다.` |
| 403 | 현재 scope 에 `integrations.manage` 없음 | `이 작업을 수행할 권한이 없습니다.` |
| 403 | 리포트 모듈 꺼짐 또는 보관된 팀 | `리포트 기능이 꺼져 있거나 보관된 팀이에요.` |
| 500 | 그 외 예외 (DB 오류 등) | `관리자 요청을 처리하지 못했습니다.` |

- 관련 테이블·RPC: profiles, team_memberships, roles, role_permissions, organization_admins, teams, team_modules, tasks, report_embed_styles

### PUT /api/admin/report-embed-styles — 리포트 노션 임베드 꾸밈 저장

- 인증: 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "integrations.manage")`. `team` 필수.
- 설명: `offset` 주 꾸밈을 service role 로 저장한다 (브라우저는 `report_embed_styles` 쓰기 권한 없음). 기간은 서버가 `offset` 과 팀 리포트 요일로 계산한다. 팀 × 주당 한 행이고 같은 주를 다시 저장하면 그 행을 덮어쓴다(이력 없음). 이어받는 중인 주를 처음 저장하면 그 주 스냅숏이 생기고, 다른 주에는 영향이 없다. `parseEmbedStyles` 로 검사한 뒤, 지금 업무 카드에 없는 항목(지워진 업무·바뀐 줄)의 꾸밈은 빼고 저장한다. `expectedUpdatedAt` 으로 동시 저장을 막는다 (null 이면 새 행만, 값이 있으면 그 시각 그대로인 행만). 꾸밈·숨긴 줄·추가한 줄은 노션 임베드에만 보이고 업무 원본은 바꾸지 않는다. 감사 로그는 남기지 않는다.
- 레이트리밋: 사용자 이메일 기준 1분 30회

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| team | 예 | string | 대상 팀 ID. 앞뒤 공백 제거 |
| offset | 아니요 | integer | 이번 주 0, 지난주 -1 … (-52~4, 기본 0) |

- 요청 본문: `{ styles: { projects?, lines?, sections? }, expectedUpdatedAt: string | null }`
  - 글자 조각 `TextRun = { t: string, b?: true, i?: true, u?: true, s?: true, h?: true }` — 굵게·기울임·밑줄·취소선·숨김(임베드에서 뺌). 한 줄 조각 50개·글자 합 300자 이하. 줄바꿈은 공백으로, 같은 서식의 이웃 조각은 합치고 줄 앞뒤 공백은 다듬는다
  - `projects["<카테고리>|<프로젝트명>"]`: `{ badge?: "new" | "update", emoji?: 이모지 1글자, bold?: true, toggle?: true, extra?: { id: string, runs: TextRun[], after?: string, emoji?: 이모지 1글자 }[] }` (최대 500개. `extra` 는 직접 넣은 줄 20개, `id` 는 `[a-z0-9]` 1~16자로 프로젝트 안에서 겹치지 않음, `after` 는 그 줄이 붙을 업무 줄 키 또는 `x:<id>` — 없거나 사라진 줄이면 프로젝트 끝. 글자가 없는 줄은 뺀다)
  - `lines["<업무 id>:<줄 해시>"]`: `{ bold?: true, emoji?: 이모지 1글자, hidden?: true, runs?: TextRun[] }` (최대 2000개. `hidden` 은 임베드에서 그 줄을 뺀다. `runs` 는 임베드에만 보일 글자·서식)
  - 옛 형식(`extra[].text`·`extra[].bold`·`lines[].text` 의 `**굵게**`)도 받아 `runs` 로 바꿔 저장한다 (옛 추가 줄 id 는 `l<순서>`)
  - `sections["type:<구분>" | "member:<이름>" | "status:<상태>"]`: `{ toggle?: true }` (최대 50개)
  - 키 200자 이하, 알 수 없는 키 거부, 전체 64KB 이하. 빈 꾸밈은 지운다
- 성공 응답: `200` + `{ styles, updatedAt }` (`Cache-Control: no-store`) — 저장한(정리된) 꾸밈
- 오류: (409·429 외 모든 행 `{ message, requestId }`)

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | `team` 없음 | `팀을 선택해 주세요.` |
| 400 | `offset` 이 정수가 아니거나 범위 밖 | `주 선택이 올바르지 않습니다.` |
| 400 | 본문이 JSON 객체가 아님 | `요청 본문이 올바른 JSON이 아닙니다.` · `요청 본문 형식이 올바르지 않습니다.` |
| 400 | `expectedUpdatedAt` 이 문자열·null 이 아님 | `expectedUpdatedAt 형식이 올바르지 않습니다.` |
| 400 | 꾸밈 형식 오류 | `parseEmbedStyles` 오류 문구 (예: `projects.<키>: 배지는 New·Update 만 쓸 수 있어요`) |
| 401 | 세션이 없거나 사용자 이메일 없음 | `로그인이 필요합니다.` |
| 403 | 관리자 세션·권한 (GET 과 같음) | GET 표 참고 |
| 403 | 리포트 모듈 꺼짐 또는 보관된 팀 | `리포트 기능이 꺼져 있거나 보관된 팀이에요.` |
| 409 | 다른 관리자가 먼저 저장함 (`expectedUpdatedAt` 불일치·같은 기간 행이 이미 생김) | `다른 관리자가 먼저 저장했어요. 다시 불러온 뒤 저장해 주세요.` (`{ message }`) |
| 429 | 레이트리밋 초과 (`Retry-After` 헤더) | `요청이 너무 많습니다. 잠시 후 다시 시도해주세요.` |
| 500 | 그 외 예외 (DB 오류 등) | `관리자 요청을 처리하지 못했습니다.` |

- 관련 테이블·RPC: profiles, team_memberships, roles, role_permissions, organization_admins, teams, team_modules, tasks, report_embed_styles, consume_rate_limit

### GET /api/admin/report-embed-token — 리포트 노션 임베드 주별 링크 목록

- 인증: 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "integrations.manage")`. `team` 필수.
- 설명: 팀의 활성 링크(`revoked_at is null`) 목록과 `offset` 주의 기간을 돌려준다. 주별 링크(db/V94)는 그 주에 고정되고, 진행 중인 주는 열 때마다 그 주의 최신 업무를, 회의날이 지난 주는 저장본(db/V95)을 보여 준다. `period` 가 null 인 링크는 V94 이전에 만든 "이번 기간(자동)" 링크다. 원문·해시는 내주지 않는다. 리포트 모듈이 꺼져도 링크를 관리할 수 있도록 모듈은 확인하지 않는다. 기준은 [ADR](../adr/리포트-노션-임베드.md).

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| team | 예 | string | 대상 팀 ID. 앞뒤 공백 제거 |
| offset | 아니요 | integer | `period` 로 돌려줄 주 — 이번 주 0, 지난주 -1 … (-52~4, 기본 0) |

- 요청 본문: 없음
- 성공 응답: `200` + `{ tokens: { id: number, period: { from, to } | null, createdAt: string, lastUsedAt: string | null }[], period: { from, to } | null }` (`Cache-Control: no-store`). 목록은 자동 링크 먼저, 그다음 최근 주부터
- 오류: (모든 행 `{ message, requestId }`)

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | `team` 없음 | `팀을 선택해 주세요.` |
| 400 | `offset` 이 정수가 아니거나 범위 밖 | `주 선택이 올바르지 않습니다.` |
| 401 | 세션이 없거나 사용자 이메일 없음 | `로그인이 필요합니다.` |
| 403 | 활성 소속 없음 (조직 관리자도 동일) | `활성화된 소속이 없습니다.` |
| 403 | 조직 관리자가 아니고 `admin.read` 보유 소속 없음 | `관리자 권한이 없습니다.` |
| 403 | 요청 팀이 허용 범위 밖이거나 보관된 팀 | `선택한 팀을 관리할 권한이 없습니다.` |
| 403 | 현재 scope 에 `integrations.manage` 없음 | `이 작업을 수행할 권한이 없습니다.` |
| 500 | 그 외 예외 (DB 오류 등) | `관리자 요청을 처리하지 못했습니다.` |

- 관련 테이블·RPC: profiles, team_memberships, roles, role_permissions, organization_admins, teams, report_embed_tokens

### POST /api/admin/report-embed-token — 리포트 노션 임베드 주별 링크 발급·재발급

- 인증: 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "integrations.manage")`. `team` 필수.
- 설명: `offset` 주에 고정된 링크를 만든다. 기간(`period_start`·`period_end`, db/V94)은 서버가 팀 리포트 요일로 계산해 넣는다. 그 주의 기존 활성 링크는 폐기된다(다른 주 링크·자동 링크는 그대로). 새 발급은 주별로만 한다. 토큰은 32바이트 난수 base64url 43자이고 DB 에는 SHA-256 해시만 저장하며, 원문은 이 응답에서만 내준다. 임베드 주소는 `/embed/report/{token}`. 동시 발급으로 팀 × 기간당 활성 1개 인덱스에 걸리면(`23505`) 한 번 더 폐기 후 넣는다. 감사 로그 `report_embed_token.issued`·`report_embed_token.reissued` 를 남긴다.
- 레이트리밋: 사용자 이메일 기준 1분 10회 (`consumeSharedRateLimit`)

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| team | 예 | string | 대상 팀 ID. 앞뒤 공백 제거 |

- 요청 본문: `{ offset?: integer }` — 이번 주 0, 지난주 -1 … (-52~4, 기본 0)
- 성공 응답: `201` + `{ token: string, id: number, createdAt: string, period: { from, to } }`, `Cache-Control: no-store`
- 오류: (429 외 모든 행 `{ message, requestId }`)

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | `team` 없음 | `팀을 선택해 주세요.` |
| 400 | 본문이 JSON 객체가 아님 | `요청 본문이 올바른 JSON이 아닙니다.` · `요청 본문 형식이 올바르지 않습니다.` |
| 400 | `offset` 이 정수가 아니거나 범위 밖 | `주 선택이 올바르지 않습니다.` |
| 401 | 세션이 없거나 사용자 이메일 없음 | `로그인이 필요합니다.` |
| 403 | 활성 소속 없음 (조직 관리자도 동일) | `활성화된 소속이 없습니다.` |
| 403 | 조직 관리자가 아니고 `admin.read` 보유 소속 없음 | `관리자 권한이 없습니다.` |
| 403 | 요청 팀이 허용 범위 밖이거나 보관된 팀 | `선택한 팀을 관리할 권한이 없습니다.` |
| 403 | 현재 scope 에 `integrations.manage` 없음 | `이 작업을 수행할 권한이 없습니다.` |
| 429 | 레이트리밋 초과 (`Retry-After` 헤더) | `요청이 너무 많습니다. 잠시 후 다시 시도해주세요.` |
| 500 | 그 외 예외 (DB 오류 등) | `관리자 요청을 처리하지 못했습니다.` |

- 관련 테이블·RPC: profiles, team_memberships, roles, role_permissions, organization_admins, teams, report_embed_tokens, admin_audit_logs, consume_rate_limit

### DELETE /api/admin/report-embed-token — 리포트 노션 임베드 링크 폐기

- 인증: 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "integrations.manage")`. `team` 필수.
- 설명: 팀의 활성 링크 하나(`id`)에 `revoked_at` 을 기록한다. 그 링크를 넣은 노션 임베드는 바로 404 가 된다. 다른 팀의 링크 id 는 바뀌지 않는다(팀 범위로 거름). 폐기한 행이 있을 때만 감사 로그 `report_embed_token.revoked` 를 남긴다.
- 레이트리밋: 사용자 이메일 기준 1분 10회 (POST 와 같은 카운터)

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| team | 예 | string | 대상 팀 ID. 앞뒤 공백 제거 |
| id | 예 | integer | 폐기할 링크 id (GET 목록의 `id`) |

- 요청 본문: 없음
- 성공 응답: `200` + `{ revoked: boolean }` (그 id 의 활성 링크가 없었으면 `false`)
- 오류: (429 외 모든 행 `{ message, requestId }`)

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | `team` 없음 | `팀을 선택해 주세요.` |
| 400 | `id` 가 양의 정수가 아님 | `폐기할 링크를 선택해 주세요.` |
| 401 | 세션이 없거나 사용자 이메일 없음 | `로그인이 필요합니다.` |
| 403 | 활성 소속 없음 (조직 관리자도 동일) | `활성화된 소속이 없습니다.` |
| 403 | 조직 관리자가 아니고 `admin.read` 보유 소속 없음 | `관리자 권한이 없습니다.` |
| 403 | 요청 팀이 허용 범위 밖이거나 보관된 팀 | `선택한 팀을 관리할 권한이 없습니다.` |
| 403 | 현재 scope 에 `integrations.manage` 없음 | `이 작업을 수행할 권한이 없습니다.` |
| 429 | 레이트리밋 초과 (`Retry-After` 헤더) | `요청이 너무 많습니다. 잠시 후 다시 시도해주세요.` |
| 500 | 그 외 예외 (DB 오류 등) | `관리자 요청을 처리하지 못했습니다.` |

- 관련 테이블·RPC: profiles, team_memberships, roles, role_permissions, organization_admins, teams, report_embed_tokens, admin_audit_logs, consume_rate_limit

### GET /api/admin/requests — 접근 요청 조회

- 인증: 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "requests.review")`. `team` 이 없으면 첫 scope 기준.
- 설명: `players.status` 가 `pending`·`rejected` 인 행을 `id` 순서로 돌려준다. 팀 범위에서는 해당 팀 요청만 보이고, 조직 관리자는 팀 미지정 요청도 함께 본다. 요청 팀·요청 시각은 `access_requests` 로 보완한다.

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| team | 아니오 | string | 대상 팀 ID. 앞뒤 공백 제거, 빈 값은 미지정으로 처리 |

- 요청 본문: 없음
- 성공 응답: `200` + `{ requests: AccessRequest[] }`
- 오류: (모든 행 `{ message, requestId }`)

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 세션이 없거나 사용자 이메일 없음 | `로그인이 필요합니다.` |
| 403 | 활성 소속 없음 (조직 관리자도 동일) | `활성화된 소속이 없습니다.` |
| 403 | 조직 관리자가 아니고 `admin.read` 보유 소속 없음 | `관리자 권한이 없습니다.` |
| 403 | 요청 팀이 허용 범위 밖이거나 보관된 팀 | `선택한 팀을 관리할 권한이 없습니다.` |
| 403 | 팀 미지정이고 관리 가능한 scope 없음 | `관리 가능한 팀이 없습니다.` |
| 403 | 현재 scope 에 `requests.review` 없음 | `이 작업을 수행할 권한이 없습니다.` |
| 500 | 그 외 예외 (DB 오류 등) | `관리자 요청을 처리하지 못했습니다.` |

- 관련 테이블·RPC: profiles, team_memberships, roles, role_permissions, organization_admins, teams, players, access_requests

### PATCH /api/admin/requests — 접근 요청 승인·거절

- 인증: 쿠키 세션 + 관리자 세션 `requireAdminSession(승인이면 teamId, 거절이면 null, "admin.read")` + 배정 팀의 `requests.review`(승인 시) + 요청 대상 팀의 `requests.review`. 팀 미지정 요청은 조직 관리자만 검토한다. `admin` 배정은 전체 권한이 필요하다.
- 설명: `pending` 상태의 `players` 행을 승인(활성화·팀·역할 지정)하거나 거절한다. `access_requests` 메타데이터 갱신 실패는 로그만 남기고 응답에 영향을 주지 않는다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| id | 예 | integer | 대상 `players.id` |
| decision | 예 | `approve` / `reject` | 승인 또는 거절 |
| teamId | 조건부 | string | 승인 시 필수 (배정 팀). 거절 시 쓰지 않음 |
| role | 아니오 | `admin` / `member` | 승인 역할. `admin` 외 값은 `member` 로 처리 |

- 성공 응답: `200` + `{ request: { id, name, email, team_id, role, status } }`
- 오류: (행에 표시가 없으면 `{ message, requestId }`)

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | 본문이 올바른 JSON 이 아님 | `요청 본문이 올바른 JSON이 아닙니다.` |
| 400 | 본문이 JSON 객체가 아님 | `요청 본문 형식이 올바르지 않습니다.` |
| 400 | `id` 가 정수가 아니거나 `decision` 이 잘못됨 (`{ message }` 만, requestId 없음) | `잘못된 승인 요청입니다.` |
| 400 | 승인인데 `teamId` 없음 (404·403·409 검사 뒤에 판정) | `승인할 팀을 선택해 주세요.` |
| 401 | 세션이 없거나 사용자 이메일 없음 | `로그인이 필요합니다.` |
| 403 | 활성 소속 없음 (조직 관리자도 동일) | `활성화된 소속이 없습니다.` |
| 403 | 조직 관리자가 아니고 `admin.read` 보유 소속 없음 | `관리자 권한이 없습니다.` |
| 403 | 배정 팀이 허용 범위 밖이거나 보관된 팀 | `선택한 팀을 관리할 권한이 없습니다.` |
| 403 | 팀 미지정이고 관리 가능한 scope 없음 | `관리 가능한 팀이 없습니다.` |
| 403 | 배정 팀에 `requests.review` 없음 | `배정할 팀의 접근 요청을 검토할 권한이 없습니다.` |
| 403 | 요청 대상 팀에 `requests.review` 없음, 또는 팀 미지정 요청인데 조직 관리자가 아님 | `이 접근 요청을 검토할 권한이 없습니다.` |
| 403 | 승인 역할에 호출자가 보유하지 않은 권한이 포함됨 | `보유하지 않은 권한이 포함된 역할은 부여할 수 없습니다.` |
| 404 | `players` 행 없음 | `접근 요청을 찾을 수 없습니다.` |
| 409 | 대상 상태가 `pending` 이 아님 | `이미 처리된 접근 요청입니다.` |
| 409 | 갱신 시점에 상태가 바뀜 | `요청 상태가 변경되어 처리하지 못했습니다.` |
| 500 | 그 외 예외 (DB 오류, 감사 로그 기록 실패 등) | `관리자 요청을 처리하지 못했습니다.` |

- 관련 테이블·RPC: profiles, team_memberships, roles, role_permissions, organization_admins, teams, players, access_requests, admin_audit_logs

### GET /api/admin/roles — 역할·권한 카탈로그 조회

- 인증: 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "roles.read")`. `team` 이 없으면 첫 scope 기준.
- 설명: 권한 목록과 활성 역할 목록을 돌려준다. 팀 범위에서는 공통 역할과 해당 팀 역할만 포함한다. 역할 스키마가 없으면 오류 대신 `schemaReady: false` 와 호환용 시스템 역할 3개를 돌려준다.

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| team | 아니오 | string | 대상 팀 ID. 앞뒤 공백 제거, 빈 값은 미지정으로 처리 |

- 요청 본문: 없음
- 성공 응답: `200` + `{ schemaReady: boolean, permissions: AdminPermissionDefinition[], roles: AdminRoleDefinition[] }`
- 오류: (모든 행 `{ message, requestId }`)

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 세션이 없거나 사용자 이메일 없음 | `로그인이 필요합니다.` |
| 403 | 활성 소속 없음 (조직 관리자도 동일) | `활성화된 소속이 없습니다.` |
| 403 | 조직 관리자가 아니고 `admin.read` 보유 소속 없음 | `관리자 권한이 없습니다.` |
| 403 | 요청 팀이 허용 범위 밖이거나 보관된 팀 | `선택한 팀을 관리할 권한이 없습니다.` |
| 403 | 팀 미지정이고 관리 가능한 scope 없음 | `관리 가능한 팀이 없습니다.` |
| 403 | 현재 scope 에 `roles.read` 없음 | `이 작업을 수행할 권한이 없습니다.` |
| 500 | 그 외 예외 (DB 오류 등) | `관리자 요청을 처리하지 못했습니다.` |

- 관련 테이블·RPC: profiles, team_memberships, roles, role_permissions, organization_admins, teams, permissions

### POST /api/admin/roles — 역할 저장

- 인증: 쿠키 세션 + 관리자 세션 `requireAdminSession(teamId, "roles.manage")` + 호출자가 보유한 권한만 부여 가능.
- 설명: PATCH 와 같은 핸들러다. `id` 가 없으면 새 역할을 만들고 있으면 기존 역할을 고친다. 권한이 하나라도 있으면 `admin.read` 를 자동으로 더하고, 알 수 없는 권한 키는 조용히 버린다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| id | 아니오 | string | 수정할 역할 ID. 문자열이 아니면 무시 |
| teamId | 예 | string | 역할이 속한 팀 ID |
| key | 예 | string | 역할 키. 앞뒤 공백 제거 후 `^[a-z][a-z0-9_]{1,39}$` |
| name | 예 | string | 역할 이름. 공백 제거 후 2~40자 |
| description | 아니오 | string | 역할 설명. 공백 제거 후 200자 이하 |
| permissions | 예 | array | 권한 키 목록 |

- 성공 응답: `201` + `{ id: string }` (`id` 를 보내 수정한 경우에도 `201`)
- 오류: (행에 표시가 없으면 `{ message, requestId }`)

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | 본문이 올바른 JSON 이 아님 | `요청 본문이 올바른 JSON이 아닙니다.` |
| 400 | 본문이 JSON 객체가 아님 | `요청 본문 형식이 올바르지 않습니다.` |
| 400 | `teamId`·`key`·`name`·`permissions` 형식 오류 (`{ message }` 만, requestId 없음) | `잘못된 역할 저장 요청입니다.` |
| 400 | 역할 키 형식 오류 | `역할 키는 영문 소문자, 숫자, 밑줄로 입력해 주세요.` |
| 400 | 역할 이름 길이 오류 | `역할 이름은 2~40자로 입력해 주세요.` |
| 400 | 역할 설명이 200자 초과 | `역할 설명은 200자 이하로 입력해 주세요.` |
| 400 | 수정 대상 역할이 `teamId` 소속이 아님 | `선택한 팀의 역할이 아닙니다.` |
| 401 | 세션이 없거나 사용자 이메일 없음 | `로그인이 필요합니다.` |
| 403 | 활성 소속 없음 (조직 관리자도 동일) | `활성화된 소속이 없습니다.` |
| 403 | 조직 관리자가 아니고 `admin.read` 보유 소속 없음 | `관리자 권한이 없습니다.` |
| 403 | 요청 팀이 허용 범위 밖이거나 보관된 팀 | `선택한 팀을 관리할 권한이 없습니다.` |
| 403 | `teamId` 가 빈 문자열이고 관리 가능한 scope 없음 | `관리 가능한 팀이 없습니다.` |
| 403 | 현재 scope 에 `roles.manage` 없음 | `이 작업을 수행할 권한이 없습니다.` |
| 403 | 호출자가 보유하지 않은 권한을 부여 | `보유하지 않은 권한은 역할에 부여할 수 없습니다.` |
| 404 | 수정 대상 역할 없음 | `역할을 찾을 수 없습니다.` |
| 409 | 시스템 역할 수정 | `시스템 역할은 변경할 수 없습니다.` |
| 409 | 팀 안에서 역할 키 중복 (`23505`) | `팀에서 이미 사용 중인 역할 키입니다.` |
| 500 | 그 외 예외 (DB 오류, RPC `22023`·`P0002`, 감사 로그 기록 실패 등) | `관리자 요청을 처리하지 못했습니다.` |
| 503 | 역할 스키마 미적용 | `V32 역할·권한 마이그레이션이 필요합니다.` |

- 관련 테이블·RPC: profiles, team_memberships, roles, role_permissions, organization_admins, teams, admin_save_role, admin_audit_logs

### PATCH /api/admin/roles — 역할 저장

- 인증: 쿠키 세션 + 관리자 세션 `requireAdminSession(teamId, "roles.manage")` + 호출자가 보유한 권한만 부여 가능.
- 설명: POST 와 같은 핸들러이며 응답 코드만 다르다. `id` 가 있으면 기존 역할을 고치고, 없으면 새 역할을 만든다. 권한이 하나라도 있으면 `admin.read` 를 자동으로 더하고, 알 수 없는 권한 키는 조용히 버린다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| id | 아니오 | string | 수정할 역할 ID. 문자열이 아니면 무시 (이 경우 새 역할 생성) |
| teamId | 예 | string | 역할이 속한 팀 ID |
| key | 예 | string | 역할 키. 앞뒤 공백 제거 후 `^[a-z][a-z0-9_]{1,39}$` |
| name | 예 | string | 역할 이름. 공백 제거 후 2~40자 |
| description | 아니오 | string | 역할 설명. 공백 제거 후 200자 이하 |
| permissions | 예 | array | 권한 키 목록 |

- 성공 응답: `200` + `{ id: string }` (`id` 없이 새로 만든 경우에도 `200`)
- 오류: (행에 표시가 없으면 `{ message, requestId }`)

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | 본문이 올바른 JSON 이 아님 | `요청 본문이 올바른 JSON이 아닙니다.` |
| 400 | 본문이 JSON 객체가 아님 | `요청 본문 형식이 올바르지 않습니다.` |
| 400 | `teamId`·`key`·`name`·`permissions` 형식 오류 (`{ message }` 만, requestId 없음) | `잘못된 역할 저장 요청입니다.` |
| 400 | 역할 키 형식 오류 | `역할 키는 영문 소문자, 숫자, 밑줄로 입력해 주세요.` |
| 400 | 역할 이름 길이 오류 | `역할 이름은 2~40자로 입력해 주세요.` |
| 400 | 역할 설명이 200자 초과 | `역할 설명은 200자 이하로 입력해 주세요.` |
| 400 | 수정 대상 역할이 `teamId` 소속이 아님 | `선택한 팀의 역할이 아닙니다.` |
| 401 | 세션이 없거나 사용자 이메일 없음 | `로그인이 필요합니다.` |
| 403 | 활성 소속 없음 (조직 관리자도 동일) | `활성화된 소속이 없습니다.` |
| 403 | 조직 관리자가 아니고 `admin.read` 보유 소속 없음 | `관리자 권한이 없습니다.` |
| 403 | 요청 팀이 허용 범위 밖이거나 보관된 팀 | `선택한 팀을 관리할 권한이 없습니다.` |
| 403 | `teamId` 가 빈 문자열이고 관리 가능한 scope 없음 | `관리 가능한 팀이 없습니다.` |
| 403 | 현재 scope 에 `roles.manage` 없음 | `이 작업을 수행할 권한이 없습니다.` |
| 403 | 호출자가 보유하지 않은 권한을 부여 | `보유하지 않은 권한은 역할에 부여할 수 없습니다.` |
| 404 | 수정 대상 역할 없음 | `역할을 찾을 수 없습니다.` |
| 409 | 시스템 역할 수정 | `시스템 역할은 변경할 수 없습니다.` |
| 409 | 팀 안에서 역할 키 중복 (`23505`) | `팀에서 이미 사용 중인 역할 키입니다.` |
| 500 | 그 외 예외 (DB 오류, RPC `22023`·`P0002`, 감사 로그 기록 실패 등) | `관리자 요청을 처리하지 못했습니다.` |
| 503 | 역할 스키마 미적용 | `V32 역할·권한 마이그레이션이 필요합니다.` |

- 관련 테이블·RPC: profiles, team_memberships, roles, role_permissions, organization_admins, teams, admin_save_role, admin_audit_logs

### DELETE /api/admin/roles — 역할 삭제

- 인증: 쿠키 세션 + 관리자 세션 `requireAdminSession(null)` 로 어느 scope 든 `roles.manage` 보유 확인 + 역할이 속한 팀 기준 `requireAdminSession(role.team_id, "roles.manage")`.
- 설명: 커스텀 역할을 삭제한다. 시스템 역할과 구성원에게 배정된 역할은 삭제할 수 없다. 입력은 요청 본문이 아니라 Query 로 받는다.

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| id | 예 | string | 삭제할 역할 ID |

- 요청 본문: 없음
- 성공 응답: `200` + `{ ok: true }`
- 오류: (행에 표시가 없으면 `{ message, requestId }`)

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | `id` 없음 (`{ message }` 만, requestId 없음) | `삭제할 역할을 선택해 주세요.` |
| 401 | 세션이 없거나 사용자 이메일 없음 | `로그인이 필요합니다.` |
| 403 | 활성 소속 없음 (조직 관리자도 동일) | `활성화된 소속이 없습니다.` |
| 403 | 조직 관리자가 아니고 `admin.read` 보유 소속 없음 | `관리자 권한이 없습니다.` |
| 403 | 역할의 팀이 허용 범위 밖이거나 보관된 팀 | `선택한 팀을 관리할 권한이 없습니다.` |
| 403 | 관리 가능한 scope 없음 | `관리 가능한 팀이 없습니다.` |
| 403 | 어느 scope 에도 `roles.manage` 없음, 또는 역할의 팀 scope 에 없음 | `이 작업을 수행할 권한이 없습니다.` |
| 404 | 역할 없음 | `역할을 찾을 수 없습니다.` |
| 409 | 시스템 역할 삭제 | `시스템 역할은 삭제할 수 없습니다.` |
| 409 | 역할에 팀 정보 없음 | `역할의 팀 정보를 확인할 수 없습니다.` |
| 409 | 구성원에게 배정된 역할 (`23503`) | `구성원에게 배정된 역할은 삭제할 수 없습니다.` |
| 500 | 그 외 예외 (DB 오류, RPC `P0002`, 감사 로그 기록 실패 등) | `관리자 요청을 처리하지 못했습니다.` |
| 503 | 역할 스키마 미적용 | `V32 역할·권한 마이그레이션이 필요합니다.` |

- 관련 테이블·RPC: profiles, team_memberships, roles, role_permissions, organization_admins, teams, admin_delete_role, admin_audit_logs

### GET /api/admin/teams — 팀 목록 조회

- 인증: 쿠키 세션 + 관리자 세션 `requireAdminSession(team, "teams.read")`. `team` 이 없으면 첫 scope 기준.
- 설명: 현재 scope 의 팀과 구성원·관리자·프로젝트·업무 수, 활성 모듈을 돌려준다. 조직 범위에서는 보관된 팀도 포함한다. 모듈 행이 없는 팀은 전체 모듈로 표시한다. 팀마다 주간 리포트 기간 요일 `reportStartDow`·`reportEndDow`(0=일 … 6=토, db/V88)를 포함하며, 값이 없거나 컬럼이 없는 환경(V88 전)은 4(목)로 채운다.

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| team | 아니오 | string | 대상 팀 ID. 앞뒤 공백 제거, 빈 값은 미지정으로 처리 |

- 요청 본문: 없음
- 성공 응답: `200` + `{ teams: AdminTeam[] }`
- 오류: (모든 행 `{ message, requestId }`)

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 세션이 없거나 사용자 이메일 없음 | `로그인이 필요합니다.` |
| 403 | 활성 소속 없음 (조직 관리자도 동일) | `활성화된 소속이 없습니다.` |
| 403 | 조직 관리자가 아니고 `admin.read` 보유 소속 없음 | `관리자 권한이 없습니다.` |
| 403 | 요청 팀이 허용 범위 밖이거나 보관된 팀 | `선택한 팀을 관리할 권한이 없습니다.` |
| 403 | 팀 미지정이고 관리 가능한 scope 없음 | `관리 가능한 팀이 없습니다.` |
| 403 | 현재 scope 에 `teams.read` 없음 | `이 작업을 수행할 권한이 없습니다.` |
| 500 | 그 외 예외 (DB 오류 등) | `관리자 요청을 처리하지 못했습니다.` |

- 관련 테이블·RPC: profiles, team_memberships, roles, role_permissions, organization_admins, teams, players, team_modules, projects, tasks

### POST /api/admin/teams — 팀 생성

- 인증: 쿠키 세션 + 관리자 세션 `requireAdminSession(null, "teams.manage")` + 조직 관리자만.
- 설명: 팀과 모듈 행을 만든다. `modules` 를 보내지 않으면 전체 모듈을 켜고, 알 수 없는 모듈 키는 버린다. 모듈 저장에 실패하면 만든 팀을 삭제한다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| id | 예 | string | 팀 ID. 앞뒤 공백 제거 후 `^[a-z0-9][a-z0-9-]{1,30}$` |
| name | 예 | string | 팀 이름. 공백 제거 후 2~40자 |
| description | 아니오 | string | 팀 설명. 공백 제거 후 200자 이하 |
| modules | 아니오 | `TeamModuleKey[]` | 켤 모듈. 배열이 아니면 미지정으로 처리, 빈 배열이면 모두 끔 |
| reportStartDow | 아니오 | number | 주간 리포트 기간 시작 요일. 0~6 정수만 반영, 그 밖은 미지정으로 처리(DB 기본값) |
| reportEndDow | 아니오 | number | 주간 리포트 기간 끝 요일. 0~6 정수만 반영, 그 밖은 미지정으로 처리(DB 기본값) |

- 성공 응답: `201` + `{ team: { id, name, description, status } }`
- 오류: (행에 표시가 없으면 `{ message, requestId }`)

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | 본문이 올바른 JSON 이 아님 | `요청 본문이 올바른 JSON이 아닙니다.` |
| 400 | 본문이 JSON 객체가 아님 | `요청 본문 형식이 올바르지 않습니다.` |
| 400 | `id` 또는 `name` 이 문자열이 아님 (`{ message }` 만, requestId 없음) | `팀 ID와 이름을 입력해 주세요.` |
| 400 | 팀 ID 형식 오류 | `팀 ID는 영문 소문자, 숫자, 하이픈으로 입력해 주세요.` |
| 400 | 팀 이름 길이 오류 | `팀 이름은 2~40자로 입력해 주세요.` |
| 400 | 팀 설명이 200자 초과 | `팀 설명은 200자 이하로 입력해 주세요.` |
| 401 | 세션이 없거나 사용자 이메일 없음 | `로그인이 필요합니다.` |
| 403 | 활성 소속 없음 (조직 관리자도 동일) | `활성화된 소속이 없습니다.` |
| 403 | 조직 관리자가 아니고 `admin.read` 보유 소속 없음 | `관리자 권한이 없습니다.` |
| 403 | 관리 가능한 scope 없음 | `관리 가능한 팀이 없습니다.` |
| 403 | 현재 scope 에 `teams.manage` 없음 | `이 작업을 수행할 권한이 없습니다.` |
| 403 | 조직 관리자가 아님 | `조직 관리자만 팀을 만들 수 있습니다.` |
| 409 | 같은 이름의 팀 존재 | `이미 같은 이름의 팀이 존재합니다.` |
| 409 | 팀 ID 중복 (`23505`) | `이미 사용 중인 팀 ID입니다.` |
| 500 | 모듈 저장 실패, 팀 삭제 성공 | `모듈 초기화에 실패해 팀 생성을 취소했습니다. 다시 시도해 주세요.` |
| 500 | 모듈 저장 실패, 팀 삭제도 실패 | 동적: `팀 "<팀 이름>"은 생성됐지만 모듈 초기화에 실패했고 되돌리지도 못했습니다. 팀 설정에서 모듈을 다시 저장해 주세요.` |
| 500 | 그 외 예외 (DB 오류, 감사 로그 기록 실패 등) | `관리자 요청을 처리하지 못했습니다.` |
| 503 | 팀 스키마 미적용 (`42P01`, `42703`) | `V29 관리자 기반 마이그레이션을 먼저 실행해 주세요.` |

- 관련 테이블·RPC: profiles, team_memberships, roles, role_permissions, organization_admins, teams, team_modules, admin_audit_logs

### PATCH /api/admin/teams — 팀 수정

- 인증: 쿠키 세션 + 관리자 세션 `requireAdminSession(null, "teams.manage")` + 조직 관리자만.
- 설명: 팀의 이름·설명·상태를 고치고, `modules` 가 배열이면 모듈 설정도 저장한다. 상태가 `archived` 면 보관 시각을 기록하고, 다른 상태면 비운다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| id | 예 | string | 팀 ID. 앞뒤 공백 제거 |
| name | 예 | string | 팀 이름. 공백 제거 후 2~40자 |
| status | 예 | `active` / `archived` | 팀 상태 |
| description | 아니오 | string | 팀 설명. 공백 제거 후 200자 이하. 생략하면 `null` 로 저장 |
| modules | 아니오 | `TeamModuleKey[]` | 켤 모듈. 배열이 아니면 모듈을 고치지 않음, 빈 배열이면 모두 끔 |
| reportStartDow | 아니오 | number | 주간 리포트 기간 시작 요일. 0~6 정수만 반영, 그 밖은 고치지 않음 |
| reportEndDow | 아니오 | number | 주간 리포트 기간 끝 요일. 0~6 정수만 반영, 그 밖은 고치지 않음 |

- 성공 응답: `200` + `{ team: { id, name, description, status, report_start_dow, report_end_dow } }`
- 오류: (행에 표시가 없으면 `{ message, requestId }`)

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | 본문이 올바른 JSON 이 아님 | `요청 본문이 올바른 JSON이 아닙니다.` |
| 400 | 본문이 JSON 객체가 아님 | `요청 본문 형식이 올바르지 않습니다.` |
| 400 | `id`·`name`·`status` 형식 오류 (`{ message }` 만, requestId 없음) | `팀 ID, 이름과 상태를 확인해 주세요.` |
| 400 | 팀 이름 길이 오류 | `팀 이름은 2~40자로 입력해 주세요.` |
| 400 | 팀 설명이 200자 초과 | `팀 설명은 200자 이하로 입력해 주세요.` |
| 401 | 세션이 없거나 사용자 이메일 없음 | `로그인이 필요합니다.` |
| 403 | 활성 소속 없음 (조직 관리자도 동일) | `활성화된 소속이 없습니다.` |
| 403 | 조직 관리자가 아니고 `admin.read` 보유 소속 없음 | `관리자 권한이 없습니다.` |
| 403 | 관리 가능한 scope 없음 | `관리 가능한 팀이 없습니다.` |
| 403 | 현재 scope 에 `teams.manage` 없음 | `이 작업을 수행할 권한이 없습니다.` |
| 403 | 조직 관리자가 아님 | `조직 관리자만 팀을 변경할 수 있습니다.` |
| 404 | 팀 없음 | `팀을 찾을 수 없습니다.` |
| 409 | 같은 이름의 다른 팀 존재 | `이미 같은 이름의 팀이 존재합니다.` |
| 500 | 그 외 예외 (DB 오류, 모듈 저장 실패, 감사 로그 기록 실패 등) | `관리자 요청을 처리하지 못했습니다.` |
| 503 | 팀 조회 시 스키마 미적용 (`42P01`, `42703`) | `V29 관리자 기반 마이그레이션을 먼저 실행해 주세요.` |
| 503 | 팀 갱신 시 컬럼 없음 (`42703`) | `팀 관리 컬럼이 없습니다. V29·V88 마이그레이션을 확인해 주세요.` |

- 관련 테이블·RPC: profiles, team_memberships, roles, role_permissions, organization_admins, teams, team_modules, admin_audit_logs

### DELETE /api/admin/teams — 팀 영구 삭제

- 인증: 쿠키 세션 + 관리자 세션 `requireAdminSession(null, "teams.manage")` + 조직 관리자만.
- 설명: 연결 데이터가 없는 팀을 영구 삭제한다. 연결 데이터가 하나라도 있으면 거부한다. 입력은 Query 가 아니라 요청 본문으로 받는다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| id | 예 | string | 삭제할 팀 ID. 앞뒤 공백 제거, 공백만 있으면 거부 |

- 성공 응답: `204` 본문 없음
- 오류: (행에 표시가 없으면 `{ message, requestId }`)

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | 본문이 올바른 JSON 이 아님 | `요청 본문이 올바른 JSON이 아닙니다.` |
| 400 | 본문이 JSON 객체가 아님 | `요청 본문 형식이 올바르지 않습니다.` |
| 400 | `id` 가 없거나 공백 (`{ message }` 만, requestId 없음) | `삭제할 팀 ID를 입력해 주세요.` |
| 401 | 세션이 없거나 사용자 이메일 없음 | `로그인이 필요합니다.` |
| 403 | 활성 소속 없음 (조직 관리자도 동일) | `활성화된 소속이 없습니다.` |
| 403 | 조직 관리자가 아니고 `admin.read` 보유 소속 없음 | `관리자 권한이 없습니다.` |
| 403 | 관리 가능한 scope 없음 | `관리 가능한 팀이 없습니다.` |
| 403 | 현재 scope 에 `teams.manage` 없음 | `이 작업을 수행할 권한이 없습니다.` |
| 403 | 조직 관리자가 아님 | `조직 관리자만 팀을 변경할 수 있습니다.` |
| 404 | 팀 없음 | `팀을 찾을 수 없습니다.` |
| 409 | 연결 데이터 존재 | 동적: `연결 데이터가 있어 영구 삭제할 수 없습니다 (<라벨> <n>건, ...). 팀을 보관하거나 데이터를 먼저 이동해 주세요.` (최대 4종 표시, 초과 시 ` 외 연결 데이터` 추가) |
| 409 | 삭제 시 외래 키 위반 (`23503`) | `연결된 데이터가 남아 있어 팀을 삭제할 수 없습니다. 팀 멤버십·역할·초대 등을 먼저 정리해 주세요.` |
| 500 | 그 외 예외 (DB 오류, 감사 로그 기록 실패 등) | `관리자 요청을 처리하지 못했습니다.` |
| 503 | 팀 스키마 미적용 (`42P01`, `42703`) | `V29 관리자 기반 마이그레이션을 먼저 실행해 주세요.` |

- 관련 테이블·RPC: profiles, team_memberships, roles, role_permissions, organization_admins, teams, invitations, players, projects, tasks, quests, accessibility, attendance, briefings, briefing_tasks, assignments, agent_suggestions, agent_notification_deliveries, agent_member_webhooks, agent_team_webhooks, agent_personal_reminders, agent_calendar_connections, agent_calendar_events, agent_member_notification_settings, agent_team_calendar_settings, agent_member_calendar_settings, agent_accessibility_mission_snoozes, admin_audit_logs

## 7. 에이전트·알림

### GET /api/agents/calendar/callback — Google Calendar OAuth 콜백

- 인증: 로그인 세션 + 쿠키 `google_calendar_oauth_team` 의 팀 역할 `getServerUserRole` (쿠키 `google_calendar_oauth_state` 와 `state` 일치 필요, viewer 별도 차단 없음)
- 설명: `code` 를 Google 토큰으로 교환해 암호화한 뒤 팀+로그인 이메일 기준으로 캘린더 연결을 저장합니다. 부여된 권한에 `calendar.readonly` 가 있는지 확인하고, Google 계정 이메일을 함께 저장합니다.

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| code | 필수 | string | Google 인가 코드 |
| state | 필수 | string | `/connect` 가 쿠키에 넣은 값과 일치해야 하는 OAuth state |

- 성공 응답: `307` → `/agents?calendar=connected`, state·team 쿠키 삭제
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 307 | `code`·`state` 누락, state 불일치, 팀 쿠키 없음 | 리디렉션 `/agents?calendar=invalid_state` |
| 307 | 로그인 정보 또는 해당 팀 활성 역할 없음 | 리디렉션 `/login` |
| 307 | 해당 팀 활성 멤버를 찾지 못함 | 리디렉션 `/agents?calendar=no_player` |
| 307 | 부여 범위에 `calendar.readonly` 없음 | 리디렉션 `/agents?calendar=missing_scope` |
| 307 | 토큰 교환·이메일 조회·저장 중 예외 | 리디렉션 `/agents?calendar=connection_failed&requestId=<uuid>` |

- 관련 테이블·RPC: agent_calendar_connections, team_memberships, profiles, players

### GET /api/agents/calendar/connect — Google Calendar OAuth 시작

- 인증: 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 없음)
- 설명: state 를 만들어 httpOnly 쿠키 `google_calendar_oauth_state`, `google_calendar_oauth_team` (유효 10분) 에 저장하고 Google 동의 화면으로 보냅니다. 요청 권한은 `calendar.readonly`, `calendar.events.owned` 입니다.
- 요청 본문: 없음
- 성공 응답: `307` → Google OAuth 인가 URL
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 로그인·역할·현재 팀 없음 | `Unauthorized` |
| 500 | OAuth 환경 변수 누락 등 URL 생성 실패 | `Google Calendar 연결을 시작하지 못했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: 없음

### GET /api/agents/calendar/status — 내 캘린더 연결 상태 조회

- 인증: 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 없음)
- 설명: 현재 팀에서 로그인 이메일의 캘린더 연결 정보를 돌려줍니다. 토큰은 조회하지 않습니다.
- 요청 본문: 없음
- 성공 응답: `200` + `{ connected: boolean, connection: { member, email, google_email, connected_at, updated_at } | null }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 로그인·이메일·역할·현재 팀 없음 | `Unauthorized` |
| 500 | 조회 실패 | `캘린더 연결 상태를 불러오지 못했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: agent_calendar_connections

### DELETE /api/agents/calendar/status — 내 캘린더 연결 해제

- 인증: 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 없음)
- 설명: Google 에 토큰 폐기를 요청한 뒤 현재 팀의 내 일정·연결 행을 삭제합니다. 폐기 실패는 로그만 남기고 진행하며, 연결이 없어도 성공으로 응답합니다.
- 요청 본문: 없음
- 성공 응답: `200` + `{ disconnected: boolean }` (항상 `true`)
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 로그인·이메일·역할·현재 팀 없음 | `Unauthorized` |
| 409 | 이 연결이 팀 캘린더 연결 계정으로 쓰이는 중 | `팀 캘린더에서 사용 중인 연결입니다. 팀 캘린더 설정을 먼저 변경해주세요.` |
| 500 | 조회·복호화·삭제 실패 | `캘린더 연결을 해제하지 못했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: agent_calendar_connections, agent_team_calendar_settings, agent_calendar_events

### POST /api/agents/calendar/sync — 오늘 캘린더 동기화와 브리핑 제안 생성

- 인증: 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 없음) + 팀 `agent` 모듈 켜짐 (`loadEnabledTeamModules`, 앱 마스터 예외 없음). 팀 캘린더 동기화는 `requireAdminSession(teamId, "integrations.manage")` 통과 시에만 추가 실행
- 레이트리밋: 사용자 이메일당 10회/5분 (`calendar-sync`, `consumeSharedRateLimit`)
- 설명: 오늘(KST) 개인 캘린더를 동기화하고, 권한이 있으면 팀 캘린더도 동기화한 뒤 담당 업무·접근성·퀘스트와 합쳐 브리핑 제안을 생성합니다. 같은 `team_id`+`dedupe_key` 가 이미 있으면 건너뛰므로 응답에는 새로 만든 제안만 포함됩니다. 꺼진 모듈의 항목(업무·접근성·퀘스트)은 넣지 않습니다(0.6 참고).
- 요청 본문: 없음
- 성공 응답: `200` + `{ events: array, count: number, personalCount: number, teamCount: number, suggestions: array, suggestionCount: number }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 로그인·이메일·역할·현재 팀 없음 | `Unauthorized` |
| 403 | 팀에서 `agent` 모듈이 꺼짐 (앱 마스터도 동일) | `알림 에이전트를 쓰지 않는 팀입니다` |
| 404 | 캘린더 연결 없음 | `Calendar is not connected` |
| 409 | Google 토큰 만료·폐기 (`TeamCalendarSyncError`) | `Google 캘린더 연결이 만료되었거나 취소되었습니다. 캘린더를 다시 연결해 주세요.` |
| 500 | 연결 정보 조회 실패 | `캘린더 연결 정보를 불러오지 못했습니다.` (+ `requestId`) |
| 500 | 동기화·조회·저장 중 그 외 예외 | `캘린더를 동기화하지 못했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: consume_rate_limit (RPC), agent_calendar_connections, agent_calendar_events, agent_team_calendar_settings, agent_member_calendar_settings, team_memberships, profiles, players, tasks, accessibility, quests, agent_suggestions, team_modules

### POST /api/agents/notifications — 팀 알림 제안 생성

- 인증: 로그인 세션 + 현재 팀 `getServerCurrentTeamRole` + 관리자 세션 `requireAdminSession(teamId, "integrations.manage")` + 팀 `agent` 모듈 켜짐 (`loadTeamModulesForUser`, 앱 마스터는 예외)
- 레이트리밋: 사용자 이메일당 20회/1분 (`agent-notifications-generate`, `consumeSharedRateLimit`)
- 설명: 팀 업무·접근성·오늘 일정·퀘스트로 브리핑과 접근성 리마인더 제안을 만들고 최근 24시간 내 발송된 `dedupe_key` 는 제외합니다. 기본은 저장이며, 같은 `dedupe_key` 가 이미 있으면 건너뜁니다. 꺼진 모듈의 항목(업무·접근성·퀘스트)은 넣지 않습니다(0.6 참고).

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| save | 선택 | string | `false` 이면 저장 없이 미리보기만 반환. 그 외에는 저장 |

- 성공 응답: `200` + `{ suggestions: array, saved: boolean }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 로그인·현재 팀 없음 | `Unauthorized` |
| 401 | 관리자 세션 확인 시 사용자 없음 | `로그인이 필요합니다.` (+ `requestId`) |
| 403 | 팀에서 `agent` 모듈이 꺼짐 (앱 마스터 제외) | `알림 에이전트를 쓰지 않는 팀입니다` |
| 403 | 관리자 권한 부족 | `활성화된 소속이 없습니다.` / `관리자 권한이 없습니다.` / `선택한 팀을 관리할 권한이 없습니다.` / `이 작업을 수행할 권한이 없습니다.` (+ `requestId`) |
| 500 | 권한 확인 중 그 외 예외 | `권한을 확인하지 못했습니다.` (+ `requestId`) |
| 500 | 입력 데이터 조회 실패 | `알림 생성에 필요한 정보를 불러오지 못했습니다.` (+ `requestId`) |
| 500 | 발송 이력 조회 실패 | `알림 발송 이력을 확인하지 못했습니다.` (+ `requestId`) |
| 500 | 제안 저장 실패 | `알림 제안을 저장하지 못했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: consume_rate_limit (RPC), tasks, accessibility, agent_calendar_events, quests, agent_notification_deliveries, agent_suggestions, team_modules

### POST /api/agents/notifications/me — 내 브리핑 제안 갱신

- 인증: 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 없음) + 팀 `agent` 모듈 켜짐 (`loadTeamModulesForUser`, 앱 마스터는 예외). 팀 캘린더 재동기화는 `requireAdminSession(teamId, "integrations.manage")` 통과 시에만 실행, 그 외에는 저장된 본인 일정만 읽음
- 레이트리밋: 사용자 이메일당 10회/5분 (`agent-notifications-me`, `consumeSharedRateLimit`)
- 설명: 오늘 브리핑을 다시 만들어 본인 수신 제안만 저장·반환하고, 대기 중인 이전 본인 제안은 `dismissed` 처리합니다. 개인·팀 캘린더 동기화 실패는 빈 일정으로 대체합니다. 꺼진 모듈의 항목(업무·접근성·퀘스트)은 넣지 않습니다(0.6 참고).
- 요청 본문: 없음
- 성공 응답: `200` + `{ suggestions: array }` (브리핑 내용이 없으면 빈 배열)
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 로그인·이메일·역할·현재 팀 없음 | `Unauthorized` |
| 403 | 팀에서 `agent` 모듈이 꺼짐 (앱 마스터 제외) | `알림 에이전트를 쓰지 않는 팀입니다` |
| 404 | 팀 멤버를 찾지 못함 | `Player not found` |
| 500 | 조회·저장 실패 | `개인 브리핑을 갱신하지 못했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: consume_rate_limit (RPC), team_memberships, profiles, players, agent_calendar_connections, agent_calendar_events, agent_team_calendar_settings, agent_member_calendar_settings, tasks, accessibility, quests, agent_suggestions, team_modules

### GET /api/agents/notifications/morning — 아침 브리핑 일괄 발송

- 인증: cron `CRON_SECRET`. `isCronAuthorized` 가 `Authorization` 헤더 전체를 `Bearer <CRON_SECRET>` 값과 `timingSafeEqual` 로 비교합니다. `CRON_SECRET` 미설정 시 production 은 항상 거부, 그 외 환경은 헤더 없이 통과합니다.
- 레이트리밋: 전체 호출 기준 10회/5분 (`cron-morning-briefing`, `consumeSharedRateLimit`)
- 설명: 활성 팀의 멤버별 개인 웹훅으로 아침 브리핑을 보냅니다. `force=1` 이 아니면 주말·공휴일(`date.nager.at` 조회)에는 건너뛰고, 멤버별 발송 시각 도래와 24시간 내 발송 이력을 확인합니다. 활성 팀은 ID 순으로 최대 2팀씩, 팀 안의 멤버는 최대 3명씩 동시에 처리합니다. 팀에서 `agent` 모듈이 꺼져 있으면(`loadEnabledTeamModules`) 그 팀은 결과 없이 건너뛰고, 브리핑에는 꺼진 모듈의 항목(업무·접근성·퀘스트)을 넣지 않습니다(0.6 참고). 실행 시작 후 35초가 지나면 새 팀·멤버 처리를 시작하지 않고 `time_budget` 으로 건너뜁니다(`maxDuration` 60초). 한 팀의 처리 예외는 그 팀만 `team_failed` 로 건너뛰고 다른 팀은 계속합니다. `vercel.json` 크론에 이 경로와 재시도 일정(0.4)이 등록되어 있습니다.

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| force | 선택 | string | `1` 이면 영업일·발송 시각·중복 발송 확인을 건너뛰고 강제 발송. 다른 값은 무시 |

- 성공 응답: `200` + `{ sent: Array<{ member: string, title: string }>, skipped: Array<{ member: string, reason: string }> }`. `reason` 은 `weekend`, `public_holiday`, `not_due`, `already_sent`, `missing_webhook`, `empty_briefing`, `invalid_payload`, `delivery_failed`, `time_budget`, `team_failed`. 휴일 스킵은 `member: "all"` 한 건, 팀 단위 `time_budget`·`team_failed` 는 `member: "team:<팀 ID>"`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | cron 인증 실패 | `Unauthorized` |
| 500 | 활성 팀 조회 실패, 공휴일 API 호출 예외 등 | `아침 브리핑을 발송하지 못했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: consume_rate_limit (RPC), teams, team_memberships, profiles, players, agent_member_notification_settings, agent_member_webhooks, agent_calendar_connections, agent_calendar_events, agent_team_calendar_settings, agent_member_calendar_settings, tasks, accessibility, quests, agent_suggestions, agent_notification_deliveries, team_modules

### POST /api/agents/notifications/morning — 아침 브리핑 일괄 발송

- 인증: cron `CRON_SECRET`. `isCronAuthorized` 가 `Authorization` 헤더 전체를 `Bearer <CRON_SECRET>` 값과 `timingSafeEqual` 로 비교합니다. `CRON_SECRET` 미설정 시 production 은 항상 거부, 그 외 환경은 헤더 없이 통과합니다.
- 레이트리밋: 전체 호출 기준 10회/5분 (`cron-morning-briefing`, `consumeSharedRateLimit`, GET 과 카운터 공유)
- 설명: GET 과 같은 함수 `handleMorningBriefings` 를 실행합니다.

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| force | 선택 | string | `1` 이면 영업일·발송 시각·중복 발송 확인을 건너뛰고 강제 발송. 다른 값은 무시 |

- 성공 응답: `200` + `{ sent: Array<{ member: string, title: string }>, skipped: Array<{ member: string, reason: string }> }`. `reason` 값은 GET 과 같음
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | cron 인증 실패 | `Unauthorized` |
| 500 | 활성 팀 조회 실패, 공휴일 API 호출 예외 등 | `아침 브리핑을 발송하지 못했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: consume_rate_limit (RPC), teams, team_memberships, profiles, players, agent_member_notification_settings, agent_member_webhooks, agent_calendar_connections, agent_calendar_events, agent_team_calendar_settings, agent_member_calendar_settings, tasks, accessibility, quests, agent_suggestions, agent_notification_deliveries, team_modules

### POST /api/agents/notifications/send — 승인된 알림 제안 발송

- 인증: 로그인 세션 + 현재 팀 `getServerCurrentTeamRole` + 관리자 세션 `requireAdminSession(teamId, "integrations.manage")` + 팀 `agent` 모듈 켜짐 (`loadTeamModulesForUser`, 앱 마스터는 예외)
- 레이트리밋: 사용자 이메일당 30회/1분 (`agent-notifications-send`, `consumeSharedRateLimit`)
- 설명: `approved` 상태의 `notification`·`accessibility_reminder` 제안을 Google Chat 으로 보내고 `applied` 로 바꾼 뒤 발송 이력을 남깁니다. `payload.channel` 이 `personal_dm` 이면 수신자 개인 웹훅, 그 외에는 팀 대화방 웹훅을 씁니다. 팀에서 `accessibility` 모듈이 꺼져 있으면 `notification` 제안만 찾으므로 `accessibility_reminder` 제안은 404 가 됩니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| id | 필수 | integer | 발송할 제안 ID |

- 성공 응답: `200` + `{ suggestion: object }`, 발송 이력 기록 실패 시 `200` + `{ suggestion: object, warning: string }`. 전송 타임아웃(결과 불명)은 `202` + `{ suggestion: object, warning: string }` 이며 제안은 `applied` 로 처리
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | 본문 파싱 실패 | `Invalid JSON` |
| 400 | `id` 가 정수가 아님 | `id is required` |
| 400 | `payload.text` 가 비어 있음 | `Suggestion payload does not contain sendable text` |
| 400 | 수신자가 없거나 활성 멤버 중 같은 이름이 1명이 아님 | `알림 수신자를 팀에서 확인할 수 없습니다.` |
| 400 | 수신자 개인 웹훅 없음 | 동적: `<수신자 이름>님의 개인 Google Chat webhook이 등록되어 있지 않습니다.` |
| 400 | 팀 대화방 웹훅 없음 | `이 팀에는 팀 대화방 webhook이 설정되어 있지 않습니다.` |
| 401 | 로그인·이메일·현재 팀 없음 | `Unauthorized` |
| 401 | 관리자 세션 확인 시 사용자 없음 | `로그인이 필요합니다.` (+ `requestId`) |
| 403 | 팀에서 `agent` 모듈이 꺼짐 (앱 마스터 제외) | `알림 에이전트를 쓰지 않는 팀입니다` |
| 403 | 관리자 권한 부족 | `활성화된 소속이 없습니다.` / `관리자 권한이 없습니다.` / `선택한 팀을 관리할 권한이 없습니다.` / `이 작업을 수행할 권한이 없습니다.` (+ `requestId`) |
| 404 | 조건에 맞는 승인 제안 없음 (접근성 모듈이 꺼진 팀의 `accessibility_reminder` 포함) | `Approved notification suggestion not found` |
| 409 | 같은 `dedupe_key` 가 24시간 내 발송됨 | `Notification is in cooldown window` |
| 500 | 권한 확인 중 그 외 예외 | `권한을 확인하지 못했습니다.` (+ `requestId`) |
| 500 | 제안 조회 실패 | `알림 제안을 불러오지 못했습니다.` (+ `requestId`) |
| 500 | 웹훅 조회·전송·상태 변경 실패 | `알림을 발송하지 못했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: consume_rate_limit (RPC), agent_suggestions, agent_notification_deliveries, team_memberships, profiles, players, agent_member_webhooks, agent_team_webhooks, team_modules

### POST /api/agents/notifications/test — 내 테스트 브리핑 발송

- 인증: 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 없음) + 팀 `agent` 모듈 켜짐 (`loadTeamModulesForUser`, 앱 마스터는 예외). 팀 캘린더 동기화는 `hasAdminPermission(teamId, "integrations.manage")` 가 참일 때만 실행
- 레이트리밋: 사용자 이메일당 5회/5분 (`briefing-test`, `consumeSharedRateLimit`)
- 설명: 저장된 오늘 일정과 업무로 본인 브리핑을 만들어 `pending` 으로 저장하고 본인 개인 웹훅으로 보냅니다. 개인 캘린더는 동기화하지 않으며, 발송 후 제안 상태 변경과 발송 이력 기록은 하지 않습니다. 꺼진 모듈의 항목(업무·접근성·퀘스트)은 넣지 않습니다(0.6 참고).
- 요청 본문: 없음
- 성공 응답: `200` + `{ sent: boolean, suggestion: { id: number, title: string } }` (`sent` 는 항상 `true`)
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | 개인 웹훅 없음 | `개인 Google Chat webhook이 등록되어 있지 않습니다` |
| 400 | 저장된 `payload.text` 가 비어 있음 | `브리핑 payload가 올바르지 않습니다` |
| 401 | 로그인·이메일·역할·현재 팀 없음 | `Unauthorized` |
| 403 | 팀에서 `agent` 모듈이 꺼짐 (앱 마스터 제외) | `알림 에이전트를 쓰지 않는 팀입니다` |
| 404 | 팀 멤버를 찾지 못함 | `Player not found` |
| 404 | 브리핑 내용 없음 | `No briefing content to send` |
| 500 | 조회·저장·동기화·전송 실패 (전송 타임아웃 포함) | `테스트 브리핑을 발송하지 못했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: consume_rate_limit (RPC), team_memberships, profiles, players, agent_member_webhooks, agent_team_calendar_settings, agent_member_calendar_settings, agent_calendar_connections, agent_calendar_events, tasks, accessibility, quests, agent_suggestions, team_modules

### GET /api/agents/settings — 알림·캘린더 설정 조회

- 인증: 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 없음). 팀·멤버 캘린더 값은 `hasAdminPermission(teamId, "integrations.read")` 가 참일 때만 포함
- 설명: 본인 아침 브리핑 설정을 돌려줍니다. 저장값이 없으면 `08:30:00`, 활성화 상태를 기본값으로 응답합니다. 권한이 없으면 `teamCalendar` 는 `null`, `memberCalendars` 는 빈 배열입니다.
- 요청 본문: 없음
- 성공 응답: `200` + `{ settings: { morning_send_time: string, morning_enabled: boolean }, teamCalendar: { calendar_id, connection_email, updated_at } | null, memberCalendars: Array<{ member, calendar_id, updated_at }> }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 로그인·이메일·역할·현재 팀 없음 | `Unauthorized` |
| 404 | 팀 멤버를 찾지 못함 | `Player not found` |
| 500 | 조회 실패 | `알림 설정을 불러오지 못했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: team_memberships, profiles, players, agent_member_notification_settings, agent_team_calendar_settings, agent_member_calendar_settings

### PUT /api/agents/settings — 알림·캘린더 설정 저장

- 인증: 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 없음). `teamCalendarId` 또는 `memberCalendarIds` 를 보내면 `requireAdminSession(teamId, "integrations.manage")` 추가
- 설명: 본인 아침 브리핑 설정을 저장하고, 보낸 경우 팀·멤버 캘린더 ID 도 저장합니다. 팀 캘린더 ID 가 바뀌면 호출자 계정이 연결 계정이 되며, 호출자 연결의 쓰기 권한을 확인합니다(저장된 scope 가 없으면 통과).

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| morningSendTime | 선택 | string | `HH:mm`. 생략 시 `08:30` 저장 |
| morningEnabled | 선택 | boolean | 생략 시 `true` 저장 |
| teamCalendarId | 선택 | string | 팀 공용 캘린더 ID. 공백뿐이면 설정 삭제 |
| memberCalendarIds | 선택 | Record<string, string> | 멤버 이름별 캘린더 ID. 값이 공백뿐이면 그 멤버 설정 삭제 |

- 성공 응답: `200` + `{ settings: object | null, teamCalendar: object | null, memberCalendars: array | null }`. `memberCalendarIds` 를 보내지 않으면 `memberCalendars` 는 `null`, `teamCalendarId` 를 보내지 않았거나 삭제했으면 `teamCalendar` 는 `null`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | 본문 파싱 실패 | `Invalid JSON` |
| 400 | 시간 형식 오류 | `morningSendTime must be HH:mm` |
| 400 | `morningEnabled` 타입 오류 | `morningEnabled must be boolean` |
| 400 | `teamCalendarId` 타입 오류 | `teamCalendarId must be string` |
| 400 | `memberCalendarIds` 형식 오류 | `memberCalendarIds must be an object of strings` |
| 400 | 팀 캘린더 변경인데 호출자 캘린더 연결 없음 | `팀 캘린더를 바꾸려면 먼저 본인 Google Calendar를 연결해 주세요.` |
| 400 | 호출자 연결에 쓰기 권한 없음 | `연결된 Google Calendar에 일정 쓰기 권한이 없습니다. 캘린더를 다시 연결해 주세요.` |
| 400 | 활성 멤버가 아닌 이름 포함 | `팀에 속하지 않은 구성원이 포함되어 있습니다.` |
| 401 | 로그인·이메일·역할·현재 팀 없음 | `Unauthorized` |
| 401 | 관리자 세션 확인 시 사용자 없음 | `로그인이 필요합니다.` (+ `requestId`) |
| 403 | 관리자 권한 부족 | `활성화된 소속이 없습니다.` / `관리자 권한이 없습니다.` / `선택한 팀을 관리할 권한이 없습니다.` / `이 작업을 수행할 권한이 없습니다.` (+ `requestId`) |
| 404 | 팀 멤버를 찾지 못함 | `Player not found` |
| 500 | 조회·저장 실패 | `알림 설정을 저장하지 못했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: team_memberships, profiles, players, agent_team_calendar_settings, agent_calendar_connections, agent_member_notification_settings, agent_member_calendar_settings

### GET /api/agents/suggestions — 에이전트 제안 목록 조회

- 인증: 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 없음) + 팀 `agent` 모듈 켜짐 (`loadTeamModulesForUser`, 앱 마스터는 예외). 팀 전체 조회는 `hasAdminPermission(teamId, "integrations.read")` 가 참일 때만 적용
- 설명: 최신순으로 제안을 돌려줍니다. 기본은 호출자가 수신자인 제안만 보이며, `scope=team` 에 권한이 없으면 오류 없이 본인 범위로 조회합니다. 팀 멤버를 찾지 못하면 빈 목록입니다.

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| status | 선택 | string | `pending`, `approved`, `dismissed`, `applied`. 다른 값은 필터 무시 |
| agentType | 선택 | string | `task_quality`, `accessibility_reminder`, `workload_balance`, `notification`. 다른 값은 필터 무시 |
| scope | 선택 | string | `team` 이면 팀 전체 |
| limit | 선택 | number | 양의 정수, 최대 200. 기본·잘못된 값은 50 |

- 성공 응답: `200` + `{ suggestions: array }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 로그인·역할·현재 팀 없음 | `Unauthorized` |
| 403 | 팀에서 `agent` 모듈이 꺼짐 (앱 마스터 제외) | `알림 에이전트를 쓰지 않는 팀입니다` |
| 500 | 조회 실패 | `에이전트 제안을 불러오지 못했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: team_memberships, profiles, players, agent_suggestions, team_modules

### POST /api/agents/suggestions — 에이전트 제안 저장

- 인증: 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` + 관리자 세션 `requireAdminSession(teamId, "integrations.manage")` + 팀 `agent` 모듈 켜짐 (`loadTeamModulesForUser`, 앱 마스터는 예외)
- 설명: 허용 필드만 골라 `pending` 제안으로 저장합니다. `payload.channel` 은 입력과 무관하게 수신자가 있으면 `personal_dm`, 없으면 `team_room` 으로 서버가 정합니다. 같은 `team_id`+`dedupe_key` 가 이미 있으면 건너뛰며 응답에서 빠집니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| suggestions | 필수 | array | 제안 객체 배열 |
| suggestions[].agent_type | 필수 | string | `task_quality`, `accessibility_reminder`, `workload_balance`, `notification` |
| suggestions[].title | 필수 | string | 공백뿐이 아닌 제목 |
| suggestions[].summary | 필수 | string | 요약 (빈 문자열 허용) |
| suggestions[].severity | 선택 | string | `info`, `low`, `medium`, `high`, `critical`. 그 외는 `info` |
| suggestions[].dedupe_key | 선택 | string | 중복 방지 키 |
| suggestions[].target_table | 선택 | string | 대상 테이블 이름 |
| suggestions[].target_id | 선택 | integer | 대상 행 ID. 정수가 아니면 `null` |
| suggestions[].payload | 선택 | object | 알림 내용. `recipientMember` 는 활성 멤버 이름이어야 함 |
| suggestions[].evidence | 선택 | object | 근거 데이터. 객체가 아니면 `{}` |

- 성공 응답: `201` + `{ suggestions: array }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | 본문 파싱 실패 | `Invalid JSON` |
| 400 | `suggestions` 가 배열이 아님 | `suggestions array is required` |
| 400 | 유효하지 않은 항목 포함 | `유효하지 않은 제안이 포함되어 있습니다.` |
| 401 | 로그인·역할·현재 팀 없음 | `Unauthorized` |
| 401 | 관리자 세션 확인 시 사용자 없음 | `로그인이 필요합니다.` (+ `requestId`) |
| 403 | 팀에서 `agent` 모듈이 꺼짐 (앱 마스터 제외) | `알림 에이전트를 쓰지 않는 팀입니다` |
| 403 | 관리자 권한 부족 | `활성화된 소속이 없습니다.` / `관리자 권한이 없습니다.` / `선택한 팀을 관리할 권한이 없습니다.` / `이 작업을 수행할 권한이 없습니다.` (+ `requestId`) |
| 500 | 권한 확인 중 그 외 예외 | `권한을 확인하지 못했습니다.` (+ `requestId`) |
| 500 | 멤버 조회·저장 실패 | `에이전트 제안을 저장하지 못했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: team_memberships, profiles, players, agent_suggestions, team_modules

### PATCH /api/agents/suggestions/{id} — 제안 상태 변경·카드 항목 편집

- 인증: 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 없음) + 제안별 권한. 카드 편집은 수신자 본인 또는 `hasAdminPermission(teamId, "integrations.manage")`. 상태 변경은 `integrations.manage` 보유자, 또는 수신자 본인의 `dismissed` 만 허용
- 설명: 경로 `{id}` 는 정수 제안 ID 입니다. 본문에 `action` 키가 있으면 카드 위젯을 삭제·수정하고 `payload.text` 를 다시 만들며, 없으면 `status` 를 변경합니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| status | 상태 변경 시 필수 | string | `approved`, `dismissed`, `applied` |
| action | 카드 편집 시 필수 | string | `removeWidget`, `editWidget` |
| sectionIndex | 카드 편집 시 필수 | integer | 0 이상 섹션 인덱스 |
| widgetIndex | 카드 편집 시 필수 | integer | 0 이상 위젯 인덱스 |
| text | `editWidget` 시 필수 | string | 공백뿐이 아닌 새 위젯 문구. 서버가 이스케이프 |

- 성공 응답: `200` + `{ suggestion: object | null }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | `{id}` 가 정수가 아님 | `Invalid id` |
| 400 | 본문 파싱 실패 또는 객체가 아님 | `Invalid JSON` |
| 400 | `action`·인덱스 값 오류 | `Invalid card item action or index` |
| 400 | `editWidget` 의 `text` 오류 | `text must be a non-empty string` |
| 400 | 편집 가능한 카드 없음 | `Suggestion does not have editable card` |
| 400 | 인덱스 위치에 위젯 없음 | `Invalid card item index` |
| 400 | `status` 값 오류 | `status must be approved, dismissed, or applied` |
| 401 | 로그인·이메일·역할·현재 팀 없음 | `Unauthorized` |
| 403 | 수신자도 관리 권한자도 아님 | `Forbidden` |
| 404 | 현재 팀에 해당 제안 없음 | `Suggestion not found` |
| 500 | 조회·저장 실패 | `에이전트 제안을 변경하지 못했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: team_memberships, profiles, players, agent_suggestions

### POST /api/agents/team-calendar/events — 팀 캘린더 일정 등록

- 인증: 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 없음). `targetMember` 가 본인이 아니면 `hasAdminPermission(teamId, "integrations.manage")` 추가
- 레이트리밋: 사용자 이메일당 20회/1분 (`team-calendar-events`, `consumeSharedRateLimit`)
- 설명: 팀 공용 캘린더에 일정을 만들고 오늘 팀 일정을 다시 동기화합니다. 동기화 실패는 로그만 남깁니다. 멱등 키를 `Idempotency-Key` 헤더 또는 본문으로 보내면 재시도 시 같은 일정을 돌려주며 헤더가 우선합니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| eventType | 필수 | string | `meeting`, `leave`, `annual_leave`, `offset`, `other` |
| title | 선택 | string | 일정 제목 |
| date | 필수 | string | 시작일 `YYYY-MM-DD` |
| endDate | 선택 | string \| null | 종료일 `YYYY-MM-DD`. 시작일 이후 |
| startTime | `annual_leave` 외 필수 | string | `HH:mm` |
| endTime | 선택 | string \| null | `HH:mm`. 종료일이 시작일과 같으면 시작 시간보다 늦어야 함 |
| meetingRoom | 선택 | string | `meeting` 의 장소. 문자열이 아니면 무시 |
| targetMember | `leave`, `annual_leave`, `offset` 필수 | string \| null | 대상 활성 멤버 이름 |
| attendeeMembers | 선택 | string[] | 참석 활성 멤버 이름. 중복 제거 |
| idempotencyKey | 선택 | string | `^[A-Za-z0-9_-]{8,128}$` |

- 성공 응답: `200` + `{ event: { id: string, title: string, htmlLink: string | null } }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | 본문 파싱 실패 또는 객체가 아님 | `Invalid JSON` |
| 400 | `eventType` 오류 | `일정 유형이 올바르지 않습니다` |
| 400 | `title` 타입 오류 | `일정 제목이 올바르지 않습니다` |
| 400 | `date` 오류 | `일정 날짜를 선택해주세요` |
| 400 | `endDate` 형식 오류 | `종료일이 올바르지 않습니다` |
| 400 | `endDate` 가 `date` 보다 빠름 | `종료일은 시작일 이후여야 합니다` |
| 400 | `meeting` 의 시작 시간 오류 | `회의 시작 시간을 입력해주세요` |
| 400 | `meeting` 외 시간 일정의 시작 시간 오류 | `시작 시간을 입력해주세요` |
| 400 | `endTime` 형식 오류 | `종료 시간이 올바르지 않습니다` |
| 400 | 같은 날 종료 시간이 시작 시간 이하 | `종료 시간은 시작 시간보다 늦어야 합니다` |
| 400 | `attendeeMembers` 형식 오류 | `참석자 목록이 올바르지 않습니다` |
| 400 | `targetMember` 타입 오류 | `대상자가 올바르지 않습니다` |
| 400 | 멱등 키 형식 오류 | `멱등 키가 올바르지 않습니다` |
| 400 | 대상자가 필요한 유형인데 없음 | `대상자를 선택해주세요` |
| 400 | 참석자 중 활성 멤버가 아닌 이름 | `참석자는 현재 팀의 활성 구성원이어야 합니다` |
| 400 | 대상자가 활성 멤버가 아님 | `현재 팀의 활성 구성원을 선택해주세요` |
| 400 | 팀 캘린더 설정 없음 | `팀 캘린더 ID가 설정되어 있지 않습니다` |
| 400 | 연결 계정 행 없음 | `팀 캘린더 연결 계정을 찾을 수 없습니다` |
| 401 | 로그인·이메일·역할·현재 팀 없음 | `Unauthorized` |
| 403 | 다른 멤버 일정인데 관리 권한 없음 | `본인 일정만 등록할 수 있습니다` |
| 409 | Google 토큰 만료·폐기 | `Google 캘린더 연결이 만료되었거나 취소되었습니다. 캘린더를 다시 연결해 주세요.` |
| 409 | 같은 멱등 키의 일정이 이미 삭제됨 | `같은 요청으로 만든 일정이 이미 삭제되었습니다. 새로 등록해 주세요.` |
| 500 | 조회·Google 호출 실패 | `팀 일정 등록에 실패했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: consume_rate_limit (RPC), team_memberships, profiles, players, agent_team_calendar_settings, agent_calendar_connections, agent_member_calendar_settings, agent_calendar_events

### POST /api/agents/team-calendar/tasks/resync — 팀 캘린더 업무 일괄 재동기화

- 인증: 두 경로. ① cron `CRON_SECRET` 인증(`Authorization: Bearer <CRON_SECRET>`, `isCronAuthorized`) + `teamId` Query → 세션 없이 내부 이어받기. ② 그 외 → 로그인 세션 + 현재 팀 `getServerCurrentTeamRole` + 관리자 세션 `requireAdminSession(teamId, "integrations.manage")`. `CRON_SECRET` 미설정 시 production 은 ①이 항상 거부되고, 그 외 환경은 헤더 없이 ①로 처리됩니다. 두 경로 모두 인증 뒤 팀 `tasks` 모듈 켜짐 확인 (`loadEnabledTeamModules`, 앱 마스터 예외 없음).
- 레이트리밋: ② 경로만 사용자 이메일당 10회/1분 (`team-calendar-resync`, `consumeSharedRateLimit`). ① 경로는 없음
- 설명: `show_on_team_calendar=true` 업무를 ID 순으로 배치 동기화합니다. 첫 배치에서 팀 잠금을 잡고, 남은 업무가 있으면 응답 후 `after()` 로 같은 경로를 cron 헤더와 함께 다시 호출해 이어갑니다. 담당자 캘린더가 없는 업무는 skip, 업무별 실패는 `errors` 에 담아 `200` 으로 응답합니다.

| Query | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| teamId | ① 경로 필수 | string | 대상 팀 ID. ② 경로에서는 무시 |
| cursor | 선택 | number | 이 ID 다음부터 처리. 유한한 숫자면 이어받기 배치로 동작 |
| limit | 선택 | number | 배치 크기. 양수만 인정, 최대 200, 기본 50 |
| executionId | 이어받기 시 필요 | string | 잠금 소유 실행 ID. 없으면 새 값이 생성되어 소유권 확인 실패 |

- 성공 응답: `200` + `{ synced: number, skipped: number, failed: number, errors: Array<{ id: number, message: string }>, nextCursor: number | null }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | 공용 팀 캘린더 설정 없음 | `공용 팀 캘린더 ID가 설정되어 있지 않습니다` |
| 400 | 연결 계정 행 없음 | `팀 캘린더 연결 계정을 찾을 수 없습니다` |
| 401 | ② 경로에서 로그인·이메일·현재 팀 없음 | `Unauthorized` |
| 401 | 관리자 세션 확인 시 사용자 없음 | `로그인이 필요합니다.` (+ `requestId`) |
| 403 | 관리자 권한 부족 | `활성화된 소속이 없습니다.` / `관리자 권한이 없습니다.` / `선택한 팀을 관리할 권한이 없습니다.` / `이 작업을 수행할 권한이 없습니다.` (+ `requestId`) |
| 403 | 팀에서 `tasks` 모듈이 꺼짐 (앱 마스터도 동일) | `업무 관리를 쓰지 않는 팀입니다` |
| 409 | 첫 배치에서 잠금 획득 실패 | `다른 재동기화가 진행 중입니다. 잠시 후 다시 시도해주세요.` |
| 409 | 이어받기 소유권 불일치 | `잠금 소유권이 유효하지 않습니다.` |
| 500 | 권한 확인 중 그 외 예외 | `권한을 확인하지 못했습니다.` (+ `requestId`) |
| 500 | 조회 실패, 토큰 획득 실패 등 그 외 예외 | `팀 캘린더 재동기화에 실패했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: consume_rate_limit (RPC), agent_team_calendar_settings, agent_member_calendar_settings, agent_calendar_connections, tasks, players, team_modules

### POST /api/agents/team-calendar/tasks/{id} — 업무를 팀 캘린더에 동기화

- 인증: 로그인 세션 + 업무가 속한 팀의 역할 `getServerUserRole(task.team_id)` (viewer 별도 차단 없음) + 업무 담당자 본인(이름 일치) 또는 `hasAdminPermission(teamId, "integrations.manage")` + 업무 팀의 `tasks` 모듈 켜짐 (`loadEnabledTeamModules`, 앱 마스터 예외 없음)
- 레이트리밋: 사용자 이메일당 60회/1분 (`team-calendar-task-sync`, `consumeSharedRateLimit`, DELETE 와 카운터 공유)
- 설명: 경로 `{id}` 는 업무 ID 입니다. 업무와 내용 항목을 담당자 캘린더 일정으로 만들거나 갱신하고 `tasks` 의 캘린더 컬럼을 저장합니다. 캘린더가 바뀌면 이전 일정을 지우고, 실패 사유는 `team_calendar_sync_error` 에 남깁니다.
- 요청 본문: 없음
- 성공 응답: `200` + `{ synced: boolean, eventId: string | null, itemEventIds: string[], htmlLink: string | null }`. 연동 미설정은 `200` + `{ synced: false, reason: "not_configured", message: string }` (`message` 는 `팀 캘린더 ID가 설정되어 있지 않습니다` 또는 `담당자별 캘린더 ID가 설정되어 있지 않습니다`)
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | `{id}` 가 유한한 숫자가 아님 | `Invalid task id` |
| 401 | 로그인·이메일·역할 없음 | `Unauthorized` |
| 403 | 담당자도 관리 권한자도 아님 | `Forbidden` |
| 403 | 팀에서 `tasks` 모듈이 꺼짐 (앱 마스터도 동일) | `업무 관리를 쓰지 않는 팀입니다` |
| 404 | 업무 없음 (인증 확인 전 응답) | `Task not found` |
| 409 | 연결 계정 행 없음 | `팀 캘린더 연결 계정을 찾을 수 없습니다` |
| 409 | Google 토큰 만료·폐기 | `Google 캘린더 연결이 만료되었거나 취소되었습니다. 캘린더를 다시 연결해 주세요.` |
| 409 | 업무 기간·마감일 없음 | `팀 캘린더에 표시하려면 업무 기간 또는 마감일이 필요합니다` |
| 409 | 표시할 내용 없음 | `팀 캘린더에 표시할 업무 내용이 없습니다` |
| 500 | 그 외 예외 (부분 실패 포함) | `팀 캘린더 동기화에 실패했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: consume_rate_limit (RPC), tasks, team_memberships, profiles, players, agent_team_calendar_settings, agent_member_calendar_settings, agent_calendar_connections, team_modules

### DELETE /api/agents/team-calendar/tasks/{id} — 업무의 팀 캘린더 일정 삭제

- 인증: 로그인 세션 + 업무가 속한 팀의 역할 `getServerUserRole(task.team_id)` (viewer 별도 차단 없음) + 업무 담당자 본인(이름 일치) 또는 `hasAdminPermission(teamId, "integrations.manage")`. 업무가 없으면 인증 없이 응답
- 레이트리밋: 사용자 이메일당 60회/1분 (`team-calendar-task-sync`, `consumeSharedRateLimit`, POST 와 카운터 공유)
- 설명: 경로 `{id}` 는 업무 ID 입니다. 저장된 Google 일정을 지우고 읽어 둔 ID 와 같을 때만 `tasks` 의 캘린더 ID 컬럼을 비웁니다. 업무 행과 `show_on_team_calendar` 값은 바꾸지 않습니다.
- 요청 본문: 없음
- 성공 응답: `200` + `{ deleted: boolean }`. 업무가 없으면 `false`, 지울 일정이 없어도 업무가 있으면 `true`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | `{id}` 가 유한한 숫자가 아님 | `Invalid task id` |
| 401 | 로그인·이메일·역할 없음 | `Unauthorized` |
| 403 | 담당자도 관리 권한자도 아님 | `Forbidden` |
| 409 | 팀 캘린더 설정 없음 | `팀 캘린더 ID가 설정되어 있지 않습니다` |
| 409 | 담당자 캘린더를 정할 수 없음 | `담당자별 캘린더 ID가 설정되어 있지 않습니다` |
| 409 | 연결 계정 행 없음 | `팀 캘린더 연결 계정을 찾을 수 없습니다` |
| 409 | Google 토큰 만료·폐기 | `Google 캘린더 연결이 만료되었거나 취소되었습니다. 캘린더를 다시 연결해 주세요.` |
| 500 | 그 외 예외 | `팀 캘린더 일정을 삭제하지 못했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: consume_rate_limit (RPC), tasks, team_memberships, profiles, players, agent_team_calendar_settings, agent_member_calendar_settings, agent_calendar_connections

### GET /api/agents/team-webhook — 팀 대화방 웹훅 상태 조회

- 인증: 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` + 관리자 세션 `requireAdminSession(teamId, "integrations.read")`
- 설명: 등록 여부와 갱신 시각만 돌려주며 웹훅 원문은 조회하지 않습니다. `legacyFallback` 은 저장값이 없어도 레거시 팀용 전역 환경 변수 웹훅으로 발송 가능한지를 뜻합니다.
- 요청 본문: 없음
- 성공 응답: `200` + `{ configured: boolean, updatedAt: string | null, legacyFallback: boolean }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 로그인·이메일·역할·현재 팀 없음 | `Unauthorized` |
| 401 | 관리자 세션 확인 시 사용자 없음 | `로그인이 필요합니다.` (+ `requestId`) |
| 403 | 관리자 권한 부족 | `활성화된 소속이 없습니다.` / `관리자 권한이 없습니다.` / `선택한 팀을 관리할 권한이 없습니다.` / `이 작업을 수행할 권한이 없습니다.` (+ `requestId`) |
| 500 | 조회 실패 | `팀 대화방 Webhook 설정을 불러오지 못했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: agent_team_webhooks

### PUT /api/agents/team-webhook — 팀 대화방 웹훅 저장

- 인증: 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` + 관리자 세션 `requireAdminSession(teamId, "integrations.manage")` (본문 검증 이후 확인)
- 설명: Google Chat 수신 웹훅 URL 형식을 검증하고 암호화해 팀별로 저장합니다. 형식은 `https`, 호스트 `chat.googleapis.com`, 경로 `/v1/spaces/{space}/messages`, 쿼리 `key`·`token` 이 있어야 합니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| webhookUrl | 필수 | string | Google Chat 수신 웹훅 URL. 앞뒤 공백 제거 |

- 성공 응답: `200` + `{ configured: boolean, updatedAt: string | null, legacyFallback: boolean }` (`configured` 는 `true`, `legacyFallback` 은 `false`)
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | 본문 파싱 실패 | `Invalid JSON` |
| 400 | URL 없음 | `Webhook URL is required` |
| 400 | URL 형식 오류 | `올바른 Google Chat Webhook URL을 입력해주세요.` |
| 401 | 로그인·이메일·역할·현재 팀 없음 | `Unauthorized` |
| 401 | 관리자 세션 확인 시 사용자 없음 | `로그인이 필요합니다.` (+ `requestId`) |
| 403 | 관리자 권한 부족 | `활성화된 소속이 없습니다.` / `관리자 권한이 없습니다.` / `선택한 팀을 관리할 권한이 없습니다.` / `이 작업을 수행할 권한이 없습니다.` (+ `requestId`) |
| 500 | 암호화·저장 실패 | `팀 대화방 Webhook 설정을 저장하지 못했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: agent_team_webhooks

### DELETE /api/agents/team-webhook — 팀 대화방 웹훅 삭제

- 인증: 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` + 관리자 세션 `requireAdminSession(teamId, "integrations.manage")`
- 설명: 현재 팀의 저장된 웹훅을 삭제합니다. `legacyFallback` 은 삭제 후에도 전역 환경 변수 웹훅으로 발송 가능한 레거시 팀인지를 뜻합니다.
- 요청 본문: 없음
- 성공 응답: `200` + `{ deleted: boolean, legacyFallback: boolean }` (`deleted` 는 항상 `true`)
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 로그인·이메일·역할·현재 팀 없음 | `Unauthorized` |
| 401 | 관리자 세션 확인 시 사용자 없음 | `로그인이 필요합니다.` (+ `requestId`) |
| 403 | 관리자 권한 부족 | `활성화된 소속이 없습니다.` / `관리자 권한이 없습니다.` / `선택한 팀을 관리할 권한이 없습니다.` / `이 작업을 수행할 권한이 없습니다.` (+ `requestId`) |
| 500 | 삭제 실패 | `팀 대화방 Webhook 설정을 삭제하지 못했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: agent_team_webhooks

### GET /api/agents/webhook — 개인 웹훅 상태 조회

- 인증: 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 없음). `members` 는 `hasAdminPermission(teamId, "integrations.read")` 가 참일 때만 포함
- 설명: 본인 웹훅 등록 여부를 돌려줍니다. `webhookUrl` 은 항상 빈 문자열입니다. 저장값이 평문이면 조회 중 암호화해 다시 저장합니다.
- 요청 본문: 없음
- 성공 응답: `200` + `{ member: string, configured: boolean, webhookUrl: string, updatedAt: string | null, members?: Array<{ member, email, role, configured, updatedAt }> }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 로그인·이메일·역할·현재 팀 없음 | `Unauthorized` |
| 404 | 팀 멤버를 찾지 못함 | `Player not found` |
| 500 | 조회·복호화·암호화 저장 실패 | `Webhook 설정을 불러오지 못했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: team_memberships, profiles, players, agent_member_webhooks

### PUT /api/agents/webhook — 개인 웹훅 저장

- 인증: 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 없음). 다른 멤버를 지정하면 `requireAdminSession(teamId, "integrations.manage")` 추가
- 설명: Google Chat 웹훅 URL 형식을 검증하고 암호화해 대상 멤버의 이메일 기준으로 저장합니다. URL 형식 기준은 팀 대화방 웹훅과 같습니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| webhookUrl | 필수 | string | Google Chat 수신 웹훅 URL. 앞뒤 공백 제거 |
| member | 선택 | string | 대상 멤버 이름. 생략 시 본인 |

- 성공 응답: `200` + `{ member: string, configured: boolean, webhookUrl: string, updatedAt: string | null }` (`configured` 는 `true`, `webhookUrl` 은 빈 문자열)
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | 본문 파싱 실패 | `Invalid JSON` |
| 400 | URL 없음 | `Webhook URL is required` |
| 400 | URL 형식 오류 | `올바른 Google Chat Webhook URL을 입력해주세요.` |
| 401 | 로그인·이메일·역할·현재 팀 없음 | `Unauthorized` |
| 401 | 관리자 세션 확인 시 사용자 없음 | `로그인이 필요합니다.` (+ `requestId`) |
| 403 | 관리자 권한 부족 | `활성화된 소속이 없습니다.` / `관리자 권한이 없습니다.` / `선택한 팀을 관리할 권한이 없습니다.` / `이 작업을 수행할 권한이 없습니다.` (+ `requestId`) |
| 404 | 호출자가 팀 멤버가 아님 | `Player not found` |
| 404 | 대상 활성 멤버가 없거나 이메일 없음 | `Target player not found` |
| 500 | 멤버 조회·암호화·저장 실패 | `Webhook 설정을 저장하지 못했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: team_memberships, profiles, players, agent_member_webhooks

### DELETE /api/agents/webhook — 개인 웹훅 삭제

- 인증: 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 없음). 다른 멤버를 지정하면 `requireAdminSession(teamId, "integrations.manage")` 추가
- 설명: 대상 멤버 이름으로 웹훅 행을 삭제합니다. 본문이 없거나 JSON 이 아니거나 `member` 가 문자열이 아니면 본인을 대상으로 하며, 삭제된 행이 없어도 성공으로 응답합니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| member | 선택 | string | 대상 멤버 이름. 생략 시 본인 |

- 성공 응답: `200` + `{ deleted: boolean, member: string }` (`deleted` 는 항상 `true`)
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 401 | 로그인·이메일·역할·현재 팀 없음 | `Unauthorized` |
| 401 | 관리자 세션 확인 시 사용자 없음 | `로그인이 필요합니다.` (+ `requestId`) |
| 403 | 관리자 권한 부족 | `활성화된 소속이 없습니다.` / `관리자 권한이 없습니다.` / `선택한 팀을 관리할 권한이 없습니다.` / `이 작업을 수행할 권한이 없습니다.` (+ `requestId`) |
| 404 | 호출자가 팀 멤버가 아님 | `Player not found` |
| 500 | 삭제 실패 | `Webhook 설정을 삭제하지 못했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: team_memberships, profiles, players, agent_member_webhooks

### POST /api/notify — 레벨업 알림 발송

- 인증: 로그인 세션 + 현재 팀 역할 `getServerCurrentTeamRole` (viewer 별도 차단 없음)
- 레이트리밋: 사용자 이메일당 20회/1분 (`notify-level-up`, `consumeSharedRateLimit`)
- 설명: 멤버의 현재 레벨이 `levelName` 과 일치하고 대기 중인 레벨업 이벤트가 있을 때 팀 대화방으로 알림을 보내고 이벤트를 `sent` 로 바꿉니다. 일반 전송 실패는 `pending`, 결과 불명 타임아웃은 `sending` 으로 남기고 `500` 으로 응답합니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| type | 필수 | string | `level_up` 만 허용 |
| memberName | 필수 | string | 현재 팀의 활성 플레이어 이름 |
| levelName | 필수 | string | 플레이어 현재 레벨과 일치해야 하는 레벨 이름 |

- 성공 응답: `200` + `{ success: boolean }`. 팀 대화방 웹훅이 없으면 `200` + `{ success: false, skipped: "team_room_webhook_unavailable" }`
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | 본문 파싱 실패 | `error: "invalid_json"` |
| 400 | `type` 이 `level_up` 이 아님 | `error: "unsupported_notification_type"` |
| 400 | `memberName`·`levelName` 누락 | `error: "invalid_level_up_payload"` |
| 401 | 로그인·이메일·역할·현재 팀 없음 | `error: "unauthorized"` |
| 404 | 활성 플레이어 없음 | `error: "member_not_found"` |
| 409 | 현재 레벨과 `levelName` 불일치 | `error: "level_state_mismatch"` |
| 409 | 대기 중인 이벤트 없음 | `error: "level_event_not_pending"` |
| 500 | 조회·전송·상태 저장 실패 | `레벨업 알림을 발송하지 못했습니다.` (+ `requestId`) |

- 관련 테이블·RPC: consume_rate_limit (RPC), agent_team_webhooks, players, level_up_notification_events

## 8. 보안 보고

### POST /api/csp-report — CSP 위반 보고 수집

- 인증: 공개
- 레이트리밋: IP별 30회/60초, 인메모리 카운터(인스턴스별)
- 설명: 브라우저의 CSP 위반 보고에서 지시어·URL(쿼리·해시 제거)·줄 번호 등 일부 필드만 골라 서버 로그에 남깁니다. DB 에는 쓰지 않습니다.

| Body | 필수 | 타입 | 의미 |
| --- | --- | --- | --- |
| csp-report | 예 | object | 위반 보고. `effective-directive`, `violated-directive`, `blocked-uri`, `document-uri`, `source-file`, `line-number`, `disposition` 만 읽음. 본문 최대 8KB |

- 성공 응답: `204` 본문 없음
- 오류:

| HTTP | 조건 | message |
| --- | --- | --- |
| 400 | JSON 파싱 실패 또는 `csp-report` 가 객체가 아님 | 본문 없음 |
| 413 | `content-length` 또는 본문 길이가 8KB 초과 | 본문 없음 |

- 관련 테이블·RPC: 없음
