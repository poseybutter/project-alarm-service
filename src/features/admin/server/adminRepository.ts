import "server-only";

import { randomUUID } from "node:crypto";
import {
  createServiceSupabaseClient,
  getServerUser,
} from "@/infrastructure/supabase/server";
import {
  ALL_ADMIN_PERMISSIONS,
  normalizeAdminRole,
  normalizeMemberStatus,
} from "@/features/admin/permissions";
import {
  loadMembershipAuthorizationIndex,
  type MembershipAuthorization,
} from "@/features/admin/server/authorizationRepository";
import {
  LAST_ADMIN_MESSAGE,
  losesTeamAdmin,
  selfAccountChangeViolation,
  selfChangeViolation,
} from "@/features/admin/server/memberChangeRules";
import {
  isIdentitySchemaUnavailable,
  loadNormalizedIdentity,
} from "@/features/identity/server/identityRepository";
import type {
  AccessRequest,
  AdminActivity,
  AdminBootstrap,
  AdminDashboard,
  AdminIdentity,
  AdminMember,
  AdminScope,
  AdminTeam,
  AdminPermission,
  MemberStatus,
  OrgGrade,
  TeamModuleKey,
} from "@/features/admin/types";
import { ALL_TEAM_MODULES } from "@/features/admin/types";
import { DEFAULT_REPORT_END_DOW, DEFAULT_REPORT_START_DOW, normalizeDow } from "@/shared/constants";
import { mapWithConcurrency } from "@/shared/server/concurrency";
import { isAppMaster } from "@/features/team-context/server/appMaster";
import {
  loadMemberLastActivity,
  type MemberLastActivity,
} from "@/features/admin/server/memberActivity";

type PlayerRow = {
  id: number;
  membership_id?: string | null;
  is_default?: boolean;
  name: string | null;
  email: string | null;
  avatar_url: string | null;
  team_id: string | null;
  role: string | null;
  status: string | null;
  level: number | null;
  exp: number | null;
  created_at?: string | null;
  sort_order?: number;
  account_status?: string | null;
  account_suspended?: boolean;
  authorization?: MembershipAuthorization;
};

type TeamRow = {
  id: string;
  name: string;
  description: string | null;
  status: "active" | "archived";
  reportStartDow: number;
  reportEndDow: number;
};

type TeamDbRow = {
  id: string;
  name: string;
  description: string | null;
  status: "active" | "archived";
  report_start_dow?: number | null;
  report_end_dow?: number | null;
};

function toTeamRow(row: TeamDbRow): TeamRow {
  return {
    id: String(row.id),
    name: String(row.name),
    description: row.description ?? null,
    status: row.status,
    reportStartDow: normalizeDow(row.report_start_dow, DEFAULT_REPORT_START_DOW),
    reportEndDow: normalizeDow(row.report_end_dow, DEFAULT_REPORT_END_DOW),
  };
}

export class AdminApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly requestId = randomUUID(),
  ) {
    super(message);
  }
}

function fallbackTeamName(teamId: string | null) {
  if (!teamId) return "미배정";
  return teamId;
}

async function loadTeams(): Promise<TeamRow[]> {
  const service = createServiceSupabaseClient();
  const { data, error } = await service
    .from("teams")
    .select("id, name, description, status, report_start_dow, report_end_dow")
    .order("name");

  if (!error) return ((data ?? []) as TeamDbRow[]).map(toTeamRow);
  if (error.code === "42703") {
    // V88 전 — 리포트 요일 없이 (기본 목~목)
    const { data: v29Teams, error: v29Error } = await service
      .from("teams")
      .select("id, name, description, status")
      .order("name");
    if (!v29Error) return ((v29Teams ?? []) as TeamDbRow[]).map(toTeamRow);
    if (v29Error.code !== "42703") throw v29Error;
    const { data: legacyTeams, error: legacyError } = await service
      .from("teams")
      .select("id, name")
      .order("name");
    if (legacyError) throw legacyError;
    return (legacyTeams ?? []).map((team) => ({
      id: String(team.id),
      name: String(team.name),
      description: null,
      status: "active" as const,
      reportStartDow: DEFAULT_REPORT_START_DOW,
      reportEndDow: DEFAULT_REPORT_END_DOW,
    }));
  }
  throw error;
}

async function loadActor(email: string) {
  const service = createServiceSupabaseClient();
  const normalized = await loadNormalizedIdentity(service, email);
  if (normalized?.profile && normalized.memberships.length > 0) {
    const authorizationIndex = await loadMembershipAuthorizationIndex(service, {
      membershipIds: normalized.memberships.map((membership) => membership.id),
    });
    return normalized.memberships.map(
      (membership): PlayerRow => ({
        id: membership.legacyPlayerId ?? 0,
        name: normalized.profile?.displayName ?? null,
        email: normalized.profile?.email ?? email,
        avatar_url: normalized.profile?.avatarUrl ?? null,
        team_id: membership.teamId,
        role: membership.role,
        status:
          normalized.profile?.accountStatus === "active" &&
          membership.status === "active"
            ? "active"
            : "suspended",
        level: null,
        exp: null,
        authorization: authorizationIndex.byMembershipId.get(membership.id),
      }),
    );
  }

  return [];
}

async function loadOrganizationAdmin(email: string) {
  const service = createServiceSupabaseClient();
  const { data, error } = await service
    .from("organization_admins")
    .select("email")
    .eq("email", email.toLowerCase())
    .maybeSingle();
  if (error?.code === "42P01" || error?.code === "42703") {
    return false;
  }
  if (error) throw error;
  return Boolean(data);
}

export async function requireAdminSession(
  requestedTeamId?: string | null,
  requiredPermission: AdminPermission = "admin.read",
): Promise<AdminBootstrap> {
  const { user } = await getServerUser();
  if (!user?.email) throw new AdminApiError("로그인이 필요합니다.", 401);

  // loadActor·loadOrganizationAdmin은 인증 판단에 필요하므로 병렬 실행.
  // loadTeams는 서비스롤을 사용하므로 권한 확인 후에만 실행한다.
  const [memberships, isOrganizationAdmin, appMaster] = await Promise.all([
    loadActor(user.email),
    loadOrganizationAdmin(user.email),
    isAppMaster(user.email),
  ]);

  const activeMemberships = memberships.filter(
    (membership) => membership.status === "active",
  );
  if (activeMemberships.length === 0) {
    throw new AdminApiError("활성화된 소속이 없습니다.", 403);
  }

  const adminMemberships = activeMemberships.filter((membership) =>
    membershipPermissions(membership).includes("admin.read"),
  );
  if (!isOrganizationAdmin && adminMemberships.length === 0) {
    throw new AdminApiError("관리자 권한이 없습니다.", 403);
  }

  const teams = await loadTeams();
  const allowedTeamIds = new Set(
    isOrganizationAdmin
      ? teams.map((team) => team.id)
      : adminMemberships
          .map((membership) => membership.team_id)
          .filter((id): id is string => Boolean(id)),
  );

  if (requestedTeamId && !allowedTeamIds.has(requestedTeamId)) {
    throw new AdminApiError("선택한 팀을 관리할 권한이 없습니다.", 403);
  }

  const teamScopes: AdminScope[] = teams
    .filter((team) => team.status === "active")
    .filter((team) => allowedTeamIds.has(team.id))
    .map((team) => ({
      kind: "team",
      teamId: team.id,
      label: team.name,
      permissions:
        adminMemberships.find((membership) => membership.team_id === team.id)
          ?.authorization?.permissions ?? [...ALL_ADMIN_PERMISSIONS],
    }));
  const scopes: AdminScope[] = isOrganizationAdmin
    ? [
        {
          kind: "organization",
          teamId: null,
          label: "조직 전체",
          permissions: [...ALL_ADMIN_PERMISSIONS],
        },
        ...teams
          .filter((team) => team.status === "active")
          .map((team) => ({
            kind: "team" as const,
            teamId: team.id,
            label: team.name,
            permissions: [...ALL_ADMIN_PERMISSIONS],
          })),
      ]
    : teamScopes;
  // 요청한 팀의 scope 가 없으면(보관된 팀 등) 다른 팀으로 대체하지 않는다.
  // 대체하면 권한 검사는 다른 팀 기준으로, 변경은 요청한 팀에 적용된다.
  const currentScope = requestedTeamId
    ? scopes.find((scope) => scope.teamId === requestedTeamId)
    : scopes[0];
  if (requestedTeamId && !currentScope) {
    throw new AdminApiError("선택한 팀을 관리할 권한이 없습니다.", 403);
  }
  if (!currentScope) {
    throw new AdminApiError("관리 가능한 팀이 없습니다.", 403);
  }
  if (!currentScope.permissions.includes(requiredPermission)) {
    throw new AdminApiError("이 작업을 수행할 권한이 없습니다.", 403);
  }

  const first = memberships[0];
  const identity: AdminIdentity = {
    email: user.email,
    name:
      first?.name ||
      (user.user_metadata?.full_name as string | undefined) ||
      user.email.split("@")[0],
    avatarUrl: first?.avatar_url ?? null,
    isOrganizationAdmin,
    // app_masters 는 organization_admins FK 라 앱 마스터는 항상 조직 관리자 (db/V89)
    isAppMaster: isOrganizationAdmin && appMaster,
  };

  return { identity, scopes, currentScope };
}

