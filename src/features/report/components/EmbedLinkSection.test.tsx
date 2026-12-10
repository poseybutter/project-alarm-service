import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "@/features/report/api/embedStudioApi";
import EmbedLinkSection from "./EmbedLinkSection";

vi.mock("@/features/report/api/embedStudioApi", () => ({
    fetchEmbedTokens: vi.fn(),
    issueEmbedToken: vi.fn(),
    revokeEmbedToken: vi.fn(),
}));

const week = { from: "2026-12-03", to: "2026-12-10" };

function renderSection(offset = 0) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
        <QueryClientProvider client={client}>
            <EmbedLinkSection teamId="t1" offset={offset} />
        </QueryClientProvider>,
    );
}

beforeEach(() => {
    vi.mocked(api.fetchEmbedTokens).mockReset();
    vi.mocked(api.issueEmbedToken).mockReset();
});

describe("EmbedLinkSection 주별 링크", () => {
    it("이 주 링크가 없으면 발급 안내, 발급하면 그 주 offset 으로 요청하고 주소를 보여 준다", async () => {
        vi.mocked(api.fetchEmbedTokens).mockResolvedValue({ tokens: [], period: week });
        vi.mocked(api.issueEmbedToken).mockResolvedValue({ token: "T".repeat(43), id: 7, createdAt: "2026-12-10T00:00:00Z", period: week });
        renderSection(-1);
        expect(await screen.findByText("12/3(목) ~ 12/10(목) 리포트 주소")).toBeInTheDocument();
        expect(screen.getByText(/이 주 링크가 아직 없어요/)).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "이 주 주소 발급" }));
        await waitFor(() => expect(api.issueEmbedToken).toHaveBeenCalledWith("t1", -1));
        expect(await screen.findByLabelText("노션 임베드 주소")).toHaveValue(`${window.location.origin}/embed/report/${"T".repeat(43)}`);
    });

    it("이 주 링크는 위에, 다른 주·자동 링크는 접힌 목록에", async () => {
        vi.mocked(api.fetchEmbedTokens).mockResolvedValue({
            period: week,
            tokens: [
                { id: 1, period: null, createdAt: "2026-12-01T00:00:00Z", lastUsedAt: null },
                { id: 2, period: week, createdAt: "2026-12-04T00:00:00Z", lastUsedAt: null },
                { id: 3, period: { from: "2026-11-26", to: "2026-12-03" }, createdAt: "2026-11-27T00:00:00Z", lastUsedAt: null },
            ],
        });
        renderSection();
        expect(await screen.findByRole("button", { name: "다시 발급" })).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: /다른 주 링크 2개/ }));
        expect(screen.getByText("이번 기간(자동) · 예전 링크")).toBeInTheDocument();
        expect(screen.getByText("11/26(목) ~ 12/3(목)")).toBeInTheDocument();
    });
});
