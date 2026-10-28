/**
 * 구성원 소속 변경 규칙 — 레거시(players)·정규화(team_memberships) 경로 공통.
 * 권한 상승(보유하지 않은 권한 부여)은 assertCanAssignRole 이 따로 막는다.
 */

type MembershipRole = "admin" | "member" | "viewer";

export const SELF_SUSPEND_MESSAGE = "본인 소속은 직접 정지할 수 없습니다.";
export const LAST_ADMIN_MESSAGE =
  "팀의 마지막 관리자는 강등하거나 정지할 수 없습니다. 다른 관리자를 먼저 지정해 주세요.";

/** 이 변경으로 팀 관리자(role='admin') 자격을 잃는지 */
export function losesTeamAdmin(input: {
  currentRole: string | null;
  nextRole: MembershipRole | null;
  nextStatus?: "active" | "suspended";
}) {
  if (input.currentRole !== "admin") return false;
  return (
    (input.nextRole !== null && input.nextRole !== "admin") ||
    input.nextStatus === "suspended"
  );
}

export const SELF_ACCOUNT_SUSPEND_MESSAGE = "본인 계정은 직접 정지할 수 없습니다.";

/** 계정 정지 본인 위반 메시지. 복구는 본인이어도 막지 않는다. */
export function selfAccountChangeViolation(input: { isSelf: boolean; suspend: boolean }) {
  if (input.isSelf && input.suspend) return SELF_ACCOUNT_SUSPEND_MESSAGE;
  return null;
}

/** 본인 변경 위반 메시지. 강등 등 그 밖의 본인 역할 변경은 허용한다. */
export function selfChangeViolation(input: {
  isSelf: boolean;
  nextStatus?: "active" | "suspended";
}) {
  if (input.isSelf && input.nextStatus === "suspended") return SELF_SUSPEND_MESSAGE;
  return null;
}