/**
 * 일반 API 라우트용 권한 확인. `role === "admin"` 문자열 비교 대신
 * 역할·권한(role_permissions) 기준으로 판정한다. 조직 관리자도 포함된다.
 * 권한이 없으면(401/403) false, 그 외 오류는 그대로 던진다.
 */
export async function hasAdminPermission(
  teamId: string,
  permission: AdminPermission,
): Promise<boolean> {
  try {
    await requireAdminSession(teamId, permission);
    return true;
  } catch (error) {
    if (
      error instanceof AdminApiError &&
      (error.status === 401 || error.status === 403)
    ) {
      return false;
    }
    throw error;
  }
}

const SYSTEM_ROLE_KEY_BY_ROLE = {
  admin: "team_admin",
  member: "team_member",
  viewer: "team_viewer",
} as const;

/** 시스템 역할 키를 team_memberships.role 컬럼 값으로 바꾼다. 커스텀 역할은 member. */
function membershipRoleForRole(role: {
  team_id: string | null;
  role_key: string;
}): "admin" | "member" | "viewer" {
  if (role.team_id === null && role.role_key === "team_admin") return "admin";
  if (role.team_id === null && role.role_key === "team_viewer") return "viewer";
  return "member";
}

/**
 * 호출자가 보유하지 않은 권한을 다른 구성원에게 부여하지 못하게 한다.
 * admin 역할(legacy)은 전체 권한과 같으므로 전체 권한 보유자만 부여할 수 있다.
 */
async function assertCanAssignRole(
  bootstrap: AdminBootstrap,
  target: { role?: "admin" | "member" | "viewer"; roleId?: string },
) {
  const held = new Set<string>(bootstrap.currentScope.permissions);
  let required: string[] = [];
  if (target.role === "admin") {
    required = [...ALL_ADMIN_PERMISSIONS];
  } else if (target.roleId) {
    const service = createServiceSupabaseClient();
    const { data, error } = await service
      .from("role_permissions")
      .select("permission_key")
      .eq("role_id", target.roleId);
    if (error) throw error;
    required = (data ?? []).map((row) => row.permission_key as string);
  }
  if (required.some((permission) => !held.has(permission))) {
    throw new AdminApiError(
      "보유하지 않은 권한이 포함된 역할은 부여할 수 없습니다.",
      403,
    );
  }
}

/**
 * 마지막 관리자 판정 — 활성 멤버십 기준 (ADR: 팀 사용자 판정 기준)
 * 대상을 뺀 나머지 중 계정까지 활성인 관리자가 없으면 막는다 (계정 정지는 멤버십 상태를 바꾸지 않는다)
 */
async function assertKeepsTeamAdmin(
  service: ReturnType<typeof createServiceSupabaseClient>,
  teamId: string,
  targetEmail: string | null,
  change: Parameters<typeof losesTeamAdmin>[0],
) {
  if (!losesTeamAdmin(change)) return;
  let query = service
    .from("team_memberships")
    .select("id, profiles!inner(email, account_status)", { count: "exact", head: true })
    .eq("team_id", teamId)
    .eq("role", "admin")
    .eq("status", "active")
    .eq("profiles.account_status", "active");
  // 이메일이 없는 레거시 대상은 뺄 수 없으므로, 대상이 포함됐다고 보고 2명 이상을 요구한다
  if (targetEmail) query = query.neq("profiles.email", targetEmail.toLowerCase());
  const { count, error } = await query;
  if (error) throw error;
  if ((count ?? 0) < (targetEmail ? 1 : 2)) {
    throw new AdminApiError(LAST_ADMIN_MESSAGE, 409);
  }
}

/** 특정 팀 scope 에서 해당 권한을 갖는지. 보관된 팀은 scope 가 없으므로 false. */
function hasTeamPermission(
  bootstrap: AdminBootstrap,
  teamId: string,
  permission: AdminPermission,
) {
  return bootstrap.scopes.some(
    (scope) =>
      scope.kind === "team" &&
      scope.teamId === teamId &&
      scope.permissions.includes(permission),
  );
}

function membershipPermissions(membership: PlayerRow): AdminPermission[] {
  if (membership.authorization) return membership.authorization.permissions;
  return membership.role === "admin"
    ? [...ALL_ADMIN_PERMISSIONS]
    : [];
}

function applyScope<T>(query: T, teamId: string | null): T {
  if (!teamId) return query;
  return (query as { eq: (column: string, value: string) => T }).eq(
    "team_id",
    teamId,
  );
}

function toAdminMember(
  row: PlayerRow,
  teamNames: Map<string, string>,
): AdminMember {
  const role = normalizeAdminRole(row.role);
  return {
    id: row.id,
    membershipId: row.membership_id ?? null,
    isDefault: row.is_default ?? true,
    name: row.name || row.email?.split("@")[0] || "이름 미등록",
    email: row.email || "이메일 미등록",
    avatarUrl: row.avatar_url,
    teamId: row.team_id,
    teamName: row.team_id
      ? (teamNames.get(row.team_id) ?? fallbackTeamName(row.team_id))
      : "미배정",
    role,
    status: normalizeMemberStatus(row.status),
    level: row.level,
    exp: row.exp,
    roleId: row.authorization?.roleId ?? null,
    roleKey:
      row.authorization?.roleKey ??
      (role === "admin" ? "team_admin" : "team_member"),
    roleName:
      row.authorization?.roleName ??
      (role === "admin" ? "팀 관리자" : "구성원"),
    sortOrder: row.sort_order ?? 0,
    accountStatus:
      row.account_status === "pending" ||
      row.account_status === "suspended" ||
      row.account_status === "rejected"
        ? row.account_status
        : "active",
    accountSuspended: row.account_suspended ?? false,
    orgGrade: null,
    lastSignInAt: null,
    lastActiveAt: null,
  };
}

/**
 * 조직 단위 등급 이메일 (보기 전용 표시용) — organization_admins(V29)·app_masters(V89).
 * 테이블이 없는 환경은 빈 집합. 그 밖의 오류는 표시만 빠지도록 빈 집합으로 둔다 (권한 판정에는 쓰지 않음).
 */
async function loadOrgGradeEmails(service: ReturnType<typeof createServiceSupabaseClient>) {
  const load = async (table: "organization_admins" | "app_masters") => {
    const { data, error } = await service.from(table).select("email");
    if (error) {
      if (error.code !== "42P01" && error.code !== "PGRST205") {
        console.error(`[admin] ${table} 조회 실패`, { code: error.code });
      }
      return new Set<string>();
    }
    return new Set((data ?? []).map((row) => String(row.email).toLowerCase()));
  };
  const [organizationAdmins, appMasters] = await Promise.all([
    load("organization_admins"),
    load("app_masters"),
  ]);
  return { organizationAdmins, appMasters };
}

function orgGradeOf(
  email: string,
  grades: Awaited<ReturnType<typeof loadOrgGradeEmails>>,
): OrgGrade | null {
  const normalized = email.toLowerCase();
  if (grades.appMasters.has(normalized)) return "app_master";
  if (grades.organizationAdmins.has(normalized)) return "organization_admin";
  return null;
}

/** 조직 관리자가 직접 정지한 계정 이메일. V70 미적용(컬럼 없음)이면 빈 집합. */
async function loadSuspendedAccountEmails(
  service: ReturnType<typeof createServiceSupabaseClient>,
  emails: string[],
) {
  if (emails.length === 0) return new Set<string>();
  const { data, error } = await service
    .from("profiles")
    .select("email")
    .in("email", emails)
    .not("account_suspended_at", "is", null);
  if (error?.code === "42703") return new Set<string>();
  if (error) throw error;
  return new Set((data ?? []).map((row) => String(row.email).toLowerCase()));
}

