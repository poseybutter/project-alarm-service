import { describe, expect, it } from "vitest";
import { contentItemsWorkRange, taskPeriodFromWorkRange } from "./contentItems";

const item = (start_date: string | null, end_date: string | null) => ({ text: "a", workload: 0, start_date, end_date });

describe("contentItemsWorkRange", () => {
    it("작업 기간의 가장 이른 시작 ~ 가장 늦은 끝", () => {
        expect(contentItemsWorkRange([item("2026-11-13", "2026-11-18"), item("2026-11-10", "2026-11-12")]))
            .toEqual({ start: "2026-11-10", end: "2026-11-18" });
    });

    it("한쪽만 있으면 그 날, 거꾸로 입력되면 뒤집는다, 작업 기간 없는 항목은 건너뛴다", () => {
        expect(contentItemsWorkRange([item(null, "2026-11-20"), item("2026-11-12", "2026-11-10"), item(null, null)]))
            .toEqual({ start: "2026-11-10", end: "2026-11-20" });
    });

    it("작업 기간이 하나도 없으면 null", () => {
        expect(contentItemsWorkRange([item(null, null), { text: "b", workload: 0 }])).toBeNull();
    });
});

describe("taskPeriodFromWorkRange", () => {
    it("작업 기간 범위가 바뀌면 그 범위를 로컬 자정 Date 로 돌려준다", () => {
        const period = taskPeriodFromWorkRange([item(null, null)], [item("2026-11-10", "2026-11-12")]);
        expect(period).toEqual({ from: new Date("2026-11-10T00:00:00"), to: new Date("2026-11-12T00:00:00") });
    });

    it("범위가 그대로면(문구·공수만 수정, 안쪽 항목 수정) null — 직접 고친 업무 기간을 유지한다", () => {
        const prev = [item("2026-11-10", "2026-11-18"), item("2026-11-12", "2026-11-13")];
        expect(taskPeriodFromWorkRange(prev, [{ ...prev[0], text: "바뀐 문구", workload: 60 }, prev[1]])).toBeNull();
        expect(taskPeriodFromWorkRange(prev, [prev[0], item("2026-11-14", "2026-11-15")])).toBeNull();
    });

    it("작업 기간을 모두 지우면 null — 업무 기간은 그대로 둔다", () => {
        expect(taskPeriodFromWorkRange([item("2026-11-10", "2026-11-12")], [item(null, null)])).toBeNull();
    });
});
