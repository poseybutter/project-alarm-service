"use client";

import { useState } from "react";
import {
    STATUS_BRIEF_GROUPS,
    buildBriefProjects,
    buildBriefSections,
    cardStatusTagColor,
    filterTasksByStatus,
    isDoneTagged,
    summarizeProgress,
    taskCardLines,
    type BriefProject,
    type BriefSectionView,
    type BriefTask,
    type CardLine,
} from "@/features/report/briefCards";
import ProgressOverview, { SectionProgress } from "./ProgressOverview";
import { STATUS_DOT_COLOR } from "./StatusFilterChips";

/**
 * 노션 임베드 업무 카드 화면 (docs/adr/리포트-노션-임베드.md)
 * - 맨 위 진행 요약(완료율·상태 비율·상태 카드)으로 진행 상황을 먼저 보여 주고, 상태 카드가 곧 필터다
 * - 카테고리별·담당자별 전환과 상태 필터는 브라우저 안에서만 한다 (요청·레이트리밋 없음)
 * - iframe 폭(노션 블록 폭)이 넓으면 칸을 나란히, 좁으면 한 줄로 떨어뜨린다
 * - 줄은 React 요소로 그린다 — HTML 문자열을 넣지 않는다
 * - 여백을 넉넉히 두고 테두리 대신 면 색으로 구분한다. 본문 15px, 프로젝트명 16px
 */

const VIEWS: { key: BriefSectionView; label: string }[] = [
    { key: "type", label: "카테고리별" },
    { key: "member", label: "담당자별" },
];

/** 구분 배지 — 연한 면 + 진한 글자 */
const TYPE_BADGE: Record<string, string> = {
    프로젝트: "bg-violet-50 text-violet-700",
    유지보수: "bg-red-50 text-red-700",
    고도화: "bg-green-50 text-green-700",
    접근성: "bg-sky-50 text-sky-700",
    업무지원: "bg-blue-50 text-blue-700",
};

type BriefTaskProject = BriefProject<BriefTask>;

export function EmbedReportView({ tasks }: { tasks: BriefTask[] }) {
    const [view, setView] = useState<BriefSectionView>("type");
    const [statuses, setStatuses] = useState<string[]>([]);
    const filtered = filterTasksByStatus(tasks, statuses);
    const sections = buildBriefSections(filtered, view);

    return (
        <div className="space-y-4">
            <ProgressOverview progress={summarizeProgress(tasks)} selected={statuses} onChange={setStatuses} />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                <div className="inline-flex rounded-xl bg-gray-100 p-1" role="group" aria-label="보기 기준">
                    {VIEWS.map((v) => (
                        <button
                            key={v.key}
                            type="button"
                            aria-pressed={view === v.key}
                            onClick={() => setView(v.key)}
                            className={`h-8 rounded-lg px-4 text-[15px] font-semibold transition-all ${
                                view === v.key ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-800"
                            }`}
                        >
                            {v.label}
                        </button>
                    ))}
                </div>
                {statuses.length > 0 && (
                    <p className="text-[15px] text-gray-500">
                        <span className="font-semibold text-gray-800">{statuses.join(", ")}</span>만 보는 중
                    </p>
                )}
            </div>

            {sections.length === 0 ? (
                <p className="rounded-2xl bg-gray-50 py-12 text-center text-[15px] text-gray-400">고른 상태의 업무가 없어요</p>
            ) : (
                <div className="grid items-start gap-4 md:grid-cols-2">
                    {sections.map((section) => (
                        <section key={section.key} className="rounded-2xl bg-gray-50 p-2">
                            <h2 className="flex items-center gap-2 px-3 pb-2 pt-3">
                                <span className="text-[17px] font-bold text-gray-900">{section.label}</span>
                                <span className="text-[15px] font-semibold tabular-nums text-gray-400">{section.tasks.length}</span>
                                {/* 필터 중에는 칸 완료율이 고른 상태 기준이라 헷갈려 숨긴다 */}
                                {statuses.length === 0 && <SectionProgress progress={summarizeProgress(section.tasks)} />}
                            </h2>
                            <StatusGroups projects={buildBriefProjects(section.tasks)} />
                        </section>
                    ))}
                </div>
            )}
        </div>
    );
}

