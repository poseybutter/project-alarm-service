import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ArcadeChipGroup, ArcadeCombobox, ArcadeConfirm, ArcadeSwitch } from "@/components/arcade";
import type { Project, Task } from "@/shared/types";
import { filterChoices } from "../../model/taskForm";
import { TaskEditor } from "./TaskEditor";

/** 개편 업무 수정 창과 폼 부품 */

const projects = [
    { id: 1, name: "기관 홈페이지", members: ["지우"], member: null, is_archived: false },
    { id: 2, name: "입시 안내", members: ["지우"], member: null, is_archived: false },
] as unknown as Project[];

const task = {
    id: 9,
    member: "지우",
    proj: "",
    type: "프로젝트",
    status: "진행중",
    priority: "보통",
    issue: null,
    content: "",
    content_items: [{ text: "첫 줄", workload: 90 }],
    workload: 90,
    start_date: null,
    end_date: null,
    is_plan: false,
    is_starred: false,
    show_on_team_calendar: false,
} as unknown as Task;

type Overrides = Partial<Pick<Parameters<typeof TaskEditor>[0], "projects" | "onSubmit" | "onDelete" | "onClose"> & { task: Task }>;

function renderEditor({ task: target = task, ...over }: Overrides = {}) {
    const onSubmit = vi.fn().mockResolvedValue({ ok: true });
    const onClose = vi.fn();
    render(<TaskEditor task={target} projects={{ state: "ready", list: projects, retry: () => {} }} onSubmit={onSubmit} onClose={onClose} {...over} />);
    return { onSubmit, onClose, dialog: screen.getByRole("dialog", { name: "업무 수정" }) };
}

