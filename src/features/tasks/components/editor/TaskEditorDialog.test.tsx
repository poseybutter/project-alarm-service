import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Task } from "@/shared/types";
import { TaskEditorDialog } from "./TaskEditorDialog";

/** 업무 수정 창 실제 연결 — 저장 완료와 창 닫기 */

const mocks = vi.hoisted(() => ({ saveTask: vi.fn() }));

vi.mock("@/components/AuthProvider", () => ({ useAuth: () => ({ teamId: "t1", canWrite: true }) }));
vi.mock("../../api/taskCommands", () => ({ saveTask: mocks.saveTask }));
vi.mock("../../hooks/useTaskProjects", () => ({
    useTaskProjects: () => ({ data: [{ id: 1, name: "기관 홈페이지", members: ["지우"], is_archived: false }], isError: false, refetch: vi.fn() }),
}));

const task = { id: 9, member: "지우", proj: "기관 홈페이지", status: "진행중", content_items: [{ text: "첫 줄", workload: 0 }], start_date: "2026-12-01" } as unknown as Task;

describe("TaskEditorDialog", () => {
    it("저장 중에 사라진 창은 저장이 끝나도 onClose 를 다시 부르지 않는다", async () => {
        let finish: (value: unknown) => void = () => {};
        mocks.saveTask.mockReturnValue(new Promise((resolve) => (finish = resolve)));
        const onSaved = vi.fn();
        const onClose = vi.fn();
        const { unmount } = render(<TaskEditorDialog task={task} onSaved={onSaved} onClose={onClose} />);
        fireEvent.click(screen.getByRole("button", { name: "저장하기" }));
        unmount();
        finish({ ok: true, warnings: [], score: null });
        await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
        expect(onClose).not.toHaveBeenCalled();
    });
});