/**
 * team_memberships + profiles JOIN으로 구성원 조회 (정규화 경로).
 * team_memberships.status + profiles.account_status를 조합해 실제 표시 상태 결정:
 *   active    → active
 *   suspended + account_status=pending   → pending
 *   suspended + account_status=rejected  → rejected
 *   suspended + account_status=active    → suspended
 * gamification 데이터(level/exp)는 players에서 보완 (V31 호환 단계).
 */
async function queryAdminMembersNormalized(teamId: string | null): Promise<PlayerRow[]> {
  const service = createServiceSupabaseClient();

  const WITH_SORT_ORDER =
    "id, legacy_player_id, team_id, role, status, is_default, sort_order, profiles!inner(display_name, email, avatar_url, account_status)";
  const WITHOUT_SORT_ORDER =
    "id, legacy_player_id, team_id, role, status, is_default, profiles!inner(display_name, email, avatar_url, account_status)";

  const runNormalized = async (withSortOrder: boolean) => {
    let query = service
      .from("team_memberships")
      .select(withSortOrder ? WITH_SORT_ORDER : WITHOUT_SORT_ORDER);
    if (teamId) query = query.eq("team_id", teamId);
    if (withSortOrder) query = query.order("sort_order", { ascending: true });
    // id를 보조 정렬 키로 둬 같은 sort_order에서도 표시 순서가 결정적이도록 한다
    const { data, error } = await query.order("id", { ascending: true });
    return {
      data: data as (Record<string, unknown> & { sort_order?: number })[] | null,
      error,
    };
  };

  let { data: tmRows, error: tmError } = await runNormalized(true);
  if (tmError && (tmError as { code?: string }).code === "42703") {
    // sort_order 컬럼만 없는 경우(V48 미적용) — identity 스키마는 살아 있으므로
    // players로 폴백하지 않고 같은 정규화 쿼리를 sort_order 없이 재시도한다.
    ({ data: tmRows, error: tmError } = await runNormalized(false));
  }
  if (tmError) throw tmError;

  // gamification 데이터는 players에서 보완 (team_memberships에 없음)
  const legacyIds = (tmRows ?? [])
    .map((r) => r.legacy_player_id)
    .filter((id): id is number => typeof id === "number" && id > 0);

  const levelMap = new Map<number, { level: number | null; exp: number | null }>();
  if (legacyIds.length > 0) {
    const { data: playerRows } = await service
      .from("players")
      .select("id, level, exp")
      .in("id", legacyIds);
    for (const p of playerRows ?? []) {
      levelMap.set(Number(p.id), {
        level: typeof p.level === "number" ? p.level : null,
        exp: typeof p.exp === "number" ? p.exp : null,
      });
    }
  }

  const suspendedEmails = await loadSuspendedAccountEmails(
    service,
    [
      ...new Set(
        (tmRows ?? []).map((r) =>
          String((r.profiles as { email?: string } | null)?.email ?? "").toLowerCase(),
        ),
      ),
    ].filter(Boolean),
  );

  return (tmRows ?? [])
    .map((r) => {
      const profile = r.profiles as unknown as {
        display_name: string;
        email: string;
        avatar_url: string | null;
        account_status: string;
      };
      // legacy_player_id 없는 행(두 번째 이상 팀 멤버십)은 gamification 데이터가 없음
      const legacyId =
        typeof r.legacy_player_id === "number" && r.legacy_player_id > 0
          ? r.legacy_player_id
          : 0;
      const gm = legacyId > 0 ? levelMap.get(legacyId) : undefined;
      const effectiveStatus =
        r.status === "active"
          ? "active"
          : profile.account_status === "pending"
            ? "pending"
            : profile.account_status === "rejected"
              ? "rejected"
              : "suspended";
      return {
        id: legacyId,
        membership_id: String(r.id),
        is_default: Boolean(r.is_default),
        name: profile.display_name ?? null,
        email: profile.email ?? null,
        avatar_url: profile.avatar_url ?? null,
        team_id: r.team_id ? String(r.team_id) : null,
        role: r.role ?? null,
        status: effectiveStatus,
        level: gm?.level ?? null,
        exp: gm?.exp ?? null,
        sort_order: typeof r.sort_order === "number" ? r.sort_order : 0,
        account_status: profile.account_status ?? null,
        account_suspended: suspendedEmails.has((profile.email ?? "").toLowerCase()),
      } as PlayerRow;
    });
}

async function queryAdminMembers(
  teamId: string | null,
  knownTeams?: TeamRow[],
) {
  const service = createServiceSupabaseClient();
  const teams = knownTeams ?? (await loadTeams());
  const teamNames = new Map(teams.map((team) => [team.id, team.name]));

  const rows = await queryAdminMembersNormalized(teamId);

  const authorizationIndex = await loadMembershipAuthorizationIndex(service, {
    legacyPlayerIds: rows.map((row) => row.id).filter((id) => id > 0),
  });
  return rows.map((row) =>
    toAdminMember(
      {
        ...row,
        authorization: authorizationIndex.byLegacyPlayerId.get(row.id),
      },
      teamNames,
    ),
  );
}

export async function listAdminMembers(teamId: string | null) {
  const bootstrap = await requireAdminSession(teamId, "members.read");
  const members = await queryAdminMembers(bootstrap.currentScope.teamId);
  // 조직 단위 등급은 조직 관리자 이상에게만 보여 준다 (팀 관리자에게는 null)
  if (!bootstrap.identity.isOrganizationAdmin) return members;
  const service = createServiceSupabaseClient();
  // 마지막 접속·로그인 시각은 앱 마스터에게만 내려 준다 (db/V90)
  const [grades, activity] = await Promise.all([
    loadOrgGradeEmails(service),
    bootstrap.identity.isAppMaster
      ? loadMemberLastActivity(service, members.map((member) => member.email))
      : Promise.resolve(new Map<string, MemberLastActivity>()),
  ]);
  return members.map((member) => {
    const last = activity.get(member.email.toLowerCase());
    return {
      ...member,
      orgGrade: orgGradeOf(member.email, grades),
      lastSignInAt: last?.lastSignInAt ?? null,
      lastActiveAt: last?.lastActiveAt ?? null,
    };
  });
}

/**
 * 접근 요청 대상(players.status = pending|rejected)을 조회한다.
 * 신규 가입자는 team_id = null 인 players 행만 생기고 team_memberships 는
 * 만들어지지 않으므로(V31 트리거는 team_id 가 있을 때만 생성) 멤버십이 아닌
 * players 를 기준으로 본다.
 *   - 조직 범위(teamId=null): 전체
 *   - 팀 범위: 해당 팀을 요청한 행 (+ 조직 관리자는 팀 미지정 요청도)
 */
async function queryAccessRequestPlayers(
  teamId: string | null,
  includeUnassigned: boolean,
  statuses: string[] = ["pending", "rejected"],
): Promise<PlayerRow[]> {
  const service = createServiceSupabaseClient();
  let query = service
    .from("players")
    .select("id, name, email, avatar_url, team_id, role, status, level, exp")
    .in("status", statuses);
  if (teamId) {
    query = includeUnassigned
      ? query.or(`team_id.eq.${teamId},team_id.is.null`)
      : query.eq("team_id", teamId);
  }
  const { data, error } = await query.order("id", { ascending: true });
  if (error) throw error;
  return (data ?? []) as PlayerRow[];
}

