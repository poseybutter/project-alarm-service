"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import MasterOnlyBadge from "@/components/MasterOnlyBadge";
import NotificationButton from "@/components/NotificationButton";
import { SHELL_ACCOUNT, SHELL_COPY, SHELL_NAV } from "../content/shellNav";
import { useShellStatus } from "../hooks/useShellStatus";
import { isCurrentPath, shouldShowShell, visibleNavItems } from "../model/shellModel";
import { ShellAccountMenu } from "./ShellAccountMenu";
import { ShellDockView } from "./ShellDockView";

/**
 * 공통 틀 실제 연결 — 로그인·팀 모듈·경로로 도크를 붙일지 정하고, 상태·알림·계정을 연결한다.
 * 레이아웃이 모든 화면에 한 번 붙인다. 그리기는 ShellDockView.
 */
export function AppShell() {
    const { member, loading, modules } = useAuth();
    const pathname = usePathname();
    const status = useShellStatus();

    // 화면을 옮기면 맨 위부터
    useEffect(() => {
        window.scrollTo(0, 0);
    }, [pathname]);

    if (!shouldShowShell({ pathname, loading, member })) return null;

    return (
        <ShellDockView
            navItems={visibleNavItems(SHELL_NAV, modules)}
            pathname={pathname}
            status={status}
            renderBadge={(item) => (item.module ? <MasterOnlyBadge module={item.module} /> : null)}
            notification={<NotificationButton variant="dock" dockLabel={SHELL_COPY.notifications.label} dockIcon={SHELL_COPY.notifications.icon} />}
            account={<ShellAccountMenu current={isCurrentPath(pathname, SHELL_ACCOUNT.trigger.href)} />}
        />
    );
}
