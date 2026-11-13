import { describe, expect, it } from "vitest";
import { getReportPeriod, reportPeriodSpanDays } from "./reportPeriod";
import { toLocalYmd } from "./utils/toLocalYmd";

const THU = 4;
const WED = 3;
const FRI = 5;

/** 2026-11-dd (11월 = month 10) */
const nov = (day: number) => ({ year: 2026, month: 10, day, dow: new Date(2026, 10, day).getDay() });

function range(today: ReturnType<typeof nov>, offset: number, startDow: number, endDow: number) {
    const { start, end } = getReportPeriod(today, offset, startDow, endDow);
    return `${toLocalYmd(start)}~${toLocalYmd(end)}`;
}

describe("reportPeriodSpanDays", () => {
    it("끝 요일 기준 시작은 지난 끝 요일에 가장 가까운 요일", () => {
        expect(reportPeriodSpanDays(THU, THU)).toBe(7);
        expect(reportPeriodSpanDays(WED, THU)).toBe(8);
        expect(reportPeriodSpanDays(FRI, THU)).toBe(6);
        // 앞뒤 3일 안: 월 = 지난 끝 -3일, 일 = 지난 끝 +3일
        expect(reportPeriodSpanDays(1, THU)).toBe(10);
        expect(reportPeriodSpanDays(0, THU)).toBe(4);
    });
});

describe("getReportPeriod", () => {
    it("그룹회의 11/19(목) 주 — 설정별 기간", () => {
        const mon = nov(16);
        expect(range(mon, 0, THU, THU)).toBe("2026-11-12~2026-11-19");
        expect(range(mon, 0, WED, THU)).toBe("2026-11-11~2026-11-19");
        expect(range(mon, 0, FRI, THU)).toBe("2026-11-13~2026-11-19");
    });

    it("그룹회의 당일까지는 오늘 끝나는 기간, 다음 날 넘어간다", () => {
        expect(range(nov(19), 0, THU, THU)).toBe("2026-11-12~2026-11-19");
        expect(range(nov(20), 0, THU, THU)).toBe("2026-11-19~2026-11-26");
    });

    it("offset 은 7일씩 이동 (월 경계 포함)", () => {
        expect(range(nov(16), -1, THU, THU)).toBe("2026-11-05~2026-11-12");
        expect(range(nov(30), 0, WED, THU)).toBe("2026-11-25~2026-12-03");
    });
});
