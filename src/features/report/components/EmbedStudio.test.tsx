import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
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
};

vi.mock("@/features/report/api/embedStudioApi", () => ({
    fetchEmbedStudio: vi.fn(async () => data),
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
