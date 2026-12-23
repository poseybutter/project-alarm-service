import { supabase } from "@/infrastructure/supabase/client";
import { normalizeProject } from "@/shared/utils/utils";
import type { Player, Project, Season, Task } from "@/shared/types";
import { getTeamRoster, type RosterEntry } from "@/features/gamification/api/getTeamRoster";
import { pickWeeklyMvp, type WeeklyMvp } from "../model/weeklyMvp";

// 홈에서 실제로 사용하는 컬럼만 조회 — 전송량·파싱 비용 절감
const TASK_COLS = "id,content,content_items,status,priority,type,proj,issue,workload,start_date,end_date,is_starred,is_plan,is_excluded_today,member,show_on_team_calendar,progress,created_at";
const PLAYER_COLS = "id,name,exp,month_exp,week_exp,level,icons,attend_last,attend_streak,total_done,urgent_done,on_time_done,avatar_url,team_id";
const PROJECT_COLS = "id,name,members,member,is_archived";

export type HomeData = {
    player: Player | null;
    myTasks: Task[];
    guestTeamTasks: Task[];
    projects: Project[];
};

/** 홈 화면 데이터 일괄 조회 — 응답 경합·재조회 관리는 TanStack Query 담당 */
export async function fetchHomeData(
    teamId: string,
    member: string,
    isGuest: boolean,
    playerId: number | null,
): Promise<HomeData> {
    // 본인 player 는 team-context 의 playerId(멤버십 연결 행)로 찾는다.
    // 이름 조회는 동명이인·이름 변경 시 다른 행을 가리킬 수 있어 폴백으로만 쓴다.
    const playerQuery = supabase.from("players").select(PLAYER_COLS);
    const [playerRes, myTaskRes, guestTaskRes, projRes] =
        await Promise.all([
        (playerId != null
            ? playerQuery.eq("id", playerId)
            : playerQuery.eq("team_id", teamId).eq("name", member)
        ).maybeSingle(),
        supabase
            .from("tasks")
            .select(TASK_COLS)
            .eq("team_id", teamId)
            .eq("member", member)
            .order("end_date", { ascending: true }),
        isGuest
            ? supabase
                  .from("tasks")
                  .select(TASK_COLS)
                  .eq("team_id", teamId)
                  .order("end_date", { ascending: true })
            : Promise.resolve({ data: [] as Task[], error: null }),
        supabase
            .from("projects")
            .select(PROJECT_COLS)
            .eq("team_id", teamId)
            .order("name", { ascending: true }),
    ]);

    // 실패를 빈 결과로 캐시하지 않도록 throw — retry·isError 는 Query 담당
    for (const res of [playerRes, myTaskRes, guestTaskRes, projRes]) {
        if (res.error) throw res.error;
    }

    return {
        player: (playerRes.data as Player | null) ?? null,
        myTasks: (myTaskRes.data as Task[]) || [],
        guestTeamTasks: (guestTaskRes.data as Task[]) || [],
        projects: (projRes.data || []).map((row) =>
            normalizeProject(row as Record<string, unknown>),
        ),
    };
}

/** 잔디용 날짜별 활동 수 */
export async function fetchActivityCounts(teamId: string, member: string, from: string, to: string): Promise<Record<string, number>> {
    const { data, error } = await supabase
        .from("attendance")
        .select("date, activity_count")
        .eq("team_id", teamId)
        .eq("member", member)
        .gte("date", from)
        .lte("date", to);
    if (error) throw error;
    const counts: Record<string, number> = {};
    for (const row of data ?? []) counts[row.date as string] = Number(row.activity_count ?? 0);
    return counts;
}

export type SeasonSnapshot = { season: Season | null; roster: RosterEntry[] };

/** 진행 중(없으면 가장 최근 종료) 시즌과 팀 EXP 랭킹 */
export async function fetchSeasonSnapshot(teamId: string): Promise<SeasonSnapshot> {
    const { data: seasons, error } = await supabase
        .from("seasons")
        .select("*")
        .eq("team_id", teamId)
        .order("range_end", { ascending: false })
        .limit(2);
    if (error) throw error;
    const list = (seasons ?? []) as Season[];
    const season = list.find((s) => s.status === "active") ?? list.find((s) => s.status === "ended") ?? null;
    if (!season) return { season: null, roster: [] };
    return { season, roster: await getTeamRoster(supabase, teamId) };
}

/**
 * 지난주 MVP — 지난주 EXP(last_week_exp, db/V87) + 지난주 완료 업무 × 50 점이 가장 높은 활성 구성원.
 * 동점이면 EXP 가 높은 쪽. 후보가 없으면 null.
 */
export async function fetchWeeklyMvp(
    teamId: string,
    activeMembers: readonly string[],
    range: { from: string; to: string },
): Promise<WeeklyMvp | null> {
    const [players, tasks] = await Promise.all([
        supabase.from("players").select("name, last_week_exp").eq("team_id", teamId),
        supabase
            .from("tasks")
            .select("member, end_date")
            .eq("team_id", teamId)
            .eq("status", "완료")
            .not("end_date", "is", null)
            .gte("end_date", range.from)
            .lte("end_date", range.to),
    ]);
    if (players.error) throw players.error;
    if (tasks.error) throw tasks.error;
    return pickWeeklyMvp(
        (players.data ?? []).map((p) => ({ name: p.name as string, weekExp: Number(p.last_week_exp ?? 0) })),
        (tasks.data ?? []).map((t) => t.member as string | null),
        activeMembers,
    );
}
