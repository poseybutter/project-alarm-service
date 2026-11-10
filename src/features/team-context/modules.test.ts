import { describe, expect, it } from "vitest";
import { resolveEnabledModules } from "./modules";
import { ALL_MODULES } from "./types";

/**
 * 팀 모듈 판정 테스트 — db/V78 app_team_module_enabled 와 규칙이 어긋나면
 * 화면에는 보이는데 DB 가 막거나, 꺼진 모듈이 알림에 섞인다.
 */
describe("resolveEnabledModules", () => {
    it("모듈 행이 하나도 없는 팀은 모든 모듈이 켜진 것으로 본다", () => {
        expect(resolveEnabledModules([])).toEqual(ALL_MODULES);
    });

    it("행이 있으면 enabled 인 모듈만 켜진 것으로 본다", () => {
        expect(
            resolveEnabledModules([
                { module: "tasks", enabled: true },
                { module: "gamification", enabled: false },
                { module: "accessibility", enabled: true },
            ]),
        ).toEqual(["tasks", "accessibility"]);
    });

    it("행이 있는 팀에서 행이 빠진 모듈은 꺼진 것으로 본다", () => {
        expect(resolveEnabledModules([{ module: "tasks", enabled: true }])).not.toContain("accessibility");
    });

    it("알 수 없는 모듈 이름은 무시한다", () => {
        expect(resolveEnabledModules([{ module: "unknown", enabled: true }])).toEqual([]);
    });
});
