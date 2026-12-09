import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import {
    STATUS_BRIEF_GROUPS,
    TYPE_SORT_ORDER,
    TYPE_TEXT_COLOR,
    briefTypeOf,
    buildBriefProjects,
    cardStatusTagColor,
    isDoneTagged,
    taskCardLines,
    type BriefProject,
    type BriefTask,
    type CardLine,
} from "@/features/report/briefCards";
import { embedRateLimitKey, loadEmbedReport } from "@/features/report/server/embedReport";
import { isEmbedTokenFormat } from "@/features/report/server/embedToken";
import { consumeSharedRateLimit } from "@/shared/server/rateLimit";

/**
 * 노션 embed 용 주간 리포트 — 이번 기간 업무 카드만, 읽기 전용 (docs/adr/리포트-노션-임베드.md)
 * - 로그인 없이 주소의 토큰으로 팀을 찾는다. 토큰이 없거나 폐기·모듈 꺼짐이면 모두 같은 404
 * - iframe 이 아닌 요청(Sec-Fetch-Dest 가 iframe 이 아님)도 404 — 헤더가 없는 브라우저는 통과
 * - 클라이언트 컴포넌트·실시간 구독 없음. 최신 내용은 노션에서 새로고침
 * - frame-ancestors(노션)·no-referrer·noindex 헤더는 src/proxy.ts·next.config.ts 가 붙인다
 */

export const metadata: Metadata = {
    title: "주간 리포트",
    robots: { index: false, follow: false },
};

type BriefTaskProject = BriefProject<BriefTask>;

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

    const sections = [...TYPE_SORT_ORDER, "기타"]
        .map((type) => ({ type, tasks: report.tasks.filter((t) => briefTypeOf(t) === type) }))
        .filter((s) => s.tasks.length > 0);
    const renderedAt = new Intl.DateTimeFormat("ko-KR", {
        timeZone: "Asia/Seoul",
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
    }).format(new Date());

    return (
        <main className="mx-auto max-w-4xl space-y-3 p-3 text-stone-800">
            <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h1 className="text-base font-bold">
                    {report.teamName} 주간 리포트
                    <span className="ml-2 text-sm font-medium text-stone-500">
                        {formatPeriod(report.from, report.to)}
                    </span>
                </h1>
                <p className="text-xs text-stone-400">{renderedAt} 기준 · 총 {report.tasks.length}건</p>
            </header>

            {sections.length === 0 ? (
                <p className="rounded-xl border border-stone-200 bg-white py-8 text-center text-sm text-stone-400">
                    이번 기간 업무가 없습니다.
                </p>
            ) : (
                sections.map((section) => (
                    <section
                        key={section.type}
                        className="overflow-hidden rounded-xl border border-stone-200 bg-white"
                    >
                        <h2 className="flex items-center gap-1.5 border-b border-stone-100 px-4 py-3">
                            <span className={`text-sm font-bold ${TYPE_TEXT_COLOR[section.type] ?? "text-stone-600"}`}>
                                {section.type}
                            </span>
                            <span className="text-xs text-stone-400">{section.tasks.length}건</span>
                        </h2>
                        <StatusGroups projects={buildBriefProjects(section.tasks)} />
                    </section>
                ))
            )}
        </main>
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

/** 리포트 카드 HTML(contentToCardHtml)과 같은 표기를 React 요소로 — HTML 문자열을 넣지 않는다 */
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

/** 2026-12-03 ~ 2026-12-10 → 12/3(목) ~ 12/10(목) — 리포트 화면 기간 표기와 같다 */
function formatPeriod(from: string, to: string) {
    const fmt = (ymd: string) => {
        const [y, m, d] = ymd.split("-").map(Number);
        const dow = ["일", "월", "화", "수", "목", "금", "토"][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
        return `${m}/${d}(${dow})`;
    };
    return `${fmt(from)} ~ ${fmt(to)}`;
}
