import { NextResponse, type NextRequest } from "next/server";
import {
    createServiceSupabaseClient,
    getServerUserRole,
} from "@/infrastructure/supabase/server";
import { internalErrorResponse } from "@/shared/server/apiResponse";
import { enforceTotp } from "@/shared/server/totpGate";
import { loadTeamModulesForUser } from "@/features/team-context/server/teamModules";

type DefBody = {
    teamId?: string;
    projectId?: number;
    id?: number;
    name?: string;
    label?: string;
    field_type?: string;
    sort_order?: number;
    is_required?: boolean;
    options?: unknown;
    reorder?: { id: number; sort_order: number }[];
};

const ALLOWED_TYPES = ["text", "url", "secret", "textarea", "select"];

function slugify(label: string): string {
    return label
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "_")
        .replace(/[^a-z0-9_가-힣]/g, "");
}

/** GET — 프로젝트의 필드 정의 목록 */
export async function GET(req: NextRequest) {
    const teamId = req.nextUrl.searchParams.get("teamId")?.trim();
    const projectId = req.nextUrl.searchParams.get("projectId")?.trim();
    if (!teamId || !projectId) {
        return NextResponse.json(
            { message: "teamId and projectId are required" },
            { status: 400 },
        );
    }

    const { user, role } = await getServerUserRole(teamId);
    if (!user?.email || !role) {
        return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }
    // 뷰어는 운영 현황만 본다 — 세팅 정보·계정 정보는 조회도 막는다
    if (role === "viewer") {
        return NextResponse.json({ message: "뷰어는 세팅 정보를 볼 수 없습니다" }, { status: 403 });
    }

    try {
        const svc = createServiceSupabaseClient();
        // 모듈이 꺼진 팀은 막는다 (db/V83 — service_role 은 RLS 를 거치지 않는다)
        if (!(await loadTeamModulesForUser(svc, teamId, user.email)).has("setting_info")) {
            return NextResponse.json({ message: "세팅 정보를 쓰지 않는 팀입니다" }, { status: 403 });
        }
        const { data, error } = await svc
            .from("project_field_definitions")
            .select("*")
            .eq("team_id", teamId)
            .eq("project_id", Number(projectId))
            .order("sort_order");
        if (error) throw error;

        return NextResponse.json(data ?? []);
    } catch (error) {
        return internalErrorResponse("pf-def-list", error);
    }
}

/** POST — 새 필드 정의 추가 (프로젝트별) */
export async function POST(req: NextRequest) {
    let body: DefBody;
    try {
        body = (await req.json()) as DefBody;
    } catch {
        return NextResponse.json({ message: "Invalid JSON" }, { status: 400 });
    }

    const teamId = body.teamId?.trim();
    const projectId = body.projectId as number;
    if (!teamId || !Number.isInteger(projectId)) {
        return NextResponse.json(
            { message: "teamId and projectId are required" },
            { status: 400 },
        );
    }

    const { user, role } = await getServerUserRole(teamId);
    if (!user?.email || !role) {
        return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }
    if (role === "viewer") {
        return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    }

    const label = body.label?.trim();
    if (!label) {
        return NextResponse.json(
            { message: "label is required" },
            { status: 400 },
        );
    }
    const fieldType = body.field_type ?? "text";
    if (!ALLOWED_TYPES.includes(fieldType)) {
        return NextResponse.json(
            { message: `Invalid field_type: ${fieldType}` },
            { status: 400 },
        );
    }

    const name = body.name?.trim() || slugify(label) || `field_${Date.now()}`;

    try {
        const svc = createServiceSupabaseClient();
        // 모듈이 꺼진 팀은 막는다 (db/V83 — service_role 은 RLS 를 거치지 않는다)
        if (!(await loadTeamModulesForUser(svc, teamId, user.email)).has("setting_info")) {
            return NextResponse.json({ message: "세팅 정보를 쓰지 않는 팀입니다" }, { status: 403 });
        }

        // 다른 팀 프로젝트에 필드 정의를 만들지 못하도록 소속 확인
        const { data: project, error: projectErr } = await svc
            .from("projects")
            .select("id")
            .eq("id", projectId)
            .eq("team_id", teamId)
            .maybeSingle();
        if (projectErr) throw projectErr;
        if (!project) {
            return NextResponse.json({ message: "Project not found" }, { status: 404 });
        }

        const { data: maxRow } = await svc
            .from("project_field_definitions")
            .select("sort_order")
            .eq("team_id", teamId)
            .eq("project_id", projectId)
            .order("sort_order", { ascending: false })
            .limit(1)
            .maybeSingle();
        const nextOrder = (maxRow?.sort_order ?? -1) + 1;

        const { data, error } = await svc
            .from("project_field_definitions")
            .insert({
                team_id: teamId,
                project_id: projectId,
                name,
                label,
                field_type: fieldType,
                sort_order: body.sort_order ?? nextOrder,
                is_required: body.is_required ?? false,
                options: body.options ?? null,
            })
            .select()
            .single();
        if (error) {
            if (error.code === "23505") {
                return NextResponse.json(
                    { message: "이미 같은 이름의 필드가 존재합니다." },
                    { status: 409 },
                );
            }
            throw error;
        }

        return NextResponse.json(data, { status: 201 });
    } catch (error) {
        return internalErrorResponse("pf-def-create", error);
    }
}

