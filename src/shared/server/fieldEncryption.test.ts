import { createCipheriv, randomBytes } from "crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decryptField, encryptField } from "./fieldEncryption";

/**
 * 세팅 정보 필드 암호화 테스트.
 * GCM 인증 태그 길이를 고정하지 않으면 짧게 잘린 태그도 통과해 위조 암호문을 맞히기 쉬워진다.
 */

const KEY_HEX = "11".repeat(32);

beforeEach(() => vi.stubEnv("FIELD_ENCRYPTION_KEY", KEY_HEX));
afterEach(() => vi.unstubAllEnvs());

describe("fieldEncryption", () => {
    it("암호화한 값을 그대로 복호화한다", () => {
        expect(decryptField(encryptField("비밀 값"))).toBe("비밀 값");
    });

    it("태그 길이를 고정하기 전(기본 16바이트)에 만든 암호문도 읽는다", () => {
        const iv = randomBytes(12);
        const cipher = createCipheriv("aes-256-gcm", Buffer.from(KEY_HEX, "hex"), iv);
        const ct = Buffer.concat([cipher.update("이전 값", "utf8"), cipher.final()]);
        const legacy = JSON.stringify({
            iv: iv.toString("hex"),
            tag: cipher.getAuthTag().toString("hex"),
            ct: ct.toString("hex"),
        });
        expect(decryptField(legacy)).toBe("이전 값");
    });

    it("잘린 인증 태그는 거부한다", () => {
        const payload = JSON.parse(encryptField("비밀 값")) as { iv: string; tag: string; ct: string };
        const truncated = JSON.stringify({ ...payload, tag: payload.tag.slice(0, 8) });
        expect(() => decryptField(truncated)).toThrow();
    });
});
