# 점수 쓰기는 SECURITY DEFINER RPC 로만

> 버전 : v0.1.1\
> 수정일 : 2026.11.02

## 상태

적용 중 — 운영 `attendance` 에 쓰기 정책이 없다. 이를 우회하던 레거시 정책 `authenticated can all` 은 `db/V74_remove_legacy_open_policies.sql`(운영 적용됨, 파일은 아직 main 에 없음)로 지웠다.

## 맥락

일반 업무 데이터는 클라이언트가 Supabase 를 직접 조회·수정한다 (RLS 전제). EXP·레벨·출석까지 직접 쓰면 변조가 가능하고, 적립 규칙(중복 출석 방지, 완료 보상 계산)이 클라이언트 코드에 흩어진다.

## 결정

- **사용자(JWT) 컨텍스트**의 점수(EXP·레벨·출석) 쓰기는 DB `SECURITY DEFINER` RPC(`attendance_check`, `set_quest_done`, `set_task_status`)가 단일 출처다. 클라이언트는 `src/features/gamification/maple.ts` 의 `rpcAttendanceCheck`·`rpcSetQuestDone`·`rpcSetTaskStatus` 로 호출한다.
- 클라이언트의 직접 쓰기는 DB 에서 차단한다.
  - `players` 점수 컬럼 UPDATE: `players_guard_score_columns` 트리거 (V55)
  - `tasks`·`quests` 상태 변경: `guard_direct_status_change_fn` 트리거 (V63)
  - `attendance`: 쓰기 정책 없음
- 신뢰 컨텍스트는 예외로 직접 쓰기를 허용한다: `service_role`(서버 API — `/api/players/reset-exp`, `/api/seasons/close`), JWT 없는 컨텍스트(크론·마이그레이션·SQL 에디터), `app.score_write_bypass` GUC 가 켜진 RPC 내부 경로.
- 적립·레벨업 규칙은 RPC(DB) 안에서만 계산한다. 관련 마이그레이션: `db/V12_score_logic_server.sql`, `db/V55_score_rpc_hardening.sql`, `db/V68_membership_identity_basis.sql`.

## 결과

- 점수 변조가 DB 경계에서 차단되고, 규칙이 한 곳에 모인다.
- `players` 가드는 UPDATE 만 본다. 본인 pending 행 INSERT 정책(`players insertable by self as pending`)은 점수 컬럼 값을 제한하지 않는다.
- `maple.ts` 의 `calcLevel`·`EXP_REWARDS` 는 표시와 시즌 기록용 사본이며 적립에 쓰지 않는다.
- 클라이언트는 RPC 반환값(적립 여부·레벨업)을 표시하고, 레벨업이면 `sendLevelUpMessage` 를 호출한다.
- 규칙 변경 시 DB 마이그레이션이 필요하다 (배포 절차가 코드보다 무거움을 감수).
