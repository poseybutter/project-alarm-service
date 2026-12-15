import "server-only";

import { createHash } from "node:crypto";
import { createServiceSupabaseClient } from "@/infrastructure/supabase/server";
import { listActiveTeamMembers } from "@/features/identity/server/identityRepository";
import { loadEnabledTeamModules } from "@/features/team-context/server/teamModules";
import { isWeeklyReportTask, type BriefTask } from "@/features/report/briefCards";
import type { EmbedStyles } from "@/features/report/embedStyles";
import { DEFAULT_REPORT_END_DOW, DEFAULT_REPORT_START_DOW, normalizeDow } from "@/shared/constants";
import { getReportPeriod, seoulToday } from "@/shared/reportPeriod";
import { toLocalYmd } from "@/shared/utils/toLocalYmd";
import { loadEmbedSnapshot, saveEmbedSnapshot } from "./embedSnapshotRepository";
import { loadEmbedStylesForDisplay } from "./embedStylesRepository";
import { hashEmbedToken, isEmbedTokenFormat } from "./embedToken";

/** 카드에 필요한 컬럼만 — 공수·캘린더 연동 등은 읽지 않는다 */
const EMBED_TASK_COLUMNS =
    "id, member, type, proj, content, content_items, status, issue, is_plan, is_starred, start_date, end_date, work_start, work_end";

/** last_used_at 은 이 간격보다 오래됐을 때만 갱신한다 (조회마다 쓰지 않게) */
const LAST_USED_REFRESH_MS = 10 * 60 * 1000;

/**
 * 임베드 페이지 IP 별 레이트리밋 키 — 토큰은 추측할 수 없는 길이라 무차별 대입보다 DB 조회 남용을 막는 용도.
 * (requestRateLimitKey 는 Request 를 받아 서버 컴포넌트에서 쓰지 않는다)
 */
export function embedRateLimitKey(ip: string) {
    return createHash("sha256").update(`report-embed:${ip}`).digest("base64url");
}

export type EmbedReport = {
    teamName: string;
    /** YYYY-MM-DD */
    from: string;
    to: string;
    tasks: BriefTask[];
    /** 그 기간 꾸밈 (db/V92) — 그 주에 저장한 것이 없으면 앞선 주에서 이어받는다. 읽지 못하면 빈 꾸밈 */
    styles: EmbedStyles;
    /** 담당자별 보기 순서 — 관리자 화면에서 저장한 팀원 순서(이름만) */
    memberOrder: string[];
    /** 끝난 기간 저장본(db/V95)을 보여 주면 그 저장 시각, 최신 업무면 null */
    snapshotAt: string | null;
};

/** 팀원 이름 순서 (team_memberships.sort_order) — 못 읽으면 빈 목록(가나다순으로 보인다) */
async function loadMemberOrder(service: ReturnType<typeof createServiceSupabaseClient>, teamId: string): Promise<string[]> {
    try {
        return (await listActiveTeamMembers(service, teamId)).map((m) => m.name);
    } catch (error) {
        console.error("[report-embed] 팀원 순서 조회 실패", { code: (error as { code?: string })?.code });
        return [];
    }
}

/** 팀의 이번(offset 0)·지난(-1) 리포트 기간 — 팀 리포트 요일(V88) 기준 */
export function teamReportPeriod(team: Record<string, unknown>, offset = 0) {
    const startDow = normalizeDow(team.report_start_dow, DEFAULT_REPORT_START_DOW);
    const endDow = normalizeDow(team.report_end_dow, DEFAULT_REPORT_END_DOW);
    const { start, end } = getReportPeriod(seoulToday(), offset, startDow, endDow);
    return { from: toLocalYmd(start), to: toLocalYmd(end) };
}

/** 팀의 offset 주 기간 — 링크 발급용 (모듈과 무관: 리포트가 꺼져도 링크를 관리할 수 있다). 팀이 없으면 null */
export async function loadTeamWeekPeriod(teamId: string, offset: number) {
    const service = createServiceSupabaseClient();
    const { data: team, error } = await service.from("teams").select("*").eq("id", teamId).maybeSingle();
    if (error) throw error;
    return team ? teamReportPeriod(team, offset) : null;
}

/**
 * 팀의 리포트 기간 업무 카드 (service role) — 임베드 페이지와 임베드 꾸미기 API 가 같이 쓴다.
 * 기간: period 를 주면 그 기간(주별 링크, db/V94), 아니면 offset 주(기본 이번 주)를 팀 리포트 요일로 계산한다.
 * 보관된 팀·리포트 모듈 꺼짐은 null. service role 은 RLS 모듈 가드(db/V78)를 거치지 않으므로 여기서 확인한다.
 */
export async function loadTeamEmbedContext(
    teamId: string,
    /** live: 저장본을 보지 않고 지금 업무를 읽는다 (저장본을 만들 때) */
    options: { period?: { from: string; to: string }; offset?: number; live?: boolean } = {},
) {
    const service = createServiceSupabaseClient();
    const [{ data: team, error: teamError }, modules] = await Promise.all([
        // report_start_dow·report_end_dow(V88) 가 없는 환경에서도 실패하지 않도록 전체 컬럼
        service.from("teams").select("*").eq("id", teamId).maybeSingle(),
        loadEnabledTeamModules(service, teamId),
    ]);
    if (teamError) throw teamError;
    if (!team || (team.status ?? "active") !== "active") return null;
    if (!modules.has("report")) return null;

    const { from, to } = options.period ?? teamReportPeriod(team, options.offset ?? 0);
    const ended = isPeriodEnded(to);
    // 끝난 기간은 저장본(db/V95)을 보여 준다 — 저장본이 없으면(V95 이전 기간·크론 전) 최신 업무
    const [snapshot, memberOrder] = await Promise.all([
        ended && !options.live ? loadEmbedSnapshot(teamId, { from, to }) : Promise.resolve(null),
        loadMemberOrder(service, teamId),
    ]);
    const tasks = snapshot ? snapshot.tasks : await loadLiveTasks(service, teamId, from, to);

    return {
        team: team as Record<string, unknown>,
        teamName: String(team.name ?? teamId),
        from,
        to,
        tasks,
        memberOrder,
        /** 기간 끝 요일(회의날)이 지났는가 */
        ended,
        /** 저장본을 보여 주는 중이면 그 저장 시각 */
        snapshotAt: snapshot?.takenAt ?? null,
    };
}

