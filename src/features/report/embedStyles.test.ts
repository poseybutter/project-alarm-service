import { describe, expect, it } from "vitest";
import type { BriefTask } from "./briefCards";
import { taskCardLines } from "./briefCards";
import {
    collectStyleKeys,
    countStyledItems,
    isSingleEmoji,
    keepStylesFor,
    lineStyleKey,
    mergePreviousStyles,
    parseEmbedStyles,
    projectStyleKey,
    setStyleEntry,
    toggleBoldSelection,
} from "./embedStyles";

function task(overrides: Partial<BriefTask>): BriefTask {
    return {
        id: 1,
        member: "담당자1",
        type: "프로젝트",
        proj: "프로젝트 A",
        content: "화면 작업\n배포 준비",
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

describe("isSingleEmoji", () => {
    it("이모지 한 글자(합자·변형 포함)만 통과", () => {
        for (const e of ["✅", "🔥", "⚠️", "🛠️", "👩‍💻", "🇰🇷"]) expect(isSingleEmoji(e)).toBe(true);
    });
    it("글자·여러 개·HTML·공백은 거부", () => {
        for (const e of ["a", "가", "🔥🔥", "<b>", " 🔥", "", "1"]) expect(isSingleEmoji(e)).toBe(false);
    });
});

describe("키", () => {
    it("프로젝트 키는 카테고리|이름, 목록 밖 구분은 기타", () => {
        expect(projectStyleKey({ type: "유지보수", proj: "A몰" })).toBe("유지보수|A몰");
        expect(projectStyleKey({ type: "기타업무", proj: "A몰" })).toBe("기타|A몰");
    });
    it("줄 키는 같은 글자면 같고, 글자가 바뀌면 달라진다", () => {
        const [line] = taskCardLines(task({}));
        expect(lineStyleKey(1, line)).toBe(lineStyleKey(1, { ...line }));
        expect(lineStyleKey(1, line)).not.toBe(lineStyleKey(1, { ...line, text: "화면 작업 끝" }));
        expect(lineStyleKey(1, line)).toMatch(/^1:[0-9a-f]{8}$/);
    });
});

describe("parseEmbedStyles", () => {
    it("정상 꾸밈 — 빈 항목·false 는 정리", () => {
        const r = parseEmbedStyles({
            projects: { "프로젝트|A": { badge: "new", emoji: "🔥", toggle: true }, "프로젝트|B": { toggle: false } },
            lines: { "1:abcdef01": { bold: true }, "1:abcdef02": { bold: false, emoji: "" } },
            sections: { "type:프로젝트": { toggle: true } },
        });
        expect(r).toEqual({
            ok: true,
            styles: {
                projects: { "프로젝트|A": { badge: "new", emoji: "🔥", toggle: true } },
                lines: { "1:abcdef01": { bold: true } },
                sections: { "type:프로젝트": { toggle: true } },
            },
        });
    });

    it("빈 객체는 빈 꾸밈", () => {
        expect(parseEmbedStyles({})).toEqual({ ok: true, styles: {} });
    });

    it.each([
        ["객체가 아님", []],
        ["알 수 없는 최상위 키", { colors: {} }],
        ["알 수 없는 항목 키", { projects: { a: { color: "red" } } }],
        ["배지 값", { projects: { a: { badge: "hot" } } }],
        ["이모지가 글자", { lines: { a: { emoji: "<script>" } } }],
        ["굵게가 문자열", { lines: { a: { bold: "true" } } }],
        ["접기가 숫자", { sections: { a: { toggle: 1 } } }],
        ["키가 너무 김", { projects: { ["a".repeat(201)]: { toggle: true } } }],
    ])("거부: %s", (_, input) => {
        expect(parseEmbedStyles(input).ok).toBe(false);
    });

    it("항목 수 상한", () => {
        const sections = Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`s${i}`, { toggle: true }]));
        expect(parseEmbedStyles({ sections }).ok).toBe(false);
    });
});

describe("지금 항목만 남기기·지난 기간 불러오기", () => {
    const tasks = [task({ id: 1 }), task({ id: 2, proj: "프로젝트 B", member: "담당자2", content: "점검" })];
    const keys = collectStyleKeys(tasks);
    const lineKey = lineStyleKey(1, taskCardLines(tasks[0])[0]);

    it("collectStyleKeys — 프로젝트·줄·세 보기의 칸", () => {
        expect(keys.projects).toEqual(new Set(["프로젝트|프로젝트 A", "프로젝트|프로젝트 B"]));
        expect(keys.lines.has(lineKey)).toBe(true);
        expect(keys.sections).toEqual(new Set(["type:프로젝트", "member:담당자1", "member:담당자2", "status:진행중"]));
    });

    it("keepStylesFor — 사라진 항목 꾸밈은 뺀다", () => {
        const kept = keepStylesFor(
            { projects: { "프로젝트|프로젝트 A": { badge: "new" }, "프로젝트|없는 것": { badge: "update" } }, lines: { "9:deadbeef": { bold: true } } },
            keys,
        );
        expect(kept).toEqual({ projects: { "프로젝트|프로젝트 A": { badge: "new" } } });
    });

    it("mergePreviousStyles — 지금 꾸민 것이 우선", () => {
        const merged = mergePreviousStyles(
            { projects: { "프로젝트|프로젝트 A": { badge: "update" } } },
            { projects: { "프로젝트|프로젝트 A": { badge: "new" }, "프로젝트|프로젝트 B": { emoji: "🔥" } }, lines: { [lineKey]: { bold: true } } },
            tasks,
        );
        expect(merged.projects).toEqual({ "프로젝트|프로젝트 A": { badge: "update" }, "프로젝트|프로젝트 B": { emoji: "🔥" } });
        expect(merged.lines).toEqual({ [lineKey]: { bold: true } });
    });
});

