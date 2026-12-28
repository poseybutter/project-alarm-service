import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ScreenFeedback } from "../components/ScreenFeedback";
import { useScreenFeedback } from "./useScreenFeedback";

/** 확인 창과 알림 */

function Harness({ onAnswer }: { onAnswer: (value: boolean) => void }) {
    const ui = useScreenFeedback();
    const ask = (body: string, notice: boolean) =>
        ui.requestConfirm({ title: body, body, confirmLabel: notice ? "확인" : "지우기", danger: !notice, notice });
    return (
        <>
            <button type="button" onClick={() => void ask("저장 실패", true)}>
                알림
            </button>
            <button type="button" onClick={() => void ask("지울까요?", false).then(onAnswer)}>
                질문
            </button>
            <ScreenFeedback
                celebration={ui.celebration}
                confirm={ui.confirm}
                toast={ui.toast}
                onResolveConfirm={ui.resolveConfirm}
                onDismissLevelUp={ui.dismissLevelUp}
                onExpGainDone={ui.expGainDone}
                onDismissToast={ui.dismissToast}
            />
        </>
    );
}

describe("알림", () => {
    it("Esc·배경 클릭·닫기 버튼으로는 닫히지 않고 확인으로만 닫힌다", () => {
        render(<Harness onAnswer={() => {}} />);
        fireEvent.click(screen.getByRole("button", { name: "알림" }));
        const dialog = screen.getByRole("alertdialog");
        fireEvent.keyDown(dialog, { key: "Escape" });
        fireEvent.mouseDown(dialog.parentElement!);
        expect(screen.getByRole("button", { name: "닫기" })).toBeDisabled();
        expect(screen.getByRole("alertdialog")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "확인" }));
        expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("확인 창이 뒤이어 떠도 알림이 남고, 확인한 뒤 질문을 묻는다", async () => {
        const onAnswer = vi.fn();
        render(<Harness onAnswer={onAnswer} />);
        fireEvent.click(screen.getByRole("button", { name: "알림" }));
        fireEvent.click(screen.getByRole("button", { name: "질문" }));
        expect(screen.getByRole("alertdialog").textContent).toContain("저장 실패");
        fireEvent.click(screen.getByRole("button", { name: "확인" }));
        expect(screen.getByRole("alertdialog").textContent).toContain("지울까요?");
        expect(onAnswer).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: /지우기/ }));
        await vi.waitFor(() => expect(onAnswer).toHaveBeenCalledWith(true));
    });
});
