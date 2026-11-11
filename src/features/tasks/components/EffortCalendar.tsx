"use client";

import { useMemo, useState } from "react";
import Select from "react-select";
import type { Task } from "@/shared/types";
import { taskFilterProjectSelectStyles } from "@/shared/styles/reactSelectStyles";
import { isHoliday, ymdWeekday } from "@/shared/utils/holidays";
import { formatHours, monthEffort, taskEffortSegments } from "../effortAttribution";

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

/** 달력 칸 — 1시간 미만은 분으로 (0.17h 대신 10분) */
function formatCellMinutes(minutes: number) {
    return minutes < 60 ? `${minutes}분` : formatHours(minutes);
}

/** 일별 칸 요일 색 — 일·공휴일 빨강, 토 파랑 */
function dayTone(ymd: string) {
    const wd = ymdWeekday(ymd);
    if (wd === 0 || isHoliday(ymd)) return "text-red-400";
    if (wd === 6) return "text-blue-400";
    return "text-stone-400";
}

function rangeLabel(start: string | null, end: string | null) {
    if (!start || !end) return "날짜 없음";
    return start === end ? md(start) : `${md(start)}~${md(end)}`;
}

type Props = {
    /** 본인 업무 (전 기간) */
    tasks: Task[];
    canEditTask: (task: Task) => boolean;
    onEditTask: (task: Task) => void;
    onToast: (message: string) => void;
};

/**
 * 공수 달력 + 프로젝트별 월 공수 목록.
 * 귀속 규칙은 effortAttribution (근무일 균등 배분, 세부 항목 일정 우선).
 */
