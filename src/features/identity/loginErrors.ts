/**
 * 로그인 오류 안내 — /auth/callback 이 /login 으로 돌려보낼 때 붙이는 코드와 문구.
 * 새 코드는 LOGIN_ERROR_MESSAGES 에 추가한다. 모르는 코드는 기본 문구로 보여 준다.
 */

export const LOGIN_ERROR_MESSAGES = {
    rejected: "이전 가입 신청이 거부되었습니다.",
    exchange_failed: "로그인 인증에 실패했어요. 다시 시도해주세요.",
    db_error: "계정 정보를 처리하지 못했어요. 잠시 후 다시 시도해주세요.",
    no_email: "Google 계정의 이메일을 확인할 수 없어요. 다른 계정으로 시도해주세요.",
    missing_code: "로그인 요청이 올바르지 않아요. 다시 로그인해주세요.",
} as const satisfies Record<string, string>;

export type LoginErrorCode = keyof typeof LOGIN_ERROR_MESSAGES;

export const LOGIN_ERROR_FALLBACK = "로그인 중 문제가 발생했어요. 다시 시도해주세요.";

type QueryReader = { get(name: string): string | null };

function isKnownCode(code: string): code is LoginErrorCode {
    return Object.prototype.hasOwnProperty.call(LOGIN_ERROR_MESSAGES, code);
}

/** 쿼리에서 오류 문구를 고른다. `?rejected=1` 은 예전 주소 호환 */
export function resolveLoginError(query: QueryReader): string | null {
    const code = query.get("rejected") === "1" ? "rejected" : query.get("error");
    if (!code) return null;
    return isKnownCode(code) ? LOGIN_ERROR_MESSAGES[code] : LOGIN_ERROR_FALLBACK;
}
