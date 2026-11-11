import { NextResponse, type NextRequest } from "next/server";
import {
    createServiceSupabaseClient,
    getServerUserRole,
} from "@/infrastructure/supabase/server";
import { internalErrorResponse } from "@/shared/server/apiResponse";
import { enforceTotp } from "@/shared/server/totpGate";

const PAGE_SIZE = 30;
// 고정 필드(PM·개발자 등) 이력은 projects UPDATE 트리거가 기록한다 (V73) — 화면이 보내는 이력은 받지 않는다

/** GET — 프로젝트의 변경 이력 (커서 페이지네이션) */
export async function GET(req: NextRequest) {
    const teamId = req.nextUrl.searchParams.get("teamId")?.trim();
    const projectId = req.nextUrl.searchParams.get("projectId")?.trim();
    const cursor = req.nextUrl.searchParams.get("cursor")?.trim();

    if (!teamId || !projectId || !Number.isInteger(Number(projectId))) {
        return NextResponse.json(
            { message: "teamId and projectId are required" },
            { status: 400 },
        );
    }
    if (cursor && !Number.isInteger(Number(cursor))) {
        return NextResponse.json({ message: "cursor must be a number" }, { status: 400 });
    }

    const { user, role, profileId } = await getServerUserRole(teamId);
    if (!user?.email || !role) {
        return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }
    // 뷰어는 운영 현황만 본다 — 세팅 정보·계정 정보는 조회도 막는다
    if (role === "viewer") {
        return NextResponse.json({ message: "뷰어는 세팅 정보를 볼 수 없습니다" }, { status: 403 });
    }

    try {
        const svc = createServiceSupabaseClient();

        // 이력(일반 필드 값 포함)도 TOTP 잠금 대상
        const totpDenied = await enforceTotp(svc, req, teamId, profileId);
        if (totpDenied) return totpDenied;

        let query = svc
            .from("project_field_history")
            .select("*")
            .eq("team_id", teamId)
            .eq("project_id", Number(projectId))
            .order("changed_at", { ascending: false })
            .order("id", { ascending: false })
            .limit(PAGE_SIZE + 1);

        if (cursor) {
            query = query.lt("id", Number(cursor));
        }

        const { data, error } = await query;
        if (error) throw error;

        const rows = data ?? [];
        const hasMore = rows.length > PAGE_SIZE;
        const items = hasMore ? rows.slice(0, PAGE_SIZE) : rows;
        const nextCursor = hasMore ? items[items.length - 1].id : null;

        // 필드 정의 label 붙이기
        const defIds = [...new Set(items.map((r) => r.field_def_id))];
        let defMap = new Map<number, string>();
        if (defIds.length > 0) {
            const { data: defs } = await svc
                .from("project_field_definitions")
                .select("id, label")
                .eq("team_id", teamId)
                .in("id", defIds);
            defMap = new Map(
                (defs ?? []).map((d) => [d.id, d.label]),
            );
        }

        const enriched = items.map((row) => ({
            ...row,
            field_label: row.field_label || defMap.get(row.field_def_id) || `필드 #${row.field_def_id}`,
        }));

        return NextResponse.json({ items: enriched, nextCursor });
    } catch (error) {
        return internalErrorResponse("pf-history-list", error);
    }
}
