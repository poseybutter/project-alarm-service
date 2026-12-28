/** 업무 쓰기(상태·삭제·캘린더 연동) 안내 문구 — taskCommands 와 화면이 함께 쓴다 */
export const TASK_MESSAGES = {
    statusForbidden: "권한이 없어 상태를 변경할 수 없어요",
    statusFailed: "상태를 변경하지 못했어요",
    deleteConfirmTitle: "업무 삭제",
    deleteConfirmBody: "이 업무를 삭제할까요?",
    deleteConfirmLabel: "삭제",
    deleted: "업무를 삭제했어요",
    noticeTitle: "확인해 주세요",
    noticeOk: "확인",
    deleteFailed: "업무를 삭제하지 못했어요",
    /** RLS 가 막으면 오류 없이 0행이 온다 — 권한이 없거나 이미 지워진 경우 */
    deleteNotFound: "삭제할 권한이 없거나 이미 삭제된 업무예요",
    calendarSyncFailed: "팀 캘린더 동기화 실패",
    calendarDeleteFailed: "팀 캘린더 일정 삭제 실패",
    calendarDeleteFailedConfirm: "그래도 업무를 삭제할까요?",
    saveFailed: "업무 수정에 실패했어요",
    saveNotFound: "업무 수정에 실패했어요: 권한이 없거나 업무를 찾지 못했어요",
    statusAfterSaveFailed: "업무는 저장했지만 상태 변경에 실패했어요",
    calendarSyncStale: "팀 캘린더 일정이 최신 상태가 아닐 수 있어요.",
    calendarRemoveLeft: "팀 캘린더에 일정이 남아 있을 수 있어요.",
    calendarRestoreFailed: "캘린더 일정 복구에도 실패했어요. 재동기화를 시도해주세요.",
} as const;
