import { NextResponse, type NextRequest } from "next/server";
import {
    createServiceSupabaseClient,
    getServerUserRole,
} from "@/infrastructure/supabase/server";
import {
    deleteTeamCalendarTaskEvent,
    getTeamCalendarAccessToken,
    type GoogleCalendarConnection,
    type TeamCalendarTaskInput,
    TeamCalendarNotConfiguredError,
    TeamCalendarPartialSyncError,
    TeamCalendarSyncError,
    syncTeamCalendarTaskEvents,
} from "@/infrastructure/google-calendar";
import { internalErrorResponse } from "@/shared/server/apiResponse";
import { hasAdminPermission } from "@/features/admin/server/adminRepository";
import {
    consumeSharedRateLimit,
    rateLimitResponse,
    requestRateLimitKey,
} from "@/shared/server/rateLimit";
import { resolveTeamMember } from "@/features/identity/server/identityRepository";
import { loadEnabledTeamModules } from "@/features/team-context/server/teamModules";

type RouteContext = {
    params: Promise<{ id: string }>;
};

async function canManageTask(params: {
    teamId: string;
    playerName?: string | null;
    taskMember?: string | null;
}) {
    if (params.playerName && params.playerName === params.taskMember) return true;
    return hasAdminPermission(params.teamId, "integrations.manage");
}

async function loadTeamCalendarContext(
    supabase: ReturnType<typeof createServiceSupabaseClient>,
    teamId: string,
    member?: string | null,
    existingCalendarId?: string | null,
) {
    const { data: setting, error: settingError } = await supabase
        .from("agent_team_calendar_settings")
        .select("calendar_id, connection_email")
        .eq("team_id", teamId)
        .maybeSingle();
    if (settingError) throw settingError;
    if (!setting?.calendar_id || !setting.connection_email) {
        throw new TeamCalendarNotConfiguredError("팀 캘린더 ID가 설정되어 있지 않습니다");
    }

    let calendarId = existingCalendarId || null;
    if (!calendarId && member) {
        const { data: memberCalendar, error: memberCalendarError } =
            await supabase
                .from("agent_member_calendar_settings")
                .select("calendar_id")
                .eq("team_id", teamId)
                .eq("member", member)
                .maybeSingle();
        if (memberCalendarError) throw memberCalendarError;
        calendarId = memberCalendar?.calendar_id ?? null;
    }
    if (!calendarId) {
        throw new TeamCalendarNotConfiguredError(
            "담당자별 캘린더 ID가 설정되어 있지 않습니다",
        );
    }

    const { data: connection, error: connectionError } = await supabase
        .from("agent_calendar_connections")
        .select("member, email, access_token, refresh_token, expires_at")
        .eq("team_id", teamId)
        .eq("email", setting.connection_email)
        .maybeSingle();
    if (connectionError) throw connectionError;
    if (!connection) {
        throw new TeamCalendarSyncError(
            "팀 캘린더 연결 계정을 찾을 수 없습니다",
        );
    }

    const accessToken = await getTeamCalendarAccessToken(
        supabase,
        teamId,
        connection as GoogleCalendarConnection,
    );

    return {
        calendarId,
        sharedCalendarId: setting.calendar_id as string,
        accessToken,
    };
}

async function loadTask(
    supabase: ReturnType<typeof createServiceSupabaseClient>,
    id: number,
) {
    const { data, error } = await supabase
        .from("tasks")
        .select(
            "id, team_id, member, proj, content, content_items, status, start_date, end_date, show_on_team_calendar, team_calendar_event_id, team_calendar_item_event_ids, team_calendar_id",
        )
        .eq("id", id)
        .maybeSingle();
    if (error) throw error;
    return data as (TeamCalendarTaskInput & { team_id: string }) | null;
}

