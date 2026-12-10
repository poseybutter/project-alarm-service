"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/shared/api/client";
import { fetchEmbedStudio, putEmbedStyles, type EmbedStudioData } from "@/features/report/api/embedStudioApi";
import {
    compactStyles,
    countStyledItems,
    mergePreviousStyles,
    setStyleEntry,
    type EmbedStyles,
} from "@/features/report/embedStyles";
import EmbedLinkSection from "./EmbedLinkSection";
import { EmbedReportView, type StyleTarget } from "./EmbedReportView";
import EmbedStyleInspector from "./EmbedStyleInspector";

const KIND_TO_MAP = { project: "projects", line: "lines", section: "sections" } as const;

/**
 * 임베드 모달 — 링크 관리 + 노션에 보일 화면을 그대로 미리 보며 꾸민다 (docs/adr/리포트-노션-임베드.md).
 * 이번 리포트 기간만 저장한다. 꾸밈은 임베드에만 보이고 업무 원본·앱 리포트 화면은 바뀌지 않는다.
 */
export default function EmbedStudio({ teamId, onClose }: { teamId: string; onClose: () => void }) {
    const { data, isLoading, isError, error, refetch } = useQuery({
        queryKey: ["report-embed-studio", teamId],
        queryFn: () => fetchEmbedStudio(teamId),
        // 편집 중 창 전환으로 다시 불러와 작업이 덮이지 않게
        refetchOnWindowFocus: false,
    });

    return createPortal(
        <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/40 sm:p-4" role="dialog" aria-modal="true" aria-label="임베드">
            <div className="flex w-full max-w-6xl flex-col overflow-hidden bg-white sm:rounded-2xl" style={{ fontFamily: '"Pretendard Variable", Pretendard, "SUIT Variable", system-ui, sans-serif' }}>
                {isLoading ? (
                    <Shell title="임베드" onClose={onClose}>
                        <p className="py-16 text-center text-[15px] text-gray-400">불러오는 중…</p>
                    </Shell>
                ) : isError || !data ? (
                    <Shell title="임베드" onClose={onClose}>
                        <div className="py-16 text-center">
                            <p className="text-[15px] text-gray-600">{error instanceof ApiError ? error.message : "임베드 정보를 불러오지 못했어요"}</p>
                            <button type="button" onClick={() => void refetch()} className="mt-3 h-9 rounded-lg bg-gray-900 px-4 text-sm font-semibold text-white">
                                다시 시도
                            </button>
                        </div>
                    </Shell>
                ) : (
                    // 다시 불러오면(충돌 후) 편집 상태를 새 값으로 초기화
                    <Editor key={data.updatedAt ?? "new"} teamId={teamId} data={data} onClose={onClose} onReload={() => void refetch()} />
                )}
            </div>
        </div>,
        document.body,
    );
}

