import type { Metadata } from "next";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import ModuleGuard from "@/components/ModuleGuard";
import { getServerCurrentTeamRole } from "@/infrastructure/supabase/server";
import { loadTeamModulesForUser } from "@/features/team-context/server/teamModules";

export const dynamic = "force-dynamic";

// 작은 창 제목 표시줄에 보이는 이름
export const metadata: Metadata = { title: "오늘의 퀘스트" };

// 퀘스트 작은 창(Safari·Firefox PC 의 포털) — /quests 와 같은 게이미피케이션 모듈 검사를 거친다.
// Server-side gamification check: redirect before rendering if the module is
// disabled for the user's current team. RLS policies (V47+) additionally block
// direct Supabase reads/writes from the client for inactive teams.
// 판정은 화면 ModuleGuard·API 와 같다 — 앱 마스터(db/V89)는 꺼진 모듈도 통과
export default async function QuestWindowLayout({ children }: { children: ReactNode }) {
    const { supabase, user, teamId } = await getServerCurrentTeamRole();

    if (teamId && !(await loadTeamModulesForUser(supabase, teamId, user?.email)).has("gamification")) {
        redirect("/home");
    }

    return <ModuleGuard module="gamification">{children}</ModuleGuard>;
}
