import { NextResponse, type NextRequest } from "next/server";
import {
    createServiceSupabaseClient,
    getServerUserRole,
} from "@/infrastructure/supabase/server";
import { internalErrorResponse } from "@/shared/server/apiResponse";
import { encryptField } from "@/shared/server/fieldEncryption";
import { hasAdminPermission } from "@/features/admin/server/adminRepository";
import { loadTeamModulesForUser } from "@/features/team-context/server/teamModules";

/** 자격증명 관리 권한 — 역할 문자열이 아니라 권한(members.manage)으로 판정 */
const CREDENTIAL_MANAGE_PERMISSION = "members.manage" as const;

async function requireCredentialAdmin(teamId: string) {
    const { user, role } = await getServerUserRole(teamId);
    if (!user?.email || !role) return null;
    if (!(await hasAdminPermission(teamId, CREDENTIAL_MANAGE_PERMISSION))) {
        return null;
    }
    return { ...user, email: user.email };
}

type CredentialRow = {
    id: number;
    profile_id: string;
    label: string;
    encrypted_pw: string | null;
    notes: string | null;
    sort_order: number;
    updated_at: string;
};

type MemberInfo = {
    profileId: string;
    displayName: string;
    email: string;
    avatarUrl: string | null;
};

/** GET — 팀원 자격증명 목록 (PW 마스킹) */
export async function GET(req: NextRequest) {
    const teamId = req.nextUrl.searchParams.get("teamId")?.trim();
    if (!teamId) {
        return NextResponse.json({ message: "teamId is required" }, { status: 400 });
    }

    const { user, role, profileId } = await getServerUserRole(teamId);
    if (!user?.email || !role) {
        return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }
    // 뷰어는 운영 현황만 본다 — 세팅 정보·계정 정보는 조회도 막는다
    if (role === "viewer") {
        return NextResponse.json({ message: "뷰어는 계정 정보를 볼 수 없습니다" }, { status: 403 });
    }

    try {
        const svc = createServiceSupabaseClient();
        // 모듈이 꺼진 팀은 막는다 (db/V83 — service_role 은 RLS 를 거치지 않는다)
        if (!(await loadTeamModulesForUser(svc, teamId, user.email)).has("credentials")) {
            return NextResponse.json({ message: "계정 정보를 쓰지 않는 팀입니다" }, { status: 403 });
        }

        // 관리 권한 판정·팀 멤버십·자격증명은 서로 독립이므로 함께 조회한다.
        // 관리 권한 판정은 세션을 다시 읽으므로 위 세션 확인(토큰 갱신 포함)이 끝난 뒤에 시작한다.
        const [canManage, membershipsRes, credsRes] = await Promise.all([
            hasAdminPermission(teamId, CREDENTIAL_MANAGE_PERMISSION),
            svc
                .from("team_memberships")
                .select("profile_id, profiles!inner(id, display_name, email, avatar_url)")
                .eq("team_id", teamId)
                .eq("status", "active"),
            svc
                .from("member_credentials")
                .select("id, profile_id, label, encrypted_pw, notes, sort_order, updated_at")
                .eq("team_id", teamId)
                .order("sort_order"),
        ]);
        // 메모(notes)는 본인 것 또는 관리 권한자만 볼 수 있다
        const actorProfileId = profileId;

        const { data: memberships, error: mErr } = membershipsRes;
        if (mErr) throw mErr;

        const memberMap = new Map<string, MemberInfo>();
        for (const m of memberships ?? []) {
            const p = m.profiles as unknown as {
                id: string;
                display_name: string;
                email: string;
                avatar_url: string | null;
            };
            memberMap.set(String(m.profile_id), {
                profileId: String(p.id),
                displayName: String(p.display_name),
                email: String(p.email),
                avatarUrl: p.avatar_url ? String(p.avatar_url) : null,
            });
        }

        const { data: creds, error: cErr } = credsRes;
        if (cErr) throw cErr;

        const members = [...memberMap.values()].map((member) => ({
            ...member,
            credentials: (creds as CredentialRow[] ?? [])
                .filter((c) => String(c.profile_id) === member.profileId)
                .map((c) => ({
                    id: c.id,
                    label: c.label,
                    hasPassword: Boolean(c.encrypted_pw),
                    notes:
                        canManage || String(c.profile_id) === actorProfileId
                            ? c.notes
                            : null,
                    sortOrder: c.sort_order,
                    updatedAt: c.updated_at,
                })),
        }));

        return NextResponse.json({ members });
    } catch (error) {
        return internalErrorResponse("mc-list", error);
    }
}

type CreateBody = {
    teamId?: string;
    profileId?: string;
    label?: string;
    password?: string;
    notes?: string;
};

