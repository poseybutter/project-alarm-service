import type { Task } from "@/shared/types";
import { addDaysYmd, isWorkingDay } from "@/shared/utils/holidays";

/**
 * 공수 날짜 귀속 규칙 — docs/adr/공수-날짜-귀속-규칙.md
 * 1. 세부 항목 개별 일정 우선, 없으면 업무 일정
 * 2. 여러 날이면 근무일(주말·공휴일 제외)에 분 단위 균등 배분, 나머지는 앞쪽 날부터 1분씩 (합계 = 원래 공수)
 * 3. 근무일이 없는 기간(주말만 등)은 기간 전체 날짜에 배분
 * 4. 날짜가 없으면 귀속하지 않고 날짜 없음으로 남긴다
 */

export type DayShare = { date: string; minutes: number };

export type EffortSegment = {
    task: Task;
    /** 세부 항목 문구 또는 업무 내용 첫 줄 */
    label: string;
    start: string | null;
    end: string | null;
    minutes: number;
    /** 날짜별 귀속분. 날짜 없음이면 빈 배열 */
    days: DayShare[];
    /** 여러 날에 배분한 추정치인지 (하루짜리는 확정) */
    estimated: boolean;
};

/** 잘못 입력된 긴 기간으로 화면이 멈추지 않게 하는 상한 (약 10년) */
const MAX_RANGE_DAYS = 3660;

function normalizeRange(start: string | null | undefined, end: string | null | undefined) {
    const s = start || end || null;
    const e = end || start || null;
    if (!s || !e) return null;
    return s <= e ? { start: s, end: e } : { start: e, end: s };
}

/** [start, end] 에 minutes 를 귀속 규칙대로 나눈다 */
export function spreadMinutes(start: string, end: string, minutes: number, extraHolidays?: ReadonlySet<string>): DayShare[] {
    const all: string[] = [];
    for (let d = start, i = 0; d <= end && i < MAX_RANGE_DAYS; d = addDaysYmd(d, 1), i++) all.push(d);
    const working = all.filter((d) => isWorkingDay(d, extraHolidays));
    const targets = working.length > 0 ? working : all;
    if (targets.length === 0 || minutes <= 0) return [];
    const base = Math.floor(minutes / targets.length);
    const remainder = minutes - base * targets.length;
    return targets
        .map((date, i) => ({ date, minutes: base + (i < remainder ? 1 : 0) }))
        .filter((share) => share.minutes > 0);
}

function segment(task: Task, label: string, start: string | null | undefined, end: string | null | undefined, minutes: number, extraHolidays?: ReadonlySet<string>): EffortSegment {
    const range = normalizeRange(start, end);
    if (!range) return { task, label, start: null, end: null, minutes, days: [], estimated: false };
    return {
        task,
        label,
        start: range.start,
        end: range.end,
        minutes,
        days: spreadMinutes(range.start, range.end, minutes, extraHolidays),
        estimated: range.start !== range.end,
    };
}

/** 업무 하나를 귀속 단위(세부 항목 또는 업무)로 나눈다. 계획 업무는 공수에서 뺀다. extraHolidays = 코드 목록 밖 공휴일 */
export function taskEffortSegments(task: Task, extraHolidays?: ReadonlySet<string>): EffortSegment[] {
    if (task.is_plan) return [];
    const items = task.content_items && task.content_items.length > 0 ? task.content_items : null;
    if (!items) {
        const label = (task.content || "").split("\n")[0]?.trim() || task.proj || "";
        return [segment(task, label, task.start_date, task.end_date, task.workload || 0, extraHolidays)];
    }
    return items.map((ci) => {
        const hasOwnDates = !!(ci.start_date || ci.end_date);
        return hasOwnDates
            ? segment(task, ci.text, ci.start_date, ci.end_date, ci.workload || 0, extraHolidays)
            : segment(task, ci.text, task.start_date, task.end_date, ci.workload || 0, extraHolidays);
    });
}