/** PATCH — 필드 정의 수정 / 순서 일괄 변경 */
export async function PATCH(req: NextRequest) {
    let body: DefBody;
    try {
        body = (await req.json()) as DefBody;
    } catch {
        return NextResponse.json({ message: "Invalid JSON" }, { status: 400 });
    }

    const teamId = body.teamId?.trim();
    if (!teamId) {
        return NextResponse.json(
            { message: "teamId is required" },
            { status: 400 },
        );
    }

    const { user, role, profileId } = await getServerUserRole(teamId);
    if (!user?.email || !role) {
        return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }
    if (role === "viewer") {
        return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    }

    try {
        const svc = createServiceSupabaseClient();
        // 모듈이 꺼진 팀은 막는다 (db/V83 — service_role 은 RLS 를 거치지 않는다)
        if (!(await loadTeamModulesForUser(svc, teamId, user.email)).has("setting_info")) {
            return NextResponse.json({ message: "세팅 정보를 쓰지 않는 팀입니다" }, { status: 403 });
        }

        // 필드 유형 변경(secret → text 등)·순서 변경도 세팅 정보 변경이므로 TOTP 를 요구한다
        const totpDenied = await enforceTotp(svc, req, teamId, profileId);
        if (totpDenied) return totpDenied;

        if (body.reorder && Array.isArray(body.reorder)) {
            const results = await Promise.all(
                body.reorder.map((item) =>
                    svc
                        .from("project_field_definitions")
                        .update({
                            sort_order: item.sort_order,
                            updated_at: new Date().toISOString(),
                        })
                        .eq("id", item.id)
                        .eq("team_id", teamId),
                ),
            );
            const failed = results.find((r) => r.error);
            if (failed?.error) throw failed.error;
            return NextResponse.json({ ok: true });
        }

        const id = body.id;
        if (!id) {
            return NextResponse.json(
                { message: "id is required" },
                { status: 400 },
            );
        }

        const patch: Record<string, unknown> = {
            updated_at: new Date().toISOString(),
        };
        if (body.label !== undefined) patch.label = body.label.trim();
        if (body.name !== undefined) patch.name = body.name.trim();
        if (body.field_type !== undefined) {
            if (!ALLOWED_TYPES.includes(body.field_type)) {
                return NextResponse.json(
                    { message: `Invalid field_type: ${body.field_type}` },
                    { status: 400 },
                );
            }
            patch.field_type = body.field_type;
        }
        if (body.sort_order !== undefined) patch.sort_order = body.sort_order;
        if (body.is_required !== undefined) patch.is_required = body.is_required;
        if (body.options !== undefined) patch.options = body.options;

        const { data, error } = await svc
            .from("project_field_definitions")
            .update(patch)
            .eq("id", id)
            .eq("team_id", teamId)
            .select()
            .single();
        if (error) throw error;

        return NextResponse.json(data);
    } catch (error) {
        return internalErrorResponse("pf-def-update", error);
    }
}

/** DELETE — 필드 정의 삭제 (관련 values, history도 cascade) */
export async function DELETE(req: NextRequest) {
    let body: DefBody;
    try {
        body = (await req.json()) as DefBody;
    } catch {
        return NextResponse.json({ message: "Invalid JSON" }, { status: 400 });
    }

    const teamId = body.teamId?.trim();
    const id = body.id;
    if (!teamId || !id) {
        return NextResponse.json(
            { message: "teamId and id are required" },
            { status: 400 },
        );
    }

    const { user, role, profileId } = await getServerUserRole(teamId);
    if (!user?.email || !role) {
        return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }
    if (role === "viewer") {
        return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    }

    try {
        const svc = createServiceSupabaseClient();
        // 모듈이 꺼진 팀은 막는다 (db/V83 — service_role 은 RLS 를 거치지 않는다)
        if (!(await loadTeamModulesForUser(svc, teamId, user.email)).has("setting_info")) {
            return NextResponse.json({ message: "세팅 정보를 쓰지 않는 팀입니다" }, { status: 403 });
        }

        // 정의 삭제는 값·이력까지 지우므로(cascade) TOTP 를 요구한다
        const totpDenied = await enforceTotp(svc, req, teamId, profileId);
        if (totpDenied) return totpDenied;

        const { error } = await svc
            .from("project_field_definitions")
            .delete()
            .eq("id", id)
            .eq("team_id", teamId);
        if (error) throw error;

        return NextResponse.json({ ok: true });
    } catch (error) {
        return internalErrorResponse("pf-def-delete", error);
    }
}
