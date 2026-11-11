"use client";

import { useMemo, useRef, useState } from "react";
import Select from "react-select";
import type { Task } from "@/shared/types";
import { taskFilterProjectSelectStyles } from "@/shared/styles/reactSelectStyles";
import { isHoliday, ymdWeekday } from "@/shared/utils/holidays";
import { formatDuration, monthBreakdown, monthEffort, taskEffortSegments } from "../effortAttribution";
import { useHolidays } from "../hooks/useHolidays";

/** 하루 근무 시간(분) — 넘으면 공수 중복 입력 의심 */
const DAY_LIMIT_MINUTES = 480;
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const MONTH_NAMES = ["1월", "2월", "3월", "4월", "5월", "6월", "7월", "8월", "9월", "10월", "11월", "12월"];

function pad2(n: number) {
    return String(n).padStart(2, "0");
}

/** YYYY-MM-DD → M/D */
function md(ymd: string) {
    const [, m, d] = ymd.split("-");
    return `${Number(m)}/${Number(d)}`;
}

/** 프로젝트 순서별 색 — 요약 막대·목록 점·달력 표시를 맞춘다 */
const PROJECT_COLORS = [
    { bar: "bg-amber-500" },
    { bar: "bg-sky-500" },
    { bar: "bg-violet-500" },
    { bar: "bg-emerald-500" },
    { bar: "bg-rose-500" },
    { bar: "bg-stone-400" },
];

function projectColor(index: number) {
    return PROJECT_COLORS[Math.min(index, PROJECT_COLORS.length - 1)];
}

/** 일별 칸 배경 — 공수가 많을수록 진하게 (8시간 이상 최고) */
function heatClass(minutes: number) {
    if (minutes >= 480) return "bg-amber-400 text-white";
    if (minutes >= 240) return "bg-amber-200 text-amber-900";
    if (minutes >= 60) return "bg-amber-100 text-amber-800";
    return "bg-amber-50 text-amber-700";
}

/** 일별 칸 요일 색 — 일·공휴일 빨강, 토 파랑 */
function dayTone(ymd: string, holidays?: ReadonlySet<string>) {
    const wd = ymdWeekday(ymd);
    if (wd === 0 || isHoliday(ymd, holidays)) return "text-red-500";
    if (wd === 6) return "text-blue-500";
    return "text-stone-600";
}

function rangeLabel(start: string | null, end: string | null) {
    if (!start || !end) return "날짜 없음";
    return start === end ? md(start) : `${md(start)}~${md(end)}`;
}

type Props = {
    /** 본인 업무 (전 기간) */
    tasks: Task[];
    teamId: string | null;
    canEditTask: (task: Task) => boolean;
    onEditTask: (task: Task) => void;
    onToast: (message: string) => void;
};

const NO_PROJECT = "(프로젝트 없음)";

const selectCommon = {
    isClearable: true,
    isSearchable: true,
    styles: taskFilterProjectSelectStyles,
    noOptionsMessage: () => "프로젝트가 없어요",
} as const;

/**
 * 공수 달력 + 프로젝트별 월 공수 목록.
 * 달력 선택(내 전체 프로젝트)과 목록 선택(그 달 프로젝트)은 따로 거른다.
 * 목록에서 프로젝트를 펼치면 달력 선택도 그 프로젝트로 바뀐다 (프로젝트별 달력에 옮겨 적기 쉬운 모양).
 * PC 는 2열 — 달력이 스크롤을 따라온다. 귀속 규칙은 effortAttribution.
 */
