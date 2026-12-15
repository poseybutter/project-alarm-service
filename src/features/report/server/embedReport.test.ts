import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 끝난 기간 저장본 (db/V95) — 회의날이 지난 기간은 저장본을, 진행 중인 기간은 지금 업무를 보여 준다.
 * 저장은 끝난 기간만, 크론은 이미 있는 저장본을 덮어쓰지 않는다.
 */

const { mockLoadSnapshot, mockSaveSnapshot, tables } = vi.hoisted(() => ({
    mockLoadSnapshot: vi.fn(),
    mockSaveSnapshot: vi.fn(),
    tables: { tasks: [] as unknown[] },
}));

vi.mock("server-only", () => ({}));
vi.mock("./embedSnapshotRepository", () => ({
    loadEmbedSnapshot: (...args: unknown[]) => mockLoadSnapshot(...args),
    saveEmbedSnapshot: (...args: unknown[]) => mockSaveSnapshot(...args),
}));
vi.mock("./embedStylesRepository", () => ({ loadEmbedStylesForDisplay: vi.fn(async () => ({})) }));
vi.mock("@/features/team-context/server/teamModules", () => ({
    loadEnabledTeamModules: vi.fn(async () => new Set(["report"])),
}));
vi.mock("@/features/identity/server/identityRepository", () => ({
    listActiveTeamMembers: vi.fn(async () => [{ name: "김" }]),
}));

/** select·eq·or·order 를 이어 쓰고, maybeSingle 이나 await 로 결과를 받는 최소 쿼리 */
function query(table: string) {
    const result = () =>
        table === "teams"
            ? { data: { id: "t1", name: "팀", status: "active", report_start_dow: 4, report_end_dow: 4 }, error: null }
            : { data: tables.tasks, error: null };
    const builder: Record<string, unknown> = {};
    for (const name of ["select", "eq", "or", "order", "is", "in"]) builder[name] = () => builder;
    builder.maybeSingle = async () => result();
    builder.then = (resolve: (value: unknown) => unknown) => resolve(result());
    return builder;
}
vi.mock("@/infrastructure/supabase/server", () => ({
    createServiceSupabaseClient: () => ({ from: (table: string) => query(table) }),
}));

const { isPeriodEnded, loadTeamEmbedContext, snapshotTeamPeriod } = await import("./embedReport");

const liveTask = {
    id: 1,
    member: "김",
    type: "프로젝트",
    proj: "A몰",
    content: "화면 작업",
    content_items: null,
    status: "완료",
    issue: null,
    is_plan: false,
    is_starred: false,
    start_date: null,
    end_date: null,
    work_start: "2026-12-04",
    work_end: "2026-12-09",
};

beforeEach(() => {
    vi.useFakeTimers();
    // 2026-12-11(금) 10:00 KST — 목~목 팀의 12/3~12/10 기간은 끝났다
    vi.setSystemTime(new Date("2026-12-11T01:00:00Z"));
    tables.tasks = [liveTask];
    mockLoadSnapshot.mockReset();
    mockSaveSnapshot.mockReset();
});

describe("isPeriodEnded", () => {
    it("회의날 당일까지는 진행 중, 다음 날부터 끝남 (KST)", () => {
        expect(isPeriodEnded("2026-12-10", new Date("2026-12-10T14:59:00Z"))).toBe(false); // 12/10 23:59 KST
        expect(isPeriodEnded("2026-12-10", new Date("2026-12-10T15:00:00Z"))).toBe(true); // 12/11 00:00 KST
    });
});

describe("loadTeamEmbedContext", () => {
    it("끝난 기간에 저장본이 있으면 저장본 업무를 보여 준다", async () => {
        const saved = { ...liveTask, status: "진행중" };
        mockLoadSnapshot.mockResolvedValue({ tasks: [saved], takenAt: "2026-12-10T15:05:00Z" });
        const context = await loadTeamEmbedContext("t1", { offset: -1 });
        expect(mockLoadSnapshot).toHaveBeenCalledWith("t1", { from: "2026-12-03", to: "2026-12-10" });
        expect(context).toMatchObject({ from: "2026-12-03", to: "2026-12-10", ended: true, snapshotAt: "2026-12-10T15:05:00Z" });
        expect(context?.tasks.map((t) => t.status)).toEqual(["진행중"]);
    });

    it("끝난 기간에 저장본이 없으면 지금 업무", async () => {
        mockLoadSnapshot.mockResolvedValue(null);
        const context = await loadTeamEmbedContext("t1", { offset: -1 });
        expect(context).toMatchObject({ ended: true, snapshotAt: null });
        expect(context?.tasks.map((t) => t.status)).toEqual(["완료"]);
    });

    it("진행 중인 기간은 저장본을 찾지 않는다", async () => {
        const context = await loadTeamEmbedContext("t1", { offset: 0 });
        expect(context).toMatchObject({ from: "2026-12-10", to: "2026-12-17", ended: false, snapshotAt: null });
        expect(mockLoadSnapshot).not.toHaveBeenCalled();
    });
});

describe("snapshotTeamPeriod", () => {
    it("끝난 기간은 지금 업무로 저장한다 (저장본을 읽지 않음)", async () => {
        mockSaveSnapshot.mockResolvedValue("2026-12-11T01:00:00Z");
        const result = await snapshotTeamPeriod("t1", -1, { takenBy: null, overwrite: false });
        expect(result).toEqual({ status: "saved", period: { from: "2026-12-03", to: "2026-12-10" }, takenAt: "2026-12-11T01:00:00Z" });
        expect(mockLoadSnapshot).not.toHaveBeenCalled();
        expect(mockSaveSnapshot).toHaveBeenCalledWith({
            teamId: "t1",
            period: { from: "2026-12-03", to: "2026-12-10" },
            tasks: [liveTask],
            takenBy: null,
            overwrite: false,
        });
    });

    it("이미 저장본이 있어 건너뛰면 exists", async () => {
        mockSaveSnapshot.mockResolvedValue(null);
        expect((await snapshotTeamPeriod("t1", -1, { takenBy: null, overwrite: false })).status).toBe("exists");
    });

    it("화면에서 본 기간과 같으면 저장한다", async () => {
        mockSaveSnapshot.mockResolvedValue("2026-12-11T01:00:00Z");
        const result = await snapshotTeamPeriod("t1", -1, {
            takenBy: "p1",
            overwrite: true,
            expectedPeriod: { from: "2026-12-03", to: "2026-12-10" },
        });
        expect(result.status).toBe("saved");
    });

    it("그 사이 날짜가 바뀌어 offset 이 다른 기간을 가리키면 저장하지 않는다", async () => {
        const result = await snapshotTeamPeriod("t1", -1, {
            takenBy: "p1",
            overwrite: true,
            expectedPeriod: { from: "2026-11-26", to: "2026-12-03" },
        });
        expect(result).toEqual({ status: "period_changed", period: { from: "2026-12-03", to: "2026-12-10" } });
        expect(mockSaveSnapshot).not.toHaveBeenCalled();
    });

    it("진행 중인 기간은 저장하지 않는다", async () => {
        const result = await snapshotTeamPeriod("t1", 0, { takenBy: "p1", overwrite: true });
        expect(result.status).toBe("not_ended");
        expect(mockSaveSnapshot).not.toHaveBeenCalled();
    });
});
