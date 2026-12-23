/**
 * 개편 랭크 이름 — 레벨 번호(1~8)에 대응하는 화면 표기.
 * 레벨 기준 EXP 와 레벨 판정은 그대로(levels.ts·DB). DB 의 level_name 교체는 개편 3단계에서 하고,
 * 그때까지 개편 화면은 이 대응표로만 이름을 보여 준다.
 */
export const RANK_NAMES: Readonly<Record<number, string>> = {
    1: "뉴비",
    2: "루키",
    3: "챌린저",
    4: "에이스",
    5: "보스 헌터",
    6: "챔피언",
    7: "레전드",
    8: "마스터",
};

/** 레벨 번호의 랭크 이름. 범위 밖이면 가장 가까운 끝 값 */
export function rankName(level: number): string {
    const levels = Object.keys(RANK_NAMES).map(Number);
    const clamped = Math.min(Math.max(Math.trunc(level), Math.min(...levels)), Math.max(...levels));
    return RANK_NAMES[clamped];
}