export async function listAccessRequests(teamId: string | null) {
  const bootstrap = await requireAdminSession(teamId, "requests.review");
  const effectiveTeamId = bootstrap.currentScope.teamId;
  const teams = await loadTeams();
  const teamNames = new Map(teams.map((team) => [team.id, team.name]));
  // 대기·거절 행은 멤버십이 없으므로 역할 인덱스 조회 없이 그대로 변환한다.
  const pendingMembers = (
    await queryAccessRequestPlayers(
      effectiveTeamId,
      bootstrap.identity.isOrganizationAdmin,
    )
  ).map((row) => toAdminMember(row, teamNames));

  if (pendingMembers.length === 0) return [];

  const service = createServiceSupabaseClient();
  const emails = Array.from(
    new Set(pendingMembers.map((member) => member.email.toLowerCase())),
  );
  const { data: profileRows, error: profileError } = await service
    .from("profiles")
    .select("id, email")
    .in("email", emails);

  if (profileError && !isIdentitySchemaUnavailable(profileError)) {
    throw profileError;
  }

  const profiles = profileError
    ? []
    : ((profileRows ?? []) as { id: string; email: string }[]);
  const emailByProfileId = new Map(
    profiles.map((profile) => [profile.id, profile.email.toLowerCase()]),
  );
  const requestByEmail = new Map<
    string,
    { requestedTeamId: string | null; requestedAt: string | null }
  >();

  if (profiles.length > 0) {
    const { data: requestRows, error: requestError } = await service
      .from("access_requests")
      .select("profile_id, requested_team_id, requested_at")
      .in(
        "profile_id",
        profiles.map((profile) => profile.id),
      )
      .in("status", ["pending", "rejected"])
      .order("requested_at", { ascending: false });

    if (requestError && !isIdentitySchemaUnavailable(requestError)) {
      throw requestError;
    }

    for (const request of requestRows ?? []) {
      const email = emailByProfileId.get(String(request.profile_id));
      if (!email || requestByEmail.has(email)) continue;
      requestByEmail.set(email, {
        requestedTeamId: request.requested_team_id
          ? String(request.requested_team_id)
          : null,
        requestedAt: request.requested_at
          ? String(request.requested_at)
          : null,
      });
    }
  }

  return pendingMembers.map((member): AccessRequest => {
    const request = requestByEmail.get(member.email.toLowerCase());
    const requestedTeamId = request?.requestedTeamId ?? member.teamId;
    return {
      ...member,
      teamId: requestedTeamId,
      teamName: requestedTeamId
        ? (teamNames.get(requestedTeamId) ?? requestedTeamId)
        : member.teamName,
      requestedAt: request?.requestedAt ?? null,
    };
  });
}

async function countScopedRows(table: string, teamId: string | null) {
  const service = createServiceSupabaseClient();
  let query = service.from(table).select("id", { count: "exact", head: true });
  query = applyScope(query, teamId);
  const { count, error } = await query;
  if (error) {
    if (error.code === "42P01" || error.code === "42703") return 0;
    throw error;
  }
  return count ?? 0;
}

/**
 * 팀별 행 수를 head-count 쿼리로 집계한다.
 * 테이블 전체를 1000행씩 내려받아 세면 행 수에 비례해 느려지므로,
 * 집계는 DB 에 맡기고 팀당 카운트 한 건만 받는다.
 */
async function countRowsByTeams(
  table: "projects" | "tasks",
  teamIds: string[],
): Promise<Map<string, number>> {
  if (teamIds.length === 0) return new Map();
  const service = createServiceSupabaseClient();
  try {
    const entries = await mapWithConcurrency(teamIds, 8, async (teamId) => {
      const { count, error } = await service
        .from(table)
        .select("id", { count: "exact", head: true })
        .eq("team_id", teamId);
      if (error) throw error;
      return [teamId, count ?? 0] as const;
    });
    return new Map(entries);
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    if (code === "42P01" || code === "42703") return new Map();
    throw error;
  }
}

async function countProjectsByTeams(teamIds: string[]) {
  return countRowsByTeams("projects", teamIds);
}

async function countTasksByTeams(teamIds: string[]) {
  return countRowsByTeams("tasks", teamIds);
}

async function countOpenTasks(teamId: string | null) {
  const service = createServiceSupabaseClient();
  let query = service
    .from("tasks")
    .select("id", { count: "exact", head: true })
    .neq("status", "완료");
  query = applyScope(query, teamId);
  const { count, error } = await query;
  if (error) {
    if (error.code === "42P01" || error.code === "42703") return 0;
    throw error;
  }
  return count ?? 0;
}

async function queryAdminAuditLogs(
  teamId: string | null,
): Promise<AdminActivity[]> {
  const service = createServiceSupabaseClient();
  let query = service
    .from("admin_audit_logs")
    .select("id, action, actor_email, target_label, created_at")
    .order("created_at", { ascending: false })
    .limit(100);
  query = applyScope(query, teamId);
  const { data, error } = await query;
  if (error?.code === "42P01") return [];
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: String(row.id),
    action: String(row.action),
    actorEmail: String(row.actor_email),
    targetLabel: String(row.target_label ?? "-"),
    createdAt: String(row.created_at),
  }));
}

export async function listAdminAuditLogs(
  teamId: string | null,
): Promise<AdminActivity[]> {
  const bootstrap = await requireAdminSession(teamId, "audit.read");
  return queryAdminAuditLogs(bootstrap.currentScope.teamId);
}

export async function getAdminDashboard(
  teamId: string | null,
): Promise<AdminDashboard> {
  const bootstrap = await requireAdminSession(teamId);
  const effectiveTeamId = bootstrap.currentScope.teamId;
  const teams = await loadTeams();
  const [allMembers, pendingPlayers, activeProjects, openTasks, recentActivity] =
    await Promise.all([
      queryAdminMembers(effectiveTeamId, teams),
      // 신규 가입 대기자는 멤버십이 없어 allMembers 에 잡히지 않는다
      queryAccessRequestPlayers(
        effectiveTeamId,
        bootstrap.identity.isOrganizationAdmin,
        ["pending"],
      ),
      countScopedRows("projects", effectiveTeamId),
      countOpenTasks(effectiveTeamId),
      queryAdminAuditLogs(effectiveTeamId),
    ]);

  const scopeTeams = effectiveTeamId
    ? teams.filter((team) => team.id === effectiveTeamId)
    : teams.filter((team) => team.status === "active");
  const scopeTeamIds = scopeTeams.map((team) => team.id);
  const [projectCountsByTeam, taskCountsByTeamDash] = await Promise.all([
    countProjectsByTeams(scopeTeamIds),
    countTasksByTeams(scopeTeamIds),
  ]);
  const teamSummaries: AdminTeam[] = scopeTeams.map((team) => {
    const teamMembers = allMembers.filter(
      (member) => member.teamId === team.id,
    );
    return {
      ...team,
      memberCount: teamMembers.filter((member) => member.status === "active")
        .length,
      adminCount: teamMembers.filter(
        (member) => member.status === "active" && member.role === "admin",
      ).length,
      projectCount: projectCountsByTeam.get(team.id) ?? 0,
      taskCount: taskCountsByTeamDash.get(team.id) ?? 0,
      modules: ALL_TEAM_MODULES,
    };
  });

  return {
    generatedAt: new Date().toISOString(),
    totals: {
      // 멀티팀 유저 중복 제거: email 기준 유니크 카운트
      members: new Set(allMembers.filter((m) => m.status === "active").map((m) => m.email)).size,
      pendingRequests: new Set(
        pendingPlayers.map((p) => (p.email ?? String(p.id)).toLowerCase()),
      ).size,
      suspendedMembers: new Set(allMembers.filter((m) => m.status === "suspended").map((m) => m.email)).size,
      activeProjects,
      openTasks,
    },
    teams: teamSummaries,
    recentActivity: recentActivity.slice(0, 8),
  };
}

export async function writeAdminAudit(input: {
  actorEmail: string;
  action: string;
  teamId: string | null;
  targetType: string;
  targetId: string;
  targetLabel: string;
  beforeState?: unknown;
  afterState?: unknown;
}) {
  const service = createServiceSupabaseClient();
  const { error } = await service.from("admin_audit_logs").insert({
    actor_email: input.actorEmail,
    action: input.action,
    team_id: input.teamId,
    target_type: input.targetType,
    target_id: input.targetId,
    target_label: input.targetLabel,
    before_state: input.beforeState ?? null,
    after_state: input.afterState ?? null,
  });
  if (error && error.code !== "42P01") throw error;
}

async function annotateNormalizedAccessReview(input: {
  email: string | null;
  decision: "approve" | "reject";
  teamId?: string;
  role?: "admin" | "member";
  actorEmail: string;
}) {
  if (!input.email) return;
  const service = createServiceSupabaseClient();
  try {
    const normalized = await loadNormalizedIdentity(service, input.email);
    if (!normalized?.profile) return;
    const status = input.decision === "approve" ? "approved" : "rejected";
    const { error } = await service
      .from("access_requests")
      .update({
        reviewed_by_email: input.actorEmail,
        reviewed_at: new Date().toISOString(),
        ...(input.decision === "approve"
          ? {
              assigned_team_id: input.teamId,
              assigned_role: input.role ?? "member",
            }
          : {}),
      })
      .eq("profile_id", normalized.profile.id)
      .eq("status", status)
      .is("reviewed_by_email", null);
    if (error && !isIdentitySchemaUnavailable(error)) throw error;
  } catch (error) {
    // The legacy players update is authoritative during the compatibility phase.
    console.error("[admin-normalization] access review metadata failed", error);
  }
}

