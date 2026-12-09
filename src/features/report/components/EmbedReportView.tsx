"use client";

import { useState } from "react";
import {
    STATUS_BRIEF_GROUPS,
    TYPE_TEXT_COLOR,
    buildBriefProjects,
    buildBriefSections,
    cardStatusTagColor,
    isDoneTagged,
    taskCardLines,
    type BriefProject,
    type BriefSectionView,
    type BriefTask,
    type CardLine,
} from "@/features/report/briefCards";

/**
 * 노션 임베드 업무 카드 화면 (docs/adr/리포트-노션-임베드.md)
 * - 카테고리별·담당자별 전환은 브라우저 안에서만 한다 (요청·레이트리밋 없음)
 * - iframe 폭(노션 블록 폭)이 넓으면 칸을 나란히, 좁으면 한 줄로 떨어뜨린다
 * - 줄은 React 요소로 그린다 — HTML 문자열을 넣지 않는다
 */

const VIEWS: { key: BriefSectionView; label: string }[] = [
    { key: "type", label: "카테고리별" },
    { key: "member", label: "담당자별" },
];

type BriefTaskProject = BriefProject<BriefTask>;

export function EmbedReportView({ tasks }: { tasks: BriefTask[] }) {
    const [view, setView] = useState<BriefSectionView>("type");
    const sections = buildBriefSections(tasks, view);

    return (
        <div className="space-y-3">
            <div className="inline-flex rounded-lg border border-stone-200 bg-white p-0.5 text-xs">
                {VIEWS.map((v) => (
                    <button
                        key={v.key}
                        type="button"
                        aria-pressed={view === v.key}
                        onClick={() => setView(v.key)}
                        className={`rounded-md px-3 py-1 font-medium ${
                            view === v.key ? "bg-stone-800 text-white" : "text-stone-500 hover:text-stone-800"
                        }`}
                    >
                        {v.label}
                    </button>
                ))}
            </div>

            <div className="grid items-start gap-3 md:grid-cols-2">
                {sections.map((section) => (
                    <section
                        key={section.key}
                        className="overflow-hidden rounded-xl border border-stone-200 bg-white"
                    >
                        <h2 className="flex items-center gap-1.5 border-b border-stone-100 px-4 py-3">
                            <span className={`text-sm font-bold ${section.labelClass}`}>{section.label}</span>
                            <span className="text-xs text-stone-400">{section.tasks.length}건</span>
                        </h2>
                        <StatusGroups projects={buildBriefProjects(section.tasks)} />
                    </section>
                ))}
            </div>
        </div>
    );
}

/** 상태 → 프로젝트 (리포트 화면 카드와 같은 묶음·순서) */
function StatusGroups({ projects }: { projects: BriefTaskProject[] }) {
    return STATUS_BRIEF_GROUPS.map((g, r) => {
        const projs = projects.filter((p) => p.bucket === r);
        if (!projs.length) return null;
        return (
            <div key={g.key}>
                <div className="flex items-center gap-1.5 px-4 pb-1 pt-3">
                    <span className="text-base">{g.emoji}</span>
                    <span className="text-sm font-semibold text-stone-600">{g.key}</span>
                    <span className="text-sm text-stone-400">{projs.length}</span>
                </div>
                <div className="divide-y divide-stone-100">
                    {projs.map((p) => (
                        <ProjectCard key={p.proj} project={p} />
                    ))}
                </div>
            </div>
        );
    });
}

function ProjectCard({ project: p }: { project: BriefTaskProject }) {
    return (
        <div className="space-y-3 p-4">
            <p className="text-[13px] font-bold text-stone-800">
                {p.starred && <span className="mr-1" title="핵심 프로젝트">⭐</span>}
                {p.type && (
                    <span className={TYPE_TEXT_COLOR[p.type] ?? "text-stone-500"}>[{p.type}] </span>
                )}
                {p.proj}
                {p.members.length > 0 && (
                    <span className="ml-1 font-medium text-stone-400">@{p.members.join(", ")}</span>
                )}
            </p>
            {p.tasks.map((t) => {
                const lines = taskCardLines(t);
                return (
                    <div key={t.id} className="space-y-2">
                        {isDoneTagged(p, t) && (
                            <span className="inline-block rounded bg-stone-100 px-1.5 py-0.5 text-[11px] font-medium text-stone-500">
                                완료
                            </span>
                        )}
                        {lines.length > 0 && (
                            <p className="rounded-lg border border-stone-200 bg-stone-50 px-2 py-2 text-sm">
                                {lines.map((line, i) => (
                                    <span key={i} className="block">
                                        <CardLineText line={line} />
                                    </span>
                                ))}
                            </p>
                        )}
                    </div>
                );
            })}
        </div>
    );
}

/** 리포트 카드 HTML(contentToCardHtml)과 같은 표기를 React 요소로 */
function CardLineText({ line }: { line: CardLine }) {
    if (line.kind === "issue") {
        return (
            <span className="pl-4">
                ⚠️ <BoldText text={line.text} />
            </span>
        );
    }
    const color = cardStatusTagColor(line.status);
    return (
        <>
            ⇒ <BoldText text={line.text} />
            {color && (
                <span style={{ color, fontSize: 11 }}> — {line.status}</span>
            )}
        </>
    );
}

/** `**굵게**` 표기만 살린다 */
function BoldText({ text }: { text: string }) {
    return text
        .split(/\*\*([\s\S]+?)\*\*/g)
        .map((part, i) => (i % 2 === 1 ? <strong key={i} className="font-semibold">{part}</strong> : part));
}