export default function EffortCalendar({ tasks, canEditTask, onEditTask, onToast }: Props) {
    const [proj, setProj] = useState("");
    const [month, setMonth] = useState(() => new Date());
    const [selectedDay, setSelectedDay] = useState<string | null>(null);
    const [picker, setPicker] = useState<"year" | "month" | null>(null);

    const year = month.getFullYear();
    const monthIndex = month.getMonth();
    const lastDate = new Date(year, monthIndex + 1, 0).getDate();
    const monthStart = `${year}-${pad2(monthIndex + 1)}-01`;
    const monthEnd = `${year}-${pad2(monthIndex + 1)}-${pad2(lastDate)}`;
    const monthLabel = `${year}년 ${monthIndex + 1}월`;

    const projectOptions = useMemo(
        () =>
            [...new Set(tasks.map((t) => t.proj).filter(Boolean))]
                .sort((a, b) => a.localeCompare(b, "ko"))
                .map((p) => ({ value: p, label: p })),
        [tasks],
    );
    const filtered = useMemo(() => (proj ? tasks.filter((t) => t.proj === proj) : tasks), [tasks, proj]);
    const effort = useMemo(() => monthEffort(filtered, monthStart, monthEnd), [filtered, monthStart, monthEnd]);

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

    const daySegments = selectedDay
        ? filtered.flatMap((t) =>
              taskEffortSegments(t)
                  .map((seg) => ({ seg, minutes: seg.days.find((d) => d.date === selectedDay)?.minutes ?? 0 }))
                  .filter((x) => x.minutes > 0),
          )
        : [];

    function copySummary() {
        const lines = [`${monthLabel} 공수 · 합계 ${formatHours(effort.minutes)}`];
        for (const p of effort.projects) {
            lines.push("", `[${p.proj}] ${formatHours(p.minutes)}`);
            for (const d of p.daily) lines.push(`${md(d.date)}\t${formatHours(d.minutes)}`);
        }
        void navigator.clipboard.writeText(lines.join("\n")).then(
            () => onToast("프로젝트별 일별 공수가 복사되었어요"),
            () => onToast("복사에 실패했어요"),
        );
    }

    return (
        <div>
            <div className="bg-white rounded-xl border border-stone-200 mb-3 overflow-hidden">
                {/* 프로젝트 선택 */}
                <div className="px-4 pt-3 pb-2">
                    <Select
                        options={projectOptions}
                        value={proj ? { value: proj, label: proj } : null}
                        onChange={(opt) => setProj(opt?.value ?? "")}
                        placeholder="전체 프로젝트"
                        isClearable
                        isSearchable
                        styles={taskFilterProjectSelectStyles}
                        menuPortalTarget={typeof document !== "undefined" ? document.body : null}
                        noOptionsMessage={() => "프로젝트가 없어요"}
                    />
                </div>

                {/* 월 이동 (연도·월 피커) */}
                <div className="relative flex items-center justify-between px-4 py-1.5">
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
                        <div className="absolute left-1/2 top-8 z-10 w-56 -translate-x-1/2 rounded-xl border border-stone-200 bg-white p-3 shadow-lg">
                            <div className="grid grid-cols-3 gap-1.5">
                                {Array.from({ length: 11 }, (_, i) => 2020 + i).map((y) => (
                                    <button key={y} type="button" onClick={() => moveMonth(new Date(y, monthIndex, 1))}
                                        className={`rounded-lg py-1.5 text-sm font-medium transition-all ${y === year ? "bg-amber-500 text-white" : "text-stone-600 hover:bg-amber-50 hover:text-amber-700"}`}
                                    >{y}</button>
                                ))}
                            </div>
                        </div>
                    )}
                    {picker === "month" && (
                        <div className="absolute left-1/2 top-8 z-10 w-56 -translate-x-1/2 rounded-xl border border-stone-200 bg-white p-3 shadow-lg">
                            <div className="grid grid-cols-4 gap-1.5">
                                {MONTH_NAMES.map((name, i) => (
                                    <button key={name} type="button" onClick={() => moveMonth(new Date(year, i, 1))}
                                        className={`rounded-lg py-1.5 text-sm font-medium transition-all ${i === monthIndex ? "bg-amber-500 text-white" : "text-stone-600 hover:bg-amber-50 hover:text-amber-700"}`}
                                    >{name}</button>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                {/* 달력 */}
                <div className="px-3 pb-2">
                    <div className="grid grid-cols-7 text-center text-xs font-bold text-stone-400 mb-1">
                        {WEEKDAYS.map((wd) => (
                            <span key={wd} className="py-1">{wd}</span>
                        ))}
                    </div>
                    {weeks.map((wk, wi) => (
                        <div key={wi} className="grid grid-cols-7 text-center">
                            {wk.map((day, di) => {
                                if (day === null) return <span key={di} className="min-h-[3.5rem]" />;
                                const key = `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
                                const off = di === 0 || di === 6 || isHoliday(key);
                                const cell = effort.days.get(key);
                                const over = !!cell && cell.minutes > DAY_LIMIT_MINUTES;
                                const isSelected = selectedDay === key;
                                return (
                                    <button
                                        key={di}
                                        type="button"
                                        disabled={!cell}
                                        onClick={() => setSelectedDay(isSelected ? null : key)}
                                        title={over ? `하루 ${formatHours(DAY_LIMIT_MINUTES)}를 넘어요 — 공수가 겹치게 입력됐는지 확인해 주세요` : undefined}
                                        className={`flex flex-col items-center justify-start py-1.5 min-h-[3.5rem] rounded-lg transition-colors ${isSelected ? "bg-amber-50 ring-1 ring-amber-400" : cell ? "hover:bg-stone-50 cursor-pointer" : "cursor-default"} ${off && !cell ? "opacity-40" : ""}`}
                                    >
                                        <span className={`text-sm font-medium ${di === 0 || isHoliday(key) ? "text-red-400" : di === 6 ? "text-blue-400" : "text-stone-600"}`}>
                                            {day}
                                        </span>
                                        {cell && (
                                            <span className={`mt-1 rounded px-1 py-0.5 text-xs font-bold leading-tight ${over ? "bg-red-500 text-white" : cell.estimated ? "bg-amber-100 text-amber-700" : "bg-amber-500 text-white"}`}>
                                                {cell.estimated ? "≈" : ""}{formatCellMinutes(cell.minutes)}
                                            </span>
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    ))}
                    <p className="mt-1 px-1 text-xs text-stone-400">
                        ≈ 여러 날에 걸친 공수를 근무일(주말·공휴일 제외)에 나눈 값 · 빨간색은 하루 {formatHours(DAY_LIMIT_MINUTES)} 초과
                    </p>
                </div>

                {/* 선택한 날짜 */}
                {selectedDay && daySegments.length > 0 && (
                    <div className="border-t border-stone-200 px-4 py-3">
                        <p className="text-sm font-bold text-stone-500 mb-2">
                            {md(selectedDay)} · {formatHours(daySegments.reduce((s, x) => s + x.minutes, 0))}
                        </p>
                        <div className="divide-y divide-stone-100">
                            {daySegments.map(({ seg, minutes }, i) => (
                                <SegmentRow key={`${seg.task.id}-${i}`} seg={seg} minutes={minutes} showProject canEdit={canEditTask(seg.task)} onEdit={onEditTask} />
                            ))}
                        </div>
                    </div>
                )}
            </div>

            {/* 프로젝트별 월 공수 */}
            <div className="bg-white rounded-xl border border-stone-200 overflow-hidden">
                <div className="flex items-baseline justify-between px-4 py-2.5 bg-stone-50 border-b border-stone-200">
                    <span className="text-sm font-bold text-stone-500">{monthLabel} 프로젝트별 공수</span>
                    <span className="text-sm font-bold text-amber-600 tabular-nums">{formatHours(effort.minutes)}</span>
                </div>
                {effort.projects.length === 0 ? (
                    <p className="px-4 py-6 text-center text-sm text-stone-400">해당 월에 공수가 없어요</p>
                ) : (
                    effort.projects.map((p, pi) => (
                        <div key={p.proj} className={`px-4 py-3 ${pi < effort.projects.length - 1 ? "border-b border-stone-100" : ""}`}>
                            <div className="flex items-baseline justify-between gap-2">
                                <span className="text-sm font-bold text-stone-800 truncate">{p.proj}</span>
                                <span className="text-sm font-bold text-amber-600 tabular-nums shrink-0">{formatHours(p.minutes)}</span>
                            </div>
                            {/* 일별 — 날짜별 입력에 그대로 옮기는 칸 (위 날짜·아래 시간) */}
                            <p className="mt-2 mb-1 text-xs font-bold text-stone-400">일별</p>
                            <div className="grid grid-cols-[repeat(auto-fill,minmax(4rem,1fr))] gap-1">
                                {p.daily.map((d) => (
                                    <div key={d.date} className="flex flex-col items-center rounded-md border border-stone-200 bg-stone-50 py-1">
                                        <span className={`text-xs tabular-nums ${dayTone(d.date)}`}>
                                            {md(d.date)} {WEEKDAYS[ymdWeekday(d.date)]}
                                        </span>
                                        <span className="text-sm font-bold tabular-nums text-amber-600">{formatHours(d.minutes)}</span>
                                    </div>
                                ))}
                            </div>
                            <p className="mt-3 mb-1 text-xs font-bold text-stone-400">업무</p>
                            <div className="divide-y divide-stone-100">
                                {p.rows.map(({ segment, monthMinutes }, i) => (
                                    <SegmentRow key={`${segment.task.id}-${i}`} seg={segment} minutes={monthMinutes} canEdit={canEditTask(segment.task)} onEdit={onEditTask} />
                                ))}
                            </div>
                        </div>
                    ))
                )}
                {effort.undated.length > 0 && (
                    <div className="border-t border-amber-200 bg-amber-50 px-4 py-3">
                        <p className="text-sm font-bold text-amber-700">
                            ⚠ 날짜 없는 공수 {effort.undated.length}건 ({formatHours(effort.undated.reduce((s, x) => s + x.minutes, 0))}) — 일정을 넣어야 월 공수에 들어가요
                        </p>
                        <div className="mt-1.5 divide-y divide-amber-100">
                            {effort.undated.map((seg, i) => (
                                <SegmentRow key={`${seg.task.id}-${i}`} seg={seg} minutes={seg.minutes} showProject canEdit={canEditTask(seg.task)} onEdit={onEditTask} />
                            ))}
                        </div>
                    </div>
                )}
            </div>
            {effort.projects.length > 0 && (
                <button
                    type="button"
                    onClick={copySummary}
                    className="mt-3 w-full py-2.5 text-sm font-medium text-stone-500 bg-white border border-stone-200 rounded-xl hover:bg-stone-50 transition-colors"
                >
                    프로젝트별 일별 복사
                </button>
            )}
        </div>
    );
}

function SegmentRow({
    seg,
    minutes,
    showProject = false,
    canEdit,
    onEdit,
}: {
    seg: ReturnType<typeof taskEffortSegments>[number];
    minutes: number;
    showProject?: boolean;
    canEdit: boolean;
    onEdit: (task: Task) => void;
}) {
    const partial = minutes < seg.minutes;
    return (
        <button
            type="button"
            onClick={() => canEdit && onEdit(seg.task)}
            className={`grid w-full grid-cols-[6.5rem_1fr_auto] items-center gap-2.5 px-1 py-1.5 text-left ${canEdit ? "hover:bg-stone-50 cursor-pointer" : "cursor-default"}`}
        >
            {/* 날짜 — 배지로 분리 */}
            <span className="justify-self-start rounded bg-stone-100 px-1.5 py-0.5 text-sm font-medium tabular-nums text-stone-500">
                {rangeLabel(seg.start, seg.end)}
            </span>
            <span className="min-w-0 truncate text-sm text-stone-700">
                {showProject && <b className="mr-1 font-medium text-stone-500">{seg.task.proj}</b>}
                {seg.label || "(내용 없음)"}
            </span>
            {/* 시간 — 오른쪽 정렬, 이 달 몫 / 전체 */}
            <span className="text-right shrink-0 tabular-nums leading-tight">
                <span className="block text-sm font-bold text-amber-600">{formatHours(minutes)}</span>
                {partial && <span className="block text-xs text-stone-400">전체 {formatHours(seg.minutes)}</span>}
            </span>
        </button>
    );
}
