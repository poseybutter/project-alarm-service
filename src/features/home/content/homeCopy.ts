import type { SeasonBannerModel } from "../model/seasonBanner";

/**
 * 홈 화면 문구 — 화면·연결 코드는 여기 이름만 쓴다. 기준: 디자인 시안 「홈 — 레트로 픽셀」.
 */
export const HOME_COPY = {
    /** 구역 장식 아이콘 — 화면 읽기에서는 건너뛴다 */
    icons: {
        character: "🧑‍🚀",
        hero: "🧑‍🚀",
        tasks: "📋",
        activity: "🌱",
        guest: "👤",
        members: "👥",
        urgent: "⏰",
        error: "⚠",
        starred: "⭐",
        bullet: "⇒",
        achievements: "🏅",
        rank: "⚡",
        stageProp: "🍄",
        streak: "🔥",
        missions: "🕹️",
        sun: "☀️",
    },
    title: (teamName: string) => `C:\\${teamName}> 오락실 로비`,
    loading: "불러오는 중...",
    error: { title: "홈 데이터를 불러오지 못했어요", retry: "다시 시도", retrying: "다시 불러오는 중..." },
    character: {
        title: "내 캐릭터",
        attend: "출석 체크",
        attending: "처리 중...",
        attended: "출석 완료",
        attendedAria: "오늘 출석 완료",
        levelBadge: (level: number) => `LV.${level}`,
        exp: (exp: number) => `${exp.toLocaleString()} EXP`,
        toNext: (left: number | null) => (left === null ? "최고 랭크" : `다음 랭크까지 ${left.toLocaleString()}`),
        progressLabel: (rank: string, progress: number) => `${rank} 랭크 진행률 ${progress}%`,
        monthExp: "이번 달 EXP",
        streak: "연속 출석(일)",
        notConfigured: "이 팀은 퀘스트·출석·레벨 기능이 아직 설정되지 않았습니다.",
    },
    missions: {
        title: "일일 미션",
        remaining: (n: number) => `${n}개 남음`,
        empty: "남은 미션이 없어요. 퀘스트 펫에서 추가할 수 있어요.",
        loading: "미션을 불러오는 중...",
        error: "미션을 불러오지 못했어요",
        retry: "다시 시도",
        busy: "처리 중...",
        todo: "[ ]",
        reward: (exp: number) => `+${exp}`,
        completeAria: (title: string) => `${title} 완료하기`,
        due: (date: string) => `~ ${date.slice(5).replace("-", "/")}`,
    },
    achievements: {
        title: "업적",
        count: (earned: number, total: number) => `${earned}/${total}`,
        earned: (desc: string) => ` (달성, ${desc})`,
        locked: (desc: string) => ` (미달성, ${desc})`,
    },
    status: {
        level: (level: number) => `LV${level}`,
        exp: (progress: number) => `EXP ${progress}%`,
    },
    activity: {
        title: "활동 기록",
        range: "최근 16주 · 평일",
        summary: (today: number, days: number) => `오늘 ${today}회 · 활동한 날 ${days}일`,
        aria: (today: number, days: number) => `최근 16주 평일 활동 기록, 활동한 날 ${days}일, 오늘 ${today}회`,
        less: "Less",
        more: "More",
    },
    tasks: {
        title: "내 업무",
        count: (n: number) => `${n}건`,
        empty: "진행 중인 업무가 없어요",
        starred: "핵심 프로젝트",
        urgent: "긴급",
        issue: (text: string) => `이슈: ${text}`,
        noPeriod: "기간 미정",
        openAria: (title: string) => `${title} 업무 수정`,
        statusAria: (title: string, status: string) => `${title} 상태, 현재 ${status}`,
        viewAll: "전체 보기",
    },
    guest: {
        badge: "게스트",
        intro: "게스트 계정으로 로그인되어 업무 현황을 확인할 수 있어요.",
        membersTitle: "팀원별 업무 현황",
        memberCounts: (doing: number, done: number) => `진행중 ${doing}건 / 완료 ${done}건`,
        starred: "핵심 프로젝트 있음",
        urgentTitle: "마감 임박 업무",
        urgentEmpty: "마감 임박 업무가 없어요",
    },
    toast: {
        alreadyAttended: "오늘은 이미 출석했어요",
        noTeam: "팀 정보를 불러오지 못했습니다.",
        attendFailed: "출석 처리 중 오류가 발생했어요",
        attended: (exp: number, streak: number) => `출석 완료! +${exp} EXP · ${streak}일 연속`,
        deleted: "업무를 삭제했어요",
        missionDone: (exp: number) => `완료! +${exp} EXP`,
        missionDoneNoExp: "완료!",
        missionFailed: "완료 처리에 실패했어요",
    },
    confirm: { ok: "확인", delete: "삭제", cancel: "취소" },
} as const;

/** 시즌 배너 문구 — 기존 SeasonBanner 와 같은 말 */
export function seasonBannerText(banner: SeasonBannerModel): { title: string; badge?: string; sub: string; icon: string } {
    switch (banner.phase) {
        case "ended":
            return {
                icon: "👑",
                title: `${banner.label} 종료 · ${banner.mvpName ? `${banner.mvpName} MVP` : "최종 결과"}`,
                sub: "명예의 전당에서 최종 결과 보기",
            };
        case "opening": {
            const { myRank } = banner.standing;
            return {
                icon: "🌱",
                title: `${banner.label} 시작`,
                sub:
                    myRank === 1
                        ? "좋은 출발이에요! 선두를 유지하세요"
                        : myRank !== null && myRank <= 3
                          ? `현재 ${myRank}위 · 정상이 가까워요`
                          : myRank !== null
                            ? `현재 ${myRank}위 · 아직 시작일 뿐이에요`
                            : "새 시즌이 열렸어요! 퀘스트를 시작해보세요",
            };
        }
        case "final": {
            const { myRank, gapToLeader, leaderName } = banner.standing;
            return {
                icon: "🏆",
                title: "아직 한 발 남았다",
                badge: `D-${banner.daysLeft}`,
                sub:
                    myRank === 1
                        ? "현재 1위 · 마지막까지!"
                        : gapToLeader !== null
                          ? `1위까지 -${gapToLeader.toLocaleString()} EXP`
                          : `${leaderName ?? ""}이(가) 선두`,
            };
        }
        case "running": {
            const { myRank, gapToLeader, leaderName } = banner.standing;
            return {
                icon: "🏆",
                title: `${banner.label} 종료`,
                badge: `D-${banner.daysLeft}`,
                sub:
                    myRank === 1
                        ? "현재 1위 · 끝까지 지켜내세요!"
                        : gapToLeader !== null
                          ? `1위까지 -${gapToLeader.toLocaleString()} EXP · 아직 한 발 남았다`
                          : (leaderName ?? ""),
            };
        }
    }
}

/** 시즌 배너가 가는 곳 */
export const HOME_LINKS = { hallOfFame: "/hall-of-fame", tasks: "/tasks" } as const;
