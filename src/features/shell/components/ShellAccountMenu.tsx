"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArcadeDockButton } from "@/components/arcade/ArcadeDock";
import { useAuth } from "@/components/AuthProvider";
import MasterOnlyBadge from "@/components/MasterOnlyBadge";
import { signOut } from "@/infrastructure/supabase/auth";
import { SHELL_ACCOUNT, SHELL_COPY } from "../content/shellNav";
import { accountMenuItems, type AccountMenuKey } from "../model/shellModel";

/**
 * 도크의 「프로필」 칸 — 누르면 계정 메뉴(프로필·에이전트·관리자 콘솔·로그아웃)가 위로 열린다.
 * 항목 조건은 shellModel.accountMenuItems (기존 UserMenu 와 같은 기준). Esc·바깥 클릭으로 닫힌다.
 */
export function ShellAccountMenu({ current }: { current: boolean }) {
    const { member, role, orgGrade, modules } = useAuth();
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const wrapRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const menuId = useId();

    useEffect(() => {
        if (!open) return;
        function onPointer(event: PointerEvent) {
            if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
        }
        function onKey(event: KeyboardEvent) {
            if (event.key === "Escape") {
                setOpen(false);
                triggerRef.current?.focus();
            }
        }
        document.addEventListener("pointerdown", onPointer);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("pointerdown", onPointer);
            document.removeEventListener("keydown", onKey);
        };
    }, [open]);

    if (!member) return null;
    const keys = accountMenuItems({ modules, role, hasOrgGrade: orgGrade !== null });
    const trigger = SHELL_ACCOUNT.trigger;

    async function select(key: AccountMenuKey) {
        setOpen(false);
        if (key === "logout") {
            await signOut();
            // AuthProvider 가 SIGNED_OUT 에서 상태를 정리하므로 전체 새로고침은 필요 없다
            router.push("/login");
            return;
        }
        router.push(SHELL_ACCOUNT.items[key].href);
    }

    return (
        <div className="arc-dock-menu-wrap" ref={wrapRef}>
            <ArcadeDockButton
                ref={triggerRef}
                icon={trigger.icon}
                label={trigger.label}
                current={current || open}
                aria-label={SHELL_COPY.accountLabel(member)}
                aria-expanded={open}
                aria-controls={open ? menuId : undefined}
                onClick={() => setOpen((v) => !v)}
            />
            {open && (
                <ul id={menuId} className="arc-dock-menu">
                    {keys.map((key) => {
                        const item = SHELL_ACCOUNT.items[key];
                        return (
                            <li key={key}>
                                <button type="button" className="arc-dock-menu-item" data-danger={key === "logout" || undefined} onClick={() => void select(key)}>
                                    <span aria-hidden="true">{item.icon}</span>
                                    {item.label}
                                    {key === "agents" && <MasterOnlyBadge module="agent" />}
                                </button>
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
}
