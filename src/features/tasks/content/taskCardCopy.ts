/** 업무 카드 문구 (홈·업무 화면 공통) */
export const TASK_CARD_COPY = {
    /** 장식 아이콘 — bullet 은 화면 읽기에서 건너뛴다 */
    icons: { starred: "⭐", bullet: "⇒" },
    starred: "핵심 프로젝트",
    urgent: "긴급",
    issue: (text: string) => `이슈: ${text}`,
    noPeriod: "기간 미정",
    plan: "📝 리포트",
    edit: "✏️ 수정",
    collapse: "▲ 간단히 보기",
    expand: (done: number, more: number) =>
        ["▼ 자세히 보기", done > 0 ? `완료 ${done}` : "", more > 0 ? `남은 ${more}` : ""].filter(Boolean).join(" · "),
    progressAria: (done: number, total: number) => `업무 내용 ${total}개 중 ${done}개 완료`,
    openAria: (title: string) => `${title} 업무 수정`,
    statusAria: (title: string, status: string) => `${title} 상태, 현재 ${status}`,
} as const;
