import { describe, expect, it } from "vitest";
import {
    briefTypeOf,
    buildBriefProjects,
    buildBriefSections,
    cardStatusTagColor,
    contentToCardHtml,
    countTasksByStatus,
    filterTasksByStatus,
    summarizeProgress,
    isDoneTagged,
    isWeeklyReportTask,
    taskCardLines,
    type BriefTask,
} from "./briefCards";

function task(overrides: Partial<BriefTask> = {}): BriefTask {
    return {
        id: 1,
        member: "담당자1",
        type: "프로젝트",
        proj: "프로젝트 A",
        content: "",
        content_items: null,
        status: "진행중",
        issue: null,
        is_plan: false,
        is_starred: false,
        start_date: null,
        end_date: null,
        work_start: null,
        work_end: null,
        ...overrides,
    };
}

describe("isWeeklyReportTask", () => {
    const from = "2026-12-03";
    const to = "2026-12-10";

    it("작업 범위가 기간과 겹치면 보인다 (경계 포함)", () => {
        expect(isWeeklyReportTask(task({ work_start: "2026-11-20", work_end: "2026-12-03" }), from, to)).toBe(true);
        expect(isWeeklyReportTask(task({ work_start: "2026-12-10", work_end: "2026-12-20" }), from, to)).toBe(true);
    });

    it("작업 범위가 기간 밖이면 보이지 않는다", () => {
        expect(isWeeklyReportTask(task({ work_start: "2026-11-01", work_end: "2026-12-02" }), from, to)).toBe(false);
        expect(isWeeklyReportTask(task({ work_start: "2026-12-11", work_end: "2026-12-20" }), from, to)).toBe(false);
    });

    it("미완료 계획 업무는 날짜와 무관하게 보이고, 완료된 계획 업무는 날짜를 따른다", () => {
        expect(isWeeklyReportTask(task({ is_plan: true, status: "시작 전" }), from, to)).toBe(true);
        expect(isWeeklyReportTask(task({ is_plan: true, status: "완료" }), from, to)).toBe(false);
    });

    it("날짜가 전혀 없으면 보이지 않는다", () => {
        expect(isWeeklyReportTask(task(), from, to)).toBe(false);
    });
});

describe("taskCardLines · contentToCardHtml", () => {
    it("세부 업무가 있으면 빈 항목을 빼고 상태 꼬리표를 붙인다 (진행중은 생략)", () => {
        const t = task({
            content: "무시되는 본문",
            content_items: [
                { text: " 화면 **개편** ", workload: 0, status: "진행중" },
                { text: "  ", workload: 0, status: "완료" },
                { text: "배포", workload: 0, status: "완료" },
            ],
        });
        expect(taskCardLines(t)).toEqual([
            { kind: "item", text: "화면 **개편**", status: "진행중" },
            { kind: "item", text: "배포", status: "완료" },
        ]);
        expect(contentToCardHtml(t)).toBe(
            '<p>⇒ 화면 <strong>개편</strong><br>⇒ 배포 <span style="color:#16a34a;font-size:11px"> — 완료</span></p>',
        );
    });

    it("세부 업무가 없으면 본문 줄을 쓰고 HTML 을 이스케이프한다", () => {
        const t = task({ content: "첫 줄 <b>\n\n  둘째 & 줄  " });
        expect(contentToCardHtml(t)).toBe("<p>⇒ 첫 줄 &lt;b&gt;<br>⇒ 둘째 &amp; 줄</p>");
    });

    it("내용이 없으면 이슈/비고 한 줄, 그것도 없으면 빈 문단", () => {
        expect(contentToCardHtml(task({ issue: " 일정 지연 " }))).toBe("<p>\u00a0\u00a0⚠️ 일정 지연</p>");
        expect(contentToCardHtml(task())).toBe("<p></p>");
    });

    it("상태 꼬리표 색", () => {
        expect(cardStatusTagColor(null)).toBeNull();
        expect(cardStatusTagColor("진행중")).toBeNull();
        expect(cardStatusTagColor("완료")).toBe("#16a34a");
        expect(cardStatusTagColor("지연/보류")).toBe("#dc2626");
        expect(cardStatusTagColor("대기")).toBe("#78716c");
    });
});