export async function reviewAccessRequest(input: {
  id: number;
  decision: "approve" | "reject";
  teamId?: string;
  role?: "admin" | "member";
}) {
  // 거절은 배정 팀이 없으므로 세션의 currentScope(첫 scope)로 권한을 판정하면
  // 안 된다. 세션은 admin.read 로만 확인하고, 실제 권한은 아래에서 팀별로 본다.
  const bootstrap = await requireAdminSession(
    input.decision === "approve" ? (input.teamId ?? null) : null,
    "admin.read",
  );
  if (
    input.decision === "approve" &&
    input.teamId &&
    !hasTeamPermission(bootstrap, input.teamId, "requests.review")
  ) {
    throw new AdminApiError("배정할 팀의 접근 요청을 검토할 권한이 없습니다.", 403);
  }
  const service = createServiceSupabaseClient();
  const { data: before, error: beforeError } = await service
    .from("players")
    .select("id, name, email, team_id, role, status")
    .eq("id", input.id)
    .maybeSingle();
  if (beforeError) throw beforeError;
  if (!before) throw new AdminApiError("접근 요청을 찾을 수 없습니다.", 404);
  // 검토 권한은 요청이 향한 팀(players.team_id) 기준으로 판정한다.
  //  - 팀 미지정 요청(신규 가입): 조직 관리자만
  //  - 팀 지정 요청: 그 팀의 requests.review 권한
  // 승인 시 배정 팀의 requests.review 는 위 requireAdminSession 이 이미 확인했다.
  const canReviewTarget = before.team_id
    ? hasTeamPermission(bootstrap, before.team_id, "requests.review")
    : bootstrap.identity.isOrganizationAdmin;
  if (!canReviewTarget) {
    throw new AdminApiError("이 접근 요청을 검토할 권한이 없습니다.", 403);
  }
  if (before.status !== "pending") {
    throw new AdminApiError("이미 처리된 접근 요청입니다.", 409);
  }
  if (input.decision === "approve") {
    if (!input.teamId) {
      throw new AdminApiError("승인할 팀을 선택해 주세요.", 400);
    }
    await assertCanAssignRole(bootstrap, { role: input.role ?? "member" });
  }

  const after =
    input.decision === "approve"
      ? {
          status: "active" as const,
          team_id: input.teamId,
          role: input.role ?? "member",
        }
      : { status: "rejected" as const };
  const { data, error } = await service
    .from("players")
    .update(after)
    .eq("id", input.id)
    .eq("status", "pending")
    .select("id, name, email, team_id, role, status")
    .maybeSingle();
  if (error) throw error;
  if (!data)
    throw new AdminApiError("요청 상태가 변경되어 처리하지 못했습니다.", 409);

  await annotateNormalizedAccessReview({
    email: data.email,
    decision: input.decision,
    teamId: data.team_id ?? undefined,
    role: data.role === "admin" ? "admin" : "member",
    actorEmail: bootstrap.identity.email,
  });

  await writeAdminAudit({
    actorEmail: bootstrap.identity.email,
    action:
      input.decision === "approve"
        ? "access_request.approved"
        : "access_request.rejected",
    teamId: data.team_id,
    targetType: "player",
    targetId: String(input.id),
    targetLabel: data.name || data.email || String(input.id),
    beforeState: before,
    afterState: data,
  });
  return data;
}

export async function updateAdminMember(input: {
  id: number;
  membershipId?: string;
  teamId: string;
  role?: "admin" | "member";
  roleId?: string;
  status?: Extract<MemberStatus, "active" | "suspended">;
}) {
  const bootstrap = await requireAdminSession(input.teamId, "members.manage");
  await assertCanAssignRole(bootstrap, { role: input.role, roleId: input.roleId });
  const service = createServiceSupabaseClient();
  const { data: before, error: beforeError } = await service
    .from("players")
    .select("id, name, email, team_id, role, status")
    .eq("id", input.id)
    .maybeSingle();
  if (beforeError) throw beforeError;

  // New-schema member (no legacy players row) — update team_memberships directly
  if (!before) {
    if (!input.membershipId) {
      throw new AdminApiError("구성원을 찾을 수 없습니다.", 404);
    }
    if (!input.role && !input.status && !input.roleId) {
      throw new AdminApiError("변경할 항목이 없습니다.", 400);
    }
    if (input.role && input.roleId) {
      throw new AdminApiError("roleId와 role은 함께 변경할 수 없습니다.", 400);
    }

    const { data: membership, error: membershipError } = await service
      .from("team_memberships")
      .select("id, team_id, role, status, profiles!inner(email, display_name)")
      .eq("id", input.membershipId)
      .eq("team_id", input.teamId)
      .maybeSingle();
    if (membershipError) throw membershipError;
    if (!membership) throw new AdminApiError("구성원을 찾을 수 없습니다.", 404);

    const profile = membership.profiles as unknown as {
      email: string;
      display_name: string;
    };

    // role_id 와 role 컬럼을 항상 함께 맞춘다. role 컬럼만 보는 검사
    // (getServerUserRole·RLS app_is_team_admin)가 강등 후에도 admin 으로
    // 판정하지 않도록, 그리고 NOT NULL 인 role_id 를 비우지 않도록.
    let nextRoleId: string | null = null;
    let nextRole: "admin" | "member" | "viewer" | null = null;
    if (input.roleId) {
      const { data: roleRow, error: roleError } = await service
        .from("roles")
        .select("id, team_id, role_key, status")
        .eq("id", input.roleId)
        .eq("status", "active")
        .maybeSingle();
      if (roleError) throw roleError;
      if (
        !roleRow ||
        (roleRow.team_id !== null && roleRow.team_id !== input.teamId)
      ) {
        throw new AdminApiError("이 팀에 배정할 수 없는 역할입니다.", 400);
      }
      nextRoleId = roleRow.id;
      nextRole = membershipRoleForRole(roleRow);
    } else if (input.role) {
      const { data: systemRole, error: systemRoleError } = await service
        .from("roles")
        .select("id")
        .is("team_id", null)
        .eq("role_key", SYSTEM_ROLE_KEY_BY_ROLE[input.role])
        .maybeSingle();
      if (systemRoleError) throw systemRoleError;
      if (!systemRole) {
        throw new AdminApiError("시스템 역할을 찾을 수 없습니다.", 503);
      }
      nextRoleId = systemRole.id;
      nextRole = input.role;
    }

    const selfViolation = selfChangeViolation({
      isSelf: profile.email.toLowerCase() === bootstrap.identity.email.toLowerCase(),
      nextStatus: input.status,
    });
    if (selfViolation) throw new AdminApiError(selfViolation, 409);
    await assertKeepsTeamAdmin(service, input.teamId, profile.email, {
      currentRole: membership.role,
      nextRole,
      nextStatus: input.status,
    });

    const membershipUpdates: Record<string, string> = {};
    if (nextRoleId && nextRole) {
      membershipUpdates.role_id = nextRoleId;
      membershipUpdates.role = nextRole;
    }
    if (input.status) membershipUpdates.status = input.status;

    const { error: updateError } = await service
      .from("team_memberships")
      .update(membershipUpdates)
      .eq("id", input.membershipId)
      .eq("team_id", input.teamId);
    if (updateError) throw updateError;

    await writeAdminAudit({
      actorEmail: bootstrap.identity.email,
      action: "member.updated",
      teamId: input.teamId,
      targetType: "membership",
      targetId: input.membershipId,
      targetLabel: profile.display_name || profile.email || input.membershipId,
      beforeState: { role: membership.role, status: membership.status },
      afterState: membershipUpdates,
    });
    return null;
  }

  if (before.team_id !== input.teamId) {
    throw new AdminApiError("선택한 팀의 구성원이 아닙니다.", 400);
  }

  let targetRole: {
    id: string;
    team_id: string | null;
    role_key: string;
    name: string;
  } | null = null;
  if (input.roleId) {
    const { data: roleRow, error: roleError } = await service
      .from("roles")
      .select("id, team_id, role_key, name, status")
      .eq("id", input.roleId)
      .eq("status", "active")
      .maybeSingle();
    if (roleError && isIdentitySchemaUnavailable(roleError)) {
      throw new AdminApiError("V32 역할·권한 마이그레이션이 필요합니다.", 503);
    }
    if (roleError) throw roleError;
    if (
      !roleRow ||
      (roleRow.team_id !== null && roleRow.team_id !== input.teamId)
    ) {
      throw new AdminApiError("이 팀에 배정할 수 없는 역할입니다.", 400);
    }
    targetRole = roleRow;
  }

  const selfViolation = selfChangeViolation({
    isSelf:
      (before.email ?? "").toLowerCase() === bootstrap.identity.email.toLowerCase(),
    nextStatus: input.status,
  });
  if (selfViolation) throw new AdminApiError(selfViolation, 409);
  await assertKeepsTeamAdmin(service, input.teamId, before.email ?? null, {
    currentRole: before.role,
    nextRole: targetRole ? membershipRoleForRole(targetRole) : (input.role ?? null),
    nextStatus: input.status,
  });

  const changes = {
    ...(input.role ? { role: input.role } : {}),
    ...(input.status ? { status: input.status } : {}),
  };
  if (Object.keys(changes).length === 0 && !input.roleId) {
    throw new AdminApiError("변경할 항목이 없습니다.", 400);
  }

  if (input.roleId && input.role) {
    throw new AdminApiError("roleId와 role은 함께 변경할 수 없습니다.", 400);
  }

  if (input.roleId) {
    const { error: rpcError } = await service.rpc(
      "admin_update_member_access",
      {
        p_player_id: input.id,
        p_role_id: input.roleId,
        p_status: input.status ?? null,
      },
    );
    if (rpcError && isIdentitySchemaUnavailable(rpcError)) {
      throw new AdminApiError("V32 역할·권한 마이그레이션이 필요합니다.", 503);
    }
    if (rpcError) throw rpcError;

    const { data: afterPlayer, error: afterError } = await service
      .from("players")
      .select("id, name, email, team_id, role, status")
      .eq("id", input.id)
      .maybeSingle();
    if (afterError) throw afterError;

    await writeAdminAudit({
      actorEmail: bootstrap.identity.email,
      action: "member.updated",
      teamId: input.teamId,
      targetType: "player",
      targetId: String(input.id),
      targetLabel: before.name || before.email || String(input.id),
      beforeState: before,
      afterState: { ...afterPlayer, assignedRole: targetRole },
    });
    return afterPlayer;
  }

  // 상태 변경만 있을 때: RPC로 players + team_memberships 동시 업데이트
  // 역할 변경이 포함된 경우: players 직접 업데이트, V31 트리거가 team_memberships 동기화
  if (input.status && !input.role) {
    const { error: rpcError } = await service.rpc("admin_update_member_access", {
      p_player_id: input.id,
      p_role_id: null,
      p_status: input.status,
    });
    if (rpcError) {
      // PGRST202: RPC 함수 미존재 (V32 미적용), 스키마 오류 → players 직접 폴백
      const shouldFallback =
        isIdentitySchemaUnavailable(rpcError) ||
        (rpcError as { code?: string }).code === "PGRST202";
      if (!shouldFallback) throw rpcError;
      const { error: fallbackError } = await service
        .from("players")
        .update(changes)
        .eq("id", input.id);
      if (fallbackError) throw fallbackError;
    }
  } else {
    const { error } = await service
      .from("players")
      .update(changes)
      .eq("id", input.id);
    if (error) throw error;
  }

  const { data, error: readError } = await service
    .from("players")
    .select("id, name, email, team_id, role, status")
    .eq("id", input.id)
    .maybeSingle();
  if (readError) throw readError;

  await writeAdminAudit({
    actorEmail: bootstrap.identity.email,
    action: "member.updated",
    teamId: input.teamId,
    targetType: "player",
    targetId: String(input.id),
    targetLabel: before.name || before.email || String(input.id),
    beforeState: before,
    afterState: data,
  });
  return data;
}

