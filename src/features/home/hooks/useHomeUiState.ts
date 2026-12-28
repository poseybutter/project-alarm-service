import { useCallback, useMemo, useState } from "react";
import { useScreenFeedback } from "@/features/feedback/hooks/useScreenFeedback";
import type { HomeCelebration } from "../model/homePort";

/**
 * 홈 화면 상호작용 상태 — 공통 상태(useScreenFeedback)에 홈에만 있는 MVP 연출을 더한다.
 * 실제 연결과 견본 연결이 같은 규칙을 쓰도록 분리했다. 데이터 조회·쓰기는 모른다.
 */
export function useHomeUiState() {
    const feedback = useScreenFeedback();
    const [mvp, setMvp] = useState<HomeCelebration["mvp"]>(null);

    const showMvp = useCallback((next: NonNullable<HomeCelebration["mvp"]>) => setMvp(next), []);
    const dismissMvp = useCallback(() => setMvp(null), []);
    const celebration = useMemo<HomeCelebration>(() => ({ ...feedback.celebration, mvp }), [feedback.celebration, mvp]);

    return { ...feedback, celebration, showMvp, dismissMvp };
}
