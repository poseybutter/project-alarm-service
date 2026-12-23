/**
 * 브라우저 저장소(localStorage) 접근 — 키는 STORAGE_KEYS 에만 등록하고, 저장소가 막혀도 예외를 내지 않는다.
 * 새 키는 여기 추가한다. (기존 모듈의 키는 손댈 때 옮긴다)
 */

export const STORAGE_KEYS = {
    /** 로그인 부팅 연출을 이 브라우저에서 본 적이 있는지 */
    loginBootSeen: "arcade.login.boot-seen",
} as const;

/** 대상별로 달라지는 키 — 기존 키 이름을 바꾸면 사용자 기록이 사라지므로 그대로 둔다 */
export const STORAGE_KEY_BUILDERS = {
    /** 지난주 MVP 팝업을 닫은 주 (localStorage, 값 = 이번 주 시작일) */
    mvpDismissedWeek: (teamId: string) => `mvp_popup_dismissed_week_${teamId}` as const,
    /** 이번 세션에 그 주 MVP 를 이미 띄웠는지 (sessionStorage) */
    mvpShownInSession: (teamId: string, weekStart: string) => `mvp_lock_${teamId}_${weekStart}` as const,
} as const;

export type StorageKey =
    | (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS]
    | ReturnType<(typeof STORAGE_KEY_BUILDERS)[keyof typeof STORAGE_KEY_BUILDERS]>;

type StorageArea = "local" | "session";

function area(kind: StorageArea): Storage {
    return kind === "local" ? window.localStorage : window.sessionStorage;
}

/** 같은 탭에서 쓴 값은 storage 이벤트가 오지 않으므로 직접 알린다 */
const listeners = new Map<StorageKey, Set<() => void>>();

function notify(key: StorageKey) {
    listeners.get(key)?.forEach((listener) => listener());
}

/** 키 값이 바뀌면 알림 — 같은 탭의 writeStorage 와 다른 탭의 storage 이벤트 모두. useSyncExternalStore 의 subscribe 로 쓴다 */
export function subscribeStorage(key: StorageKey, listener: () => void): () => void {
    if (typeof window === "undefined") return () => {};
    const set = listeners.get(key) ?? new Set();
    set.add(listener);
    listeners.set(key, set);
    const onStorage = (event: StorageEvent) => {
        if (event.key === key || event.key === null) listener();
    };
    window.addEventListener("storage", onStorage);
    return () => {
        set.delete(listener);
        window.removeEventListener("storage", onStorage);
    };
}

export function readStorage(key: StorageKey, kind: StorageArea = "local"): string | null {
    if (typeof window === "undefined") return null;
    try {
        return area(kind).getItem(key);
    } catch {
        return null;
    }
}

/** 저장에 성공하면 true. 막혀 있으면 false (호출한 쪽은 기억하지 못한 채로 동작하면 된다) */
export function writeStorage(key: StorageKey, value: string, kind: StorageArea = "local"): boolean {
    if (typeof window === "undefined") return false;
    try {
        area(kind).setItem(key, value);
        notify(key);
        return true;
    } catch {
        return false;
    }
}

export function removeStorage(key: StorageKey, kind: StorageArea = "local"): void {
    if (typeof window === "undefined") return;
    try {
        area(kind).removeItem(key);
        notify(key);
    } catch {
        // 막혀 있으면 지울 것도 없다
    }
}

export function readFlag(key: StorageKey): boolean {
    return readStorage(key) === "1";
}

export function writeFlag(key: StorageKey): boolean {
    return writeStorage(key, "1");
}