/** 오늘(KST)이 기간 끝날(회의날)보다 뒤인가 — 회의날 당일까지는 진행 중 */
export function isPeriodEnded(to: string, now: Date = new Date()) {
    const t = seoulToday(now);
    const today = `${t.year}-${String(t.month + 1).padStart(2, "0")}-${String(t.day).padStart(2, "0")}`;
    return to < today;
}

/** 그 기간 업무 카드 (지금 상태) */
async function loadLiveTasks(
    service: ReturnType<typeof createServiceSupabaseClient>,
    teamId: string,
    from: string,
    to: string,
): Promise<BriefTask[]> {
    const { data, error } = await service
        .from("tasks")
        .select(EMBED_TASK_COLUMNS)
        .eq("team_id", teamId)
        // ReportPage loadTasks 와 같은 조건 — 규칙은 isWeeklyReportTask
        .or(
            [
                `and(work_start.lte.${to},work_end.gte.${from})`,
                "and(is_plan.eq.true,or(status.is.null,status.neq.완료))",
            ].join(","),
        )
        .order("created_at", { ascending: false });
    if (error) throw error;
    return ((data ?? []) as BriefTask[]).filter((t) => isWeeklyReportTask(t, from, to));
}

/**
 * 토큰으로 팀의 리포트 업무 카드를 읽는다 (service role). 주별 링크는 그 주, 자동 링크(기간 없음)는 이번 주.
 * 토큰 형식 오류·없음·폐기·보관된 팀·리포트 모듈 꺼짐은 모두 null — 호출부는 같은 404 로 응답한다.
 */
export async function loadEmbedReport(token: string): Promise<EmbedReport | null> {
    if (!isEmbedTokenFormat(token)) return null;

    const service = createServiceSupabaseClient();
    const { data: row, error: tokenError } = await service
        .from("report_embed_tokens")
        .select("id, team_id, last_used_at, period_start, period_end")
        .eq("token_hash", hashEmbedToken(token))
        .is("revoked_at", null)
        .maybeSingle();
    if (tokenError) throw tokenError;
    if (!row) return null;

    const teamId = String(row.team_id);
    const period = row.period_start && row.period_end ? { from: String(row.period_start), to: String(row.period_end) } : undefined;
    const context = await loadTeamEmbedContext(teamId, { period });
    if (!context) return null;

    const [styles] = await Promise.all([
        loadEmbedStylesForDisplay(teamId, context.from),
        touchLastUsed(row.id, row.last_used_at),
    ]);

    return {
        teamName: context.teamName,
        from: context.from,
        to: context.to,
        tasks: context.tasks,
        styles,
        memberOrder: context.memberOrder,
        snapshotAt: context.snapshotAt,
    };
}

/** 유출 의심 판단용 사용 기록 — 실패해도 페이지는 보여 준다 */
async function touchLastUsed(id: number, lastUsedAt: string | null) {
    const now = Date.now();
    if (lastUsedAt && now - Date.parse(lastUsedAt) < LAST_USED_REFRESH_MS) return;
    const service = createServiceSupabaseClient();
    const { error } = await service
        .from("report_embed_tokens")
        .update({ last_used_at: new Date(now).toISOString() })
        .eq("id", id)
        .is("revoked_at", null);
    if (error) console.error("[report-embed] last_used_at 갱신 실패", { code: error.code });
}

export type SnapshotResult =
    | { status: "saved"; period: { from: string; to: string }; takenAt: string }
    | { status: "exists"; period: { from: string; to: string } }
    | { status: "not_ended"; period: { from: string; to: string } }
    | { status: "period_changed"; period: { from: string; to: string } }
    | { status: "unavailable" };

/**
 * offset 주의 지금 업무를 저장본(db/V95)으로 저장한다 — 끝난 기간만.
 * overwrite 가 false 면(크론) 이미 있는 저장본은 그대로 둔다. 보관된 팀·리포트 모듈 꺼짐은 unavailable.
 */
export async function snapshotTeamPeriod(
    teamId: string,
    offset: number,
    options: {
        takenBy: string | null;
        overwrite: boolean;
        /** 화면에서 본 기간 — 그 사이 날짜가 바뀌어 offset 이 가리키는 기간이 달라졌으면 저장하지 않는다 */
        expectedPeriod?: { from: string; to: string };
    },
): Promise<SnapshotResult> {
    const context = await loadTeamEmbedContext(teamId, { offset, live: true });
    if (!context) return { status: "unavailable" };
    const period = { from: context.from, to: context.to };
    const expected = options.expectedPeriod;
    if (expected && (expected.from !== period.from || expected.to !== period.to)) return { status: "period_changed", period };
    if (!context.ended) return { status: "not_ended", period };
    const takenAt = await saveEmbedSnapshot({
        teamId,
        period,
        tasks: context.tasks,
        takenBy: options.takenBy,
        overwrite: options.overwrite,
    });
    return takenAt ? { status: "saved", period, takenAt } : { status: "exists", period };
}
