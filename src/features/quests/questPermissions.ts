import type { Quest } from "@/shared/types";

type Viewer = {
    canWrite: boolean;
    role: "admin" | "member" | "viewer" | "guest";
    playerId: number | null;
    member: string | null;
};

/**
 * 퀘스트를 수정·삭제할 수 있는지 — db/V77 RLS 와 같은 기준.
 * 쓰기 권한(admin·member)이 있고, 팀 관리자이거나 본인 퀘스트일 때.
 * 본인 판정은 player_id 로, player_id 가 없는 옛 퀘스트는 이름으로 한다.
 */
export function canModifyQuest(viewer: Viewer, quest: Pick<Quest, "player_id" | "member">) {
    if (!viewer.canWrite) return false;
    if (viewer.role === "admin") return true;
    if (quest.player_id != null) return viewer.playerId !== null && quest.player_id === viewer.playerId;
    return viewer.member !== null && quest.member === viewer.member;
}
