import { describe, it, expect, vi, beforeEach } from "vitest";

/** 업무 쓰기 명령 — 실패를 결과로 돌려주고, 삭제 실패 시 캘린더를 복구한다 */

const rpc = vi.hoisted(() => ({ setStatus: vi.fn() }));
const calendar = vi.hoisted(() => ({ sync: vi.fn(), remove: vi.fn() }));
const db = vi.hoisted(() => ({ result: { data: [{ id: 1 }] as unknown[] | null, error: null as unknown }, remove: vi.fn(), update: vi.fn() }));

vi.mock("@/features/gamification/maple", () => ({ rpcSetTaskStatus: rpc.setStatus }));
vi.mock("./teamCalendarSync", () => ({ syncTaskToTeamCalendar: calendar.sync, deleteTaskFromTeamCalendar: calendar.remove }));
vi.mock("@/infrastructure/supabase/client", () => {
    const chain = {
        delete: () => {
            db.remove();
            return chain;
        },
        insert: () => ({ select: () => ({ single: async () => ({ data: { id: 7 }, error: null }) }) }),
        update: (payload: unknown) => {
            db.update(payload);
            return chain;
        },
        eq: () => chain,
        select: async () => db.result,
    };
    return { supabase: { from: () => chain } };
});

import { createTask, deleteTask, saveTask, setTaskStatus, statusErrorMessage, syncTeamCalendar } from "./taskCommands";
import type { TaskFormValues } from "../model/taskForm";
import { TASK_MESSAGES } from "../content/taskMessages";

beforeEach(() => {
    vi.clearAllMocks();
    db.result = { data: [{ id: 1 }], error: null };
    calendar.sync.mockResolvedValue({});
    calendar.remove.mockResolvedValue({});
});

describe("setTaskStatus", () => {
    it("성공하면 점수 결과, 실패하면 권한·일반 문구를 구분한다", async () => {
        rpc.setStatus.mockResolvedValueOnce({ scored: true });
        expect(await setTaskStatus({ id: 1, member: "A" }, "완료")).toEqual({ ok: true, value: { scored: true } });

        rpc.setStatus.mockRejectedValueOnce({ code: "42501" });
        expect(await setTaskStatus({ id: 1, member: "A" }, "완료")).toEqual({ ok: false, message: TASK_MESSAGES.statusForbidden });

        rpc.setStatus.mockRejectedValueOnce(new Error("network"));
        expect(await setTaskStatus({ id: 1, member: "A" }, "완료")).toEqual({ ok: false, message: TASK_MESSAGES.statusFailed });
        expect(statusErrorMessage({ code: "P0001" })).toBe(TASK_MESSAGES.statusForbidden);
    });
});

describe("syncTeamCalendar", () => {
    it("실패하면 서버 문구, 없으면 기본 문구", async () => {
        calendar.sync.mockRejectedValueOnce(new Error("토큰 만료"));
        expect(await syncTeamCalendar(1)).toEqual({ ok: false, message: "토큰 만료" });
        calendar.sync.mockRejectedValueOnce({});
        expect(await syncTeamCalendar(1)).toEqual({ ok: false, message: TASK_MESSAGES.calendarSyncFailed });
    });
});

describe("createTask", () => {
    const form = { member: "A", type: "유지보수", proj: "p", items: [], showOnTeamCalendar: true } as unknown as TaskFormValues;
    const owner = { teamId: "t", playerId: 1 };

    it("캘린더 응답을 기다리지 않고 결과를 돌려주고, 실패는 나중에 알린다", async () => {
        let fail!: (error: Error) => void;
        calendar.sync.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
        const settled = vi.fn();
        expect(await createTask(form, 1, owner, settled)).toEqual({ ok: true, warnings: [], score: null });
        expect(calendar.sync).toHaveBeenCalledWith(7);
        expect(settled).not.toHaveBeenCalled();
        fail(new Error("토큰 만료"));
        await vi.waitFor(() => expect(settled).toHaveBeenCalledWith([`토큰 만료 ${TASK_MESSAGES.calendarSyncMissing}`]));
    });
});

