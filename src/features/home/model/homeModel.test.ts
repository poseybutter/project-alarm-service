import { describe, it, expect } from "vitest";
import type { Season, Task } from "@/shared/types";
import { rankName } from "@/features/gamification/content/ranks";
import { activityLevel, buildWeekGrid } from "@/shared/utils/activityGrid";
import { daysUntil, ddayLabel, summarizeTask, taskContentLines, taskDue } from "@/features/tasks/model/taskSummary";
import { buildHomeFixture } from "../dev/homeFixture";
import { buildHomeViewModel } from "./homeViewModel";
import { buildSeasonBanner, buildSeasonStanding } from "./seasonBanner";
import { lastWeekRange, pickWeeklyMvp, weekStartOf } from "./weeklyMvp";

/** 홈 화면 모델 — 시간·데이터를 넣어 화면 값을 확인한다 */

const TODAY = "2026-12-23"; // 수요일

describe("rankName", () => {
    it("레벨 번호를 새 랭크 이름으로, 범위 밖은 끝 값으로", () => {
        expect(rankName(1)).toBe("뉴비");
        expect(rankName(4)).toBe("에이스");
        expect(rankName(0)).toBe("뉴비");
        expect(rankName(99)).toBe("마스터");
    });
});

describe("activityGrid", () => {
    it("오늘이 든 주 월요일 기준 16주 × 평일, 첫 열과 달이 바뀌는 열에만 달 이름", () => {
        const { grid, monthLabels, from, to } = buildWeekGrid(TODAY);
        expect(grid).toHaveLength(5);
        expect(grid[0]).toHaveLength(16);
        expect(grid[0][15]).toBe("2026-12-21");
        expect(to).toBe("2026-12-25");
        expect(from).toBe(grid[0][0]);
        expect(monthLabels[0]).not.toBe("");
        expect(monthLabels.filter(Boolean).length).toBeLessThanOrEqual(5);
    });

    it("활동 수 단계", () => {
        expect([0, 1, 2, 3, 5, 6].map(activityLevel)).toEqual([0, 1, 1, 2, 2, 3]);
    });
});

describe("taskSummary", () => {
    it("D-day 와 마감 강조", () => {
        expect(daysUntil(TODAY, "2026-12-25")).toBe(2);
        expect([ddayLabel(2), ddayLabel(0), ddayLabel(-3)]).toEqual(["D-2", "D-day", "D+3"]);
        expect(taskDue({ start_date: "2026-12-01", end_date: "2026-12-25" }, TODAY)).toEqual({
            kind: "range",
            text: "12/01 ~ 12/25 · D-2",
            daysLeft: 2,
            alert: true,
        });
        expect(taskDue({ start_date: null, end_date: "2027-01-30" }, TODAY)).toMatchObject({ kind: "deadline", alert: false });
        expect(taskDue({ start_date: null, end_date: null }, TODAY)).toEqual({ kind: "none" });
    });

    it("업무 내용은 항목형 우선, 빈 항목은 빼고, 없으면 본문 줄", () => {
        expect(
            taskContentLines({
                content: "무시",
                content_items: [
                    { text: "A", workload: 0, status: "완료" },
                    { text: " ", workload: 0 },
                ],
            }),
        ).toEqual([{ text: "A", status: "완료", done: true }]);
        expect(taskContentLines({ content: "가\n\n 나 ", content_items: [] }).map((l) => l.text)).toEqual(["가", "나"]);
    });

    it("긴급·별표·공수", () => {
        const summary = summarizeTask({ id: 1, proj: "P", status: "진행중", priority: "긴급", is_starred: true, workload: 90 } as Task, TODAY);
        expect(summary).toMatchObject({ title: "P", urgent: true, starred: true, workload: "1시간 30분" });
    });
});

describe("seasonBanner", () => {
    const season = (fields: Partial<Season>): Season =>
        ({ id: 1, team_id: "t", label: "겨울", sub_label: null, status: "active", mvp_member: null, created_at: "", ...fields }) as Season;
    const standing = buildSeasonStanding(
        [
            { name: "A", exp: 900 },
            { name: "B", exp: 700 },
        ],
        "B",
    );

    it("순위와 1위 차이", () => {
        expect(standing).toEqual({ leaderName: "A", myRank: 2, gapToLeader: 200 });
        expect(buildSeasonStanding([], "B")).toEqual({ leaderName: null, myRank: null, gapToLeader: null });
    });

    it("시작 전은 없음, 14일까지 시작, 3일 남으면 막판, 그 외 진행", () => {
        expect(buildSeasonBanner(season({ range_start: "2026-12-30", range_end: "2027-02-01" }), standing, TODAY)).toBeNull();
        expect(buildSeasonBanner(season({ range_start: "2026-12-20", range_end: "2027-02-01" }), standing, TODAY)?.phase).toBe("opening");
        expect(buildSeasonBanner(season({ range_start: "2026-10-01", range_end: "2026-12-25" }), standing, TODAY)).toMatchObject({ phase: "final", daysLeft: 2 });
        expect(buildSeasonBanner(season({ range_start: "2026-10-01", range_end: "2027-01-10" }), standing, TODAY)?.phase).toBe("running");
    });

    it("종료 뒤 14일까지 MVP, 그 뒤는 최종 결과", () => {
        expect(buildSeasonBanner(season({ status: "ended", range_start: "2026-10-01", range_end: "2026-12-20", mvp_member: "M" }), standing, TODAY)).toMatchObject({ phase: "ended", mvpName: "M" });
        expect(buildSeasonBanner(season({ status: "ended", range_start: "2026-08-01", range_end: "2026-11-01" }), standing, TODAY)).toMatchObject({ phase: "ended", mvpName: null });
        expect(buildSeasonBanner(null, standing, TODAY)).toBeNull();
    });
});

