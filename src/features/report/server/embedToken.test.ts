import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/infrastructure/supabase/server", () => ({
    createServiceSupabaseClient: () => {
        throw new Error("DB 를 쓰지 않는 테스트");
    },
}));

const { createEmbedToken, hashEmbedToken, isEmbedTokenFormat } = await import("./embedToken");

describe("임베드 토큰", () => {
    it("32바이트 base64url 43자 토큰을 매번 새로 만든다", () => {
        const a = createEmbedToken();
        const b = createEmbedToken();
        expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(a).not.toBe(b);
        expect(Buffer.from(a, "base64url")).toHaveLength(32);
    });

    it("형식이 아닌 값은 거른다", () => {
        expect(isEmbedTokenFormat(createEmbedToken())).toBe(true);
        for (const bad of ["", "short", `${"a".repeat(42)}=`, `${"a".repeat(44)}`, `${"a".repeat(42)}/`]) {
            expect(isEmbedTokenFormat(bad)).toBe(false);
        }
    });

    it("DB 에 넣는 해시는 V91 check 형식(hex 64자)이다", () => {
        const hash = hashEmbedToken(createEmbedToken());
        expect(hash).toMatch(/^[0-9a-f]{64}$/);
        expect(hashEmbedToken("same")).toBe(hashEmbedToken("same"));
    });
});
