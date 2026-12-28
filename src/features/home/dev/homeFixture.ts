import type { Player, Project, Quest, Season, Task } from "@/shared/types";
import type { HomeSource } from "../model/homeViewModel";

/**
 * 홈 견본 데이터 — /dev/arcade/home 에서만 쓴다. 운영 DB 를 읽거나 쓰지 않는다.
 * 날짜는 오늘 기준 상대값이라 언제 열어도 D-day·잔디가 자연스럽다. 내용은 디자인 시안과 같다.
 */

function addDays(ymd: string, days: number) {
    const date = new Date(`${ymd}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

function task(id: number, today: string, fields: Partial<Task> & Pick<Task, "proj">): Task {
    return {
        id,
        member: "지우",
        content: "",
        content_items: [],
        status: "진행중",
        priority: "보통",
        type: "프로젝트",
        issue: null,
        workload: 0,
        start_date: null,
        end_date: null,
        is_starred: false,
        is_plan: false,
        show_on_team_calendar: true,
        created_at: `${today}T00:00:00Z`,
        ...fields,
    } as Task;
}

/** 결정적인 가짜 활동 수 (날짜만으로 정해진다) */
function fakeActivity(date: string) {
    const v = (Number(date.slice(8, 10)) * 7 + Number(date.slice(5, 7)) * 3) % 11;
    return v < 3 ? 0 : v < 6 ? 1 + (v % 2) : v < 9 ? 3 + (v % 3) : 6 + (v % 3);
}

/** 견본 프로젝트 — 수정 창의 프로젝트 검색용 (마지막 것은 보관이라 목록에 안 나온다) */
export const FIXTURE_PROJECTS: Project[] = [
    { id: 1, name: "기관 홈페이지 전면 개편", members: ["지우", "도윤"], member: "지우", is_archived: false },
    { id: 2, name: "입시 안내 페이지 정비", members: ["지우"], member: "지우", is_archived: false },
    { id: 3, name: "연구자 정보 메뉴 신설", members: ["지우", "서연"], member: "서연", is_archived: false },
    { id: 4, name: "학과 소식 게시판", members: ["도윤"], member: "도윤", is_archived: false },
    { id: 5, name: "지난 학기 이벤트", members: ["지우"], member: "지우", is_archived: true },
] as Project[];

/** 견본 팀 — 첫 팀이 기본 */
export const FIXTURE_TEAMS = [
    { id: "fixture-a", name: "우리팀" },
    { id: "fixture-b", name: "옆팀" },
] as const;

export function buildHomeFixture(today: string, variant: "member" | "guest" = "member"): HomeSource {
    const player: Player = {
        id: 1,
        name: "지우",
        exp: 5460,
        month_exp: 840,
        level: 4,
        icons: [],
        attend_last: addDays(today, -1),
        attend_streak: 12,
        avatar_url: null,
        total_done: 0,
        urgent_done: 0,
        on_time_done: 0,
    };
    const myTasks: Task[] = [
        task(1, today, {
            proj: "기관 홈페이지 전면 개편",
            is_starred: true,
            priority: "긴급",
            workload: 750,
            start_date: addDays(today, -21),
            end_date: addDays(today, 2),
            content_items: [
                { text: "메인 시안 확정", workload: 0, status: "완료" },
                { text: "서브 레이아웃 퍼블리싱", workload: 0, status: "진행중" },
                { text: "접근성 점검 결과 반영", workload: 0, status: "대기" },
            ],
        }),
        task(2, today, {
            proj: "입시 안내 페이지 정비",
            type: "유지보수",
            status: "대기",
            workload: 180,
            issue: "모집요강 최종본 대기",
            start_date: addDays(today, -1),
            end_date: addDays(today, 6),
            content_items: [
                { text: "모집요강 PDF 교체", workload: 0 },
                { text: "대표 인트로 수정 및 세팅", workload: 0 },
            ],
        }),
        task(3, today, {
            proj: "연구자 정보 메뉴 신설",
            type: "고도화",
            status: "시작 전",
            content_items: [{ text: "부서원 소개 뷰 페이지", workload: 0, status: "시작 전" }],
        }),
    ];
    const activityCounts: Record<string, number> = {};
    for (let d = 0; d < 16 * 7; d++) {
        const date = addDays(today, -d);
        activityCounts[date] = fakeActivity(date);
    }
    const season: Season = {
        id: 1,
        team_id: "fixture",
        label: "겨울 시즌",
        sub_label: null,
        range_start: addDays(today, -40),
        range_end: addDays(today, 9),
        status: "active",
        mvp_member: null,
        created_at: `${today}T00:00:00Z`,
    };
    const quest = (id: number, content: string, fields: Partial<Quest> = {}): Quest => ({
        id,
        member: "지우",
        player_id: 1,
        proj: null,
        content,
        status: "대기",
        end_date: null,
        created_at: `${today}T00:00:00Z`,
        ...fields,
    });
    const myQuests: Quest[] = [
        quest(11, "메인 시안 피드백 정리", { proj: "기관 홈페이지 전면 개편", end_date: today }),
        quest(12, "오늘 공수 기록하기"),
        quest(13, "모집요강 PDF 받기", { proj: "입시 안내 페이지 정비", end_date: addDays(today, 2) }),
    ];
    const teamMembers = ["지우", "도윤", "서연", "하준"];
    return {
        member: variant === "guest" ? "GUEST" : "지우",
        teamName: "우리팀",
        isGuest: variant === "guest",
        canWrite: variant !== "guest",
        modules: { gamification: true, tasks: true },
        today,
        player: variant === "guest" ? null : player,
        myTasks: variant === "guest" ? [] : myTasks,
        myQuests: variant === "guest" ? [] : myQuests,
        questsState: "ready",
        questBusy: false,
        teamTasks: variant === "guest" ? [...myTasks, task(4, today, { proj: "학과 소식 게시판", member: "도윤", end_date: addDays(today, 1) })] : [],
        teamMembers,
        activityCounts,
        season,
        roster: [
            { name: "지우", exp: 5460 },
            { name: "도윤", exp: 4300 },
            { name: "서연", exp: 3700 },
            { name: "하준", exp: 3000 },
        ],
    };
}
