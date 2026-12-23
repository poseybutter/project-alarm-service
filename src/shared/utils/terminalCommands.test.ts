import { describe, it, expect } from "vitest";
import { normalizeCommand, runTerminalCommand, type TerminalCommandRegistry } from "./terminalCommands";

const commands: TerminalCommandRegistry<"login"> = {
    login: { action: "login" },
    ver: { output: ["v1"] },
};

describe("runTerminalCommand", () => {
    it("빈 입력은 empty", () => {
        expect(runTerminalCommand(commands, "   ")).toEqual({ type: "empty" });
    });

    it("대소문자·앞뒤 공백을 무시하고 action 을 돌려준다", () => {
        expect(normalizeCommand("  LoGiN ")).toBe("login");
        expect(runTerminalCommand(commands, "  LOGIN ")).toEqual({ type: "action", action: "login" });
    });

    it("출력 명령은 줄을 돌려준다", () => {
        expect(runTerminalCommand(commands, "ver")).toEqual({ type: "output", lines: ["v1"] });
    });

    it("모르는 명령과 프로토타입 이름은 unknown", () => {
        expect(runTerminalCommand(commands, " dir ")).toEqual({ type: "unknown", input: "dir" });
        expect(runTerminalCommand(commands, "constructor")).toEqual({ type: "unknown", input: "constructor" });
    });
});