/** POST — 자격증명 추가 (관리자만) */
export async function POST(req: NextRequest) {
    let body: CreateBody;
    try {
        body = (await req.json()) as CreateBody;
    } catch {
        return NextResponse.json({ message: "Invalid JSON" }, { status: 400 });
    }

    const teamId = body.teamId?.trim();
    const profileId = body.profileId?.trim();
    const label = body.label?.trim();
    if (!teamId || !profileId || !label) {
        return NextResponse.json(
            { message: "teamId, profileId, label are required" },
            { status: 400 },
        );
    }

    const user = await requireCredentialAdmin(teamId);
    if (!user) {
        return NextResponse.json({ message: "Admin access required" }, { status: 403 });
    }

    try {
        const svc = createServiceSupabaseClient();
        // 모듈이 꺼진 팀은 막는다 (db/V83 — service_role 은 RLS 를 거치지 않는다)
        if (!(await loadTeamModulesForUser(svc, teamId, user.email)).has("credentials")) {
            return NextResponse.json({ message: "계정 정보를 쓰지 않는 팀입니다" }, { status: 403 });
        }

        // 대상 프로필이 이 팀의 활성 구성원인지 확인 — 다른 팀 사용자에게
        // 이 팀 자격증명을 붙이지 못하게 한다
        const { data: targetMembership, error: targetErr } = await svc
            .from("team_memberships")
            .select("id")
            .eq("team_id", teamId)
            .eq("profile_id", profileId)
            .eq("status", "active")
            .maybeSingle();
        if (targetErr) throw targetErr;
        if (!targetMembership) {
            return NextResponse.json(
                { message: "profileId is not a member of this team" },
                { status: 400 },
            );
        }

        const encryptedPw = body.password?.trim()
            ? encryptField(body.password.trim())
            : null;

        const { data, error } = await svc
            .from("member_credentials")
            .insert({
                team_id: teamId,
                profile_id: profileId,
                label,
                encrypted_pw: encryptedPw,
                notes: body.notes?.trim() || null,
            })
            .select("id")
            .single();

        if (error) throw error;

        // 감사 로그 — 데이터 변경과 별도 커밋이므로 실패해도 성공 응답 유지
        const { error: auditErr } = await svc.from("member_credential_audit_logs").insert({
            team_id: teamId,
            credential_id: data.id,
            action: "create",
            actor_email: user.email,
        });
        if (auditErr) console.error("[mc-create] audit log failed:", auditErr);

        return NextResponse.json({ ok: true, id: data.id });
    } catch (error) {
        return internalErrorResponse("mc-create", error);
    }
}

type UpdateBody = {
    teamId?: string;
    id?: number;
    label?: string;
    password?: string;
    notes?: string;
};

/** PATCH — 자격증명 수정 (관리자만) */
export async function PATCH(req: NextRequest) {
    let body: UpdateBody;
    try {
        body = (await req.json()) as UpdateBody;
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

    const user = await requireCredentialAdmin(teamId);
    if (!user) {
        return NextResponse.json({ message: "Admin access required" }, { status: 403 });
    }

    try {
        const svc = createServiceSupabaseClient();
        // 모듈이 꺼진 팀은 막는다 (db/V83 — service_role 은 RLS 를 거치지 않는다)
        if (!(await loadTeamModulesForUser(svc, teamId, user.email)).has("credentials")) {
            return NextResponse.json({ message: "계정 정보를 쓰지 않는 팀입니다" }, { status: 403 });
        }

        const update: Record<string, unknown> = {
            updated_at: new Date().toISOString(),
        };
        if (body.label !== undefined) update.label = body.label.trim();
        if (body.notes !== undefined) update.notes = body.notes.trim() || null;
        if (body.password !== undefined) {
            update.encrypted_pw = body.password.trim()
                ? encryptField(body.password.trim())
                : null;
        }

        const { error } = await svc
            .from("member_credentials")
            .update(update)
            .eq("id", id)
            .eq("team_id", teamId);

        if (error) throw error;

        // 감사 로그 — 실패해도 데이터 변경은 이미 완료
        const { error: auditErr } = await svc.from("member_credential_audit_logs").insert({
            team_id: teamId,
            credential_id: id,
            action: "update",
            actor_email: user.email,
        });
        if (auditErr) console.error("[mc-update] audit log failed:", auditErr);

        return NextResponse.json({ ok: true });
    } catch (error) {
        return internalErrorResponse("mc-update", error);
    }
}

type DeleteBody = { teamId?: string; id?: number };

/** DELETE — 자격증명 삭제 (관리자만) */
export async function DELETE(req: NextRequest) {
    let body: DeleteBody;
    try {
        body = (await req.json()) as DeleteBody;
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

    const user = await requireCredentialAdmin(teamId);
    if (!user) {
        return NextResponse.json({ message: "Admin access required" }, { status: 403 });
    }

    try {
        const svc = createServiceSupabaseClient();
        // 모듈이 꺼진 팀은 막는다 (db/V83 — service_role 은 RLS 를 거치지 않는다)
        if (!(await loadTeamModulesForUser(svc, teamId, user.email)).has("credentials")) {
            return NextResponse.json({ message: "계정 정보를 쓰지 않는 팀입니다" }, { status: 403 });
        }

        const { error } = await svc
            .from("member_credentials")
            .delete()
            .eq("id", id)
            .eq("team_id", teamId);

        if (error) throw error;

        // 감사 로그 — 삭제 성공 후 기록하여 미삭제 delete 로그 방지
        const { error: auditErr } = await svc.from("member_credential_audit_logs").insert({
            team_id: teamId,
            credential_id: id,
            action: "delete",
            actor_email: user.email,
        });
        if (auditErr) console.error("[mc-delete] audit log failed:", auditErr);

        return NextResponse.json({ ok: true });
    } catch (error) {
        return internalErrorResponse("mc-delete", error);
    }
}
