/**
 * 업무 값(한국어 라벨) → 스타일 키. CSS 는 data-type·data-status 로 이 키만 보고 토큰 색을 고른다.
 * 새 구분·상태를 추가하면 여기와 tokens.css 의 --color-arc-type-* · --color-arc-status-* 를 함께 추가한다.
 */
export const TASK_TYPE_KEYS: Readonly<Record<string, string>> = {
    프로젝트: "project",
    유지보수: "maintenance",
    고도화: "enhancement",
    접근성: "accessibility",
    업무지원: "support",
};

export const TASK_STATUS_KEYS: Readonly<Record<string, string>> = {
    대기: "waiting",
    "시작 전": "ready",
    진행중: "doing",
    "지연/보류": "hold",
    완료: "done",
};

export function taskTypeKey(type: string | null | undefined) {
    return (type && TASK_TYPE_KEYS[type]) || undefined;
}

export function taskStatusKey(status: string | null | undefined) {
    return (status && TASK_STATUS_KEYS[status]) || undefined;
}
