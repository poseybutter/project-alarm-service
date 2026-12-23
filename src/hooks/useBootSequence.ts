import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    bootStateAt,
    bootStateKey,
    compileTimeline,
    type BootState,
    type BootTimelineDef,
} from "@/shared/utils/bootSequence";
import { readFlag, writeFlag, type StorageKey } from "@/shared/utils/browserStorage";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function prefersReducedMotion() {
    return typeof window !== "undefined" && window.matchMedia?.(REDUCED_MOTION).matches === true;
}

/**
 * 부팅 연출에 시간을 공급한다 (계산은 bootSequence 순수 함수).
 * 처음부터 끝난 상태로 시작: `skip` 이 true, 움직임 줄이기 설정, `persistKey` 로 본 기록이 있을 때.
 * 끝나거나 건너뛰면 `persistKey` 에 기록한다. 상태가 바뀔 때만 다시 그린다.
 *
 * 브라우저에서만 그려지는 화면에서 쓴다 (첫 상태를 저장소·미디어 쿼리로 정하므로).
 */
export function useBootSequence(
    timelineDef: BootTimelineDef,
    { skip = false, persistKey }: { skip?: boolean; persistKey?: StorageKey } = {},
) {
    const timeline = useMemo(() => compileTimeline(timelineDef), [timelineDef]);
    const [finished, setFinished] = useState(
        () => skip || prefersReducedMotion() || (persistKey ? readFlag(persistKey) : false),
    );
    const finalState = useMemo(() => bootStateAt(timeline, Infinity), [timeline]);
    const [state, setState] = useState<BootState>(() => bootStateAt(timeline, 0));
    const keyRef = useRef(bootStateKey(state));

    const finish = useCallback(() => {
        setFinished(true);
        if (persistKey) writeFlag(persistKey);
    }, [persistKey]);

    useEffect(() => {
        if (finished) return;
        let frame = 0;
        let start: number | null = null;
        const tick = (now: number) => {
            start ??= now;
            const next = bootStateAt(timeline, now - start);
            const key = bootStateKey(next);
            if (key !== keyRef.current) {
                keyRef.current = key;
                setState(next);
            }
            if (next.done) {
                finish();
                return;
            }
            frame = window.requestAnimationFrame(tick);
        };
        frame = window.requestAnimationFrame(tick);
        return () => window.cancelAnimationFrame(frame);
    }, [finished, timeline, finish]);

    // 끝난 뒤에는 타임라인이 바뀌어도 끝난 상태를 계산해 보여 준다
    return { steps: finished ? finalState.steps : state.steps, done: finished, skip: finish };
}
