import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { ArcadeIcon, type ArcadeIconName } from "./ArcadeIcons";

type Variant = "default" | "primary" | "danger";

const VARIANT_CLASS: Record<Variant, string> = {
    default: "arc-btn",
    primary: "arc-btn arc-btn-primary",
    danger: "arc-btn arc-btn-danger",
};

/** 튀어나온 버튼. primary 는 남색(저장·추가), danger 는 진한 빨강(삭제) — 화면마다 primary 는 하나만 */
export function ArcadeButton({
    variant = "default",
    icon,
    className = "",
    type = "button",
    children,
    ref,
    ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
    ref?: Ref<HTMLButtonElement>;
    variant?: Variant;
    icon?: ArcadeIconName;
    children: ReactNode;
}) {
    return (
        <button ref={ref} type={type} className={`${VARIANT_CLASS[variant]} ${className}`} {...rest}>
            {icon && <ArcadeIcon name={icon} size={20} />}
            {children}
        </button>
    );
}
