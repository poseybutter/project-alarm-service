"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import QuestCardContent from "@/features/gamification/QuestCardContent";
import {
    questContentLooksLikeStoredHtml,
    questContentToPlainText,
} from "@/features/gamification/questContentDisplay";
import type { Quest } from "@/features/quests/api/questsApi";
import {
    useAddQuestMutation,
    useDeleteQuestMutation,
    useMyOpenQuestsQuery,
    useSetQuestDoneMutation,
    useUpdateQuestContentMutation,
} from "@/features/quests/hooks/useQuests";

/** Enter 는 제출, Shift+Enter 는 줄바꿈. 한글 조합 중 Enter 는 글자 확정이므로 제출하지 않는다 */
function submitOnEnter(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    e.currentTarget.form?.requestSubmit();
}

/**
 * 퀘스트 TODO 패널 — 퀘스트 펫을 누르면 열린다. 업무와 분리된 개인 할 일 목록.
 * - 완료·되돌리기는 set_quest_done RPC 가 상태와 EXP 를 함께 처리한다 (ADR: 점수 쓰기 RPC 단일화)
 * - 수정은 텍스트만 다룬다. 리치 텍스트·프로젝트·마감일·정렬은 홈에서 한다
 */
export default function QuestTodoPanel({ onClose }: { onClose: () => void }) {
    const { member, playerId, teamId, canWrite } = useAuth();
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
        <div className="flex h-full flex-col overflow-hidden rounded-xl border-2 border-amber-800/40 bg-[#fffbeb] text-stone-800 shadow-2xl">
            <header className="flex items-center justify-between gap-2 border-b border-amber-800/15 bg-amber-100/70 px-3 py-2">
                <h2 className="text-sm font-bold text-amber-900">📝 오늘의 퀘스트</h2>
                <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-amber-800/70">{quests.length}개 남음</span>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="퀘스트 패널 닫기"
                        className="rounded px-1 text-base leading-none text-amber-900/60 hover:bg-amber-200/60 hover:text-amber-900"
                    >
                        ×
                    </button>
                </div>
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
                {quests.map((quest) => (
                    <QuestTodoItem
                        key={quest.id}
                        quest={quest}
                        canWrite={canWrite}
                        completing={completingIds.has(quest.id)}
                        onComplete={completeQuest}
                        onError={showToastMsg}
                    />
                ))}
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

/** 퀘스트 한 줄 — 보기 / 텍스트 수정 / 삭제 확인 세 가지 상태 */
function QuestTodoItem({
    quest,
    canWrite,
    completing,
    onComplete,
    onError,
}: {
    quest: Quest;
    canWrite: boolean;
    completing: boolean;
    onComplete: (quest: Quest) => void;
    onError: (msg: string) => void;
}) {
    const { teamId } = useAuth();
    const updateMutation = useUpdateQuestContentMutation(teamId);
    const deleteMutation = useDeleteQuestMutation(teamId);
    const [mode, setMode] = useState<"view" | "edit" | "confirmDelete">("view");
    const [editText, setEditText] = useState("");
    const isHtml = questContentLooksLikeStoredHtml(quest.content);

    function startEdit() {
        setEditText(questContentToPlainText(quest.content));
        setMode("edit");
    }

    async function saveEdit(e: React.FormEvent) {
        e.preventDefault();
        const content = editText.trim();
        if (!content || updateMutation.isPending) return;
        try {
            await updateMutation.mutateAsync({ id: quest.id, content });
            setMode("view");
        } catch {
            onError("퀘스트 수정에 실패했어요");
        }
    }

    async function confirmDelete() {
        if (deleteMutation.isPending) return;
        try {
            await deleteMutation.mutateAsync(quest.id);
        } catch {
            setMode("view");
            onError("퀘스트 삭제에 실패했어요");
        }
    }

    if (mode === "edit") {
        return (
            <li className="border-b border-amber-800/10 px-1 py-2 last:border-b-0">
                <form onSubmit={saveEdit}>
                    <textarea
                        value={editText}
                        onChange={(e) => setEditText(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === "Escape") setMode("view");
                            else submitOnEnter(e);
                        }}
                        rows={3}
                        autoFocus
                        aria-label="퀘스트 내용 수정"
                        className="w-full resize-none rounded border border-amber-600 bg-white px-2 py-1 text-sm leading-snug outline-none"
                    />
                    {isHtml && (
                        <p className="mt-0.5 text-[11px] text-stone-400">저장하면 굵게·목록 같은 서식은 일반 텍스트로 바뀌어요</p>
                    )}
                    <div className="mt-1 flex justify-end gap-1.5">
                        <button type="button" onClick={() => setMode("view")} className="rounded px-2 py-0.5 text-xs text-stone-500 hover:bg-stone-100">
                            취소
                        </button>
                        <button
                            type="submit"
                            disabled={!editText.trim() || updateMutation.isPending}
                            className="rounded bg-amber-700 px-2 py-0.5 text-xs font-bold text-amber-100 hover:bg-amber-800 disabled:opacity-50"
                        >
                            저장
                        </button>
                    </div>
                </form>
            </li>
        );
    }

    return (
        <li className="group flex items-start gap-2 border-b border-amber-800/10 px-1 py-2 last:border-b-0">
            <button
                type="button"
                onClick={() => onComplete(quest)}
                disabled={!canWrite || completing || mode === "confirmDelete"}
                aria-label={completing ? "완료 처리 중" : "퀘스트 완료"}
                className="mt-0.5 size-4 shrink-0 rounded-full border-2 border-amber-600 transition-colors hover:bg-amber-200 disabled:cursor-default disabled:opacity-50"
            />
            <div className="min-w-0 flex-1">
                <QuestCardContent content={quest.content} completing={completing} />
                {quest.end_date && <p className="mt-0.5 text-[11px] text-stone-400">~ {quest.end_date}</p>}
                {mode === "confirmDelete" && (
                    <div className="mt-1 flex items-center gap-1.5 text-xs">
                        <span className="text-stone-500">삭제할까요?</span>
                        <button
                            type="button"
                            onClick={confirmDelete}
                            disabled={deleteMutation.isPending}
                            className="rounded bg-red-500 px-2 py-0.5 font-bold text-white hover:bg-red-600 disabled:opacity-50"
                        >
                            삭제
                        </button>
                        <button type="button" onClick={() => setMode("view")} className="rounded px-2 py-0.5 text-stone-500 hover:bg-stone-100">
                            취소
                        </button>
                    </div>
                )}
            </div>
            {canWrite && mode === "view" && !completing && (
                <div className="flex shrink-0 gap-0.5 text-stone-300 transition-colors group-hover:text-stone-500">
                    <button type="button" onClick={startEdit} aria-label="퀘스트 수정" className="rounded p-0.5 hover:bg-amber-100 hover:text-amber-800">
                        <i className="ri-pencil-line text-sm" aria-hidden />
                    </button>
                    <button type="button" onClick={() => setMode("confirmDelete")} aria-label="퀘스트 삭제" className="rounded p-0.5 hover:bg-red-50 hover:text-red-600">
                        <i className="ri-delete-bin-line text-sm" aria-hidden />
                    </button>
                </div>
            )}
        </li>
    );
}