/**
 * 이미 다른 팀 소속인 프로필을 두 번째 팀에 추가한다.
 * V61 RPC(admin_add_team_membership)로 players INSERT + membership role 보정을
 * 단일 트랜잭션으로 원자적 처리한다.
 */
export async function addTeamMembership(input: {
  email: string;
  teamId: string;
  role: "admin" | "member" | "viewer";
}) {
  const bootstrap = await requireAdminSession(input.teamId, "members.manage");
  await assertCanAssignRole(bootstrap, { role: input.role });
  const service = createServiceSupabaseClient();
  const email = input.email.trim().toLowerCase();

  const { data: profile, error: profileError } = await service
    .from("profiles")
    .select("id, display_name, email, account_status")
    .eq("email", email)
    .maybeSingle();
  if (profileError && isIdentitySchemaUnavailable(profileError)) {
    throw new AdminApiError("V31 정규화 마이그레이션이 필요합니다.", 503);
  }
  if (profileError) throw profileError;
  if (!profile) {
    throw new AdminApiError(
      "로그인 이력이 있는 사용자만 다른 팀에 추가할 수 있습니다.",
      404,
    );
  }
  if (profile.account_status !== "active") {
    throw new AdminApiError("활성 상태 사용자만 다른 팀에 추가할 수 있습니다.", 409);
  }

  const { data: existing, error: existingError } = await service
    .from("team_memberships")
    .select("id")
    .eq("profile_id", profile.id)
    .eq("team_id", input.teamId)
    .maybeSingle();
  if (existingError) throw existingError;
  if (existing) {
    throw new AdminApiError("이미 해당 팀 소속입니다.", 409);
  }

  // V61 RPC: players INSERT + membership role 보정 + 감사 로그를 단일 트랜잭션으로
  const displayName = profile.display_name || profile.email.split("@")[0];
  const { data, error: rpcError } = await service.rpc("admin_add_team_membership", {
    p_team_id: input.teamId,
    p_email: profile.email,
    p_display_name: displayName,
    p_role: input.role,
    p_avatar_url: null,
    p_bio: null,
    p_job_role: null,
    p_actor_email: bootstrap.identity.email,
  });

  if (rpcError) {
    if (rpcError.code === "23505") {
      // 팀 안 이름 중복(V34 players_team_name_uidx)은 소속 중복과 구분해 알린다
      if (rpcError.message?.includes("players_team_name_uidx")) {
        throw new AdminApiError(
          `해당 팀에 같은 이름(${displayName})의 구성원이 이미 있습니다. 표시 이름을 바꾼 뒤 다시 추가해 주세요.`,
          409,
        );
      }
      throw new AdminApiError("이미 해당 팀 소속입니다.", 409);
    }
    if (rpcError.code === "22023") {
      throw new AdminApiError(rpcError.message, 400);
    }
    if (rpcError.code === "42883" || rpcError.code === "PGRST202") {
      throw new AdminApiError(
        "멤버십 추가 기능을 사용하려면 V61 마이그레이션이 필요합니다.",
        503,
      );
    }
    throw rpcError;
  }

  return data as { id: string; team_id: string; role: string; status: string; is_default: boolean };
}

/**
 * 두 번째 이상 팀 소속(멤버십) 제거.
 * V61 RPC(admin_remove_team_membership)로 team_memberships + players 삭제를
 * 단일 트랜잭션으로 원자적 처리한다.
 */
export async function removeTeamMembership(input: {
  membershipId: string;
  teamId: string;
}) {
  const bootstrap = await requireAdminSession(input.teamId, "members.manage");
  const service = createServiceSupabaseClient();

  // 자기 자신 제거 방지를 위해 멤버십 조회
  const { data: membership, error: membershipError } = await service
    .from("team_memberships")
    .select("id, team_id, profiles!inner(email)")
    .eq("id", input.membershipId)
    .maybeSingle();
  if (membershipError) throw membershipError;
  if (!membership || membership.team_id !== input.teamId) {
    throw new AdminApiError("멤버십을 찾을 수 없습니다.", 404);
  }
  const profile = membership.profiles as unknown as { email: string };
  if (profile.email.toLowerCase() === bootstrap.identity.email.toLowerCase()) {
    throw new AdminApiError("자신의 멤버십은 직접 제거할 수 없습니다.", 409);
  }

  // V61 RPC: membership + players 삭제 + 감사 로그를 단일 트랜잭션으로
  const { error: rpcError } = await service.rpc("admin_remove_team_membership", {
    p_membership_id: input.membershipId,
    p_team_id: input.teamId,
    p_actor_email: bootstrap.identity.email,
  });

  if (rpcError) {
    if (rpcError.code === "P0002") {
      throw new AdminApiError("멤버십을 찾을 수 없습니다.", 404);
    }
    if (rpcError.code === "22023") {
      throw new AdminApiError(rpcError.message, 409);
    }
    if (rpcError.code === "42883" || rpcError.code === "PGRST202") {
      throw new AdminApiError(
        "멤버십 제거 기능을 사용하려면 V61 마이그레이션이 필요합니다.",
        503,
      );
    }
    throw rpcError;
  }
}

