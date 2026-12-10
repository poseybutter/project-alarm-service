// proxy.ts 에서도 불러오므로 "server-only" 를 import 하지 않는다 (proxy 번들은 react-server 조건이 아님)

/**
 * CSP 헤더 이름.
 * 1단계(#113)는 Report-Only 로 위반만 수집했고, 위반이 없어 2단계에서 Content-Security-Policy 로 차단을 켰다.
 * 차단 중에도 report-uri 로 위반을 계속 수집한다 (/api/csp-report → Vercel 로그 "[csp-report]").
 * Next.js 는 두 헤더 모두에서 nonce 를 읽는다 (next/dist/server/route-modules/app-page/parse-request-headers.js).
 */
export const CSP_HEADER = "Content-Security-Policy";

export const CSP_REPORT_PATH = "/api/csp-report";

/**
 * 노션 임베드 경로 (docs/adr/리포트-노션-임베드.md) — 이 경로만 iframe 으로 띄울 수 있다.
 * next.config.ts 의 X-Frame-Options 제외 경로와 같아야 한다.
 */
export const EMBED_PATH_PREFIX = "/embed/";

/** 노션이 embed 블록 iframe 을 띄우는 출처 — 데스크톱 앱·웹 모두 이 출처로 확인 (2026-12-09 시험) */
export const EMBED_FRAME_ANCESTORS = "https://app.notion.com";

/**
 * 구글 시트 내보내기 (docs/adr/구글-시트-내보내기.md).
 * GIS 스크립트는 nonce 번들이 동적으로 넣으므로 strict-dynamic 으로 허용되고, script-src 에 따로 두지 않는다.
 * GIS 가 쓰는 연결·iframe 은 /gsi/ 경로만, Sheets API 는 origin 만 연다.
 */
export const GOOGLE_GSI_ORIGIN_PATH = "https://accounts.google.com/gsi/";
export const GOOGLE_SHEETS_API_ORIGIN = "https://sheets.googleapis.com";

/** 요청마다 새로 만드는 nonce — 128bit 난수를 base64 로 인코딩한다 */
export function createNonce() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return btoa(String.fromCharCode(...bytes));
}

/** NEXT_PUBLIC_SUPABASE_URL 의 origin. 미설정·형식 오류면 null */
function supabaseOrigin(supabaseUrl: string | undefined) {
    if (!supabaseUrl) return null;
    try {
        return new URL(supabaseUrl).origin;
    } catch {
        return null;
    }
}

/**
 * CSP 문자열 생성.
 * - script-src: nonce + strict-dynamic — nonce 가 붙은 스크립트와 그 스크립트가 불러온 것만 실행
 * - style-src 'unsafe-inline': React 의 style 속성·framer-motion·정제된 본문 HTML 의 style 이 필요
 * - img/connect: 자기 출처 + Supabase(REST·Realtime·Storage)만 허용해 외부 유출 경로를 막는다
 *   (connect 는 구글 시트 내보내기용 Sheets API·GIS 경로를 더한다)
 * - worker-src blob: canvas-confetti(레벨 업·MVP 연출)가 blob 주소로 Web Worker 를 만든다.
 *   지정하지 않으면 script-src 로 대체되어 막힌다 (라이브러리가 메인 스레드로 대체하지만 위반 보고가 쌓임)
 */
export function buildCsp(options: {
    nonce: string;
    isDev: boolean;
    supabaseUrl: string | undefined;
    /** 임베드 경로면 true — frame-ancestors 를 노션 출처로 연다 (기본 'none') */
    embed?: boolean;
}) {
    const { nonce, isDev, embed = false } = options;
    const supabase = supabaseOrigin(options.supabaseUrl);
    const supabaseWs = supabase ? supabase.replace(/^http/, "ws") : null;

    const directives: string[] = [
        "default-src 'self'",
        // 개발 모드의 React 는 오류 스택 복원에 eval 을 쓴다 (운영에는 불필요)
        `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
        "style-src 'self' 'unsafe-inline'",
        ["img-src 'self' data: blob:", supabase].filter(Boolean).join(" "),
        "font-src 'self' data:",
        ["connect-src 'self'", supabase, supabaseWs, GOOGLE_SHEETS_API_ORIGIN, GOOGLE_GSI_ORIGIN_PATH]
            .filter(Boolean)
            .join(" "),
        `frame-src ${GOOGLE_GSI_ORIGIN_PATH}`,
        "worker-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        `frame-ancestors ${embed ? EMBED_FRAME_ANCESTORS : "'none'"}`,
        `report-uri ${CSP_REPORT_PATH}`,
    ];
    // http://localhost 개발 서버에서는 https 로 올리면 리소스가 깨진다
    if (!isDev) directives.push("upgrade-insecure-requests");

    return directives.join("; ");
}
