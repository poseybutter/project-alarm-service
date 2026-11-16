# 아침 알림 에이전트

> 버전 : v0.1.1\
> 수정일 : 2026.11.02

구성원에게 평일 아침 개인 Google Chat 브리핑을 보낸다. 라우트별 인증·응답은 [API 명세서](api/API-명세서.md), 테이블은 [DB 설계](erd/도메인-및-DB-설계.md)를 본다.

## 1. 코드 위치

| 역할 | 위치 |
| --- | --- |
| 크론 발송 | `src/app/api/agents/notifications/morning/route.ts` |
| 브리핑 구성 | `src/features/agents/server/notificationAgent.ts` |
| 접근성 리마인더 제안 | `src/features/agents/server/accessibilityReminderAgent.ts` |
| 화면 | `src/app/agents/page.tsx` (`agent` 모듈) |
| 외부 연동 | `src/infrastructure/google-chat`, `src/infrastructure/google-calendar` |

## 2. 발송 규칙

| 항목 | 동작 |
| --- | --- |
| 실행 | `vercel.json` 크론. 평일 08:30 KST 하루 1회 |
| 공휴일 | `date.nager.at` 으로 확인해 건너뛴다. 응답이 실패 상태면 영업일로 본다. |
| 대상 | 활성 팀의 활성 구성원 중 `morning_enabled` 이고 개인 웹훅이 있는 사람. 설정 행이 없으면 08:30·활성으로 본다. |
| 시각 판정 | 현재 KST 시각이 `morning_send_time` 이상일 때 보낸다. |
| 승인 | 없다. 구성원별로 바로 보낸다. |
| 중복 방지 | `morning-briefing:<email>:<날짜>` 키로 24시간 이력을 보고, 발송 전 `agent_notification_deliveries` 행을 먼저 넣어 선점한다. |
| 발송 실패 | 확실한 실패는 선점을 풀어 재시도할 수 있게 한다. 타임아웃은 선점을 유지한다. |
| 기록 | `agent_suggestions` 에 저장하고 발송 후 `applied` 로 바꾼다. |
| 강제 발송 | `?force=1` 은 영업일·시각·중복 확인을 건너뛴다. |

## 3. 브리핑 내용

표시할 항목이 없는 구성원은 보내지 않는다(`empty_briefing`).

| 섹션 | 포함 조건 |
| --- | --- |
| 오늘 일정 | 개인·팀 캘린더 일정 중 오늘(KST)과 겹치는 것. 같은 Google 일정 ID 는 한 번만 넣는다. |
| 접근성 인증 | 담당 항목 중 `end_date` 가 D-45 이내이거나 지난 것(상태 무관). 종료일이 없으면 `is_new` 항목만 넣는다. |
| 마감 임박 업무 | 미완료 업무 중 D-3 이내이거나 기한이 지난 것. `is_plan` 업무는 기한과 무관하게 넣는다. |
| 오늘의 퀘스트 | 업무에 연결되지 않은 미완료 퀘스트 |

캘린더 동기화에 실패하면 일정 없이 나머지 내용으로 보낸다.

## 4. 화면과 권한

`/agents` 에서 제공한다. 발송 시각·켜기/끄기 입력은 없고 08:30 을 표시만 한다.

| 기능 | 사용자 |
| --- | --- |
| Google Calendar 연결 (앱 내 OAuth) | 구성원 |
| 내 브리핑 미리보기·다시 만들기·항목 수정/제외 | 구성원 |
| 테스트 발송 | 구성원 |
| 개인 웹훅 등록 | 구성원 |
| 팀원 웹훅 관리 | 조회 `integrations.read`, 변경 `integrations.manage` |
| 팀 대화방 웹훅 관리 | 조회 `integrations.read`, 변경 `integrations.manage` |
| 팀·구성원 캘린더 ID 관리 | 조회 `integrations.read`, 변경 `integrations.manage` |

웹훅과 캘린더 토큰은 암호화해 저장한다.

## 5. 제안 검토 API

`agent_suggestions` 를 쓰는 검토 흐름은 API 만 있고 `/agents` 화면에서 호출하지 않는다.

| 순서 | API | 동작 |
| --- | --- | --- |
| 1 | `POST /api/agents/notifications` | 브리핑과 `accessibility_reminder` 제안 생성 |
| 2 | `PATCH /api/agents/suggestions/{id}` | `approved` 로 변경 |
| 3 | `POST /api/agents/notifications/send` | 승인된 제안 발송 |

`accessibility_reminder` 는 `inspection_status` 가 `신청필요` 이고 `end_date` 가 D-45 이내이거나 지난 항목에 만든다.

## 6. 주의할 동작

| 동작 | 근거 |
| --- | --- |
| 크론이 08:30 에 한 번만 돌아서 `morning_send_time` 이 그보다 늦은 구성원은 `not_due` 로 빠진다. | `isDueNow`, `vercel.json` |
| 크론은 당일 브리핑을 새로 만들어 보내므로 미리보기의 항목 수정·제외가 반영되지 않는다. | `processTeam` 의 `upsert` |
| 크론은 `team_modules` 를 보지 않아 `agent` 모듈을 끈 팀에도 보낸다. | `handleMorningBriefings` |
| `/agents` 의 관리 메뉴는 `role === "admin"` 일 때만 보인다. 권한이 있는 커스텀 역할에는 보이지 않는다. | `src/app/agents/page.tsx` |

## 7. 구현되지 않은 항목

| 항목 | 현재 상태 |
| --- | --- |
| `task_quality`, `workload_balance` 제안 | 타입만 있고 생성 코드가 없다. |
| `weekly_briefing` 제안 | DB CHECK 값만 있다. |
| `agent_personal_reminders` | 읽기·쓰기 코드가 없다. 브리핑 입력 `personalReminders` 를 넘기는 호출부도 없다. |
| `calendar_reminder_minutes`, `calendar_reminder_enabled` | 코드에서 쓰지 않는다. |
