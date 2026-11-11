import { describe, expect, it } from "vitest";
import { displayHolidayName, mergeHolidays, staticHolidayResult } from "./holidays";

/**
 * Google "대한민국의 휴일" 병합 — 기념일은 빼고, 코드 목록(월력요항)은 항상 남긴다.
 * 설명란 값("공휴일"/"기념일")은 실제 응답으로 다시 확인할 것 — 확인 필요: /api/holidays?year=2026
 */
describe("mergeHolidays", () => {
    const events = [
        { date: "2026-05-05", name: "어린이날", description: "공휴일" },
        { date: "2026-05-08", name: "어버이날", description: "기념일\n기념일을 숨기려면 Google Calendar 설정 > 대한민국의 휴일로 이동하세요." },
        { date: "2026-12-31", name: "임시공휴일(가정)", description: "공휴일" },
    ];

    it("기념일은 빼고 공휴일만 합친다", () => {
        const r = mergeHolidays(2026, events);
        expect(r.dates).toContain("2026-05-05");
        expect(r.dates).not.toContain("2026-05-08");
        expect(r.excluded.map((e) => e.name)).toEqual(["어버이날"]);
    });

    it("Google 에만 있는 날을 더하고, 코드 목록에만 있는 날도 유지한다", () => {
        const r = mergeHolidays(2026, events);
        expect(r.googleOnly).toEqual(["2026-12-31"]);
        expect(r.dates).toContain("2026-12-31");
        expect(r.staticOnly).toContain("2026-06-03");
        expect(r.dates).toContain("2026-06-03");
    });

    it("대체는 코드 목록만 쓰고 이유를 남긴다", () => {
        const r = staticHolidayResult(2026, "팀 캘린더 미연결");
        expect(r.source).toBe("static");
        expect(r.dates).toContain("2026-10-05");
        expect(r.reason).toBe("팀 캘린더 미연결");
    });
});

describe("displayHolidayName", () => {
    it('Google 의 "쉬는 날 …" 대체공휴일 이름을 "대체공휴일"로 바꾼다', () => {
        expect(displayHolidayName("쉬는 날 삼일절")).toBe("대체공휴일");
        expect(displayHolidayName("쉬는 날 개천절")).toBe("대체공휴일");
        expect(displayHolidayName("추석")).toBe("추석");
    });

    it("병합 결과 이름에도 적용된다", () => {
        const r = mergeHolidays(2026, [{ date: "2026-03-02", name: "쉬는 날 삼일절", description: "공휴일" }]);
        expect(r.names["2026-03-02"]).toBe("대체공휴일");
    });
});
