import { describe, expect, it } from "vitest";
import type { Accessibility } from "@/shared/types";
import {
    accessibilityInboxKind,
    buildAccessibilityInboxItems,
    buildReportInboxItem,
    daysUntil,
    dueBadge,
    isUrgentDiff,
    sortInboxItems,
    type SeoulDay,
} from "./inboxRules";

// 2026-12-11(금)
const TODAY: SeoulDay = { year: 2026, month: 11, day: 11, dow: 5 };

function row(id: number, patch: Partial<Accessibility>): Accessibility {
    return {
        id,
        proj: `프로젝트${id}`,
        member: "나",
        start_date: null,
        end_date: null,
        inspection_status: "신청필요",
        note: null,
        ...patch,
    };
}

describe("daysUntil·dueBadge·isUrgentDiff", () => {
    it("오늘 기준 남은 일수 (지나면 음수, 없으면 null)", () => {
        expect(daysUntil("2026-12-11", TODAY)).toBe(0);
        expect(daysUntil("2026-12-18", TODAY)).toBe(7);
        expect(daysUntil("2026-12-01", TODAY)).toBe(-10);
        expect(daysUntil("2027-01-25", TODAY)).toBe(45);
        expect(daysUntil(null, TODAY)).toBeNull();
        expect(daysUntil("", TODAY)).toBeNull();
    });

    it("배지 문구", () => {
        expect(dueBadge(null)).toBe("만료일 미등록");
        expect(dueBadge(-3)).toBe("기한 초과 3일");
        expect(dueBadge(0)).toBe("D-day");
        expect(dueBadge(12)).toBe("D-12");
    });

    it("급함은 기한 초과·D-7 이내, 만료일 없음은 급하지 않음", () => {
        expect(isUrgentDiff(-1)).toBe(true);
        expect(isUrgentDiff(7)).toBe(true);
        expect(isUrgentDiff(8)).toBe(false);
        expect(isUrgentDiff(null)).toBe(false);
    });
});

describe("accessibilityInboxKind", () => {
    it("신청필요 — D-45 이내면 apply, 만료일 없으면 missing_schedule, 더 멀면 없음", () => {
        expect(accessibilityInboxKind({ inspection_status: "신청필요", end_date: "2027-01-25" }, TODAY)).toBe("apply");
        expect(accessibilityInboxKind({ inspection_status: "신청필요", end_date: "2026-12-01" }, TODAY)).toBe("apply");
        expect(accessibilityInboxKind({ inspection_status: "신청필요", end_date: null }, TODAY)).toBe("missing_schedule");
        expect(accessibilityInboxKind({ inspection_status: "신청필요", end_date: "2027-01-26" }, TODAY)).toBeNull();
    });

    it("취득·갱신완료 — D-45 이내면 renewal, 만료일 없거나 멀면 없음", () => {
        expect(accessibilityInboxKind({ inspection_status: "취득·갱신완료", end_date: "2027-01-25" }, TODAY)).toBe("renewal");
        expect(accessibilityInboxKind({ inspection_status: "취득·갱신완료", end_date: "2027-01-26" }, TODAY)).toBeNull();
        expect(accessibilityInboxKind({ inspection_status: "취득·갱신완료", end_date: null }, TODAY)).toBeNull();
    });

    it("신청완료·신청불필요는 벨에 없음", () => {
        expect(accessibilityInboxKind({ inspection_status: "신청완료", end_date: "2026-12-12" }, TODAY)).toBeNull();
        expect(accessibilityInboxKind({ inspection_status: "신청불필요", end_date: "2026-12-12" }, TODAY)).toBeNull();
    });
});

describe("buildAccessibilityInboxItems", () => {
    const rows = [
        row(1, { end_date: "2026-12-15" }),
        row(2, { member: "다른사람", end_date: "2026-12-20" }),
        row(3, { inspection_status: "신청완료", end_date: "2026-12-12" }),
    ];

    it("담당자는 내 항목만", () => {
        const items = buildAccessibilityInboxItems({ rows, member: "나", includeTeam: false, today: TODAY });
        expect(items.map((i) => i.key)).toEqual(["accessibility:1:apply"]);
        expect(items[0]).toMatchObject({ scope: "mine", urgent: true, badge: "D-4", href: "/manage?tab=accessibility" });
    });

    it("관리자는 다른 담당자 항목을 team 으로 함께 받는다", () => {
        const items = buildAccessibilityInboxItems({ rows, member: "나", includeTeam: true, today: TODAY });
        expect(items.map((i) => [i.key, i.scope])).toEqual([
            ["accessibility:1:apply", "mine"],
            ["accessibility:2:apply", "team"],
        ]);
    });
});

describe("buildReportInboxItem", () => {
    // 목~목 (4 → 4)
    it("회의 전날(수)·당일(목)만", () => {
        const wed: SeoulDay = { year: 2026, month: 11, day: 9, dow: 3 };
        const thu: SeoulDay = { year: 2026, month: 11, day: 10, dow: 4 };
        const fri: SeoulDay = TODAY;
        expect(buildReportInboxItem({ today: wed, reportStartDow: 4, reportEndDow: 4 })).toMatchObject({
            daysToMeeting: 1,
            urgent: false,
            badge: "내일 회의",
            key: "report:2026-12-10",
        });
        const today = buildReportInboxItem({ today: thu, reportStartDow: 4, reportEndDow: 4 });
        expect(today).toMatchObject({ daysToMeeting: 0, urgent: true, badge: "오늘 회의", href: "/report" });
        expect(today?.type === "report" && today.periodStart.getDate()).toBe(3);
        expect(buildReportInboxItem({ today: fri, reportStartDow: 4, reportEndDow: 4 })).toBeNull();
    });

    it("회의 요일이 월요일이면 일요일이 전날", () => {
        const sun: SeoulDay = { year: 2026, month: 11, day: 13, dow: 0 };
        expect(buildReportInboxItem({ today: sun, reportStartDow: 1, reportEndDow: 1 })?.badge).toBe("내일 회의");
    });
});

describe("sortInboxItems", () => {
    it("급한 것 → 남은 일수 적은 것 순, 만료일 없음은 뒤", () => {
        const items = buildAccessibilityInboxItems({
            rows: [
                row(1, { end_date: null }),
                row(2, { end_date: "2027-01-10" }),
                row(3, { end_date: "2026-12-14" }),
                row(4, { end_date: "2026-12-05" }),
            ],
            member: "나",
            includeTeam: false,
            today: TODAY,
        });
        const thu: SeoulDay = { year: 2026, month: 11, day: 10, dow: 4 };
        const report = buildReportInboxItem({ today: thu, reportStartDow: 4, reportEndDow: 4 });
        const sorted = sortInboxItems([...items, report!]);
        expect(sorted.map((i) => i.key)).toEqual([
            "accessibility:4:apply",
            "report:2026-12-10",
            "accessibility:3:apply",
            "accessibility:2:apply",
            "accessibility:1:missing_schedule",
        ]);
    });
});
