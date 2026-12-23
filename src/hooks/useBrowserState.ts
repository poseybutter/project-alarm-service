import { useCallback, useSyncExternalStore } from "react";
import { readFlag, subscribeStorage, type StorageKey } from "@/shared/utils/browserStorage";

/**
 * 브라우저에만 있는 값(미디어 쿼리·저장소)을 hydration 안전하게 읽는 훅.
 * 서버 렌더와 hydration 중에는 서버 값(false)을 쓰고, 그 뒤 실제 값으로 다시 그린다.
 * useState 초기화 함수에서 읽으면 서버 HTML 과 첫 렌더가 달라 hydration 오류가 난다.
 */

const serverFalse = () => false;

/** 미디어 쿼리 일치 여부 (예: "(prefers-reduced-motion: reduce)") */
export function useMediaQuery(query: string): boolean {
    const subscribe = useCallback(
        (onChange: () => void) => {
            const list = window.matchMedia?.(query);
            list?.addEventListener("change", onChange);
            return () => list?.removeEventListener("change", onChange);
        },
        [query],
    );
    const getSnapshot = useCallback(() => window.matchMedia?.(query).matches === true, [query]);
    return useSyncExternalStore(subscribe, getSnapshot, serverFalse);
}

/** 저장소 플래그("1") — key 가 없으면 항상 false */
export function useStorageFlag(key: StorageKey | undefined): boolean {
    const subscribe = useCallback(
        (onChange: () => void) => (key ? subscribeStorage(key, onChange) : () => {}),
        [key],
    );
    const getSnapshot = useCallback(() => (key ? readFlag(key) : false), [key]);
    return useSyncExternalStore(subscribe, getSnapshot, serverFalse);
}
