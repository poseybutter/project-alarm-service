/**
 * 브라우저 저장소(localStorage) 접근 — 키는 STORAGE_KEYS 에만 등록하고, 저장소가 막혀도 예외를 내지 않는다.
 * 새 키는 여기 추가한다. (기존 모듈의 키는 손댈 때 옮긴다)
 */

export const STORAGE_KEYS = {
    /** 로그인 부팅 연출을 이 브라우저에서 본 적이 있는지 */
    loginBootSeen: "arcade.login.boot-seen",
} as const;

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS];

export function readStorage(key: StorageKey): string | null {
    if (typeof window === "undefined") return null;
    try {
        return window.localStorage.getItem(key);
    } catch {
        return null;
    }
}

/** 저장에 성공하면 true. 막혀 있으면 false (호출한 쪽은 기억하지 못한 채로 동작하면 된다) */
export function writeStorage(key: StorageKey, value: string): boolean {
    if (typeof window === "undefined") return false;
    try {
        window.localStorage.setItem(key, value);
        return true;
    } catch {
        return false;
    }
}

export function readFlag(key: StorageKey): boolean {
    return readStorage(key) === "1";
}

export function writeFlag(key: StorageKey): boolean {
    return writeStorage(key, "1");
}