/**
 * 계정(사람 단위) 정지·복구 — 조직 관리자 전용.
 * 팀 소속 상태와 별개로 모든 팀 접근을 막는다. V70 RPC(admin_set_account_status)가
 * 조직 관리자 재확인·마지막 조직 관리자 보호·감사 로그를 한 트랜잭션에서 처리한다.
 */
export async function setAccountStatus(input: { email: string; suspend: boolean }) {
  const bootstrap = await requireAdminSession(null, "members.manage");
  if (!bootstrap.identity.isOrganizationAdmin) {
    throw new AdminApiError("조직 관리자만 계정 상태를 변경할 수 있습니다.", 403);
  }
  const email = input.email.trim().toLowerCase();
  const selfViolation = selfAccountChangeViolation({
    isSelf: email === bootstrap.identity.email.toLowerCase(),
    suspend: input.suspend,
  });
  if (selfViolation) throw new AdminApiError(selfViolation, 409);

  const service = createServiceSupabaseClient();
  const { data, error } = await service.rpc("admin_set_account_status", {
    p_email: email,
    p_suspend: input.suspend,
    p_actor_email: bootstrap.identity.email,
  });
  if (!error) {
    return data as { changed: boolean; account_status: string };
  }

  if (error.code === "42501") throw new AdminApiError(error.message, 403);
  if (error.code === "P0002") throw new AdminApiError("계정을 찾을 수 없습니다.", 404);
  if (error.code === "22023") throw new AdminApiError(error.message, 409);
  if (error.code === "42883" || error.code === "PGRST202") {
    throw new AdminApiError(
      "계정 정지 기능을 사용하려면 V70 마이그레이션이 필요합니다.",
      503,
    );
  }
  throw error;
}

export async function reorderTeamMembers(input: {
  teamId: string;
  order: { membershipId: string; playerId: number; sortOrder: number }[];
}) {
  const bootstrap = await requireAdminSession(input.teamId, "members.manage");
  const service = createServiceSupabaseClient();

  // 검증·전체 갱신·감사 로그를 V49 RPC 한 트랜잭션으로 처리한다.
  // 개별 update 루프는 중간 실패 시 순서가 부분 저장되므로 사용하지 않는다.
  const { error } = await service.rpc("admin_reorder_team_members", {
    p_team_id: input.teamId,
    p_order: input.order.map((item) => ({
      membership_id: item.membershipId || null,
      player_id: item.playerId > 0 ? item.playerId : null,
      sort_order: item.sortOrder,
    })),
    p_actor_email: bootstrap.identity.email,
  });
  if (!error) return;

  // 22023: RPC 내부 검증 실패 — 클라이언트 입력 문제이므로 400으로 변환
  if (error.code === "22023") {
    throw new AdminApiError(error.message, 400);
  }
  // 42883/PGRST202: V49 미적용 — 부분 저장 위험이 있으므로 조용히 폴백하지 않는다
  if (error.code === "42883" || error.code === "PGRST202") {
    throw new AdminApiError(
      "구성원 순서 변경 기능을 사용하려면 V49 마이그레이션이 필요합니다.",
      503,
    );
  }
  throw error;
}

export async function listTeamsWithCounts(requestedTeamId: string | null = null) {
  const bootstrap = await requireAdminSession(requestedTeamId, "teams.read");
  const effectiveTeamId = bootstrap.currentScope.teamId;
  const allTeams = await loadTeams();
  const members = await queryAdminMembers(effectiveTeamId, allTeams);
  const teams = effectiveTeamId
    ? allTeams.filter((team) => team.id === effectiveTeamId)
    : allTeams;

  const service = createServiceSupabaseClient();
  const teamIds = teams.map((team) => team.id);
  const { data: moduleRows } = await service
    .from("team_modules")
    .select("team_id, module, enabled")
    .in("team_id", teamIds);

  const modulesByTeam = new Map<string, string[]>();
  for (const row of moduleRows ?? []) {
    if (!row.enabled) continue;
    const list = modulesByTeam.get(row.team_id) ?? [];
    list.push(row.module);
    modulesByTeam.set(row.team_id, list);
  }

  const [projectCountsByTeam, taskCountsByTeam] = await Promise.all([
    countProjectsByTeams(teamIds),
    countTasksByTeams(teamIds),
  ]);
  return teams.map((team): AdminTeam => {
    const teamMembers = members.filter((member) => member.teamId === team.id);
    return {
      ...team,
      memberCount: teamMembers.filter((member) => member.status === "active")
        .length,
      adminCount: teamMembers.filter(
        (member) => member.status === "active" && member.role === "admin",
      ).length,
      projectCount: projectCountsByTeam.get(team.id) ?? 0,
      taskCount: taskCountsByTeam.get(team.id) ?? 0,
      modules: (modulesByTeam.get(team.id) ?? ALL_TEAM_MODULES) as AdminTeam["modules"],
    };
  });
}

export async function createAdminTeam(input: {
  id: string;
  name: string;
  description?: string;
  modules?: TeamModuleKey[];
  reportStartDow?: number;
  reportEndDow?: number;
}) {
  const bootstrap = await requireAdminSession(null, "teams.manage");
  if (!bootstrap.identity.isOrganizationAdmin) {
    throw new AdminApiError("조직 관리자만 팀을 만들 수 있습니다.", 403);
  }
  if (!/^[a-z0-9][a-z0-9-]{1,30}$/.test(input.id)) {
    throw new AdminApiError(
      "팀 ID는 영문 소문자, 숫자, 하이픈으로 입력해 주세요.",
      400,
    );
  }
  const name = input.name.trim();
  if (name.length < 2 || name.length > 40) {
    throw new AdminApiError("팀 이름은 2~40자로 입력해 주세요.", 400);
  }
  if (input.description && input.description.trim().length > 200) {
    throw new AdminApiError("팀 설명은 200자 이하로 입력해 주세요.", 400);
  }
  const service = createServiceSupabaseClient();
  // 팀 이름 중복 방지
  const { data: dupName } = await service
    .from("teams")
    .select("id")
    .eq("name", name)
    .maybeSingle();
  if (dupName) {
    throw new AdminApiError("이미 같은 이름의 팀이 존재합니다.", 409);
  }
  const row = {
    id: input.id,
    name,
    description: input.description?.trim() || null,
    status: "active",
    ...(input.reportStartDow !== undefined ? { report_start_dow: input.reportStartDow } : {}),
    ...(input.reportEndDow !== undefined ? { report_end_dow: input.reportEndDow } : {}),
  };
  const { data, error } = await service
    .from("teams")
    .insert(row)
    .select("id, name, description, status")
    .single();
  if (error?.code === "42P01" || error?.code === "42703") {
    throw new AdminApiError(
      "V29 관리자 기반 마이그레이션을 먼저 실행해 주세요.",
      503,
    );
  }
  if (error?.code === "23505") {
    throw new AdminApiError("이미 사용 중인 팀 ID입니다.", 409);
  }
  if (error) throw error;

  // 모듈 초기화: 선택된 모듈만 활성화, 나머지 비활성화
  const enabledModules = new Set(input.modules ?? ALL_TEAM_MODULES);
  const moduleRows = ALL_TEAM_MODULES.map((module) => ({
    team_id: data.id,
    module,
    enabled: enabledModules.has(module),
  }));
  const { error: moduleError } = await service
    .from("team_modules")
    .insert(moduleRows);
  // 팀 행은 이미 커밋된 뒤다. 모듈 없는 팀을 남기면 같은 ID 로 재시도할 때
  // 기본 키 충돌이 나므로, 방금 만든 팀을 되돌리고 처음부터 다시 하게 한다.
  if (moduleError) {
    const { error: rollbackError } = await service
      .from("teams")
      .delete()
      .eq("id", data.id);
    if (rollbackError) {
      throw new AdminApiError(
        `팀 "${data.name}"은 생성됐지만 모듈 초기화에 실패했고 되돌리지도 못했습니다. 팀 설정에서 모듈을 다시 저장해 주세요.`,
        500,
      );
    }
    throw new AdminApiError(
      "모듈 초기화에 실패해 팀 생성을 취소했습니다. 다시 시도해 주세요.",
      500,
    );
  }

  await writeAdminAudit({
    actorEmail: bootstrap.identity.email,
    action: "team.created",
    teamId: data.id,
    targetType: "team",
    targetId: data.id,
    targetLabel: data.name,
    afterState: { ...data, modules: [...enabledModules] },
  });
  return data;
}

