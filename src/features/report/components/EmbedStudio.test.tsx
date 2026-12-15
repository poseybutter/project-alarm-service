import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EmbedStudioData } from "@/features/report/api/embedStudioApi";
import EmbedStudio from "./EmbedStudio";

const data: EmbedStudioData = {
    teamName: "팀",
    period: { from: "2026-12-03", to: "2026-12-10" },
    tasks: [
        {
            id: 1,
            member: "김",
            type: "프로젝트",
            proj: "A몰",
            content: "화면 작업",
            content_items: null,
            status: "진행중",
            issue: null,
            is_plan: false,
            is_starred: false,
            start_date: null,
            end_date: null,
            work_start: null,
            work_end: null,
        },
    ],
    memberOrder: ["김"],
    styles: {},
    updatedAt: null,
    previous: null,
    ended: false,
    snapshotAt: null,
};

const { mockFetch, mockRetake } = vi.hoisted(() => ({ mockFetch: vi.fn(), mockRetake: vi.fn() }));

vi.mock("@/features/report/api/embedStudioApi", () => ({
    fetchEmbedStudio: (...args: unknown[]) => mockFetch(...args),
    retakeEmbedSnapshot: (...args: unknown[]) => mockRetake(...args),
    putEmbedStyles: vi.fn(),
    fetchEmbedTokens: vi.fn(async () => ({ tokens: [], period: { from: "2026-12-03", to: "2026-12-10" } })),
    issueEmbedToken: vi.fn(),
    revokeEmbedToken: vi.fn(),
}));

function renderStudio() {
    const onClose = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
        <QueryClientProvider client={client}>
            <EmbedStudio teamId="t1" offset={0} onClose={onClose} />
        </QueryClientProvider>,
    );
    return onClose;
}

beforeEach(() => {
    mockFetch.mockReset();
    mockFetch.mockResolvedValue(data);
    mockRetake.mockReset();
    mockRetake.mockResolvedValue({ takenAt: "2026-12-11T15:05:00Z", period: data.period });
});

afterEach(() => vi.restoreAllMocks());

describe("EmbedStudio 바깥 클릭으로 닫기", () => {
    it("바깥(배경)을 누르면 닫힌다", async () => {
        const onClose = renderStudio();
        await screen.findByText("A몰");
        const backdrop = screen.getByRole("dialog", { name: "임베드" });
        fireEvent.mouseDown(backdrop);
        fireEvent.click(backdrop);
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("안에서 누르기 시작해 바깥에서 뗀 경우(드래그)는 닫지 않는다", async () => {
        const onClose = renderStudio();
        await screen.findByText("A몰");
        const backdrop = screen.getByRole("dialog", { name: "임베드" });
        fireEvent.mouseDown(screen.getByText("A몰"));
        fireEvent.click(backdrop);
        expect(onClose).not.toHaveBeenCalled();
    });

    it("저장하지 않은 꾸밈이 있으면 확인을 받고, 취소하면 닫지 않는다", async () => {
        const onClose = renderStudio();
        await screen.findByText("A몰");
        // 프로젝트 배지를 바꿔 저장 안 된 상태로 만든다
        fireEvent.click(screen.getByRole("button", { name: "프로젝트 A몰 메뉴" }));
        fireEvent.click(screen.getByRole("button", { name: "New" }));
        const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
        const backdrop = screen.getByRole("dialog", { name: "임베드" });
        fireEvent.mouseDown(backdrop);
        fireEvent.click(backdrop);
        expect(confirm).toHaveBeenCalledOnce();
        expect(onClose).not.toHaveBeenCalled();
    });
});

describe("EmbedStudio 끝난 기간 저장본 (db/V95)", () => {
    it("진행 중인 기간은 지금 상태로 보인다는 안내만, 다시 저장 버튼 없음", async () => {
        renderStudio();
        await screen.findByText("A몰");
        expect(screen.getByText(/진행 중인 기간이라 지금 업무 상태로 보여요/)).toBeTruthy();
        expect(screen.queryByRole("button", { name: /지금 상태로/ })).toBeNull();
    });

    it("저장본이 있으면 저장 시각을 보여 주고, 확인 후 다시 저장한 뒤 다시 불러온다", async () => {
        mockFetch.mockResolvedValue({ ...data, ended: true, snapshotAt: "2026-12-10T15:05:00Z" });
        renderStudio();
        await screen.findByText("A몰");
        // 저장 시각은 브라우저 시간대와 무관하게 KST (15:05Z → 12/11 00:05)
        expect(screen.getByText(/00:05 저장본 · 업무를 고쳐도 이 주 임베드는 바뀌지 않아요/)).toBeTruthy();
        const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
        fireEvent.click(screen.getByRole("button", { name: "지금 상태로 다시 저장" }));
        expect(confirm).toHaveBeenCalledOnce();
        await waitFor(() => expect(mockRetake).toHaveBeenCalledWith("t1", 0, data.period));
        await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));
    });

    it("끝났는데 저장본이 없으면 지금 상태로 저장을 권하고, 취소하면 저장하지 않는다", async () => {
        mockFetch.mockResolvedValue({ ...data, ended: true, snapshotAt: null });
        renderStudio();
        await screen.findByText("A몰");
        expect(screen.getByText("아직 저장본이 없어 지금 업무 상태로 보여요")).toBeTruthy();
        vi.spyOn(window, "confirm").mockReturnValue(false);
        fireEvent.click(screen.getByRole("button", { name: "지금 상태로 저장" }));
        expect(mockRetake).not.toHaveBeenCalled();
    });
});
