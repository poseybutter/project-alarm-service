import "server-only";

import {
    createCipheriv,
    createDecipheriv,
    randomBytes,
} from "node:crypto";

const PREFIX = "enc:v1";
/**
 * GCM 인증 태그 길이(바이트). 복호화 때 지정하지 않으면 Node 가 4바이트 같은 짧은 태그도 받아
 * 위조 암호문을 맞히기 쉬워진다. 기존 암호문은 기본값 16바이트로 만들어져 그대로 읽힌다.
 */
const AUTH_TAG_LENGTH = 16;

function encryptionKey() {
    const configured = process.env.INTEGRATION_TOKEN_ENCRYPTION_KEY;
    if (!configured) return null;
    const key = Buffer.from(configured, "base64");
    if (key.length !== 32) {
        throw new Error(
            "INTEGRATION_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key",
        );
    }
    return key;
}

/** 이미 암호화된 값인지 — 평문 마이그레이션 대상만 다시 쓰기 위해 쓴다. */
export function isEncryptedIntegrationToken(value: string | null | undefined) {
    return Boolean(value?.startsWith(`${PREFIX}:`));
}

export function encryptIntegrationToken(value: string | null | undefined) {
    if (!value || value.startsWith(`${PREFIX}:`)) return value ?? null;
    const key = encryptionKey();
    if (!key) {
        if (process.env.NODE_ENV === "production") {
            throw new Error(
                "INTEGRATION_TOKEN_ENCRYPTION_KEY is not configured. OAuth tokens must be encrypted in production.",
            );
        }
        console.warn("[integration-token] 암호화 키 미설정 — 개발 환경에서만 허용됩니다.");
        return value;
    }

    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: AUTH_TAG_LENGTH });
    const ciphertext = Buffer.concat([
        cipher.update(value, "utf8"),
        cipher.final(),
    ]);
    const tag = cipher.getAuthTag();
    return [
        PREFIX,
        iv.toString("base64url"),
        tag.toString("base64url"),
        ciphertext.toString("base64url"),
    ].join(":");
}

export function decryptIntegrationToken(value: string | null | undefined) {
    if (!value) return null;
    if (!value.startsWith(`${PREFIX}:`)) return value;

    const key = encryptionKey();
    if (!key) {
        throw new Error("Integration token encryption key is not configured");
    }
    const parts = value.split(":");
    if (parts.length !== 5) {
        throw new Error("Encrypted integration token is malformed");
    }
    const [, , ivValue, tagValue, ciphertextValue] = parts;

    const decipher = createDecipheriv(
        "aes-256-gcm",
        key,
        Buffer.from(ivValue, "base64url"),
        { authTagLength: AUTH_TAG_LENGTH },
    );
    decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
    return Buffer.concat([
        decipher.update(Buffer.from(ciphertextValue, "base64url")),
        decipher.final(),
    ]).toString("utf8");
}
