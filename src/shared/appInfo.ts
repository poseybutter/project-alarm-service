/**
 * 앱 정보 — 서비스 이름·설명·저작권 표기의 유일한 원본.
 * 여러 팀이 쓰므로 특정 팀 이름을 넣지 않는다. 카카오톡 등 링크 미리보기는 로그인 없이 읽어 가므로 팀을 알 수 없다.
 * public/manifest.json 의 name·short_name·description 과 같게 유지한다.
 */
export const APP_INFO = {
    name: "빵빵이 · Project Alarm Service",
    shortName: "빵빵이",
    description: "팀 업무·리포트·알림을 한곳에서 관리하는 앱",
    /** 화면 바닥 저작권 표기에 쓰는 이름 */
    copyrightHolder: "poseybutter",
} as const;

/** 「© 2026 poseybutter」 — 연도는 지금 시각 기준 */
export function copyrightNotice(now: Date = new Date()) {
    return `© ${now.getFullYear()} ${APP_INFO.copyrightHolder}`;
}
