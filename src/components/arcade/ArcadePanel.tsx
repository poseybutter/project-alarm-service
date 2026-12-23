import type { ReactNode } from "react";

/**
 * 흰 패널 — 청록 머리(아이콘·제목·건수·오른쪽 동작) + 본문. 게임 화면(홈 등)의 구역 단위.
 * 창(ArcadeWindow, 회색)은 관리·설정 화면용이다.
 */
export function ArcadePanel({
    title,
    icon,
    meta,
    actions,
    headingLevel = 2,
    className = "",
    bodyClassName = "",
    children,
}: {
    title: ReactNode;
    /** 제목 앞 장식 (화면 읽기에서 건너뜀) */
    icon?: ReactNode;
    /** 제목 옆 작은 정보 (예: 건수) */
    meta?: ReactNode;
    actions?: ReactNode;
    headingLevel?: 2 | 3;
    className?: string;
    bodyClassName?: string;
    children?: ReactNode;
}) {
    const Heading = `h${headingLevel}` as const;
    return (
        <section className={`arc-panel ${className}`}>
            <div className="arc-panel-head">
                <Heading className="arc-panel-title">
                    {icon && <span aria-hidden="true">{icon} </span>}
                    {title}
                </Heading>
                {meta && <span className="arc-panel-meta">{meta}</span>}
                {actions && <div className="arc-panel-actions">{actions}</div>}
            </div>
            <div className={`arc-panel-body ${bodyClassName}`}>{children}</div>
        </section>
    );
}