describe("setStyleEntry·countStyledItems", () => {
    it("빈 값이면 항목을 지운다", () => {
        let s = setStyleEntry({}, "projects", "p", { badge: "new" });
        expect(s).toEqual({ projects: { p: { badge: "new" } } });
        s = setStyleEntry(s, "lines", "l", { bold: true, emoji: undefined });
        expect(countStyledItems(s)).toBe(2);
        s = setStyleEntry(s, "projects", "p", { badge: undefined });
        expect(s).toEqual({ lines: { l: { bold: true } } });
    });
});

describe("직접 편집한 줄 검사", () => {
    it("추가 줄 — 공백·줄바꿈 정리, 빈 줄 제거, 숨기기 허용", () => {
        const r = parseEmbedStyles({
            projects: { p: { extra: [{ text: "  첫 줄\n이어짐 " }, { text: "   " }, { text: "굵게", bold: true }] } },
            lines: { l: { hidden: true } },
        });
        expect(r).toEqual({
            ok: true,
            styles: { projects: { p: { extra: [{ text: "첫 줄 이어짐" }, { text: "굵게", bold: true }] } }, lines: { l: { hidden: true } } },
        });
    });

    it.each([
        ["배열이 아님", { projects: { p: { extra: "줄" } } }],
        ["글자가 아님", { projects: { p: { extra: [{ text: 1 }] } } }],
        ["알 수 없는 키", { projects: { p: { extra: [{ text: "a", color: "red" }] } } }],
        ["너무 김", { projects: { p: { extra: [{ text: "가".repeat(301) }] } } }],
        ["너무 많음", { projects: { p: { extra: Array.from({ length: 21 }, () => ({ text: "a" })) } } }],
        ["숨기기가 문자열", { lines: { l: { hidden: "yes" } } }],
    ])("거부: %s", (_, input) => {
        expect(parseEmbedStyles(input).ok).toBe(false);
    });

    it("빈 추가 줄 목록은 항목을 지운다", () => {
        expect(setStyleEntry({ projects: { p: { extra: [{ text: "a" }] } } }, "projects", "p", { extra: [] })).toEqual({});
    });

    it("상태별 칸 키도 지금 항목으로 인정", () => {
        expect(collectStyleKeys([task({ id: 1 })]).sections.has("status:진행중")).toBe(true);
    });
});

describe("줄 글자 바꾸기·고른 글자 굵게", () => {
    it("줄 글자 — 정리해서 저장, 너무 길거나 글자가 아니면 거부", () => {
        expect(parseEmbedStyles({ lines: { l: { text: "  보고용  " } } })).toEqual({ ok: true, styles: { lines: { l: { text: "보고용" } } } });
        expect(parseEmbedStyles({ lines: { l: { text: "가".repeat(301) } } }).ok).toBe(false);
        expect(parseEmbedStyles({ lines: { l: { text: 3 } } }).ok).toBe(false);
    });

    it("toggleBoldSelection — 고른 글자를 ** 로 감싸고, 다시 누르면 푼다", () => {
        const on = toggleBoldSelection("오늘 배포 완료", 3, 5);
        expect(on).toEqual({ value: "오늘 **배포** 완료", start: 5, end: 7 });
        expect(toggleBoldSelection(on!.value, on!.start, on!.end)).toEqual({ value: "오늘 배포 완료", start: 3, end: 5 });
        expect(toggleBoldSelection("오늘", 1, 1)).toBeNull();
    });

    it("저장 뒤 다시 고칠 때 — 별표까지 고르거나 일부만 골라도 굵게가 풀린다", () => {
        const saved = "오늘 **배포** 완료";
        // 별표까지 포함해 고름
        expect(toggleBoldSelection(saved, 3, 9)).toEqual({ value: "오늘 배포 완료", start: 3, end: 5 });
        // 굵은 단어의 한 글자만 고름
        expect(toggleBoldSelection(saved, 5, 6)?.value).toBe("오늘 배포 완료");
        // 굵은 부분과 일반 글자를 함께 고름 → 푼다 (한 번 더 누르면 다시 굵게)
        const off = toggleBoldSelection(saved, 3, 12)!;
        expect(off.value).toBe("오늘 배포 완료");
        expect(toggleBoldSelection(off.value, off.start, off.end)?.value).toBe("오늘 **배포 완료**");
    });

    it("굵게 구간이 여러 개면 걸친 것만 푼다", () => {
        expect(toggleBoldSelection("**가** 나 **다**", 0, 5)?.value).toBe("가 나 **다**");
    });
});
