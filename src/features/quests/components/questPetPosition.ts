import type { CSSProperties } from "react";

/** 퀘스트 펫의 크기·위치·패널 배치 계산 — 화면 크기만으로 정해지는 순수 함수 (QuestPet.tsx 에서 사용) */

/** 사용자가 고를 수 있는 펫 크기(px) */
export const PET_SIZES = { small: 48, medium: 64, large: 88 } as const;
export type PetSizeKey = keyof typeof PET_SIZES;
export const PET_SIZE_LABELS: Record<PetSizeKey, string> = { small: "작게", medium: "보통", large: "크게" };
export const DEFAULT_PET_SIZE: PetSizeKey = "medium";

export function isPetSizeKey(value: unknown): value is PetSizeKey {
    return typeof value === "string" && Object.keys(PET_SIZES).includes(value);
}

const EDGE_GAP = 8;
const PANEL_WIDTH = 320;
/** 기본 패널 높이 */
const PANEL_MAX_HEIGHT = 440;
const PANEL_MIN_HEIGHT = 200;
/** 모바일 하단 네비게이션 높이 (Nav.tsx h-[67px]) — lg 미만에서만 있다 */
const MOBILE_NAV_HEIGHT = 67;
const LG_BREAKPOINT = 1024;

/** 화면 오른쪽·아래 가장자리로부터의 거리(px) — 창 크기가 바뀌어도 구석에 붙어 있게 한다 */
export type PetPosition = { right: number; bottom: number };

export const DEFAULT_POSITION: PetPosition = { right: 16, bottom: 16 };

/** 펫이 화면 밖이나 모바일 네비게이션 뒤로 숨지 않도록 위치를 화면 안으로 좁힌다 */
export function clampPetPosition(pos: PetPosition, vw: number, vh: number, size: number): PetPosition {
    const minBottom = (vw < LG_BREAKPOINT ? MOBILE_NAV_HEIGHT : 0) + EDGE_GAP;
    const maxRight = Math.max(EDGE_GAP, vw - size - EDGE_GAP);
    const maxBottom = Math.max(minBottom, vh - size - EDGE_GAP);
    return {
        right: Math.min(Math.max(pos.right, EDGE_GAP), maxRight),
        bottom: Math.min(Math.max(pos.bottom, minBottom), maxBottom),
    };
}

/** 펫이 화면 아래쪽 절반에 있는지 — 말풍선·패널을 위로 열지 아래로 열지 정한다 */
export function petInLowerHalf(pos: PetPosition, vh: number, size: number) {
    return pos.bottom + size / 2 < vh / 2;
}

/** 패널 크기 — 사용자가 손잡이로 바꾼 값. 화면에 맞게 줄여서 쓴다 */
export type PanelSize = { width: number; height: number };
export const DEFAULT_PANEL_SIZE: PanelSize = { width: PANEL_WIDTH, height: PANEL_MAX_HEIGHT };
export const MIN_PANEL_SIZE: PanelSize = { width: 260, height: PANEL_MIN_HEIGHT };

/** 크기 조절 손잡이는 펫 반대쪽 모서리 — 펫과 붙은 쪽은 고정되고 바깥쪽으로 늘어난다 */
export function panelGripCorner(pos: PetPosition, vw: number, vh: number, size: number) {
    return {
        vertical: petInLowerHalf(pos, vh, size) ? ("top" as const) : ("bottom" as const),
        horizontal: pos.right + size / 2 < vw / 2 ? ("left" as const) : ("right" as const),
    };
}

/** 패널은 펫이 있는 쪽의 반대편(화면 안쪽)으로 연다 */
export function panelPlacement(
    pos: PetPosition,
    vw: number,
    vh: number,
    size: number,
    preferred: PanelSize = DEFAULT_PANEL_SIZE,
): CSSProperties {
    const opensUp = petInLowerHalf(pos, vh, size);
    const vertical = opensUp
        ? { bottom: pos.bottom + size + EDGE_GAP }
        : { top: vh - pos.bottom + EDGE_GAP };
    const room = opensUp
        ? vh - (pos.bottom + size + EDGE_GAP) - EDGE_GAP
        : pos.bottom - EDGE_GAP * 2;
    const width = Math.min(Math.max(preferred.width, MIN_PANEL_SIZE.width), vw - EDGE_GAP * 2);
    const height = Math.max(PANEL_MIN_HEIGHT, Math.min(Math.max(preferred.height, MIN_PANEL_SIZE.height), room));
    const horizontal =
        pos.right + size / 2 < vw / 2
            ? { right: Math.min(pos.right, vw - width - EDGE_GAP) }
            : { left: Math.max(EDGE_GAP, Math.min(vw - pos.right - size, vw - width - EDGE_GAP)) };
    return { ...vertical, ...horizontal, width, height };
}
