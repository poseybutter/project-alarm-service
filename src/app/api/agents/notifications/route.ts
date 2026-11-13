import { NextResponse, type NextRequest } from "next/server";
import {
    AdminApiError,
    requireAdminSession,
} from "@/features/admin/server/adminRepository";
import { adminErrorResponse } from "@/features/admin/server/http";
import { buildAccessibilityReminderSuggestions } from "@/features/agents/server/accessibilityReminderAgent";
import { buildNotificationSuggestions } from "@/features/agents/server/notificationAgent";
import {
    listRecentlyDeliveredDedupeKeys,
} from "@/features/agents/server/notificationDeliveries";
import { createAgentSuggestions } from "@/features/agents/server/suggestions";
import { internalErrorResponse } from "@/shared/server/apiResponse";
import {
    consumeSharedRateLimit,
    rateLimitResponse,
    requestRateLimitKey,
} from "@/shared/server/rateLimit";
import {
    createServiceSupabaseClient,
    getServerCurrentTeamRole,
} from "@/infrastructure/supabase/server";
import { todayKstWindow } from "@/infrastructure/google-calendar";
import type { Accessibility, Task } from "@/shared/types";
import type {
    CalendarEventInput,
    QuestBriefingInput,
} from "@/features/agents/server/notificationAgent";
import { loadTeamModulesForUser } from "@/features/team-context/server/teamModules";

function excludeRecentlyDelivered<T extends { dedupe_key: string | null }>(
    suggestions: T[],
    deliveredKeys: Set<string>,
) {
    return suggestions.filter(
        (suggestion) =>
            !suggestion.dedupe_key || !deliveredKeys.has(suggestion.dedupe_key),
    );
}

export async function POST(req: NextRequest) {
    const { user, teamId } = await getServerCurrentTeamRole();
    if (!user || !teamId) {
        return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }
    try {
        await requireAdminSession(teamId, "integrations.manage");
    } catch (error) {
        if (error instanceof AdminApiError) return adminErrorResponse(error);
        return internalErrorResponse(
            "agent-notifications-auth",
            error,
            "권한을 확인하지 못했습니다.",
        );
    }

    // 팀 데이터 전반을 읽는 무거운 생성 작업이므로 남용을 막는다.
    const rate = await consumeSharedRateLimit(
        requestRateLimitKey(req, "agent-notifications-generate", user.email),
        { limit: 20, windowMs: 60 * 1000 },
    );
    if (!rate.allowed) return rateLimitResponse(rate.retryAfterSeconds);

    const save = req.nextUrl.searchParams.get("save") !== "false";
    const service = createServiceSupabaseClient();
    // 알림 에이전트 모듈이 꺼진 팀은 막고, 꺼진 모듈(접근성·퀘스트)의 항목은 브리핑에서 뺀다
    // (service_role 조회는 db/V78 RLS 모듈 가드를 거치지 않는다)
    const modules = await loadTeamModulesForUser(service, teamId, user.email);
    if (!modules.has("agent")) {
        return NextResponse.json({ message: "알림 에이전트를 쓰지 않는 팀입니다" }, { status: 403 });
    }
    // 캘린더 일정은 오늘(KST)과 겹치는 것만 읽는다. 날짜 제한 없이 읽으면 누적 이력 전체를 가져온다.
    const { timeMin, timeMax } = todayKstWindow();

    const [
        { data: tasks, error: taskError },
        { data: accessibility, error: accError },
        { data: calendarEvents, error: calendarError },
        { data: quests, error: questError },
    ] =
        await Promise.all([
            service
                .from("tasks")
                .select("*")
                .eq("team_id", teamId)
                .order("end_date", { ascending: true }),
            service
                .from("accessibility")
                .select("*")
                .eq("team_id", teamId)
                .order("end_date", { ascending: true }),
            service
                .from("agent_calendar_events")
                .select(
                    "id, member, email, title, starts_at, ends_at, all_day, location, html_link, google_event_id",
                )
                .eq("team_id", teamId)
                .lt("starts_at", timeMax)
                .gt("ends_at", timeMin)
                .order("starts_at", { ascending: true }),
            service
                .from("quests")
                .select("id, member, content, proj, end_date, task_id, status")
                .eq("team_id", teamId)
                .is("task_id", null)
                .order("order_index", { ascending: true, nullsFirst: false })
                .order("created_at", { ascending: true }),
        ]);

    if (taskError || accError || calendarError || questError) {
        return internalErrorResponse(
            "agent-notifications-inputs",
            taskError ?? accError ?? calendarError ?? questError,
            "알림 생성에 필요한 정보를 불러오지 못했습니다.",
        );
    }

    let deliveredKeys: Set<string>;
    try {
        deliveredKeys = await listRecentlyDeliveredDedupeKeys(service, {
            teamId,
        });
    } catch (error) {
        return internalErrorResponse(
            "agent-notifications-history",
            error,
            "알림 발송 이력을 확인하지 못했습니다.",
        );
    }

    const suggestions = excludeRecentlyDelivered(
        [
            ...buildNotificationSuggestions({
                teamId,
                tasks: (modules.has("tasks") ? tasks ?? [] : []) as Task[],
                accessibility: (modules.has("accessibility") ? accessibility ?? [] : []) as Accessibility[],
                calendarEvents: (calendarEvents ?? []) as CalendarEventInput[],
                quests: (modules.has("gamification") ? quests ?? [] : []) as QuestBriefingInput[],
                createdBy: user.email ?? null,
            }),
            ...buildAccessibilityReminderSuggestions({
                teamId,
                accessibility: (modules.has("accessibility") ? accessibility ?? [] : []) as Accessibility[],
                createdBy: user.email ?? null,
            }),
        ],
        deliveredKeys,
    );

    if (!save) {
        return NextResponse.json({ suggestions, saved: false });
    }

    try {
        const created = await createAgentSuggestions(service, suggestions);
        return NextResponse.json({ suggestions: created, saved: true });
    } catch (error) {
        return internalErrorResponse(
            "agent-notifications-save",
            error,
            "알림 제안을 저장하지 못했습니다.",
        );
    }
}