/** 상태 → 프로젝트 (리포트 화면 카드와 같은 묶음·순서) */
function StatusGroups({ projects }: { projects: BriefTaskProject[] }) {
    return (
        <div className="space-y-3">
            {STATUS_BRIEF_GROUPS.map((g, r) => {
                const projs = projects.filter((p) => p.bucket === r);
                if (!projs.length) return null;
                return (
                    <div key={g.key}>
                        <div className="flex items-center gap-2 px-3 pb-2 pt-1">
                            <span className={`h-2 w-2 rounded-full ${STATUS_DOT_COLOR[g.key] ?? "bg-gray-300"}`} aria-hidden />
                            <span className="text-sm font-semibold text-gray-600">{g.key}</span>
                            <span className="text-sm tabular-nums text-gray-400">{projs.length}</span>
                        </div>
                        <div className="space-y-2">
                            {projs.map((p) => (
                                <ProjectCard key={p.proj} project={p} />
                            ))}
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

function ProjectCard({ project: p }: { project: BriefTaskProject }) {
    return (
        <article className="rounded-xl bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
            <div className="flex flex-wrap items-center gap-1.5">
                {p.type && (
                    <span className={`rounded-md px-1.5 py-0.5 text-xs font-semibold ${TYPE_BADGE[p.type] ?? "bg-gray-100 text-gray-600"}`}>
                        {p.type}
                    </span>
                )}
                {p.starred && (
                    <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-xs font-semibold text-amber-700" title="핵심 프로젝트">
                        핵심
                    </span>
                )}
            </div>
            <h3 className="mt-1.5 text-base font-bold leading-snug text-gray-900">{p.proj}</h3>
            {p.members.length > 0 && <p className="mt-0.5 text-[13px] text-gray-500">{p.members.join(", ")}</p>}
            <div className="mt-2.5 space-y-2">
                {p.tasks.map((t) => {
                    const lines = taskCardLines(t);
                    return (
                        <div key={t.id} className="space-y-1">
                            {isDoneTagged(p, t) && (
                                <span className="inline-block rounded-md bg-emerald-50 px-1.5 py-0.5 text-xs font-semibold text-emerald-700">
                                    완료
                                </span>
                            )}
                            {lines.length > 0 && (
                                <ul className="space-y-1">
                                    {lines.map((line, i) => (
                                        <CardLineItem key={i} line={line} />
                                    ))}
                                </ul>
                            )}
                        </div>
                    );
                })}
            </div>
        </article>
    );
}

/** 리포트 카드 줄 — 업무 줄은 점, 이슈 줄은 연한 주황 면으로 구분 */
function CardLineItem({ line }: { line: CardLine }) {
    if (line.kind === "issue") {
        return (
            <li className="rounded-lg bg-orange-50 px-2.5 py-1.5 text-[15px] leading-relaxed text-orange-800">
                <span className="mr-1 font-semibold">이슈</span>
                <BoldText text={line.text} />
            </li>
        );
    }
    const color = cardStatusTagColor(line.status);
    return (
        <li className="flex gap-2 text-[15px] leading-relaxed text-gray-700">
            <span className="mt-[0.6em] h-1 w-1 shrink-0 rounded-full bg-gray-400" aria-hidden />
            <span className="min-w-0">
                <BoldText text={line.text} />
                {color && (
                    <span className="ml-1.5 whitespace-nowrap text-[13px] font-medium" style={{ color }}>
                        {line.status}
                    </span>
                )}
            </span>
        </li>
    );
}

/** `**굵게**` 표기만 살린다 */
function BoldText({ text }: { text: string }) {
    return text
        .split(/\*\*([\s\S]+?)\*\*/g)
        .map((part, i) => (i % 2 === 1 ? <strong key={i} className="font-semibold text-gray-900">{part}</strong> : part));
}
