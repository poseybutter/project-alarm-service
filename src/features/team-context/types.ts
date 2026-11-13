export type ModuleKey =
    | "tasks"
    | "report"
    | "gamification"
    | "agent"
    | "manage"
    | "accessibility"
    | "setting_info"
    | "credentials";

export const ALL_MODULES: ModuleKey[] = [
    "tasks",
    "report",
    "gamification",
    "agent",
    "manage",
    "accessibility",
    "setting_info",
    "credentials",
];

/** 조직 단위 등급 (db/V29 organization_admins, db/V89 app_masters) — 화면은 보기 전용, 지정·해제는 SQL 로만 */
export type OrgGrade = "app_master" | "organization_admin";

export const ORG_GRADE_LABELS: Record<OrgGrade, string> = {
    app_master: "앱 마스터",
    organization_admin: "조직 관리자",
};

export type TeamContextOption = {
    id: string;
    name: string;
    role: "admin" | "member" | "viewer";
    isDefault: boolean;
};

export type TeamMemberOption = {
    id: number | null;
    name: string;
    /** 팀 역할 — 뷰어는 업무를 쓰지 않으므로 공수 집계 화면에서 뺀다 (없으면 구성원으로 본다) */
    role?: "admin" | "member" | "viewer";
};

export type TeamContextResponse = {
    teamId: string;
    teams: TeamContextOption[];
    members: string[];
    memberOptions: TeamMemberOption[];
    member: string;
    playerId: number | null;
    avatarUrl: string | null;
    role: "admin" | "member" | "viewer" | "guest";
    modules: ModuleKey[];
    /** 앱 마스터 (db/V89) — 팀에서 꺼진 모듈도 열린다 */
    isAppMaster: boolean;
    /** 조직 단위 등급 — 앱 마스터 > 조직 관리자, 둘 다 아니면 null (표시·콘솔 링크용) */
    orgGrade: OrgGrade | null;
    /** 팀에서는 꺼졌지만 앱 마스터라서 열린 모듈 (화면에 "마스터 전용" 표시) */
    masterOnlyModules: ModuleKey[];
    /** 팀 주간 리포트 기간 시작·끝 요일 (0=일 … 6=토, db/V88) */
    reportStartDow: number;
    reportEndDow: number;
};