export default function EffortCalendar({ tasks, teamId, canEditTask, onEditTask, onToast }: Props) {
    const [calProj, setCalProj] = useState("");
    const [listProj, setListProj] = useState("");
    const [openProj, setOpenProj] = useState("");
    const [month, setMonth] = useState(() => new Date());
    const [selectedDay, setSelectedDay] = useState<string | null>(null);
    const [picker, setPicker] = useState<"year" | "month" | null>(null);
    const calendarRef = useRef<HTMLDivElement>(null);

    const year = month.getFullYear();
    const monthIndex = month.getMonth();
    const lastDate = new Date(year, monthIndex + 1, 0).getDate();
    const monthStart = `${year}-${pad2(monthIndex + 1)}-01`;
    const monthEnd = `${year}-${pad2(monthIndex + 1)}-${pad2(lastDate)}`;
    const monthLabel = `${year}년 ${monthIndex + 1}월`;
    const holidays = useHolidays(teamId, year);

    const monthAll = useMemo(() => monthEffort(tasks, monthStart, monthEnd, holidays.dates), [tasks, monthStart, monthEnd, holidays.dates]);
    // 달력 선택 — 내 전체 프로젝트
    const calProjectOptions = useMemo(
        () =>
            [...new Set(tasks.map((t) => t.proj || NO_PROJECT))]
                .sort((a, b) => a.localeCompare(b, "ko"))
                .map((p) => ({ value: p, label: p })),
        [tasks],
    );
    const calTasks = useMemo(
        () => (calProj ? tasks.filter((t) => (t.proj || NO_PROJECT) === calProj) : tasks),
        [tasks, calProj],
    );
    const calendarEffort = useMemo(
        () => (calProj ? monthEffort(calTasks, monthStart, monthEnd, holidays.dates) : monthAll),
        [calProj, calTasks, monthStart, monthEnd, holidays.dates, monthAll],
    );

    // 목록 선택 — 그 달에 공수가 있는 프로젝트만. 달을 옮겨 없는 프로젝트가 되면 전체로 본다
    const listProjectOptions = monthAll.projects
        .map((p) => p.proj)
        .sort((a, b) => a.localeCompare(b, "ko"))
        .map((p) => ({ value: p, label: p }));
    const activeListProj = listProjectOptions.some((o) => o.value === listProj) ? listProj : "";
    const listEntry = monthAll.projects.find((p) => p.proj === activeListProj);
    const visibleProjects = listEntry ? [listEntry] : monthAll.projects;
    // 색은 그 달 공수 순서로 고정 — 목록을 걸러도 같은 프로젝트는 같은 색
    const colorOf = new Map(monthAll.projects.map((p, i) => [p.proj, projectColor(i)]));

    // 달력 그리드 (일요일 시작)
    const weeks: (number | null)[][] = [];
    let week: (number | null)[] = Array(new Date(year, monthIndex, 1).getDay()).fill(null);
    for (let d = 1; d <= lastDate; d++) {
        week.push(d);
        if (week.length === 7) {
            weeks.push(week);
            week = [];
        }
    }
    if (week.length > 0) {
        while (week.length < 7) week.push(null);
        weeks.push(week);
    }

    function moveMonth(next: Date) {
        setMonth(next);
        setSelectedDay(null);
        setPicker(null);
    }

    function changeCalProj(proj: string) {
        setCalProj(proj);
        setSelectedDay(null);
    }

    /** 목록 펼치기 — 펼칠 때 달력도 그 프로젝트로 */
    function toggleProject(proj: string) {
        if (openProj === proj) {
            setOpenProj("");
            return;
        }
        setOpenProj(proj);
        changeCalProj(proj);
        // 1열(모바일)에서는 바뀐 달력이 화면 밖이라 위로 올려 보여 준다
        if (typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches) {
            calendarRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        }
    }

    const daySegments = selectedDay
        ? calTasks.flatMap((t) =>
              taskEffortSegments(t, holidays.dates)
                  .map((seg) => ({ seg, minutes: seg.days.find((d) => d.date === selectedDay)?.minutes ?? 0 }))
                  .filter((x) => x.minutes > 0),
          )
        : [];

    function copySummary() {
        const targets = listEntry ? [listEntry] : monthAll.projects;
        const total = targets.reduce((s, p) => s + p.minutes, 0);
        const lines = [`${monthLabel} 공수 · 합계 ${formatDuration(total)}`];
        for (const p of targets) {
            lines.push("", `[${p.proj}] ${formatDuration(p.minutes)}`);
            for (const d of p.daily) lines.push(`${md(d.date)}\t${formatDuration(d.minutes)}`);
        }
        void navigator.clipboard.writeText(lines.join("\n")).then(
            () => onToast(listEntry ? `${listEntry.proj} 일별 공수가 복사되었어요` : "프로젝트별 일별 공수가 복사되었어요"),
            () => onToast("복사에 실패했어요"),
        );
    }

    return (
        <div className="lg:grid lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start lg:gap-4">
            {/* ── 달력 (PC 는 스크롤을 따라온다) ── */}
            <div ref={calendarRef} className="mb-3 scroll-mt-16 lg:sticky lg:top-16 lg:mb-0">
                <div className="bg-white rounded-xl border border-stone-200 overflow-hidden">
                    {/* 달력 프로젝트 선택 */}
                    <div className="px-4 pt-3 pb-1">
                        <Select
                            {...selectCommon}
                            options={calProjectOptions}
                            value={calProj ? { value: calProj, label: calProj } : null}
                            onChange={(opt) => changeCalProj(opt?.value ?? "")}
                            placeholder={`전체 프로젝트 · ${formatDuration(monthAll.minutes)}`}
                            menuPortalTarget={typeof document !== "undefined" ? document.body : null}
                        />
                    </div>

                    {/* 월 이동 (연도·월 피커) */}
                    <div className="relative flex items-center justify-between px-4 py-1">
                        <button type="button" onClick={() => moveMonth(new Date(year, monthIndex - 1, 1))} className="p-1 text-stone-400 hover:text-stone-700" aria-label="이전 달">
                            <i className="ri-arrow-left-s-line text-base" aria-hidden />
                        </button>
                        <div className="flex items-center gap-0.5">
                            <button type="button" onClick={() => setPicker((v) => (v === "year" ? null : "year"))} className="px-1 text-sm font-bold text-stone-800 hover:text-amber-600">{year}년</button>
                            <button type="button" onClick={() => setPicker((v) => (v === "month" ? null : "month"))} className="px-1 text-sm font-bold text-stone-800 hover:text-amber-600">{monthIndex + 1}월</button>
                        </div>
                        <button type="button" onClick={() => moveMonth(new Date(year, monthIndex + 1, 1))} className="p-1 text-stone-400 hover:text-stone-700" aria-label="다음 달">
                            <i className="ri-arrow-right-s-line text-base" aria-hidden />
                        </button>
                        {picker === "year" && (
                            <div className="absolute left-1/2 top-10 z-20 w-56 -translate-x-1/2 rounded-xl border border-stone-200 bg-white p-3 shadow-lg">
                                <div className="grid grid-cols-3 gap-1.5">
                                    {Array.from({ length: 11 }, (_, i) => 2020 + i).map((y) => (
                                        <button key={y} type="button" onClick={() => moveMonth(new Date(y, monthIndex, 1))}
                                            className={`rounded-lg py-1.5 text-xs font-medium transition-all ${y === year ? "bg-amber-500 text-white" : "text-stone-600 hover:bg-amber-50 hover:text-amber-700"}`}
                                        >{y}</button>
                                    ))}
                                </div>
                            </div>
                        )}
                        {picker === "month" && (
                            <div className="absolute left-1/2 top-10 z-20 w-56 -translate-x-1/2 rounded-xl border border-stone-200 bg-white p-3 shadow-lg">
                                <div className="grid grid-cols-4 gap-1.5">
                                    {MONTH_NAMES.map((name, i) => (
                                        <button key={name} type="button" onClick={() => moveMonth(new Date(year, i, 1))}
                                            className={`rounded-lg py-1.5 text-xs font-medium transition-all ${i === monthIndex ? "bg-amber-500 text-white" : "text-stone-600 hover:bg-amber-50 hover:text-amber-700"}`}
                                        >{name}</button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* 달력 */}
                    <div className="px-3 pb-2">
                        <div className="grid grid-cols-7 text-center text-[11px] font-bold text-stone-400 mb-1">
                            {WEEKDAYS.map((wd) => (
                                <span key={wd} className="py-1">{wd}</span>
                            ))}
                        </div>
                        {weeks.map((wk, wi) => (
                            <div key={wi} className="grid grid-cols-7 text-center">
                                {wk.map((day, di) => {
                                    if (day === null) return <span key={di} className="min-h-[3.5rem]" />;
                                    const key = `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
                                    const holiday = isHoliday(key, holidays.dates);
                                    const off = di === 0 || di === 6 || holiday;
                                    const cell = calendarEffort.days.get(key);
                                    // 8시간 초과는 하루 전체 기준 — 프로젝트를 골라도 전체 합계로 판정
                                    const dayTotal = monthAll.days.get(key)?.minutes ?? 0;
                                    const over = !!cell && dayTotal > DAY_LIMIT_MINUTES;
                                    const isSelected = selectedDay === key;
                                    return (
                                        <button
                                            key={di}
                                            type="button"
                                            disabled={!cell}
                                            onClick={() => setSelectedDay(isSelected ? null : key)}
                                            title={over ? `이날 전체 ${formatDuration(dayTotal)} — 하루 ${formatDuration(DAY_LIMIT_MINUTES)}를 넘어요. 공수가 겹치게 입력됐는지 확인해 주세요` : undefined}
                                            className={`flex flex-col items-center justify-start py-1.5 min-h-[3.5rem] rounded-lg transition-colors ${isSelected ? "bg-amber-50 ring-1 ring-amber-400" : cell ? "hover:bg-stone-50 cursor-pointer" : "cursor-default"} ${off && !cell ? "opacity-40" : ""}`}
                                        >
                                            <span className={`flex items-center gap-px text-[13px] font-medium ${di === 0 || holiday ? "text-red-400" : di === 6 ? "text-blue-400" : "text-stone-600"}`}>
                                                {day}
                                                {holiday && <i className="ri-calendar-event-line text-[11px]" aria-label="공휴일" />}
                                            </span>
                                            {cell && (
                                                <span className={`mt-1 rounded px-1 py-0.5 text-[11px] font-bold leading-tight [word-break:auto-phrase] ${over ? "bg-red-500 text-white" : cell.estimated ? "bg-amber-100 text-amber-700" : "bg-amber-500 text-white"}`}>
                                                    {cell.estimated ? "≈" : ""}{formatDuration(cell.minutes)}
                                                </span>
                                            )}
                                        </button>
                                    );
                                })}
                            </div>
                        ))}
                        {/* 범례 */}
                        <div className="mt-2 rounded-lg bg-sky-50 px-3 py-2">
                            <p className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold text-sky-800">
                                <i className="ri-information-line text-sm" aria-hidden />
                                달력 보는 법
                            </p>
                            <ul className="space-y-1 text-[11px] text-stone-600">
                                <li className="flex items-center gap-2">
                                    <span className="w-12 shrink-0 rounded bg-amber-500 px-1 py-px text-center font-bold text-white">2시간</span>
                                    그날 하루짜리 공수
                                </li>
                                <li className="flex items-center gap-2">
                                    <span className="w-12 shrink-0 rounded bg-amber-100 px-1 py-px text-center font-bold text-amber-700">≈1시간</span>
                                    여러 날 공수를 근무일(주말·공휴일 제외)에 나눈 값
                                </li>
                                <li className="flex items-center gap-2">
                                    <span className="w-12 shrink-0 rounded bg-red-500 px-1 py-px text-center font-bold text-white">9시간</span>
                                    하루 {formatDuration(DAY_LIMIT_MINUTES)} 초과 — 공수가 겹치게 입력됐는지 확인
                                </li>
                                {holidays.source && (
                                    <li className="flex items-center gap-2">
                                        <span className="flex w-12 shrink-0 justify-center text-red-400">
                                            <i className="ri-calendar-event-line text-sm" aria-hidden />
                                        </span>
                                        공휴일 (기준: {holidays.source === "google" ? "Google 캘린더 + 기본 목록" : "기본 목록"})
                                    </li>
                                )}
                            </ul>
                        </div>
                    </div>

                    {/* 선택한 날짜 */}
                    {selectedDay && daySegments.length > 0 && (
                        <div className="border-t border-stone-200 px-4 py-3">
                            <p className="text-[13px] font-bold text-stone-600 mb-1.5">
                                {md(selectedDay)} · {formatDuration(daySegments.reduce((s, x) => s + x.minutes, 0))}
                            </p>
                            <div className="divide-y divide-stone-100">
                                {daySegments.map(({ seg, minutes }, i) => (
                                    <SegmentRow key={`${seg.task.id}-${i}`} seg={seg} minutes={minutes} showProject={!calProj} currentMonth={monthStart.slice(0, 7)} canEdit={canEditTask(seg.task)} onEdit={onEditTask} />
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* ── 프로젝트 목록 ── */}
            <div>
                {/* 목록 프로젝트 선택 — 그 달에 한 프로젝트만 */}
                {monthAll.projects.length > 0 && (
                    <div className="mb-2">
                        <Select
                            {...selectCommon}
                            options={listProjectOptions}
                            value={activeListProj ? { value: activeListProj, label: activeListProj } : null}
                            onChange={(opt) => setListProj(opt?.value ?? "")}
                            placeholder={`전체 프로젝트 (${monthIndex + 1}월 ${listProjectOptions.length}개)`}
                            menuPortalTarget={typeof document !== "undefined" ? document.body : null}
                        />
                    </div>
                )}

                {/* 월 요약 — 막대를 눌러도 프로젝트 선택 */}
                <div className="bg-white rounded-xl border border-stone-200 px-4 py-3.5 mb-2">
                    <div className="flex items-end justify-between gap-3">
                        <div>
                            <p className="text-[11px] font-semibold text-stone-400">{monthLabel} 공수</p>
                            <p className="mt-0.5 text-2xl font-bold tabular-nums text-stone-900">{formatDuration(monthAll.minutes)}</p>
                        </div>
                        <p className="pb-1 text-right text-[11px] leading-relaxed text-stone-400">
                            프로젝트 {monthAll.projects.length}개 · 작업일 {monthAll.days.size}일
                            {monthAll.undated.length > 0 && (
                                <>
                                    <br />
                                    <span className="font-semibold text-amber-600">날짜 없음 {monthAll.undated.length}건</span>
                                </>
                            )}
                        </p>
                    </div>
                    {monthAll.minutes > 0 && (
                        <div className="mt-3 flex h-2.5 gap-px overflow-hidden rounded-full bg-stone-100">
                            {monthAll.projects.map((p) => (
                                <button
                                    key={p.proj}
                                    type="button"
                                    onClick={() => toggleProject(p.proj)}
                                    className={`${colorOf.get(p.proj)?.bar} transition-opacity ${calProj && calProj !== p.proj ? "opacity-30" : ""}`}
                                    style={{ width: `${(p.minutes / monthAll.minutes) * 100}%` }}
                                    title={`${p.proj} ${formatDuration(p.minutes)}`}
                                    aria-label={`${p.proj} 선택`}
                                />
                            ))}
                        </div>
                    )}
                </div>

                {monthAll.projects.length === 0 ? (
                    <p className="bg-white rounded-xl border border-stone-200 px-4 py-6 text-center text-[13px] text-stone-400">해당 월에 공수가 없어요</p>
                ) : (
                    <div className="bg-white rounded-xl border border-stone-200 divide-y divide-stone-100 overflow-hidden">
                        {visibleProjects.map((p) => {
                            const open = openProj === p.proj || !!listEntry;
                            return (
                                <div key={p.proj} className={open ? "bg-amber-50/40" : ""}>
                                    <button
                                        type="button"
                                        onClick={() => toggleProject(p.proj)}
                                        aria-expanded={open}
                                        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-stone-50"
                                    >
                                        <span className="flex min-w-0 items-center gap-1.5">
                                            <span className={`size-2 shrink-0 rounded-full ${colorOf.get(p.proj)?.bar}`} aria-hidden />
                                            <span className={`truncate text-[13px] ${open ? "font-bold text-stone-900" : "font-semibold text-stone-800"}`}>{p.proj}</span>
                                        </span>
                                        <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
                                            <span className="text-[13px] font-bold text-stone-900">{formatDuration(p.minutes)}</span>
                                            <span className="w-8 text-right text-[11px] text-stone-400">{Math.round((p.minutes / monthAll.minutes) * 100)}%</span>
                                            <i className={`ri-arrow-down-s-line text-base text-stone-400 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
                                        </span>
                                    </button>
                                    {open && (
                                        <div className="px-4 pb-3">
                                            {/* 일별 — 날짜별 입력에 그대로 옮기는 칸, 많은 날일수록 진하게 */}
                                            <div className="grid grid-cols-[repeat(auto-fill,minmax(3.5rem,1fr))] gap-1">
                                                {p.daily.map((d) => (
                                                    <div key={d.date} className={`flex flex-col items-center rounded-lg py-1 ${heatClass(d.minutes)}`}>
                                                        <span className={`text-[10px] font-semibold tabular-nums ${d.minutes >= 480 ? "text-white" : dayTone(d.date, holidays.dates)}`}>
                                                            {md(d.date)} {WEEKDAYS[ymdWeekday(d.date)]}
                                                        </span>
                                                        <span className="text-center text-[11px] font-bold tabular-nums [word-break:auto-phrase]">{formatDuration(d.minutes)}</span>
                                                    </div>
                                                ))}
                                            </div>
                                            <div className="mt-2.5 border-t border-stone-100 pt-1 divide-y divide-stone-50">
                                                {p.rows.map(({ segment, monthMinutes }, i) => (
                                                    <SegmentRow key={`${segment.task.id}-${i}`} seg={segment} minutes={monthMinutes} currentMonth={monthStart.slice(0, 7)} canEdit={canEditTask(segment.task)} onEdit={onEditTask} />
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}

                {monthAll.undated.length > 0 && (
                    <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
                        <p className="text-[13px] font-semibold text-amber-800">
                            ⚠ 날짜 없는 공수 {monthAll.undated.length}건 · {formatDuration(monthAll.undated.reduce((s, x) => s + x.minutes, 0))}
                        </p>
                        <p className="mt-0.5 text-[11px] text-amber-700">일정을 넣어야 월 공수에 들어가요. 눌러서 바로 수정할 수 있어요.</p>
                        <div className="mt-1.5 divide-y divide-amber-100">
                            {monthAll.undated.map((seg, i) => (
                                <SegmentRow key={`${seg.task.id}-${i}`} seg={seg} minutes={seg.minutes} showProject currentMonth={monthStart.slice(0, 7)} canEdit={canEditTask(seg.task)} onEdit={onEditTask} />
                            ))}
                        </div>
                    </div>
                )}

                {monthAll.projects.length > 0 && (
                    <button
                        type="button"
                        onClick={copySummary}
                        className="mt-3 w-full py-2.5 text-[13px] font-medium text-stone-600 bg-white border border-stone-200 rounded-xl hover:bg-stone-50 transition-colors"
                    >
                        <i className="ri-file-copy-line mr-1" aria-hidden />
                        {listEntry ? `${listEntry.proj} 일별 복사` : "프로젝트별 일별 복사"}
                    </button>
                )}
            </div>
        </div>
    );
}

function SegmentRow({
    seg,
    minutes,
    showProject = false,
    currentMonth,
    canEdit,
    onEdit,
}: {
    seg: ReturnType<typeof taskEffortSegments>[number];
    minutes: number;
    showProject?: boolean;
    /** 보고 있는 달 (YYYY-MM) — 월별 나눔에서 강조 */
    currentMonth: string;
    canEdit: boolean;
    onEdit: (task: Task) => void;
}) {
    const partial = minutes < seg.minutes;
    // 월에 걸친 업무 — 나머지가 어느 달로 갔는지 같이 보여 준다
    const months = monthBreakdown(seg.days);
    return (
        <button
            type="button"
            onClick={() => canEdit && onEdit(seg.task)}
            className={`grid w-full grid-cols-[4.75rem_1fr_auto] items-start gap-2 rounded-md px-1 py-1.5 text-left ${canEdit ? "hover:bg-stone-50 cursor-pointer" : "cursor-default"}`}
        >
            <span className="pt-0.5 text-[11px] tabular-nums text-stone-400">{rangeLabel(seg.start, seg.end)}</span>
            <span className="min-w-0">
                <span className="block truncate text-[13px] text-stone-700">
                    {showProject && <span className="mr-1 font-semibold text-stone-500">{seg.task.proj}</span>}
                    {seg.label || "(내용 없음)"}
                </span>
                {months.length > 1 && (
                    <span className="mt-1 flex flex-wrap items-center gap-1 text-[11px] tabular-nums">
                        <span className="text-stone-400">총 {formatDuration(seg.minutes)} 중</span>
                        {months.map((m) =>
                            m.month === currentMonth ? (
                                <span key={m.month} className="rounded bg-amber-100 px-1.5 py-px font-semibold text-amber-800">
                                    이번 달 {formatDuration(m.minutes)}
                                </span>
                            ) : (
                                <span key={m.month} className="rounded bg-stone-100 px-1.5 py-px text-stone-500">
                                    {Number(m.month.slice(5))}월 {formatDuration(m.minutes)}
                                </span>
                            ),
                        )}
                    </span>
                )}
            </span>
            <span className="shrink-0 text-right tabular-nums">
                <span className="text-[13px] font-semibold text-stone-800">{formatDuration(minutes)}</span>
                {partial && months.length <= 1 && <span className="ml-0.5 text-[11px] text-stone-400">/{formatDuration(seg.minutes)}</span>}
            </span>
        </button>
    );
}
