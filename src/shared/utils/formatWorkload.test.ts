import { describe, expect, it } from "vitest";
import { formatMinutes, formatWorkload } from "./utils";

/** 공수 표기 — 모든 화면 시간·분 통일 ("일" 단위 없음: 8시간·24시간 기준 혼동 방지) */
describe("formatWorkload", () => {
    it("시간·분으로 쓰고 0인 단위는 뺀다", () => {
        expect(formatWorkload(30)).toBe("30분");
        expect(formatWorkload(150)).toBe("2시간 30분");
        expect(formatWorkload(480)).toBe("8시간"); // 기존 "1일" 빠른 선택 값
        expect(formatWorkload(960)).toBe("16시간");
    });

    it("공수 0은 빈 문자열 (공수 없음)", () => {
        expect(formatWorkload(0)).toBe("");
        expect(formatMinutes(0)).toBe("0분");
    });
});
