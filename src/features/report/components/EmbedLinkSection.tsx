"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/shared/api/client";
import { fetchEmbedTokenStatus, issueEmbedToken, revokeEmbedToken } from "@/features/report/api/embedStudioApi";

/**
 * 임베드 주소 관리 — 관리자 연동 화면(ReportEmbedPanel)과 같은 API.
 * 원문 토큰은 발급 응답에서만 받으므로 주소는 발급 직후에만 보여 준다.
 */
export default function EmbedLinkSection({ teamId }: { teamId: string }) {
    const queryClient = useQueryClient();
    const queryKey = ["report-embed-token", teamId] as const;
    const { data: active, isLoading, isError, refetch } = useQuery({ queryKey, queryFn: () => fetchEmbedTokenStatus(teamId) });
    const [embedUrl, setEmbedUrl] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);

    async function issue() {
        if (active && !window.confirm("다시 발급하면 지금 노션에 넣은 임베드는 더 이상 보이지 않아요. 계속할까요?")) return;
        setBusy(true);
        setError(null);
        try {
            const body = await issueEmbedToken(teamId);
            setEmbedUrl(`${window.location.origin}/embed/report/${body.token}`);
            setCopied(false);
            await queryClient.invalidateQueries({ queryKey });
        } catch (reason) {
            setError(reason instanceof ApiError ? reason.message : "발급하지 못했어요.");
        } finally {
            setBusy(false);
        }
    }

    async function revoke() {
        if (!window.confirm("폐기하면 노션에 넣은 임베드가 바로 보이지 않아요. 폐기할까요?")) return;
        setBusy(true);
        setError(null);
        try {
            await revokeEmbedToken(teamId);
            setEmbedUrl(null);
            await queryClient.invalidateQueries({ queryKey });
        } catch (reason) {
            setError(reason instanceof ApiError ? reason.message : "폐기하지 못했어요.");
        } finally {
            setBusy(false);
        }
    }

    async function copy() {
        if (!embedUrl) return;
        try {
            await navigator.clipboard.writeText(embedUrl);
            setCopied(true);
        } catch {
            setError("복사하지 못했어요. 주소를 직접 선택해 복사해 주세요.");
        }
    }

    return (
        <section className="rounded-2xl bg-gray-50 p-4" aria-label="임베드 주소">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                    <p className="text-[15px] font-bold text-gray-900">노션 임베드 주소</p>
                    <p className="mt-0.5 text-[13px] text-gray-500">
                        {isLoading
                            ? "불러오는 중…"
                            : isError
                              ? "주소 상태를 불러오지 못했어요"
                              : active
                                ? `발급 ${formatDateTime(active.createdAt)} · 마지막 조회 ${active.lastUsedAt ? formatDateTime(active.lastUsedAt) : "없음"}`
                                : "발급된 주소가 없어요"}
                    </p>
                </div>
                <div className="flex gap-1.5">
                    {isError && (
                        <button type="button" onClick={() => void refetch()} className="h-9 rounded-lg bg-white px-3 text-sm font-semibold text-gray-700 shadow-sm">
                            다시 시도
                        </button>
                    )}
                    <button type="button" disabled={busy || isLoading} onClick={() => void issue()} className="h-9 rounded-lg bg-gray-900 px-3.5 text-sm font-semibold text-white disabled:opacity-40">
                        {active ? "다시 발급" : "주소 발급"}
                    </button>
                    {active && (
                        <button type="button" disabled={busy} onClick={() => void revoke()} className="h-9 rounded-lg px-3 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-40">
                            폐기
                        </button>
                    )}
                </div>
            </div>
            {embedUrl && (
                <div className="mt-3 space-y-2 rounded-xl bg-amber-50 p-3">
                    <p className="text-[13px] font-semibold text-amber-900">이 주소는 지금만 볼 수 있어요. 노션에서 /embed 블록을 만들고 붙여 넣으세요.</p>
                    <div className="flex gap-2">
                        <input
                            readOnly
                            value={embedUrl}
                            onFocus={(e) => e.currentTarget.select()}
                            aria-label="노션 임베드 주소"
                            className="min-w-0 flex-1 rounded-lg border border-amber-200 bg-white px-2.5 py-2 font-mono text-xs text-gray-700"
                        />
                        <button type="button" onClick={() => void copy()} className="h-9 shrink-0 rounded-lg bg-white px-3 text-sm font-semibold text-gray-800 shadow-sm">
                            {copied ? "복사됨" : "복사"}
                        </button>
                    </div>
                </div>
            )}
            {error && <p className="mt-2 text-[13px] font-semibold text-red-600">{error}</p>}
        </section>
    );
}

function formatDateTime(value: string) {
    return new Intl.DateTimeFormat("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(
        new Date(value),
    );
}
