import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { HomeScreen } from "./HomeScreen";
import { useHomeFixture } from "../dev/useHomeFixture";
import type { HomeController } from "../model/homePort";

/** 홈 화면 — 견본 연결로 그려 동작을 확인한다 (운영 DB 를 쓰지 않음) */

vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("next/link", () => ({ default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => <a href={href} {...rest}>{children}</a> }));

function Fixture({ variant = "member", editor }: { variant?: "member" | "guest"; editor?: (task: { id: number }, c: HomeController) => React.ReactNode }) {
    return <HomeScreen controller={useHomeFixture(variant)} renderTaskEditor={editor} />;
}

describe("HomeScreen (견본)", () => {
    it("제목·캐릭터·활동 기록·내 업무를 그린다", () => {
        render(<Fixture />);
        expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("오락실 로비");
        // 견본은 팀이 둘이라 제목의 팀 이름이 전환 선택 상자
        const teamSelect = screen.getByRole("combobox", { name: "팀 전환" }) as HTMLSelectElement;
        expect(teamSelect.value).toBe("fixture-a");
        fireEvent.change(teamSelect, { target: { value: "fixture-b" } });
        expect(teamSelect.value).toBe("fixture-b");
        expect(screen.getByRole("heading", { name: /내 캐릭터/ })).toBeTruthy();
        expect(screen.getByText("에이스")).toBeTruthy();
        expect(screen.getByRole("progressbar", { name: /에이스 랭크 진행률/ })).toBeTruthy();
        expect(screen.getByRole("img", { name: /최근 16주 평일 활동 기록/ })).toBeTruthy();
        expect(screen.getByRole("heading", { name: /내 업무/ })).toBeTruthy();
        expect(screen.getAllByRole("article")).toHaveLength(3);
        expect(screen.getByRole("link", { name: /겨울 시즌 종료 D-9/ }).getAttribute("href")).toBe("/hall-of-fame");
        expect(screen.getByRole("link", { name: /전체 보기/ }).getAttribute("href")).toBe("/tasks");
        expect(screen.getByRole("heading", { name: /업적/ })).toBeTruthy();
        expect(screen.getByText("꾸준러").parentElement?.textContent).toBe("🔥꾸준러 (달성, 3일 연속 출석)");
        expect(screen.getByText("첫 완료").parentElement?.textContent).toBe("🌱첫 완료 (미달성, 첫 번째 업무 완료)");
    });

    it("출석 체크를 누르면 출석 완료로 바뀌고 토스트로 알린다", () => {
        render(<Fixture />);
        fireEvent.click(screen.getByRole("button", { name: "출석 체크" }));
        expect(screen.getByRole("button", { name: "오늘 출석 완료" })).toBeDisabled();
        expect(screen.getByRole("status").textContent).toContain("출석 완료! +20 EXP · 13일 연속");
    });

    it("일일 미션을 완료하면 목록에서 빠지고 EXP 를 알린다", () => {
        render(<Fixture />);
        expect(screen.getByText("3개 남음")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "오늘 공수 기록하기 완료하기" }));
        expect(screen.queryByText("오늘 공수 기록하기")).toBeNull();
        expect(screen.getByText("2개 남음")).toBeTruthy();
        expect(screen.getByRole("status").textContent).toContain("완료! +10 EXP");
    });

    it("상태를 완료로 바꾸면 목록에서 빠진다", () => {
        render(<Fixture />);
        fireEvent.change(screen.getByRole("combobox", { name: /연구자 정보 메뉴 신설 상태/ }), { target: { value: "완료" } });
        expect(screen.queryByText("연구자 정보 메뉴 신설")).toBeNull();
        expect(screen.getByText("2건")).toBeTruthy();
    });

    it("업무 제목을 누르면 수정 창을 열고, 삭제는 확인 창을 거친다", async () => {
        render(
            <Fixture
                editor={(task, c) => (
                    <div role="dialog" aria-label="수정 창">
                        <button type="button" onClick={() => void c.actions.deleteTask(task.id)}>
                            지우기
                        </button>
                    </div>
                )}
            />,
        );
        fireEvent.click(screen.getByRole("button", { name: "기관 홈페이지 전면 개편 업무 수정" }));
        fireEvent.click(within(screen.getByRole("dialog", { name: "수정 창" })).getByRole("button", { name: "지우기" }));

        const confirm = await screen.findByRole("alertdialog");
        expect(confirm.textContent).toContain("이 업무를 삭제할까요?");
        fireEvent.click(within(confirm).getByRole("button", { name: "삭제" }));
        await waitFor(() => expect(screen.queryByText("기관 홈페이지 전면 개편")).toBeNull());
        expect(screen.queryByRole("dialog", { name: "수정 창" })).toBeNull();
    });

    it("확인 창에서 취소하면 지우지 않는다", async () => {
        render(<Fixture editor={(task, c) => <button onClick={() => void c.actions.deleteTask(task.id)}>지우기</button>} />);
        fireEvent.click(screen.getByRole("button", { name: "입시 안내 페이지 정비 업무 수정" }));
        fireEvent.click(screen.getByRole("button", { name: "지우기" }));
        fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "취소" }));
        await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
        expect(screen.getByText("입시 안내 페이지 정비")).toBeTruthy();
    });

    it("게스트 화면은 팀원별 현황과 마감 임박 업무, 캐릭터는 없다", () => {
        render(<Fixture variant="guest" />);
        expect(screen.getByText("게스트")).toBeTruthy();
        expect(screen.getByRole("heading", { name: /팀원별 업무 현황/ })).toBeTruthy();
        expect(screen.getByRole("heading", { name: /마감 임박 업무/ })).toBeTruthy();
        expect(screen.queryByRole("heading", { name: /내 캐릭터/ })).toBeNull();
    });
});

