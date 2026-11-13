import { describe, expect, it } from "vitest";
import { DEFAULT_REPORT_END_DOW, DEFAULT_REPORT_START_DOW, normalizeDow } from "./constants";

/** 팀 리포트 요일 (db/V88 teams.report_start_dow·report_end_dow) — 잘못된 값이 와도 리포트 기간 계산이 깨지지 않아야 한다 */
describe("normalizeDow", () => {
    it("0~6 정수는 그대로", () => {
        expect(normalizeDow(0, 4)).toBe(0);
        expect(normalizeDow(1, 4)).toBe(1);
        expect(normalizeDow(6, 4)).toBe(6);
    });

    it("컬럼이 없거나(V88 전) 범위 밖이면 fallback", () => {
        expect(DEFAULT_REPORT_START_DOW).toBe(4);
        expect(DEFAULT_REPORT_END_DOW).toBe(4);
        expect(normalizeDow(undefined, 4)).toBe(4);
        expect(normalizeDow(null, 4)).toBe(4);
        expect(normalizeDow(7, 4)).toBe(4);
        expect(normalizeDow(1.5, 4)).toBe(4);
        expect(normalizeDow("1", 4)).toBe(4);
    });
});
