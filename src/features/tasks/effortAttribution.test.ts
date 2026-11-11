import { describe, expect, it } from "vitest";
import type { Task } from "@/shared/types";
import { formatDuration, monthBreakdown, monthEffort, spreadMinutes, taskEffortSegments } from "./effortAttribution";

/**
 * 공수 날짜 귀속 — 월 정산 숫자가 이 규칙에서 나온다. 합계가 원래 공수와 어긋나면 안 된다.
 * 2026-11: 11/14·15·21·22·28·29 주말, 공휴일 없음
 */

function task(overrides: Partial<Task> = {}): Task {
    return {
        id: 1, member: "나", type: "프로젝트", proj: "A", content: "작업", content_items: null,
        status: "진행중", progress: 0, workload: 0, start_date: null, end_date: null,
        priority: null, issue: null, created_at: "2026-11-01T00:00:00Z", ...overrides,
    };
}

const sum = (xs: { minutes: number }[]) => xs.reduce((s, x) => s + x.minutes, 0);

describe("spreadMinutes", () => {
    it("근무일에만 균등 배분한다 (주말 제외)", () => {
        // 11/13(금)~11/16(월): 근무일 13·16
        expect(spreadMinutes("2026-11-13", "2026-11-16", 480)).toEqual([
            { date: "2026-11-13", minutes: 240 },
            { date: "2026-11-16", minutes: 240 },
        ]);
    });

    it("공휴일을 뺀다", () => {
        // 10/02(금)~10/06(화): 10/03 토, 10/04 일, 10/05 개천절 대체 → 근무일 02·06
        expect(spreadMinutes("2026-10-02", "2026-10-06", 120).map((d) => d.date)).toEqual(["2026-10-02", "2026-10-06"]);
    });

    it("나누어떨어지지 않으면 앞쪽 날부터 1분씩 더해 합계를 맞춘다", () => {
        const days = spreadMinutes("2026-11-09", "2026-11-11", 100); // 월~수
        expect(days.map((d) => d.minutes)).toEqual([34, 33, 33]);
        expect(sum(days)).toBe(100);
    });

    it("근무일이 없는 기간은 전체 날짜에 나눈다 (주말 작업)", () => {
        expect(spreadMinutes("2026-11-14", "2026-11-15", 120)).toEqual([
            { date: "2026-11-14", minutes: 60 },
            { date: "2026-11-15", minutes: 60 },
        ]);
    });

    it("하루짜리는 주말이어도 그날에 귀속한다", () => {
        expect(spreadMinutes("2026-11-14", "2026-11-14", 30)).toEqual([{ date: "2026-11-14", minutes: 30 }]);
    });
});

describe("taskEffortSegments", () => {
    it("세부 항목 개별 일정을 우선하고, 없는 항목은 업무 일정을 쓴다", () => {
        const segs = taskEffortSegments(task({
            start_date: "2026-11-09", end_date: "2026-11-10",
            content_items: [
                { text: "개별", workload: 60, start_date: "2026-11-12", end_date: null },
                { text: "폴백", workload: 120 },
            ],
        }));
        expect(segs.map((s) => [s.label, s.start, s.end, s.estimated])).toEqual([
            ["개별", "2026-11-12", "2026-11-12", false],
            ["폴백", "2026-11-09", "2026-11-10", true],
        ]);
    });

    it("계획 업무는 공수에서 뺀다", () => {
        expect(taskEffortSegments(task({ is_plan: true, workload: 60, start_date: "2026-11-09" }))).toEqual([]);
    });

    it("시작일이 종료일보다 늦게 입력돼도 기간으로 처리한다", () => {
        const [seg] = taskEffortSegments(task({ start_date: "2026-11-10", end_date: "2026-11-09", workload: 60 }));
        expect([seg.start, seg.end]).toEqual(["2026-11-09", "2026-11-10"]);
    });
});

describe("monthEffort", () => {
    it("월에 걸친 업무는 그 달 몫만 센다 (양쪽 달 이중 집계 없음)", () => {
        // 10/29(목)~11/03(화): 근무일 10/29·10/30·11/02·11/03 → 각 2h
        const t = task({ start_date: "2026-10-29", end_date: "2026-11-03", workload: 480 });
        const oct = monthEffort([t], "2026-10-01", "2026-10-31");
        const nov = monthEffort([t], "2026-11-01", "2026-11-30");
        expect(oct.minutes).toBe(240);
        expect(nov.minutes).toBe(240);
        expect(nov.projects[0].rows[0].monthMinutes).toBe(240);
        expect(nov.projects[0].daily).toEqual([
            { date: "2026-11-02", minutes: 120 },
            { date: "2026-11-03", minutes: 120 },
        ]);
    });

    it("프로젝트별로 묶고 일별 합계와 달력 칸을 만든다", () => {
        const r = monthEffort([
            task({ id: 1, proj: "A", start_date: "2026-11-10", workload: 60 }),
            task({ id: 2, proj: "A", start_date: "2026-11-10", workload: 30 }),
            task({ id: 3, proj: "B", start_date: "2026-11-09", end_date: "2026-11-10", workload: 120 }),
        ], "2026-11-01", "2026-11-30");
        expect(r.minutes).toBe(210);
        expect(r.projects.map((p) => [p.proj, p.minutes])).toEqual([["B", 120], ["A", 90]]);
        expect(r.days.get("2026-11-10")).toEqual({ minutes: 150, estimated: true });
        expect(r.days.get("2026-11-09")).toEqual({ minutes: 60, estimated: true });
    });

    it("날짜 없는 공수는 그 달에 등록된 업무만 날짜 없음으로 모은다", () => {
        const r = monthEffort([
            task({ id: 1, workload: 60, created_at: "2026-11-05T01:00:00Z" }),
            task({ id: 2, workload: 60, created_at: "2026-10-05T01:00:00Z" }),
        ], "2026-11-01", "2026-11-30");
        expect(r.undated.map((s) => s.task.id)).toEqual([1]);
        expect(r.minutes).toBe(0);
    });
});

describe("monthBreakdown", () => {
    it("10/29~11/9 3시간 — 근무일 8일(10월 2·11월 6)에 나눠 10월 46분·11월 134분", () => {
        const [seg] = taskEffortSegments(task({ start_date: "2026-10-29", end_date: "2026-11-09", workload: 180 }));
        expect(monthBreakdown(seg.days)).toEqual([
            { month: "2026-10", minutes: 46 },
            { month: "2026-11", minutes: 134 },
        ]);
    });
});

describe("formatDuration", () => {
    it("시간·분으로 쓰고 0인 단위는 뺀다", () => {
        expect(formatDuration(134)).toBe("2시간 14분");
        expect(formatDuration(45)).toBe("45분");
        expect(formatDuration(120)).toBe("2시간");
        expect(formatDuration(0)).toBe("0분");
        expect(formatDuration(600)).toBe("10시간");
    });
});
