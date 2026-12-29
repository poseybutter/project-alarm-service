import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TaskCreateDialog } from "./TaskCreateDialog";

/** 새 업무 창 실제 연결 — 담당자 후보, 필수값, 등록 */

const mocks = vi.hoisted(() => ({ createTask: vi.fn(), auth: { role: "member" } }));

vi.mock("@/components/AuthProvider", () => ({
    useAuth: () => ({
        teamId: "t1",
        canWrite: true,
        member: "지우",
        role: mocks.auth.role,
        assignableMemberOptions: [
            { id: 1, name: "하늘" },
            { id: 2, name: "지우" },
        ],
    }),
}));
vi.mock("../../api/taskCommands", () => ({ createTask: mocks.createTask }));
vi.mock("../../hooks/useTaskProjects", () => ({
    useTaskProjects: () => ({ data: [{ id: 1, name: "기관 홈페이지", members: ["지우"], is_archived: false }], isError: false, refetch: vi.fn() }),
}));

function fill() {
    fireEvent.click(screen.getByRole("radio", { name: "유지보수" }));
    fireEvent.focus(screen.getByRole("combobox"));
    fireEvent.click(screen.getByRole("option", { name: "기관 홈페이지" }));
    fireEvent.change(screen.getByLabelText("시작일"), { target: { value: "2026-12-01" } });
}

describe("TaskCreateDialog", () => {
    beforeEach(() => {
        mocks.createTask.mockReset();
        mocks.auth.role = "member";
    });

    it("관리자가 아니면 본인만 담당자로 고를 수 있고, 상태·팀 캘린더 입력은 없다", () => {
        render(<TaskCreateDialog onCreated={vi.fn()} onClose={vi.fn()} />);
        expect(screen.getByRole("radio", { name: "지우" })).toBeChecked();
        expect(screen.queryByRole("radio", { name: "하늘" })).toBeNull();
        expect(screen.queryByRole("radio", { name: "대기" })).toBeNull();
        expect(screen.queryByRole("switch", { name: /팀 캘린더/ })).toBeNull();
    });

    it("필수값이 없으면 등록하지 않는다", () => {
        render(<TaskCreateDialog onCreated={vi.fn()} onClose={vi.fn()} />);
        fireEvent.click(screen.getByRole("button", { name: "등록하기" }));
        expect(mocks.createTask).not.toHaveBeenCalled();
        expect(screen.getByText("구분을 골라 주세요")).toBeTruthy();
    });

    it("등록하면 안내를 넘기고 닫는다", async () => {
        mocks.createTask.mockResolvedValue({ ok: true, warnings: ["캘린더"], score: null });
        const onCreated = vi.fn();
        const onClose = vi.fn();
        render(<TaskCreateDialog onCreated={onCreated} onClose={onClose} />);
        fill();
        fireEvent.click(screen.getByRole("button", { name: "등록하기" }));
        await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
        expect(mocks.createTask).toHaveBeenCalledWith(expect.objectContaining({ member: "지우", type: "유지보수", proj: "기관 홈페이지" }), 1, { teamId: "t1", playerId: 2 }, expect.any(Function));
        expect(onCreated).toHaveBeenCalledWith({ warnings: ["캘린더"], levelUp: false, newLevel: null });
    });

    it("등록에 실패하면 창을 열어 두고 이유를 보여 준다", async () => {
        mocks.createTask.mockResolvedValue({ ok: false, message: "업무 등록에 실패했어요" });
        const onClose = vi.fn();
        render(<TaskCreateDialog onCreated={vi.fn()} onClose={onClose} />);
        fill();
        fireEvent.click(screen.getByRole("button", { name: "등록하기" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("업무 등록에 실패했어요");
        expect(onClose).not.toHaveBeenCalled();
    });
});
