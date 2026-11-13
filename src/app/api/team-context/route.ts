import { NextRequest, NextResponse } from "next/server";
import {
    createServiceSupabaseClient,
    getServerUser,
} from "@/infrastructure/supabase/server";
import {
    loadNormalizedIdentity,
    listActiveTeamMembers,
} from "@/features/identity/server/identityRepository";
import type {
    ModuleKey,
    TeamContextOption,
    TeamContextResponse,
    TeamMemberOption,
} from "@/features/team-context/types";
import { ALL_MODULES } from "@/features/team-context/types";
import { resolveEnabledModules } from "@/features/team-context/modules";
import { loadOrgGrade } from "@/features/team-context/server/appMaster";
import { DEFAULT_REPORT_END_DOW, DEFAULT_REPORT_START_DOW, normalizeDow } from "@/shared/constants";

const CURRENT_TEAM_COOKIE = "current_team_id";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

function unauthorized() {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
}

function setTeamCookie(response: NextResponse, teamId: string) {
    response.cookies.set(CURRENT_TEAM_COOKIE, teamId, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: COOKIE_MAX_AGE,
    });
}

async function loadTeamContext(requestedTeamId?: string, strictTeamSelection = false) {
    const { supabase, user } = await getServerUser();
    if (!user?.email) return null;

    const identity = await loadNormalizedIdentity(supabase, user.email);
    if (!identity?.profile || identity.profile.accountStatus !== "active") {
        return { error: "No active profile", status: 403 } as const;
    }

    const memberships = identity.memberships.filter(
        (membership) => membership.status === "active",
    );
    if (memberships.length === 0) {
        return { error: "No active team membership", status: 403 } as const;
    }

    const membershipByTeam = new Map(
        memberships.map((membership) => [membership.teamId, membership]),
    );

    const { data: teamRows, error: teamsError } = await supabase
        .from("teams")
        // report_start_dow·report_end_dow(V88) 가 없는 환경에서도 실패하지 않도록 전체 컬럼
        .select("*")
        .in(
            "id",
            memberships.map((membership) => membership.teamId),
        );
    if (teamsError) throw teamsError;

    const activeTeamNames = new Map(
        (teamRows ?? [])
            .filter((team) => team.status === "active")
            .map((team) => [String(team.id), String(team.name)]),
    );
    const teams: TeamContextOption[] = memberships
        .filter((membership) => activeTeamNames.has(membership.teamId))
        .map((membership) => ({
            id: membership.teamId,
            name: activeTeamNames.get(membership.teamId) ?? membership.teamId,
            role: membership.role,
            isDefault: membership.isDefault,
        }))
        .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));

    if (teams.length === 0) {
        return { error: "No active team", status: 403 } as const;
    }
    if (
        strictTeamSelection &&
        requestedTeamId &&
        !teams.some((team) => team.id === requestedTeamId)
    ) {
        return { error: "Not a member of this team", status: 403 } as const;
    }

    const storedTeamId = requestedTeamId;
    const selectedTeam =
        teams.find((team) => team.id === storedTeamId) ??
        teams.find((team) => team.isDefault) ??
        teams[0];
    const membership = membershipByTeam.get(selectedTeam.id);

    // RLS 제약 회피: 인증된 클라이언트는 자신의 row만 볼 수 있으므로
    // 팀 전체 멤버 목록은 service client로 조회
    const serviceClient = createServiceSupabaseClient();
    const [teamMembers, modulesResult, orgGrade] = await Promise.all([
        listActiveTeamMembers(serviceClient, selectedTeam.id),
        supabase
            .from("team_modules")
            .select("module, enabled")
            .eq("team_id", selectedTeam.id),
        loadOrgGrade(user.email),
    ]);

    const currentMember = teamMembers.find(
        (m) => m.email.toLowerCase() === user.email?.toLowerCase(),
    );

    // team_modules 미적용 환경(테이블 없음)·모듈 행이 없는 팀은 전체 모듈 활성화로 폴백.
    // 그 외 조회 오류는 fail-closed — 비활성화된 모듈이 열리지 않도록 선택 모듈을
    // 모두 끈다. (컨텍스트 자체를 실패시키면 팀·역할까지 비워져 앱 전체가 막힌다)
    const moduleRows = modulesResult.data ?? [];
    const moduleSchemaMissing =
        modulesResult.error?.code === "42P01" ||
        modulesResult.error?.code === "PGRST205";
    if (modulesResult.error && !moduleSchemaMissing) {
        console.error("[team-context] team_modules 조회 실패", modulesResult.error);
    }
    const teamModules: ModuleKey[] = modulesResult.error
        ? moduleSchemaMissing
            ? ALL_MODULES
            : []
        : resolveEnabledModules(moduleRows);
    // 앱 마스터(db/V89)는 팀에서 꺼진 모듈도 모두 열린다 — 꺼진 모듈은 화면에 "마스터 전용"으로 표시
    const appMaster = orgGrade === "app_master";
    const modules: ModuleKey[] = appMaster ? ALL_MODULES : teamModules;
    const masterOnlyModules: ModuleKey[] = appMaster
        ? ALL_MODULES.filter((module) => !teamModules.includes(module))
        : [];

    const memberNames: string[] = teamMembers.map((m) => m.name);
    const memberOptions: TeamMemberOption[] = teamMembers.map((m) => ({
        id: m.legacyPlayerId,
        name: m.name,
        role: m.role,
    }));

    // avatar: players.avatar_url이 쓰기 대상이므로 직접 조회하여 우선 적용
    let avatarUrl = identity.profile.avatarUrl;
    const currentPlayerId =
        currentMember?.legacyPlayerId ?? membership?.legacyPlayerId ?? null;
    if (currentPlayerId) {
        const { data: playerRow } = await serviceClient
            .from("players")
            .select("avatar_url")
            .eq("id", currentPlayerId)
            .maybeSingle();
        if (playerRow?.avatar_url) avatarUrl = String(playerRow.avatar_url);
    }

    const selectedTeamRow = (teamRows ?? []).find((team) => String(team.id) === selectedTeam.id);
    const body: TeamContextResponse = {
        teamId: selectedTeam.id,
        teams,
        members: memberNames,
        memberOptions,
        member: currentMember?.name || identity.profile.displayName,
        playerId: currentPlayerId,
        avatarUrl,
        role: membership?.role ?? "viewer",
        modules,
        isAppMaster: appMaster,
        orgGrade,
        masterOnlyModules,
        reportStartDow: normalizeDow(selectedTeamRow?.report_start_dow, DEFAULT_REPORT_START_DOW),
        reportEndDow: normalizeDow(selectedTeamRow?.report_end_dow, DEFAULT_REPORT_END_DOW),
    };
    return { body } as const;
}

