/**
 * 헤더 벨 「확인할 일」 규칙 — 읽음으로 없애지 않고, 상태가 바뀌어야 사라지는 항목만 둔다.
 *
 * - 접근성: 신청필요(만료 D-45 이내) · 신청필요인데 만료일 없음 · 취득·갱신완료인데 만료 D-45 이내(갱신 시작)
 *   담당자는 내 항목, 팀 관리자는 팀 전체를 본다.
 * - 리포트 정리: 팀 회의(리포트 기간 끝 요일) 전날·당일
 * - 기한이 지났거나 D-7 이내면 급함(urgent) — 접근성 팝업도 이 기준으로만 뜬다.
 */
import type { Accessibility } from "@/shared/types";
import { getReportPeriod } from "@/shared/reportPeriod";

/** 접근성 신청·갱신을 챙기기 시작하는 시점 (만료 D-45) */
export const ACCESSIBILITY_LEAD_DAYS = 45;
/** 급함 — 기한이 지났거나 D-7 이내 */
export const URGENT_DAYS = 7;

export type SeoulDay = { year: number; month: number; day: number; dow: number };

export type AccessibilityInboxKind = "apply" | "missing_schedule" | "renewal";

export type InboxItem =
    | {
          key: string;
          type: "accessibility";
          kind: AccessibilityInboxKind;
          scope: "mine" | "team";
          row: Accessibility;
          /** 만료까지 남은 일수 (지났으면 음수, 만료일 없으면 null) */
          diff: number | null;
          urgent: boolean;
          title: string;
          badge: string;
          href: string;
      }
    | {
          key: string;
          type: "report";
          scope: "mine";
          /** 회의 당일 0, 전날 1 */
          daysToMeeting: 0 | 1;
          periodStart: Date;
          periodEnd: Date;
          urgent: boolean;
          title: string;
          badge: string;
          href: string;
      };

/** YYYY-MM-DD 까지 남은 일수 (today 기준). 날짜가 아니면 null */
export function daysUntil(dateStr: string | null | undefined, today: SeoulDay): number | null {
    if (!dateStr) return null;
    const [y, m, d] = dateStr.slice(0, 10).split("-").map(Number);
    if (!y || !m || !d) return null;
    const target = Date.UTC(y, m - 1, d);
    const base = Date.UTC(today.year, today.month, today.day);
    return Math.round((target - base) / 86_400_000);
}

export function dueBadge(diff: number | null): string {
    if (diff === null) return "만료일 미등록";
    if (diff < 0) return `기한 초과 ${Math.abs(diff)}일`;
    if (diff === 0) return "D-day";
    return `D-${diff}`;
}

export function isUrgentDiff(diff: number | null): boolean {
    return diff !== null && diff <= URGENT_DAYS;
}

/** 접근성 행 하나가 벨에 뜰 종류 — 해당 없으면 null */
export function accessibilityInboxKind(
    row: Pick<Accessibility, "inspection_status" | "end_date">,
    today: SeoulDay,
): AccessibilityInboxKind | null {
    const diff = daysUntil(row.end_date, today);
    if (row.inspection_status === "신청필요") {
        if (diff === null) return "missing_schedule";
        return diff <= ACCESSIBILITY_LEAD_DAYS ? "apply" : null;
    }
    if (row.inspection_status === "취득·갱신완료") {
        return diff !== null && diff <= ACCESSIBILITY_LEAD_DAYS ? "renewal" : null;
    }
    return null;
}

const ACCESSIBILITY_TITLES: Record<AccessibilityInboxKind, string> = {
    apply: "접근성 인증 신청이 필요해요",
    missing_schedule: "접근성 만료일을 입력해 주세요",
    renewal: "접근성 인증 갱신을 시작할 때예요",
};

export function buildAccessibilityInboxItems(input: {
    rows: Accessibility[];
    member: string;
    /** 팀 관리자면 다른 담당자 항목도 team 으로 담는다 */
    includeTeam: boolean;
    today: SeoulDay;
}): InboxItem[] {
    const items: InboxItem[] = [];
    for (const row of input.rows) {
        const mine = row.member === input.member;
        if (!mine && !input.includeTeam) continue;
        const kind = accessibilityInboxKind(row, input.today);
        if (!kind) continue;
        const diff = daysUntil(row.end_date, input.today);
        items.push({
            key: `accessibility:${row.id}:${kind}`,
            type: "accessibility",
            kind,
            scope: mine ? "mine" : "team",
            row,
            diff,
            urgent: isUrgentDiff(diff),
            title: ACCESSIBILITY_TITLES[kind],
            badge: dueBadge(diff),
            href: "/manage?tab=accessibility",
        });
    }
    return items;
}

/** 팀 회의(리포트 기간 끝 요일) 전날·당일이면 리포트 정리 항목 */
export function buildReportInboxItem(input: {
    today: SeoulDay;
    reportStartDow: number;
    reportEndDow: number;
}): InboxItem | null {
    const daysToMeeting = (input.reportEndDow - input.today.dow + 7) % 7;
    if (daysToMeeting !== 0 && daysToMeeting !== 1) return null;
    const { start, end } = getReportPeriod(input.today, 0, input.reportStartDow, input.reportEndDow);
    const endKey = `${end.getFullYear()}-${end.getMonth() + 1}-${end.getDate()}`;
    return {
        key: `report:${endKey}`,
        type: "report",
        scope: "mine",
        daysToMeeting,
        periodStart: start,
        periodEnd: end,
        urgent: daysToMeeting === 0,
        title: daysToMeeting === 0 ? "오늘 회의 전에 리포트를 정리해 주세요" : "내일 회의 리포트를 정리해 주세요",
        badge: daysToMeeting === 0 ? "오늘 회의" : "내일 회의",
        href: "/report",
    };
}

/** 급한 것 → 남은 일수 적은 것 → 리포트 → 이름 순 */
export function sortInboxItems(items: InboxItem[]): InboxItem[] {
    const rank = (item: InboxItem) => {
        if (item.type === "report") return item.daysToMeeting;
        return item.diff ?? 9999;
    };
    return [...items].sort((a, b) => {
        if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
        const diff = rank(a) - rank(b);
        if (diff !== 0) return diff;
        const nameA = a.type === "accessibility" ? a.row.proj : "";
        const nameB = b.type === "accessibility" ? b.row.proj : "";
        return nameA.localeCompare(nameB, "ko");
    });
}
