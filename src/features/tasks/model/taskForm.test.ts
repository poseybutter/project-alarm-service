import { describe, it, expect } from "vitest";
import type { Project, Task } from "@/shared/types";
import {
    addItem,
    applyItemsChange,
    canEnableTeamCalendar,
    filterChoices,
    formToUpdate,
    joinMinutes,
    moveItem,
    projectChoices,
    removeItem,
    splitMinutes,
    taskToForm,
    formToInsert,
    newTaskForm,
    updateItem,
    validateTaskForm,
} from "./taskForm";

/** 업무 수정 폼 — 기존 TaskEditModal 과 같은 규칙 */

const task = {
    id: 1,
    member: "지우",
    proj: "A",
    type: "프로젝트",
    status: "진행중",
    priority: "",
    issue: "이슈",
    content: "가\n나",
    content_items: [],
    workload: 30,
    start_date: "2026-12-01",
    end_date: null,
    is_plan: true,
    is_starred: false,
    show_on_team_calendar: true,
} as unknown as Task;

const projects = [
    { id: 1, name: "A", members: ["지우"], member: null, is_archived: false },
    { id: 2, name: "b 프로젝트", members: [], member: "도윤", is_archived: false },
    { id: 3, name: "옛것", members: ["지우"], member: null, is_archived: true },
] as unknown as Project[];

describe("taskToForm", () => {
    it("본문만 있는 옛 업무는 줄로 나누고 첫 줄에 공수를 둔다", () => {
        const form = taskToForm(task);
        expect(form.items).toEqual([
            { text: "가", workload: 30 },
            { text: "나", workload: 0 },
        ]);
        expect(form).toMatchObject({ proj: "A", status: "진행중", issue: "이슈", start: "2026-12-01", end: null, isPlan: true, showOnTeamCalendar: true });
    });
});

describe("검증과 저장 내용", () => {
    it("프로젝트는 팀 목록에 있어야 하고(보관 포함) 기간이 필요하다", () => {
        expect(validateTaskForm(taskToForm(task), projects)).toEqual({});
        expect(validateTaskForm({ ...taskToForm(task), proj: "없음" }, projects)).toEqual({ proj: "projectRequired" });
        expect(validateTaskForm({ ...taskToForm(task), proj: "옛것", start: null, end: null }, projects)).toEqual({ period: "periodRequired" });
        expect(canEnableTeamCalendar({ start: null, end: null })).toBe(false);
    });

    it("하루만 고르면 시작일을 마감일로, 본문·공수는 줄에서 계산, 빈 값은 null", () => {
        const update = formToUpdate(taskToForm(task), 1);
        expect(update).toMatchObject({ project_id: 1, start_date: "2026-12-01", end_date: "2026-12-01", content: "가\n나", workload: 30, priority: null, issue: "이슈" });
        expect(update).not.toHaveProperty("status");
    });
});

describe("프로젝트 목록", () => {
    it("내 프로젝트는 담당자가 구성원·담당인 것, 보관 제외, 이름순", () => {
        expect(projectChoices(projects, "mine", "지우")).toEqual(["A"]);
        expect(projectChoices(projects, "all", "지우")).toEqual(["A", "b 프로젝트"]);
        expect(projectChoices(projects, "mine", "")).toEqual([]);
    });

    it("검색은 공백·대소문자 무시 부분 일치", () => {
        expect(filterChoices(["A", "b 프로젝트"], "B프로")).toEqual(["b 프로젝트"]);
        expect(filterChoices(["A", "b"], "  ")).toEqual(["A", "b"]);
    });
});

describe("업무 내용 줄", () => {
    const items = [
        { text: "1", workload: 0 },
        { text: "2", workload: 0, status: "완료" },
        { text: "3", workload: 0 },
    ];

    it("추가·삭제(마지막 한 줄은 빈 줄로)·이동", () => {
        expect(addItem(items)).toHaveLength(4);
        expect(removeItem([items[0]], 0)).toEqual([{ text: "", workload: 0 }]);
        expect(moveItem(items, 0, 2).map((i) => i.text)).toEqual(["2", "3", "1"]);
        expect(moveItem(items, 0, 9)).toEqual(items);
    });

    it("상태를 지우면 키를 없앤다", () => {
        expect(updateItem(items, 1, { status: undefined })[1]).toEqual({ text: "2", workload: 0 });
        expect(updateItem(items, 0, { text: "새" })[0].text).toBe("새");
    });

    it("공수 시간·분", () => {
        expect(splitMinutes(135)).toEqual({ hours: 2, minutes: 15 });
        expect(joinMinutes(2, 15)).toBe(135);
        expect(joinMinutes(-1, Number.NaN)).toBe(0);
    });

    it("작업 기간 범위가 바뀌면 기간을 채우고, 그대로면 직접 고친 기간을 둔다", () => {
        const form = { ...taskToForm(task), items: [{ text: "x", workload: 0 }], start: "2026-11-01", end: "2026-11-02" };
        const withRange = applyItemsChange(form, [{ text: "x", workload: 0, start_date: "2026-12-03", end_date: "2026-12-05" }]);
        expect(withRange).toMatchObject({ start: "2026-12-03", end: "2026-12-05" });
        const textOnly = applyItemsChange({ ...withRange, start: "2026-12-01" }, [{ text: "y", workload: 0, start_date: "2026-12-03", end_date: "2026-12-05" }]);
        expect(textOnly.start).toBe("2026-12-01");
    });
});

describe("새 업무", () => {
    it("담당자·구분도 필수로 검사한다", () => {
        expect(validateTaskForm(newTaskForm(""), projects, { creating: true })).toEqual({
            member: "memberRequired",
            type: "typeRequired",
            proj: "projectRequired",
            period: "periodRequired",
        });
    });

    it("대기 상태로, 팀 캘린더 표시를 켜고, 하루만 고르면 마감일을 같게 저장한다", () => {
        const insert = formToInsert({ ...newTaskForm("지우"), type: "유지보수", proj: "A", start: "2026-12-01" }, 1, { teamId: "t1", playerId: 3 });
        expect(insert).toMatchObject({
            member: "지우",
            player_id: 3,
            team_id: "t1",
            project_id: 1,
            status: "대기",
            start_date: "2026-12-01",
            end_date: "2026-12-01",
            show_on_team_calendar: true,
        });
    });
});