export async function GET(request: NextRequest) {
    try {
        const result = await loadTeamContext(request.cookies.get(CURRENT_TEAM_COOKIE)?.value);
        if (!result) return unauthorized();
        if ("error" in result) {
            return NextResponse.json(
                { message: result.error },
                { status: result.status },
            );
        }

        const response = NextResponse.json(result.body);
        setTeamCookie(response, result.body.teamId);
        return response;
    } catch (error) {
        console.error("[team-context] GET failed", error);
        return NextResponse.json(
            { message: "Failed to load team context" },
            { status: 500 },
        );
    }
}

export async function PUT(request: NextRequest) {
    try {
        const payload = (await request.json()) as { teamId?: unknown };
        const teamId =
            typeof payload.teamId === "string" ? payload.teamId.trim() : "";
        if (!teamId) {
            return NextResponse.json(
                { message: "teamId is required" },
                { status: 400 },
            );
        }

        const result = await loadTeamContext(teamId, true);
        if (!result) return unauthorized();
        if ("error" in result) {
            return NextResponse.json(
                { message: result.error },
                { status: result.status },
            );
        }

        const response = NextResponse.json(result.body);
        setTeamCookie(response, result.body.teamId);
        return response;
    } catch (error) {
        console.error("[team-context] PUT failed", error);
        return NextResponse.json(
            { message: "Failed to switch team" },
            { status: 500 },
        );
    }
}
