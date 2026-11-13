"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Archive,
  Blocks,
  GripVertical,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  ShieldAlert,
  ShieldMinus,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { useAdmin } from "@/features/admin/components/AdminShell";
import {
  AdminButton,
  AdminDrawer,
  AdminModal,
  AdminPage,
  EmptyState,
  ErrorState,
  LoadingRows,
  SavingLabel,
  SuccessMessage,
} from "@/features/admin/components/AdminUi";
import { useAdminResource } from "@/features/admin/hooks/useAdminResource";
import type {
  AdminMember,
  AdminTeam,
  ApiFailure,
  TeamModuleKey,
} from "@/features/admin/types";
import {
  ALL_TEAM_MODULES,
  TEAM_MODULE_LABELS,
} from "@/features/admin/types";
import { DEFAULT_REPORT_END_DOW, DEFAULT_REPORT_START_DOW, WEEKDAY_LABELS } from "@/shared/constants";
import { reportPeriodSpanDays } from "@/shared/reportPeriod";

type TeamsResponse = { teams: AdminTeam[] };
type MembersResponse = { members: AdminMember[] };
type TeamFilter = "all" | "active" | "archived";

type TotpMemberStatus = {
  displayName: string;
  email: string;
};

function TeamTotpSection({ teamId }: { teamId: string }) {
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [memberStatuses, setMemberStatuses] = useState<TotpMemberStatus[]>([]);
  const [resetting, setResetting] = useState<string | null>(null);

  // 팀 변경 시 렌더 중에 이전 상태 초기화 — 초기값과 동일하므로 마운트 시엔 불필요
  const [prevTeamId, setPrevTeamId] = useState(teamId);
  if (prevTeamId !== teamId) {
    setPrevTeamId(teamId);
    setMemberStatuses([]);
    setLoadError(false);
    setLoaded(false);
    setActionError(null);
  }

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/admin/members?team=${encodeURIComponent(teamId)}`)
      .then((r) => {
        if (!r.ok) throw new Error("멤버 조회 실패");
        return r.json() as Promise<{ members: AdminMember[] }>;
      })
      .then((membersData) => {
        if (cancelled) return;
        setMemberStatuses(
          (membersData.members ?? [])
            .filter((m) => m.status === "active")
            .map((m) => ({
              displayName: m.name ?? "",
              email: m.email ?? "",
            })),
        );
        setLoaded(true);
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError(true);
          setLoaded(true);
        }
      });
    return () => { cancelled = true; };
  }, [teamId]);

  const handleReset = async (email: string) => {
    if (!window.confirm(`${email}의 TOTP를 초기화하시겠습니까? 해당 사용자는 다시 설정해야 합니다.`)) return;
    setResetting(email);
    setActionError(null);
    try {
      const res = await fetch("/api/totp/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ teamId, targetEmail: email }),
      });
      if (!res.ok) throw new Error("TOTP 초기화 실패");
    } catch {
      setActionError("TOTP 초기화에 실패했습니다.");
    } finally {
      setResetting(null);
    }
  };

  if (!loaded) return null;

  if (loadError) {
    return (
      <section className="border-t border-stone-200 pt-5">
        <div className="flex items-center gap-2">
          <ShieldAlert className="text-red-600" size={17} />
          <h3 className="text-sm font-extrabold">TOTP 인증 (Google OTP)</h3>
        </div>
        <p className="mt-2 text-xs text-red-600">팀원 목록을 불러오지 못했습니다.</p>
      </section>
    );
  }

  return (
    <section className="border-t border-stone-200 pt-5">
      <div className="flex items-center gap-2">
        <ShieldCheck className="text-amber-600" size={17} />
        <h3 className="text-sm font-extrabold">TOTP 인증 (Google OTP)</h3>
        <span className="rounded border border-green-200 bg-green-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-green-700">항상 필수</span>
      </div>
      <p className="mt-1 text-xs leading-5 text-stone-500">
        세팅 정보(접속 정보, 비밀번호 등)와 계정 비밀번호 열람 시 모든 팀에서 Google Authenticator 코드를 요구합니다.
      </p>

      {actionError && (
        <p className="mt-2 text-xs text-red-600">{actionError}</p>
      )}

      {memberStatuses.length > 0 && (
        <div className="mt-4">
          <p className="text-xs font-bold text-stone-500 mb-2">팀원 TOTP 초기화</p>
          <div className="space-y-1">
            {memberStatuses.map((m) => (
              <div key={m.email} className="flex items-center gap-2 rounded-md border border-stone-100 px-3 py-2">
                <span className="text-xs font-medium text-stone-700 flex-1 min-w-0 truncate">
                  {m.displayName}
                  <span className="text-stone-400 ml-1">({m.email})</span>
                </span>
                <AdminButton
                  variant="ghost"
                  disabled={resetting === m.email}
                  onClick={() => void handleReset(m.email)}
                >
                  <RotateCcw size={12} /> {resetting === m.email ? "..." : "초기화"}
                </AdminButton>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export function TeamsPage() {
  const router = useRouter();
  const { identity, selectedTeamId } = useAdmin();
  const { data, error, loading, reload } =
    useAdminResource<TeamsResponse>("/api/admin/teams");
  const {
    data: membersData,
    error: membersError,
    loading: membersLoading,
    reload: reloadMembers,
  } = useAdminResource<MembersResponse>("/api/admin/members");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<TeamFilter>("all");
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<AdminTeam | null>(null);
  const [teamId, setTeamId] = useState("");
  const [name, setName] = useState("");
  const autoGeneratedRef = useRef(true);
  const [description, setDescription] = useState("");
  const [createModules, setCreateModules] = useState<Set<TeamModuleKey>>(new Set(ALL_TEAM_MODULES));
  const [createReportDays, setCreateReportDays] = useState(DEFAULT_REPORT_DAYS);
  const [draftName, setDraftName] = useState("");
  const [draftDescription, setDraftDescription] = useState("");
  const [draftModules, setDraftModules] = useState<Set<TeamModuleKey>>(new Set(ALL_TEAM_MODULES));
  const [draftReportDays, setDraftReportDays] = useState(DEFAULT_REPORT_DAYS);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<ApiFailure | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [discardPrompt, setDiscardPrompt] = useState(false);
  const [deletePrompt, setDeletePrompt] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [managerCandidateId, setManagerCandidateId] = useState("");
  const [revokeTarget, setRevokeTarget] = useState<AdminMember | null>(null);
  const [roleSavingId, setRoleSavingId] = useState<string | null>(null);
  const [roleMessage, setRoleMessage] = useState<string | null>(null);
  const [orderItems, setOrderItems] = useState<AdminMember[]>([]);
  const [orderSaving, setOrderSaving] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);

  // 관리 범위(팀) 전환 시 렌더 중에 열린 드로어를 닫는다 — 이전 범위의 팀과 새 범위의 구성원 목록이 섞이지 않도록
  const [prevScopeTeamId, setPrevScopeTeamId] = useState(selectedTeamId);
  if (prevScopeTeamId !== selectedTeamId) {
    setPrevScopeTeamId(selectedTeamId);
    setSelected(null);
    setCreating(false);
  }

  const dndSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 50, tolerance: 5 } }),
    // 키보드 재정렬: 핸들에 포커스 후 Space로 집고 방향키로 이동, Space로 놓기
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // 팀 이름 → 팀 ID 자동 생성 (영문·숫자만 추출, 공백→하이픈)
  useEffect(() => {
    if (!autoGeneratedRef.current) return;
    const generated = name
      .toLowerCase()
      .replace(/\s+/g, "-")
      .replace(/[^a-z0-9-]/g, "")
      .replace(/^-+|-+$/g, "")
      .replace(/-{2,}/g, "-")
      .slice(0, 20);
    setTeamId(generated.length >= 2 ? generated : "");
  }, [name]);

  const teams = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (data?.teams ?? []).filter((team) => {
      if (filter !== "all" && team.status !== filter) return false;
      return (
        !query ||
        team.name.toLowerCase().includes(query) ||
        team.id.toLowerCase().includes(query) ||
        team.description?.toLowerCase().includes(query)
      );
    });
  }, [data, filter, search]);

  const dirty = Boolean(
    selected &&
      (draftName.trim() !== selected.name ||
        draftDescription.trim() !== (selected.description ?? "") ||
        draftReportDays.start !== selected.reportStartDow ||
        draftReportDays.end !== selected.reportEndDow ||
        ALL_TEAM_MODULES.some((m) => draftModules.has(m) !== selected.modules.includes(m))),
  );
  const selectedTeamMembers = useMemo(
    () =>
      (membersData?.members ?? [])
        .filter(
          (member) =>
            member.teamId === selected?.id && member.status === "active",
        )
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [membersData, selected?.id],
  );

  // 드로어가 열리거나 멤버 데이터가 갱신되면 렌더 중에 정렬 목록 동기화.
  // members 초기값을 null 로 두어 첫 렌더에서도 동기화가 수행된다.
  const [prevOrderSync, setPrevOrderSync] = useState<{
    members: AdminMember[] | null;
    saving: boolean;
  }>({ members: null, saving: orderSaving });
  if (
    prevOrderSync.members !== selectedTeamMembers ||
    prevOrderSync.saving !== orderSaving
  ) {
    setPrevOrderSync({ members: selectedTeamMembers, saving: orderSaving });
    if (!orderSaving) setOrderItems(selectedTeamMembers);
  }
  const selectedTeamAdmins = selectedTeamMembers.filter(
    (member) => member.role === "admin",
  );
  const managerCandidates = selectedTeamMembers.filter(
    (member) => member.role !== "admin",
  );

  function resetFeedback() {
    setSaveError(null);
    setOrderError(null);
    setDiscardPrompt(false);
    setDeletePrompt(false);
    setDeleteConfirmation("");
    setManagerCandidateId("");
    setRoleMessage(null);
  }

  function openCreateDrawer() {
    resetFeedback();
    setTeamId("");
    setName("");
    setDescription("");
    setCreateModules(new Set(ALL_TEAM_MODULES));
    setCreateReportDays(DEFAULT_REPORT_DAYS);
    autoGeneratedRef.current = true;
    setCreating(true);
  }

  function openTeam(team: AdminTeam) {
    // 다른 팀 순서 저장이 끝나기 전 전환하면 목록·오류가 섞인다
    if (orderSaving) return;
    resetFeedback();
    setSelected(team);
    setDraftName(team.name);
    setDraftDescription(team.description ?? "");
    setDraftModules(new Set(team.modules));
    setDraftReportDays({ start: team.reportStartDow, end: team.reportEndDow });
  }

  function closeTeamDrawer() {
    // 순서 저장 중 팀을 바꾸면 이전 팀의 목록·오류가 새 팀 화면에 남는다
    if (saving || orderSaving) return;
    if (dirty) {
      setDiscardPrompt(true);
      return;
    }
    setSelected(null);
    resetFeedback();
  }

  async function readFailure(response: Response) {
    return (await response.json()) as ApiFailure;
  }

  async function refreshTeamViews() {
    await Promise.all([reload(), reloadMembers()]);
    router.refresh();
  }

  async function createTeam() {
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    setSuccessMessage(null);
    try {
      const response = await fetch("/api/admin/teams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: teamId,
          name,
          description,
          modules: [...createModules],
          reportStartDow: createReportDays.start,
          reportEndDow: createReportDays.end,
        }),
      });
      if (!response.ok) throw await readFailure(response);
      setSuccessMessage(`${name.trim()}을 생성했습니다.`);
      setCreating(false);
      setTeamId("");
      setName("");
      setDescription("");
      await refreshTeamViews();
    } catch (reason) {
      const failure = reason as ApiFailure;
      setSaveError({
        message: failure.message || "팀을 만들지 못했습니다.",
        requestId: failure.requestId,
      });
    } finally {
      setSaving(false);
    }
  }

  async function updateTeam(status = selected?.status) {
    if (!selected || !status || saving) return;
    setSaving(true);
    setSaveError(null);
    setSuccessMessage(null);
    try {
      const response = await fetch("/api/admin/teams", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selected.id,
          name: draftName,
          description: draftDescription,
          status,
          modules: [...draftModules],
          reportStartDow: draftReportDays.start,
          reportEndDow: draftReportDays.end,
        }),
      });
      if (!response.ok) throw await readFailure(response);
      const message =
        status !== selected.status
          ? status === "archived"
            ? `${selected.name}을 보관했습니다.`
            : `${selected.name}을 복원했습니다.`
          : `${draftName.trim()} 정보를 저장했습니다.`;
      setSuccessMessage(message);
      setSelected(null);
      resetFeedback();
      await refreshTeamViews();
    } catch (reason) {
      const failure = reason as ApiFailure;
      setSaveError({
        message: failure.message || "팀 정보를 변경하지 못했습니다.",
        requestId: failure.requestId,
      });
    } finally {
      setSaving(false);
    }
  }

  async function deleteTeam() {
    if (
      !selected ||
      saving ||
      deleteConfirmation.trim() !== selected.name
    ) {
      return;
    }
    setSaving(true);
    setSaveError(null);
    setSuccessMessage(null);
    try {
      const response = await fetch("/api/admin/teams", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: selected.id }),
      });
      if (!response.ok) throw await readFailure(response);
      setSuccessMessage(`${selected.name}을 영구 삭제했습니다.`);
      setSelected(null);
      resetFeedback();
      await refreshTeamViews();
    } catch (reason) {
      const failure = reason as ApiFailure;
      setDeletePrompt(false);
      setDeleteConfirmation("");
      setSaveError({
        message: failure.message || "팀을 삭제하지 못했습니다.",
        requestId: failure.requestId,
      });
    } finally {
      setSaving(false);
    }
  }

  async function changeTeamManager(member: AdminMember, makeAdmin: boolean) {
    if (!selected || roleSavingId !== null) return;
    const candidateKey = member.membershipId ?? String(member.id);
    setRoleSavingId(candidateKey);
    setSaveError(null);
    setRoleMessage(null);
    try {
      const response = await fetch("/api/admin/members", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: member.id,
          membershipId: member.membershipId ?? undefined,
          teamId: selected.id,
          role: makeAdmin ? "admin" : "member",
        }),
      });
      if (!response.ok) throw await readFailure(response);
      setSelected((current) =>
        current
          ? {
              ...current,
              adminCount: Math.max(
                0,
                current.adminCount + (makeAdmin ? 1 : -1),
              ),
            }
          : current,
      );
      setManagerCandidateId("");
      setRoleMessage(
        makeAdmin
          ? `${member.name}님을 팀 관리자로 지정했습니다.`
          : `${member.name}님의 팀 관리자 권한을 해제했습니다.`,
      );
      await refreshTeamViews();
    } catch (reason) {
      const failure = reason as ApiFailure;
      setSaveError({
        message: failure.message || "팀 관리자 역할을 변경하지 못했습니다.",
        requestId: failure.requestId,
      });
    } finally {
      setRoleSavingId(null);
    }
  }

  // 순서 저장은 이벤트 핸들러에서만 수행한다.
  // (상태 업데이터는 순수해야 하며, Strict Mode에서 재실행되면 요청·감사 로그가 중복된다)
  const saveMemberOrder = useCallback(
    async (teamId: string, next: AdminMember[], previous: AdminMember[]) => {
      try {
        const res = await fetch("/api/admin/members", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "reorder",
            teamId,
            order: next.map((m, i) => ({
              membershipId: m.membershipId ?? "",
              playerId: m.id,
              sortOrder: i,
            })),
          }),
        });
        if (!res.ok) {
          const payload = (await res.json().catch(() => null)) as {
            message?: string;
          } | null;
          throw new Error(payload?.message ?? "구성원 순서를 저장하지 못했습니다.");
        }
        await reloadMembers();
      } catch (err) {
        // 실패 시 낙관적 순서를 되돌린다 (RPC가 원자적이므로 서버는 이전 상태 그대로)
        setOrderItems(previous);
        setOrderError(
          err instanceof Error ? err.message : "구성원 순서를 저장하지 못했습니다.",
        );
      } finally {
        setOrderSaving(false);
      }
    },
    [reloadMembers],
  );

  const handleMemberDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      // 저장 중에는 새 드래그를 받지 않는다 (요청 경합으로 옛 순서가 덮어쓰는 것 방지)
      if (!over || active.id === over.id || !selected || orderSaving) return;

      const previous = orderItems;
      const oldIndex = previous.findIndex(
        (m) => (m.membershipId ?? String(m.id)) === active.id,
      );
      const newIndex = previous.findIndex(
        (m) => (m.membershipId ?? String(m.id)) === over.id,
      );
      if (oldIndex === -1 || newIndex === -1) return;

      const reordered = arrayMove(previous, oldIndex, newIndex);
      setOrderItems(reordered);
      setOrderError(null);
      setOrderSaving(true);
      void saveMemberOrder(selected.id, reordered, previous);
    },
    [selected, orderItems, orderSaving, saveMemberOrder],
  );

  return (
    <AdminPage
      title="팀 관리"
      description="팀을 만들고 구성원을 배정합니다. 팀을 클릭하면 구성원 목록과 관리자를 확인·변경할 수 있습니다. 더 이상 사용하지 않는 팀은 삭제 대신 보관을 선택하세요."
      action={
        identity.isOrganizationAdmin ? (
          <AdminButton variant="primary" onClick={openCreateDrawer}>
            <Plus size={14} /> 팀 생성
          </AdminButton>
        ) : undefined
      }
    >
      {successMessage && <SuccessMessage>{successMessage}</SuccessMessage>}

      <div className="mb-3 flex flex-col gap-2 sm:flex-row">
        <label className="relative min-w-0 flex-1 sm:max-w-sm">
          <span className="sr-only">팀 검색</span>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400"
            size={15}
          />
          <input
            className="admin-input admin-search-input w-full"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="팀 이름, ID, 설명 검색"
          />
        </label>
        <label>
          <span className="sr-only">팀 상태 필터</span>
          <select
            className="admin-select w-full sm:w-32"
            value={filter}
            onChange={(event) => setFilter(event.target.value as TeamFilter)}
          >
            <option value="all">모든 상태</option>
            <option value="active">운영 중</option>
            <option value="archived">보관</option>
          </select>
        </label>
      </div>

      {loading && <LoadingRows count={4} />}
      {error && (
        <ErrorState
          message={error.message}
          requestId={error.requestId}
          onRetry={reload}
        />
      )}
      {!loading && !error && teams.length === 0 && (
        <div className="mt-6 text-center">
          <EmptyState
            title={data?.teams.length ? "조건에 맞는 팀이 없습니다" : "등록된 팀이 없습니다"}
            description={
              data?.teams.length
                ? "검색어나 상태 필터를 변경해 주세요."
                : "첫 팀을 만든 뒤 구성원을 배정해 주세요."
            }
          />
          {!data?.teams.length && identity.isOrganizationAdmin && (
            <AdminButton
              variant="primary"
              className="mt-4"
              onClick={openCreateDrawer}
            >
              <Plus size={14} /> 팀 생성
            </AdminButton>
          )}
        </div>
      )}
      {!loading && !error && teams.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {teams.map((team) => (
            <article
              key={team.id}
              className={`rounded-md border bg-white p-4 ${
                team.status === "archived"
                  ? "border-stone-200 bg-stone-50/70"
                  : "border-stone-200"
              }`}
            >
              <div className="flex items-start gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded border border-stone-200 bg-stone-50 text-stone-600">
                  <Blocks size={17} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-sm font-extrabold">{team.name}</h3>
                    {team.status === "archived" && (
                      <span className="rounded border border-stone-200 bg-stone-100 px-1.5 py-0.5 text-[10px] font-bold text-stone-500">
                        보관
                      </span>
                    )}
                    {team.status === "active" && (
                      <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                        운영 중
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 font-mono text-[10px] text-stone-400">
                    {team.id}
                  </p>
                </div>
                <AdminButton
                  variant="ghost"
                  className="min-h-8 px-2"
                  onClick={() => openTeam(team)}
                >
                  <Pencil size={13} /> {identity.isOrganizationAdmin ? "관리" : "상세"}
                </AdminButton>
              </div>
              <p className="mt-3 min-h-10 text-xs leading-5 text-stone-500">
                {team.description || "설명 없음"}
              </p>
              <dl className="mt-3 grid grid-cols-3 border-t border-stone-100 pt-3 text-center">
                <Stat label="활성 인원" value={team.memberCount} />
                <Stat label="팀 관리자" value={team.adminCount} />
                <Stat label="프로젝트" value={team.projectCount} />
              </dl>
              {team.status === "active" && team.adminCount === 0 && (
                <div className="mt-3 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 p-2.5 text-[11px] font-bold text-amber-900">
                  <Users size={14} /> 팀 관리자를 지정해 주세요.
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      <AdminDrawer
        open={creating}
        title="새 팀 생성"
        onClose={() => !saving && setCreating(false)}
      >
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void createTeam();
          }}
        >
          <TeamNameField value={name} onChange={setName} />
          <label className="block">
            <span className="mb-1.5 block text-xs font-bold text-stone-600">
              팀 코드
            </span>
            <input
              className="admin-input w-full font-mono"
              name="teamCode"
              value={teamId}
              onChange={(event) => {
                autoGeneratedRef.current = false;
                setTeamId(
                  event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""),
                );
              }}
              minLength={2}
              maxLength={31}
              required
              pattern="[a-z0-9][a-z0-9-]+"
              placeholder="design-team"
            />
            <span className="mt-1.5 block text-[11px] leading-4 text-stone-500">
              팀 이름을 입력하면 자동으로 채워져요. 영문·숫자·하이픈(-)만 사용할 수 있고, 한 번 만들면 바꿀 수 없어요.
            </span>
          </label>
          <TeamDescriptionField value={description} onChange={setDescription} />
          <ReportPeriodField value={createReportDays} onChange={setCreateReportDays} />
          <ModuleSelector modules={createModules} onChange={setCreateModules} />
          <RequestError error={saveError} />
          <div className="flex justify-end gap-2 border-t border-stone-200 pt-4">
            <AdminButton onClick={() => setCreating(false)} disabled={saving}>
              취소
            </AdminButton>
            <AdminButton
              type="submit"
              variant="primary"
              disabled={saving || name.trim().length < 2 || teamId.length < 2}
            >
              {saving ? (
                <SavingLabel label="생성 중" />
              ) : (
                <>
                  <Save size={14} /> 팀 생성
                </>
              )}
            </AdminButton>
          </div>
        </form>
      </AdminDrawer>

      <AdminDrawer
        open={Boolean(selected)}
        title={identity.isOrganizationAdmin ? "팀 상세 및 관리" : "팀 상세"}
        onClose={closeTeamDrawer}
      >
        {selected && (
          <div className="space-y-5">
            <div className="rounded-md border border-stone-200 bg-stone-50 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-sm">{selected.name}</strong>
                <span className="font-mono text-[10px] text-stone-500">
                  {selected.id}
                </span>
              </div>
              <dl className="mt-3 grid grid-cols-3 border-t border-stone-200 pt-3 text-center">
                <Stat label="활성 인원" value={selected.memberCount} />
                <Stat label="팀 관리자" value={selected.adminCount} />
                <Stat label="프로젝트" value={selected.projectCount} />
              </dl>
            </div>

            <section aria-labelledby="team-managers-title">
              <div className="flex items-center gap-2">
                <ShieldCheck className="text-amber-700" size={17} />
                <h3 id="team-managers-title" className="text-sm font-extrabold">
                  팀 관리자
                </h3>
                <span className="rounded border border-stone-200 bg-stone-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-stone-600">
                  {selectedTeamAdmins.length}명
                </span>
              </div>
              <p className="mt-1 text-xs leading-5 text-stone-500">
                팀 관리자는 해당 팀의 접근 요청, 구성원 역할과 운영 정보를 관리할
                수 있습니다.
              </p>

              {membersLoading ? (
                <div className="mt-3 rounded-md border border-stone-200 bg-stone-50 px-3 py-4 text-center text-xs text-stone-500">
                  구성원을 불러오는 중입니다.
                </div>
              ) : membersError ? (
                <div className="mt-3">
                  <RequestError error={membersError} />
                </div>
              ) : (
                <div className="mt-3 space-y-2">
                  {selectedTeamAdmins.length === 0 ? (
                    <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
                      지정된 팀 관리자가 없습니다. 아래에서 활성 구성원을 관리자로
                      지정해 주세요.
                    </div>
                  ) : (
                    selectedTeamAdmins.map((member) => {
                      const isSelf = member.email === identity.email;
                      const isLastAdmin = selectedTeamAdmins.length <= 1;
                      return (
                        <div
                          key={member.id}
                          className="flex items-center gap-3 rounded-md border border-stone-200 bg-white p-3"
                        >
                          <span className="grid size-8 shrink-0 place-items-center rounded bg-amber-100 text-xs font-black text-amber-800">
                            {member.name.slice(0, 1)}
                          </span>
                          <span className="min-w-0 flex-1">
                            <strong className="block truncate text-xs">
                              {member.name}
                              {isSelf && (
                                <span className="ml-1 text-[10px] text-amber-700">
                                  나
                                </span>
                              )}
                            </strong>
                            <span className="block truncate font-mono text-[10px] text-stone-500">
                              {member.email}
                            </span>
                          </span>
                          <AdminButton
                            variant="ghost"
                            className="min-h-8 shrink-0 px-2 text-red-700"
                            onClick={() => setRevokeTarget(member)}
                            disabled={
                              roleSavingId !== null || isLastAdmin
                            }
                            title={
                              isLastAdmin
                                ? "팀의 마지막 관리자는 해제할 수 없습니다."
                                : "팀 관리자 권한 해제"
                            }
                          >
                            {roleSavingId ===
                            (member.membershipId ?? String(member.id)) ? (
                              <SavingLabel label="변경 중" />
                            ) : (
                              <>
                                <ShieldMinus size={14} /> 권한 해제
                              </>
                            )}
                          </AdminButton>
                        </div>
                      );
                    })
                  )}

                  {managerCandidates.length > 0 ? (
                    <div className="rounded-md border border-stone-200 bg-stone-50 p-3">
                      <label className="block">
                        <span className="mb-1.5 block text-xs font-bold text-stone-600">
                          관리자 추가
                        </span>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <select
                            className="admin-select min-w-0 flex-1"
                            value={managerCandidateId}
                            onChange={(event) =>
                              setManagerCandidateId(event.target.value)
                            }
                            disabled={roleSavingId !== null}
                          >
                            <option value="">활성 구성원 선택</option>
                            {managerCandidates.map((member) => {
                              const candidateKey =
                                member.membershipId ?? String(member.id);
                              return (
                                <option key={candidateKey} value={candidateKey}>
                                  {member.name} · {member.email}
                                </option>
                              );
                            })}
                          </select>
                          <AdminButton
                            variant="primary"
                            disabled={
                              !managerCandidateId || roleSavingId !== null
                            }
                            onClick={() => {
                              const candidate = managerCandidates.find(
                                (member) =>
                                  (member.membershipId ?? String(member.id)) ===
                                  managerCandidateId,
                              );
                              if (candidate)
                                void changeTeamManager(candidate, true);
                            }}
                          >
                            <ShieldCheck size={14} /> 관리자 지정
                          </AdminButton>
                        </div>
                      </label>
                    </div>
                  ) : selectedTeamMembers.length === 0 ? (
                    <div className="rounded-md border border-stone-200 bg-stone-50 p-3 text-xs leading-5 text-stone-600">
                      이 팀에 배정된 활성 구성원이 없습니다. 접근 요청을 승인할 때
                      이 팀을 배정하면 관리자 후보로 표시됩니다.
                    </div>
                  ) : (
                    <p className="px-1 text-[11px] leading-5 text-stone-500">
                      추가로 지정할 수 있는 활성 구성원이 없습니다.
                    </p>
                  )}
                </div>
              )}

              {roleMessage && (
                <div
                  role="status"
                  className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-bold text-emerald-800"
                >
                  {roleMessage}
                </div>
              )}
            </section>

            {identity.isOrganizationAdmin &&
              selectedTeamMembers.length > 0 && (
                <section aria-labelledby="member-order-title">
                  <div className="flex items-center gap-2">
                    <GripVertical className="text-stone-500" size={17} />
                    <h3
                      id="member-order-title"
                      className="text-sm font-extrabold"
                    >
                      구성원 순서
                    </h3>
                    {orderSaving && (
                      <span className="text-[10px] text-stone-400">
                        저장 중…
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs leading-5 text-stone-500">
                    드래그하여 표시 순서를 변경합니다. 업무·리포트 등 팀 내
                    구성원 목록에 반영됩니다.
                  </p>
                  {orderError && (
                    <p
                      role="alert"
                      className="mt-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700"
                    >
                      {orderError}
                    </p>
                  )}
                  <div className="mt-3 space-y-1">
                    <DndContext
                      sensors={dndSensors}
                      onDragEnd={handleMemberDragEnd}
                    >
                      <SortableContext
                        items={orderItems.map(
                          (m) => m.membershipId ?? String(m.id),
                        )}
                        strategy={verticalListSortingStrategy}
                      >
                        {orderItems.map((member) => (
                          <SortableMemberRow
                            key={member.membershipId ?? String(member.id)}
                            member={member}
                            disabled={orderSaving}
                          />
                        ))}
                      </SortableContext>
                    </DndContext>
                  </div>
                </section>
              )}

            {identity.isOrganizationAdmin ? (
              <fieldset className="space-y-4" disabled={saving}>
                <legend className="text-sm font-extrabold">기본 정보</legend>
                <TeamNameField value={draftName} onChange={setDraftName} />
                <TeamDescriptionField
                  value={draftDescription}
                  onChange={setDraftDescription}
                />
                <ReportPeriodField value={draftReportDays} onChange={setDraftReportDays} />
                <ModuleSelector modules={draftModules} onChange={setDraftModules} />
              </fieldset>
            ) : (
              <div>
                <p className="text-xs font-bold text-stone-500">설명</p>
                <p className="mt-1 text-sm leading-6 text-stone-800">
                  {selected.description || "설명 없음"}
                </p>
              </div>
            )}


            <RequestError error={saveError} />

            {discardPrompt ? (
              <div className="rounded-md border border-amber-300 bg-amber-50 p-4">
                <p className="text-sm font-extrabold text-amber-950">
                  저장하지 않은 변경사항이 있습니다
                </p>
                <p className="mt-1 text-xs leading-5 text-amber-800">
                  변경사항을 버리고 상세 화면을 닫을까요?
                </p>
                <div className="mt-3 flex justify-end gap-2">
                  <AdminButton onClick={() => setDiscardPrompt(false)}>
                    계속 편집
                  </AdminButton>
                  <AdminButton
                    variant="primary"
                    onClick={() => {
                      setSelected(null);
                      resetFeedback();
                    }}
                  >
                    변경 버리기
                  </AdminButton>
                </div>
              </div>
            ) : identity.isOrganizationAdmin ? (
              <>
                <div className="flex flex-wrap justify-end gap-2 border-t border-stone-200 pt-4">
                  <AdminButton
                      onClick={() =>
                        void updateTeam(
                          selected.status === "active" ? "archived" : "active",
                        )
                      }
                      disabled={saving || dirty}
                    >
                      {selected.status === "active" ? (
                        <>
                          <Archive size={14} /> 팀 보관
                        </>
                      ) : (
                        <>
                          <RotateCcw size={14} /> 팀 복원
                        </>
                      )}
                    </AdminButton>
                  <AdminButton
                    onClick={closeTeamDrawer}
                    disabled={saving || orderSaving}
                  >
                    취소
                  </AdminButton>
                  <AdminButton
                    variant="primary"
                    onClick={() => void updateTeam()}
                    disabled={saving || !dirty || draftName.trim().length < 2}
                  >
                    {saving ? (
                      <SavingLabel />
                    ) : (
                      <>
                        <Save size={14} /> 변경 저장
                      </>
                    )}
                  </AdminButton>
                </div>

                <TeamTotpSection teamId={selected.id} />

                <section className="border-t border-red-200 pt-5">
                    <h3 className="text-sm font-extrabold text-red-900">
                      위험 작업
                    </h3>
                    <p className="mt-1 text-xs leading-5 text-stone-600">
                      구성원, 프로젝트, 업무 또는 연동 데이터가 하나라도 있으면
                      영구 삭제되지 않습니다. 운영 이력을 유지하려면 팀 보관을
                      사용하세요.
                    </p>
                    <AdminButton
                      className="mt-3"
                      variant="danger"
                      onClick={() => {
                        setDeleteConfirmation("");
                        setDeletePrompt(true);
                      }}
                      disabled={saving || dirty}
                    >
                      <Trash2 size={14} /> 팀 영구 삭제
                    </AdminButton>
                  </section>
              </>
            ) : null}
          </div>
        )}
      </AdminDrawer>

      <AdminModal
        open={revokeTarget !== null}
        role="alertdialog"
        labelledBy="revoke-admin-title"
        onClose={() => !roleSavingId && setRevokeTarget(null)}
        className="m-auto w-[calc(100%_-_2rem)] max-w-sm rounded-md border-2 border-stone-950 bg-white shadow-2xl"
      >
        <div className="relative p-5">
          <button
            type="button"
            className="admin-icon-button absolute right-3 top-3"
            aria-label="닫기"
            onClick={() => setRevokeTarget(null)}
            disabled={roleSavingId !== null}
          >
            <X size={18} />
          </button>
          <div className="flex gap-3 pr-9">
            <span className="grid size-9 shrink-0 place-items-center rounded bg-amber-100 text-amber-700">
              <ShieldMinus size={18} />
            </span>
            <div>
              <h2 id="revoke-admin-title" className="text-base font-extrabold">
                팀 관리자 권한 해제
              </h2>
              <p className="mt-1 text-xs leading-5 text-stone-600">
                <strong>{revokeTarget?.name}</strong>님의 관리자 권한을
                해제하면 팀 설정 변경과 구성원 관리가 불가능해집니다.
              </p>
              {revokeTarget?.email === identity.email && (
                <p className="mt-2 text-xs font-bold leading-5 text-amber-800">
                  본인 권한입니다. 해제하면 되돌리기 위해 다른 관리자에게 요청해야 합니다.
                </p>
              )}
            </div>
          </div>
          <div className="mt-5 flex justify-end gap-2 border-t border-stone-200 pt-4">
            <AdminButton
              onClick={() => setRevokeTarget(null)}
              disabled={roleSavingId !== null}
            >
              취소
            </AdminButton>
            <AdminButton
              variant="danger"
              onClick={() => {
                if (revokeTarget) {
                  void changeTeamManager(revokeTarget, false).then(() =>
                    setRevokeTarget(null),
                  );
                }
              }}
              disabled={roleSavingId !== null}
            >
              {roleSavingId !== null ? (
                <SavingLabel label="변경 중" />
              ) : (
                <>
                  <ShieldMinus size={14} /> 권한 해제
                </>
              )}
            </AdminButton>
          </div>
        </div>
      </AdminModal>

      {selected && (
        <AdminModal
          open={deletePrompt}
          role="alertdialog"
          labelledBy="delete-team-title"
          onClose={() => !saving && setDeletePrompt(false)}
          className="m-auto w-[calc(100%_-_2rem)] max-w-md rounded-md border-2 border-stone-950 bg-white shadow-2xl"
        >
          <div
            className="relative p-5"
          >
            <button
              type="button"
              className="admin-icon-button absolute right-3 top-3"
              aria-label="닫기"
              onClick={() => setDeletePrompt(false)}
              disabled={saving}
            >
              <X size={18} />
            </button>
            <div className="flex gap-3 pr-9">
              <span className="grid size-9 shrink-0 place-items-center rounded bg-red-100 text-red-700">
                <Trash2 size={18} />
              </span>
              <div>
                <h2 id="delete-team-title" className="text-base font-extrabold">
                  {selected.name} 영구 삭제
                </h2>
                <p className="mt-1 text-xs leading-5 text-stone-600">
                  이 작업은 되돌릴 수 없습니다. 연결 데이터가 발견되면 서버에서
                  삭제를 중단합니다.
                </p>
                <ul className="mt-2 space-y-0.5 text-xs text-stone-500">
                  <li>
                    활성 구성원{" "}
                    <strong className="text-stone-700">
                      {selected.memberCount}명
                    </strong>
                  </li>
                  <li>
                    프로젝트{" "}
                    <strong className="text-stone-700">
                      {selected.projectCount}건
                    </strong>
                  </li>
                  <li>
                    업무{" "}
                    <strong className="text-stone-700">
                      {selected.taskCount}건
                    </strong>
                  </li>
                </ul>
              </div>
            </div>
            <label className="mt-5 block">
              <span className="mb-1.5 block text-xs font-bold text-stone-700">
                확인을 위해 <strong>{selected.name}</strong> 입력
              </span>
              <input
                className="admin-input w-full"
                value={deleteConfirmation}
                onChange={(event) => setDeleteConfirmation(event.target.value)}
                autoFocus
              />
            </label>
            <div className="mt-5 flex justify-end gap-2 border-t border-stone-200 pt-4">
              <AdminButton
                onClick={() => setDeletePrompt(false)}
                disabled={saving}
              >
                취소
              </AdminButton>
              <AdminButton
                variant="danger"
                onClick={() => void deleteTeam()}
                disabled={saving || deleteConfirmation.trim() !== selected.name}
              >
                {saving ? (
                  <SavingLabel label="삭제 중" />
                ) : (
                  <>
                    <Trash2 size={14} /> 영구 삭제
                  </>
                )}
              </AdminButton>
            </div>
          </div>
        </AdminModal>
      )}
    </AdminPage>
  );
}

function SortableMemberRow({
  member,
  disabled = false,
}: {
  member: AdminMember;
  disabled?: boolean;
}) {
  const sortableId = member.membershipId ?? String(member.id);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: sortableId, disabled });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`flex items-center gap-3 rounded-md border bg-white px-3 py-2.5 ${
        isDragging
          ? "border-dashed border-amber-400 opacity-50"
          : "border-stone-200"
      }`}
    >
      {/*
        attributes에 tabIndex=0·role·aria-roledescription이 포함되므로 덮어쓰지 않는다.
        키보드 사용자는 이 핸들에 포커스한 뒤 Space로 집고 방향키로 이동한다.
      */}
      <button
        type="button"
        {...listeners}
        {...attributes}
        disabled={disabled}
        className="touch-none cursor-grab self-center text-stone-300 hover:text-stone-500 focus-visible:text-stone-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 active:cursor-grabbing disabled:cursor-not-allowed"
        aria-label={`${member.name} 순서 변경`}
      >
        <GripVertical size={16} />
      </button>
      <span className="grid size-7 shrink-0 place-items-center rounded bg-stone-100 text-[11px] font-black text-stone-600">
        {member.name.slice(0, 1)}
      </span>
      <span className="min-w-0 flex-1">
        <strong className="block truncate text-xs">{member.name}</strong>
        <span className="block truncate font-mono text-[10px] text-stone-400">
          {member.email}
        </span>
      </span>
    </div>
  );
}

function TeamNameField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-bold text-stone-600">
        팀 이름
      </span>
      <input
        className="admin-input w-full"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        minLength={2}
        maxLength={40}
        required
        placeholder="예: 디자인팀"
      />
    </label>
  );
}

function TeamDescriptionField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-bold text-stone-600">
        설명
      </span>
      <textarea
        className="admin-textarea w-full"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        maxLength={200}
        placeholder="팀의 역할과 운영 범위를 입력하세요."
      />
      <span className="mt-1 block text-right font-mono text-[10px] text-stone-400">
        {value.length}/200
      </span>
    </label>
  );
}

type ReportDays = { start: number; end: number };

const DEFAULT_REPORT_DAYS: ReportDays = {
  start: DEFAULT_REPORT_START_DOW,
  end: DEFAULT_REPORT_END_DOW,
};

/** 주간 리포트 기간 — 시작 요일 ~ 끝 요일 (teams.report_start_dow·report_end_dow, db/V88) */
function ReportPeriodField({
  value,
  onChange,
}: {
  value: ReportDays;
  onChange: (value: ReportDays) => void;
}) {
  const daySelect = (dow: number, label: string, set: (dow: number) => void) => (
    <select
      aria-label={label}
      className="admin-select h-10 w-full pr-8"
      value={dow}
      onChange={(event) => set(Number(event.target.value))}
    >
      {WEEKDAY_LABELS.map((dayLabel, day) => (
        <option key={dayLabel} value={day}>
          {dayLabel}요일
        </option>
      ))}
    </select>
  );
  return (
    <div>
      <span className="mb-1.5 block text-xs font-bold text-stone-600">
        주간 리포트 기간
      </span>
      <div className="flex items-center gap-2">
        {daySelect(value.start, "시작 요일", (start) => onChange({ ...value, start }))}
        <span className="shrink-0 text-sm text-stone-500">~</span>
        {daySelect(value.end, "끝 요일", (end) => onChange({ ...value, end }))}
      </div>
      <span className="mt-1.5 block text-[11px] leading-4 text-stone-500">
        끝 요일은 그룹회의 요일로 맞추세요. 리포트는 끝 요일까지 {reportPeriodSpanDays(value.start, value.end) + 1}일을 한 기간으로 보고, 끝 요일 다음 날 새 기간으로 넘어가요.
      </span>
    </div>
  );
}

function ModuleSelector({
  modules,
  onChange,
}: {
  modules: Set<TeamModuleKey>;
  onChange: (modules: Set<TeamModuleKey>) => void;
}) {
  function toggle(module: TeamModuleKey) {
    const next = new Set(modules);
    if (next.has(module)) {
      next.delete(module);
    } else {
      next.add(module);
    }
    onChange(next);
  }

  return (
    <fieldset>
      <legend className="mb-1.5 block text-xs font-bold text-stone-600">
        활성 모듈
      </legend>
      <div className="space-y-1.5">
        {ALL_TEAM_MODULES.map((module) => (
          <label
            key={module}
            className="flex cursor-pointer items-center gap-2.5 rounded-md border border-stone-200 bg-white px-3 py-2.5 transition-colors hover:bg-stone-50"
          >
            <input
              type="checkbox"
              className="size-4 accent-amber-600"
              checked={modules.has(module)}
              onChange={() => toggle(module)}
            />
            <span className="text-xs font-medium text-stone-700">
              {TEAM_MODULE_LABELS[module]}
            </span>
          </label>
        ))}
      </div>
      <p className="mt-1.5 text-[11px] leading-4 text-stone-500">
        비활성화된 모듈은 해당 팀 구성원의 하단 탭에서 숨겨집니다.
      </p>
    </fieldset>
  );
}

function RequestError({ error }: { error: ApiFailure | null }) {
  if (!error) return null;
  return (
    <div
      role="alert"
      className="rounded-md border border-red-200 bg-red-50 p-3 text-xs leading-5 text-red-800"
    >
      {error.message}
      {error.requestId && (
        <span className="mt-1 block font-mono text-[10px]">
          요청 ID: {error.requestId}
        </span>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="border-l border-stone-100 first:border-l-0">
      <dt className="text-[10px] font-bold text-stone-400">{label}</dt>
      <dd className="mt-1 font-mono text-base font-bold text-stone-800">
        {value}
      </dd>
    </div>
  );
}
