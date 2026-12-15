"use client";

import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/shared/api/client";
import {
    fetchEmbedStudio,
    putEmbedStyles,
    retakeEmbedSnapshot,
    type EmbedStudioData,
} from "@/features/report/api/embedStudioApi";
import {
    compactStyles,
    countStyledItems,
    collectStyleKeys,
    keepStylesFor,
    type EmbedStyles,
} from "@/features/report/embedStyles";
import {
    applyChange,
    createHistory,
    historyShortcut,
    redo,
    replacePresent,
    undo,
} from "@/features/report/embedHistory";
import { formatEmbedDay, formatEmbedPeriod } from "@/features/report/embedPeriod";
import EmbedLinkSection from "./EmbedLinkSection";
import { EmbedReportView } from "./EmbedReportView";

/**
 * 임베드 모달 — 링크 관리 + 노션에 보일 화면을 그대로 미리 보며 그 자리에서 고친다 (docs/adr/리포트-노션-임베드.md).
 * 리포트 화면에서 보고 있는 주(offset)의 링크와 꾸밈을 다룬다 (db/V94). 꾸밈은 임베드에만 보이고 업무 원본·앱 리포트 화면은 바뀌지 않는다.
 * 그 주에 저장한 꾸밈이 없으면 앞선 주 중 가장 최근 저장분을 이어받아 보여 주고, 저장하면 그 주 스냅숏이 된다.
 */
export default function EmbedStudio({ teamId, offset, onClose }: { teamId: string; offset: number; onClose: () => void }) {
    const { data, isLoading, isError, error, refetch } = useQuery({
        queryKey: ["report-embed-studio", teamId, offset],
        queryFn: () => fetchEmbedStudio(teamId, offset),
        // 편집 중 창 전환·네트워크 재연결로 다시 불러와 작업이 덮이지 않게
        // (값이 바뀌면 Editor key 가 바뀌어 저장하지 않은 꾸밈이 사라진다). 다시 불러오기는 사용자 동작에서만
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
    });
    // 바깥 클릭으로 닫기 — 편집 중이면 Editor 가 저장 확인이 붙은 닫기로 바꿔 둔다
    const closeRef = useRef(onClose);
    // 글자를 드래그하다 바깥에서 손을 뗀 경우는 닫지 않는다 (누른 곳·뗀 곳 모두 바깥일 때만)
    const pressedOutside = useRef(false);

    return createPortal(
        <div
            className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/40 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="임베드"
            onMouseDown={(e) => {
                pressedOutside.current = e.target === e.currentTarget;
            }}
            onClick={(e) => {
                if (pressedOutside.current && e.target === e.currentTarget) closeRef.current();
                pressedOutside.current = false;
            }}
        >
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
                    // 다시 불러오면(충돌 후·저장본 다시 저장 후) 편집 상태를 새 값으로 초기화
                    // 저장본이 바뀌면 이어받는 꾸밈도 달라질 수 있어 snapshotAt 도 key 에 넣는다
                    <Editor key={`${offset}:${data.updatedAt ?? "new"}:${data.snapshotAt ?? "live"}`} teamId={teamId} offset={offset} data={data} onClose={onClose} onReload={() => void refetch()} closeRef={closeRef} />
                )}
            </div>
        </div>,
        document.body,
    );
}

