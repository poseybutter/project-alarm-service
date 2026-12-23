import Link from "next/link";
import type { ReactNode } from "react";

/**
 * 알림 띠 — 흰 바탕 + 검은 그림자. 누르면 href 로 간다 (예: 시즌 배너 → 명예의 전당).
 * badge 는 제목 뒤 노란 강조 (예: 「D-9」), bob 이면 위아래로 살짝 떠 있다.
 */
export function ArcadeBanner({
    href,
    icon,
    kicker,
    title,
    badge,
    sub,
    bob = false,
}: {
    href: string;
    icon?: ReactNode;
    /** 제목 위 작은 줄 */
    kicker?: ReactNode;
    title: ReactNode;
    badge?: ReactNode;
    sub?: ReactNode;
    bob?: boolean;
}) {
    return (
        <Link href={href} className="arc-banner" data-bob={bob || undefined}>
            {icon && (
                <span aria-hidden="true" className="arc-banner-icon">
                    {icon}
                </span>
            )}
            <span className="arc-banner-text">
                {kicker && <span className="arc-banner-kicker">{kicker}</span>}
                <span className="arc-banner-title">
                    {title}
                    {badge && (
                        <>
                            {" "}
                            <span className="arc-banner-badge">{badge}</span>
                        </>
                    )}
                </span>
                {sub && <span className="arc-banner-sub">{sub}</span>}
            </span>
            <span aria-hidden="true" className="arc-banner-arrow">
                &gt;
            </span>
        </Link>
    );
}
