/**
 * 퀘스트 작은 창(/quest-window) — Document PiP 를 지원하지 않는 Safari·Firefox PC 용 대안.
 * 항상 위에 뜨지는 않지만 독립된 창이라 본창을 최소화하거나 다른 페이지로 옮겨도 남는다.
 */

export const QUEST_WINDOW_PATH = "/quest-window";
/** window.open 의 창 이름 — 같은 이름이면 새 창 대신 열려 있는 창을 다시 쓴다 */
export const QUEST_WINDOW_NAME = "quest-window";
/** 작은 창이 닫힐 때 본창의 펫에 알리는 채널 */
export const QUEST_WINDOW_CHANNEL = "quest-window";

/**
 * 작은 창을 열 수 있는 환경인지 — 마우스를 쓰는 PC 만.
 * 휴대폰·태블릿 브라우저는 window.open 을 새 탭으로 열어 "따로 떠 있는 창"이 되지 않는다.
 */
export function canOpenQuestWindow(env: {
    finePointer: boolean;
    userAgent: string;
    maxTouchPoints: number;
}) {
    if (!env.finePointer) return false;
    if (/iPhone|iPad|iPod|Android/i.test(env.userAgent)) return false;
    // iPadOS 는 Mac 처럼 보이는 UA 를 보내므로 터치 지점 수로 구분한다
    if (/Macintosh/.test(env.userAgent) && env.maxTouchPoints > 1) return false;
    return true;
}

/** window.open 창 옵션 — 화면 오른쪽 위에 지난번 크기로 연다 */
export function questWindowFeatures(size: { width: number; height: number }, screenWidth: number) {
    const left = Math.max(0, screenWidth - size.width - 24);
    return `popup=yes,width=${size.width},height=${size.height},left=${left},top=80`;
}

export type DetachedSize = { width: number; height: number };

const DETACHED_SIZE_STORAGE_KEY = "quest-pet-pip-size";
const DEFAULT_DETACHED_SIZE: DetachedSize = { width: 340, height: 520 };
/** 너무 작게 저장된 크기로 열면 목록이 안 보이므로 최소 크기를 둔다 */
const MIN_DETACHED_SIZE: DetachedSize = { width: 260, height: 320 };

/** 지난번 따로 띄운 창(PiP 미니창·작은 창) 크기 — 사용자가 바꾼 크기를 다음에도 쓴다 */
export function readStoredDetachedSize(): DetachedSize {
    try {
        const parsed = JSON.parse(localStorage.getItem(DETACHED_SIZE_STORAGE_KEY) ?? "null");
        if (typeof parsed?.width === "number" && typeof parsed?.height === "number") {
            return {
                width: Math.max(MIN_DETACHED_SIZE.width, Math.round(parsed.width)),
                height: Math.max(MIN_DETACHED_SIZE.height, Math.round(parsed.height)),
            };
        }
    } catch {
        // 저장값이 없거나 깨졌으면 기본 크기
    }
    return DEFAULT_DETACHED_SIZE;
}

export function storeDetachedSize(size: DetachedSize) {
    try {
        localStorage.setItem(DETACHED_SIZE_STORAGE_KEY, JSON.stringify(size));
    } catch {
        // 저장이 막힌 환경에서는 다음에 기본 크기로 연다
    }
}
