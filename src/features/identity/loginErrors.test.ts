import { describe, it, expect } from "vitest";
import { LOGIN_ERROR_FALLBACK, LOGIN_ERROR_MESSAGES, resolveLoginError } from "./loginErrors";

const query = (search: string) => new URLSearchParams(search);

describe("resolveLoginError", () => {
    it("오류가 없으면 null", () => {
        expect(resolveLoginError(query(""))).toBeNull();
        expect(resolveLoginError(query("?team=abc"))).toBeNull();
    });

    it("아는 코드는 해당 문구", () => {
        expect(resolveLoginError(query("?error=no_email"))).toBe(LOGIN_ERROR_MESSAGES.no_email);
    });

    it("예전 주소 ?rejected=1 은 rejected 로 본다", () => {
        expect(resolveLoginError(query("?rejected=1"))).toBe(LOGIN_ERROR_MESSAGES.rejected);
    });

    it("모르는 코드와 프로토타입 이름은 기본 문구", () => {
        expect(resolveLoginError(query("?error=unknown"))).toBe(LOGIN_ERROR_FALLBACK);
        expect(resolveLoginError(query("?error=toString"))).toBe(LOGIN_ERROR_FALLBACK);
    });
});
