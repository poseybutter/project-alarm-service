import { describe, expect, it } from "vitest";
import { taskWorkRange, weekCandidateFilter, workloadInRange } from "./weeklyWorkload";

/**
 * 프로필 "이번 주 팀원별 공수" 집계 — 공수 달력과 같은 기준이어야 같은 페이지에서 숫자가 어긋나지 않는다.
 * 주: 2026-11-09(월) ~ 2026-11-16(다음 주 월, 미포함)
 */

const FROM = "2026-11-09";
const TO = "2026-11-16";

function task(overrides: Partial<Parameters<typeof workloadInRange>[0]> = {}) {
    return { start_date: null, end_date: null, workload: 0, content_items: null, ...overrides };
}

describe("workloadInRange", () => {
    it("세부 항목이 없으면 업무 일정과 업무 공수로 센다", () => {
        expect(workloadInRange(task({ start_date: "2026-11-10", end_date: "2026-11-11", workload: 120 }), FROM, TO)).toBe(120);
        expect(workloadInRange(task({ start_date: "2026-11-02", end_date: "2026-11-06", workload: 120 }), FROM, TO)).toBe(0);
    });

    it("기간 끝(다음 주 월요일)은 포함하지 않는다", () => {
        expect(workloadInRange(task({ start_date: "2026-11-16", end_date: "2026-11-16", workload: 60 }), FROM, TO)).toBe(0);
        expect(workloadInRange(task({ start_date: "2026-11-15", end_date: "2026-11-16", workload: 60 }), FROM, TO)).toBe(60);
    });

    it("한쪽 날짜만 있으면 그 날 하루로 본다", () => {
        expect(workloadInRange(task({ end_date: "2026-11-12", workload: 30 }), FROM, TO)).toBe(30);
        expect(workloadInRange(task({ start_date: "2026-11-20", workload: 30 }), FROM, TO)).toBe(0);
    });

    it("업무 일정이 없어도 세부 항목 일정이 이번 주면 센다", () => {
        const t = task({
            workload: 90,
            content_items: [
                { text: "a", workload: 60, start_date: "2026-11-10", end_date: "2026-11-10" },
                { text: "b", workload: 30, start_date: "2026-11-20", end_date: "2026-11-20" },
            ],
        });
        expect(workloadInRange(t, FROM, TO)).toBe(60);
    });

    it("업무 기간이 이번 주에 걸쳐도 다른 주 일정의 세부 항목 공수는 뺀다", () => {
        const t = task({
            start_date: "2026-11-02",
            end_date: "2026-11-13",
            workload: 300,
            content_items: [
                { text: "지난주", workload: 240, start_date: "2026-11-03", end_date: "2026-11-04" },
                { text: "이번주", workload: 60, start_date: "2026-11-12", end_date: "2026-11-12" },
            ],
        });
        expect(workloadInRange(t, FROM, TO)).toBe(60);
    });

    it("개별 일정이 없는 세부 항목은 업무 일정으로 판정한다", () => {
        const items = [
            { text: "일정 없음", workload: 45 },
            { text: "이번주", workload: 15, start_date: "2026-11-11", end_date: null },
        ];
        expect(workloadInRange(task({ start_date: "2026-11-09", end_date: "2026-11-10", content_items: items }), FROM, TO)).toBe(60);
        expect(workloadInRange(task({ start_date: "2026-11-02", end_date: "2026-11-03", content_items: items }), FROM, TO)).toBe(15);
        expect(workloadInRange(task({ content_items: items }), FROM, TO)).toBe(15);
    });

    it("여러 주에 걸친 항목은 기간 비율로 나누지 않고 전체를 센다", () => {
        expect(workloadInRange(task({ start_date: "2026-11-05", end_date: "2026-11-19", workload: 480 }), FROM, TO)).toBe(480);
    });
});

describe("weekCandidateFilter", () => {
    it("실제 작업 범위(V84 work_start·work_end)로 후보를 거른다 — 업무 기간이 다른 주여도 작업 기간이 이번 주면 포함", () => {
        expect(weekCandidateFilter(FROM, TO)).toBe("and(work_start.lt.2026-11-16,work_end.gte.2026-11-09)");
    });
});

describe("taskWorkRange", () => {
    it("V84 작업 범위가 있으면 그 범위 — 업무 기간이 다른 주여도", () => {
        expect(taskWorkRange({ start_date: "2026-11-02", end_date: "2026-11-04", work_start: "2026-11-09", work_end: "2026-11-09" }))
            .toEqual({ start: "2026-11-09", end: "2026-11-09" });
    });

    it("작업 범위 컬럼이 없는 행은 업무 기간으로 대신한다 (한쪽만 있으면 그 날)", () => {
        expect(taskWorkRange({ start_date: "2026-11-02", end_date: null })).toEqual({ start: "2026-11-02", end: "2026-11-02" });
    });

    it("작업 범위가 비었으면(날짜 전혀 없음) null — 업무 기간으로 되돌아가지 않는다", () => {
        expect(taskWorkRange({ start_date: null, end_date: null, work_start: null, work_end: null })).toBeNull();
    });
});
