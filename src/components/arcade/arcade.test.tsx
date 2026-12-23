import { describe, it, expect, vi, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
    ArcadeAlertDialog,
    ArcadeConfirm,
    ArcadeFormRow,
    ArcadeModal,
    ArcadeMoreMenu,
    ArcadeToast,
} from "@/components/arcade";

/** 개편 공통 부품 — 역할·포커스·닫기 규칙 */

afterEach(() => {
    vi.useRealTimers();
});

describe("ArcadeModal", () => {
    it("제목으로 이름이 붙고 Esc·닫기 버튼·바깥 클릭으로 닫힌다", () => {
        const onClose = vi.fn();
        render(
            <ArcadeModal open onClose={onClose} title="계정 정보 수정">
                <input aria-label="이름" />
            </ArcadeModal>,
        );
        expect(screen.getByRole("dialog", { name: "계정 정보 수정" })).toBeTruthy();
        fireEvent.keyDown(document, { key: "Escape" });
        fireEvent.click(screen.getByRole("button", { name: "닫기" }));
        fireEvent.mouseDown(screen.getByRole("dialog").parentElement!);
        expect(onClose).toHaveBeenCalledTimes(3);
    });

    it("닫혀 있으면 아무것도 그리지 않는다", () => {
        render(<ArcadeModal open={false} onClose={() => {}} title="x" />);
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("닫히면 열기 전 포커스로 돌아간다", () => {
        vi.useFakeTimers();
        const { rerender } = render(
            <>
                <button type="button">열기</button>
                <ArcadeModal open={false} onClose={() => {}} title="창" />
            </>,
        );
        const opener = screen.getByRole("button", { name: "열기" });
        opener.focus();
        rerender(
            <>
                <button type="button">열기</button>
                <ArcadeModal open onClose={() => {}} title="창" />
            </>,
        );
        act(() => vi.runAllTimers());
        expect(document.activeElement).toBe(screen.getByRole("button", { name: "닫기" }));
        rerender(
            <>
                <button type="button">열기</button>
                <ArcadeModal open={false} onClose={() => {}} title="창" />
            </>,
        );
        expect(document.activeElement).toBe(opener);
    });

    it("열린 동안 배경 스크롤을 잠그고 닫히면 되돌린다", () => {
        document.body.style.overflow = "auto";
        const { rerender } = render(<ArcadeModal open onClose={() => {}} title="창" />);
        expect(document.body.style.overflow).toBe("hidden");
        rerender(<ArcadeModal open={false} onClose={() => {}} title="창" />);
        expect(document.body.style.overflow).toBe("auto");
        document.body.style.overflow = "";
    });

    it("모달 밖으로 나간 포커스를 모달 안으로 되돌린다", () => {
        render(
            <>
                <button type="button">토스트 닫기</button>
                <ArcadeModal open onClose={() => {}} title="창" />
            </>,
        );
        screen.getByRole("button", { name: "토스트 닫기" }).focus();
        expect(document.activeElement).toBe(screen.getByRole("button", { name: "닫기" }));
    });
});

describe("ArcadeConfirm", () => {
    it("경고 창으로 열리고 첫 포커스는 취소", () => {
        vi.useFakeTimers();
        const onConfirm = vi.fn();
        render(<ArcadeConfirm open title="삭제 확인" body="지울까요?" onConfirm={onConfirm} onCancel={() => {}} />);
        act(() => vi.runAllTimers());
        expect(screen.getByRole("alertdialog", { name: "삭제 확인" })).toBeTruthy();
        expect(document.activeElement).toBe(screen.getByRole("button", { name: "취소" }));
        fireEvent.click(screen.getByRole("button", { name: "삭제" }));
        expect(onConfirm).toHaveBeenCalledOnce();
    });
});

describe("ArcadeAlertDialog", () => {
    it("장식 기호는 화면 읽기에서 빠지고 질문은 물음표로 읽힌다", () => {
        render(
            <ArcadeAlertDialog
                open
                onClose={() => {}}
                kind="접근성 미션 · 새 알림"
                tag="D-12"
                status="신청필요"
                question="접근성 인증 신청, 진행하셨나요?"
                primary={{ label: "확인하기", onClick: () => {} }}
            />,
        );
        expect(screen.getByRole("alertdialog", { name: "접근성 미션 · 새 알림" })).toBeTruthy();
        const box = document.querySelector(".arc-alert-box")!;
        const hidden = Array.from(box.querySelectorAll('[aria-hidden="true"]')).map((n) => n.textContent);
        expect(hidden).toEqual(["[{(", ":", ")}]", "¡¿"]);
        expect(box.querySelector(".arc-sr")?.textContent).toBe("?");
        // 행이 없어도 설명이 질문에 연결된다
        const descId = screen.getByRole("alertdialog").getAttribute("aria-describedby")!;
        expect(document.getElementById(descId)?.contains(box)).toBe(true);
    });
});

describe("ArcadeFormRow", () => {
    it("필수 표시는 * 대신 「(필수)」로 읽히고 라벨이 입력칸에 연결된다", () => {
        render(
            <ArcadeFormRow label="계정 이름" htmlFor="n" required>
                <input id="n" />
            </ArcadeFormRow>,
        );
        expect(screen.getByLabelText(/계정 이름/)).toBeTruthy();
        expect(screen.getByText("(필수)")).toBeTruthy();
        expect(screen.getByText("*").getAttribute("aria-hidden")).toBe("true");
    });
});

describe("ArcadeMoreMenu", () => {
    it("⋯ 로 열고, 항목을 누르면 실행 후 닫히고, Esc 는 ⋯ 로 포커스를 돌려준다", () => {
        const onEdit = vi.fn();
        render(<ArcadeMoreMenu label="기관 홈페이지" items={[{ icon: "write", label: "수정", onSelect: onEdit }]} />);
        const toggle = screen.getByRole("button", { name: "기관 홈페이지 작업 더보기" });
        expect(toggle.getAttribute("aria-expanded")).toBe("false");

        fireEvent.click(toggle);
        expect(toggle.getAttribute("aria-expanded")).toBe("true");
        fireEvent.click(screen.getByRole("button", { name: "수정" }));
        expect(onEdit).toHaveBeenCalledOnce();
        expect(screen.queryByRole("button", { name: "수정" })).toBeNull();
        expect(document.activeElement).toBe(toggle);

        fireEvent.click(toggle);
        fireEvent.keyDown(document, { key: "Escape" });
        expect(screen.queryByRole("group")).toBeNull();
        expect(document.activeElement).toBe(toggle);
    });

    it("바깥을 누르면 닫힌다", () => {
        render(
            <>
                <p>바깥</p>
                <ArcadeMoreMenu label="x" items={[{ icon: "delete", label: "삭제", onSelect: () => {}, danger: true }]} />
            </>,
        );
        fireEvent.click(screen.getByRole("button", { name: "x 작업 더보기" }));
        fireEvent.pointerDown(screen.getByText("바깥"));
        expect(screen.queryByRole("button", { name: "삭제" })).toBeNull();
    });
});

describe("ArcadeToast", () => {
    it("정해진 시간 뒤 스스로 닫힌다", () => {
        vi.useFakeTimers();
        const onClose = vi.fn();
        render(<ArcadeToast message="저장했어요" onClose={onClose} duration={3000} />);
        expect(screen.getByRole("status").textContent).toContain("저장했어요");
        act(() => vi.advanceTimersByTime(3000));
        expect(onClose).toHaveBeenCalledOnce();
    });
});
