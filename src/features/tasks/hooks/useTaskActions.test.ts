import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { Task } from "@/shared/types";
import { useTaskActions } from "./useTaskActions";

/** 업무 쓰기 → 안내·연출 연결 */

const mocks = vi.hoisted(() => ({ setTaskStatus: vi.fn(), syncTeamCalendar: vi.fn(), deleteTask: vi.fn() }));
vi.mock("../api/taskCommands", () => mocks);

const tasks = [
    { id: 1, member: "지우", status: "진행중", priority: null, show_on_team_calendar: false },
    { id: 2, member: "지우", status: "진행중", priority: "긴급", show_on_team_calendar: true },
] as unknown as Task[];

function setup() {
    const ui = { showToast: vi.fn(), requestConfirm: vi.fn().mockResolvedValue(true), celebrateScore: vi.fn() };
    const reload = vi.fn();
    const onDeleted = vi.fn();
    const { result } = renderHook(() =>
        useTaskActions({ tasks, teamId: "t1", canWrite: true, ui, reloadAfterScore: reload, reloadAfterDelete: reload, onDeleted }),
    );
    return { actions: result.current, ui, reload, onDeleted };
}

beforeEach(() => {
    vi.clearAllMocks();
    mocks.setTaskStatus.mockResolvedValue({ ok: true, value: { scored: true, sign: 1, amount: 100, levelUp: false } });
    mocks.syncTeamCalendar.mockResolvedValue({ ok: true });
});

describe("useTaskActions", () => {
    it("캘린더에 표시하지 않은 업무는 상태를 바꿔도 동기화하지 않는다", async () => {
        const { actions, reload } = setup();
        act(() => actions.changeTaskStatus(1, "대기"));
        await waitFor(() => expect(reload).toHaveBeenCalled());
        expect(mocks.syncTeamCalendar).not.toHaveBeenCalled();
    });

    it("표시한 업무는 동기화하고, 점수는 긴급 연출로", async () => {
        const { actions, ui } = setup();
        act(() => actions.changeTaskStatus(2, "완료", { x: 1, y: 2 }));
        await waitFor(() => expect(mocks.syncTeamCalendar).toHaveBeenCalledWith(2));
        expect(ui.celebrateScore).toHaveBeenCalledWith(expect.objectContaining({ amount: 100 }), "urgent", { x: 1, y: 2 });
    });

    it("저장 뒤 실패 안내는 확인을 눌러야 닫히는 알림으로 띄운다", () => {
        const { actions, ui } = setup();
        act(() => actions.taskSaved({ warnings: ["캘린더 실패"], levelUp: false, newLevel: null }));
        expect(ui.requestConfirm).toHaveBeenCalledWith(expect.objectContaining({ notice: true, body: "캘린더 실패" }));
    });

    it("삭제 확인을 취소하면 지우지 않는다", async () => {
        const { actions, ui, onDeleted } = setup();
        ui.requestConfirm.mockResolvedValue(false);
        await expect(actions.deleteTask(1)).resolves.toBe(false);
        expect(mocks.deleteTask).not.toHaveBeenCalled();
        expect(onDeleted).not.toHaveBeenCalled();
    });
});
