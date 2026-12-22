import { notFound } from "next/navigation";
import ArcadeShowcase from "@/components/arcade/ArcadeShowcase";

/** 개편 공통 부품 견본 — 로컬(next dev)에서만 열린다. 데이터를 읽거나 쓰지 않는다 */
export default function ArcadeShowcasePage() {
    if (process.env.NODE_ENV === "production") notFound();
    return <ArcadeShowcase />;
}
