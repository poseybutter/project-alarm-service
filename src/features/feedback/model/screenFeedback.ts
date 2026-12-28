/** 화면 상호작용 계약 — 연출(EXP·랭크업), 확인 창, 토스트. 홈·업무 화면이 함께 쓴다 */

export type ScreenPoint = { x: number; y: number };

/** 기존 ExpPopup 의 종류와 같다 */
export type ExpGainKind = "attend" | "complete" | "urgent" | "quest";

export type ScreenCelebration = {
    levelUp: { level: number; rank: string } | null;
    expGains: { id: string; amount: number; at: ScreenPoint; kind: ExpGainKind }[];
};

/** 화면이 띄우는 확인 창 */
export type ConfirmRequest = {
    title: string;
    body: string;
    confirmLabel: string;
    danger: boolean;
    /** 취소 없이 확인만 있는 알림 */
    notice?: boolean;
};

/** 점수 결과에서 화면 연출에 필요한 부분 (출석·상태 변경 RPC 공통) */
export type ScoreEffect = { amount: number; levelUp: boolean; newLevel: number | null };
