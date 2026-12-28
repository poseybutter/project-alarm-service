"use client";

import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { ArcadeConfirm, ArcadeToast } from "@/components/arcade";
import type { ConfirmRequest, ScreenCelebration } from "../model/screenFeedback";

// 이벤트가 있을 때만 뜨는 연출 — 첫 로드 번들에서 뺀다 (개편 랭크업 화면으로 교체 예정)
const LevelUpOverlay = dynamic(() => import("@/components/LevelUpOverlay"), { ssr: false });
const ExpPopup = dynamic(() => import("@/components/ExpPopup"), { ssr: false });

/**
 * 확인 창·랭크업·EXP·토스트를 그린다. 상태는 useScreenFeedback.
 * 확인 창은 수정 창 위에 떠야 하므로 수정 창보다 뒤에 둔다.
 */
export function ScreenFeedback({
    celebration,
    confirm,
    toast,
    onResolveConfirm,
    onDismissLevelUp,
    onExpGainDone,
    onDismissToast,
    children,
}: {
    celebration: ScreenCelebration;
    confirm: ConfirmRequest | null;
    toast: string | null;
    onResolveConfirm: (confirmed: boolean) => void;
    onDismissLevelUp: () => void;
    onExpGainDone: (id: string) => void;
    onDismissToast: () => void;
    /** 화면에만 있는 연출 (예: 홈의 MVP) — 랭크업 위에 뜬다 */
    children?: ReactNode;
}) {
    return (
        <>
            <ArcadeConfirm
                key={confirm?.notice ? "notice" : "confirm"}
                open={confirm !== null}
                title={confirm?.title ?? ""}
                body={<span className="arc-prewrap">{confirm?.body}</span>}
                confirmLabel={confirm?.confirmLabel}
                notice={confirm?.notice}
                onConfirm={() => onResolveConfirm(true)}
                onCancel={() => onResolveConfirm(false)}
            />
            {celebration.levelUp && (
                <LevelUpOverlay show level={celebration.levelUp.level} levelName={celebration.levelUp.rank} onClose={onDismissLevelUp} />
            )}
            {children}
            {celebration.expGains.map((gain) => (
                <ExpPopup key={gain.id} amount={gain.amount} x={gain.at.x} y={gain.at.y} type={gain.kind} onDone={() => onExpGainDone(gain.id)} />
            ))}
            <ArcadeToast message={toast} onClose={onDismissToast} />
        </>
    );
}
