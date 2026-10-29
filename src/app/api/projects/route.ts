import { NextResponse, type NextRequest } from "next/server";
import {
    createServiceSupabaseClient,
    getServerUserRole,
} from "@/infrastructure/supabase/server";
import { internalErrorResponse } from "@/shared/server/apiResponse";
import { enforceTotp } from "@/shared/server/totpGate";

type DeleteBody = {
    teamId?: string;
    projectId?: number;
};

/**
 * DELETE — 프로젝트 삭제. 세팅 정보(필드 값)까지 cascade 로 지우므로 TOTP 를 요구한다.
 * 브라우저의 직접 삭제는 V73 에서 막았고, 삭제는 이 라우트(service_role)로만 한다.
 */
export async function DELETE(req: NextRequest) {
    let body: DeleteBody;
    try {
        body = (await req.json()) as DeleteBody;
    } catch {
        return NextResponse.json({ message: "Invalid JSON" }, { status: 400 });
    }

    const teamId = body.teamId?.trim();
    const projectId = body.projectId;
    if (!teamId || !Number.isInteger(projectId)) {
        return NextResponse.json(
            { message: "teamId and projectId are required" },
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

        const totpDenied = await enforceTotp(svc, req, teamId, profileId);
        if (totpDenied) return totpDenied;

        const { data, error } = await svc
            .from("projects")
            .delete()
            .eq("id", projectId!)
            .eq("team_id", teamId)
            .select("id");
        if (error) throw error;
        if (!data?.length) {
            return NextResponse.json({ message: "Project not found" }, { status: 404 });
        }

        return NextResponse.json({ ok: true });
    } catch (error) {
        return internalErrorResponse("project-delete", error);
    }
}
