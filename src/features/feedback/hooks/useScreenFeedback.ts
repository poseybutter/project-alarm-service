import { useCallback, useMemo, useRef, useState } from "react";
import { rankName } from "@/features/gamification/content/ranks";
import type { ConfirmRequest, ExpGainKind, ScoreEffect, ScreenCelebration, ScreenPoint } from "../model/screenFeedback";

const EMPTY_CELEBRATION: ScreenCelebration = { levelUp: null, expGains: [] };

/**
 * 화면 상호작용 상태 — 연출(EXP·랭크업), 확인 창, 토스트.
 * 실제 연결과 견본 연결이 같은 규칙을 쓰도록 분리했다. 데이터 조회·쓰기는 모른다.
 */
export function useScreenFeedback() {
    const [celebration, setCelebration] = useState<ScreenCelebration>(EMPTY_CELEBRATION);
    const [toast, setToast] = useState<string | null>(null);
    const [question, setQuestion] = useState<ConfirmRequest | null>(null);
    const [notices, setNotices] = useState<readonly ConfirmRequest[]>([]);
    // 알림이 먼저 — 확인 창이 알림을 밀어내지 않는다
    const confirm = notices[0] ?? question;
    const showingNotice = notices.length > 0;
    const resolverRef = useRef<((confirmed: boolean) => void) | null>(null);
    const seqRef = useRef(0);

    /**
     * 확인 창을 띄우고 답을 기다린다. 이미 떠 있던 질문은 취소로 끝낸다.
     * 알림(notice)은 답이 필요 없어 따로 쌓고, 확인을 누를 때까지 사라지지 않는다.
     */
    const requestConfirm = useCallback((request: ConfirmRequest) => {
        if (request.notice) {
            setNotices((list) => [...list, request]);
            return Promise.resolve(true);
        }
        return new Promise<boolean>((resolve) => {
            resolverRef.current?.(false);
            resolverRef.current = resolve;
            setQuestion(request);
        });
    }, []);

    const resolveConfirm = useCallback(
        (confirmed: boolean) => {
            if (showingNotice) {
                setNotices((list) => list.slice(1));
                return;
            }
            const resolve = resolverRef.current;
            resolverRef.current = null;
            setQuestion(null);
            resolve?.(confirmed);
        },
        [showingNotice],
    );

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

    const handlers = useMemo(
        () => ({
            dismissLevelUp: () => setCelebration((c) => ({ ...c, levelUp: null })),
            expGainDone: (id: string) => setCelebration((c) => ({ ...c, expGains: c.expGains.filter((g) => g.id !== id) })),
            showToast: (message: string) => setToast(message),
            dismissToast: () => setToast(null),
        }),
        [],
    );

    return { celebration, toast, confirm, requestConfirm, resolveConfirm, celebrateScore, ...handlers };
}