export async function POST(_req: NextRequest, context: RouteContext) {
    const { id: rawId } = await context.params;
    const taskId = Number(rawId);
    if (!Number.isFinite(taskId)) {
        return NextResponse.json({ message: "Invalid task id" }, { status: 400 });
    }

    const supabase = createServiceSupabaseClient();
    let authorizedTeamId: string | null = null;
    // 부분 실패 시 진행분을 어느 캘린더 것으로 저장할지 판단하는 데 쓴다.
    let syncTarget: {
        calendarId: string;
        accessToken: string;
        previousCalendarId: string | null;
        previousEventIds: string[];
    } | null = null;

    try {
        const task = await loadTask(supabase, taskId);
        if (!task) {
            return NextResponse.json({ message: "Task not found" }, { status: 404 });
        }
        const { user, role } = await getServerUserRole(task.team_id);
        if (!user?.email || !role) {
            return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
        }
        // 업무 저장마다 Google API 동기화가 돌므로 남용을 막는다 (저장·삭제 합산).
        const rate = await consumeSharedRateLimit(
            requestRateLimitKey(_req, "team-calendar-task-sync", user.email),
            { limit: 60, windowMs: 60 * 1000 },
        );
        if (!rate.allowed) return rateLimitResponse(rate.retryAfterSeconds);
        const member = await resolveTeamMember(supabase, user.email, task.team_id);
        if (
            !(await canManageTask({
                teamId: task.team_id,
                playerName: member?.name,
                taskMember: task.member,
            }))
        ) {
            return NextResponse.json({ message: "Forbidden" }, { status: 403 });
        }
        // 업무 모듈이 꺼진 팀은 동기화하지 않는다 (service_role 은 db/V80 RLS 모듈 가드를 거치지 않는다)
        if (!(await loadEnabledTeamModules(supabase, task.team_id)).has("tasks")) {
            return NextResponse.json({ message: "업무 관리를 쓰지 않는 팀입니다" }, { status: 403 });
        }
        // 권한 확인 후에만 설정 — catch 에서 이 팀 업무의 동기화 오류를 기록한다
        authorizedTeamId = task.team_id;

        const [{ calendarId, sharedCalendarId, accessToken }, memberSortOrder] =
            await Promise.all([
                loadTeamCalendarContext(
                    supabase,
                    task.team_id,
                    task.member,
                    task.team_calendar_id,
                ),
                supabase
                    .from("players")
                    .select("sort_order")
                    .eq("team_id", task.team_id)
                    .eq("name", task.member)
                    .maybeSingle()
                    .then(({ data }) => data?.sort_order as number | null ?? null),
            ]);
        const taskWithOrder = { ...task, member_sort_order: memberSortOrder };
        // 항목 일정만 있는 업무는 base ID가 null 이므로, 항목 ID까지 함께 봐야
        // 캘린더가 바뀔 때 이전 캘린더의 일정이 남지 않는다.
        const previousEventIds = [
            task.team_calendar_event_id,
            ...(task.team_calendar_item_event_ids ?? []),
        ].filter((id): id is string => Boolean(id));
        const previousCalendarId =
            previousEventIds.length > 0 &&
            (!task.team_calendar_id || task.team_calendar_id !== calendarId)
                ? task.team_calendar_id || sharedCalendarId
                : null;
        syncTarget = {
            calendarId,
            accessToken,
            previousCalendarId,
            previousEventIds,
        };
        const synced = await syncTeamCalendarTaskEvents({
            accessToken,
            calendarId,
            // 캘린더가 바뀌었으면 이전 이벤트 ID는 새 캘린더에서 쓸 수 없다.
            task: previousCalendarId
                ? {
                      ...taskWithOrder,
                      team_calendar_event_id: null,
                      team_calendar_item_event_ids: null,
                  }
                : taskWithOrder,
        });

        const { error } = await supabase
            .from("tasks")
            .update({
                show_on_team_calendar: true,
                team_calendar_event_id: synced.baseEventId,
                team_calendar_item_event_ids: synced.itemEventIds.length
                    ? synced.itemEventIds
                    : null,
                team_calendar_id: calendarId,
                team_calendar_synced_at: new Date().toISOString(),
                team_calendar_sync_error: null,
            })
            .eq("team_id", task.team_id)
            .eq("id", taskId);
        if (error) throw error;

        // 이전 캘린더 정리는 새 일정과 DB 갱신이 모두 끝난 뒤에 한다.
        // 먼저 지우면 동기화가 실패했을 때 지워진 ID 만 DB 에 남는다.
        if (previousCalendarId) {
            for (const staleId of previousEventIds) {
                await deleteTeamCalendarTaskEvent({
                    accessToken,
                    calendarId: previousCalendarId,
                    eventId: staleId,
                });
            }
        }

        return NextResponse.json({
            synced: true,
            eventId: synced.baseEventId,
            itemEventIds: synced.itemEventIds,
            htmlLink: synced.htmlLink,
        });
    } catch (error) {
        // 설정 누락·기간 누락처럼 사용자가 고칠 수 있는 사유는 그대로 알려준다.
        const actionable = error instanceof TeamCalendarSyncError;
        const message = actionable
            ? error.message
            : "팀 캘린더 동기화에 실패했습니다.";
        if (authorizedTeamId) {
            // 중간까지 만들어진 이벤트 ID 를 저장해야 다음 시도에서 재사용하고,
            // 저장하지 않으면 그 일정이 캘린더에 고아로 남는다.
            let progress: Record<string, unknown> = {};
            if (error instanceof TeamCalendarPartialSyncError && syncTarget) {
                const created = [
                    error.progress.baseEventId,
                    ...error.progress.itemEventIds,
                ].filter(Boolean);
                const isMove = Boolean(syncTarget.previousCalendarId);
                // 캘린더 이동 중 새 캘린더에 아무것도 못 만들었으면 이전 ID·캘린더를 그대로 둔다.
                if (!isMove || created.length > 0) {
                    // 진행분 ID 는 새 캘린더 것이므로 team_calendar_id 도 함께 바꿔야
                    // 다음 시도에서 이전 캘린더 것으로 잘못 취급하지 않는다.
                    progress = {
                        team_calendar_event_id: error.progress.baseEventId,
                        team_calendar_item_event_ids: error.progress
                            .itemEventIds.length
                            ? error.progress.itemEventIds
                            : null,
                        team_calendar_id: syncTarget.calendarId,
                    };
                    // 이전 캘린더 일정은 참조를 잃게 되므로 지금 정리한다(실패는 기록만).
                    if (isMove && syncTarget.previousCalendarId) {
                        for (const staleId of syncTarget.previousEventIds) {
                            await deleteTeamCalendarTaskEvent({
                                accessToken: syncTarget.accessToken,
                                calendarId: syncTarget.previousCalendarId,
                                eventId: staleId,
                            }).catch((deleteErr) =>
                                console.error(
                                    `[team-calendar-task-stale-delete:${taskId}]`,
                                    deleteErr,
                                ),
                            );
                        }
                    }
                }
            }
            await supabase
                .from("tasks")
                .update({ ...progress, team_calendar_sync_error: message })
                .eq("team_id", authorizedTeamId)
                .eq("id", taskId);
        }
        // 연동을 설정하지 않은 팀·담당자는 업무 저장이 정상이므로 실패로 응답하지 않는다.
        // 사유는 위에서 team_calendar_sync_error 에 남긴다.
        if (error instanceof TeamCalendarNotConfiguredError) {
            return NextResponse.json({
                synced: false,
                reason: "not_configured",
                message,
            });
        }
        if (actionable) {
            return NextResponse.json({ message }, { status: 409 });
        }
        return internalErrorResponse(
            "team-calendar-task-sync",
            error,
            message,
        );
    }
}