describe("홈 조회 실패", () => {
    it("오류가 나도 제목의 팀 전환은 남는다", () => {
        const controller = {
            status: "error",
            retrying: false,
            view: null,
            attending: false,
            editingTask: null,
            celebration: { levelUp: null, mvp: null, expGains: [] },
            confirm: null,
            toast: null,
            team: { teams: [{ id: "a", name: "우리팀" }, { id: "b", name: "옆팀" }], currentTeamId: "a", switching: false, error: null },
            actions: new Proxy({}, { get: () => vi.fn() }),
        } as unknown as HomeController;
        render(<HomeScreen controller={controller} />);
        expect(screen.getByText("홈 데이터를 불러오지 못했어요")).toBeTruthy();
        expect((screen.getByRole("combobox", { name: "팀 전환" }) as HTMLSelectElement).value).toBe("a");
    });
});

describe("MissionsPanel 상태", () => {
    it("불러오는 중·오류(다시 시도)·처리 중 버튼 잠금", async () => {
        const { MissionsPanel } = await import("./sections/MissionsPanel");
        const onRetry = vi.fn();
        const base = { readOnly: false, items: [{ id: 1, title: "A", project: null, due: null, reward: 10 }] };
        const { rerender } = render(<MissionsPanel missions={{ ...base, state: "loading", busy: false }} onComplete={() => {}} onRetry={onRetry} />);
        expect(screen.getByText("미션을 불러오는 중...")).toBeTruthy();

        rerender(<MissionsPanel missions={{ ...base, items: [], state: "error", busy: false }} onComplete={() => {}} onRetry={onRetry} />);
        expect(screen.queryByText("남은 미션이 없어요. 퀘스트 펫에서 추가할 수 있어요.")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
        expect(onRetry).toHaveBeenCalledOnce();

        rerender(<MissionsPanel missions={{ ...base, state: "ready", busy: true }} onComplete={() => {}} onRetry={onRetry} />);
        expect(screen.getByRole("button", { name: "A 완료하기" })).toBeDisabled();
        expect(screen.getByText("처리 중...")).toBeTruthy();
    });
});
