# 세팅 정보·계정 비밀번호 열람은 팀 설정과 무관하게 TOTP 필수

> 버전 : v0.1.1\
> 수정일 : 2026.11.02

## 상태

적용 중 — `db/V73_setting_info_totp_hardening.sql`

## 맥락

세팅 정보(접속 정보·관리자 ID/PW·개발 환경)는 `teams.totp_required` 가 켜진 팀에서만 TOTP 를 요구했다.

- 설정이 꺼진 팀은 로그인만으로 관리자 비밀번호까지 열람할 수 있었다.
- 화면이 팀 설정을 받기 전에 값을 먼저 조회해, TOTP 필수 팀에서 "필드 정보를 불러오지 못했습니다: TOTP verification required" 오류가 보였다.
- 팀원 비밀번호 열람(`member-credentials/reveal`)은 이미 팀 설정과 무관하게 TOTP 를 요구했다.

## 결정

- **조회**: 값(`project-fields/values` GET)·변경 이력(`project-fields/history`)·secret 열람(`project-fields/secrets/reveal`)은 **항상** TOTP verify 토큰을 서버에서 검증한다. 값·이력은 `enforceTotp`(헤더 `x-totp-token`), secret 열람은 본문 `totpToken` 을 `validateVerifyToken` 으로 검증한다.
- **쓰기**: 값 저장(`values PUT`)·필드 정의 수정/순서 변경(`definitions PATCH`)·삭제(`definitions DELETE`, 값·이력 cascade)도 `enforceTotp` 를 거친다. `definitions POST` 는 빈 정의만 만들고 기본 필드 자동 생성에 쓰이므로 대상이 아니다.
- **OTP 등록**: `totp/setup`·`totp/verify-setup` 은 최근 10분 안에 실제로 로그인한 세션(검증된 JWT 의 `amr` timestamp, `hasRecentSignIn`)에서만 허용한다. 등록 전 계정은 세션 쿠키만 탈취해도 공격자가 자기 OTP 를 먼저 등록할 수 있기 때문이다. 토큰 갱신으로는 `amr` 이 바뀌지 않는다 (운영 토큰 실측 미확인).
- **직접 접근 차단**: 서버 API 를 거치지 않으면 TOTP 검사를 건너뛸 수 있어, `project_field_values`·`project_field_history`·`project_field_audit_logs` 는 브라우저에서 읽지 못한다. `project_field_definitions` 는 직접 SELECT 만 허용한다.
- **프로젝트 삭제**: 세팅 값까지 cascade 로 지우므로 `/api/projects` DELETE(`enforceTotp`)로만 한다. 브라우저의 직접 DELETE 권한은 없다.
- **고정 필드 이력**: PM·개발자 등의 변경 이력은 화면이 보내지 않고 `projects` UPDATE 트리거(`projects_fixed_field_history`)가 기록한다. 변경자는 JWT email 이다.
- **잠금**: `totp/verify` 에서 코드를 5회 연속 틀릴 때마다 잠금 시간이 15분부터 두 배로 늘어난다 (최대 24시간). 성공하면 초기화된다.
- **팀원 계정**: 비밀번호 열람은 지금처럼 항상 TOTP 를 요구한다. 목록(팀원·항목 이름·메모)은 대상이 아니다.
- **커스텀 필드**: 값이 같은 API 로 오므로 TOTP 인증 전에는 기본 정보 탭에서도 보이지 않는다.
- **팀별 설정 제거**: TOTP 켜기/끄기 토글과 `/api/totp/admin` 은 제거한다. 코드는 `teams.totp_required` 를 읽지 않으며, 운영 컬럼은 이후 마이그레이션으로 정리한다.

## 결과

- 팀 설정 실수로 비밀번호가 노출되는 경로가 없어진다.
- 화면이 팀 설정을 기다리지 않아 토큰 없는 조회 오류가 사라지고, 요청마다 팀 설정 조회 1회가 줄어든다.
- TOTP 미등록 구성원은 세팅 정보를 처음 열 때 등록부터 해야 하고, 로그인한 지 10분이 지났으면 다시 로그인해야 한다.
- 기본 정보 탭에서 커스텀 필드 값을 고치거나 지울 때도 OTP 인증을 거친다.

## 다시 볼 조건

- `teams.totp_required` 컬럼을 제거할 때 (이 문서의 결정은 그대로 유지).
