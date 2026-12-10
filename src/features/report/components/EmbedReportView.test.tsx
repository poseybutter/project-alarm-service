import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { BriefTask } from "@/features/report/briefCards";
import { taskCardLines } from "@/features/report/briefCards";
import { lineStyleKey, projectStyleKey } from "@/features/report/embedStyles";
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
    it("완료율 숫자 없이 총 건수와 상태 비율 막대 라벨을 보여 준다", () => {
        render(<EmbedReportView tasks={tasks} />);
        expect(screen.queryByText("33%")).not.toBeInTheDocument();
        expect(screen.getByText("상태별 업무")).toBeInTheDocument();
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

describe("EmbedReportView 꾸밈", () => {
    const one = [task({ id: 1, proj: "진행 프로젝트", status: "진행중", content: "화면 작업\n배포 준비" })];

    it("배지·이모지·굵게를 보여 주고, 접기 프로젝트는 details 로 접힌다", () => {
        const [first] = taskCardLines(one[0]);
        const { container } = render(
            <EmbedReportView
                tasks={one}
                styles={{
                    projects: { [projectStyleKey({ type: "프로젝트", proj: "진행 프로젝트" })]: { badge: "new", emoji: "🔥", toggle: true } },
                    lines: { [lineStyleKey(1, first)]: { bold: true, emoji: "✅" } },
                }}
            />,
        );
        expect(screen.getByText("New")).toBeInTheDocument();
        expect(screen.getByText("🔥")).toBeInTheDocument();
        expect(screen.getByText("✅")).toBeInTheDocument();
        const details = container.querySelector("details");
        expect(details).not.toBeNull();
        expect(details?.open).toBe(false);
    });

    it("편집 모드: 누르면 그 항목을 고른다", () => {
        const selected: string[] = [];
        const { container } = render(
            <EmbedReportView tasks={one} edit={{ selectedKey: null, onSelect: (t) => selected.push(`${t.kind}:${t.key}`) }} />,
        );
        expect(container.querySelector("details")).toBeNull();
        fireEvent.click(screen.getByText("진행 프로젝트"));
        fireEvent.click(screen.getByText("배포 준비"));
        expect(selected[0]).toBe("project:프로젝트|진행 프로젝트");
        expect(selected[1]).toMatch(/^line:1:[0-9a-f]{8}$/);
    });

    it("편집 모드에서도 토글을 켠 프로젝트는 업무 목록이 접힌다", () => {
        render(
            <EmbedReportView
                tasks={one}
                styles={{ projects: { [projectStyleKey({ type: "프로젝트", proj: "진행 프로젝트" })]: { toggle: true } } }}
                edit={{ selectedKey: null, onSelect: () => {} }}
            />,
        );
        expect(screen.getByText("진행 프로젝트")).toBeInTheDocument();
        expect(screen.queryByText("배포 준비")).not.toBeInTheDocument();
    });

    it("핵심 프로젝트는 이름 앞 ⭐, 이름은 기본 보통 굵기이고 꾸밈으로 굵게", () => {
        const starred = [task({ id: 1, proj: "핵심몰", is_starred: true })];
        const { rerender } = render(<EmbedReportView tasks={starred} />);
        expect(screen.getByRole("img", { name: "핵심 프로젝트" })).toHaveTextContent("⭐");
        expect(screen.queryByText("핵심")).not.toBeInTheDocument();
        expect(screen.getByRole("heading", { level: 3 })).toHaveClass("font-medium");
        rerender(
            <EmbedReportView tasks={starred} styles={{ projects: { [projectStyleKey({ type: "프로젝트", proj: "핵심몰" })]: { bold: true } } }} />,
        );
        expect(screen.getByRole("heading", { level: 3 })).toHaveClass("font-bold");
    });
});

describe("EmbedReportView 상태별 보기·직접 편집한 줄", () => {
    it("상태별 보기는 상태마다 칸을 만든다", () => {
        render(<EmbedReportView tasks={tasks} />);
        fireEvent.click(screen.getByRole("button", { name: "상태별" }));
        expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
            expect.stringContaining("진행중"),
            expect.stringContaining("지연/보류"),
            expect.stringContaining("완료"),
        ]);
    });

    it("숨긴 줄은 임베드에서 빠지고, 추가한 줄은 프로젝트 끝에 붙는다", () => {
        const one = [task({ id: 1, proj: "진행 프로젝트", content: "화면 작업\n배포 준비" })];
        const [first] = taskCardLines(one[0]);
        render(
            <EmbedReportView
                tasks={one}
                styles={{
                    lines: { [lineStyleKey(1, first)]: { hidden: true } },
                    projects: { [projectStyleKey({ type: "프로젝트", proj: "진행 프로젝트" })]: { extra: [{ text: "고객 회의 완료", bold: true }] } },
                }}
            />,
        );
        expect(screen.queryByText("화면 작업")).not.toBeInTheDocument();
        expect(screen.getByText("배포 준비")).toBeInTheDocument();
        expect(screen.getByText("고객 회의 완료")).toBeInTheDocument();
    });

    it("편집기에서는 숨긴 줄도 보이고 직접 추가 표시가 붙는다", () => {
        const one = [task({ id: 1, proj: "진행 프로젝트", content: "화면 작업" })];
        const [first] = taskCardLines(one[0]);
        render(
            <EmbedReportView
                tasks={one}
                styles={{
                    lines: { [lineStyleKey(1, first)]: { hidden: true } },
                    projects: { [projectStyleKey({ type: "프로젝트", proj: "진행 프로젝트" })]: { extra: [{ text: "추가 내용" }] } },
                }}
                edit={{ selectedKey: null, onSelect: () => {} }}
            />,
        );
        expect(screen.getByText("화면 작업")).toBeInTheDocument();
        expect(screen.getByText("직접 추가")).toBeInTheDocument();
    });
});
