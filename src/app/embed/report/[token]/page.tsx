import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { EmbedReportView } from "@/features/report/components/EmbedReportView";
import { embedRateLimitKey, loadEmbedReport } from "@/features/report/server/embedReport";
import { isEmbedTokenFormat } from "@/features/report/server/embedToken";
import { consumeSharedRateLimit } from "@/shared/server/rateLimit";

/**
 * 노션 embed 용 주간 리포트 — 이번 기간 업무 카드만, 읽기 전용 (docs/adr/리포트-노션-임베드.md)
 * - 로그인 없이 주소의 토큰으로 팀을 찾는다. 토큰이 없거나 폐기·모듈 꺼짐이면 모두 같은 404
 * - iframe 이 아닌 요청(Sec-Fetch-Dest 가 iframe 이 아님)도 404 — 헤더가 없는 브라우저는 통과
 * - 실시간 구독 없음. 최신 내용은 노션에서 새로고침 (보기 전환만 EmbedReportView 가 브라우저에서 한다)
 * - frame-ancestors(노션)·no-referrer·noindex 헤더는 src/proxy.ts·next.config.ts 가 붙인다
 */

export const metadata: Metadata = {
    title: "주간 리포트",
    robots: { index: false, follow: false },
};

// 전역 PageProps 는 next build·typegen 이 만든 타입이라 CI typecheck(빌드 전)에서 쓸 수 없다
export default async function EmbedReportPage(props: { params: Promise<{ token: string }> }) {
    const h = await headers();
    const dest = h.get("sec-fetch-dest");
    if (dest && dest !== "iframe") notFound();
    // 형식이 틀린 주소는 레이트리밋 카운터(DB)도 쓰지 않고 거른다
    const { token } = await props.params;
    if (!isEmbedTokenFormat(token)) notFound();

    const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
    const rate = await consumeSharedRateLimit(embedRateLimitKey(ip), { limit: 60, windowMs: 60 * 1000 });
    if (!rate.allowed) {
        return (
            <main className="p-6 text-center text-sm text-stone-500">
                요청이 많아요. 잠시 후 새로고침해 주세요.
            </main>
        );
    }

    const report = await loadEmbedReport(token);
    if (!report) notFound();

    const renderedAt = new Intl.DateTimeFormat("ko-KR", {
        timeZone: "Asia/Seoul",
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
    }).format(new Date());

    return (
        <main className="mx-auto max-w-screen-2xl space-y-3 p-3 text-stone-800">
            <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h1 className="text-base font-bold">
                    {report.teamName} 주간 리포트
                    <span className="ml-2 text-sm font-medium text-stone-500">
                        {formatPeriod(report.from, report.to)}
                    </span>
                </h1>
                <p className="text-xs text-stone-400">{renderedAt} 기준 · 총 {report.tasks.length}건</p>
            </header>

            {report.tasks.length === 0 ? (
                <p className="rounded-xl border border-stone-200 bg-white py-8 text-center text-sm text-stone-400">
                    이번 기간 업무가 없습니다.
                </p>
            ) : (
                <EmbedReportView tasks={report.tasks} />
            )}
        </main>
    );
}

/** 2026-12-03 ~ 2026-12-10 → 12/3(목) ~ 12/10(목) — 리포트 화면 기간 표기와 같다 */
function formatPeriod(from: string, to: string) {
    const fmt = (ymd: string) => {
        const [y, m, d] = ymd.split("-").map(Number);
        const dow = ["일", "월", "화", "수", "목", "금", "토"][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
        return `${m}/${d}(${dow})`;
    };
    return `${fmt(from)} ~ ${fmt(to)}`;
}
