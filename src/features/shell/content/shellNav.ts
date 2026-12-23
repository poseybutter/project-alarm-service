import type { ModuleKey } from "@/features/team-context/types";

/**
 * 공통 틀(도크·계정 메뉴) 메뉴 정의와 문구 — 메뉴를 더하거나 바꿀 때는 여기만 고친다.
 * 기준: 디자인 시안의 하단 도크 「주 메뉴」.
 */

export type ShellNavItem = {
    key: string;
    href: string;
    icon: string;
    label: string;
    /** 이 모듈이 꺼진 팀에서는 숨긴다. null 이면 항상 */
    module: ModuleKey | null;
};

/** 도크 링크 (프로필은 계정 메뉴 버튼으로 따로 둔다) */
export const SHELL_NAV: readonly ShellNavItem[] = [
    { key: "home", href: "/home", icon: "🏠", label: "홈", module: null },
    { key: "tasks", href: "/tasks", icon: "📋", label: "업무", module: "tasks" },
    { key: "report", href: "/report", icon: "✏️", label: "리포트", module: "report" },
    { key: "manage", href: "/manage", icon: "🗂️", label: "관리", module: "manage" },
];

/** 계정 메뉴 항목 — 조건은 shellModel.accountMenuItems 가 판정한다 */
export const SHELL_ACCOUNT = {
    trigger: { key: "profile", href: "/profile", icon: "🍄", label: "프로필" },
    items: {
        profile: { href: "/profile", icon: "🍄", label: "프로필 보기" },
        agents: { href: "/agents", icon: "🤖", label: "알림 에이전트" },
        admin: { href: "/admin", icon: "🛡️", label: "관리자 콘솔" },
        logout: { icon: "🚪", label: "로그아웃" },
    },
} as const;

/** 틀을 숨기는 경로 — 로그인·관리자 콘솔·외부 임베드·퀘스트 미니창(패널만 보이는 별도 창) */
export const SHELL_HIDDEN_PATHS = {
    exact: ["/login", "/quest-window"],
    prefix: ["/admin", "/embed/"],
} as const;

export const SHELL_COPY = {
    dockLabel: "주 메뉴",
    accountLabel: (name: string) => `${name} 계정 메뉴`,
    notifications: { icon: "🔔", label: "알림" },
    streak: { icon: "🔥", aria: (days: number) => `연속 출석 ${days}일`, value: (days: number) => `${days}일` },
    missions: { icon: "📜", aria: (n: number) => `남은 미션 ${n}개`, href: "/home" },
    level: (level: number) => `LV${level}`,
    levelAria: (level: number) => `레벨 ${level}`,
    exp: (progress: number) => `EXP ${progress}%`,
    expAria: (rank: string, progress: number) => `${rank} 랭크 진행률 ${progress}%`,
} as const;
