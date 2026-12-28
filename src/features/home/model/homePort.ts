import type { Task } from "@/shared/types";
import type { HomeViewModel } from "./homeViewModel";

/**
 * 홈 화면 계약 — 화면(HomeScreen)은 이것만 받는다.
 * 실제 연결(useHomeController)과 견본 연결(useHomeFixture)이 같은 모양을 돌려준다.
 */

export type ScreenPoint = { x: number; y: number };

/** 기존 ExpPopup 의 종류와 같다 */
export type ExpGainKind = "attend" | "complete" | "urgent" | "quest";

export type HomeCelebration = {
    levelUp: { level: number; rank: string } | null;
    mvp: { name: string; weekExp: number; taskCount: number } | null;
    expGains: { id: string; amount: number; at: ScreenPoint; kind: ExpGainKind }[];
};

/** 화면이 띄우는 확인 창 — 답은 actions.resolveConfirm 으로 */
export type HomeConfirmRequest = { title: string; body: string; confirmLabel: string; danger: boolean };

/** 화면 제목의 팀 이름 자리 — 팀이 2개 이상이면 전환 선택 상자 */
export type HomeTeamSwitch = {
    teams: readonly { id: string; name: string }[];
    currentTeamId: string | null;
    switching: boolean;
    error: string | null;
};

export type HomeController = {
    status: "loading" | "error" | "ready";
    /** 오류 뒤 다시 불러오는 중 */
    retrying: boolean;
    view: HomeViewModel | null;
    attending: boolean;
    /** 수정 창에 넘길 원본 업무 */
    editingTask: Task | null;
    celebration: HomeCelebration;
    confirm: HomeConfirmRequest | null;
    toast: string | null;
    team: HomeTeamSwitch;
    actions: {
        retry(): void;
        switchTeam(teamId: string): void;
        attend(at: ScreenPoint): void;
        changeTaskStatus(taskId: number, status: string, at?: ScreenPoint): void;
        /** 일일 미션(퀘스트) 완료 */
        completeMission(questId: number, at: ScreenPoint): void;
        retryMissions(): void;
        openTaskEditor(taskId: number): void;
        closeTaskEditor(): void;
        /** 수정 창 저장 뒤 — 뒤따른 일 실패 안내와 랭크업을 알린다 */
        taskSaved(outcome: { warnings: readonly string[]; levelUp: boolean; newLevel: number | null }): void;
        /** 수정 창의 삭제 — 확인 창을 거친다. 지웠으면 true */
        deleteTask(taskId: number): Promise<boolean>;
        resolveConfirm(confirmed: boolean): void;
        dismissLevelUp(): void;
        dismissMvp(): void;
        expGainDone(id: string): void;
        dismissToast(): void;
    };
};
