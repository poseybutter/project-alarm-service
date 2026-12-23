import Link from "next/link";
import type { ReactNode } from "react";

/** 알림 띠 — 흰 바탕 + 검은 그림자. 누르면 href 로 간다 (예: 시즌 배너 → 명예의 전당) */
export function ArcadeBanner({
    href,
    icon,
    kicker,
    title,
    sub,
}: {
    href: string;
    icon?: ReactNode;
    /** 제목 위 작은 줄 */
    kicker?: ReactNode;
    title: ReactNode;
    sub?: ReactNode;
}) {
    return (
        <Link href={href} className="arc-banner">
            {icon && (
                <span aria-hidden="true" className="arc-banner-icon">
                    {icon}
                </span>
            )}
            <span className="arc-banner-text">
                {kicker && <span className="arc-banner-kicker">{kicker}</span>}
                <span className="arc-banner-title">{title}</span>
                {sub && <span className="arc-banner-sub">{sub}</span>}
            </span>
            <span aria-hidden="true" className="arc-banner-arrow">
                &gt;
            </span>
        </Link>
    );
}
