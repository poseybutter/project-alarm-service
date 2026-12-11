import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { buildAccessibilityInboxItems, type InboxItem, type SeoulDay } from "@/shared/inboxRules";
import type { Accessibility } from "@/shared/types";

/**
 * 헤더 벨 — 점·숫자는 「확인할 일」만 세고, 업데이트(배포 기록)는 점을 띄우지 않는다.
 * 벨을 열어도 확인할 일은 사라지지 않는다 (상태가 바뀌어야 사라짐).
 */

const { mockUseInbox, mockUseNotifications, mockPush, mockMarkAllRead } = vi.hoisted(() => ({
    mockUseInbox: vi.fn(),
    mockUseNotifications: vi.fn(),
    mockPush: vi.fn(),
    mockMarkAllRead: vi.fn(),
}));

vi.mock("@/hooks/useInbox", () => ({ useInbox: () => mockUseInbox() }));
vi.mock("@/hooks/useNotifications", () => ({ useNotifications: () => mockUseNotifications() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mockPush }) }));

import NotificationButton from "./NotificationButton";

const TODAY: SeoulDay = { year: 2026, month: 11, day: 11, dow: 5 };

function acc(id: number, patch: Partial<Accessibility>): Accessibility {
    return {
        id,
        proj: `프로젝트${id}`,
        member: "나",
        start_date: null,
        end_date: "2026-12-15",
        inspection_status: "신청필요",
        note: null,
        ...patch,
    };
}

function setup(items: InboxItem[], { isAdmin = false, unread = 0 } = {}) {
    mockUseInbox.mockReturnValue({ items, isAdmin, refresh: vi.fn() });
    const notifications = Array.from({ length: Math.max(unread, 1) }, (_, i) => ({
        id: i + 1,
        version: `v0.3.${i}`,
        title: `v0.3.${i} 업데이트`,
        body: "",
        commit_sha: null,
        created_at: "2026-12-11T00:00:00Z",
    }));
    mockUseNotifications.mockReturnValue({
        notifications,
        unreadCount: unread,
        readIds: new Set(unread ? [] : notifications.map((n) => n.id)),
        markAllRead: mockMarkAllRead,
    });
    return render(<NotificationButton />);
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe("NotificationButton", () => {
    it("확인할 일이 없으면 업데이트가 있어도 점·숫자를 띄우지 않는다", () => {
        setup([], { unread: 3 });
        expect(screen.getByRole("button", { name: "알림" })).toBeTruthy();
        expect(screen.queryByText("3")).toBeNull();
    });

    it("확인할 일 개수를 띄우고, 열어도 항목이 남는다 (업데이트는 읽음 처리하지 않음)", () => {
        const items = buildAccessibilityInboxItems({ rows: [acc(1, {})], member: "나", includeTeam: false, today: TODAY });
        setup(items, { unread: 2 });
        fireEvent.click(screen.getByRole("button", { name: "확인할 일 1건" }));
        expect(screen.getByText("접근성 인증 신청이 필요해요")).toBeTruthy();
        expect(screen.getByText("D-4")).toBeTruthy();
        expect(mockMarkAllRead).not.toHaveBeenCalled();
    });

    it("항목을 누르면 처리할 화면으로 간다", () => {
        const items = buildAccessibilityInboxItems({ rows: [acc(1, {})], member: "나", includeTeam: false, today: TODAY });
        setup(items);
        fireEvent.click(screen.getByRole("button", { name: "확인할 일 1건" }));
        fireEvent.click(screen.getByText("접근성 인증 신청이 필요해요"));
        expect(mockPush).toHaveBeenCalledWith("/manage?tab=accessibility");
    });

    it("관리자는 내 것과 팀(담당자 이름 포함)을 나눠 본다", () => {
        const items = buildAccessibilityInboxItems({
            rows: [acc(1, {}), acc(2, { member: "다른사람" })],
            member: "나",
            includeTeam: true,
            today: TODAY,
        });
        setup(items, { isAdmin: true });
        fireEvent.click(screen.getByRole("button", { name: "확인할 일 2건" }));
        expect(screen.getByText("내 것")).toBeTruthy();
        expect(screen.getByText("팀")).toBeTruthy();
        expect(screen.getByText("프로젝트2 · 다른사람 · 신청필요")).toBeTruthy();
    });

    it("업데이트 탭을 열 때만 읽음 처리한다", () => {
        setup([], { unread: 1 });
        fireEvent.click(screen.getByRole("button", { name: "알림" }));
        expect(screen.getByText("지금 챙길 일이 없어요 🎉")).toBeTruthy();
        fireEvent.click(screen.getByRole("tab", { name: /업데이트/ }));
        expect(mockMarkAllRead).toHaveBeenCalledTimes(1);
        expect(screen.getByText("v0.3.0 업데이트")).toBeTruthy();
    });
});