/** 귀속분의 월별 합계 (월순, month = YYYY-MM) — 월에 걸친 업무가 어느 달에 얼마 갔는지 보여 줄 때 */
export function monthBreakdown(days: DayShare[]) {
    const byMonth = new Map<string, number>();
    for (const d of days) byMonth.set(d.date.slice(0, 7), (byMonth.get(d.date.slice(0, 7)) ?? 0) + d.minutes);
    return [...byMonth.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, minutes]) => ({ month, minutes }));
}

/** 귀속분 중 [from, to] (둘 다 포함) 에 들어가는 몫 */
export function minutesWithin(days: DayShare[], from: string, to: string) {
    return days.reduce((sum, d) => (d.date >= from && d.date <= to ? sum + d.minutes : sum), 0);
}

export type ProjectMonthEffort = {
    proj: string;
    minutes: number;
    /** 날짜순 일별 합계 */
    daily: DayShare[];
    /** 이 달에 귀속분이 있는 단위들 (시작일순) */
    rows: { segment: EffortSegment; monthMinutes: number }[];
};

export type MonthEffort = {
    minutes: number;
    projects: ProjectMonthEffort[];
    /** 날짜별 합계와 추정 포함 여부 (달력 칸) */
    days: Map<string, { minutes: number; estimated: boolean }>;
    /** 날짜가 없어 귀속하지 못한 공수 단위 — 이 달에 등록된 업무만 */
    undated: EffortSegment[];
};

/** 한 달 [monthStart, monthEnd] 의 프로젝트별·날짜별 공수 */
export function monthEffort(tasks: Task[], monthStart: string, monthEnd: string, extraHolidays?: ReadonlySet<string>): MonthEffort {
    const byProj = new Map<string, ProjectMonthEffort>();
    const days = new Map<string, { minutes: number; estimated: boolean }>();
    const undated: EffortSegment[] = [];

    for (const task of tasks) {
        for (const seg of taskEffortSegments(task, extraHolidays)) {
            if (seg.start === null) {
                const created = task.created_at?.slice(0, 10) ?? "";
                if (seg.minutes > 0 && created >= monthStart && created <= monthEnd) undated.push(seg);
                continue;
            }
            const inMonth = seg.days.filter((d) => d.date >= monthStart && d.date <= monthEnd);
            const monthMinutes = inMonth.reduce((s, d) => s + d.minutes, 0);
            if (monthMinutes === 0) continue;

            const proj = task.proj || "(프로젝트 없음)";
            const entry = byProj.get(proj) ?? { proj, minutes: 0, daily: [], rows: [] };
            entry.minutes += monthMinutes;
            entry.rows.push({ segment: seg, monthMinutes });
            for (const d of inMonth) {
                const daily = entry.daily.find((x) => x.date === d.date);
                if (daily) daily.minutes += d.minutes;
                else entry.daily.push({ ...d });
                const cell = days.get(d.date) ?? { minutes: 0, estimated: false };
                cell.minutes += d.minutes;
                cell.estimated ||= seg.estimated;
                days.set(d.date, cell);
            }
            byProj.set(proj, entry);
        }
    }

    const projects = [...byProj.values()]
        .map((p) => ({
            ...p,
            daily: p.daily.sort((a, b) => a.date.localeCompare(b.date)),
            rows: p.rows.sort((a, b) => (a.segment.start ?? "").localeCompare(b.segment.start ?? "")),
        }))
        .sort((a, b) => b.minutes - a.minutes);
    return { minutes: projects.reduce((s, p) => s + p.minutes, 0), projects, days, undated };
}

/** 분 → "2시간 14분" 표기. 예: 45 → "45분", 120 → "2시간", 0 → "0분" */
export function formatDuration(minutes: number) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (h === 0) return `${m}분`;
    return m === 0 ? `${h}시간` : `${h}시간 ${m}분`;
}
