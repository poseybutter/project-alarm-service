"use client";

import { useEffect, useState } from "react";
import {
    createSpreadsheet,
    GoogleSheetsError,
    isGoogleSheetsReady,
    preloadGoogleSheets,
    requestSheetsToken,
    sheetsClientId,
} from "@/infrastructure/google-sheets";
import type { ExportSheet } from "@/features/projectExport/projectSheetExport";
import { exportFileTitle, toSpreadsheetRequest } from "@/features/projectExport/projectSheetExport";

/** 구글 시트 내보내기 — 현재 화면 목록을 「전체」 + 담당자별 시트로 만든다 */
export default function SheetExportButton({
    buildSheets,
    inspectionName,
    today,
    disabled,
}: {
    /** 누른 시점의 목록으로 시트 데이터를 만든다 */
    buildSheets: () => ExportSheet[];
    inspectionName: string | null;
    today: string;
    disabled: boolean;
}) {
    const configured = Boolean(sheetsClientId());
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState<{ url: string } | { error: string } | null>(null);

    useEffect(() => {
        if (!configured) return;
        preloadGoogleSheets().catch(() => {
            // 클릭 시 not_ready 로 다시 안내한다
        });
    }, [configured]);

    function handleClick() {
        if (!isGoogleSheetsReady()) {
            void preloadGoogleSheets().catch(() => {});
        }
        setResult(null);
        setBusy(true);
        // 팝업 차단을 피하려고 토큰 요청은 클릭 처리 안에서 바로 시작한다
        const tokenPromise = requestSheetsToken();
        const title = exportFileTitle(inspectionName, today);
        void tokenPromise
            .then((token) => createSpreadsheet(token, toSpreadsheetRequest(title, buildSheets())))
            .then(
                (url) => setResult({ url }),
                (err: unknown) => {
                    // 사용자가 창을 닫은 경우는 오류로 띄우지 않는다
                    if (err instanceof GoogleSheetsError && err.kind === "popup_closed") return;
                    setResult({ error: err instanceof Error ? err.message : "시트를 만들지 못했어요" });
                },
            )
            .finally(() => setBusy(false));
    }

    return (
        <>
            <button
                type="button"
                onClick={handleClick}
                disabled={!configured || disabled || busy}
                title={configured ? "지금 보이는 목록을 구글 시트로 만들어요" : "구글 시트 연동이 설정되지 않았어요"}
                className="flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-100 disabled:opacity-40"
            >
                <i className={busy ? "ri-loader-4-line animate-spin" : "ri-file-excel-2-line"} aria-hidden />
                {busy ? "만드는 중…" : "구글 시트"}
            </button>
            {result && (
                <div
                    role="status"
                    className="fixed inset-x-0 z-50 px-4"
                    style={{ bottom: "calc(var(--nav-height, 0px) + 0.75rem)" }}
                >
                    <div className="mx-auto flex max-w-2xl items-center gap-3 rounded-2xl bg-stone-900 px-4 py-3 text-sm text-white shadow-xl">
                        {"url" in result ? (
                            <>
                                <i className="ri-checkbox-circle-fill text-emerald-400" aria-hidden />
                                <span className="min-w-0 flex-1 truncate">시트를 만들었어요</span>
                                <a
                                    href={result.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={() => setResult(null)}
                                    className="shrink-0 rounded-lg bg-emerald-500 px-3 py-1.5 font-bold"
                                >
                                    시트 열기
                                </a>
                            </>
                        ) : (
                            <>
                                <i className="ri-error-warning-fill text-red-400" aria-hidden />
                                <span className="min-w-0 flex-1">{result.error}</span>
                            </>
                        )}
                        <button type="button" onClick={() => setResult(null)} aria-label="닫기" className="shrink-0 text-stone-400">
                            <i className="ri-close-line text-base" aria-hidden />
                        </button>
                    </div>
                </div>
            )}
        </>
    );
}