function Editor({
    teamId,
    offset,
    data,
    onClose,
    onReload,
    closeRef,
}: {
    teamId: string;
    offset: number;
    data: EmbedStudioData;
    onClose: () => void;
    onReload: () => void;
    /** 바깥 클릭 닫기에 저장 확인을 붙인다 */
    closeRef: MutableRefObject<() => void>;
}) {
    const queryClient = useQueryClient();
    // 꾸밈 + 실행 취소 목록 (embedHistory)
    const [history, setHistory] = useState(() => createHistory(data.styles));
    const styles = history.present;
    const update = useCallback((change: (s: EmbedStyles) => EmbedStyles) => setHistory((h) => applyChange(h, change)), []);
    const [savedStyles, setSavedStyles] = useState<EmbedStyles>(data.styles);
    const [updatedAt, setUpdatedAt] = useState<string | null>(data.updatedAt);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string; conflict?: boolean } | null>(null);
    const dirty = JSON.stringify(compactStyles(styles)) !== JSON.stringify(compactStyles(savedStyles));

    function requestClose() {
        if (dirty && !window.confirm("저장하지 않은 꾸밈이 있어요. 닫을까요?")) return;
        onClose();
    }

    useEffect(() => {
        closeRef.current = requestClose;
        return () => {
            closeRef.current = onClose;
        };
    });

    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            if (e.defaultPrevented) return;
            // 실행 취소·다시 실행 — 줄 에디터·입력칸 안에서는 그쪽의 글자 단위 되돌리기가 쓴다
            const shortcut = historyShortcut(e);
            if (shortcut) {
                const el = document.activeElement;
                if (el?.closest(".ProseMirror") || el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return;
                e.preventDefault();
                setHistory((h) => (shortcut === "undo" ? undo(h) : redo(h)));
                return;
            }
            // 줄을 고치는 중이거나 ⋮⋮ 메뉴가 열려 있으면 Esc 는 그쪽이 쓴다
            if (e.key !== "Escape") return;
            if (document.activeElement?.closest(".ProseMirror") || document.querySelector("[role=menu]")) return;
            requestClose();
        }
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    });

    async function save() {
        setSaving(true);
        setMessage(null);
        try {
            const result = await putEmbedStyles(teamId, offset, styles, updatedAt);
            setHistory((h) => replacePresent(h, result.styles));
            setSavedStyles(result.styles);
            setUpdatedAt(result.updatedAt);
            queryClient.setQueryData<EmbedStudioData>(["report-embed-studio", teamId, offset], (old) =>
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

    /** 이 주에서 고친 것을 버리고 앞선 주 꾸밈을 다시 이어받는다 (저장해야 반영) */
    function resetToPrevious() {
        if (!data.previous) return;
        const previous = data.previous;
        update(() => keepStylesFor(previous.styles, collectStyleKeys(data.tasks)));
        setMessage({ tone: "ok", text: `${previous.from} 주 꾸밈으로 되돌렸어요. 저장해야 반영돼요. (Ctrl/⌘+Z 로 취소)` });
    }

    // 이어받는 중: 이 주에 저장한 적이 없음
    const inheriting = !updatedAt && Boolean(data.previous);

    function clearAll() {
        if (!countStyledItems(styles)) return;
        if (!window.confirm("이번 기간 꾸밈을 모두 지울까요? 저장해야 반영돼요. (Ctrl/⌘+Z 로 되돌릴 수 있어요)")) return;
        update(() => ({}));
    }

    return (
        <Shell
            title="임베드"
            subtitle={`${data.teamName} · ${formatEmbedPeriod(data.period.from, data.period.to)}`}
            onClose={requestClose}
            footer={
                <div className="space-y-3">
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
                            disabled={!data.previous || (inheriting && !dirty)}
                            onClick={resetToPrevious}
                            title={data.previous ? undefined : "앞선 주에 저장한 꾸밈이 없어요"}
                            className="h-10 rounded-xl bg-gray-100 px-4 text-[15px] font-semibold text-gray-700 hover:bg-gray-200 disabled:opacity-40"
                        >
                            지난주 꾸밈으로 되돌리기
                        </button>
                        <button
                            type="button"
                            disabled={!countStyledItems(styles)}
                            onClick={clearAll}
                            className="h-10 rounded-xl px-3 text-[15px] font-semibold text-gray-500 hover:bg-gray-100 disabled:opacity-40"
                        >
                            모두 지우기
                        </button>
                        <div className="flex items-center gap-0.5">
                            <button
                                type="button"
                                disabled={!history.past.length}
                                onClick={() => setHistory(undo)}
                                title="실행 취소 (Ctrl/⌘+Z)"
                                aria-label="실행 취소 (Ctrl/⌘+Z)"
                                className="grid h-10 w-10 place-items-center rounded-xl text-lg text-gray-600 hover:bg-gray-100 disabled:opacity-30"
                            >
                                <i className="ri-arrow-go-back-line" aria-hidden />
                            </button>
                            <button
                                type="button"
                                disabled={!history.future.length}
                                onClick={() => setHistory(redo)}
                                title="다시 실행 (Ctrl/⌘+Shift+Z)"
                                aria-label="다시 실행 (Ctrl/⌘+Shift+Z)"
                                className="grid h-10 w-10 place-items-center rounded-xl text-lg text-gray-600 hover:bg-gray-100 disabled:opacity-30"
                            >
                                <i className="ri-arrow-go-forward-line" aria-hidden />
                            </button>
                        </div>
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
                <EmbedLinkSection teamId={teamId} offset={offset} />
                <div>
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                        <p className="text-[15px] font-semibold text-gray-900">미리보기</p>
                        {inheriting ? (
                            <span className="rounded-lg bg-blue-50 px-2 py-1 text-[13px] font-medium text-blue-700">
                                {formatEmbedDay(data.previous!.from)} 주 꾸밈을 이어받는 중 · 저장하면 이 주 꾸밈으로 따로 저장돼요
                            </span>
                        ) : updatedAt ? (
                            <span className="rounded-lg bg-gray-100 px-2 py-1 text-[13px] font-medium text-gray-600">이 주 꾸밈 · {formatSaved(updatedAt)} 저장</span>
                        ) : null}
                    </div>
                    <SnapshotNotice teamId={teamId} offset={offset} data={data} dirty={dirty} onReload={onReload} />
                    {data.tasks.length === 0 ? (
                        <p className="rounded-2xl bg-gray-50 py-12 text-center text-[15px] text-gray-400">이 주 업무가 없어요</p>
                    ) : (
                        <EmbedReportView tasks={data.tasks} memberOrder={data.memberOrder} styles={styles} edit={{ update }} />
                    )}
                </div>
            </div>
        </Shell>
    );
}

/**
 * 끝난 기간 저장본 안내 (db/V95) — 회의날이 지나면 그 주 업무가 저장본으로 고정된다.
 * 회의 뒤 정정할 게 있으면 지금 업무 상태로 다시 저장한다 (노션 회의록 임베드가 바뀜).
 */
function SnapshotNotice({
    teamId,
    offset,
    data,
    dirty,
    onReload,
}: {
    teamId: string;
    offset: number;
    data: EmbedStudioData;
    /** 저장하지 않은 꾸밈 — 다시 저장하면 편집 상태를 새로 불러오므로 사라진다 */
    dirty: boolean;
    onReload: () => void;
}) {
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");

    async function retake() {
        const question = data.snapshotAt
            ? "지금 업무 상태로 저장본을 다시 저장할까요? 이 주 노션 임베드가 지금 상태로 바뀌어요."
            : "지금 업무 상태로 이 주 저장본을 만들까요? 이후에 업무를 고쳐도 이 주 임베드는 바뀌지 않아요.";
        if (!window.confirm(dirty ? `${question}
저장하지 않은 꾸밈은 사라져요.` : question)) return;
        setSaving(true);
        setError("");
        try {
            await retakeEmbedSnapshot(teamId, offset, data.period);
            onReload();
        } catch (err) {
            setError(err instanceof ApiError ? err.message : "저장본을 저장하지 못했어요");
        } finally {
            setSaving(false);
        }
    }

    if (!data.ended) {
        return (
            <p className="mb-3 rounded-lg bg-gray-50 px-3 py-2 text-[13px] text-gray-500">
                진행 중인 기간이라 지금 업무 상태로 보여요 · 회의날 다음 날 0시에 이 주 모습으로 저장돼요
            </p>
        );
    }
    return (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-800">
            <span className="min-w-0 flex-1">
                {data.snapshotAt
                    ? `${formatSaved(data.snapshotAt)} 저장본 · 업무를 고쳐도 이 주 임베드는 바뀌지 않아요`
                    : "아직 저장본이 없어 지금 업무 상태로 보여요"}
            </span>
            <button
                type="button"
                disabled={saving}
                onClick={() => void retake()}
                className="h-8 rounded-lg bg-white px-3 text-[13px] font-semibold text-amber-900 shadow-sm disabled:opacity-50"
            >
                {saving ? "저장 중…" : data.snapshotAt ? "지금 상태로 다시 저장" : "지금 상태로 저장"}
            </button>
            {error && <span className="w-full text-red-600" role="alert">{error}</span>}
        </div>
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

function formatSaved(value: string) {
    return new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(value));
}
