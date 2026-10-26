import { describe, it, expect } from "vitest";
import {
    SELF_SUSPEND_MESSAGE,
    losesTeamAdmin,
    selfChangeViolation,
} from "@/features/admin/server/memberChangeRules";

/**
 * 구성원 소속 변경 규칙 — 본인 제한은 "본인 정지"만 막고, 마지막 관리자 판정은
 * 강등·정지 모두에서 동작해야 한다.
 */

describe("selfChangeViolation", () => {
    it("본인 소속 정지는 막는다", () => {
        expect(selfChangeViolation({ isSelf: true, nextStatus: "suspended" })).toBe(
            SELF_SUSPEND_MESSAGE,
        );
    });

    it("본인 역할 변경(강등 포함)과 활성화는 허용한다", () => {
        expect(selfChangeViolation({ isSelf: true })).toBeNull();
        expect(selfChangeViolation({ isSelf: true, nextStatus: "active" })).toBeNull();
    });

    it("다른 사람 정지는 이 규칙의 대상이 아니다", () => {
        expect(selfChangeViolation({ isSelf: false, nextStatus: "suspended" })).toBeNull();
    });
});

describe("losesTeamAdmin", () => {
    it("관리자를 다른 역할로 바꾸거나 정지하면 자격을 잃는다", () => {
        expect(losesTeamAdmin({ currentRole: "admin", nextRole: "member" })).toBe(true);
        expect(losesTeamAdmin({ currentRole: "admin", nextRole: "viewer" })).toBe(true);
        expect(
            losesTeamAdmin({ currentRole: "admin", nextRole: null, nextStatus: "suspended" }),
        ).toBe(true);
    });

    it("관리자 유지·역할 미변경은 자격을 잃지 않는다", () => {
        expect(losesTeamAdmin({ currentRole: "admin", nextRole: "admin" })).toBe(false);
        expect(losesTeamAdmin({ currentRole: "admin", nextRole: null })).toBe(false);
        expect(
            losesTeamAdmin({ currentRole: "admin", nextRole: null, nextStatus: "active" }),
        ).toBe(false);
    });

    it("관리자가 아니면 항상 false", () => {
        expect(
            losesTeamAdmin({ currentRole: "member", nextRole: "viewer", nextStatus: "suspended" }),
        ).toBe(false);
        expect(losesTeamAdmin({ currentRole: null, nextRole: "member" })).toBe(false);
    });
});
