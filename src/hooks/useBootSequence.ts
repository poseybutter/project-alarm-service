import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    bootStateAt,
    bootStateKey,
    compileTimeline,
    type BootState,
    type BootTimelineDef,
} from "@/shared/utils/bootSequence";
import { writeFlag, type StorageKey } from "@/shared/utils/browserStorage";
import { useMediaQuery, useStorageFlag } from "./useBrowserState";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

/**
 * 부팅 연출에 시간을 공급한다 (계산은 bootSequence 순수 함수).
 * 끝난 상태: `skip` 이 true, 움직임 줄이기 설정, `persistKey` 에 본 기록, 건너뛰기·완료.
 * 브라우저 값(설정·기록)은 hydration 뒤에 반영되므로 서버 렌더와 첫 렌더가 같다.
 * 끝나거나 건너뛰면 `persistKey` 에 기록한다. 상태가 바뀔 때만 다시 그린다.
 */
export function useBootSequence(
    timelineDef: BootTimelineDef,
    { skip = false, persistKey }: { skip?: boolean; persistKey?: StorageKey } = {},
) {
    const timeline = useMemo(() => compileTimeline(timelineDef), [timelineDef]);
    const reducedMotion = useMediaQuery(REDUCED_MOTION);
    const seen = useStorageFlag(persistKey);
    // 저장소가 막혀 기록하지 못해도 이번 화면에서는 끝난 상태를 지킨다
    const [ended, setEnded] = useState(false);
    const finished = skip || reducedMotion || seen || ended;

    const finalState = useMemo(() => bootStateAt(timeline, Infinity), [timeline]);
    const [state, setState] = useState<BootState>(() => bootStateAt(timeline, 0));
    const keyRef = useRef(bootStateKey(state));

    const finish = useCallback(() => {
        setEnded(true);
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

    return { steps: finished ? finalState.steps : state.steps, done: finished, skip: finish };
}