function Editor({
    teamId,
    data,
    onClose,
    onReload,
}: {
    teamId: string;
    data: EmbedStudioData;
    onClose: () => void;
    onReload: () => void;
}) {
    const queryClient = useQueryClient();
    const [styles, setStyles] = useState<EmbedStyles>(data.styles);
    const [savedStyles, setSavedStyles] = useState<EmbedStyles>(data.styles);
    const [updatedAt, setUpdatedAt] = useState<string | null>(data.updatedAt);
    const [target, setTarget] = useState<StyleTarget | null>(null);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string; conflict?: boolean } | null>(null);
    const dirty = JSON.stringify(compactStyles(styles)) !== JSON.stringify(compactStyles(savedStyles));

    function requestClose() {
        if (dirty && !window.confirm("저장하지 않은 꾸밈이 있어요. 닫을까요?")) return;
        onClose();
    }

    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            if (e.key === "Escape") requestClose();
        }
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    });

    async function save() {
        setSaving(true);
        setMessage(null);
        try {
            const result = await putEmbedStyles(teamId, styles, updatedAt);
            setStyles(result.styles);
            setSavedStyles(result.styles);
            setUpdatedAt(result.updatedAt);
            queryClient.setQueryData<EmbedStudioData>(["report-embed-studio", teamId], (old) =>
                old ? { ...old, styles: result.styles, updatedAt: result.updatedAt } : old,
            );
            setMessage({ tone: "ok", text: "저장했어요. 노션에서 새로고침하면 보여요." });
        } catch (reason) {
            const conflict = reason instanceof ApiError && reason.status === 409;
            setMessage({
                tone: "error",
                text: reason instanceof ApiError ? reason.message : "저장하지 못했어요.",
                conflict,
            });
        } finally {
            setSaving(false);
        }
    }

    function loadPrevious() {
        if (!data.previous) return;
        setStyles((s) => mergePreviousStyles(s, data.previous!.styles, data.tasks));
        setMessage({ tone: "ok", text: `${data.previous.from} 기간 꾸밈을 불러왔어요. 저장해야 반영돼요.` });
    }

    function clearAll() {
        if (!countStyledItems(styles)) return;
        if (!window.confirm("이번 기간 꾸밈을 모두 지울까요? 저장해야 반영돼요.")) return;
        setStyles({});
        setTarget(null);
    }

    const selectedKey = target ? `${target.kind}:${target.key}` : null;

    return (
        <Shell
            title="임베드"
            subtitle={`${data.teamName} · ${data.period.from} ~ ${data.period.to}`}
            onClose={requestClose}
            footer={
                <div className="space-y-3">
                    {target && (
                        <div className="rounded-2xl border border-blue-100 bg-blue-50/40 p-4">
                            <EmbedStyleInspector
                                key={selectedKey}
                                target={target}
                                styles={styles}
                                onClose={() => setTarget(null)}
                                onChange={(value) => setStyles((s) => setStyleEntry(s, KIND_TO_MAP[target.kind], target.key, value))}
                            />
                        </div>
                    )}
                    {message && (
                        <p className={`flex flex-wrap items-center gap-2 text-sm font-medium ${message.tone === "ok" ? "text-emerald-700" : "text-red-600"}`} role="status">
                            {message.text}
                            {message.conflict && (
                                <button type="button" onClick={onReload} className="rounded-lg bg-white px-2.5 py-1 text-sm font-semibold text-gray-800 shadow-sm">
                                    다시 불러오기
                                </button>
                            )}
                        </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            disabled={!data.previous}
                            onClick={loadPrevious}
                            title={data.previous ? undefined : "지난 기간에 저장한 꾸밈이 없어요"}
                            className="h-10 rounded-xl bg-gray-100 px-4 text-[15px] font-semibold text-gray-700 hover:bg-gray-200 disabled:opacity-40"
                        >
                            지난 기간 꾸밈 불러오기
                        </button>
                        <button
                            type="button"
                            disabled={!countStyledItems(styles)}
                            onClick={clearAll}
                            className="h-10 rounded-xl px-3 text-[15px] font-semibold text-gray-500 hover:bg-gray-100 disabled:opacity-40"
                        >
                            모두 지우기
                        </button>
                        <span className="ml-auto text-sm text-gray-500">
                            꾸민 항목 <span className="font-semibold tabular-nums text-gray-800">{countStyledItems(styles)}</span>
                            {dirty && <span className="ml-1.5 font-semibold text-amber-600">· 저장 안 됨</span>}
                        </span>
                        <button
                            type="button"
                            disabled={!dirty || saving}
                            onClick={() => void save()}
                            className="h-10 rounded-xl bg-blue-600 px-6 text-[15px] font-bold text-white disabled:opacity-40"
                        >
                            {saving ? "저장 중…" : "저장"}
                        </button>
                    </div>
                </div>
            }
        >
            <div className="space-y-5">
                <EmbedLinkSection teamId={teamId} />
                <div>
                    <p className="mb-3 text-[15px] font-semibold text-gray-900">미리보기</p>
                    {data.tasks.length === 0 ? (
                        <p className="rounded-2xl bg-gray-50 py-12 text-center text-[15px] text-gray-400">이번 기간 업무가 없어요</p>
                    ) : (
                        <EmbedReportView tasks={data.tasks} styles={styles} edit={{ selectedKey, onSelect: setTarget }} />
                    )}
                </div>
            </div>
        </Shell>
    );
}

function Shell({
    title,
    subtitle,
    onClose,
    footer,
    children,
}: {
    title: string;
    subtitle?: string;
    onClose: () => void;
    footer?: React.ReactNode;
    children: React.ReactNode;
}) {
    return (
        <>
            <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-5 py-4">
                <div className="min-w-0">
                    <h2 className="text-lg font-bold text-gray-900">{title}</h2>
                    {subtitle && <p className="mt-0.5 truncate text-[13px] text-gray-500">{subtitle}</p>}
                </div>
                <button type="button" onClick={onClose} aria-label="닫기" className="text-2xl leading-none text-gray-400">
                    ×
                </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{children}</div>
            {footer && <div className="max-h-[55dvh] overflow-y-auto border-t border-gray-100 px-5 py-4">{footer}</div>}
        </>
    );
}
