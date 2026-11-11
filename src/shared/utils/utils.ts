import type { Project } from "@/shared/types";

/** Supabase 행을 Project 타입으로 정규화 (members / 레거시 member 호환) */
export function normalizeProject(row: Record<string, unknown>): Project {
    const raw = row.members;
    const members =
        Array.isArray(raw) && raw.length > 0
            ? raw.filter((x): x is string => typeof x === "string")
            : typeof row.member === "string" && row.member
              ? [row.member]
              : [];
    /* language는 DB에 "PHP, JSP" 형태 문자열로만 저장 — 별도 변환 없이 그대로 사용 */
    const language = (row.language as string) || null;
    return {
        ...row,
        members,
        language,
    } as Project;
}

export function getProjectMembers(p: Project): string[] {
    if (p.members && p.members.length > 0) return p.members;
    if (p.member) return [p.member];
    return [];
}

export function findTeamMemberId(
    members: readonly { id: number | null; name: string }[],
    name: string | null | undefined,
): number | null {
    if (!name) return null;
    return members.find((member) => member.name === name)?.id ?? null;
}

export function findProjectId(
    projects: readonly Pick<Project, "id" | "name">[],
    name: string | null | undefined,
) {
    if (!name) return null;
    return projects.find((project) => project.name === name)?.id ?? null;
}

export function getDiff(dateStr: string | null) {
    if (!dateStr) return null;
    // KST 기준 오늘 날짜로 D-day 계산 (서버/클라이언트 TZ 무관)
    const [y, m, d] = dateStr.split("-").map(Number);
    const target = new Date(y, m - 1, d);
    target.setHours(0, 0, 0, 0);
    const nowMs = Date.now() + 9 * 60 * 60 * 1000; // UTC → KST
    const kstNow = new Date(nowMs);
    const today = new Date(kstNow.getUTCFullYear(), kstNow.getUTCMonth(), kstNow.getUTCDate());
    return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

/** 작성 시점 기준 상대 시간 (방금/몇 분/시간/일 전, 7일 이상은 날짜). 실제 일시는 GitHub에 있음 */
export function timeAgo(iso: string) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    const now = new Date();
    // "일" 단위는 자정 기준 날짜 차이로 계산 (6/8 → 6/10 = 2일 전)
    const startOfDay = (d: Date) => {
        const x = new Date(d);
        x.setHours(0, 0, 0, 0);
        return x.getTime();
    };
    const dayDiff = Math.round(
        (startOfDay(now) - startOfDay(date)) / 86400000,
    );
    if (dayDiff <= 0) {
        // 같은 날(또는 미래/시계 오차): 경과 시간으로 표시
        const sec = Math.floor((now.getTime() - date.getTime()) / 1000);
        if (sec < 60) return "방금 전";
        const min = Math.floor(sec / 60);
        if (min < 60) return `${min}분 전`;
        return `${Math.floor(min / 60)}시간 전`;
    }
    if (dayDiff < 7) return `${dayDiff}일 전`;
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())}`;
}

/**
 * 분 → "2시간 14분". 예: 45 → "45분", 120 → "2시간", 0 → "0분".
 * "일" 단위는 쓰지 않는다 — 8시간·24시간 기준이 섞이지 않도록 모든 화면을 시간·분으로 통일
 */
export function formatMinutes(min: number) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    if (h === 0) return `${m}분`;
    return m === 0 ? `${h}시간` : `${h}시간 ${m}분`;
}

/** 공수 표시 — 0 이면 빈 문자열 (공수 없음), 그 밖은 시간·분 */
export function formatWorkload(min: number) {
    return min ? formatMinutes(min) : "";
}
