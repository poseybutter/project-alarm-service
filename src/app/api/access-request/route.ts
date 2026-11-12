import { NextResponse, type NextRequest } from "next/server";
import {
    createServiceSupabaseClient,
    getServerUser,
} from "@/infrastructure/supabase/server";
import { internalErrorResponse } from "@/shared/server/apiResponse";
import {
    consumeSharedRateLimit,
    rateLimitResponse,
    requestRateLimitKey,
} from "@/shared/server/rateLimit";

/**
 * 승인 대기 사용자의 가입 요청 팀.
 * 대기 중인 players 행의 team_id 가 "요청한 팀"이다 — 가입 요청 목록·검토 권한이 이 값으로 정해진다
 * (adminRepository queryAccessRequestPlayers·reviewAdminAccessRequest, access_requests 는 V75 동기화 트리거가 맞춘다).
 * 본인 team_id 변경은 RLS(V28)가 막으므로 서버(service_role)에서 pending 행만 바꾼다.
 *
 * GET  → { status, requestedTeam: { id, name } | null }
 * POST { teamId } → 요청 팀 지정 (팀 가입 링크 /login?team=<id> 로 들어온 사용자)
 *
 * 팀 목록은 내려주지 않는다 — 로그인은 아무 Google 계정이나 가능하므로 팀 이름을 노출하지 않는다.
 */

type PendingPlayer = { id: number; team_id: string | null };

async function loadPendingPlayer(
    service: ReturnType<typeof createServiceSupabaseClient>,
    email: string,
) {
    const { data, error } = await service
        .from("players")
        .select("id, team_id")
        // ilike 는 _·% 를 와일드카드로 해석해 다른 사람 행과 맞을 수 있다 — 정확히 비교한다
        // (가입 콜백이 auth 이메일 그대로 저장, 관리자 경로는 소문자)
        .in("email", [...new Set([email, email.toLowerCase()])])
        .eq("status", "pending")
        .order("id", { ascending: true })
        .limit(1);
    if (error) throw error;
    return (data?.[0] as PendingPlayer | undefined) ?? null;
}

async function loadTeamName(
    service: ReturnType<typeof createServiceSupabaseClient>,
    teamId: string | null,
) {
    if (!teamId) return null;
    const { data, error } = await service
        .from("teams")
        .select("id, name")
        .eq("id", teamId)
        .eq("status", "active")
        .maybeSingle();
    if (error) throw error;
    return data ? { id: String(data.id), name: String(data.name) } : null;
}

export async function GET() {
    const { user } = await getServerUser();
    if (!user?.email) {
        return NextResponse.json({ message: "인증되지 않았어요" }, { status: 401 });
    }
    try {
        const service = createServiceSupabaseClient();
        const player = await loadPendingPlayer(service, user.email);
        if (!player) return NextResponse.json({ status: "not_pending", requestedTeam: null });
        return NextResponse.json({
            status: "pending",
            requestedTeam: await loadTeamName(service, player.team_id),
        });
    } catch (error) {
        return internalErrorResponse("access-request", error);
    }
}

export async function POST(req: NextRequest) {
    const { user } = await getServerUser();
    if (!user?.email) {
        return NextResponse.json({ message: "인증되지 않았어요" }, { status: 401 });
    }

    // 팀 id 대입으로 팀 이름을 알아내는 시도를 늦춘다
    const rate = await consumeSharedRateLimit(
        requestRateLimitKey(req, "access-request-team", user.email),
        { limit: 10, windowMs: 10 * 60 * 1000 },
    );
    if (!rate.allowed) return rateLimitResponse(rate.retryAfterSeconds);

    const body = (await req.json().catch(() => null)) as { teamId?: unknown } | null;
    const teamId = typeof body?.teamId === "string" ? body.teamId.trim() : "";
    if (!teamId || teamId.length > 64) {
        return NextResponse.json({ message: "팀 정보가 올바르지 않아요" }, { status: 400 });
    }

    try {
        const service = createServiceSupabaseClient();
        const player = await loadPendingPlayer(service, user.email);
        if (!player) {
            return NextResponse.json({ message: "가입 요청 대기 상태가 아니에요" }, { status: 409 });
        }
        const team = await loadTeamName(service, teamId);
        if (!team) {
            return NextResponse.json({ message: "가입 링크의 팀을 찾을 수 없어요. 관리자에게 링크를 다시 받아 주세요." }, { status: 404 });
        }
        if (player.team_id !== team.id) {
            const { data, error } = await service
                .from("players")
                .update({ team_id: team.id })
                .eq("id", player.id)
                .eq("status", "pending")
                .select("id");
            if (error) throw error;
            // 그 사이 승인·거절되면 0행
            if (!data || data.length === 0) {
                return NextResponse.json({ message: "요청 상태가 바뀌어 처리하지 못했어요" }, { status: 409 });
            }
        }
        return NextResponse.json({ status: "pending", requestedTeam: team });
    } catch (error) {
        return internalErrorResponse("access-request", error);
    }
}
