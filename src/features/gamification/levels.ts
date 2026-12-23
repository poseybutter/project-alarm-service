/** 레벨 기준 EXP — 서버(DB)와 같은 값. 여기 계산은 표시용 (적립·판정은 RPC, 설계 결정 D1). 순수 모듈이라 화면 모델에서 바로 쓴다 */
export const LEVELS = [
    { level: 1, name: "🌱 풋내기 모험가", exp: 0 },
    { level: 2, name: "🗡️ 수련 중인 검사", exp: 500 },
    { level: 3, name: "🛡️ 던전 탐험가", exp: 1500 },
    { level: 4, name: "✨ 이름난 용병", exp: 3000 },
    { level: 5, name: "🔥 보스 사냥꾼", exp: 7000 },
    { level: 6, name: "💎 아케인 리버 개척자", exp: 15000 },
    { level: 7, name: "🌟 메이플 월드의 전설", exp: 35000 },
    { level: 8, name: "👑 검은 마법사의 숙적", exp: 70000 },
] as const;

/** 적립 EXP — 서버와 같은 값 (표시·견본용) */
export const EXP_REWARDS = {
    COMPLETE: 50,
    URGENT: 100,
    ATTEND: 20,
    QUEST: 10,
};

export function calcLevel(exp: number) {
    let lv: (typeof LEVELS)[number] = LEVELS[0];
    for (const l of LEVELS) {
        if (exp >= l.exp) lv = l;
        else break;
    }
    return lv;
}

export function getNextLevel(exp: number) {
    return LEVELS.find((l) => l.exp > exp) || null;
}

export function expBar(exp: number) {
    const lv = calcLevel(exp);
    const next = getNextLevel(exp);
    if (!next) return 100;
    return Math.round(((exp - lv.exp) / (next.exp - lv.exp)) * 100);
}
