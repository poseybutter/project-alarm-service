"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { supabase } from "@/infrastructure/supabase/client";
import {
    calcLevel,
    getNextLevel,
    expBar,
    rpcAttendanceCheck,
    LEVELS,
    rpcSetTaskStatus,
    EXP_REWARDS,
} from "@/features/gamification/maple";
import { useAuth } from "@/components/AuthProvider";
import {
    useHomeDataQuery,
    useReloadHomeData,
} from "@/features/home/hooks/useHomeData";
import AuthGuard from "@/components/AuthGuard";
import Header from "@/components/Header";
import type { Task, Project, ContentItem } from "@/shared/types";
import { getContentItems, contentItemsPayload, taskPeriodFromWorkRange } from "@/shared/utils/contentItems";
import {
    findProjectId,
    getDiff,
    formatWorkload,
} from "@/shared/utils/utils";
import {
    BAR_COLORS,
    CALENDAR_WEEK_START_DOW,
    TYPE_COLORS,
    STATUS_COLORS,
    TASK_STATUS_OPTIONS,
} from "@/shared/constants";
import Avatar from "@/components/Avatar";
import dynamic from "next/dynamic";
import type { ExpPopupType } from "@/components/ExpPopup";
import AttendanceHeatmap from "@/components/AttendanceHeatmap";
import { DatePickerCaption } from "@/components/DatePickerCaption";
import { PageSpinner } from "@/components/Spinner";
import { DayPicker, DateRange } from "react-day-picker";
import { ko } from "date-fns/locale";
import "react-day-picker/dist/style.css";
import Select from "react-select";
import {
    projectSearchSelectStyles,
    modalFormSelectStyles,
    badgeSelectStyles,
} from "@/shared/styles/reactSelectStyles";
import { toLocalYmd, toSeoulYmd } from "@/shared/utils/toLocalYmd";
import TaskContentInputs from "@/components/TaskContentInputs";
import TaskContentList from "@/components/TaskContentList";
import SeasonBanner from "@/components/SeasonBanner";

// 이벤트 발생 시에만 뜨는 오버레이·에디터는 초기 번들에서 제외한다
// (canvas-confetti·framer-motion 오버레이·tiptap 을 첫 로드에 싣지 않기 위함).
const LevelUpOverlay = dynamic(() => import("@/components/LevelUpOverlay"), {
    ssr: false,
});
const MvpOverlay = dynamic(() => import("@/components/MvpOverlay"), {
    ssr: false,
});
const ExpPopup = dynamic(() => import("@/components/ExpPopup"), {
    ssr: false,
});

/**
 * 상태 변경 RPC 실패 사유를 구분한다.
 * 권한 거부는 RLS(42501) 또는 함수의 명시적 예외(P0001)로 오고,
 * 그 밖의 실패(없는 업무 P0002, 네트워크 오류 등)까지 권한 문제로 알리면 오해를 준다.
 */
function statusChangeErrorMessage(error: unknown) {
    const code = (error as { code?: string } | null)?.code;
    return code === "42501" || code === "P0001"
        ? "권한이 없어 상태를 변경할 수 없어요"
        : "상태를 변경하지 못했어요";
}

function addDaysToYmd(ymd: string, days: number) {
    const date = new Date(`${ymd}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

/** KST 이번 주 시작일 (일요일, CALENDAR_WEEK_START_DOW) — MVP 팝업 닫기 기록 단위 */
function seoulWeekStartYmd() {
    const todayYmd = toSeoulYmd();
    const dow = new Date(`${todayYmd}T00:00:00Z`).getUTCDay();
    return addDaysToYmd(todayYmd, -((dow - CALENDAR_WEEK_START_DOW + 7) % 7));
}

/** 업무 수정 모달 기간 버튼 라벨 */
function periodButtonLabel(range: DateRange | undefined): {
    text: string;
    placeholder: boolean;
} {
    if (!range?.from) return { text: "기간 선택", placeholder: true };
    const f = `${range.from.getMonth() + 1}/${range.from.getDate()}`;
    if (!range.to) return { text: `${f} ~`, placeholder: false };
    const t = `${range.to.getMonth() + 1}/${range.to.getDate()}`;
    return { text: `${f} ~ ${t}`, placeholder: false };
}

const EMPTY_EDIT_TASK = {
    type: "",
    proj: "",
    contentItems: [{ text: "", workload: 0 }] as ContentItem[],
    priority: "",
    issue: "",
    status: "",
    is_plan: false,
    is_starred: false,
};

function HomeMyTaskRow({
    task: t,
    showBorderBottom,
    onStatusChange,
    onEdit,
    onCompleting,
    readOnly = false,
}: {
    task: Task;
    showBorderBottom: boolean;
    readOnly?: boolean;
    onStatusChange: (
        id: number,
        status: string,
        task: Task,
        anchor?: { x: number; y: number },
    ) => void;
    onEdit?: (task: Task) => void;
    onDelete?: (id: number) => void;
    onCompleting?: (taskId: number) => void;
}) {
    const statusWrapRef = useRef<HTMLDivElement>(null);
    const diff = getDiff(t.end_date);
    const ddayRed = diff !== null && diff <= 7;
    const ddayLabel =
        diff === null ? "" : diff < 0 ? `D+${Math.abs(diff)}` : `D-${diff}`;
    return (
        <div
            role={onEdit ? "button" : undefined}
            tabIndex={onEdit ? 0 : undefined}
            className={`px-4 py-3 transition-colors ${showBorderBottom ? "border-b border-stone-100" : ""} ${t.priority === "긴급" ? "bg-amber-50" : ""} ${onEdit ? "cursor-pointer hover:bg-stone-50/60" : ""}`}
            onClick={() => onEdit?.(t)}
            onKeyDown={(e) => {
                if (onEdit && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    onEdit(t);
                }
            }}
        >
            <div>
                <div className="flex flex-wrap items-center gap-2">
                    {t.is_starred && <span className="shrink-0 text-xs" title="핵심 프로젝트">⭐</span>}
                    {t.type && (
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${TYPE_COLORS[t.type] || "bg-gray-100 text-gray-600"}`}>{t.type}</span>
                    )}
                    <span className="truncate text-sm font-medium text-stone-800">{t.proj}</span>
                </div>
                {t.content && <TaskContentList content={t.content} contentItems={t.content_items} className="mt-1 text-xs leading-relaxed text-stone-600" />}
                {t.issue && (
                    <p className="mt-1.5 rounded-lg border border-amber-200 bg-amber-100/80 px-2 py-1 text-xs text-amber-800">이슈: {t.issue}</p>
                )}
                <div className="mt-1 flex w-full items-center justify-between text-xs text-stone-400">
                    <div className="flex items-center gap-2">
                        {t.workload > 0 && <span>{formatWorkload(t.workload)}</span>}
                        {t.start_date && t.end_date && (
                            <span className={ddayRed ? "font-medium text-red-500" : ""}>
                                {t.start_date.slice(5).replace("-", "/")} ~ {t.end_date.slice(5).replace("-", "/")}{ddayLabel && ` · ${ddayLabel}`}
                            </span>
                        )}
                        {!t.start_date && t.end_date && (
                            <span className={ddayRed ? "font-medium text-red-500" : ""}>
                                ~{t.end_date.slice(5).replace("-", "/")}{ddayLabel && ` · ${ddayLabel}`}
                            </span>
                        )}
                        {t.workload === 0 && !t.start_date && !t.end_date && <span>기간 미정</span>}
                    </div>
                    <div className="shrink-0" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                        <div ref={statusWrapRef} className={`rounded-lg ${STATUS_COLORS[t.status] || "bg-gray-100 text-gray-600"}`}>
                            <Select
                                options={TASK_STATUS_OPTIONS.map((s) => ({ value: s, label: s }))}
                                value={{ value: t.status, label: t.status }}
                                isDisabled={readOnly}
                                onChange={(opt) => {
                                    if (!opt || readOnly) return;
                                    const r = statusWrapRef.current?.getBoundingClientRect();
                                    if (opt.value === "완료" && t.status !== "완료") onCompleting?.(t.id);
                                    void onStatusChange(t.id, opt.value, t, { x: (r?.left ?? 0) + (r?.width ?? 0) / 2, y: (r?.top ?? 0) + (r?.height ?? 0) / 2 });
                                }}
                                isSearchable={false}
                                isClearable={false}
                                styles={badgeSelectStyles}
                                menuPortalTarget={typeof document !== "undefined" ? document.body : null}
                                menuPlacement="auto"
                            />
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

