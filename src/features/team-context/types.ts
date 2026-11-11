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

export type TeamContextOption = {
    id: string;
    name: string;
    role: "admin" | "member" | "viewer";
    isDefault: boolean;
};

export type TeamMemberOption = {
    id: number | null;
    name: string;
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
};
