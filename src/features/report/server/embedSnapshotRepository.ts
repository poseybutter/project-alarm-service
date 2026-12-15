import "server-only";

import { createServiceSupabaseClient } from "@/infrastructure/supabase/server";
import type { BriefTask } from "@/features/report/briefCards";

/**
 * 끝난 리포트 기간의 임베드 저장본 (db/V95·V96, docs/adr/리포트-노션-임베드.md)
 * 업무 상태 이력이 없어서 지난 상태를 다시 계산할 수 없다 — 기간이 끝나면 그때 업무 카드를 저장해 둔다.
 * report_embed_snapshots 는 브라우저 쓰기 권한이 없어 service role 로 쓴다.
 */

/** DB check 와 같은 상한 (2MB) */
export const SNAPSHOT_MAX_BYTES = 2 * 1024 * 1024;

export type EmbedSnapshot = { tasks: BriefTask[]; takenAt: string };

/**
 * 그 기간 저장본 — 없으면 null.
 * 조회가 실패하면(V95 적용 전 등) 저장본이 없는 것처럼 최신 업무를 보여 주도록 null 을 돌려준다.
 */
export async function loadEmbedSnapshot(
    teamId: string,
    period: { from: string; to: string },
): Promise<EmbedSnapshot | null> {
    const service = createServiceSupabaseClient();
    const { data, error } = await service
        .from("report_embed_snapshots")
        .select("tasks, taken_at")
        .eq("team_id", teamId)
        .eq("period_start", period.from)
        // 끝 요일만 바꾸면 시작일이 같은 다른 기간이 생긴다 (db/V96)
        .eq("period_end", period.to)
        .maybeSingle();
    if (error) {
        console.error("[report-embed] 저장본 조회 실패", { code: error.code });
        return null;
    }
    if (!data || !Array.isArray(data.tasks)) return null;
    return { tasks: data.tasks as BriefTask[], takenAt: String(data.taken_at) };
}

export class EmbedSnapshotTooLargeError extends Error {
    constructor() {
        super("이 기간 업무가 너무 많아 저장본을 만들 수 없어요.");
    }
}

/**
 * 저장본 저장. overwrite 가 false 면 이미 있을 때 건드리지 않는다 (크론 — 여러 번 돌아도 처음 저장본 유지).
 * 저장했으면 taken_at, 이미 있어서 건너뛰었으면 null.
 */
export async function saveEmbedSnapshot(input: {
    teamId: string;
    period: { from: string; to: string };
    tasks: BriefTask[];
    takenBy: string | null;
    overwrite: boolean;
}): Promise<string | null> {
    if (Buffer.byteLength(JSON.stringify(input.tasks)) > SNAPSHOT_MAX_BYTES) throw new EmbedSnapshotTooLargeError();
    const service = createServiceSupabaseClient();
    const takenAt = new Date().toISOString();
    const { data, error } = await service
        .from("report_embed_snapshots")
        .upsert(
            {
                team_id: input.teamId,
                period_start: input.period.from,
                period_end: input.period.to,
                tasks: input.tasks,
                taken_by: input.takenBy,
                taken_at: takenAt,
            },
            { onConflict: "team_id,period_start,period_end", ignoreDuplicates: !input.overwrite },
        )
        .select("taken_at");
    if (error) throw error;
    // ignoreDuplicates 로 건너뛰면 행이 돌아오지 않는다
    return data && data.length > 0 ? String(data[0].taken_at) : null;
}