async function requireOrganizationAdmin() {
  const bootstrap = await requireAdminSession(null, "teams.manage");
  if (!bootstrap.identity.isOrganizationAdmin) {
    throw new AdminApiError("조직 관리자만 팀을 변경할 수 있습니다.", 403);
  }
  return bootstrap;
}

async function loadTeamForMutation(teamId: string) {
  const service = createServiceSupabaseClient();
  const { data, error } = await service
    .from("teams")
    .select("id, name, description, status")
    .eq("id", teamId)
    .maybeSingle();

  if (error?.code === "42P01" || error?.code === "42703") {
    throw new AdminApiError(
      "V29 관리자 기반 마이그레이션을 먼저 실행해 주세요.",
      503,
    );
  }
  if (error) throw error;
  if (!data) throw new AdminApiError("팀을 찾을 수 없습니다.", 404);
  return data;
}

export async function updateAdminTeam(input: {
  id: string;
  name: string;
  description?: string;
  status: "active" | "archived";
  modules?: TeamModuleKey[];
  reportStartDow?: number;
  reportEndDow?: number;
}) {
  const bootstrap = await requireOrganizationAdmin();
  const before = await loadTeamForMutation(input.id);
  const name = input.name.trim();

  if (name.length < 2 || name.length > 40) {
    throw new AdminApiError("팀 이름은 2~40자로 입력해 주세요.", 400);
  }
  if (input.description && input.description.trim().length > 200) {
    throw new AdminApiError("팀 설명은 200자 이하로 입력해 주세요.", 400);
  }
  const service = createServiceSupabaseClient();
  // 팀 이름 중복 방지 (자기 자신 제외)
  const { data: dupName } = await service
    .from("teams")
    .select("id")
    .eq("name", name)
    .neq("id", input.id)
    .maybeSingle();
  if (dupName) {
    throw new AdminApiError("이미 같은 이름의 팀이 존재합니다.", 409);
  }
  const changes = {
    name,
    description: input.description?.trim() || null,
    status: input.status,
    archived_at: input.status === "archived" ? new Date().toISOString() : null,
    updated_at: new Date().toISOString(),
    ...(input.reportStartDow !== undefined ? { report_start_dow: input.reportStartDow } : {}),
    ...(input.reportEndDow !== undefined ? { report_end_dow: input.reportEndDow } : {}),
  };
  const { data, error } = await service
    .from("teams")
    .update(changes)
    .eq("id", input.id)
    .select("id, name, description, status, report_start_dow, report_end_dow")
    .maybeSingle();

  if (error?.code === "42703") {
    throw new AdminApiError(
      "팀 관리 컬럼이 없습니다. V29·V88 마이그레이션을 확인해 주세요.",
      503,
    );
  }
  if (error) throw error;
  if (!data) throw new AdminApiError("팀을 찾을 수 없습니다.", 404);

  if (input.modules) {
    const service2 = createServiceSupabaseClient();
    const enabledModules = new Set(input.modules);
    const moduleRows = ALL_TEAM_MODULES.map((module) => ({
      team_id: input.id,
      module,
      enabled: enabledModules.has(module),
    }));
    const { error: moduleError } = await service2
      .from("team_modules")
      .upsert(moduleRows, { onConflict: "team_id,module" });
    // 모듈 저장 실패를 삼키면 화면은 저장 성공으로 보이지만 실제 모듈은 그대로다
    if (moduleError) throw moduleError;
  }

  await writeAdminAudit({
    actorEmail: bootstrap.identity.email,
    action:
      before.status !== data.status
        ? data.status === "archived"
          ? "team.archived"
          : "team.restored"
        : "team.updated",
    teamId: data.id,
    targetType: "team",
    targetId: data.id,
    targetLabel: data.name,
    beforeState: before,
    afterState: data,
  });
  return data;
}

const TEAM_DEPENDENCY_TABLES = [
  ["team_memberships", "팀 멤버십"],
  ["roles", "역할"],
  ["invitations", "초대"],
  ["players", "구성원"],
  ["projects", "프로젝트"],
  ["tasks", "업무"],
  ["quests", "퀘스트"],
  ["accessibility", "접근성 기록"],
  ["attendance", "출석 기록"],
  ["briefings", "브리핑"],
  ["briefing_tasks", "브리핑 업무"],
  ["assignments", "담당 배정"],
  ["agent_suggestions", "에이전트 제안"],
  ["agent_notification_deliveries", "알림 발송 기록"],
  ["agent_member_webhooks", "웹훅"],
  ["agent_team_webhooks", "팀 대화방 웹훅"],
  ["agent_personal_reminders", "개인 알림"],
  ["agent_calendar_connections", "캘린더 연결"],
  ["agent_calendar_events", "캘린더 일정"],
  ["agent_member_notification_settings", "알림 설정"],
  ["agent_team_calendar_settings", "팀 캘린더 설정"],
  ["agent_member_calendar_settings", "구성원 캘린더 설정"],
  ["agent_accessibility_mission_snoozes", "접근성 알림 설정"],
] as const;

async function countTeamDependencies(teamId: string) {
  const service = createServiceSupabaseClient();
  const counts = await Promise.all(
    TEAM_DEPENDENCY_TABLES.map(async ([table, label]) => {
      const { count, error } = await service
        .from(table)
        .select("team_id", { count: "exact", head: true })
        .eq("team_id", teamId);
      if (error?.code === "42P01" || error?.code === "42703") {
        return { table, label, count: 0 };
      }
      if (error) throw error;
      return { table, label, count: count ?? 0 };
    }),
  );
  return counts.filter((item) => item.count > 0);
}

export async function deleteAdminTeam(teamId: string) {
  const bootstrap = await requireOrganizationAdmin();
  const before = await loadTeamForMutation(teamId);

  const dependencies = await countTeamDependencies(teamId);
  if (dependencies.length > 0) {
    const summary = dependencies
      .slice(0, 4)
      .map((item) => `${item.label} ${item.count}건`)
      .join(", ");
    const remainder = dependencies.length > 4 ? " 외 연결 데이터" : "";
    throw new AdminApiError(
      `연결 데이터가 있어 영구 삭제할 수 없습니다 (${summary}${remainder}). 팀을 보관하거나 데이터를 먼저 이동해 주세요.`,
      409,
    );
  }

  const service = createServiceSupabaseClient();
  const { error } = await service.from("teams").delete().eq("id", teamId);
  if (error?.code === "23503") {
    throw new AdminApiError(
      "연결된 데이터가 남아 있어 팀을 삭제할 수 없습니다. 팀 멤버십·역할·초대 등을 먼저 정리해 주세요.",
      409,
    );
  }
  if (error) throw error;

  await writeAdminAudit({
    actorEmail: bootstrap.identity.email,
    action: "team.deleted",
    teamId: null,
    targetType: "team",
    targetId: before.id,
    targetLabel: before.name,
    beforeState: before,
  });
}

export async function getIntegrationOverview(teamId: string | null) {
  const bootstrap = await requireAdminSession(teamId, "integrations.read");
  const effectiveTeamId = bootstrap.currentScope.teamId;
  const service = createServiceSupabaseClient();

  async function rows(
    table: string,
    columns: string,
  ): Promise<Record<string, unknown>[]> {
    let query = service.from(table).select(columns);
    query = applyScope(query, effectiveTeamId);
    const { data, error } = await query;
    if (error?.code === "42P01") return [];
    if (error) throw error;
    return (data ?? []) as unknown as Record<string, unknown>[];
  }

  const [teamCalendars, calendarConnections, webhooks, notificationSettings] =
    await Promise.all([
      rows(
        "agent_team_calendar_settings",
        "team_id, calendar_id, connection_email, updated_at",
      ),
      rows(
        "agent_calendar_connections",
        "team_id, email, google_email, connected_at, updated_at",
      ),
      rows("agent_member_webhooks", "team_id, member, email, updated_at"),
      rows(
        "agent_member_notification_settings",
        "team_id, member, email, morning_enabled, morning_send_time, updated_at",
      ),
    ]);

  return {
    teamCalendars,
    calendarConnections,
    webhookCount: webhooks.length,
    notificationCount: notificationSettings.length,
    morningEnabledCount: notificationSettings.filter(
      (row) => row.morning_enabled !== false,
    ).length,
  };
}
