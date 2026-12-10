import { describe, expect, it } from "vitest";
import { formatEmbedPeriod, parseWeekOffset } from "./embedPeriod";

describe("parseWeekOffset", () => {
    it("비었으면 이번 주(0), 범위 안 정수는 그대로", () => {
        expect(parseWeekOffset(undefined)).toBe(0);
        expect(parseWeekOffset(null)).toBe(0);
        expect(parseWeekOffset("")).toBe(0);
        expect(parseWeekOffset("-1")).toBe(-1);
        expect(parseWeekOffset(-52)).toBe(-52);
        expect(parseWeekOffset(4)).toBe(4);
    });

    it("정수가 아니거나 범위 밖은 null", () => {
        for (const raw of ["1.5", "abc", -53, 5, 0.5, true, {}]) expect(parseWeekOffset(raw)).toBeNull();
    });
});

describe("formatEmbedPeriod", () => {
    it("M/D(요일) ~ M/D(요일)", () => {
        expect(formatEmbedPeriod("2026-12-03", "2026-12-10")).toBe("12/3(목) ~ 12/10(목)");
    });
});
