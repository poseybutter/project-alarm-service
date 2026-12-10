import { describe, expect, it } from "vitest";
import {
    formatCheckedAt,
    matchesTargetFilter,
    NOT_TARGET,
    resolveCheckedAt,
    summarizeTargets,
    validateInspectionName,
} from "./inspectionStatus";

describe("validateInspectionName", () => {
    it("빈 이름·공백만 거부", () => {
        expect(validateInspectionName("", [])).not.toBeNull();
        expect(validateInspectionName("   ", [])).not.toBeNull();
    });

    it("50자 초과 거부", () => {
        expect(validateInspectionName("가".repeat(50), [])).toBeNull();
        expect(validateInspectionName("가".repeat(51), [])).not.toBeNull();
    });

    it("앞뒤 공백을 뺀 이름으로 중복 검사", () => {
        expect(validateInspectionName(" 카카오맵 조치 ", ["카카오맵 조치"])).not.toBeNull();
        expect(validateInspectionName("카카오맵 조치 2", ["카카오맵 조치"])).toBeNull();
    });
});

describe("resolveCheckedAt", () => {
    it("완료인데 점검일이 없으면 오늘", () => {
        expect(resolveCheckedAt("완료", null, "2026-12-10")).toBe("2026-12-10");
        expect(resolveCheckedAt("완료", "", "2026-12-10")).toBe("2026-12-10");
    });

    it("지정한 점검일은 유지", () => {
        expect(resolveCheckedAt("완료", "2026-12-03", "2026-12-10")).toBe("2026-12-03");
        expect(resolveCheckedAt("진행중", "2026-12-03", "2026-12-10")).toBe("2026-12-03");
    });

    it("완료가 아니고 날짜가 없으면 null", () => {
        expect(resolveCheckedAt("시작 전", null, "2026-12-10")).toBeNull();
        expect(resolveCheckedAt("해당없음", "", "2026-12-10")).toBeNull();
    });
});

describe("matchesTargetFilter", () => {
    const target = { status: "진행중" };

    it("빈 필터는 대상 전체", () => {
        expect(matchesTargetFilter(target, "")).toBe(true);
        expect(matchesTargetFilter(undefined, "")).toBe(false);
    });

    it("상태 필터", () => {
        expect(matchesTargetFilter(target, "진행중")).toBe(true);
        expect(matchesTargetFilter(target, "완료")).toBe(false);
    });

    it("대상 아님은 대상이 없는 프로젝트만", () => {
        expect(matchesTargetFilter(undefined, NOT_TARGET)).toBe(true);
        expect(matchesTargetFilter(target, NOT_TARGET)).toBe(false);
    });
});

describe("summarizeTargets", () => {
    it("상태별 개수와 해당없음을 뺀 분모", () => {
        const s = summarizeTargets([
            { status: "완료" },
            { status: "완료" },
            { status: "진행중" },
            { status: "해당없음" },
            { status: "시작 전" },
        ]);
        expect(s.total).toBe(5);
        expect(s.applicable).toBe(4);
        expect(s.done).toBe(2);
        expect(s.counts["시작 전"]).toBe(1);
    });

    it("빈 목록", () => {
        expect(summarizeTargets([])).toMatchObject({ total: 0, applicable: 0, done: 0 });
    });
});

describe("formatCheckedAt", () => {
    it("MM-DD", () => {
        expect(formatCheckedAt("2026-12-03")).toBe("12-03");
        expect(formatCheckedAt(null)).toBe("");
    });
});