describe("deleteTask", () => {
    const confirmCalendarFailure = vi.fn();
    const onCalendar = { id: 1, show_on_team_calendar: true };
    const offCalendar = { id: 1, show_on_team_calendar: false };

    it("캘린더 정리 → 업무 삭제 순서", async () => {
        expect(await deleteTask(onCalendar, "t", { confirmCalendarFailure })).toEqual({ ok: true });
        expect(calendar.remove).toHaveBeenCalledWith(1);
        expect(calendar.remove.mock.invocationCallOrder[0]).toBeLessThan(db.remove.mock.invocationCallOrder[0]);
        expect(confirmCalendarFailure).not.toHaveBeenCalled();
    });

    it("캘린더 정리가 실패하면 묻고, 취소하면 지우지 않는다", async () => {
        calendar.remove.mockRejectedValueOnce(new Error("연결 끊김"));
        confirmCalendarFailure.mockResolvedValueOnce(false);
        expect(await deleteTask(onCalendar, "t", { confirmCalendarFailure })).toEqual({ ok: false, reason: "cancelled" });
        expect(confirmCalendarFailure).toHaveBeenCalledWith("연결 끊김");
        expect(db.remove).not.toHaveBeenCalled();
    });

    it("0행 삭제는 권한·이미 삭제 안내, 캘린더에 있던 업무만 일정을 복구한다", async () => {
        db.result = { data: [], error: null };
        expect(await deleteTask(onCalendar, "t", { confirmCalendarFailure })).toEqual({ ok: false, reason: "failed", message: TASK_MESSAGES.deleteNotFound });
        expect(calendar.sync).toHaveBeenCalledWith(1);
    });

    it("캘린더에 없던 업무는 삭제가 실패해도 일정을 만들지 않는다", async () => {
        db.result = { data: null, error: { message: "x" } };
        expect(await deleteTask(offCalendar, "t", { confirmCalendarFailure })).toEqual({ ok: false, reason: "failed", message: TASK_MESSAGES.deleteFailed });
        expect(calendar.sync).not.toHaveBeenCalled();
    });

    it("복구까지 실패하면 두 문구를 함께 알린다", async () => {
        db.result = { data: null, error: { message: "x" } };
        calendar.sync.mockRejectedValueOnce(new Error("x"));
        const result = await deleteTask(onCalendar, "t", { confirmCalendarFailure });
        expect(result).toMatchObject({ ok: false, reason: "failed" });
        expect(result.ok === false && result.reason === "failed" && result.message).toContain(TASK_MESSAGES.calendarRestoreFailed);
    });
});

describe("saveTask", () => {
    const form: TaskFormValues = {
        member: "A",
        type: "프로젝트",
        proj: "A",
        status: "완료",
        priority: "",
        issue: "",
        items: [{ text: "x", workload: 0 }],
        start: "2026-12-01",
        end: null,
        isPlan: false,
        isStarred: false,
        showOnTeamCalendar: true,
    };
    const task = { id: 1, member: "A", status: "진행중", show_on_team_calendar: true };

    it("행 수정 → 상태 RPC → 캘린더 동기화, 점수 결과를 돌려준다", async () => {
        rpc.setStatus.mockResolvedValueOnce({ levelUp: false });
        const result = await saveTask(task, "t", form, 7);
        expect(result).toEqual({ ok: true, warnings: [], score: { levelUp: false } });
        expect(db.update).toHaveBeenCalledWith(expect.objectContaining({ project_id: 7, end_date: "2026-12-01", show_on_team_calendar: true }));
        expect(calendar.sync).toHaveBeenCalledWith(1);
    });

    it("0행이면 실패, 상태·캘린더는 건드리지 않는다", async () => {
        db.result = { data: [], error: null };
        expect(await saveTask(task, "t", form, 7)).toEqual({ ok: false, message: TASK_MESSAGES.saveNotFound });
        expect(rpc.setStatus).not.toHaveBeenCalled();
        expect(calendar.sync).not.toHaveBeenCalled();
    });

    it("캘린더 표시를 끄면 일정을 지우고, 뒤따른 일 실패는 안내로 모은다", async () => {
        rpc.setStatus.mockRejectedValueOnce(new Error("x"));
        calendar.remove.mockRejectedValueOnce(new Error("연결 끊김"));
        const result = await saveTask(task, "t", { ...form, showOnTeamCalendar: false }, 7);
        expect(result.ok && result.warnings).toEqual([TASK_MESSAGES.statusAfterSaveFailed, `연결 끊김 ${TASK_MESSAGES.calendarRemoveLeft}`]);
        expect(calendar.sync).not.toHaveBeenCalled();
    });

    it("상태가 같으면 RPC 를 부르지 않는다", async () => {
        await saveTask(task, "t", { ...form, status: "진행중" }, 7);
        expect(rpc.setStatus).not.toHaveBeenCalled();
    });
});
