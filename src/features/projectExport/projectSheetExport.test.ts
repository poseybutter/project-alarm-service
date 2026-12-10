import { describe, expect, it } from "vitest";
import type { Project } from "@/shared/types";
import {
    ALL_SHEET_TITLE,
    buildExportSheets,
    exportFileTitle,
    NO_MEMBER,
    sanitizeSheetTitle,
    toSpreadsheetRequest,
    type ExportTarget,
} from "./projectSheetExport";

function project(id: number, name: string, members: string[], language: string | null = "JSP"): Project {
    return {
        id,
        name,
        client: null,
        type: null,
        member: members[0] ?? null,
        members,
        language,
        pm: null,
        developer: null,
        designer: null,
        prev_member: null,
        frequency: null,
        note: null,
        created_at: "2026-01-01",
    };
}

describe("buildExportSheets", () => {
    const projects = [
        project(1, "나몰", ["이"]),
        project(2, "가몰", ["김", "이"], "PHP"),
        project(3, "다몰", [], null),
    ];

    it("전체 시트 + 담당자별 시트, 담당자 여럿이면 사람마다 한 행, 미지정은 맨 뒤", () => {
        const sheets = buildExportSheets(projects);
        expect(sheets.map((s) => s.title)).toEqual([ALL_SHEET_TITLE, "김", "이", NO_MEMBER]);
        expect(sheets[0].rows).toEqual([
            ["담당자", "프로젝트명", "언어"],
            ["김", "가몰", "PHP"],
            ["이", "가몰", "PHP"],
            ["이", "나몰", "JSP"],
            [NO_MEMBER, "다몰", ""],
        ]);
        expect(sheets[2].rows.slice(1).map((r) => r[1])).toEqual(["가몰", "나몰"]);
    });

    it("점검 대상을 주면 점검 열을 더한다", () => {
        const targets = new Map<number, ExportTarget>([
            [1, { status: "완료", checked_at: "2026-12-03", updated_by_name: "이", note: "확인" }],
        ]);
        const sheets = buildExportSheets([projects[0]], targets);
        expect(sheets[0].rows).toEqual([
            ["담당자", "프로젝트명", "언어", "상태", "점검일", "점검자", "메모"],
            ["이", "나몰", "JSP", "완료", "2026-12-03", "이", "확인"],
        ]);
    });

    it("팀원 순서를 주면 그 순서, 목록에 없는 이름은 뒤에 가나다, 미지정은 맨 뒤", () => {
        const sheets = buildExportSheets(
            [...projects, project(4, "라몰", ["퇴사자"]), project(5, "마몰", ["가입전"])],
            undefined,
            ["이", "김"],
        );
        expect(sheets.map((s) => s.title)).toEqual([ALL_SHEET_TITLE, "이", "김", "가입전", "퇴사자", NO_MEMBER]);
        expect(sheets[0].rows.slice(1).map((r) => r[0])).toEqual(["이", "이", "김", "가입전", "퇴사자", NO_MEMBER]);
    });

    it("빈 목록은 머리글만 있는 전체 시트 하나", () => {
        expect(buildExportSheets([])).toEqual([{ title: ALL_SHEET_TITLE, rows: [["담당자", "프로젝트명", "언어"]] }]);
    });

    it("담당자 이름이 '전체'와 겹치거나 금지 문자를 정리해 겹치면 번호를 붙인다", () => {
        const sheets = buildExportSheets([project(1, "a", ["전체"]), project(2, "b", ["a/b"]), project(3, "c", ["a b"])]);
        const titles = sheets.map((s) => s.title);
        expect(titles[0]).toBe(ALL_SHEET_TITLE);
        expect([...titles.slice(1)].sort()).toEqual(["a b", "a b (2)", "전체 (2)"].sort());
        expect(new Set(titles).size).toBe(titles.length);
    });
});

describe("sanitizeSheetTitle", () => {
    it("금지 문자·빈 이름·100자 초과", () => {
        expect(sanitizeSheetTitle("[a]:*?/\\b")).toBe("a b");
        expect(sanitizeSheetTitle("  ")).toBe(NO_MEMBER);
        expect(sanitizeSheetTitle("가".repeat(120))).toHaveLength(100);
    });
});

describe("toSpreadsheetRequest", () => {
    it("머리글 굵게·고정, 값은 stringValue 로 넣는다 (수식 주입 방지)", () => {
        const body = toSpreadsheetRequest("t", [{ title: "전체", rows: [["담당자", "프로젝트명", "언어"], ["=1+1", "x", ""]] }]);
        const sheet = body.sheets[0];
        expect(sheet.properties.gridProperties.frozenRowCount).toBe(1);
        expect(sheet.data[0].rowData[0].values[0]).toMatchObject({ userEnteredFormat: { textFormat: { bold: true } } });
        expect(sheet.data[0].rowData[1].values[0]).toEqual({ userEnteredValue: { stringValue: "=1+1" } });
        expect(sheet.data[0].columnMetadata).toHaveLength(3);
    });
});

describe("exportFileTitle", () => {
    it("점검 이름 또는 프로젝트 목록 + 날짜", () => {
        expect(exportFileTitle("카카오맵 조치", "2026-12-10")).toBe("카카오맵 조치_2026-12-10");
        expect(exportFileTitle(null, "2026-12-10")).toBe("프로젝트 목록_2026-12-10");
    });
});
