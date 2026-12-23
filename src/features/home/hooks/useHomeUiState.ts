import { useCallback, useMemo, useRef, useState } from "react";
import { rankName } from "@/features/gamification/content/ranks";
import type { ExpGainKind, HomeCelebration, HomeConfirmRequest, ScreenPoint } from "../model/homePort";

/** 점수 결과에서 화면 연출에 필요한 부분 (출석·상태 변경 RPC 공통) */
export type ScoreEffect = { amount: number; levelUp: boolean; newLevel: number | null };

const EMPTY_CELEBRATION: HomeCelebration = { levelUp: null, mvp: null, expGains: [] };

/**
 * 홈 화면 상호작용 상태 — 연출(EXP·랭크업·MVP), 확인 창, 토스트.
 * 실제 연결과 견본 연결이 같은 규칙을 쓰도록 분리했다. 데이터 조회·쓰기는 모른다.
 */
export function useHomeUiState() {
    const [celebration, setCelebration] = useState<HomeCelebration>(EMPTY_CELEBRATION);
    const [toast, setToast] = useState<string | null>(null);
    const [confirm, setConfirm] = useState<HomeConfirmRequest | null>(null);
    const resolverRef = useRef<((confirmed: boolean) => void) | null>(null);
    const seqRef = useRef(0);

    /** 확인 창을 띄우고 답을 기다린다. 이미 떠 있던 요청은 취소로 끝낸다 */
    const requestConfirm = useCallback(
        (request: HomeConfirmRequest) =>
            new Promise<boolean>((resolve) => {
                resolverRef.current?.(false);
                resolverRef.current = resolve;
                setConfirm(request);
            }),
        [],
    );

    const resolveConfirm = useCallback((confirmed: boolean) => {
        const resolve = resolverRef.current;
        resolverRef.current = null;
        setConfirm(null);
        resolve?.(confirmed);
    }, []);

    const gainExp = useCallback((amount: number, at: ScreenPoint, kind: ExpGainKind) => {
        seqRef.current += 1;
        const id = `exp-${seqRef.current}`;
        setCelebration((c) => ({ ...c, expGains: [...c.expGains, { id, amount, at, kind }] }));
    }, []);

    /** 점수 결과 연출 — 얻은 EXP 는 at 이 있을 때만 띄운다 */
    const celebrateScore = useCallback(
        (effect: ScoreEffect, kind: ExpGainKind, at?: ScreenPoint) => {
            if (effect.amount > 0 && at) gainExp(effect.amount, at, kind);
            if (effect.levelUp && effect.newLevel) {
                const level = effect.newLevel;
                setCelebration((c) => ({ ...c, levelUp: { level, rank: rankName(level) } }));
            }
        },
        [gainExp],
    );

    const showMvp = useCallback((mvp: NonNullable<HomeCelebration["mvp"]>) => {
        setCelebration((c) => ({ ...c, mvp }));
    }, []);

    const handlers = useMemo(
        () => ({
            dismissLevelUp: () => setCelebration((c) => ({ ...c, levelUp: null })),
            dismissMvp: () => setCelebration((c) => ({ ...c, mvp: null })),
            expGainDone: (id: string) => setCelebration((c) => ({ ...c, expGains: c.expGains.filter((g) => g.id !== id) })),
            showToast: (message: string) => setToast(message),
            dismissToast: () => setToast(null),
        }),
        [],
    );

    return { celebration, toast, confirm, requestConfirm, resolveConfirm, celebrateScore, showMvp, ...handlers };
}
