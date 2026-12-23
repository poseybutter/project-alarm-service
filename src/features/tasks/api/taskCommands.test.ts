import { describe, it, expect, vi, beforeEach } from "vitest";

/** 업무 쓰기 명령 — 실패를 결과로 돌려주고, 삭제 실패 시 캘린더를 복구한다 */

const rpc = vi.hoisted(() => ({ setStatus: vi.fn() }));
const calendar = vi.hoisted(() => ({ sync: vi.fn(), remove: vi.fn() }));
const db = vi.hoisted(() => ({ result: { data: [{ id: 1 }] as unknown[] | null, error: null as unknown } }));

vi.mock("@/features/gamification/maple", () => ({ rpcSetTaskStatus: rpc.setStatus }));
vi.mock("./teamCalendarSync", () => ({ syncTaskToTeamCalendar: calendar.sync, deleteTaskFromTeamCalendar: calendar.remove }));
vi.mock("@/infrastructure/supabase/client", () => {
    const chain = { delete: () => chain, eq: () => chain, select: async () => db.result };
    return { supabase: { from: () => chain } };
});

import { deleteTask, setTaskStatus, statusErrorMessage, syncTeamCalendar } from "./taskCommands";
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

describe("deleteTask", () => {
    const confirmCalendarFailure = vi.fn();

    it("캘린더 정리 → 업무 삭제", async () => {
        expect(await deleteTask(1, "t", { confirmCalendarFailure })).toEqual({ ok: true });
        expect(calendar.remove).toHaveBeenCalledWith(1);
        expect(confirmCalendarFailure).not.toHaveBeenCalled();
    });

    it("캘린더 정리가 실패하면 묻고, 취소하면 지우지 않는다", async () => {
        calendar.remove.mockRejectedValueOnce(new Error("연결 끊김"));
        confirmCalendarFailure.mockResolvedValueOnce(false);
        expect(await deleteTask(1, "t", { confirmCalendarFailure })).toEqual({ ok: false, reason: "cancelled" });
        expect(confirmCalendarFailure).toHaveBeenCalledWith("연결 끊김");
    });

    it("0행 삭제는 실패로 보고 캘린더 일정을 복구한다", async () => {
        db.result = { data: [], error: null };
        expect(await deleteTask(1, "t", { confirmCalendarFailure })).toEqual({ ok: false, reason: "failed", message: TASK_MESSAGES.deleteFailed });
        expect(calendar.sync).toHaveBeenCalledWith(1);
    });

    it("복구까지 실패하면 두 문구를 함께 알린다", async () => {
        db.result = { data: null, error: { message: "x" } };
        calendar.sync.mockRejectedValueOnce(new Error("x"));
        const result = await deleteTask(1, "t", { confirmCalendarFailure });
        expect(result).toMatchObject({ ok: false, reason: "failed" });
        expect(result.ok === false && result.reason === "failed" && result.message).toContain(TASK_MESSAGES.calendarRestoreFailed);
    });
});
