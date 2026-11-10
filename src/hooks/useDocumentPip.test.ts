import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { copyStyles, isDocumentPipSupported, useDocumentPip } from "./useDocumentPip";

/**
 * 퀘스트 미니창 훅 테스트.
 * 지원하지 않는 브라우저에서 버튼이 보이거나, 미니창을 닫은 뒤에도 열린 상태로 남으면
 * 사용자가 누를 수 없는 버튼·portal 이 생긴다.
 */

type FakePipWindow = Window & { fire: (type: string) => void };

function createFakePipWindow(): FakePipWindow {
    const doc = document.implementation.createHTMLDocument("pip");
    const listeners = new Map<string, () => void>();
    return {
        document: doc,
        innerWidth: 400,
        innerHeight: 600,
        focus: vi.fn(),
        close: vi.fn(),
        addEventListener: (type: string, fn: () => void) => listeners.set(type, fn),
        fire: (type: string) => listeners.get(type)?.(),
    } as unknown as FakePipWindow;
}

function installPipApi(win: Window) {
    const requestWindow = vi.fn().mockResolvedValue(win);
    Object.defineProperty(window, "documentPictureInPicture", {
        value: { requestWindow },
        configurable: true,
    });
    return requestWindow;
}

afterEach(() => {
    Reflect.deleteProperty(window, "documentPictureInPicture");
    document.head.innerHTML = "";
});

describe("isDocumentPipSupported", () => {
    it("API 가 없으면 false", () => {
        expect(isDocumentPipSupported()).toBe(false);
    });

    it("API 가 있으면 true", () => {
        installPipApi(createFakePipWindow());
        expect(isDocumentPipSupported()).toBe(true);
    });
});

describe("copyStyles", () => {
    it("stylesheet link 는 절대 주소로, style 태그는 그대로 복사한다", () => {
        document.head.innerHTML =
            '<link rel="stylesheet" href="/_next/static/app.css"><style>.a{color:red}</style><link rel="icon" href="/favicon.ico">';
        const target = document.implementation.createHTMLDocument("pip");

        copyStyles(target);

        const link = target.head.querySelector("link");
        expect(link?.getAttribute("href")).toBe(`${window.location.origin}/_next/static/app.css`);
        expect(target.head.querySelector("style")?.textContent).toBe(".a{color:red}");
        // 아이콘 등 stylesheet 가 아닌 link 는 복사하지 않는다
        expect(target.head.querySelectorAll("link")).toHaveLength(1);
    });
});

describe("useDocumentPip", () => {
    it("지원하지 않으면 supported=false 이고 open 은 null", async () => {
        const { result } = renderHook(() => useDocumentPip());
        expect(result.current.supported).toBe(false);
        await act(async () => {
            expect(await result.current.open({ width: 320, height: 440 })).toBeNull();
        });
        expect(result.current.pipWindow).toBeNull();
    });

    it("열면 pipWindow 가 생기고, 사용자가 창을 닫으면(pagehide) 비워진다", async () => {
        const win = createFakePipWindow();
        const requestWindow = installPipApi(win);
        const { result } = renderHook(() => useDocumentPip());

        await act(async () => {
            await result.current.open({ width: 320, height: 440 });
        });
        expect(requestWindow).toHaveBeenCalledWith({ width: 320, height: 440 });
        expect(result.current.pipWindow).toBe(win);
        expect(win.document.documentElement.lang).toBe("ko");

        act(() => win.fire("pagehide"));
        expect(result.current.pipWindow).toBeNull();
    });

    it("닫힐 때 사용자가 조절한 창 크기를 onClosed 로 알린다", async () => {
        const win = createFakePipWindow();
        installPipApi(win);
        const onClosed = vi.fn();
        const { result } = renderHook(() => useDocumentPip());

        await act(async () => {
            await result.current.open({ width: 320, height: 440 }, onClosed);
        });
        act(() => win.fire("pagehide"));
        expect(onClosed).toHaveBeenCalledWith({ width: 400, height: 600 });
    });

    it("이미 열려 있으면 새로 요청하지 않고 기존 창에 포커스한다", async () => {
        const win = createFakePipWindow();
        const requestWindow = installPipApi(win);
        const { result } = renderHook(() => useDocumentPip());

        await act(async () => {
            await result.current.open({ width: 320, height: 440 });
        });
        await act(async () => {
            await result.current.open({ width: 320, height: 440 });
        });
        expect(requestWindow).toHaveBeenCalledTimes(1);
        expect(win.focus).toHaveBeenCalledTimes(1);
    });

    it("close 는 미니창을 닫고 상태를 비운다", async () => {
        const win = createFakePipWindow();
        installPipApi(win);
        const { result } = renderHook(() => useDocumentPip());

        await act(async () => {
            await result.current.open({ width: 320, height: 440 });
        });
        act(() => result.current.close());
        expect(win.close).toHaveBeenCalled();
        expect(result.current.pipWindow).toBeNull();

    });
});
