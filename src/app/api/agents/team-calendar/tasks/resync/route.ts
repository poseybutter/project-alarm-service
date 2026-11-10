import { after, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import {
    AdminApiError,
    requireAdminSession,
} from "@/features/admin/server/adminRepository";
import { adminErrorResponse } from "@/features/admin/server/http";
import {
    createServiceSupabaseClient,
    getServerCurrentTeamRole,
} from "@/infrastructure/supabase/server";
import {
    deleteTeamCalendarTaskEvent,
    getTeamCalendarAccessToken,
    type GoogleCalendarConnection,
    type TeamCalendarTaskInput,
    syncTeamCalendarTaskEvents,
    TeamCalendarPartialSyncError,
    TeamCalendarSyncError,
} from "@/infrastructure/google-calendar";
import { internalErrorResponse } from "@/shared/server/apiResponse";
import { mapWithConcurrency } from "@/shared/server/concurrency";
import { isCronAuthorized } from "@/shared/server/cronAuth";
import {
    consumeSharedRateLimit,
    rateLimitResponse,
    requestRateLimitKey,
} from "@/shared/server/rateLimit";
import { loadEnabledTeamModules } from "@/features/team-context/server/teamModules";

// 업무 수만큼 Google API 를 호출하므로 기본 실행 시간으로는 잘릴 수 있다.
export const maxDuration = 60;

/** 한 요청에서 처리할 업무 수 상한. 남으면 nextCursor 로 이어받는다. */
const DEFAULT_BATCH_SIZE = 50;
const MAX_BATCH_SIZE = 200;

/**
 * 업무 동기화 동시 처리 한도. 연결 계정 하나로 호출하므로 Google 의
 * 사용자당 요청률 한도를 넘지 않게 낮춰 잡는다. 넘치면 429 백오프가 감속한다.
 */
const SYNC_CONCURRENCY = 4;

const MISSING_MEMBER_CALENDAR_MESSAGE =
    "담당자별 캘린더 ID가 설정되어 있지 않습니다";

/** 업무 하나의 처리 결과. 배치가 끝난 뒤 입력 순서대로 집계한다. */
type TaskSyncOutcome =
    | { kind: "synced" }
    | { kind: "skipped"; id: number; message: string }
    | { kind: "failed"; id: number; message: string };

/**
 * 부분 실패 시 tasks 에 저장할 진행분.
 *
 * 캘린더 이동 중이면 진행분의 ID 는 새 캘린더 것이므로 team_calendar_id 도 새 캘린더로
 * 함께 저장해야 한다(안 그러면 새 ID 가 이전 캘린더 것으로 잘못 기록된다).
 * 새 캘린더에 아무것도 만들지 못했다면 이전 ID·캘린더를 그대로 두어 다음 시도에서
 * 정리할 수 있게 하고, 일부라도 만들었다면 참조를 잃게 될 이전 일정을 지금 정리한다.
 */
async function partialProgressUpdate(params: {
    err: unknown;
    task: TeamCalendarTaskInput;
    targetCalendarId: string;
    /** team_calendar_id 가 없는 레거시 업무의 일정이 있던 공용 팀 캘린더 */
    legacyCalendarId: string;
    accessToken: string;
}): Promise<Record<string, unknown>> {
    const { err, task, targetCalendarId, legacyCalendarId, accessToken } =
        params;
    if (!(err instanceof TeamCalendarPartialSyncError)) return {};

    const created = [
        err.progress.baseEventId,
        ...err.progress.itemEventIds,
    ].filter((id): id is string => Boolean(id));
    const previousEventIds = [
        task.team_calendar_event_id,
        ...(task.team_calendar_item_event_ids ?? []),
    ].filter((id): id is string => Boolean(id));
    const previousCalendarId =
        previousEventIds.length > 0
            ? task.team_calendar_id || legacyCalendarId
            : null;
    const isMove =
        previousCalendarId !== null && previousCalendarId !== targetCalendarId;

    if (isMove && created.length === 0) return {};

    if (isMove) {
        for (const staleId of previousEventIds) {
            try {
                await deleteTeamCalendarTaskEvent({
                    accessToken,
                    calendarId: previousCalendarId,
                    eventId: staleId,
                });
            } catch (deleteErr) {
                console.error(
                    `[team-calendar-resync-stale-delete:${task.id}]`,
                    deleteErr,
                );
            }
        }
    }

    return {
        team_calendar_event_id: err.progress.baseEventId,
        team_calendar_item_event_ids: err.progress.itemEventIds.length
            ? err.progress.itemEventIds
            : null,
        team_calendar_id: targetCalendarId,
    };
}

export async function POST(request: Request) {
    const url = new URL(request.url);
    const isInternal = isCronAuthorized(request);
    let teamId: string;

    if (isInternal && url.searchParams.has("teamId")) {
        // 내부 이어받기: CRON_SECRET 인증 + teamId 파라미터
        teamId = url.searchParams.get("teamId")!;
    } else {
        // 사용자 호출: 세션 인증
        const { user, teamId: tid } = await getServerCurrentTeamRole();
        if (!user?.email || !tid) {
            return NextResponse.json(
                { message: "Unauthorized" },
                { status: 401 },
            );
        }
        try {
            await requireAdminSession(tid, "integrations.manage");
        } catch (error) {
            if (error instanceof AdminApiError) return adminErrorResponse(error);
            return internalErrorResponse(
                "team-calendar-resync-auth",
                error,
                "권한을 확인하지 못했습니다.",
            );
        }
        teamId = tid;

        const rate = await consumeSharedRateLimit(
            requestRateLimitKey(request, "team-calendar-resync", user.email),
            { limit: 10, windowMs: 60 * 1000 },
        );
        if (!rate.allowed) return rateLimitResponse(rate.retryAfterSeconds);
    }

    const supabase = createServiceSupabaseClient();
    // 업무 모듈이 꺼진 팀은 재동기화하지 않는다 (service_role 은 db/V80 RLS 모듈 가드를 거치지 않는다)
    if (!(await loadEnabledTeamModules(supabase, teamId)).has("tasks")) {
        return NextResponse.json({ message: "업무 관리를 쓰지 않는 팀입니다" }, { status: 403 });
    }
    const cursorParam = url.searchParams.get("cursor");
    const requestedCursor = cursorParam !== null ? Number(cursorParam) : NaN;
    const isFirstBatch = !Number.isFinite(requestedCursor);

    // 실행 소유권 식별자: 첫 배치에서 생성, 이어받기에서는 파라미터로 전달받는다.
    const executionId = isFirstBatch
        ? randomUUID()
        : url.searchParams.get("executionId") ?? randomUUID();

    /** 잠금 해제 헬퍼 — 소유자만 해제할 수 있다. */
    const releaseLock = async () => {
        await supabase
            .from("agent_team_calendar_settings")
            .update({ resync_locked_until: null, resync_execution_id: null })
            .eq("team_id", teamId)
            .eq("resync_execution_id", executionId);
    };

    /** 잠금 갱신 헬퍼 — 소유자 확인 후 TTL 을 연장한다. 실패하면 false. */
    const refreshLock = async (): Promise<boolean> => {
        const lockUntil = new Date(Date.now() + (maxDuration ?? 60) * 1000).toISOString();
        const { data } = await supabase
            .from("agent_team_calendar_settings")
            .update({ resync_locked_until: lockUntil })
            .eq("team_id", teamId)
            .eq("resync_execution_id", executionId)
            .select("team_id")
            .maybeSingle();
        return !!data;
    };

    try {
        const { data: setting, error: settingError } = await supabase
            .from("agent_team_calendar_settings")
            .select("calendar_id, connection_email")
            .eq("team_id", teamId)
            .maybeSingle();
        if (settingError) throw settingError;
        if (!setting?.calendar_id || !setting.connection_email) {
            return NextResponse.json(
                { message: "공용 팀 캘린더 ID가 설정되어 있지 않습니다" },
                { status: 400 },
            );
        }

        // 팀별 동시 실행 방지: 실행 ID 로 소유권을 추적한다.
        if (isFirstBatch) {
            const lockUntil = new Date(Date.now() + (maxDuration ?? 60) * 1000).toISOString();
            const { data: lockResult } = await supabase
                .from("agent_team_calendar_settings")
                .update({ resync_locked_until: lockUntil, resync_execution_id: executionId })
                .eq("team_id", teamId)
                .or(`resync_locked_until.is.null,resync_locked_until.lt.${new Date().toISOString()}`)
                .select("team_id")
                .maybeSingle();
            if (!lockResult) {
                return NextResponse.json(
                    { message: "다른 재동기화가 진행 중입니다. 잠시 후 다시 시도해주세요." },
                    { status: 409 },
                );
            }
        } else {
            // 이어받기: 소유권 확인 + TTL 갱신
            const ownerOk = await refreshLock();
            if (!ownerOk) {
                return NextResponse.json(
                    { message: "잠금 소유권이 유효하지 않습니다." },
                    { status: 409 },
                );
            }
        }

        const { data: memberCalendars, error: memberCalendarError } =
            await supabase
                .from("agent_member_calendar_settings")
                .select("member, calendar_id")
                .eq("team_id", teamId);
        if (memberCalendarError) throw memberCalendarError;

        const calendarByMember = new Map(
            (memberCalendars ?? []).map((row) => [row.member, row.calendar_id]),
        );

        const { data: connection, error: connectionError } = await supabase
            .from("agent_calendar_connections")
            .select("member, email, access_token, refresh_token, expires_at")
            .eq("team_id", teamId)
            .eq("email", setting.connection_email)
            .maybeSingle();
        if (connectionError) throw connectionError;
        if (!connection) {
            // 잠금을 해제해야 사용자가 연결 설정 후 재시도할 수 있다.
            await releaseLock();
            return NextResponse.json(
                { message: "팀 캘린더 연결 계정을 찾을 수 없습니다" },
                { status: 400 },
            );
        }

        const accessToken = await getTeamCalendarAccessToken(
            supabase,
            teamId,
            connection as GoogleCalendarConnection,
        );

        const requestedLimit = Number(url.searchParams.get("limit"));
        const limit = Number.isFinite(requestedLimit) && requestedLimit > 0
            ? Math.min(requestedLimit, MAX_BATCH_SIZE)
            : DEFAULT_BATCH_SIZE;
        const cursor = isFirstBatch ? null : requestedCursor;

        // 사용자가 캘린더에서 뺀 업무(show_on_team_calendar=false)까지 올리면
        // 껐던 일정이 되살아난다. 표시 대상만 가져온다.
        let query = supabase
            .from("tasks")
            .select(
                "id, member, proj, content, content_items, status, start_date, end_date, show_on_team_calendar, team_calendar_event_id, team_calendar_item_event_ids, team_calendar_id",
            )
            .eq("team_id", teamId)
            .eq("show_on_team_calendar", true)
            .order("id", { ascending: true })
            .limit(limit + 1); // 다음 배치 존재 여부 확인용으로 하나 더
        if (cursor !== null) query = query.gt("id", cursor);
        const { data: page, error: taskError } = await query;
        if (taskError) throw taskError;

        const hasMore = (page ?? []).length > limit;
        const tasks = (page ?? []).slice(0, limit);
        const nextCursor = hasMore ? tasks[tasks.length - 1].id : null;

        // 멤버 순서 → 캘린더 색상 매핑에 필요한 sort_order 를 한 번에 가져온다.
        // team_memberships에는 name 컬럼이 없으므로 players 테이블에서 조회한다.
        const { data: playerRows } = await supabase
            .from("players")
            .select("name, sort_order")
            .eq("team_id", teamId);
        const sortOrderByMember = new Map(
            (playerRows ?? []).map((m) => [m.name, m.sort_order as number]),
        );

        // 순차 처리는 안전하지만 느리다. Google 요청률 한도 아래로 동시 처리하고,
        // 결과는 입력 순서대로 받아 집계·응답 형태는 순차 때와 동일하게 유지한다.
        const syncOneTask = async (
            task: TeamCalendarTaskInput,
        ): Promise<TaskSyncOutcome> => {
            const targetCalendarId = calendarByMember.get(task.member);
            if (!targetCalendarId) {
                // 같은 사유의 스킵이므로 DB 기록은 배치가 끝난 뒤 한 번에 모아 쓴다.
                return {
                    kind: "skipped",
                    id: task.id,
                    message: MISSING_MEMBER_CALENDAR_MESSAGE,
                };
            }

            const taskWithOrder: TeamCalendarTaskInput = {
                ...task,
                member_sort_order: sortOrderByMember.get(task.member) ?? null,
            };

            try {
                // 항목 일정만 있는 업무는 base ID가 null 이므로, 항목 ID까지 함께 봐야
                // 캘린더가 바뀔 때 이전 캘린더의 일정이 남지 않는다.
                const previousEventIds = [
                    task.team_calendar_event_id,
                    ...(task.team_calendar_item_event_ids ?? []),
                ].filter((id): id is string => Boolean(id));
                const previousCalendarId =
                    previousEventIds.length > 0 &&
                    (!task.team_calendar_id || task.team_calendar_id !== targetCalendarId)
                        ? task.team_calendar_id || setting.calendar_id
                        : null;

                const result = await syncTeamCalendarTaskEvents({
                    accessToken,
                    calendarId: targetCalendarId,
                    task: previousCalendarId
                        ? {
                              ...taskWithOrder,
                              team_calendar_event_id: null,
                              team_calendar_item_event_ids: null,
                          }
                        : taskWithOrder,
                });

                const { error: updateError } = await supabase
                    .from("tasks")
                    .update({
                        team_calendar_event_id: result.baseEventId,
                        team_calendar_item_event_ids: result.itemEventIds.length
                            ? result.itemEventIds
                            : null,
                        team_calendar_id: targetCalendarId,
                        team_calendar_synced_at: new Date().toISOString(),
                        team_calendar_sync_error: null,
                    })
                    .eq("team_id", teamId)
                    .eq("id", task.id);
                if (updateError) throw updateError;

                // 이전 캘린더 정리는 새 일정과 DB 갱신이 끝난 뒤에 한다.
                if (previousCalendarId) {
                    for (const staleId of previousEventIds) {
                        await deleteTeamCalendarTaskEvent({
                            accessToken,
                            calendarId: previousCalendarId,
                            eventId: staleId,
                        });
                    }
                }
                return { kind: "synced" };
            } catch (err) {
                console.error(`[team-calendar-resync-task:${task.id}]`, err);
                // 사용자가 고칠 수 있는 사유는 업무별로 그대로 남긴다.
                const message =
                    err instanceof TeamCalendarSyncError
                        ? err.message
                        : "팀 캘린더 재동기화 실패";
                // 중간까지 만들어진 이벤트 ID 를 저장해야 고아 일정이 남지 않는다.
                // 진행분은 업무마다 다르므로 모아 쓰지 않고 즉시 기록한다.
                const progress = await partialProgressUpdate({
                    err,
                    task,
                    targetCalendarId,
                    legacyCalendarId: setting.calendar_id,
                    accessToken,
                });
                const { error: errWriteErr } = await supabase
                    .from("tasks")
                    .update({ ...progress, team_calendar_sync_error: message })
                    .eq("team_id", teamId)
                    .eq("id", task.id);
                if (errWriteErr) console.error(`[team-calendar-resync-error-write:${task.id}]`, errWriteErr);
                return { kind: "failed", id: task.id, message };
            }
        };

        const outcomes = await mapWithConcurrency(
            tasks as TeamCalendarTaskInput[],
            SYNC_CONCURRENCY,
            syncOneTask,
        );

        let synced = 0;
        let skipped = 0;
        const errors: Array<{ id: number; message: string }> = [];
        const skippedTaskIds: number[] = [];
        for (const outcome of outcomes) {
            if (outcome.kind === "synced") {
                synced += 1;
            } else if (outcome.kind === "skipped") {
                skipped += 1;
                skippedTaskIds.push(outcome.id);
            } else {
                errors.push({ id: outcome.id, message: outcome.message });
            }
        }

        // 스킵 사유는 전부 같은 메시지이므로 업무별 갱신 대신 한 번에 쓴다.
        if (skippedTaskIds.length > 0) {
            const { error: skippedUpdateError } = await supabase
                .from("tasks")
                .update({
                    team_calendar_sync_error: MISSING_MEMBER_CALENDAR_MESSAGE,
                })
                .eq("team_id", teamId)
                .in("id", skippedTaskIds);
            if (skippedUpdateError) throw skippedUpdateError;
        }

        // 마지막 배치이면 잠금 해제 (소유자만)
        if (!nextCursor) {
            await releaseLock();
        }

        // 남은 배치가 있으면 응답 후 새 함수 호출로 이어받는다.
        // after() → self-fetch 로 각 배치가 독립된 maxDuration 을 갖는다.
        if (nextCursor) {
            // SSRF 방지: 요청 URL 에 의존하지 않고 고정 경로 사용
            const origin = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
            const continuationUrl = new URL("/api/agents/team-calendar/tasks/resync", origin);
            continuationUrl.searchParams.set("teamId", teamId);
            continuationUrl.searchParams.set("cursor", String(nextCursor));
            continuationUrl.searchParams.set("limit", String(limit));
            continuationUrl.searchParams.set("executionId", executionId);

            after(async () => {
                const headers: HeadersInit = {};
                const secret = process.env.CRON_SECRET;
                // 프로토콜과 무관하게 CRON_SECRET 이 있으면 항상 인증 헤더를 보낸다.
                if (secret) headers["Authorization"] = `Bearer ${secret}`;

                try {
                    const res = await fetch(continuationUrl, { method: "POST", headers, redirect: "error" });
                    if (!res.ok) {
                        console.error(
                            `[team-calendar-resync:continuation] HTTP ${res.status}`,
                        );
                    }
                } catch (err) {
                    console.error("[team-calendar-resync:continuation]", err);
                }
            });
        }

        return NextResponse.json({
            synced,
            skipped,
            failed: errors.length,
            errors,
            nextCursor,
        });
    } catch (error) {
        // 예외 발생 시에도 잠금 해제 (소유자만)
        try {
            await releaseLock();
        } catch { /* 잠금 해제 실패는 TTL 만료로 자연 해소 */ }
        return internalErrorResponse(
            "team-calendar-resync",
            error,
            "팀 캘린더 재동기화에 실패했습니다.",
        );
    }
}
