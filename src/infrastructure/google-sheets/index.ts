// Google Sheets 내보내기 어댑터 (docs/adr/구글-시트-내보내기.md)
// 브라우저에서 Google Identity Services 토큰 팝업으로 drive.file 권한만 받고 Sheets API 를 직접 부른다.
// 캘린더 OAuth 와 분리 — 토큰은 메모리에만 두고 서버·DB 에 저장하지 않는다.

const GIS_SRC = "https://accounts.google.com/gsi/client";
const SHEETS_URL = "https://sheets.googleapis.com/v4/spreadsheets";
export const SHEETS_SCOPE = "https://www.googleapis.com/auth/drive.file";
// 만료 1분 전부터는 새 토큰을 받는다
const TOKEN_MARGIN_MS = 60_000;

type TokenResponse = { access_token?: string; expires_in?: number; error?: string; error_description?: string };
type TokenClient = { requestAccessToken: (options?: { prompt?: string }) => void };
type GoogleOauth2 = {
    initTokenClient: (config: {
        client_id: string;
        scope: string;
        callback: (response: TokenResponse) => void;
        error_callback?: (error: { type?: string; message?: string }) => void;
    }) => TokenClient;
};
declare global {
    interface Window {
        google?: { accounts?: { oauth2?: GoogleOauth2 } };
    }
}

export type GoogleSheetsErrorKind = "not_configured" | "not_ready" | "popup_closed" | "popup_blocked" | "denied" | "api";

export class GoogleSheetsError extends Error {
    constructor(
        readonly kind: GoogleSheetsErrorKind,
        message: string,
        readonly status?: number,
    ) {
        super(message);
        this.name = "GoogleSheetsError";
    }
}

export function sheetsClientId(): string {
    return process.env.NEXT_PUBLIC_GOOGLE_SHEETS_CLIENT_ID ?? "";
}

let gisPromise: Promise<void> | null = null;

/** GIS 스크립트 미리 불러오기 — 클릭 시 토큰 팝업이 사용자 동작 안에서 열리도록 */
export function preloadGoogleSheets(): Promise<void> {
    if (window.google?.accounts?.oauth2) return Promise.resolve();
    if (gisPromise) return gisPromise;
    gisPromise = new Promise<void>((resolve, reject) => {
        const script = document.createElement("script");
        script.src = GIS_SRC;
        script.async = true;
        script.onload = () => resolve();
        script.onerror = () => {
            gisPromise = null;
            script.remove();
            reject(new GoogleSheetsError("not_ready", "Google 로그인 스크립트를 불러오지 못했어요"));
        };
        document.head.appendChild(script);
    });
    return gisPromise;
}

export function isGoogleSheetsReady(): boolean {
    return Boolean(window.google?.accounts?.oauth2);
}

let cachedToken: { value: string; expiresAt: number } | null = null;
let tokenClient: { clientId: string; client: TokenClient } | null = null;
let pending: { resolve: (token: string) => void; reject: (err: Error) => void } | null = null;

function settle(fn: (p: NonNullable<typeof pending>) => void) {
    const p = pending;
    pending = null;
    if (p) fn(p);
}

/**
 * 액세스 토큰 — 유효한 토큰이 있으면 바로, 없으면 팝업.
 * 팝업 차단을 피하려면 클릭 핸들러 안에서 동기로 호출해야 한다 (preloadGoogleSheets 선행).
 */
export function requestSheetsToken(): Promise<string> {
    if (cachedToken && cachedToken.expiresAt - TOKEN_MARGIN_MS > Date.now()) {
        return Promise.resolve(cachedToken.value);
    }
    const clientId = sheetsClientId();
    if (!clientId) return Promise.reject(new GoogleSheetsError("not_configured", "구글 시트 연동이 설정되지 않았어요"));
    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2) return Promise.reject(new GoogleSheetsError("not_ready", "Google 로그인을 준비 중이에요. 잠시 후 다시 눌러 주세요"));

    if (!tokenClient || tokenClient.clientId !== clientId) {
        tokenClient = {
            clientId,
            client: oauth2.initTokenClient({
                client_id: clientId,
                scope: SHEETS_SCOPE,
                callback: (response) => {
                    if (response.error || !response.access_token) {
                        settle((p) => p.reject(new GoogleSheetsError("denied", "Google 권한을 받지 못했어요")));
                        return;
                    }
                    cachedToken = {
                        value: response.access_token,
                        expiresAt: Date.now() + (response.expires_in ?? 0) * 1000,
                    };
                    settle((p) => p.resolve(response.access_token!));
                },
                error_callback: (error) => {
                    const err =
                        error.type === "popup_failed_to_open"
                            ? new GoogleSheetsError("popup_blocked", "팝업이 차단됐어요. 브라우저에서 팝업을 허용해 주세요")
                            : error.type === "popup_closed"
                              ? new GoogleSheetsError("popup_closed", "Google 로그인 창이 닫혔어요")
                              : new GoogleSheetsError("denied", "Google 권한을 받지 못했어요");
                    settle((p) => p.reject(err));
                },
            }),
        };
    }

    // 앞 요청이 응답 없이 남아 있으면 취소로 정리
    settle((p) => p.reject(new GoogleSheetsError("popup_closed", "Google 로그인 창이 닫혔어요")));
    return new Promise<string>((resolve, reject) => {
        pending = { resolve, reject };
        tokenClient!.client.requestAccessToken({ prompt: "" });
    });
}

/** 스프레드시트 만들기 — 만든 시트 주소를 돌려준다 */
export async function createSpreadsheet(token: string, body: unknown): Promise<string> {
    const res = await fetch(SHEETS_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
    if (res.status === 401) {
        // 토큰 만료·회수 — 다음 시도에서 새로 받는다
        cachedToken = null;
        throw new GoogleSheetsError("denied", "Google 로그인이 만료됐어요. 다시 눌러 주세요", 401);
    }
    if (!res.ok) {
        const detail = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        const reason = res.status === 403 ? "Google Sheets API 사용 권한이 없어요" : detail?.error?.message?.slice(0, 120);
        throw new GoogleSheetsError("api", `시트를 만들지 못했어요${reason ? `: ${reason}` : ""} (${res.status})`, res.status);
    }
    const data = (await res.json()) as { spreadsheetUrl?: string };
    if (!data.spreadsheetUrl) throw new GoogleSheetsError("api", "시트 주소를 받지 못했어요");
    return data.spreadsheetUrl;
}
