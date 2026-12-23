import { notFound } from "next/navigation";
import { HomeFixtureScreen } from "@/features/home/dev/HomeFixtureScreen";

/** 홈 견본 — 로컬(next dev)에서만 열린다. 견본 데이터만 쓰고 운영 DB 를 읽거나 쓰지 않는다 (?view=guest 로 게스트 화면) */
export default async function HomeFixturePage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
    if (process.env.NODE_ENV === "production") notFound();
    const { view } = await searchParams;
    return <HomeFixtureScreen variant={view === "guest" ? "guest" : "member"} />;
}
