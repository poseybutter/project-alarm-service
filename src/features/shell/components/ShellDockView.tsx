import Link from "next/link";
import type { ReactNode } from "react";
import { ArcadeDock, ArcadeDockLink, ArcadeMeter } from "@/components/arcade";
import { SHELL_COPY, type ShellNavItem } from "../content/shellNav";
import { isCurrentPath, type ShellStatus } from "../model/shellModel";

/**
 * 도크 화면 — 메뉴·상태·알림·계정 칸을 받아 그리기만 한다 (실제 연결은 AppShell, 견본은 HomeFixtureScreen).
 * PC: [레벨·EXP | 메뉴 + 알림 + 계정 | 연속 출석·남은 미션], 좁은 화면: 메뉴 + 알림 + 계정.
 */
export function ShellDockView({
    navItems,
    pathname,
    status,
    renderBadge,
    notification,
    account,
}: {
    navItems: readonly ShellNavItem[];
    pathname: string;
    status: ShellStatus | null;
    /** 메뉴 칸 배지 (예: 마스터 전용 표시) */
    renderBadge?: (item: ShellNavItem) => ReactNode;
    notification: ReactNode;
    account: ReactNode;
}) {
    const leading = status && (
        <div className="arc-dock-level">
            <span className="arc-dock-lv" aria-label={SHELL_COPY.levelAria(status.level)}>
                {SHELL_COPY.level(status.level)}
            </span>
            <span className="arc-dock-exp">
                <span aria-hidden="true">{SHELL_COPY.exp(status.progress)}</span>
                <ArcadeMeter value={status.progress} size="sm" label={SHELL_COPY.expAria(status.rank, status.progress)} />
            </span>
        </div>
    );

    const trailing = status && (
        <>
            <span className="arc-dock-chip" aria-label={SHELL_COPY.streak.aria(status.streak)}>
                <span aria-hidden="true">
                    <span className="arc-blink">{SHELL_COPY.streak.icon}</span>
                    {SHELL_COPY.streak.value(status.streak)}
                </span>
            </span>
            {status.missions !== null && (
                <Link href={SHELL_COPY.missions.href} className="arc-dock-chip" aria-label={SHELL_COPY.missions.aria(status.missions)}>
                    <span aria-hidden="true">
                        {SHELL_COPY.missions.icon} {status.missions}
                    </span>
                </Link>
            )}
        </>
    );

    return (
        <ArcadeDock label={SHELL_COPY.dockLabel} leading={leading || undefined} trailing={trailing || undefined}>
            {navItems.map((item) => (
                <ArcadeDockLink
                    key={item.key}
                    href={item.href}
                    icon={item.icon}
                    label={item.label}
                    current={isCurrentPath(pathname, item.href)}
                    badge={renderBadge?.(item)}
                />
            ))}
            {notification}
            {account}
        </ArcadeDock>
    );
}