// 빈 기본값 — 렌더마다 새 배열이 만들어지면 파생 상태 조정이 무한 반복되므로 모듈 상수로 고정
const EMPTY_TASKS: Task[] = [];
const EMPTY_PROJECTS: Project[] = [];

export default function HomePage() {
    const {
        member,
        assignableMembers: members,
        playerId,
        teamId,
        teams,
        loading: authLoading,
        canWrite,
        modules,
        accessDenied,
    } = useAuth();
    const router = useRouter();
    const isGuest = member === "GUEST";
    // 팀 모듈 설정 — 비활성 기능은 홈에서도 노출하지 않는다
    const gamificationOn = modules.has("gamification");
    const tasksOn = modules.has("tasks");

    const channelIdRef = useRef(Math.random().toString(36).slice(2));

    // 서버 상태 — 로딩·응답 경합·팀 전환 리셋은 queryKey(teamId·member)가 담당
    const {
        data: homeData,
        isError: isHomeError,
        refetch: refetchHome,
        isFetching: isHomeFetching,
    } = useHomeDataQuery(teamId, member, isGuest, playerId);
    const player = homeData?.player ?? null;
    const myTasks = homeData?.myTasks ?? EMPTY_TASKS;
    const projects = homeData?.projects ?? EMPTY_PROJECTS;
    const guestTeamTasks = homeData?.guestTeamTasks ?? EMPTY_TASKS;
    // 기존 loadData() 호출부 호환 — 캐시 무효화로 재조회
    const loadData = useReloadHomeData(teamId, member);

    const [toast, setToast] = useState("");
    const toastTimer = useRef<ReturnType<typeof setTimeout>>(null);
    const [isAttending, setIsAttending] = useState(false);
    const [showEditTask, setShowEditTask] = useState(false);
    const [editTask, setEditTask] = useState<Task | null>(null);
    const [editForm, setEditForm] = useState({ ...EMPTY_EDIT_TASK });
    const [editDateRange, setEditDateRange] = useState<DateRange | undefined>();
    const [showEditDatePicker, setShowEditDatePicker] = useState(false);
    const [editProjTab, setEditProjTab] = useState<"mine" | "all">("mine");

    const showToastMsg = useCallback((msg: string) => {
        if (toastTimer.current) clearTimeout(toastTimer.current);
        setToast(msg);
        toastTimer.current = setTimeout(() => setToast(""), 3000);
    }, []);

    const [levelUpInfo, setLevelUpInfo] = useState({
        show: false,
        level: 0,
        levelName: "",
    });
    const [mvpInfo, setMvpInfo] = useState<{
        show: boolean;
        name: string;
        weekExp: number;
        taskCount: number;
    } | null>(null);
    const [expPopups, setExpPopups] = useState<
        {
            id: string;
            amount: number;
            x: number;
            y: number;
            type: ExpPopupType;
        }[]
    >([]);
    const expPopupSeq = useRef(0);

    const closeLevelUp = useCallback(() => {
        setLevelUpInfo((prev) => ({ ...prev, show: false }));
    }, []);

    const pushExpPopup = useCallback(
        (amount: number, x: number, y: number, type: ExpPopupType) => {
            expPopupSeq.current += 1;
            const id = `exp-${Date.now()}-${expPopupSeq.current}`;
            setExpPopups((prev) => [...prev, { id, amount, x, y, type }]);
        },
        [],
    );

    const removeExpPopup = useCallback((id: string) => {
        setExpPopups((prev) => prev.filter((p) => p.id !== id));
    }, []);

    const editMember = editTask?.member ?? member ?? "";

    const editMyProjOptions = useMemo(
        () =>
            projects
                .filter((p) => !p.is_archived)
                .filter(
                    (p) =>
                        editMember &&
                        ((p.members || []).includes(editMember) ||
                            p.member === editMember),
                )
                .sort((a, b) => a.name.localeCompare(b.name, "ko"))
                .map((p) => ({ value: p.name, label: p.name })),
        [projects, editMember],
    );

    const editAllProjOptions = useMemo(
        () =>
            projects
                .filter((p) => !p.is_archived)
                .sort((a, b) => a.name.localeCompare(b.name, "ko"))
                .map((p) => ({ value: p.name, label: p.name })),
        [projects],
    );

    const editProjOptions =
        editProjTab === "mine" ? editMyProjOptions : editAllProjOptions;

    const editPeriodLabel = useMemo(
        () => periodButtonLabel(editDateRange),
        [editDateRange],
    );

    useEffect(() => {
        // 403(승인 대기·활성 팀 없음)은 로그인 화면이 아니라 대기 화면으로 보낸다
        if (!authLoading && !member) {
            router.push(accessDenied ? "/pending" : "/login");
        }
    }, [accessDenied, authLoading, member, router]);

    useEffect(() => {
        if (member && teamId) {
            // 최초 조회는 useHomeDataQuery 담당 — 여기서는 realtime 구독만

            // Realtime 구독 — 다른 팀의 변경까지 받으면 팀 수에 비례해
            // 불필요한 loadData 리페치가 생기므로 INSERT/UPDATE 는 팀으로
            // 필터한다. DELETE 페이로드에는 PK 만 있어 필터를 걸면 이벤트가
            // 아예 오지 않으므로 무필터로 받는다. (리페치는 팀 스코프 쿼리)
            const teamFilter = `team_id=eq.${teamId}`;
            let channel = supabase.channel(
                `home-realtime-${channelIdRef.current}`,
            );
            for (const table of ["players", "tasks"] as const) {
                channel = channel
                    .on(
                        "postgres_changes",
                        {
                            event: "INSERT",
                            schema: "public",
                            table,
                            filter: teamFilter,
                        },
                        () => {
                            loadData();
                        },
                    )
                    .on(
                        "postgres_changes",
                        {
                            event: "UPDATE",
                            schema: "public",
                            table,
                            filter: teamFilter,
                        },
                        () => {
                            loadData();
                        },
                    )
                    .on(
                        "postgres_changes",
                        { event: "DELETE", schema: "public", table },
                        () => {
                            loadData();
                        },
                    );
            }
            channel.subscribe();

            return () => {
                supabase.removeChannel(channel).catch(console.error);
            };
        }
    }, [member, teamId, loadData]);

    useEffect(() => {
        if (typeof window === "undefined") return;
        if (!member || !teamId || member === "GUEST" || authLoading) return;
        // MVP 는 게이미피케이션 기능 — 모듈이 꺼진 팀에는 띄우지 않는다
        if (!gamificationOn) return;
        // 구성원 목록이 준비된 뒤 한 번만 계산 (lockKey 가 세션당 1회로 막는다)
        if (members.length === 0) return;
        let cancelled = false;

        // 이번 주(일요일 시작) 첫 접속에 지난 한 주 MVP 를 띄운다
        const thisWeekStart = seoulWeekStartYmd();

        // 이번 주에 이미 닫았으면 다시 띄우지 않음
        const dismissedKey = `mvp_popup_dismissed_week_${teamId}`;
        if (localStorage.getItem(dismissedKey) === thisWeekStart)
            return;

        const lockKey = `mvp_lock_${teamId}_${thisWeekStart}`;
        if (sessionStorage.getItem(lockKey)) return;
        sessionStorage.setItem(lockKey, "1");

        const startYmd = addDaysToYmd(thisWeekStart, -7);
        const endYmd = addDaysToYmd(thisWeekStart, -1);

        void (async () => {
            try {
                const { data: players, error: pErr } = await supabase
                    .from("players")
                    .select("name, last_week_exp")
                    .eq("team_id", teamId);
                if (pErr || !players?.length) {
                    sessionStorage.removeItem(lockKey);
                    return;
                }

                const { data: tasks, error: tErr } = await supabase
                    .from("tasks")
                    .select("member, end_date")
                    .eq("team_id", teamId)
                    .eq("status", "완료")
                    .not("end_date", "is", null)
                    .gte("end_date", startYmd)
                    .lte("end_date", endYmd);

                if (tErr) {
                    sessionStorage.removeItem(lockKey);
                    return;
                }

                const countByMember: Record<string, number> = {};
                for (const t of tasks ?? []) {
                    const m = (t as Task).member;
                    if (!m) continue;
                    countByMember[m] = (countByMember[m] || 0) + 1;
                }

                let best: {
                    name: string;
                    score: number;
                    weekExp: number;
                    taskCount: number;
                } | null = null;

                // 활성 구성원만 후보 — 판정 원본은 활성 멤버십 (docs/adr/팀-사용자-판정-기준.md)
                const activeMembers = new Set(members);
                for (const pl of players) {
                    const name = pl.name as string;
                    if (activeMembers.size > 0 && !activeMembers.has(name)) continue;
                    // 주간 초기화(일요일 00:01 KST)가 옮겨 둔 지난주 EXP — db/V87
                    const weekExp = Number(pl.last_week_exp ?? 0);
                    const taskCount = countByMember[name] ?? 0;
                    const score = weekExp + taskCount * 50;
                    if (
                        !best ||
                        score > best.score ||
                        (score === best.score && weekExp > best.weekExp)
                    ) {
                        best = { name, score, weekExp, taskCount };
                    }
                }

                if (!best) {
                    sessionStorage.removeItem(lockKey);
                    return;
                }

                if (cancelled) return;
                setMvpInfo({
                    show: true,
                    name: best.name,
                    weekExp: best.weekExp,
                    taskCount: best.taskCount,
                });
            } catch {
                sessionStorage.removeItem(lockKey);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [member, members, teamId, authLoading, gamificationOn]);

    if (authLoading) return <PageSpinner />;
    if (!member) return null;

    async function handleAttend(e: React.MouseEvent) {
        if (!player || !member || isAttending) return;
        // 출석일은 서버(KST)와 같은 기준으로 판정한다
        const today = toSeoulYmd();
        if (player.attend_last === today) {
            showToastMsg("오늘은 이미 출석했어요");
            return;
        }
        setIsAttending(true);
        try {
            if (!teamId) { showToastMsg("팀 정보를 불러오지 못했습니다."); setIsAttending(false); return; }
            const result = await rpcAttendanceCheck(member, teamId);
            if (!result.success) {
                showToastMsg(result.message || "오류");
                return;
            }
            pushExpPopup(
                result.exp ?? EXP_REWARDS.ATTEND,
                e.clientX,
                e.clientY,
                "attend",
            );
            if (result.levelUp && result.newLv) {
                setLevelUpInfo({
                    show: true,
                    level: result.newLv.level,
                    levelName: result.newLv.name,
                });
            } else {
                showToastMsg(
                    `출석 완료! +${result.exp} EXP · ${result.streak}일 연속`,
                );
            }
            await loadData();
        } finally {
            setIsAttending(false);
        }
    }

    // 완료 애니메이션(650ms)이 끝난 뒤 목록을 다시 불러온다
    function handleTaskCompleting() {
        setTimeout(() => {
            loadData();
        }, 650);
    }

    async function updateTaskStatus(
        id: number,
        status: string,
        task: Task,
        anchor?: { x: number; y: number },
    ) {
        // 상태 변경과 점수 반영을 서버 RPC 가 한 번에 처리한다
        let rpcError: unknown = null;
        const result = await rpcSetTaskStatus(id, status, task.member).catch(
            (err) => {
                rpcError = err;
                return null;
            },
        );
        if (!result) {
            showToastMsg(statusChangeErrorMessage(rpcError));
            return;
        }
        if (result.scored && result.sign > 0) {
            if (anchor) {
                pushExpPopup(
                    result.amount,
                    anchor.x,
                    anchor.y,
                    task.priority === "긴급" ? "urgent" : "complete",
                );
            }
            if (result.levelUp && result.newLv) {
                setLevelUpInfo({
                    show: true,
                    level: result.newLv.level,
                    levelName: result.newLv.name,
                });
            }
        }
        if (task.show_on_team_calendar) {
            void syncTaskToTeamCalendar(id).catch((err) => {
                showToastMsg(err instanceof Error ? err.message : "팀 캘린더 동기화 실패");
            });
        }
        loadData();
    }

    function toggleEditIsPlan() {
        setEditForm((f) => ({ ...f, is_plan: !f.is_plan }));
    }

    async function syncTaskToTeamCalendar(taskId: number) {
        const res = await fetch(`/api/agents/team-calendar/tasks/${taskId}`, {
            method: "POST",
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
            throw new Error(json.message || "팀 캘린더 동기화 실패");
        }
        return json;
    }

    async function deleteTaskFromTeamCalendar(taskId: number) {
        const res = await fetch(`/api/agents/team-calendar/tasks/${taskId}`, {
            method: "DELETE",
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
            throw new Error(json.message || "팀 캘린더 일정 삭제 실패");
        }
        return json;
    }

    /** 팀 캘린더 정리 -> 업무 삭제. 취소/실패 시 false 를 반환한다. */
    async function deleteMyTask(id: number): Promise<boolean> {
        if (!confirm("삭제할까요?")) return false;
        try {
            await deleteTaskFromTeamCalendar(id);
        } catch (err) {
            if (
                !confirm(
                    `${err instanceof Error ? err.message : "팀 캘린더 일정 삭제 실패"}\n그래도 업무를 삭제할까요?`,
                )
            ) {
                return false;
            }
        }
        const { data, error } = await supabase.from("tasks").delete().eq("id", id).eq("team_id", teamId).select("id");
        if (error || !data?.length) {
            showToastMsg("업무 삭제 중 오류가 발생했어요");
            return false;
        }
        loadData();
        return true;
    }

    function openEditTask(task: Task) {
        setEditTask(task);
        setEditForm({
            type: task.type || "",
            proj: task.proj || "",
            contentItems: getContentItems(task),
            priority: task.priority || "",
            issue: task.issue || "",
            status: task.status || "대기",
            is_plan: task.is_plan ?? false,
            is_starred: task.is_starred ?? false,
        });
        if (task.start_date || task.end_date) {
            setEditDateRange({
                from: task.start_date
                    ? new Date(`${task.start_date}T00:00:00`)
                    : undefined,
                to: task.end_date
                    ? new Date(`${task.end_date}T00:00:00`)
                    : undefined,
            });
        } else {
            setEditDateRange(undefined);
        }
        setEditProjTab("mine");
        setShowEditDatePicker(false);
        setShowEditTask(true);
    }

    async function saveEditTask() {
        if (!editTask) return;
        const selectedProjectId = findProjectId(projects, editForm.proj);
        if (selectedProjectId === null) {
            showToastMsg("현재 팀의 프로젝트를 다시 선택해주세요");
            return;
        }
        if (!editDateRange?.from && !editDateRange?.to) {
            alert("업무 캘린더 등록을 위해 기간 또는 마감일을 선택해주세요");
            return;
        }
        const ciPayload = contentItemsPayload(editForm.contentItems);
        const { data: updatedRows, error } = await supabase
            .from("tasks")
            .update({
                type: editForm.type,
                proj: editForm.proj,
                project_id: selectedProjectId,
                ...ciPayload,
                priority: editForm.priority || null,
                start_date: editDateRange?.from
                    ? toLocalYmd(editDateRange.from)
                    : null,
                end_date: editDateRange?.to
                    ? toLocalYmd(editDateRange.to)
                    : editDateRange?.from
                      ? toLocalYmd(editDateRange.from)
                      : null,
                issue: editForm.issue || null,
                is_plan: editForm.is_plan ?? false,
                is_starred: editForm.is_starred ?? false,
                show_on_team_calendar: true,
            })
            .eq("id", editTask.id)
            .eq("team_id", teamId)
            .select("id");
        // 0행 갱신(권한 없음·이미 삭제됨)도 실패로 처리한다
        if (error || !updatedRows?.length) {
            showToastMsg("업무 저장에 실패했어요");
            return;
        }
        // 상태는 점수 반영을 위해 RPC 로만 바꾼다 (DB 가 직접 변경을 막는다)
        if (editForm.status && editForm.status !== editTask.status) {
            await updateTaskStatus(editTask.id, editForm.status, editTask);
        }
        void syncTaskToTeamCalendar(editTask.id).catch((err) => {
            showToastMsg(
                err instanceof Error
                    ? err.message
                    : "팀 캘린더 동기화 실패",
            );
        });
        setShowEditTask(false);
        setEditTask(null);
        setEditForm({ ...EMPTY_EDIT_TASK });
        setEditDateRange(undefined);
        setShowEditDatePicker(false);
        loadData();
    }

    const lv = player ? calcLevel(player.exp) : LEVELS[0];
    const next = player ? getNextLevel(player.exp) : null;
    const pct = player ? expBar(player.exp) : 0;
    const today = toSeoulYmd();
    const attended = player?.attend_last === today;
    const barColor =
        BAR_COLORS[Math.min((lv.level || 1) - 1, BAR_COLORS.length - 1)];

    const stats = {
        exp: player?.month_exp || 0,
    };

    const guestTeamSummary = members.map((name) => {
        const memberTasks = guestTeamTasks.filter((t) => t.member === name);
        const doingCount = memberTasks.filter(
            (t) => t.status !== "완료",
        ).length;
        const doneCount = memberTasks.filter((t) => t.status === "완료").length;
        const hasStarred = memberTasks.some(
            (t) => t.status !== "완료" && t.is_starred,
        );
        return { name, doingCount, doneCount, hasStarred };
    });

    const guestUrgentTasks = guestTeamTasks
        .filter((t) => {
            if (t.status === "완료") return false;
            const d = getDiff(t.end_date);
            return d !== null && d <= 7;
        })
        .sort(
            (a, b) => (getDiff(a.end_date) ?? 99) - (getDiff(b.end_date) ?? 99),
        );

    const activeMyTasks = myTasks.filter((t) => t.status !== "완료");

    return (
        <AuthGuard>
                <div className="min-h-screen bg-[#f7f6f3]">
                    <Header
                        title={`${teams.find((team) => team.id === teamId)?.name ?? teamId} 업무`}
                    />

                    <div className="max-w-2xl lg:max-w-none mx-auto px-4 pt-3 pb-24 lg:pb-6">
                        {!isGuest && gamificationOn && (
                            <SeasonBanner teamId={teamId} currentMember={member} />
                        )}

                        {isHomeError && !homeData ? (
                            // 조회 실패를 빈 화면("업무가 없어요")으로 오해하지 않도록 오류와 재시도를 보여준다
                            <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-8 text-center">
                                <p className="text-sm font-medium text-red-700">
                                    홈 데이터를 불러오지 못했어요
                                </p>
                                <button
                                    type="button"
                                    onClick={() => void refetchHome()}
                                    disabled={isHomeFetching}
                                    className="mt-3 rounded-lg border border-red-300 bg-white px-4 py-2 text-xs font-bold text-red-600 transition-colors hover:bg-red-100 disabled:opacity-50"
                                >
                                    {isHomeFetching ? "다시 불러오는 중..." : "다시 시도"}
                                </button>
                            </div>
                        ) : isGuest ? (
                            <>
                                {/* 프로필 카드 (게스트) */}
                                <div className="rounded-2xl border border-stone-200 bg-gradient-to-br from-white to-amber-50/40 p-4 mb-3 shadow-sm">
                                    <div className="flex items-center gap-3 mb-3">
                                        <div className="w-10 h-10 rounded-full bg-stone-100 flex items-center justify-center text-xl">
                                            👤
                                        </div>
                                        <div className="flex-1">
                                            <div className="flex items-center gap-2">
                                                <span className="text-sm font-bold text-stone-900">
                                                    {member}
                                                </span>
                                                <span className="text-xs px-2 py-0.5 bg-stone-200 text-stone-600 rounded-full font-medium">
                                                    게스트
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                                <div className="bg-white rounded-xl border border-stone-200 px-4 py-3 mb-3">
                                    <p className="text-sm text-stone-500">
                                        게스트 계정으로 로그인되어 업무 현황을 확인할 수 있어요.
                                    </p>
                                </div>
                                {tasksOn && (
                                <>
                                <div className="mb-3">
                                    <div className="flex justify-between items-center mb-2">
                                        <span className="text-xs font-bold text-stone-500 uppercase tracking-wide">
                                            팀원별 업무 현황
                                        </span>
                                    </div>
                                    <div className="bg-white rounded-xl border border-stone-200 overflow-hidden">
                                        {guestTeamSummary.map((row, i) => (
                                            <div
                                                key={row.name}
                                                className={`px-4 py-3 ${i < guestTeamSummary.length - 1 ? "border-b border-stone-100" : ""}`}
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <div className="flex items-center gap-2">
                                                        <Avatar
                                                            name={row.name}
                                                            size={28}
                                                        />
                                                        <span className="text-sm font-medium text-stone-800">
                                                            {row.name}
                                                        </span>
                                                        {row.hasStarred && (
                                                            <span
                                                                className="text-xs"
                                                                title="핵심 프로젝트 있음"
                                                            >
                                                                ⭐
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="text-xs text-stone-500">
                                                        진행중 {row.doingCount}
                                                        건 / 완료{" "}
                                                        {row.doneCount}건
                                                    </div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                                <div className="mb-3">
                                    <div className="flex justify-between items-center mb-2">
                                        <span className="text-xs font-bold text-stone-500 uppercase tracking-wide">
                                            마감 임박 업무
                                        </span>
                                        <span className="text-xs text-red-500 font-medium">
                                            {guestUrgentTasks.length}건
                                        </span>
                                    </div>
                                    {guestUrgentTasks.length === 0 ? (
                                        <div className="bg-white rounded-xl border border-stone-200 py-10 text-center">
                                            <p className="text-stone-400 text-sm">
                                                마감 임박 업무가 없어요
                                            </p>
                                        </div>
                                    ) : (
                                        <div className="bg-white rounded-xl border border-stone-200 overflow-hidden">
                                            {guestUrgentTasks.map((t, i) => {
                                                const diff = getDiff(
                                                    t.end_date,
                                                );
                                                return (
                                                    <div
                                                        key={t.id}
                                                        className={`flex items-center gap-3 px-4 py-3 ${i < guestUrgentTasks.length - 1 ? "border-b border-stone-100" : ""}`}
                                                    >
                                                        <Avatar
                                                            name={t.member}
                                                            size={24}
                                                        />
                                                        <div className="flex-1 min-w-0">
                                                            <p className="text-sm font-medium text-stone-800 truncate">
                                                                {t.proj}
                                                            </p>
                                                            <p className="text-xs text-stone-400">
                                                                {t.member}
                                                            </p>
                                                        </div>
                                                        <span className="text-xs text-red-500 font-medium shrink-0">
                                                            D
                                                            {diff !== null &&
                                                            diff < 0
                                                                ? `+${Math.abs(diff)}`
                                                                : `-${diff}`}
                                                        </span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                                </>
                                )}
                            </>
                        ) : (
                            <div className="lg:flex lg:gap-4 lg:items-start">
                              {/* 왼쪽: 프로필 + 활동 기록 + 퀘스트 */}
                              <div className="lg:flex-1 lg:min-w-0">
                                {/* 프로필 카드 */}
                                <div className="rounded-2xl border border-stone-200 bg-gradient-to-br from-white to-amber-50/40 p-4 mb-3 shadow-sm">
                                    <div className="flex items-center gap-3 mb-3">
                                        <Avatar name={member} size={40} />
                                        <div className="flex-1">
                                            <div className="flex items-center gap-2">
                                                <span className="text-sm font-bold text-stone-900">
                                                    {member}
                                                </span>
                                                {player && gamificationOn ? (
                                                    <span className="text-xs px-2 py-0.5 bg-amber-100 text-amber-700 rounded-full font-medium">
                                                        {lv.name}
                                                    </span>
                                                ) : null}
                                            </div>
                                            {gamificationOn && canWrite && (
                                            <button
                                                onClick={(e) =>
                                                    void handleAttend(e)
                                                }
                                                disabled={!player || attended || isAttending}
                                                title={!player ? "이 팀은 출석 체크를 지원하지 않습니다." : undefined}
                                                className={`text-xs mt-1 px-2 py-0.5 rounded-full font-medium transition-all
                    ${attended ? "bg-green-100 text-green-700" : !player ? "bg-stone-200 text-stone-400 cursor-not-allowed" : "bg-amber-500 text-white"}`}
                                            >
                                                {attended
                                                    ? "출석 완료"
                                                    : isAttending
                                                      ? "처리 중..."
                                                      : "출석 체크"}
                                            </button>
                                            )}
                                        </div>
                                        {gamificationOn && (
                                        <div className="text-right text-xs text-stone-400">
                                            <div>
                                                {player?.attend_streak || 0}일
                                                연속
                                            </div>
                                            <div>
                                                이번달 {stats.exp.toLocaleString()}{" "}
                                                EXP
                                            </div>
                                        </div>
                                        )}
                                    </div>
                                    {player && gamificationOn && (
                                        <div>
                                            <div className="flex justify-between text-xs text-stone-400 mb-1">
                                                <span>
                                                    {player.exp.toLocaleString()}{" "}
                                                    EXP
                                                </span>
                                                <span>
                                                    다음 레벨까지{" "}
                                                    {next
                                                        ? (
                                                              next.exp - player.exp
                                                          ).toLocaleString()
                                                        : 0}{" "}
                                                    EXP
                                                </span>
                                            </div>
                                            <div className="h-2 bg-stone-100 rounded-full overflow-hidden">
                                                <div
                                                    className="h-full rounded-full transition-all duration-500"
                                                    style={{
                                                        width: `${pct}%`,
                                                        background: barColor,
                                                    }}
                                                />
                                            </div>
                                        </div>
                                    )}
                                    {!player && !authLoading && gamificationOn && (
                                        <p className="text-xs text-stone-400 mt-1">
                                            이 팀은 퀘스트·출석·레벨 기능이 아직 설정되지 않았습니다.
                                        </p>
                                    )}
                                </div>

                                {player && gamificationOn && (
                                    <div className="mb-3 w-full min-w-0 bg-white rounded-xl border border-stone-200 p-4">
                                        <p className="text-xs font-bold text-stone-400 uppercase tracking-wide mb-3">
                                            활동 기록
                                        </p>
                                        <AttendanceHeatmap member={member!} />
                                    </div>
                                )}
                              </div>
                              {/* 오른쪽: 내 업무 — 업무 모듈이 꺼진 팀은 숨긴다 */}
                              {tasksOn && (
                              <div className="lg:flex-1 lg:min-w-0">
                                {/* 내 업무 */}
                                <div className="mb-3">
                                    <div className="flex justify-between items-center mb-2">
                                        <span className="text-xs font-bold text-stone-500 uppercase tracking-wide">
                                            내 업무
                                        </span>
                                        <span className="text-xs text-stone-400">
                                            {activeMyTasks.length}건
                                        </span>
                                    </div>
                                    {activeMyTasks.length === 0 ? (
                                        <div className="bg-white rounded-xl border border-stone-200 py-10 text-center">
                                            <p className="text-stone-400 text-sm">
                                                진행 중인 업무가 없어요
                                            </p>
                                        </div>
                                    ) : (
                                        <div className="overflow-hidden rounded-xl border border-stone-200 bg-white">
                                            {activeMyTasks.map((t, i) => (
                                                <HomeMyTaskRow
                                                    key={t.id}
                                                    task={t}
                                                    showBorderBottom={
                                                        i <
                                                        activeMyTasks.length - 1
                                                    }
                                                    onStatusChange={
                                                        updateTaskStatus
                                                    }
                                                    onEdit={
                                                        canWrite
                                                            ? openEditTask
                                                            : undefined
                                                    }
                                                    onDelete={deleteMyTask}
                                                    onCompleting={
                                                        handleTaskCompleting
                                                    }
                                                    readOnly={!canWrite}
                                                />
                                            ))}
                                        </div>
                                    )}
                                </div>
                              </div>
                              )}
                            </div>
                        )}

                    </div>

                    {/* 내 업무 수정 모달 */}
                    {showEditTask && editTask && canWrite && (
                        <div
                            className="fixed inset-0 z-50 flex items-end justify-center bg-black/40"
                            style={{ marginBottom: `var(--nav-height)` }}
                            onClick={() => {
                                setShowEditTask(false);
                                setEditTask(null);
                                setEditForm({ ...EMPTY_EDIT_TASK });
                                setEditDateRange(undefined);
                                setShowEditDatePicker(false);
                            }}
                        >
                            <div
                                className="max-h-[calc(100dvh-var(--nav-height,0px)-1rem)] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white p-5"
                                onClick={(e) => e.stopPropagation()}
                            >
                                <div className="mb-5 flex items-center justify-between">
                                    <h2 className="text-base font-bold">
                                        업무 수정
                                    </h2>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setShowEditTask(false);
                                            setEditTask(null);
                                            setEditForm({ ...EMPTY_EDIT_TASK });
                                            setEditDateRange(undefined);
                                            setShowEditDatePicker(false);
                                        }}
                                        className="text-2xl leading-none text-stone-400"
                                    >
                                        ×
                                    </button>
                                </div>
                                <div className="space-y-4">
                                    <div>
                                        <label className="mb-1.5 block text-xs font-medium text-stone-500">
                                            상태
                                        </label>
                                        <Select
                                            options={[
                                                "대기",
                                                "시작 전",
                                                "진행중",
                                                "지연/보류",
                                                "완료",
                                            ].map((s) => ({
                                                value: s,
                                                label: s,
                                            }))}
                                            value={
                                                editForm.status
                                                    ? {
                                                          value: editForm.status,
                                                          label: editForm.status,
                                                      }
                                                    : null
                                            }
                                            onChange={(opt) =>
                                                setEditForm({
                                                    ...editForm,
                                                    status: opt?.value ?? "",
                                                })
                                            }
                                            isSearchable={false}
                                            isClearable={false}
                                            styles={modalFormSelectStyles}
                                            menuPortalTarget={
                                                typeof document !== "undefined"
                                                    ? document.body
                                                    : null
                                            }
                                        />
                                    </div>
                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <label className="mb-1.5 block text-xs font-medium text-stone-500">
                                                구분
                                            </label>
                                            <Select
                                                options={[
                                                    "프로젝트",
                                                    "유지보수",
                                                    "고도화",
                                                    "접근성",
                                                    "업무지원",
                                                ].map((t) => ({
                                                    value: t,
                                                    label: t,
                                                }))}
                                                value={
                                                    editForm.type
                                                        ? {
                                                              value: editForm.type,
                                                              label: editForm.type,
                                                          }
                                                        : null
                                                }
                                                onChange={(opt) =>
                                                    setEditForm({
                                                        ...editForm,
                                                        type: opt?.value ?? "",
                                                    })
                                                }
                                                placeholder="선택"
                                                isSearchable={false}
                                                isClearable={false}
                                                styles={modalFormSelectStyles}
                                                menuPortalTarget={
                                                    typeof document !==
                                                    "undefined"
                                                        ? document.body
                                                        : null
                                                }
                                            />
                                        </div>
                                        <div>
                                            <label className="mb-1.5 block text-xs font-medium text-stone-500">
                                                우선순위
                                            </label>
                                            <Select
                                                options={[
                                                    "긴급",
                                                    "높음",
                                                    "보통",
                                                    "낮음",
                                                ].map((p) => ({
                                                    value: p,
                                                    label: p,
                                                }))}
                                                value={
                                                    editForm.priority
                                                        ? {
                                                              value: editForm.priority,
                                                              label: editForm.priority,
                                                          }
                                                        : null
                                                }
                                                onChange={(opt) =>
                                                    setEditForm({
                                                        ...editForm,
                                                        priority:
                                                            opt?.value ?? "",
                                                    })
                                                }
                                                placeholder="선택"
                                                isSearchable={false}
                                                isClearable={false}
                                                styles={modalFormSelectStyles}
                                                menuPortalTarget={
                                                    typeof document !==
                                                    "undefined"
                                                        ? document.body
                                                        : null
                                                }
                                            />
                                        </div>
                                    </div>
                                    <div className="flex items-center justify-between py-1">
                                        <div>
                                            <p className="text-sm font-medium text-stone-700">
                                                이번주 리포트 포함
                                            </p>
                                            <p className="mt-0.5 text-xs text-stone-400">
                                                주간 리포트에 이 업무를 포함합니다.
                                            </p>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={toggleEditIsPlan}
                                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors
                      ${editForm.is_plan ? "bg-amber-500" : "bg-stone-200"}`}
                                        >
                                            <span
                                                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform
                        ${editForm.is_plan ? "translate-x-6" : "translate-x-1"}`}
                                            />
                                        </button>
                                    </div>
                                    <div className="flex items-center justify-between py-1">
                                        <div>
                                            <p className="text-sm font-medium text-stone-700">
                                                중요 프로젝트
                                            </p>
                                            <p className="mt-0.5 text-xs text-stone-400">
                                                주간 브리핑 목록에서 강조 표시
                                            </p>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setEditForm((f) => ({
                                                    ...f,
                                                    is_starred: !f.is_starred,
                                                }))
                                            }
                                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors
                      ${editForm.is_starred ? "bg-amber-500" : "bg-stone-200"}`}
                                        >
                                            <span
                                                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform
                        ${editForm.is_starred ? "translate-x-6" : "translate-x-1"}`}
                                            />
                                        </button>
                                    </div>
                                    <div>
                                        <label className="mb-1.5 block text-xs font-medium text-stone-500">
                                            프로젝트{" "}
                                            <span className="text-red-500">*</span>
                                        </label>
                                        <div className="mb-2 flex rounded-lg bg-stone-100 p-0.5">
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setEditProjTab("mine")
                                                }
                                                className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-all
                        ${
                            editProjTab === "mine"
                                ? "bg-white text-stone-800 shadow-sm"
                                : "text-stone-400"
                        }`}
                                            >
                                                내 프로젝트
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setEditProjTab("all")
                                                }
                                                className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-all
                        ${
                            editProjTab === "all"
                                ? "bg-white text-stone-800 shadow-sm"
                                : "text-stone-400"
                        }`}
                                            >
                                                전체
                                            </button>
                                        </div>
                                        <Select
                                            options={editProjOptions}
                                            value={
                                                editForm.proj
                                                    ? {
                                                          value: editForm.proj,
                                                          label: editForm.proj,
                                                      }
                                                    : null
                                            }
                                            onChange={(opt) =>
                                                setEditForm({
                                                    ...editForm,
                                                    proj: opt?.value ?? "",
                                                })
                                            }
                                            placeholder="프로젝트 선택"
                                            isSearchable
                                            styles={projectSearchSelectStyles}
                                            menuPortalTarget={
                                                typeof document !== "undefined"
                                                    ? document.body
                                                    : null
                                            }
                                            noOptionsMessage={() =>
                                                "검색 결과가 없어요"
                                            }
                                        />
                                    </div>
                                    <TaskContentInputs
                                        items={editForm.contentItems}
                                        onChange={(contentItems) => {
                                            // 작업 기간이 바뀌면 업무 기간을 그 범위로 채운다 (직접 수정 가능)
                                            const period = taskPeriodFromWorkRange(editForm.contentItems, contentItems);
                                            if (period) setEditDateRange(period);
                                            setEditForm({
                                                ...editForm,
                                                contentItems,
                                            });
                                        }}
                                    />
                                    <div className="relative z-20">
                                        <label className="mb-1.5 block text-xs font-medium text-stone-500">
                                            기간
                                        </label>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setShowEditDatePicker((o) => !o)
                                            }
                                            className={`w-full rounded-lg border border-stone-200 bg-white px-3 py-2.5 text-left text-sm shadow-sm transition-colors
                      ${showEditDatePicker ? "border-amber-300 ring-2 ring-amber-200" : "hover:border-stone-300"}`}
                                        >
                                            <span
                                                className={
                                                    editPeriodLabel.placeholder
                                                        ? "text-stone-400"
                                                        : "text-stone-800"
                                                }
                                            >
                                                {editPeriodLabel.text}
                                            </span>
                                        </button>
                                        {showEditDatePicker &&
                                            typeof document !== "undefined" &&
                                            createPortal(
                                                <div
                                                    className="fixed inset-0 z-[200] bg-black/30"
                                                    onClick={() =>
                                                        setShowEditDatePicker(
                                                            false,
                                                        )
                                                    }
                                                    role="presentation"
                                                >
                                                    <div
                                                        className="absolute left-1/2 w-[min(calc(100vw-2rem),36rem)] -translate-x-1/2 rounded-xl border border-stone-200 bg-white p-3 shadow-2xl"
                                                        style={{
                                                            bottom:
                                                                "max(5.5rem, calc(var(--nav-height, 0px) + 3.5rem))",
                                                        }}
                                                        onClick={(e) =>
                                                            e.stopPropagation()
                                                        }
                                                    >
                                                        <div className="flex justify-center overflow-x-auto">
                                                            <DayPicker
                                                                mode="range"
                                                                selected={
                                                                    editDateRange
                                                                }
                                                                onSelect={
                                                                    setEditDateRange
                                                                }
                                                                locale={ko}
                                                                hideNavigation
                                                                components={{
                                                                    MonthCaption:
                                                                        DatePickerCaption,
                                                                }}
                                                            />
                                                        </div>
                                                        <div className="mt-3 flex gap-2">
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    setEditDateRange(
                                                                        undefined,
                                                                    )
                                                                }
                                                                className="flex-1 rounded-lg border border-stone-200 py-2 text-xs font-medium text-stone-600 hover:bg-stone-50"
                                                            >
                                                                초기화
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    setShowEditDatePicker(
                                                                        false,
                                                                    )
                                                                }
                                                                className="flex-1 rounded-lg bg-amber-500 py-2 text-xs font-bold text-white hover:bg-amber-600"
                                                            >
                                                                적용
                                                            </button>
                                                        </div>
                                                    </div>
                                                </div>,
                                                document.body,
                                            )}
                                    </div>
                                    <div className="grid grid-cols-2 gap-2">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (!editTask) return;
                                                const targetId = editTask.id;
                                                void (async () => {
                                                    if (!(await deleteMyTask(targetId))) return;
                                                    setShowEditTask(false);
                                                    setEditTask(null);
                                                })();
                                            }}
                                            className="rounded-xl border border-red-300 bg-white py-3.5 text-sm font-bold text-red-500 hover:bg-red-50 transition-colors"
                                        >
                                            삭제하기
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => void saveEditTask()}
                                            className="rounded-xl bg-stone-800 py-3.5 text-sm font-bold text-white hover:bg-stone-900 transition-colors"
                                        >
                                            저장하기
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {levelUpInfo.show && (
                        <LevelUpOverlay
                            show
                            level={levelUpInfo.level}
                            levelName={levelUpInfo.levelName}
                            onClose={closeLevelUp}
                        />
                    )}
                    {mvpInfo?.show && (
                        <MvpOverlay
                            show={mvpInfo.show}
                            mvpName={mvpInfo.name}
                            weekExp={mvpInfo.weekExp}
                            taskCount={mvpInfo.taskCount}
                            onClose={() => {
                                try {
                                    localStorage.setItem(
                                        `mvp_popup_dismissed_week_${teamId}`,
                                        seoulWeekStartYmd(),
                                    );
                                } catch {
                                    /* ignore */
                                }
                                setMvpInfo(null);
                            }}
                        />
                    )}
                    {expPopups.map((p) => (
                        <ExpPopup
                            key={p.id}
                            amount={p.amount}
                            x={p.x}
                            y={p.y}
                            type={p.type}
                            onDone={() => removeExpPopup(p.id)}
                        />
                    ))}

                    {/* 토스트 */}
                    {toast && (
                        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 bg-stone-800 text-white text-sm px-5 py-2.5 rounded-full shadow-lg z-50 whitespace-nowrap">
                            {toast}
                        </div>
                    )}

                </div>
        </AuthGuard>
    );
}
