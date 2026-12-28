import { describe, it, expect } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { TasksFixtureScreen } from "../../dev/TasksFixtureScreen";
import { TaskCard } from "../arcade/TaskCard";

/** 업무 목록 화면 — 견본 연결로 필터·접기·수정·삭제 흐름 */

const panel = (name: string) => screen.getByLabelText(`${name}의 업무`).closest("section")!;
const cards = (name: string) => panel(name).querySelectorAll(".arc-task");

describe("TasksScreen", () => {
    it("담당자당 4건까지 보이고 펼치면 모두, 숨은 급한 업무 수를 알린다", () => {
        render(<TasksFixtureScreen />);
        expect(cards("서연")).toHaveLength(4);
        const more = within(panel("서연")).getByRole("button", { name: /나머지 2건 펼치기/ });
        fireEvent.click(more);
        expect(cards("서연")).toHaveLength(6);
    });

    it("담당자 필터를 걸면 칩이 생기고, 칩으로 지운다", () => {
        render(<TasksFixtureScreen />);
        fireEvent.change(screen.getByLabelText("담당자"), { target: { value: "도윤" } });
        expect(screen.queryByLabelText("지우의 업무")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "담당자 필터 지우기" }));
        expect(screen.getByLabelText("지우의 업무")).toBeTruthy();
    });

    it("「간단히」는 완료한 줄을 접고, 펼치거나 「자세히」로 모두 본다", () => {
        render(<TasksFixtureScreen />);
        expect(within(panel("지우")).queryByText("메인 시안 확정")).toBeNull();
        fireEvent.click(within(panel("지우")).getAllByRole("button", { name: /자세히 보기/ })[0]);
        expect(within(panel("지우")).getByText("메인 시안 확정")).toBeTruthy();
        fireEvent.click(screen.getByRole("radio", { name: "자세히" }));
        expect(screen.queryByRole("button", { name: /자세히 보기/ })).toBeNull();
    });

    it("옛 상태값은 지금 이름으로 선택 상자에 보인다", () => {
        const task = { id: 1, title: "옛 업무", type: null, status: "이슈 및 대기", starred: false, urgent: false, delayed: true, plan: false, issue: null, workload: null, due: { kind: "none" as const }, lines: [] };
        render(<TaskCard task={task} readOnly={false} onOpen={() => {}} onStatus={() => {}} />);
        expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("지연/보류");
    });

    it("수정 버튼으로 창을 열고, 확인을 거쳐 지운다", async () => {
        render(<TasksFixtureScreen />);
        fireEvent.click(within(panel("도윤")).getAllByRole("button", { name: "자원 관리 시스템 업무 수정" })[1]);
        fireEvent.click(within(screen.getByRole("dialog", { name: "업무 수정" })).getByRole("button", { name: /삭제하기/ }));
        fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: /삭제/ }));
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        expect(cards("도윤")).toHaveLength(1);
    });
});
