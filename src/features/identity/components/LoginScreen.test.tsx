import { describe, it, expect, vi, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import { compileTimeline } from "@/shared/utils/bootSequence";
import { STORAGE_KEYS } from "@/shared/utils/browserStorage";
import { buildLoginScript } from "../content/loginScript";
import { LoginScreen } from "./LoginScreen";

/** 로그인 터미널 — 부팅 연출·건너뛰기·재방문·안내 줄·Enter 단축키 */

const LOGIN = { name: /Google 계정으로 로그인/ };

function renderLogin(props: Partial<Parameters<typeof LoginScreen>[0]> = {}) {
    const onLogin = vi.fn();
    render(<LoginScreen errorMessage={null} hasJoinLink={false} onLogin={onLogin} {...props} />);
    return { onLogin };
}

/** 버튼 묶음이 보이는지 — 순서가 오기 전에는 data-shown="false" */
function actionsShown() {
    return screen.getByRole("button", LOGIN).closest("[data-shown]") === null;
}

afterEach(() => {
    vi.useRealTimers();
});

describe("LoginScreen", () => {
    it("처음 방문하면 연출 중에는 버튼이 숨어 있고, 끝나면 나타나며 다음 방문을 위해 기록한다", () => {
        vi.useFakeTimers();
        renderLogin();
        expect(actionsShown()).toBe(false);
        expect(screen.getByRole("button", { name: "[건너뛰기]" })).toBeTruthy();

        const { endAt } = compileTimeline(buildLoginScript({ hasJoinLink: false }).timeline);
        act(() => vi.advanceTimersByTime(endAt - 100));
        expect(screen.getByRole("button", { name: "[건너뛰기]" })).toBeTruthy();
        act(() => vi.advanceTimersByTime(500));
        expect(actionsShown()).toBe(true);
        expect(screen.queryByRole("button", { name: "[건너뛰기]" })).toBeNull();
        expect(localStorage.getItem(STORAGE_KEYS.loginBootSeen)).toBe("1");
    });

    it("[건너뛰기]는 전부 바로 보여 주고 버튼을 숨긴다", () => {
        renderLogin();
        fireEvent.click(screen.getByRole("button", { name: "[건너뛰기]" }));
        expect(actionsShown()).toBe(true);
        expect(screen.queryByRole("button", { name: "[건너뛰기]" })).toBeNull();
        expect(localStorage.getItem(STORAGE_KEYS.loginBootSeen)).toBe("1");
    });

    it("이미 본 브라우저는 연출 없이 시작한다", () => {
        localStorage.setItem(STORAGE_KEYS.loginBootSeen, "1");
        renderLogin();
        expect(actionsShown()).toBe(true);
        expect(screen.queryByRole("button", { name: "[건너뛰기]" })).toBeNull();
    });

    it("오류가 있으면 바로 보여 주고 경고로 알린다", () => {
        renderLogin({ errorMessage: "로그인 인증에 실패했어요." });
        expect(actionsShown()).toBe(true);
        expect(screen.getByRole("alert").textContent).toContain("로그인 인증에 실패했어요.");
    });

    it("팀 가입 링크로 오면 안내 줄이 보이고 바로 시작한다", () => {
        renderLogin({ hasJoinLink: true });
        expect(actionsShown()).toBe(true);
        expect(screen.getByText(/팀 가입 링크로 들어왔어요/)).toBeTruthy();
    });

    it("로고는 제목으로 읽힌다", () => {
        renderLogin();
        expect(screen.getByRole("heading", { level: 1, name: "PROJECT ALARM" })).toBeTruthy();
    });

    it("다 나온 뒤 Enter 로 로그인하고, 버튼·입력에 포커스가 있으면 양보한다", () => {
        localStorage.setItem(STORAGE_KEYS.loginBootSeen, "1");
        const { onLogin } = renderLogin();
        fireEvent.keyDown(document, { key: "Enter" });
        expect(onLogin).toHaveBeenCalledTimes(1);

        screen.getByRole("button", LOGIN).focus();
        fireEvent.keyDown(document, { key: "Enter" });
        expect(onLogin).toHaveBeenCalledTimes(1);

        (document.activeElement as HTMLElement).blur();
        fireEvent.keyDown(document, { key: "Enter", ctrlKey: true });
        fireEvent.keyDown(document, { key: "Enter", isComposing: true });
        expect(onLogin).toHaveBeenCalledTimes(1);
    });

    it("연출 중에는 Enter 가 동작하지 않는다", () => {
        const { onLogin } = renderLogin();
        fireEvent.keyDown(document, { key: "Enter" });
        expect(onLogin).not.toHaveBeenCalled();
    });

    it("버튼을 누르면 로그인한다", () => {
        localStorage.setItem(STORAGE_KEYS.loginBootSeen, "1");
        const { onLogin } = renderLogin();
        fireEvent.click(screen.getByRole("button", LOGIN));
        expect(onLogin).toHaveBeenCalledOnce();
    });

    it("숨은 기능: 마지막 프롬프트에 login 을 치고 Enter 하면 로그인한다 (단축키와 겹치지 않음)", () => {
        localStorage.setItem(STORAGE_KEYS.loginBootSeen, "1");
        const { onLogin } = renderLogin();
        const input = screen.getByRole("textbox", { name: "터미널 명령 입력" });
        input.focus();
        fireEvent.change(input, { target: { value: "login" } });
        fireEvent.keyDown(input, { key: "Enter" });
        expect(onLogin).toHaveBeenCalledTimes(1);
    });

    it("연출 중에는 명령 입력칸을 쓸 수 없다", () => {
        renderLogin();
        expect(screen.getByRole("textbox", { name: "터미널 명령 입력", hidden: true })).toBeDisabled();
    });

    it("본 기록이 있어도 서버 HTML 과 첫 렌더가 같아 hydration 오류가 없고, 그 뒤 끝난 상태가 된다", async () => {
        localStorage.setItem(STORAGE_KEYS.loginBootSeen, "1");
        const ui = <LoginScreen errorMessage={null} hasJoinLink={false} onLogin={() => {}} />;
        const container = document.createElement("div");
        container.innerHTML = renderToString(ui);
        document.body.appendChild(container);
        // 서버는 저장소를 모르므로 연출 시작 상태로 그린다
        expect(container.textContent).toContain("[건너뛰기]");

        const onRecoverableError = vi.fn();
        const root = await act(async () => hydrateRoot(container, ui, { onRecoverableError }));
        expect(onRecoverableError).not.toHaveBeenCalled();
        expect(container.textContent).not.toContain("[건너뛰기]");
        act(() => root.unmount());
        container.remove();
    });
});
