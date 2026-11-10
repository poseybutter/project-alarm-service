"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/infrastructure/supabase/client";
import { useAuth } from "@/components/AuthProvider";
import QuestCardContent from "@/features/gamification/QuestCardContent";
import type { Quest } from "@/features/quests/api/questsApi";
import {
    myOpenQuestsKey,
    useAddQuestMutation,
    useMyOpenQuestsQuery,
    useSetQuestDoneMutation,
} from "@/features/quests/hooks/useQuests";

// 채널 이름 충돌 방지 (useNotifications 와 같은 이유 — 같은 topic 재사용 시 subscribe 이후 .on() 오류)
let channelSeq = 0;

/**
 * 퀘스트 미니창 본문 — 항상 위에 떠 있는 창에 내 미완료 퀘스트를 보여준다.
 * - 완료·되돌리기는 set_quest_done RPC 가 상태와 EXP 를 함께 처리한다 (ADR: 점수 쓰기 RPC 단일화)
 * - 미니창의 alert·confirm 은 본창에 뜨므로 쓰지 않고 창 안의 토스트로 알린다
 * - 정렬·수정은 리치 에디터와 드래그가 필요해 홈에서만 한다
 */
export default function QuestMiniWindow() {
    const { member, playerId, teamId, canWrite } = useAuth();
    const queryClient = useQueryClient();
    const { data: quests = [], isLoading, isError, refetch } = useMyOpenQuestsQuery(teamId, member);
    const addQuestMutation = useAddQuestMutation(teamId);
    const setQuestDoneMutation = useSetQuestDoneMutation(teamId);

    const [draft, setDraft] = useState("");
    const [completingIds, setCompletingIds] = useState<Set<number>>(new Set());
    const [lastDone, setLastDone] = useState<Quest | null>(null);
    const [toast, setToast] = useState("");
    const toastTimer = useRef<ReturnType<typeof setTimeout>>(null);

    const showToastMsg = useCallback((msg: string) => {
        if (toastTimer.current) clearTimeout(toastTimer.current);
        setToast(msg);
        toastTimer.current = setTimeout(() => {
            setToast("");
            setLastDone(null);
        }, 4000);
    }, []);

    useEffect(() => () => {
        if (toastTimer.current) clearTimeout(toastTimer.current);
    }, []);

    // 다른 화면·다른 기기에서 바뀐 퀘스트를 반영한다 (홈 Realtime 구독과 같은 필터 규칙)
    useEffect(() => {
        if (!teamId) return;
        const refresh = () => {
            void queryClient.invalidateQueries({ queryKey: myOpenQuestsKey(teamId, member) });
        };
        const teamFilter = `team_id=eq.${teamId}`;
        const channel = supabase
            .channel(`quest-mini-${++channelSeq}`)
            .on("postgres_changes", { event: "INSERT", schema: "public", table: "quests", filter: teamFilter }, refresh)
            .on("postgres_changes", { event: "UPDATE", schema: "public", table: "quests", filter: teamFilter }, refresh)
            // DELETE 페이로드에는 PK 만 있어 필터를 걸면 이벤트가 오지 않는다
            .on("postgres_changes", { event: "DELETE", schema: "public", table: "quests" }, refresh)
            .subscribe();
        return () => {
            supabase.removeChannel(channel).catch(console.error);
        };
    }, [member, queryClient, teamId]);

    async function completeQuest(quest: Quest) {
        if (!member || completingIds.has(quest.id)) return;
        setCompletingIds((prev) => new Set([...prev, quest.id]));
        const result = await setQuestDoneMutation
            .mutateAsync({ id: quest.id, done: true, member })
            .catch(() => null);
        setCompletingIds((prev) => {
            const next = new Set(prev);
            next.delete(quest.id);
            return next;
        });
        if (!result) {
            showToastMsg("완료 처리에 실패했어요");
            return;
        }
        setLastDone(quest);
        if (result.levelUp && result.newLv) {
            showToastMsg(`🎉 레벨 업! ${result.newLv.name}`);
        } else {
            showToastMsg(result.scored ? `완료! +${result.amount} EXP` : "완료!");
        }
    }

    async function undoLastDone() {
        if (!member || !lastDone) return;
        const quest = lastDone;
        setLastDone(null);
        const result = await setQuestDoneMutation
            .mutateAsync({ id: quest.id, done: false, member })
            .catch(() => null);
        showToastMsg(result ? "되돌렸어요" : "되돌리기에 실패했어요");
    }

    // Enter 는 등록, Shift+Enter 는 줄바꿈. 한글 조합 중 Enter 는 글자 확정이므로 등록하지 않는다
    function submitOnEnter(e: React.KeyboardEvent<HTMLTextAreaElement>) {
        if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
        e.preventDefault();
        e.currentTarget.form?.requestSubmit();
    }

    async function addQuest(e: React.FormEvent) {
        e.preventDefault();
        const content = draft.trim();
        if (!content || !teamId || !member || addQuestMutation.isPending) return;
        if (playerId === null) {
            showToastMsg("현재 팀의 담당자 정보를 찾을 수 없어요");
            return;
        }
        try {
            await addQuestMutation.mutateAsync({
                member,
                playerId,
                proj: null,
                projectId: null,
                content,
                endDate: null,
                teamId,
            });
            setDraft("");
        } catch {
            showToastMsg("퀘스트 등록에 실패했어요");
        }
    }

    return (
        <div className="flex h-screen flex-col bg-[#fffbeb] text-stone-800">
            <header className="flex items-center justify-between border-b border-amber-800/15 bg-amber-100/60 px-3 py-2">
                <h1 className="text-sm font-bold text-amber-900">📌 오늘의 퀘스트</h1>
                <span className="text-xs font-medium text-amber-800/70">{quests.length}개 남음</span>
            </header>

            <ul className="flex-1 overflow-y-auto px-2 py-1" aria-busy={isLoading}>
                {isLoading && <li className="py-6 text-center text-xs text-stone-400">불러오는 중…</li>}
                {isError && (
                    <li className="py-6 text-center text-xs text-stone-500">
                        목록을 불러오지 못했어요{" "}
                        <button type="button" onClick={() => refetch()} className="font-bold text-amber-700 underline">
                            다시 시도
                        </button>
                    </li>
                )}
                {!isLoading && !isError && quests.length === 0 && (
                    <li className="py-6 text-center text-xs text-stone-400">남은 퀘스트가 없어요 🎉</li>
                )}
                {quests.map((quest) => {
                    const completing = completingIds.has(quest.id);
                    return (
                        <li key={quest.id} className="flex items-start gap-2 border-b border-amber-800/10 px-1 py-2 last:border-b-0">
                            <button
                                type="button"
                                onClick={() => completeQuest(quest)}
                                disabled={!canWrite || completing}
                                aria-label={completing ? "완료 처리 중" : "퀘스트 완료"}
                                className="mt-0.5 size-4 shrink-0 rounded-full border-2 border-amber-600 transition-colors hover:bg-amber-200 disabled:cursor-default disabled:opacity-50"
                            />
                            <div className="min-w-0 flex-1">
                                <QuestCardContent content={quest.content} completing={completing} />
                                {quest.end_date && (
                                    <p className="mt-0.5 text-[11px] text-stone-400">~ {quest.end_date}</p>
                                )}
                            </div>
                        </li>
                    );
                })}
            </ul>

            {toast && (
                <div role="status" className="mx-2 mb-2 flex items-center justify-between gap-2 rounded bg-stone-800 px-3 py-1.5 text-xs text-white">
                    <span>{toast}</span>
                    {lastDone && (
                        <button type="button" onClick={undoLastDone} className="shrink-0 font-bold text-amber-300 hover:underline">
                            되돌리기
                        </button>
                    )}
                </div>
            )}

            {canWrite && (
                <form onSubmit={addQuest} className="flex items-end gap-1.5 border-t border-amber-800/15 bg-white/70 p-2">
                    <textarea
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={submitOnEnter}
                        rows={2}
                        placeholder="Enter 등록 · Shift+Enter 줄바꿈"
                        aria-label="새 퀘스트 내용"
                        className="min-w-0 flex-1 resize-none rounded border border-amber-800/20 bg-white px-2 py-1 text-sm leading-snug outline-none focus:border-amber-600"
                    />
                    <button
                        type="submit"
                        disabled={!draft.trim() || addQuestMutation.isPending}
                        className="rounded bg-amber-700 px-2.5 py-1 text-xs font-bold text-amber-100 hover:bg-amber-800 disabled:opacity-50"
                    >
                        추가
                    </button>
                </form>
            )}
        </div>
    );
}
