import { describe, expect, it } from "vitest";
import { addDaysYmd, HOLIDAY_YEARS, isHoliday, isWorkingDay, ymdWeekday } from "./holidays";

describe("holidays", () => {
    it("올해와 내년 공휴일 목록이 있다 — 실패하면 다음 해 월력요항을 추가한다", () => {
        const year = new Date().getFullYear();
        expect(HOLIDAY_YEARS).toContain(year);
        // 월력요항은 6월경 발표 — 하반기에는 내년 목록도 있어야 한다
        if (new Date().getMonth() >= 6) expect(HOLIDAY_YEARS).toContain(year + 1);
    });

    it("주말·공휴일은 근무일이 아니다", () => {
        expect(isWorkingDay("2026-11-14")).toBe(false); // 토
        expect(isWorkingDay("2026-11-15")).toBe(false); // 일
        expect(isWorkingDay("2026-10-05")).toBe(false); // 개천절 대체
        expect(isWorkingDay("2026-11-16")).toBe(true); // 월
    });

    it("공휴일은 평일이어도 쉬는 날이다", () => {
        expect(ymdWeekday("2026-06-03")).toBe(3); // 수
        expect(isHoliday("2026-06-03")).toBe(true);
    });

    it("날짜 더하기는 월·연 경계를 넘는다", () => {
        expect(addDaysYmd("2026-10-31", 1)).toBe("2026-11-01");
        expect(addDaysYmd("2026-12-31", 1)).toBe("2027-01-01");
        expect(addDaysYmd("2028-02-28", 1)).toBe("2028-02-29");
    });
});
