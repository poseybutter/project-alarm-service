import type { Project } from "@/shared/types";
import { getProjectMembers } from "@/shared/utils/utils";

/** 내보내기에 쓰는 점검 대상 필드 — inspectionsApi.InspectionTarget 의 부분 집합 */
export type ExportTarget = {
    status: string;
    checked_at: string | null;
    updated_by_name: string | null;
    note: string | null;
};

export type ExportSheet = { title: string; rows: string[][] };

export const ALL_SHEET_TITLE = "전체";
export const NO_MEMBER = "미지정";
// Google Sheets 시트 이름 제한: 100자, []:*?/\ 불가
const SHEET_TITLE_MAX = 100;
const INVALID_SHEET_CHARS = /[[\]:*?/\\]/g;

const BASE_HEADER = ["담당자", "프로젝트명", "언어"];
const INSPECTION_HEADER = ["상태", "점검일", "점검자", "메모"];
const BASE_WIDTHS = [100, 260, 80];
const INSPECTION_WIDTHS = [80, 100, 100, 280];

export function sanitizeSheetTitle(title: string): string {
    const cleaned = title.replace(INVALID_SHEET_CHARS, " ").replace(/\s+/g, " ").trim();
    return (cleaned || NO_MEMBER).slice(0, SHEET_TITLE_MAX);
}

/** 겹치는 시트 이름에 (2), (3)… 을 붙인다 */
function uniqueTitles(titles: string[]): string[] {
    const used = new Set<string>();
    return titles.map((t) => {
        let title = t;
        for (let n = 2; used.has(title); n++) {
            const suffix = ` (${n})`;
            title = t.slice(0, SHEET_TITLE_MAX - suffix.length) + suffix;
        }
        used.add(title);
        return title;
    });
}

/**
 * 담당자 정렬 — 팀원 순서(관리자 화면에서 저장한 sort_order) → 목록에 없는 이름(이전 팀원 등) 가나다 → 미지정
 */
function memberComparator(memberOrder: string[]) {
    const rank = new Map(memberOrder.map((name, i) => [name, i]));
    return (a: string, b: string) => {
        if (a === NO_MEMBER || b === NO_MEMBER) return a === b ? 0 : a === NO_MEMBER ? 1 : -1;
        const ra = rank.get(a);
        const rb = rank.get(b);
        if (ra !== undefined && rb !== undefined) return ra - rb;
        if (ra !== undefined) return -1;
        if (rb !== undefined) return 1;
        return a.localeCompare(b, "ko");
    };
}

/**
 * 프로젝트 목록 → 「전체」 + 담당자별 시트.
 * 담당자가 여럿이면 사람마다 한 행. targets 를 주면 점검 열(상태·점검일·점검자·메모)을 더한다.
 * memberOrder 는 팀원 표시 순서 (useAuth memberOptions 순서 = team_memberships.sort_order)
 */
export function buildExportSheets(
    projects: Project[],
    targets?: Map<number, ExportTarget>,
    memberOrder: string[] = [],
): ExportSheet[] {
    const byMember = memberComparator(memberOrder);
    const header = targets ? [...BASE_HEADER, ...INSPECTION_HEADER] : BASE_HEADER;
    const rows: string[][] = [];
    for (const p of projects) {
        const members = getProjectMembers(p);
        const t = targets?.get(p.id);
        const inspectionCells = targets
            ? [t?.status ?? "", t?.checked_at ?? "", t?.updated_by_name ?? "", t?.note ?? ""]
            : [];
        for (const member of members.length > 0 ? members : [NO_MEMBER]) {
            rows.push([member, p.name, p.language ?? "", ...inspectionCells]);
        }
    }
    rows.sort((a, b) => byMember(a[0], b[0]) || a[1].localeCompare(b[1], "ko"));

    const memberNames = [...new Set(rows.map((r) => r[0]))];
    const titles = uniqueTitles([ALL_SHEET_TITLE, ...memberNames.map(sanitizeSheetTitle)]);
    return [
        { title: titles[0], rows: [header, ...rows] },
        ...memberNames.map((m, i) => ({ title: titles[i + 1], rows: [header, ...rows.filter((r) => r[0] === m)] })),
    ];
}

/** Sheets API spreadsheets.create 요청 본문 — 머리글 굵게·고정, 열 너비 지정 */
export function toSpreadsheetRequest(title: string, sheets: ExportSheet[]) {
    return {
        properties: { title, locale: "ko_KR" },
        sheets: sheets.map((sheet, index) => {
            const columnCount = sheet.rows[0]?.length ?? 0;
            const widths = columnCount > BASE_WIDTHS.length ? [...BASE_WIDTHS, ...INSPECTION_WIDTHS] : BASE_WIDTHS;
            return {
                properties: { sheetId: index, title: sheet.title, gridProperties: { frozenRowCount: 1 } },
                data: [
                    {
                        startRow: 0,
                        startColumn: 0,
                        // stringValue — '=' 로 시작하는 값도 수식이 아닌 글자로 들어간다
                        rowData: sheet.rows.map((row, r) => ({
                            values: row.map((cell) => ({
                                userEnteredValue: { stringValue: cell },
                                ...(r === 0 ? { userEnteredFormat: { textFormat: { bold: true } } } : {}),
                            })),
                        })),
                        columnMetadata: widths.slice(0, columnCount).map((pixelSize) => ({ pixelSize })),
                    },
                ],
            };
        }),
    };
}

/** 파일 이름 — 점검이면 점검 이름, 아니면 「프로젝트 목록」 + 날짜 */
export function exportFileTitle(inspectionName: string | null, today: string): string {
    return `${inspectionName ?? "프로젝트 목록"}_${today}`;
}
