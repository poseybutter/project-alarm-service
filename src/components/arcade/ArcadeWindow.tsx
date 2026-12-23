import type { HTMLAttributes, ReactNode } from "react";

/** #bbb 창 — 투명 머리(제목 + 오른쪽 동작) + 옅은 구분선 + 본문 */
export function ArcadeWindow({
    title,
    actions,
    cursor = false,
    headingLevel = 2,
    className = "",
    children,
    ...rest
}: HTMLAttributes<HTMLElement> & {
    title?: ReactNode;
    actions?: ReactNode;
    /** 제목 뒤 깜빡이는 _ */
    cursor?: boolean;
    headingLevel?: 1 | 2 | 3;
    children?: ReactNode;
}) {
    const Heading = `h${headingLevel}` as const;
    return (
        <section className={`arc-win ${className}`} {...rest}>
            {(title || actions) && (
                <div className="arc-win-head">
                    {title && <Heading className={`arc-win-title ${cursor ? "arc-cursor" : ""}`}>{title}</Heading>}
                    {actions && <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>{actions}</div>}
                </div>
            )}
            {children}
        </section>
    );
}
