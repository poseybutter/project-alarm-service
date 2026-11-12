import { describe, expect, it } from "vitest";
import { buildJoinTeamLink, isValidJoinTeamId } from "./joinTeamLink";

describe("joinTeamLink", () => {
    it("팀 id 형식만 허용한다", () => {
        expect(isValidJoinTeamId("ud2")).toBe(true);
        expect(isValidJoinTeamId("team_a-1")).toBe(true);
        expect(isValidJoinTeamId("")).toBe(false);
        expect(isValidJoinTeamId(null)).toBe(false);
        expect(isValidJoinTeamId("a/b")).toBe(false);
        expect(isValidJoinTeamId("x".repeat(65))).toBe(false);
    });

    it("로그인 화면 링크를 만든다", () => {
        expect(buildJoinTeamLink("https://example.test", "ud2")).toBe("https://example.test/login?team=ud2");
    });
});
