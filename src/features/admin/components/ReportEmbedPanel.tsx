"use client";

import { useState } from "react";
import { Copy, FileText, RefreshCw, Trash2 } from "lucide-react";
import {
  AdminButton,
  ErrorState,
  LoadingRows,
} from "@/features/admin/components/AdminUi";
import { useAdmin } from "@/features/admin/components/AdminShell";
import { useAdminResource } from "@/features/admin/hooks/useAdminResource";
import { ApiError, apiFetch } from "@/shared/api/client";

type TokenStatusResponse = {
  token: { createdAt: string; lastUsedAt: string | null } | null;
};

/**
 * 주간 리포트 노션 임베드 토큰 관리 (docs/adr/리포트-노션-임베드.md)
 * 원문 토큰은 발급 응답에서만 받으므로 주소는 발급 직후에만 보여 준다.
 */
export function ReportEmbedPanel() {
  const { selectedTeamId } = useAdmin();
  if (!selectedTeamId) {
    return (
      <PanelFrame>
        <p className="text-xs text-stone-500">위에서 팀을 선택하면 임베드 주소를 관리할 수 있어요.</p>
      </PanelFrame>
    );
  }
  return <ReportEmbedTeamPanel key={selectedTeamId} teamId={selectedTeamId} />;
}

function ReportEmbedTeamPanel({ teamId }: { teamId: string }) {
  const { data, error, loading, reload } =
    useAdminResource<TokenStatusResponse>("/api/admin/report-embed-token");
  const [embedUrl, setEmbedUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const active = data?.token ?? null;
  const endpoint = `/api/admin/report-embed-token?team=${encodeURIComponent(teamId)}`;

  const issue = async () => {
    if (
      active &&
      !window.confirm("다시 발급하면 지금 노션에 넣은 임베드는 더 이상 보이지 않아요. 계속할까요?")
    ) {
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      const body = await apiFetch<{ token: string }>(endpoint, { method: "POST" });
      setEmbedUrl(`${window.location.origin}/embed/report/${body.token}`);
      setCopied(false);
      await reload();
    } catch (reason) {
      setActionError(reason instanceof ApiError ? reason.message : "발급하지 못했어요.");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    if (!window.confirm("폐기하면 노션에 넣은 임베드가 바로 보이지 않아요. 폐기할까요?")) return;
    setBusy(true);
    setActionError(null);
    try {
      await apiFetch(endpoint, { method: "DELETE" });
      setEmbedUrl(null);
      await reload();
    } catch (reason) {
      setActionError(reason instanceof ApiError ? reason.message : "폐기하지 못했어요.");
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!embedUrl) return;
    try {
      await navigator.clipboard.writeText(embedUrl);
      setCopied(true);
    } catch {
      setActionError("복사하지 못했어요. 주소를 직접 선택해 복사해 주세요.");
    }
  };

  return (
    <PanelFrame>
      {loading && <LoadingRows count={1} />}
      {error && <ErrorState message={error.message} requestId={error.requestId} onRetry={reload} />}
      {!loading && !error && (
        <div className="space-y-3">
          <p className="text-xs font-bold text-stone-700">
            {active
              ? `발급됨 · ${formatDateTime(active.createdAt)} · 마지막 조회 ${active.lastUsedAt ? formatDateTime(active.lastUsedAt) : "없음"}`
              : "발급된 주소 없음"}
          </p>

          {embedUrl && (
            <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3">
              <p className="text-xs font-bold text-amber-900">
                이 주소는 지금만 볼 수 있어요. 노션 페이지에서 /embed 블록을 만들고 붙여 넣으세요.
              </p>
              <div className="flex gap-2">
                <input
                  readOnly
                  value={embedUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label="노션 임베드 주소"
                  className="min-w-0 flex-1 rounded border border-amber-300 bg-white px-2 py-1.5 font-mono text-[11px] text-stone-700"
                />
                <AdminButton onClick={() => void copy()}>
                  <Copy size={13} /> {copied ? "복사됨" : "복사"}
                </AdminButton>
              </div>
            </div>
          )}

          {actionError && <p className="text-xs font-bold text-red-700">{actionError}</p>}

          <div className="flex flex-wrap gap-2">
            <AdminButton variant="primary" disabled={busy} onClick={() => void issue()}>
              <RefreshCw size={13} /> {active ? "다시 발급" : "주소 발급"}
            </AdminButton>
            {active && (
              <AdminButton variant="danger" disabled={busy} onClick={() => void revoke()}>
                <Trash2 size={13} /> 폐기
              </AdminButton>
            )}
          </div>
          <p className="text-[11px] leading-relaxed text-stone-500">
            주소를 아는 사람은 누구나 이번 기간 업무 카드를 볼 수 있어요. 노션 페이지 공유 범위를 확인하고,
            유출이 의심되면 바로 다시 발급하거나 폐기하세요. 노션 안(iframe)에서만 열리고, 주소를 브라우저에 직접
            열면 보이지 않아요.
          </p>
        </div>
      )}
    </PanelFrame>
  );
}

function PanelFrame({ children }: { children: React.ReactNode }) {
  return (
    <article className="rounded-md border border-stone-200 bg-white p-4">
      <div className="mb-4 flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded border border-stone-200 bg-stone-50 text-stone-600">
          <FileText size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-extrabold">주간 리포트 노션 임베드</h3>
          <p className="mt-0.5 text-[11px] text-stone-500">이번 기간 업무 카드를 노션 페이지에 읽기 전용으로 보여 줍니다.</p>
        </div>
      </div>
      {children}
    </article>
  );
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("ko-KR", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}
