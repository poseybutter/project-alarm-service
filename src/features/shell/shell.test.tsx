import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ArcadeDock, ArcadeDockBadge, ArcadeDockButton, ArcadeDockLink, ArcadeTeamPrompt } from "@/components/arcade";
import { SHELL_NAV } from "./content/shellNav";
import { accountMenuItems, buildShellStatus, isCurrentPath, shouldShowShell, visibleNavItems } from "./model/shellModel";

/** 공통 틀 — 판정(순수)과 부품 */

vi.mock("next/link", () => ({
    default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
}));

describe("shouldShowShell", () => {
    it("로그인이 끝난 사용자에게만, 숨김 경로는 빼고", () => {
        expect(shouldShowShell({ pathname: "/home", loading: false, member: "A" })).toBe(true);
        expect(shouldShowShell({ pathname: "/home", loading: true, member: "A" })).toBe(false);
        expect(shouldShowShell({ pathname: "/home", loading: false, member: null })).toBe(false);
        for (const path of ["/login", "/quest-window", "/admin", "/admin/teams", "/embed/report/x"]) {
            expect(shouldShowShell({ pathname: path, loading: false, member: "A" })).toBe(false);
        }
    });
});

describe("메뉴", () => {
    it("모듈이 꺼진 메뉴는 숨긴다", () => {
        const keys = visibleNavItems(SHELL_NAV, new Set(["tasks"] as const)).map((i) => i.key);
        expect(keys).toEqual(["home", "tasks"]);
    });

    it("현재 화면 — 같은 경로·아래 경로, 루트는 홈", () => {
        expect(isCurrentPath("/", "/home")).toBe(true);
        expect(isCurrentPath("/tasks/12", "/tasks")).toBe(true);
        expect(isCurrentPath("/tasks-old", "/tasks")).toBe(false);
    });

    it("계정 메뉴 — 에이전트는 모듈, 관리자 콘솔은 팀 관리자·조직 등급", () => {
        expect(accountMenuItems({ modules: new Set(), role: "member", hasOrgGrade: false })).toEqual(["profile", "logout"]);
        expect(accountMenuItems({ modules: new Set(["agent"] as const), role: "admin", hasOrgGrade: false })).toEqual(["profile", "agents", "admin", "logout"]);
        expect(accountMenuItems({ modules: new Set(), role: "viewer", hasOrgGrade: true })).toEqual(["profile", "admin", "logout"]);
    });
});

describe("buildShellStatus", () => {
    it("게이미피케이션이 켜지고 player 가 있을 때만 레벨·랭크·진행률·연속 출석·남은 미션", () => {
        expect(buildShellStatus({ player: { exp: 5460, attend_streak: 12 }, openQuests: 3, gamification: true })).toEqual({
            level: 4,
            rank: "에이스",
            progress: 62,
            streak: 12,
            missions: 3,
        });
        expect(buildShellStatus({ player: { exp: 5460, attend_streak: 12 }, openQuests: 3, gamification: false })).toBeNull();
        expect(buildShellStatus({ player: null, openQuests: null, gamification: true })).toBeNull();
        expect(buildShellStatus({ player: { exp: 999999, attend_streak: 0 }, openQuests: null, gamification: true })?.progress).toBe(100);
    });
});

describe("ArcadeDock", () => {
    it("주 메뉴로 읽히고 현재 화면 링크에 aria-current, 배지는 숫자를 줄여 보인다", () => {
        render(
            <ArcadeDock label="주 메뉴" leading={<span>LV4</span>}>
                <ArcadeDockLink href="/home" icon="🏠" label="홈" current />
                <ArcadeDockLink href="/tasks" icon="📋" label="업무" current={false} />
                <ArcadeDockButton icon="🔔" label="알림" badge={<ArcadeDockBadge count={12} />} />
            </ArcadeDock>,
        );
        const nav = screen.getByRole("navigation", { name: "주 메뉴" });
        expect(nav).toBeTruthy();
        expect(screen.getByRole("link", { name: "홈" }).getAttribute("aria-current")).toBe("page");
        expect(screen.getByRole("link", { name: "업무" }).getAttribute("aria-current")).toBeNull();
        expect(screen.getByText("9+")).toBeTruthy();
    });
});

describe("ArcadeTeamPrompt", () => {
    const teams = [
        { id: "a", name: "우리팀" },
        { id: "b", name: "옆팀" },
    ];

    it("팀이 하나면 글자만", () => {
        render(<ArcadeTeamPrompt teams={[teams[0]]} currentTeamId="a" teamName="우리팀" screen="오락실 로비" switchLabel="팀 전환" onSwitch={() => {}} />);
        expect(screen.queryByRole("combobox")).toBeNull();
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("C:\\우리팀>오락실 로비_");
    });

    it("팀이 둘 이상이면 선택 상자로 전환한다", () => {
        const onSwitch = vi.fn();
        render(<ArcadeTeamPrompt teams={teams} currentTeamId="a" teamName="우리팀" screen="오락실 로비" switchLabel="팀 전환" onSwitch={onSwitch} />);
        const select = screen.getByRole("combobox", { name: "팀 전환" }) as HTMLSelectElement;
        expect(select.value).toBe("a");
        fireEvent.change(select, { target: { value: "b" } });
        expect(onSwitch).toHaveBeenCalledWith("b");
    });

    it("전환 실패는 본문으로 알리고 선택 상자에 연결한다", () => {
        render(<ArcadeTeamPrompt teams={teams} currentTeamId="a" teamName="우리팀" screen="x" switchLabel="팀 전환" onSwitch={() => {}} error="팀을 바꾸지 못했어요" />);
        const status = screen.getByRole("status");
        expect(status.textContent).toBe("팀을 바꾸지 못했어요");
        expect(screen.getByRole("combobox", { name: "팀 전환" }).getAttribute("aria-describedby")).toBe(status.id);
    });

    it("전환 중에는 잠근다", () => {
        render(<ArcadeTeamPrompt teams={teams} currentTeamId="a" teamName="우리팀" screen="x" switchLabel="팀 전환" onSwitch={() => {}} switching />);
        expect(screen.getByRole("combobox", { name: "팀 전환" })).toBeDisabled();
    });
});