describe("weeklyMvp", () => {
    it("주 시작일과 지난주 범위 (일요일 시작)", () => {
        expect(weekStartOf(TODAY, 0)).toBe("2026-12-20");
        expect(lastWeekRange(TODAY, 0)).toEqual({ thisWeekStart: "2026-12-20", from: "2026-12-13", to: "2026-12-19" });
    });

    it("EXP + 완료 업무 × 50, 동점은 EXP, 활성 구성원만", () => {
        const players = [
            { name: "A", weekExp: 100 },
            { name: "B", weekExp: 50 },
            { name: "C", weekExp: 999 },
        ];
        expect(pickWeeklyMvp(players, ["B", null], ["A", "B"])).toEqual({ name: "A", weekExp: 100, taskCount: 0 });
        expect(pickWeeklyMvp(players, ["B", "B"], ["A", "B"])).toEqual({ name: "B", weekExp: 50, taskCount: 2 });
        expect(pickWeeklyMvp([], [], [])).toBeNull();
    });
});

describe("buildHomeViewModel", () => {
    const source = buildHomeFixture(TODAY);

    it("회원 화면 — 캐릭터·활동·내 업무(완료 제외)·시즌", () => {
        const view = buildHomeViewModel({ ...source, myTasks: [...source.myTasks, { ...source.myTasks[0], id: 9, status: "완료" }] });
        expect(view.mode).toBe("member");
        expect(view.character).toMatchObject({ state: "ready", value: { rank: "에이스", level: 4, attended: false } });
        expect(view.canAttend).toBe(true);
        expect(view.activity?.rows).toHaveLength(5);
        expect(view.myTasks?.items.map((t) => t.id)).toEqual([1, 2, 3]);
        expect(view.season?.phase).toBe("running");
        // 견본 player: 연속 출석 12일, 레벨 4 → 꾸준러·주간 챔피언만 달성
        expect(view.achievements?.items.filter((i) => i.earned).map((i) => i.id)).toEqual(["streak3", "streak7"]);
        expect(view.achievements?.total).toBeGreaterThan(view.achievements!.earned);
        expect(view.missions).toMatchObject({ state: "ready", busy: false, readOnly: false, items: [{ id: 11, reward: 10 }, { id: 12 }, { id: 13 }] });
        // 조회 실패는 빈 목록이 아니라 오류 상태로
        expect(buildHomeViewModel({ ...source, myQuests: [], questsState: "error" }).missions).toMatchObject({ state: "error", items: [] });
        expect(view.guest).toBeNull();
    });

    it("게이미피케이션이 꺼지면 캐릭터·활동·시즌이 없고, 업무가 꺼지면 내 업무가 없다", () => {
        expect(buildHomeViewModel({ ...source, modules: { gamification: false, tasks: true } })).toMatchObject({
            character: null,
            activity: null,
            season: null,
            canAttend: false,
            achievements: null,
            missions: null,
        });
        expect(buildHomeViewModel({ ...source, modules: { gamification: true, tasks: false } }).myTasks).toBeNull();
    });

    it("player 가 없으면 설정 안내, 쓰기 권한이 없으면 출석·수정 불가", () => {
        expect(buildHomeViewModel({ ...source, player: null })).toMatchObject({ character: { state: "notConfigured" }, canAttend: false, activity: null });
        expect(buildHomeViewModel({ ...source, canWrite: false })).toMatchObject({ canAttend: false, myTasks: { readOnly: true } });
    });

    it("게스트 화면 — 팀원별 현황과 마감 임박(가까운 순)", () => {
        const view = buildHomeViewModel(buildHomeFixture(TODAY, "guest"));
        expect(view.mode).toBe("guest");
        expect(view.character).toBeNull();
        expect(view.guest?.members.map((m) => m.name)).toEqual(["지우", "도윤", "서연", "하준"]);
        expect(view.guest?.urgent.map((u) => u.dday)).toEqual(["D-1", "D-2", "D-6"]);
    });
});
