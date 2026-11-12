import { describe, expect, it } from "vitest";
import { taskWorkRange, weekCandidateFilter, workloadInRange } from "./weeklyWorkload";

import type { Task } from "@/shared/types";

/**
 * 프로필 "이번 주 팀원별 공수" 집계 — 공수 달력과 같은 근무일 배분 규칙 (docs/adr/공수-날짜-귀속-규칙.md).
 * 주: 2026-11-09(월) ~ 2026-11-16(다음 주 월, 미포함). 이 기간에 공휴일 없음.
 */

const FROM = "2026-11-09";
const TO = "2026-11-16";

function task(overrides: Partial<Task> = {}) {
    return { start_date: null, end_date: null, workload: 0, content_items: null, ...overrides } as Task;
}

const minutes = (t: Task, holidays?: ReadonlySet<string>) => workloadInRange(t, FROM, TO, holidays).minutes;

describe("workloadInRange", () => {
    it("세부 항목이 없으면 업무 일정과 업무 공수로 센다", () => {
        expect(workloadInRange(task({ start_date: "2026-11-10", end_date: "2026-11-11", workload: 120 }), FROM, TO))
            .toEqual({ minutes: 120, estimated: false });
        expect(minutes(task({ start_date: "2026-11-02", end_date: "2026-11-06", workload: 120 }))).toBe(0);
    });

    it("기간 끝(다음 주 월요일)은 포함하지 않는다 — 주말+월요일 업무는 근무일인 월요일로 간다", () => {
        expect(minutes(task({ start_date: "2026-11-16", end_date: "2026-11-16", workload: 60 }))).toBe(0);
        expect(minutes(task({ start_date: "2026-11-15", end_date: "2026-11-16", workload: 60 }))).toBe(0);
    });

    it("주말만 있는 기간은 주말 날짜에 나눈다", () => {
        expect(minutes(task({ start_date: "2026-11-14", end_date: "2026-11-15", workload: 60 }))).toBe(60);
    });

    it("한쪽 날짜만 있으면 그 날 하루로 본다", () => {
        expect(minutes(task({ end_date: "2026-11-12", workload: 30 }))).toBe(30);
        expect(minutes(task({ start_date: "2026-11-20", workload: 30 }))).toBe(0);
    });

    it("업무 일정이 없어도 세부 항목 일정이 이번 주면 센다", () => {
        const t = task({
            workload: 90,
            content_items: [
                { text: "a", workload: 60, start_date: "2026-11-10", end_date: "2026-11-10" },
                { text: "b", workload: 30, start_date: "2026-11-20", end_date: "2026-11-20" },
            ],
        });
        expect(minutes(t)).toBe(60);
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
        expect(minutes(t)).toBe(60);
    });

    it("개별 일정이 없는 세부 항목은 업무 일정으로 판정한다", () => {
        const items = [
            { text: "일정 없음", workload: 45 },
            { text: "이번주", workload: 15, start_date: "2026-11-11", end_date: null },
        ];
        expect(minutes(task({ start_date: "2026-11-09", end_date: "2026-11-10", content_items: items }))).toBe(60);
        expect(minutes(task({ start_date: "2026-11-02", end_date: "2026-11-03", content_items: items }))).toBe(15);
        expect(minutes(task({ content_items: items }))).toBe(15);
    });

    it("여러 주에 걸친 항목은 근무일에 나눈 이번 주 몫만 세고 추정으로 표시한다", () => {
        // 11-05~11-19 근무일 11일, 480분 → 43분 + 앞쪽 7일 1분. 이번 주 근무일 5일(3~7번째) = 44분 × 5
        expect(workloadInRange(task({ start_date: "2026-11-05", end_date: "2026-11-19", workload: 480 }), FROM, TO))
            .toEqual({ minutes: 220, estimated: true });
    });

    it("코드 목록 밖 공휴일(extraHolidays)은 근무일에서 뺀다", () => {
        // 11-13(금)·11-16(월, 공휴일 가정) → 근무일은 11-13 하루라 전부 이번 주
        expect(workloadInRange(task({ start_date: "2026-11-13", end_date: "2026-11-16", workload: 120 }), FROM, TO, new Set(["2026-11-16"])))
            .toEqual({ minutes: 120, estimated: false });
        expect(minutes(task({ start_date: "2026-11-13", end_date: "2026-11-16", workload: 120 }))).toBe(60);
    });

    it("계획 업무는 공수에서 뺀다", () => {
        expect(minutes(task({ start_date: "2026-11-10", end_date: "2026-11-10", workload: 60, is_plan: true }))).toBe(0);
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
