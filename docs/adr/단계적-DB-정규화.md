# players 호환을 유지하는 단계적 DB 정규화

> 버전 : v0.1.1\
> 수정일 : 2026.11.02

## 상태

진행 중 — 레거시 컬럼 제거 전 단계다. `db/` 에 `players` 컬럼을 지우는 마이그레이션이 없고, 운영 `players` 에 `email`·`role`·`status` 가 남아 있다.

## 맥락

초기 `players` 테이블은 사용자·팀 소속·점수를 모두 담았다. 멀티 팀 멤버십에는 `profiles`(사용자) / `team_memberships`(소속·역할) / `access_requests`(가입 신청) 분리가 필요하지만, 업무·리포트 조회가 `players`에 의존해 일괄 교체는 위험하다.

## 결정

- 정규 테이블을 추가하고 호환 트리거로 `players`와 양방향 동기화한다.
  - `players` → 정규: `players_sync_normalized_identity`(V31), `players_sync_zz_membership_role`(V32, V63)
  - 정규 → `players`: `team_memberships_sync_legacy_player`(V43). 기본 소속(`is_default`)만 반영한다.
- 호환 단계에서는 **legacy `players` 갱신을 권위(authoritative)로 취급**하고, 정규 테이블 기록 실패는 로그만 남긴다. 이 처리가 남은 곳은 가입 심사 기록(`adminRepository` 의 `annotateNormalizedAccessReview`)이다.
- 업무·리포트 조회가 정규 테이블 기준으로 안정화된 뒤 레거시 컬럼을 순서대로 제거한다.

## 결과

- 멀티 팀 멤버십(PR #49)을 기존 화면을 깨지 않고 도입했다.
- 과도기 동안 두 스키마를 모두 이해해야 하고, 동기화 트리거 유지비가 든다.
- 제거 순서는 `db/` 마이그레이션 파일로 추적한다.
