"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useInbox } from "@/hooks/useInbox";
import { useNotifications } from "@/hooks/useNotifications";
import type { InboxItem } from "@/shared/inboxRules";
import { ArcadeDockBadge, ArcadeDockButton } from "@/components/arcade/ArcadeDock";
import { timeAgo } from "@/shared/utils/utils";

type Tab = "todo" | "updates";

/**
 * 헤더 벨 — 「확인할 일」(규칙: src/shared/inboxRules.ts)과 「업데이트」 두 탭.
 * 점·숫자는 확인할 일 개수만 센다. 확인할 일은 읽어서 없어지지 않고 상태가 바뀌어야 사라진다.
 * 업데이트(배포 기록)는 점을 띄우지 않고, 탭을 열면 읽음 처리한다.
 * variant="dock" 은 개편 하단 도크 칸 모양 — 패널은 같고, 도크 위쪽 오른쪽으로 열린다.
 */
export default function NotificationButton({
    dropUp,
    variant = "default",
    dockLabel = "알림",
    dockIcon = "🔔",
}: {
    dropUp?: boolean;
    variant?: "default" | "dock";
    dockLabel?: string;
    dockIcon?: string;
}) {
    const router = useRouter();
    const { items, isAdmin } = useInbox();
    const { notifications, unreadCount, readIds, markAllRead } = useNotifications();

    const [open, setOpen] = useState(false);
    const [tab, setTab] = useState<Tab>("todo");
    // 업데이트 탭을 연 시점의 "읽지 않음" — 읽음 처리 뒤에도 강조를 유지한다
    const [unreadSnapshot, setUnreadSnapshot] = useState<Set<number>>(new Set());
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        function handleClick(e: MouseEvent) {
            if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
        }
        document.addEventListener("mousedown", handleClick);
        return () => document.removeEventListener("mousedown", handleClick);
    }, []);

    function openUpdates() {
        setTab("updates");
        setUnreadSnapshot(new Set(notifications.filter((n) => !readIds.has(n.id)).map((n) => n.id)));
        void markAllRead();
    }

    function toggleOpen() {
        setOpen((prev) => {
            if (!prev) setTab("todo");
            return !prev;
        });
    }

    function go(href: string) {
        setOpen(false);
        router.push(href);
    }

    const count = items.length;
    const hasUrgent = items.some((item) => item.urgent);
    const mine = items.filter((item) => item.scope === "mine");
    const team = items.filter((item) => item.scope === "team");
    const preview = notifications.slice(0, 5);

    return (
        <div className="relative" ref={ref}>
            {variant === "dock" ? (
                <ArcadeDockButton
                    icon={dockIcon}
                    label={dockLabel}
                    current={open}
                    aria-expanded={open}
                    aria-label={count > 0 ? `확인할 일 ${count}건` : dockLabel}
                    onClick={toggleOpen}
                    badge={<ArcadeDockBadge count={count} urgent={hasUrgent} />}
                />
            ) : (
            <button
                onClick={toggleOpen}
                className="relative w-8 h-8 flex items-center justify-center"
                aria-label={count > 0 ? `확인할 일 ${count}건` : "알림"}
            >
                <span className="text-xl text-stone-400">🔔</span>
                {count > 0 && (
                    <span
                        className={`absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full text-[10px] font-bold leading-4 text-white text-center ${hasUrgent ? "bg-red-500" : "bg-amber-500"}`}
                    >
                        {count > 9 ? "9+" : count}
                    </span>
                )}
            </button>
            )}

            {open && (
                <div
                    className={`absolute w-80 max-w-[calc(100vw-1rem)] bg-white rounded-lg border-2 border-stone-200 shadow-xl z-50 overflow-hidden ${variant === "dock" ? "fixed inset-x-2 bottom-[calc(var(--dock-clearance)+0.25rem)] !w-auto !max-w-none text-left lg:absolute lg:inset-x-auto lg:right-0 lg:bottom-full lg:mb-3 lg:!w-80" : dropUp ? "bottom-full left-0 mb-2" : "right-0 top-10"}`}
                >
                    <div className="flex border-b border-stone-100" role="tablist">
                        <TabButton active={tab === "todo"} onClick={() => setTab("todo")}>
                            확인할 일{count > 0 && <span className="ml-1 text-amber-600">{count}</span>}
                        </TabButton>
                        <TabButton active={tab === "updates"} onClick={openUpdates}>
                            업데이트
                            {unreadCount > 0 && tab !== "updates" && (
                                <span className="ml-1 inline-block w-1.5 h-1.5 rounded-full bg-stone-400 align-middle" />
                            )}
                        </TabButton>
                    </div>

                    {tab === "todo" ? (
                        count === 0 ? (
                            <div className="py-10 text-center">
                                <p className="text-sm text-stone-500 font-medium">지금 챙길 일이 없어요 🎉</p>
                            </div>
                        ) : (
                            <div className="max-h-[60vh] overflow-y-auto py-1">
                                {isAdmin && team.length > 0 && mine.length > 0 && <SectionLabel>내 것</SectionLabel>}
                                {mine.map((item) => (
                                    <InboxRow key={item.key} item={item} onClick={() => go(item.href)} />
                                ))}
                                {team.length > 0 && <SectionLabel>팀</SectionLabel>}
                                {team.map((item) => (
                                    <InboxRow key={item.key} item={item} onClick={() => go(item.href)} />
                                ))}
                            </div>
                        )
                    ) : (
                        <>
                            {preview.length === 0 ? (
                                <div className="py-10 text-center">
                                    <p className="text-sm text-stone-500 font-medium">새 업데이트가 없어요 🎮</p>
                                </div>
                            ) : (
                                <div className="max-h-[60vh] overflow-y-auto py-1">
                                    {preview.map((n) => (
                                        <button
                                            key={n.id}
                                            onClick={() => go("/changelog")}
                                            className={`w-full flex items-start gap-2.5 px-4 py-2.5 text-left transition-colors ${unreadSnapshot.has(n.id) ? "bg-amber-50 hover:bg-amber-100/70" : "hover:bg-stone-50"}`}
                                        >
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-1.5 mb-0.5">
                                                    <span className="text-[10px] px-1.5 py-0.5 bg-amber-100 text-amber-700 rounded-full font-bold leading-none">
                                                        {n.version}
                                                    </span>
                                                    <span className="text-[11px] text-stone-400 shrink-0">
                                                        {timeAgo(n.created_at)}
                                                    </span>
                                                </div>
                                                <p className="text-xs font-medium text-stone-800 truncate">{n.title}</p>
                                            </div>
                                        </button>
                                    ))}
                                </div>
                            )}
                            <button
                                onClick={() => go("/changelog")}
                                className="w-full px-4 py-2.5 border-t border-stone-100 text-xs font-bold text-amber-600 hover:bg-amber-50 transition-colors"
                            >
                                모두 보기 →
                            </button>
                        </>
                    )}
                </div>
            )}
        </div>
    );
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
    return (
        <button
            type="button"
            role="tab"
            aria-selected={active}
            onClick={onClick}
            className={`flex-1 px-4 py-2.5 text-sm font-bold transition-colors ${active ? "text-stone-800 border-b-2 border-amber-500 -mb-px" : "text-stone-400 hover:text-stone-600"}`}
        >
            {children}
        </button>
    );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
    return <p className="px-4 pt-2 pb-1 text-[11px] font-bold text-stone-400">{children}</p>;
}

function InboxRow({ item, onClick }: { item: InboxItem; onClick: () => void }) {
    const badgeClass = item.urgent ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700";
    const detail =
        item.type === "accessibility"
            ? `${item.row.proj}${item.scope === "team" ? ` · ${item.row.member}` : ""} · ${item.row.inspection_status}`
            : `${fmt(item.periodStart)} ~ ${fmt(item.periodEnd)} 업무 정리`;
    return (
        <button
            type="button"
            onClick={onClick}
            className="w-full flex items-start gap-2.5 px-4 py-2.5 text-left hover:bg-stone-50 transition-colors"
        >
            <span className="text-base leading-5 shrink-0">{item.type === "accessibility" ? "♿" : "📝"}</span>
            <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 mb-0.5">
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold leading-none ${badgeClass}`}>
                        {item.badge}
                    </span>
                </div>
                <p className="text-xs font-bold text-stone-800">{item.title}</p>
                <p className="text-[11px] text-stone-500 truncate">{detail}</p>
            </div>
        </button>
    );
}

function fmt(date: Date) {
    const dow = ["일", "월", "화", "수", "목", "금", "토"][date.getDay()];
    return `${date.getMonth() + 1}/${date.getDate()}(${dow})`;
}
