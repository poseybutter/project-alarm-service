"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/shared/api/client";
import {
    fetchEmbedTokens,
    issueEmbedToken,
    revokeEmbedToken,
    type EmbedTokenInfo,
} from "@/features/report/api/embedStudioApi";
import { formatEmbedPeriod } from "@/features/report/embedPeriod";

/**
 * 주별 임베드 링크 (db/V94) — 리포트 화면에서 보고 있는 주의 링크를 발급·재발급·폐기하고, 다른 주 링크도 본다.
 * 링크는 그 주에 고정되고 열 때마다 그 주의 최신 업무를 보여 준다.
 * 원문 토큰은 발급 응답에서만 받으므로 주소는 발급 직후에만 보여 준다.
 */
export default function EmbedLinkSection({ teamId, offset }: { teamId: string; offset: number }) {
    const queryClient = useQueryClient();
    const queryKey = ["report-embed-tokens", teamId, offset] as const;
    const { data, isLoading, isError, refetch } = useQuery({ queryKey, queryFn: () => fetchEmbedTokens(teamId, offset) });
    const [embedUrl, setEmbedUrl] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    const [showOthers, setShowOthers] = useState(false);

    const period = data?.period ?? null;
    const tokens = data?.tokens ?? [];
    const thisWeek = period ? tokens.find((t) => t.period?.from === period.from) : undefined;
    const others = tokens.filter((t) => t !== thisWeek);
    const invalidate = () => queryClient.invalidateQueries({ queryKey: ["report-embed-tokens", teamId] });

    async function issue() {
        if (thisWeek && !window.confirm("다시 발급하면 이 주 링크를 넣어 둔 노션 임베드는 더 이상 보이지 않아요. 계속할까요?")) return;
        setBusy(true);
        setError(null);
        try {
            const body = await issueEmbedToken(teamId, offset);
            setEmbedUrl(`${window.location.origin}/embed/report/${body.token}`);
            setCopied(false);
            await invalidate();
        } catch (reason) {
            setError(reason instanceof ApiError ? reason.message : "발급하지 못했어요.");
        } finally {
            setBusy(false);
        }
    }

    async function revoke(token: EmbedTokenInfo) {
        const label = token.period ? formatEmbedPeriod(token.period.from, token.period.to) : "이번 기간(자동)";
        if (!window.confirm(`${label} 링크를 폐기하면 그 링크를 넣은 노션 임베드가 바로 보이지 않아요. 폐기할까요?`)) return;
        setBusy(true);
        setError(null);
        try {
            await revokeEmbedToken(teamId, token.id);
            if (token === thisWeek) setEmbedUrl(null);
            await invalidate();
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
                    <p className="text-[15px] font-bold text-gray-900">
                        {period ? `${formatEmbedPeriod(period.from, period.to)} 리포트 주소` : "노션 임베드 주소"}
                    </p>
                    <p className="mt-0.5 text-[13px] text-gray-500">
                        {isLoading
                            ? "불러오는 중…"
                            : isError
                              ? "주소 상태를 불러오지 못했어요"
                              : thisWeek
                                ? `발급 ${formatDateTime(thisWeek.createdAt)} · 마지막 조회 ${thisWeek.lastUsedAt ? formatDateTime(thisWeek.lastUsedAt) : "없음"}`
                                : "이 주 링크가 아직 없어요 — 발급해서 주간회의 노션 페이지에 넣으세요"}
                    </p>
                </div>
                <div className="flex gap-1.5">
                    {isError && (
                        <button type="button" onClick={() => void refetch()} className="h-9 rounded-lg bg-white px-3 text-sm font-semibold text-gray-700 shadow-sm">
                            다시 시도
                        </button>
                    )}
                    <button
                        type="button"
                        disabled={busy || isLoading || !period}
                        onClick={() => void issue()}
                        className="h-9 rounded-lg bg-gray-900 px-3.5 text-sm font-semibold text-white disabled:opacity-40"
                    >
                        {thisWeek ? "다시 발급" : "이 주 주소 발급"}
                    </button>
                    {thisWeek && (
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => void revoke(thisWeek)}
                            className="h-9 rounded-lg px-3 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-40"
                        >
                            폐기
                        </button>
                    )}
                </div>
            </div>

            {embedUrl && (
                <div className="mt-3 space-y-2 rounded-xl bg-amber-50 p-3">
                    <p className="text-[13px] font-semibold text-amber-900">
                        이 주소는 지금만 볼 수 있어요. 노션 주간회의 페이지에 /embed 블록을 만들고 붙여 넣으세요. 열 때마다 이 주의 최신 내용이 보여요.
                    </p>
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

            {others.length > 0 && (
                <div className="mt-3">
                    <button
                        type="button"
                        onClick={() => setShowOthers((v) => !v)}
                        aria-expanded={showOthers}
                        className="text-[13px] font-semibold text-gray-500 hover:text-gray-800"
                    >
                        다른 주 링크 {others.length}개 {showOthers ? "접기" : "보기"}
                    </button>
                    {showOthers && (
                        <ul className="mt-2 divide-y divide-gray-100 rounded-xl bg-white">
                            {others.map((t) => (
                                <li key={t.id} className="flex items-center gap-2 px-3 py-2 text-[13px]">
                                    <span className="font-semibold text-gray-800">
                                        {t.period ? formatEmbedPeriod(t.period.from, t.period.to) : "이번 기간(자동) · 예전 링크"}
                                    </span>
                                    <span className="min-w-0 flex-1 truncate text-gray-400">
                                        마지막 조회 {t.lastUsedAt ? formatDateTime(t.lastUsedAt) : "없음"}
                                    </span>
                                    <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => void revoke(t)}
                                        className="shrink-0 rounded-md px-2 py-1 font-semibold text-red-600 hover:bg-red-50 disabled:opacity-40"
                                    >
                                        폐기
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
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
