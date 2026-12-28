import { describe, it, expect } from "vitest";
import type { Task } from "@/shared/types";
import { buildTaskGroups, cardLines, EMPTY_FILTERS, splitGroup } from "./taskBoard";

/** 업무 목록 화면의 필터·묶음·정렬·접기 */

const today = "2026-12-28";
let seq = 0;
const task = (over: Partial<Task>) =>
    ({ id: ++seq, member: "지우", proj: "홈페이지", status: "진행중", priority: null, workload: 60, content: "", content_items: [], start_date: null, end_date: null, ...over }) as Task;

const build = (tasks: Task[], filters = EMPTY_FILTERS) => buildTaskGroups({ tasks, members: ["지우", "도윤"], filters, today, otherName: "기타" });

describe("buildTaskGroups", () => {
    it("팀원 순서대로 묶고 목록에 없는 담당자는 기타, 완료는 뺀다", () => {
        const groups = build([task({ member: "나간사람" }), task({ member: "도윤" }), task({ member: "지우" }), task({ member: "지우", status: "완료" })]);
        expect(groups.map((g) => [g.name, g.tasks.length, g.workload])).toEqual([["지우", 1, 60], ["도윤", 1, 60], ["기타", 1, 60]]);
    });

    it("긴급 → 마감 지남 → 마감 임박 → 나머지 순", () => {
        const groups = build([
            task({ proj: "기간 없음" }),
            task({ proj: "여유", end_date: "2027-02-01" }),
            task({ proj: "임박", end_date: "2026-12-30" }),
            task({ proj: "지남", end_date: "2026-12-20" }),
            task({ proj: "긴급", priority: "긴급" }),
        ]);
        expect(groups[0].tasks.map((t) => t.title)).toEqual(["긴급", "지남", "임박", "여유", "기간 없음"]);
    });

    it("담당자·프로젝트·우선순위를 함께 거른다", () => {
        const tasks = [task({ proj: "A", priority: "긴급" }), task({ proj: "A" }), task({ proj: "B", priority: "긴급" }), task({ member: "도윤", proj: "A", priority: "긴급" })];
        const groups = build(tasks, { member: "지우", project: "A", priority: "긴급" });
        expect(groups).toHaveLength(1);
        expect(groups[0].tasks).toHaveLength(1);
    });
});

describe("접기", () => {
    it("4건까지 보이고, 숨은 급한 업무 수를 센다", () => {
        const tasks = build(Array.from({ length: 6 }, () => task({ priority: "긴급" })))[0].tasks;
        expect(splitGroup(tasks, false)).toMatchObject({ hiddenCount: 2, hiddenUrgent: 2 });
        expect(splitGroup(tasks, false).visible).toHaveLength(4);
        expect(splitGroup(tasks, true).visible).toHaveLength(6);
    });

    it("간단히는 남은 줄 3개까지, 펼치면 전부", () => {
        const lines = ["a", "b", "c", "d", "e"].map((text, i) => ({ text, status: null, done: i === 0 }));
        expect(cardLines(lines, false)).toMatchObject({ done: 1, total: 5, more: 1 });
        expect(cardLines(lines, false).shown.map((l) => l.text)).toEqual(["b", "c", "d"]);
        expect(cardLines(lines, true).shown).toHaveLength(5);
    });
});
