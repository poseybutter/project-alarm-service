import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";

/**
 * 하단 도크 — PC 는 화면 아래 가운데 떠 있는 상자, 좁은 화면은 폭 전체 하단 바.
 * leading·trailing 은 좁은 화면에서 숨는 보조 칸(레벨·연속 출석 등), 가운데 children 은 메뉴 칸.
 */
export function ArcadeDock({
    label,
    leading,
    trailing,
    children,
}: {
    label: string;
    leading?: ReactNode;
    trailing?: ReactNode;
    children: ReactNode;
}) {
    return (
        <div className="arc-dock-wrap">
            <nav className="arc-dock" aria-label={label}>
                {leading && (
                    <>
                        <div className="arc-dock-side">{leading}</div>
                        <span className="arc-dock-sep" aria-hidden="true" />
                    </>
                )}
                <div className="arc-dock-items">{children}</div>
                {trailing && (
                    <>
                        <span className="arc-dock-sep" aria-hidden="true" />
                        <div className="arc-dock-side">{trailing}</div>
                    </>
                )}
            </nav>
        </div>
    );
}

function DockItemBody({ icon, label, badge }: { icon: ReactNode; label: ReactNode; badge?: ReactNode }) {
    return (
        <>
            <span aria-hidden="true" className="arc-dock-icon">
                {icon}
            </span>
            <span className="arc-dock-label">{label}</span>
            {badge}
        </>
    );
}

/** 도크 메뉴 링크 — 현재 화면이면 노란 칸 + aria-current */
export function ArcadeDockLink({ href, icon, label, current, badge }: { href: string; icon: ReactNode; label: ReactNode; current: boolean; badge?: ReactNode }) {
    return (
        <Link href={href} className="arc-dock-item" aria-current={current ? "page" : undefined}>
            <DockItemBody icon={icon} label={label} badge={badge} />
        </Link>
    );
}

/** 도크 메뉴 버튼 — 메뉴·패널을 여는 칸 (알림·계정). current 면 노란 칸 */
export function ArcadeDockButton({
    icon,
    label,
    badge,
    current = false,
    ref,
    ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: ReactNode; label: ReactNode; badge?: ReactNode; current?: boolean; ref?: Ref<HTMLButtonElement> }) {
    return (
        <button ref={ref} type="button" className="arc-dock-item" data-current={current || undefined} {...rest}>
            <DockItemBody icon={icon} label={label} badge={badge} />
        </button>
    );
}

/** 칸 위 숫자 배지 (예: 확인할 일 수). urgent 면 빨강 */
export function ArcadeDockBadge({ count, urgent = false }: { count: number; urgent?: boolean }) {
    if (count <= 0) return null;
    return (
        <span className="arc-dock-badge" data-urgent={urgent || undefined} aria-hidden="true">
            {count > 9 ? "9+" : count}
        </span>
    );
}
