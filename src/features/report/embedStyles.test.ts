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
    normalizeRuns,
    runsToPlain,
    textToRuns,
    visibleRuns,
    arrangeExtraLines,
    END_ANCHOR,
    type ExtraLine,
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
    it("추가 줄 — 글자 조각 정리(줄바꿈·앞뒤 공백·같은 서식 합치기), 빈 줄 제거, 위치·이모지", () => {
        const r = parseEmbedStyles({
            projects: {
                p: {
                    extra: [
                        { id: "a", runs: [{ t: "  첫 줄\n" }, { t: "이어짐 " }, { t: "굵게", b: true }, { t: " 끝 " }], after: "1:abcdef01" },
                        { id: "b", runs: [{ t: "   " }] },
                        { id: "c", runs: [{ t: "숨김", h: true }], emoji: "🔥" },
                    ],
                },
            },
            lines: { l: { hidden: true } },
        });
        expect(r).toEqual({
            ok: true,
            styles: {
                projects: {
                    p: {
                        extra: [
                            { id: "a", runs: [{ t: "첫 줄 이어짐 " }, { t: "굵게", b: true }, { t: " 끝" }], after: "1:abcdef01" },
                            { id: "c", runs: [{ t: "숨김", h: true }], emoji: "🔥" },
                        ],
                    },
                },
                lines: { l: { hidden: true } },
            },
        });
    });

    it("옛 형식 추가 줄({ text, bold })은 글자 조각으로 바꾼다", () => {
        const r = parseEmbedStyles({ projects: { p: { extra: [{ text: "보고 **핵심**" }, { text: "전체 굵게", bold: true }] } } });
        expect(r).toEqual({
            ok: true,
            styles: {
                projects: {
                    p: {
                        extra: [
                            { id: "l0", runs: [{ t: "보고 " }, { t: "핵심", b: true }] },
                            { id: "l1", runs: [{ t: "전체 굵게", b: true }] },
                        ],
                    },
                },
            },
        });
    });

    it.each([
        ["배열이 아님", { projects: { p: { extra: "줄" } } }],
        ["글자가 아님", { projects: { p: { extra: [{ id: "a", runs: [{ t: 1 }] }] } } }],
        ["알 수 없는 키", { projects: { p: { extra: [{ id: "a", runs: [{ t: "a" }], color: "red" }] } } }],
        ["알 수 없는 서식", { projects: { p: { extra: [{ id: "a", runs: [{ t: "a", red: true }] }] } } }],
        ["서식 값이 문자열", { lines: { l: { runs: [{ t: "a", b: "yes" }] } } }],
        ["너무 김", { projects: { p: { extra: [{ id: "a", runs: [{ t: "가".repeat(301) }] }] } } }],
        ["너무 많음", { projects: { p: { extra: Array.from({ length: 21 }, (_, i) => ({ id: `a${i}`, runs: [{ t: "a" }] })) } } }],
        ["id 형식", { projects: { p: { extra: [{ id: "A B", runs: [{ t: "a" }] }] } } }],
        ["id 중복", { projects: { p: { extra: [{ id: "a", runs: [{ t: "a" }] }, { id: "a", runs: [{ t: "b" }] }] } } }],
        ["숨기기가 문자열", { lines: { l: { hidden: "yes" } } }],
    ])("거부: %s", (_, input) => {
        expect(parseEmbedStyles(input).ok).toBe(false);
    });

    it("빈 추가 줄 목록은 항목을 지운다", () => {
        expect(setStyleEntry({ projects: { p: { extra: [{ id: "a", runs: [{ t: "a" }] }] } } }, "projects", "p", { extra: [] })).toEqual({});
    });

    it("상태별 칸 키도 지금 항목으로 인정", () => {
        expect(collectStyleKeys([task({ id: 1 })]).sections.has("status:진행중")).toBe(true);
    });
});

describe("줄 글자 바꾸기 (글자 조각)", () => {
    it("새 형식 runs — 정리해서 저장, 너무 길면 거부", () => {
        expect(parseEmbedStyles({ lines: { l: { runs: [{ t: " 보고 " }, { t: "용", i: true, u: true }] } } })).toEqual({
            ok: true,
            styles: { lines: { l: { runs: [{ t: "보고 " }, { t: "용", i: true, u: true }] } } },
        });
        expect(parseEmbedStyles({ lines: { l: { runs: [{ t: "가".repeat(301) }] } } }).ok).toBe(false);
        expect(parseEmbedStyles({ lines: { l: { runs: "보고" } } }).ok).toBe(false);
    });

    it("옛 형식 text(`**굵게**`)는 runs 로 바꿔 저장한다", () => {
        expect(parseEmbedStyles({ lines: { l: { text: "  보고 **핵심** 문장  " } } })).toEqual({
            ok: true,
            styles: { lines: { l: { runs: [{ t: "보고 " }, { t: "핵심", b: true }, { t: " 문장" }] } } },
        });
        expect(parseEmbedStyles({ lines: { l: { text: 3 } } }).ok).toBe(false);
    });

    it("normalizeRuns·visibleRuns·runsToPlain", () => {
        const runs = normalizeRuns([{ t: "a" }, { t: "b" }, { t: "", b: true }, { t: "c", h: true }]);
        expect(runs).toEqual([{ t: "ab" }, { t: "c", h: true }]);
        expect(visibleRuns(runs)).toEqual([{ t: "ab" }]);
        expect(runsToPlain(runs)).toBe("abc");
        expect(textToRuns("**굵게**만")).toEqual([{ t: "굵게", b: true }, { t: "만" }]);
    });
});

describe("arrangeExtraLines", () => {
    const e = (id: string, after?: string): ExtraLine => ({ id, runs: [{ t: id }], ...(after ? { after } : {}) });

    it("가리킨 줄 뒤에, 이어 붙인 줄은 그 뒤에, 위치 없는 줄은 끝에", () => {
        const map = arrangeExtraLines(["k1", "k2"], [e("c", "x:b"), e("b", "k1"), e("z"), e("d", "k2")]);
        expect(map.get("k1")?.map((x) => x.id)).toEqual(["b", "c"]);
        expect(map.get("k2")?.map((x) => x.id)).toEqual(["d"]);
        expect(map.get(END_ANCHOR)?.map((x) => x.id)).toEqual(["z"]);
    });

    it("사라진 줄·자기 자신·서로 가리키는 고리는 끝으로", () => {
        const map = arrangeExtraLines(["k1"], [e("a", "gone"), e("b", "x:b"), e("c", "x:d"), e("d", "x:c")]);
        expect(map.get(END_ANCHOR)?.map((x) => x.id).sort()).toEqual(["a", "b", "c", "d"]);
        expect(map.has("k1")).toBe(false);
    });
});
