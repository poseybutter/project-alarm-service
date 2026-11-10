import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decryptIntegrationToken, encryptIntegrationToken } from "./tokenEncryption";

/**
 * 연동 OAuth 토큰 암호화 테스트.
 * GCM 인증 태그 길이를 고정하지 않으면 짧게 잘린 태그도 통과해 위조 암호문을 맞히기 쉬워진다.
 */

beforeEach(() => vi.stubEnv("INTEGRATION_TOKEN_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64")));
afterEach(() => vi.unstubAllEnvs());

describe("tokenEncryption", () => {
    it("암호화한 토큰을 그대로 복호화한다", () => {
        const encrypted = encryptIntegrationToken("token-value");
        expect(encrypted).toMatch(/^enc:v1:/);
        expect(decryptIntegrationToken(encrypted)).toBe("token-value");
    });

    it("잘린 인증 태그는 거부한다", () => {
        const [prefix, version, iv, tag, ct] = encryptIntegrationToken("token-value")!.split(":");
        const truncated = [prefix, version, iv, tag.slice(0, 6), ct].join(":");
        expect(() => decryptIntegrationToken(truncated)).toThrow();
    });
});
