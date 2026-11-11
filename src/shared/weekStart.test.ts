import { describe, expect, it } from "vitest";
import { DEFAULT_WEEK_START_DOW, normalizeWeekStartDow } from "./constants";

/** 팀 주간 시작 요일 (db/V85 teams.week_start_dow) — 잘못된 값이 와도 리포트 주간 계산이 깨지지 않아야 한다 */
describe("normalizeWeekStartDow", () => {
    it("0~6 정수는 그대로", () => {
        expect(normalizeWeekStartDow(0)).toBe(0);
        expect(normalizeWeekStartDow(1)).toBe(1);
        expect(normalizeWeekStartDow(6)).toBe(6);
    });

    it("컬럼이 없거나(V85 전) 범위 밖이면 기본 목요일", () => {
        expect(DEFAULT_WEEK_START_DOW).toBe(4);
        expect(normalizeWeekStartDow(undefined)).toBe(4);
        expect(normalizeWeekStartDow(null)).toBe(4);
        expect(normalizeWeekStartDow(7)).toBe(4);
        expect(normalizeWeekStartDow(1.5)).toBe(4);
        expect(normalizeWeekStartDow("1")).toBe(4);
    });
});