describe("TaskEditor", () => {
    it("프로젝트·기간이 없으면 칸 아래 오류를 보이고 저장하지 않는다", () => {
        const { onSubmit } = renderEditor();
        fireEvent.click(screen.getByRole("button", { name: "저장하기" }));
        expect(screen.getByText("현재 팀의 프로젝트를 골라 주세요")).toBeTruthy();
        expect(screen.getByText("업무 캘린더 등록을 위해 기간 또는 마감일을 골라 주세요")).toBeTruthy();
        expect(screen.getByRole("combobox").getAttribute("aria-invalid")).toBe("true");
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it("프로젝트를 검색해 고르고 기간·상태를 넣으면 저장한다", async () => {
        const { onSubmit } = renderEditor();
        const combo = screen.getByRole("combobox");
        fireEvent.change(combo, { target: { value: "입시" } });
        fireEvent.click(screen.getByRole("option", { name: "입시 안내" }));
        fireEvent.change(screen.getByLabelText("시작일"), { target: { value: "2026-12-24" } });
        fireEvent.click(within(screen.getByRole("radiogroup", { name: "상태" })).getByRole("radio", { name: /완료/ }));
        fireEvent.click(screen.getByRole("button", { name: "저장하기" }));
        await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
        const [form, projectId] = onSubmit.mock.calls[0];
        expect(projectId).toBe(2);
        expect(form).toMatchObject({ proj: "입시 안내", start: "2026-12-24", status: "완료" });
    });

    it("저장이 실패하면 창 안에 알리고 창을 닫지 않는다", async () => {
        const onSubmit = vi.fn().mockResolvedValue({ ok: false, message: "권한이 없어요" });
        renderEditor({ task: { ...task, proj: "기관 홈페이지", start_date: "2026-12-01" } as Task, onSubmit });
        fireEvent.click(screen.getByRole("button", { name: "저장하기" }));
        expect((await screen.findByRole("alert")).textContent).toBe("권한이 없어요");
    });

    it("기간 없이 팀 캘린더를 켜려 하면 안내하고 켜지 않는다", () => {
        renderEditor();
        const calendar = screen.getByRole("switch", { name: "팀 캘린더에 표시" });
        fireEvent.click(calendar);
        expect(calendar.getAttribute("aria-checked")).toBe("false");
        expect(screen.getByText("팀 캘린더에 표시하려면 시작일이나 마감일을 먼저 골라 주세요")).toBeTruthy();
    });

    it("업무 내용: 공수는 시간·분, 줄 추가·삭제, 마지막 줄은 빈 줄로 남는다", () => {
        renderEditor();
        expect((screen.getByLabelText("공수 시간 1") as HTMLInputElement).value).toBe("1");
        expect((screen.getByLabelText("공수 분 1") as HTMLInputElement).value).toBe("30");
        fireEvent.click(screen.getByRole("button", { name: "+ 업무 내용 추가" }));
        expect(screen.getByLabelText("업무 내용 2")).toBeTruthy();
        fireEvent.click(screen.getAllByRole("button", { name: "업무 내용 삭제" })[1]);
        fireEvent.click(screen.getByRole("button", { name: "업무 내용 삭제" }));
        expect((screen.getByLabelText("업무 내용 1") as HTMLInputElement).value).toBe("");
    });

    it("작업 기간을 고르면 업무 기간을 자동으로 채운다", () => {
        renderEditor();
        fireEvent.click(screen.getByRole("button", { name: /업무 내용 1 작업 기간/ }));
        const panel = screen.getByRole("group", { name: "작업 기간" });
        fireEvent.change(within(panel).getByLabelText("시작"), { target: { value: "2026-12-10" } });
        fireEvent.change(within(panel).getByLabelText("끝"), { target: { value: "2026-12-12" } });
        fireEvent.click(within(panel).getByRole("button", { name: "적용" }));
        expect((screen.getByLabelText("시작일") as HTMLInputElement).value).toBe("2026-12-10");
        expect((screen.getByLabelText("마감일") as HTMLInputElement).value).toBe("2026-12-12");
    });

    it("Esc: 프로젝트 목록만 닫고, 목록이 닫혀 있으면 창을 닫는다", () => {
        const { onClose } = renderEditor();
        const combo = screen.getByRole("combobox");
        fireEvent.focus(combo);
        fireEvent.keyDown(combo, { key: "Escape" });
        expect(screen.queryByRole("listbox")).toBeNull();
        expect(onClose).not.toHaveBeenCalled();
        fireEvent.keyDown(combo, { key: "Escape" });
        expect(onClose).toHaveBeenCalledOnce();
    });

    it("Esc: 키보드로 순서를 바꾸는 중에는 끌기만 취소한다", async () => {
        const { onClose } = renderEditor();
        const handle = screen.getByRole("button", { name: "순서 변경" });
        handle.focus();
        fireEvent.keyDown(handle, { key: " ", code: "Space" });
        await new Promise((resolve) => setTimeout(resolve, 0));
        fireEvent.keyDown(handle, { key: "Escape", code: "Escape" });
        expect(onClose).not.toHaveBeenCalled();
    });

    it("Esc: 위에 뜬 확인 창만 닫는다", () => {
        const onClose = vi.fn();
        const onCancel = vi.fn();
        const view = (confirm: boolean) => (
            <>
                <TaskEditor task={task} projects={{ state: "ready", list: projects, retry: () => {} }} onSubmit={vi.fn()} onClose={onClose} />
                <ArcadeConfirm open={confirm} title="업무 삭제" body="삭제할까요?" onConfirm={() => {}} onCancel={onCancel} />
            </>
        );
        const { rerender } = render(view(false));
        rerender(view(true));
        fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
        expect(onCancel).toHaveBeenCalledOnce();
        expect(onClose).not.toHaveBeenCalled();
    });

    it("줄을 지워도 열어 둔 작업 기간 입력은 원래 줄을 따라간다", () => {
        renderEditor({ task: { ...task, content_items: [{ text: "A", workload: 0 }, { text: "B", workload: 0 }, { text: "C", workload: 0 }] } as Task });
        fireEvent.click(screen.getByRole("button", { name: /업무 내용 2 작업 기간/ }));
        fireEvent.change(within(screen.getByRole("group", { name: "작업 기간" })).getByLabelText("시작"), { target: { value: "2026-12-10" } });
        fireEvent.click(screen.getAllByRole("button", { name: "업무 내용 삭제" })[0]);
        fireEvent.click(within(screen.getByRole("group", { name: "작업 기간" })).getByRole("button", { name: "적용" }));
        expect(screen.getByRole("button", { name: "업무 내용 1 작업 기간 12/10~12/10" })).toBeTruthy();
        expect((screen.getByLabelText("업무 내용 1") as HTMLInputElement).value).toBe("B");
    });

    it("업무 내용 상태를 다시 해제할 수 있다", () => {
        renderEditor();
        fireEvent.click(screen.getByRole("button", { name: "+ 상태" }));
        const select = screen.getByLabelText("업무 내용 1 상태");
        expect(within(select).getByRole("option", { name: "상태 없음" })).toBeTruthy();
        fireEvent.change(select, { target: { value: "" } });
        expect(screen.getByRole("button", { name: "+ 상태" })).toBeTruthy();
    });

    it("시작일이 마감일보다 늦으면 저장·적용하지 않는다", () => {
        const { onSubmit } = renderEditor({ task: { ...task, proj: "기관 홈페이지", start_date: "2026-12-25", end_date: "2026-12-20" } as Task });
        fireEvent.click(screen.getByRole("button", { name: "저장하기" }));
        expect(screen.getByText("시작일이 마감일보다 늦어요")).toBeTruthy();
        expect(onSubmit).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: /업무 내용 1 작업 기간/ }));
        const panel = screen.getByRole("group", { name: "작업 기간" });
        fireEvent.change(within(panel).getByLabelText("시작"), { target: { value: "2026-12-12" } });
        fireEvent.change(within(panel).getByLabelText("끝"), { target: { value: "2026-12-10" } });
        expect(within(panel).getByRole("button", { name: "적용" })).toBeDisabled();
    });

    it("Esc: 작업 기간 입력이 열려 있어도 위에 뜬 확인 창이 먼저 받는다", () => {
        const onCancel = vi.fn();
        const view = (confirm: boolean) => (
            <>
                <TaskEditor task={task} projects={{ state: "ready", list: projects, retry: () => {} }} onSubmit={vi.fn()} onClose={() => {}} />
                <ArcadeConfirm open={confirm} title="업무 삭제" body="삭제할까요?" onConfirm={() => {}} onCancel={onCancel} />
            </>
        );
        const { rerender } = render(view(false));
        fireEvent.click(screen.getByRole("button", { name: /업무 내용 1 작업 기간/ }));
        rerender(view(true));
        fireEvent.keyDown(within(screen.getByRole("alertdialog")).getByRole("button", { name: "취소" }), { key: "Escape" });
        expect(onCancel).toHaveBeenCalledOnce();
        expect(screen.getByRole("group", { name: "작업 기간" })).toBeTruthy();
    });

    it("아래 창이 먼저 사라져도 스크롤 잠금과 포커스 복귀가 유지된다", () => {
        const view = (editor: boolean, confirm: boolean) => (
            <>
                <button type="button">열기</button>
                {editor && <TaskEditor task={task} projects={{ state: "ready", list: projects, retry: () => {} }} onSubmit={vi.fn()} onClose={() => {}} onDelete={vi.fn()} />}
                <ArcadeConfirm open={confirm} title="업무 삭제" body="삭제할까요?" onConfirm={() => {}} onCancel={() => {}} />
            </>
        );
        const { rerender } = render(view(false, false));
        const opener = screen.getByRole("button", { name: "열기" });
        opener.focus();
        rerender(view(true, false));
        screen.getByRole("button", { name: /삭제하기/ }).focus();
        rerender(view(true, true));
        rerender(view(false, true));
        expect(document.body.style.overflow).toBe("hidden");
        rerender(view(false, false));
        expect(document.body.style.overflow).toBe("");
        expect(document.activeElement).toBe(opener);
    });

    it("저장 중에는 취소·닫기·Esc 로 닫지 않고, 실패하면 다시 닫을 수 있다", async () => {
        let finish: (value: { ok: false; message: string }) => void = () => {};
        const onSubmit = vi.fn(() => new Promise<{ ok: false; message: string }>((resolve) => (finish = resolve)));
        const { onClose, dialog } = renderEditor({ task: { ...task, proj: "기관 홈페이지", start_date: "2026-12-01" } as Task, onSubmit });
        fireEvent.click(screen.getByRole("button", { name: "저장하기" }));
        expect(screen.getByRole("button", { name: "취소" })).toBeDisabled();
        expect(screen.getByRole("button", { name: "닫기" })).toBeDisabled();
        fireEvent.keyDown(dialog, { key: "Escape" });
        fireEvent.mouseDown(dialog.parentElement!);
        expect(onClose).not.toHaveBeenCalled();
        finish({ ok: false, message: "권한이 없어요" });
        await screen.findByText("권한이 없어요");
        fireEvent.click(screen.getByRole("button", { name: "취소" }));
        expect(onClose).toHaveBeenCalledOnce();
    });

    it("삭제는 부르는 쪽에 맡기고, 취소는 닫는다", () => {
        const onDelete = vi.fn().mockResolvedValue(false);
        const { onClose } = renderEditor({ onDelete });
        fireEvent.click(screen.getByRole("button", { name: /삭제하기/ }));
        expect(onDelete).toHaveBeenCalledOnce();
        fireEvent.click(screen.getByRole("button", { name: "취소" }));
        expect(onClose).toHaveBeenCalled();
    });

    it("프로젝트 목록을 못 불러오면 다시 시도 안내, 저장은 잠긴다", () => {
        const retry = vi.fn();
        renderEditor({ projects: { state: "error", list: [], retry } });
        fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
        expect(retry).toHaveBeenCalled();
        expect(screen.getByRole("button", { name: "저장하기" })).toBeDisabled();
    });
});

