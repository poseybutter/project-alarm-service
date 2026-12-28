import type { ConfirmRequest, ScreenCelebration, ScreenPoint } from "@/features/feedback/model/screenFeedback";
import type { ShellStatus } from "@/features/shell/model/shellModel";
import type { Task } from "@/shared/types";

/**
 * 업무 목록 화면 계약 — 화면(TasksScreen)은 이것만 받는다.
 * 실제 연결(useTasksController)과 견본 연결(useTasksFixture)이 같은 모양을 돌려준다.
 */
export type TasksController = {
    status: "loading" | "error" | "ready";
    /** 처음 조회 실패, 또는 목록을 보여 둔 채 다시 불러오기 실패 */
    error: string | null;
    today: string;
    /** 완료를 뺀 팀 업무 */
    tasks: readonly Task[];
    /** 담당자 묶음 순서 */
    members: readonly string[];
    /** 담당자 필터에 나오는 사람 (업무를 맡는 팀원) */
    filterMembers: readonly string[];
    canWrite: boolean;
    /** 그 담당자의 업무를 고칠 수 있는지 */
    canEdit(member: string): boolean;
    editingTask: Task | null;
    adding: boolean;
    celebration: ScreenCelebration;
    confirm: ConfirmRequest | null;
    toast: string | null;
    team: { teams: readonly { id: string; name: string }[]; currentTeamId: string | null; name: string; switching: boolean; error: string | null };
    /** 좁은 화면 위쪽 상태 바. 게임 기능이 꺼졌으면 null */
    shellStatus: ShellStatus | null;
    actions: {
        retry(): void;
        switchTeam(teamId: string): void;
        openAdd(): void;
        closeAdd(): void;
        changeTaskStatus(taskId: number, status: string, at?: ScreenPoint): void;
        openTaskEditor(taskId: number): void;
        closeTaskEditor(): void;
        taskSaved(outcome: { warnings: readonly string[]; levelUp: boolean; newLevel: number | null }): void;
        deleteTask(taskId: number): Promise<boolean>;
        resolveConfirm(confirmed: boolean): void;
        dismissLevelUp(): void;
        expGainDone(id: string): void;
        dismissToast(): void;
    };
};
