import type { Task } from "@/shared/types";

/** 업무 화면 견본 데이터 — 실제 사람·기관 이름을 쓰지 않는다. 마감일은 오늘 기준 */
function addDays(today: string, days: number) {
    const [y, m, d] = today.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export const FIXTURE_MEMBERS = ["지우", "도윤", "서연"];

export function buildTasksFixture(today: string): Task[] {
    let id = 0;
    const task = (member: string, proj: string, type: string, due: number | null, lines: [string, string?][], over: Partial<Task> = {}) =>
        ({
            id: ++id,
            member,
            proj,
            type,
            status: "진행중",
            priority: null,
            issue: null,
            // 업무 공수는 줄 공수의 합 — 첫 줄에 둔다
            workload: 60 * (id % 5),
            content: lines.map(([text]) => text).join("\n"),
            content_items: lines.map(([text, status], i) => ({ text, workload: i === 0 ? 60 * (id % 5) : 0, ...(status ? { status } : {}) })),
            start_date: due === null ? null : addDays(today, due - 7),
            end_date: due === null ? null : addDays(today, due),
            is_plan: false,
            is_starred: false,
            show_on_team_calendar: false,
            ...over,
        }) as Task;

    return [
        task("지우", "기관 홈페이지 개편", "프로젝트", 2, [["메인 시안 확정", "완료"], ["서브 레이아웃", "완료"], ["게시판", "진행중"], ["검색 결과"], ["자체 점검"], ["오픈 전 점검"]], { priority: "긴급", is_starred: true, is_plan: true }),
        task("지우", "입시 안내 정비", "유지보수", 7, [["배너 제거", "완료"], ["문구 수정", "대기"]], { issue: "모집요강 최종본 대기" }),
        task("지우", "연구자 메뉴 신설", "고도화", null, [["소개 화면", "진행중"]]),
        task("도윤", "자원 관리 시스템", "프로젝트", 10, [["가이드", "완료"], ["예약 화면"]], { status: "대기" }),
        task("도윤", "접근성 2차 심사", "접근성", -5, [["1차 결과 보완", "완료"], ["2차 결과 보완", "진행중"]], { status: "지연/보류" }),
        task("서연", "통합 홈페이지", "프로젝트", 3, [["메인 화면", "진행중"]]),
        task("서연", "검색 개선", "고도화", -21, [["검색 UI", "진행중"]]),
        task("서연", "팝업 변경", "유지보수", 9, [["레이어 팝업"]]),
        task("서연", "통계 화면", "고도화", -2, [["필터 UI"]]),
        task("서연", "게시판 오류", "유지보수", 0, [["첨부 오류"]], { priority: "긴급" }),
        task("서연", "푸터 정보 변경", "유지보수", 12, [["주소 변경"]]),
    ];
}
