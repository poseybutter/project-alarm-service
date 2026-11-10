import { describe, expect, it } from "vitest";
import { canModifyQuest } from "./questPermissions";

/**
 * 퀘스트 수정·삭제 권한 테스트 — db/V77 RLS 와 어긋나면 눌러도 실패하는 버튼이 보이거나
 * 관리자가 정리해야 할 퀘스트에 버튼이 사라진다.
 */

const me = { canWrite: true, role: "member" as const, playerId: 7, member: "나" };

describe("canModifyQuest", () => {
    it("본인 퀘스트는 수정할 수 있다", () => {
        expect(canModifyQuest(me, { player_id: 7, member: "나" })).toBe(true);
    });

    it("같은 팀 남의 퀘스트는 수정할 수 없다", () => {
        expect(canModifyQuest(me, { player_id: 8, member: "동료" })).toBe(false);
    });

    it("player_id 가 있으면 이름이 같아도 player_id 로 판정한다 (동명이인)", () => {
        expect(canModifyQuest(me, { player_id: 9, member: "나" })).toBe(false);
    });

    it("player_id 가 없는 옛 퀘스트는 이름으로 판정한다", () => {
        expect(canModifyQuest(me, { player_id: null, member: "나" })).toBe(true);
        expect(canModifyQuest(me, { player_id: null, member: "동료" })).toBe(false);
    });

    it("팀 관리자는 남의 퀘스트도 수정할 수 있다", () => {
        expect(canModifyQuest({ ...me, role: "admin" }, { player_id: 8, member: "동료" })).toBe(true);
    });

    it("viewer 는 본인 퀘스트도 수정할 수 없다", () => {
        expect(canModifyQuest({ ...me, role: "viewer", canWrite: false }, { player_id: 7, member: "나" })).toBe(false);
    });
});
