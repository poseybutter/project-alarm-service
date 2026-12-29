import { supabase } from "@/infrastructure/supabase/client";
import type { Task } from "@/shared/types";
import { rpcSetTaskStatus, type ScoreOutcome } from "@/features/gamification/maple";
import { TASK_MESSAGES } from "../content/taskMessages";
import { describeDbError } from "@/shared/utils/dbError";
import { formToInsert, formToUpdate, type TaskFormValues } from "../model/taskForm";
import { deleteTaskFromTeamCalendar, syncTaskToTeamCalendar } from "./teamCalendarSync";

/**
 * 업무 쓰기 명령 — 화면은 결과만 받아 안내한다. 예외를 던지지 않고 결과로 돌려준다.
 * 상태 변경은 점수 반영 때문에 RPC 로만 한다 (DB 가 직접 변경을 막는다, 설계 결정 D1).
 */

export type CommandResult<T = undefined> = { ok: true; value: T } | { ok: false; message: string };

function errorMessage(error: unknown, fallback: string) {
    return error instanceof Error && error.message ? error.message : fallback;
}

/** 권한 거부는 RLS(42501)·함수의 명시적 예외(P0001). 그 밖의 실패까지 권한 문제로 알리지 않는다 */
export function statusErrorMessage(error: unknown) {
    const code = (error as { code?: string } | null)?.code;
    return code === "42501" || code === "P0001" ? TASK_MESSAGES.statusForbidden : TASK_MESSAGES.statusFailed;
}

export async function setTaskStatus(
    task: Pick<Task, "id" | "member">,
    status: string,
): Promise<CommandResult<ScoreOutcome>> {
    try {
        return { ok: true, value: await rpcSetTaskStatus(task.id, status, task.member) };
    } catch (error) {
        return { ok: false, message: statusErrorMessage(error) };
    }
}

/** 팀 캘린더에 다시 올린다. 실패하면 안내 문구 */
export async function syncTeamCalendar(taskId: number): Promise<CommandResult> {
    try {
        await syncTaskToTeamCalendar(taskId);
        return { ok: true, value: undefined };
    } catch (error) {
        return { ok: false, message: errorMessage(error, TASK_MESSAGES.calendarSyncFailed) };
    }
}

export type DeleteTaskResult = { ok: true } | { ok: false; reason: "cancelled" } | { ok: false; reason: "failed"; message: string };

/**
 * 팀 캘린더 일정 → 업무 순으로 지운다 (캘린더 정리에 업무 조회가 필요해서).
 * 캘린더 정리가 실패하면 `confirmCalendarFailure` 로 계속할지 묻는다.
 * 업무 삭제가 실패하면, 삭제 전에 팀 캘린더에 올라가 있던 업무만 일정을 복구한다
 * (복구 동기화는 캘린더 공개를 켜므로, 비공개 업무를 복구하면 사용자의 설정과 달리 공개된다).
 */
export async function deleteTask(
    task: Pick<Task, "id" | "show_on_team_calendar">,
    teamId: string,
    { confirmCalendarFailure }: { confirmCalendarFailure: (message: string) => Promise<boolean> },
): Promise<DeleteTaskResult> {
    const taskId = task.id;
    try {
        await deleteTaskFromTeamCalendar(taskId);
    } catch (error) {
        const proceed = await confirmCalendarFailure(errorMessage(error, TASK_MESSAGES.calendarDeleteFailed));
        if (!proceed) return { ok: false, reason: "cancelled" };
    }
    const { data, error } = await supabase.from("tasks").delete().eq("id", taskId).eq("team_id", teamId).select("id");
    // 0행 삭제(권한 없음·이미 삭제됨)도 실패로 본다
    if (error || !data?.length) {
        const message = error ? TASK_MESSAGES.deleteFailed : TASK_MESSAGES.deleteNotFound;
        if (!task.show_on_team_calendar) return { ok: false, reason: "failed", message };
        const restored = await syncTeamCalendar(taskId);
        return { ok: false, reason: "failed", message: restored.ok ? message : `${message} ${TASK_MESSAGES.calendarRestoreFailed}` };
    }
    return { ok: true };
}

export type SaveTaskResult =
    | { ok: false; message: string }
    | {
          ok: true;
          /** 저장은 됐지만 뒤따른 일이 실패한 안내 (상태 변경·캘린더) — 창을 닫고 알린다 */
          warnings: string[];
          /** 화면 연출용 점수 결과 (상태가 바뀐 경우) */
          score: ScoreOutcome | null;
      };

/**
 * 업무 수정 저장 — 업무 행 수정(0행은 실패) → 상태가 바뀌었으면 RPC → 팀 캘린더 반영(켜면 동기화, 끄면 일정 삭제).
 * 수정 행 갱신이 실패하면 아무것도 바꾸지 않은 채 실패를 돌려준다.
 */
export async function saveTask(
    task: Pick<Task, "id" | "member" | "status" | "show_on_team_calendar">,
    teamId: string,
    form: TaskFormValues,
    projectId: number,
): Promise<SaveTaskResult> {
    const { data, error } = await supabase.from("tasks").update(formToUpdate(form, projectId)).eq("id", task.id).eq("team_id", teamId).select("id");
    if (error) return { ok: false, message: describeDbError("task-update", error, TASK_MESSAGES.saveFailed) };
    // RLS 로 막히면 오류 없이 0행이 갱신된다
    if (!data?.length) return { ok: false, message: TASK_MESSAGES.saveNotFound };

    const warnings: string[] = [];
    let score: ScoreOutcome | null = null;
    if (form.status && form.status !== task.status) {
        const status = await setTaskStatus(task, form.status);
        if (status.ok) score = status.value;
        else warnings.push(TASK_MESSAGES.statusAfterSaveFailed);
    }

    if (!form.showOnTeamCalendar && task.show_on_team_calendar) {
        try {
            await deleteTaskFromTeamCalendar(task.id);
        } catch (err) {
            warnings.push(`${errorMessage(err, TASK_MESSAGES.calendarDeleteFailed)} ${TASK_MESSAGES.calendarRemoveLeft}`);
        }
    } else if (form.showOnTeamCalendar) {
        const sync = await syncTeamCalendar(task.id);
        if (!sync.ok) warnings.push(`${sync.message} ${TASK_MESSAGES.calendarSyncStale}`);
    }
    return { ok: true, warnings, score };
}

/**
 * 새 업무 등록 — 행이 저장되면 바로 결과를 돌려준다. 팀 캘린더는 응답이 늦어도 창이 잠기지 않게 뒤에서 올리고,
 * 끝나면 `onCalendarSettled` 로 알린다 (실패하면 안내 문구가 담긴다. 캘린더에 표시하지 않는 업무는 부르지 않는다).
 */
export async function createTask(
    form: TaskFormValues,
    projectId: number,
    owner: { teamId: string; playerId: number | null },
    onCalendarSettled: (warnings: string[]) => void,
): Promise<SaveTaskResult> {
    const { data, error } = await supabase.from("tasks").insert([formToInsert(form, projectId, owner)]).select("id").single();
    if (error) return { ok: false, message: describeDbError("task-insert", error, TASK_MESSAGES.createFailed) };

    if (form.showOnTeamCalendar) {
        void syncTeamCalendar(data.id).then((sync) => onCalendarSettled(sync.ok ? [] : [`${sync.message} ${TASK_MESSAGES.calendarSyncMissing}`]));
    }
    return { ok: true, warnings: [], score: null };
}
