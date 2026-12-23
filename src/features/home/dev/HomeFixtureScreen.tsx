"use client";

import { HomeScreen } from "../components/HomeScreen";
import { useHomeFixture } from "./useHomeFixture";

/** 견본 데이터로 그린 홈 화면 (/dev/arcade/home) */
export function HomeFixtureScreen({ variant }: { variant: "member" | "guest" }) {
    return <HomeScreen controller={useHomeFixture(variant)} />;
}