describe("buildBriefProjects", () => {
    it("같은 프로젝트를 묶고 가장 활성인 상태로 정렬, 같은 상태면 핵심 프로젝트가 위", () => {
        const projects = buildBriefProjects([
            task({ id: 1, proj: "완료만", status: "완료" }),
            task({ id: 2, proj: "섞임", status: "완료", member: "담당자2" }),
            task({ id: 3, proj: "섞임", status: "진행중" }),
            task({ id: 4, proj: "핵심", status: "진행중", is_starred: true }),
        ]);
        expect(projects.map((p) => p.proj)).toEqual(["핵심", "섞임", "완료만"]);
        const mixed = projects[1];
        expect(mixed.tasks.map((t) => t.id)).toEqual([3, 2]);
        expect(mixed.members).toEqual(["담당자1", "담당자2"]);
        expect(isDoneTagged(mixed, mixed.tasks[1])).toBe(true);
        expect(isDoneTagged(projects[2], projects[2].tasks[0])).toBe(false);
    });
});

describe("briefTypeOf", () => {
    it("정렬 목록 밖의 구분은 기타", () => {
        expect(briefTypeOf({ type: "유지보수" })).toBe("유지보수");
        expect(briefTypeOf({ type: "개편" })).toBe("기타");
    });
});

describe("buildBriefSections", () => {
    const tasks = [
        task({ id: 1, type: "유지보수", member: "하늘" }),
        task({ id: 2, type: "개편", member: "가람" }),
        task({ id: 3, type: "프로젝트", member: "하늘" }),
    ];

    it("카테고리별은 정렬 순서대로, 목록 밖은 기타로 맨 뒤, 빈 칸은 뺀다", () => {
        const sections = buildBriefSections(tasks, "type");
        expect(sections.map((s) => s.label)).toEqual(["프로젝트", "유지보수", "기타"]);
        expect(sections[2].tasks.map((t) => t.id)).toEqual([2]);
    });

    it("담당자별은 이름순, 각 칸에 그 담당자 업무만", () => {
        const sections = buildBriefSections(tasks, "member");
        expect(sections.map((s) => s.label)).toEqual(["@가람", "@하늘"]);
        expect(sections[1].tasks.map((t) => t.id)).toEqual([1, 3]);
    });
});

describe("filterTasksByStatus · countTasksByStatus", () => {
    const tasks = [
        task({ id: 1, status: "진행중" }),
        task({ id: 2, status: "완료" }),
        task({ id: 3, status: "이슈 및 대기" }),
        task({ id: 4, status: "알 수 없음" }),
    ];

    it("아무것도 안 고르면 전체", () => {
        expect(filterTasksByStatus(tasks, [])).toHaveLength(4);
    });

    it("고른 상태만 남기고, 옛 상태 이름은 새 이름으로 맞춘다", () => {
        expect(filterTasksByStatus(tasks, ["진행중", "지연/보류"]).map((t) => t.id)).toEqual([1, 3]);
        expect(filterTasksByStatus(tasks, ["완료"]).map((t) => t.id)).toEqual([2]);
    });

    it("완료만 고르면 진행중 프로젝트 안의 완료 업무도 완료 묶음으로 보인다", () => {
        const mixed = [task({ id: 1, status: "진행중" }), task({ id: 2, status: "완료" })];
        const projects = buildBriefProjects(filterTasksByStatus(mixed, ["완료"]));
        expect(projects).toHaveLength(1);
        expect(projects[0].tasks.map((t) => t.id)).toEqual([2]);
    });

    it("상태별 개수 — 목록 밖 상태는 세지 않음", () => {
        expect(countTasksByStatus(tasks)).toEqual({ 진행중: 1, "시작 전": 0, 대기: 0, "지연/보류": 1, 완료: 1 });
    });
});

describe("summarizeProgress", () => {
    it("완료율은 업무 단위 반올림 %", () => {
        const s = summarizeProgress([
            task({ id: 1, status: "완료" }),
            task({ id: 2, status: "완료" }),
            task({ id: 3, status: "진행중" }),
        ]);
        expect(s).toMatchObject({ total: 3, done: 2, rate: 67 });
        expect(s.counts["진행중"]).toBe(1);
    });

    it("업무가 없으면 0%", () => {
        expect(summarizeProgress([])).toMatchObject({ total: 0, done: 0, rate: 0 });
    });
});

describe("buildBriefSections 담당자 순서", () => {
    it("관리자 화면 팀원 순서 → 목록에 없는 이름은 뒤에 가나다순", () => {
        const sections = buildBriefSections(
            [task({ id: 1, member: "다" }), task({ id: 2, member: "가" }), task({ id: 3, member: "나" }), task({ id: 4, member: "퇴사" })],
            "member",
            ["나", "다", "가"],
        );
        expect(sections.map((s) => s.label)).toEqual(["@나", "@다", "@가", "@퇴사"]);
    });

    it("순서를 안 주면 가나다순", () => {
        const sections = buildBriefSections([task({ id: 1, member: "다" }), task({ id: 2, member: "가" })], "member");
        expect(sections.map((s) => s.label)).toEqual(["@가", "@다"]);
    });
});