export async function DELETE(_req: NextRequest, context: RouteContext) {
    const { id: rawId } = await context.params;
    const taskId = Number(rawId);
    if (!Number.isFinite(taskId)) {
        return NextResponse.json({ message: "Invalid task id" }, { status: 400 });
    }

    const supabase = createServiceSupabaseClient();

    try {
        const task = await loadTask(supabase, taskId);
        if (!task) return NextResponse.json({ deleted: false });
        const { user, role } = await getServerUserRole(task.team_id);
        if (!user?.email || !role) {
            return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
        }
        const rate = await consumeSharedRateLimit(
            requestRateLimitKey(_req, "team-calendar-task-sync", user.email),
            { limit: 60, windowMs: 60 * 1000 },
        );
        if (!rate.allowed) return rateLimitResponse(rate.retryAfterSeconds);
        const member = await resolveTeamMember(supabase, user.email, task.team_id);
        if (
            !(await canManageTask({
                teamId: task.team_id,
                playerName: member?.name,
                taskMember: task.member,
            }))
        ) {
            return NextResponse.json({ message: "Forbidden" }, { status: 403 });
        }

        const eventIds = [
            task.team_calendar_event_id,
            ...(task.team_calendar_item_event_ids ?? []),
        ].filter((id): id is string => Boolean(id));
        if (eventIds.length > 0) {
            const { calendarId, accessToken } =
                await loadTeamCalendarContext(
                    supabase,
                    task.team_id,
                    task.member,
                    task.team_calendar_id,
                );
            for (const eventId of eventIds) {
                await deleteTeamCalendarTaskEvent({
                    accessToken,
                    calendarId,
                    eventId,
                });
            }
            // 삭제된 일정 식별자를 남겨두면 이후 동기화가 없는 일정을 가리키게 된다.
            // 읽어온 event_id 를 조건에 포함해, 그사이 재동기화로 새 일정이 생겼다면 건드리지 않는다.
            // 읽어온 ID 스냅샷과 정확히 일치할 때만 지운다.
            // 그사이 재동기화가 새 일정을 만들었다면 건드리지 않는다.
            // 항목 일정만 있는 업무는 base ID 가 null 이라, 두 컬럼을 모두 봐야 한다.
            let cleanup = supabase
                .from("tasks")
                .update({
                    team_calendar_event_id: null,
                    team_calendar_item_event_ids: null,
                    team_calendar_synced_at: null,
                    team_calendar_sync_error: null,
                })
                .eq("team_id", task.team_id)
                .eq("id", taskId);
            cleanup = task.team_calendar_event_id
                ? cleanup.eq(
                      "team_calendar_event_id",
                      task.team_calendar_event_id,
                  )
                : cleanup.is("team_calendar_event_id", null);
            cleanup = task.team_calendar_item_event_ids?.length
                ? cleanup.filter(
                      "team_calendar_item_event_ids",
                      "eq",
                      JSON.stringify(task.team_calendar_item_event_ids),
                  )
                : cleanup.is("team_calendar_item_event_ids", null);
            const { error } = await cleanup;
            if (error) throw error;
        }

        return NextResponse.json({ deleted: true });
    } catch (error) {
        if (error instanceof TeamCalendarSyncError) {
            return NextResponse.json(
                { message: error.message },
                { status: 409 },
            );
        }
        return internalErrorResponse(
            "team-calendar-task-delete",
            error,
            "팀 캘린더 일정을 삭제하지 못했습니다.",
        );
    }
}
