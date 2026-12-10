import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { BriefTask } from "@/features/report/briefCards";
import { EmbedReportView } from "./EmbedReportView";

function task(overrides: Partial<BriefTask>): BriefTask {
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

const tasks = [
    task({ id: 1, proj: "진행 프로젝트", status: "진행중", content: "화면 작업" }),
    task({ id: 2, proj: "끝난 프로젝트", status: "완료", content: "배포 완료" }),
    task({ id: 3, proj: "막힌 프로젝트", status: "지연/보류", content: "자료 대기", member: "담당자2" }),
];

describe("EmbedReportView 상태 필터", () => {
    it("처음에는 전체, 상태를 켜면 그 상태 프로젝트만, 여러 개 켤 수 있다", () => {
        render(<EmbedReportView tasks={tasks} />);
        expect(screen.getByText("진행 프로젝트")).toBeInTheDocument();
        expect(screen.getByText("끝난 프로젝트")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: /^완료/ }));
        expect(screen.queryByText("진행 프로젝트")).not.toBeInTheDocument();
        expect(screen.getByText("끝난 프로젝트")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: /^지연\/보류/ }));
        expect(screen.getByText("막힌 프로젝트")).toBeInTheDocument();
        expect(screen.getByText("끝난 프로젝트")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: /^전체/ }));
        expect(screen.getByText("진행 프로젝트")).toBeInTheDocument();
    });

    it("고른 상태의 업무가 없으면 안내", () => {
        render(<EmbedReportView tasks={tasks} />);
        fireEvent.click(screen.getByRole("button", { name: /^대기/ }));
        expect(screen.getByText("고른 상태의 업무가 없어요")).toBeInTheDocument();
    });

    it("담당자별로 바꿔도 필터가 유지된다", () => {
        render(<EmbedReportView tasks={tasks} />);
        fireEvent.click(screen.getByRole("button", { name: /^지연\/보류/ }));
        fireEvent.click(screen.getByRole("button", { name: "담당자별" }));
        expect(screen.getByText("@담당자2")).toBeInTheDocument();
        expect(screen.queryByText("@담당자1")).not.toBeInTheDocument();
    });
});

describe("EmbedReportView 진행 요약", () => {
    it("완료율과 완료 건수, 상태 비율 막대 라벨을 보여 준다", () => {
        render(<EmbedReportView tasks={tasks} />);
        expect(screen.getByText("33%")).toBeInTheDocument();
        expect(screen.getByText(/3건 중/)).toBeInTheDocument();
        expect(screen.getByRole("img", { name: /진행중 1건 33%.*지연\/보류 1건 33%.*완료 1건 33%/ })).toBeInTheDocument();
    });

    it("상태 카드를 누르면 「전체 보기」가 생기고 누르면 돌아온다", () => {
        render(<EmbedReportView tasks={tasks} />);
        expect(screen.queryByRole("button", { name: "전체 보기" })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: /^진행중/ }));
        expect(screen.queryByText("끝난 프로젝트")).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "전체 보기" }));
        expect(screen.getByText("끝난 프로젝트")).toBeInTheDocument();
    });
});