describe("폼 부품", () => {
    it("칩 묶음: 방향키로 선택과 포커스를 옮기고 Tab 자리는 선택된 칩", () => {
        function Wrap() {
            const [v, setV] = useState("B");
            return <ArcadeChipGroup label="고르기" options={[{ value: "A" }, { value: "B" }, { value: "C" }]} value={v} onChange={setV} />;
        }
        render(<Wrap />);
        const b = screen.getByRole("radio", { name: "B" });
        expect(b.tabIndex).toBe(0);
        expect(screen.getByRole("radio", { name: "A" }).tabIndex).toBe(-1);
        fireEvent.keyDown(b, { key: "ArrowRight" });
        expect(screen.getByRole("radio", { name: "C" }).getAttribute("aria-checked")).toBe("true");
        expect(document.activeElement).toBe(screen.getByRole("radio", { name: "C" }));
    });

    it("콤보박스: 포커스가 나가면 목록을 닫고 검색어를 되돌린다", () => {
        render(<ArcadeCombobox value="가나" onChange={() => {}} options={["가나", "다라"]} filter={filterChoices} emptyText="없음" />);
        const input = screen.getByRole("combobox") as HTMLInputElement;
        fireEvent.change(input, { target: { value: "다" } });
        fireEvent.blur(input);
        expect(screen.queryByRole("listbox")).toBeNull();
        expect(input.value).toBe("가나");
    });

    it("스위치: 이름과 설명이 연결된다", () => {
        const onChange = vi.fn();
        render(<ArcadeSwitch checked={false} onChange={onChange} label="중요" help="강조해요" />);
        const sw = screen.getByRole("switch", { name: "중요" });
        expect(document.getElementById(sw.getAttribute("aria-describedby")!)?.textContent).toBe("강조해요");
        fireEvent.click(sw);
        expect(onChange).toHaveBeenCalledWith(true);
    });

    it("콤보박스: 아래 화살표·Enter 로 고르고 Esc 는 입력을 되돌린다", () => {
        const onChange = vi.fn();
        render(<ArcadeCombobox value="" onChange={onChange} options={["가나", "다라"]} filter={filterChoices} emptyText="없음" />);
        const input = screen.getByRole("combobox");
        fireEvent.change(input, { target: { value: "다" } });
        expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["다라"]);
        fireEvent.keyDown(input, { key: "Enter" });
        expect(onChange).toHaveBeenCalledWith("다라");

        fireEvent.change(input, { target: { value: "zz" } });
        expect(screen.getByText("없음")).toBeTruthy();
        fireEvent.keyDown(input, { key: "Escape" });
        expect(screen.queryByRole("listbox")).toBeNull();
    });
});
