import { describe, expect, it } from "vitest";
import { totpLockRemainingSeconds } from "./totp";

const NOW = Date.UTC(2026, 9, 29, 12, 0, 0);

describe("totpLockRemainingSeconds", () => {
    it("잠금이 없으면 0", () => {
        expect(totpLockRemainingSeconds(null, NOW)).toBe(0);
        expect(totpLockRemainingSeconds(undefined, NOW)).toBe(0);
    });

    it("잠금 시각이 지났으면 0", () => {
        expect(totpLockRemainingSeconds(new Date(NOW - 1000).toISOString(), NOW)).toBe(0);
    });

    it("잠금이 남아 있으면 남은 초를 올림해 돌려준다", () => {
        expect(totpLockRemainingSeconds(new Date(NOW + 15 * 60 * 1000 - 500).toISOString(), NOW)).toBe(900);
    });

    it("형식이 잘못된 값은 잠금 없음으로 본다", () => {
        expect(totpLockRemainingSeconds("not-a-date", NOW)).toBe(0);
    });
});
