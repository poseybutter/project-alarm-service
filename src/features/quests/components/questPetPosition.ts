import type { CSSProperties } from "react";

/** 퀘스트 펫의 위치·패널 배치 계산 — 화면 크기만으로 정해지는 순수 함수 (QuestPet.tsx 에서 사용) */

export const PET_SIZE = 64;
const EDGE_GAP = 8;
const PANEL_WIDTH = 320;
const PANEL_MAX_HEIGHT = 440;
const PANEL_MIN_HEIGHT = 200;
/** 모바일 하단 네비게이션 높이 (Nav.tsx h-[67px]) — lg 미만에서만 있다 */
const MOBILE_NAV_HEIGHT = 67;
const LG_BREAKPOINT = 1024;

/** 화면 오른쪽·아래 가장자리로부터의 거리(px) — 창 크기가 바뀌어도 구석에 붙어 있게 한다 */
export type PetPosition = { right: number; bottom: number };

export const DEFAULT_POSITION: PetPosition = { right: 16, bottom: 16 };

/** 펫이 화면 밖이나 모바일 네비게이션 뒤로 숨지 않도록 위치를 화면 안으로 좁힌다 */
export function clampPetPosition(pos: PetPosition, vw: number, vh: number): PetPosition {
    const minBottom = (vw < LG_BREAKPOINT ? MOBILE_NAV_HEIGHT : 0) + EDGE_GAP;
    const maxRight = Math.max(EDGE_GAP, vw - PET_SIZE - EDGE_GAP);
    const maxBottom = Math.max(minBottom, vh - PET_SIZE - EDGE_GAP);
    return {
        right: Math.min(Math.max(pos.right, EDGE_GAP), maxRight),
        bottom: Math.min(Math.max(pos.bottom, minBottom), maxBottom),
    };
}

/** 패널은 펫이 있는 쪽의 반대편(화면 안쪽)으로 연다 */
export function panelPlacement(pos: PetPosition, vw: number, vh: number): CSSProperties {
    const petCenterFromBottom = pos.bottom + PET_SIZE / 2;
    const petCenterFromRight = pos.right + PET_SIZE / 2;
    const opensUp = petCenterFromBottom < vh / 2;
    const vertical = opensUp
        ? { bottom: pos.bottom + PET_SIZE + EDGE_GAP }
        : { top: vh - pos.bottom + EDGE_GAP };
    const room = opensUp
        ? vh - (pos.bottom + PET_SIZE + EDGE_GAP) - EDGE_GAP
        : pos.bottom - EDGE_GAP * 2;
    const width = Math.min(PANEL_WIDTH, vw - EDGE_GAP * 2);
    const horizontal =
        petCenterFromRight < vw / 2
            ? { right: Math.min(pos.right, vw - width - EDGE_GAP) }
            : { left: Math.max(EDGE_GAP, Math.min(vw - pos.right - PET_SIZE, vw - width - EDGE_GAP)) };
    return { ...vertical, ...horizontal, width, height: Math.max(PANEL_MIN_HEIGHT, Math.min(PANEL_MAX_HEIGHT, room)) };
}
