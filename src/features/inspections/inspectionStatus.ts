/** 점검 상태 — db/V93 project_inspection_targets.status check 와 같아야 한다 */
export const INSPECTION_STATUSES = ["시작 전", "진행중", "완료", "해당없음"] as const;
export type InspectionStatus = (typeof INSPECTION_STATUSES)[number];

/** 목록 필터 — 빈 값은 대상 전체, "대상 아님"은 아직 대상에 없는 프로젝트 (추가용) */
export const NOT_TARGET = "대상 아님";
export type TargetFilter = "" | InspectionStatus | typeof NOT_TARGET;

export const INSPECTION_NAME_MAX = 50;
export const INSPECTION_NOTE_MAX = 500;

export const INSPECTION_STATUS_STYLES: Record<InspectionStatus, string> = {
    "시작 전": "bg-stone-100 text-stone-500",
    진행중: "bg-amber-50 text-amber-700",
    완료: "bg-emerald-50 text-emerald-700",
    해당없음: "bg-stone-50 text-stone-400 line-through",
};

export function isInspectionStatus(value: string): value is InspectionStatus {
    return (INSPECTION_STATUSES as readonly string[]).includes(value);
}

/** 점검 항목 이름 검사 — 오류 문구 또는 null */
export function validateInspectionName(name: string, existing: string[]): string | null {
    const trimmed = name.trim();
    if (!trimmed) return "점검 이름을 입력해 주세요";
    if (trimmed.length > INSPECTION_NAME_MAX) return `점검 이름은 ${INSPECTION_NAME_MAX}자까지 쓸 수 있어요`;
    if (existing.some((n) => n === trimmed)) return "같은 이름의 점검이 이미 있어요";
    return null;
}

/** 상태 변경 시 점검일 — 완료인데 날짜가 없으면 오늘 (DB 는 완료에 점검일 필수) */
export function resolveCheckedAt(
    status: InspectionStatus,
    checkedAt: string | null,
    today: string,
): string | null {
    if (status === "완료" && !checkedAt) return today;
    return checkedAt || null;
}

export function matchesTargetFilter(
    target: { status: string } | undefined,
    filter: TargetFilter,
): boolean {
    if (filter === NOT_TARGET) return !target;
    if (!target) return false;
    return !filter || target.status === filter;
}

/** 진행률 — 해당없음은 분모에서 뺀다 */
export function summarizeTargets(targets: { status: string }[]) {
    const counts = Object.fromEntries(INSPECTION_STATUSES.map((s) => [s, 0])) as Record<InspectionStatus, number>;
    for (const t of targets) {
        if (isInspectionStatus(t.status)) counts[t.status] += 1;
    }
    const applicable = targets.length - counts["해당없음"];
    return { counts, total: targets.length, applicable, done: counts["완료"] };
}

/** YYYY-MM-DD → MM-DD (목록 표시용) */
export function formatCheckedAt(checkedAt: string | null): string {
    return checkedAt ? checkedAt.slice(5) : "";
}
