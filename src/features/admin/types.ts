export type AdminRole = "admin" | "member" | "viewer" | "guest";
export type MemberStatus = "active" | "pending" | "suspended" | "rejected";
export type AdminScopeKind = "organization" | "team";
export type AdminPermission =
  | "admin.read"
  | "requests.review"
  | "members.read"
  | "members.manage"
  | "teams.read"
  | "teams.manage"
  | "roles.read"
  | "roles.manage"
  | "audit.read"
  | "integrations.read"
  | "integrations.manage";

export type AdminScope = {
  kind: AdminScopeKind;
  teamId: string | null;
  label: string;
  permissions: AdminPermission[];
};

import type { OrgGrade } from "@/features/team-context/types";

// 조직 단위 등급은 앱 화면(team-context)과 함께 쓴다
export type { OrgGrade } from "@/features/team-context/types";
export { ORG_GRADE_LABELS } from "@/features/team-context/types";

export type AdminIdentity = {
  email: string;
  name: string;
  avatarUrl: string | null;
  isOrganizationAdmin: boolean;
  /** 앱 마스터 (db/V89) — 항상 조직 관리자이기도 하다 */
  isAppMaster: boolean;
};

export type TeamModuleKey =
  | "tasks"
  | "report"
  | "gamification"
  | "agent"
  | "manage"
  | "accessibility"
  | "setting_info"
  | "credentials";

export const TEAM_MODULE_LABELS: Record<TeamModuleKey, string> = {
  tasks: "업무 관리",
  report: "브리핑·리포트",
  gamification: "퀘스트",
  agent: "알림 에이전트",
  manage: "프로젝트 관리",
  // 접근성 탭은 관리 화면 안에 있어 "프로젝트 관리"가 켜져 있어야 보인다
  accessibility: "접근성 관리",
  // 세팅 정보는 프로젝트 상세 안, 계정 정보는 관리 화면 탭 — "프로젝트 관리"가 켜져 있어야 보인다
  setting_info: "세팅 정보",
  credentials: "계정 정보",
};

export const ALL_TEAM_MODULES: TeamModuleKey[] = [
  "tasks",
  "report",
  "gamification",
  "agent",
  "manage",
  "accessibility",
  "setting_info",
  "credentials",
];

export type AdminTeam = {
  id: string;
  name: string;
  description: string | null;
  status: "active" | "archived";
  /** 주간 리포트 기간 시작·끝 요일 (0=일 … 6=토, db/V88) */
  reportStartDow: number;
  reportEndDow: number;
  memberCount: number;
  adminCount: number;
  projectCount: number;
  taskCount: number;
  modules: TeamModuleKey[];
};

export type AdminMember = {
  id: number;
  membershipId: string | null;
  isDefault: boolean;
  name: string;
  email: string;
  avatarUrl: string | null;
  teamId: string | null;
  teamName: string;
  role: AdminRole;
  status: MemberStatus;
  level: number | null;
  exp: number | null;
  roleId: string | null;
  roleKey: string;
  roleName: string;
  sortOrder: number;
  /** 사람 단위 계정 상태 (profiles.account_status) — 소속 상태(status)와 별개 */
  accountStatus: "active" | "pending" | "suspended" | "rejected";
  /** 조직 관리자가 직접 건 계정 정지인지 (V70). false 인 suspended 는 소속 정지로 계산된 값 */
  accountSuspended: boolean;
  /** 조직 단위 등급 — 조직 관리자 이상이 조회할 때만 채운다 (그 밖에는 null) */
  orgGrade: OrgGrade | null;
  /** 마지막 로그인 시각 (ISO, db/V90) — 앱 마스터가 조회할 때만 채운다 */
  lastSignInAt: string | null;
  /** 마지막 접속(세션 토큰 갱신) 시각 (ISO, db/V90) — 앱 마스터가 조회할 때만 채운다 */
  lastActiveAt: string | null;
};

export type AdminPermissionDefinition = {
  key: AdminPermission;
  name: string;
  description: string | null;
  category: string;
  riskLevel: "normal" | "sensitive" | "critical";
};

export type AdminRoleDefinition = {
  id: string;
  teamId: string | null;
  teamName: string;
  key: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  status: "active" | "archived";
  permissions: AdminPermission[];
  memberCount: number;
};

export type AdminRoleCatalog = {
  schemaReady: boolean;
  permissions: AdminPermissionDefinition[];
  roles: AdminRoleDefinition[];
};

export type AccessRequest = AdminMember & {
  requestedAt: string | null;
};

export type AdminActivity = {
  id: string;
  action: string;
  actorEmail: string;
  targetLabel: string;
  createdAt: string;
};

export type AdminDashboard = {
  generatedAt: string;
  totals: {
    members: number;
    pendingRequests: number;
    suspendedMembers: number;
    activeProjects: number;
    openTasks: number;
  };
  teams: AdminTeam[];
  recentActivity: AdminActivity[];
};

export type AdminBootstrap = {
  identity: AdminIdentity;
  scopes: AdminScope[];
  currentScope: AdminScope;
};

export type ApiFailure = {
  message: string;
  requestId?: string;
};
