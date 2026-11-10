"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import QuestCardContent from "@/features/gamification/QuestCardContent";
import {
    questContentLooksLikeStoredHtml,
    questContentToPlainText,
} from "@/features/gamification/questContentDisplay";
import type { ScoreOutcome } from "@/features/gamification/maple";
import type { Quest } from "@/features/quests/api/questsApi";
import {
    PET_SIZE_LABELS,
    PET_SIZES,
    type PetSizeKey,
} from "@/features/quests/components/questPetPosition";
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

/** 펫이 반응할 패널 이벤트 — EXP 팝업·레벨 업·말풍선은 펫(QuestPet)이 그린다 */
export type QuestPetEvent =
    // point 는 본창 좌표 — 미니창에서 완료하면 본창에 팝업을 그릴 수 없어 null
    | { type: "completed"; quest: Quest; result: ScoreOutcome; point: { x: number; y: number } | null }
    | { type: "undone"; quest: Quest }
    | { type: "added" }
    | { type: "deleted" };

/** NPC 대사 — 이번 방문에서 완료한 수와 남은 수로 정한다 */
export function npcLine(remaining: number, doneThisSession: number) {
    if (remaining === 0 && doneThisSession > 0) return "모든 퀘스트를 완료했구나! 대단해. 내일 다시 오거라.";
    if (remaining === 0) return "오늘은 할 일이 없구나... 아래에서 퀘스트를 추가해보거라.";
    if (doneThisSession > 0) return `좋아, 그 기세다! 남은 퀘스트는 ${remaining}개다.`;
    return "아래 퀘스트를 수행하거라! 중요한 것부터 처리하거라.";
}

/** 포털 버튼 — 미니창으로 내보내기(포털) / 본창으로 돌아오기(귀환). 게임 UI 처럼 눌리는 금색 버튼 */
function PortalButton({ label, title, onClick }: { label: string; title: string; onClick: () => void }) {
    return (
        <button
            type="button"
            onClick={onClick}
            title={title}
            className="inline-flex items-center gap-1 rounded-md border-2 border-amber-900/70 bg-gradient-to-b from-amber-200 to-amber-500 px-1.5 py-0.5 text-[11px] font-black text-amber-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.7),0_2px_0_#78350f] transition-transform hover:brightness-105 active:translate-y-0.5 active:shadow-[inset_0_1px_0_rgba(255,255,255,0.5)]"
        >
            {/* 소용돌이 포털 — 동작 줄이기 설정이면 멈춘다 */}
            <span
                aria-hidden
                className="size-3 animate-[spin_2.4s_linear_infinite] rounded-full bg-[conic-gradient(#7c3aed,#22d3ee,#a78bfa,#7c3aed)] shadow-[0_0_6px_#a78bfa] motion-reduce:animate-none"
            />
            {label}
        </button>
    );
}

/**
 * 퀘스트 TODO 패널 — 퀘스트 펫을 누르면 열린다. 업무와 분리된 개인 할 일 목록.
 * - 완료·되돌리기는 set_quest_done RPC 가 상태와 EXP 를 함께 처리한다 (ADR: 점수 쓰기 RPC 단일화)
 * - 수정은 텍스트만 다룬다 (리치 텍스트·프로젝트·마감일·정렬은 다루지 않음)
 * - 미니창(inPip)에서는 같은 화면을 쓰되 닫기 대신 "귀환", 펫 크기 선택은 숨긴다
 */
export default function QuestTodoPanel({
    onClose,
    onEvent,
    doneThisSession,
    petSize,
    onPetSizeChange,
    onPortal,
    inPip = false,
}: {
    /** 본창에서는 패널 닫기, 미니창에서는 귀환(미니창 닫기) */
    onClose: () => void;
    onEvent: (event: QuestPetEvent) => void;
    /** 이번 방문에서 완료한 퀘스트 수 — 펫이 들고 있어 패널을 닫았다 열어도 유지된다 */
    doneThisSession: number;
    petSize: PetSizeKey;
    onPetSizeChange: (size: PetSizeKey) => void;
    /** 미니창으로 내보내기 — 브라우저가 지원할 때만 넘긴다 */
    onPortal?: () => void;
    inPip?: boolean;
}) {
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

    async function completeQuest(quest: Quest, point: { x: number; y: number }) {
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
        onEvent({ type: "completed", quest, result, point: inPip ? null : point });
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
        if (result) onEvent({ type: "undone", quest });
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
            onEvent({ type: "added" });
        } catch {
            showToastMsg("퀘스트 등록에 실패했어요");
        }
    }

    // 오늘의 진행률 — 이번 방문에서 완료한 수 / (남은 수 + 완료한 수)
    const totalCount = quests.length + doneThisSession;
    const progressPct = totalCount > 0 ? Math.round((doneThisSession / totalCount) * 100) : 0;
    const allDone = totalCount > 0 && quests.length === 0;

    return (
        <div
            className={`flex h-full flex-col overflow-hidden bg-[#fffbeb] text-stone-800 ${
                inPip ? "" : "rounded-xl border-2 border-amber-800/40 shadow-2xl"
            }`}
        >
            <header
                className="border-b-2 border-amber-800/20 px-3 pb-2.5 pt-2"
                style={{ background: "linear-gradient(to bottom, #f5e6c8, #efe0c0)" }}
            >
                <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-amber-900">⚔️ 오늘의 퀘스트</h2>
                    <div className="flex items-center gap-1.5">
                        {inPip ? (
                            <PortalButton label="귀환" title="미니창을 닫고 앱으로 돌아가기" onClick={onClose} />
                        ) : (
                            <>
                                {onPortal && (
                                    <PortalButton
                                        label="포털"
                                        title="다른 창 위에 항상 떠 있는 미니창으로 내보내기 (앱을 최소화해도 남아요)"
                                        onClick={onPortal}
                                    />
                                )}
                                <button
                                    type="button"
                                    onClick={onClose}
                                    aria-label="퀘스트 패널 닫기"
                                    className="rounded px-1 text-base leading-none text-amber-900/60 hover:bg-amber-200/60 hover:text-amber-900"
                                >
                                    ×
                                </button>
                            </>
                        )}
                    </div>
                </div>
                <p className="mt-1.5 rounded-lg border border-amber-800/20 bg-white/50 px-2.5 py-1.5 text-xs leading-relaxed text-amber-950">
                    <span className="block font-bold text-amber-900/70">주먹펴고 일어서</span>
                    {isLoading ? "..." : npcLine(quests.length, doneThisSession)}
                </p>
                {totalCount > 0 && (
                    <div className="mt-2 flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-amber-200/60">
                            <div
                                className={`h-full rounded-full transition-all duration-500 ${allDone ? "bg-green-500" : "bg-amber-600"}`}
                                style={{ width: `${progressPct}%` }}
                            />
                        </div>
                        <span className="shrink-0 text-xs font-bold text-amber-800">
                            {doneThisSession}/{totalCount}
                        </span>
                    </div>
                )}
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
                        onDeleted={() => onEvent({ type: "deleted" })}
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
                <form onSubmit={addQuest} className="flex items-start gap-1.5 border-t border-amber-800/15 bg-white/70 p-2">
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
            {!inPip && (
            <div className="flex items-center justify-end gap-1 border-t border-amber-800/10 bg-amber-50/60 px-2 py-1" role="group" aria-label="펫 크기">
                <span className="mr-0.5 text-[11px] text-stone-400">펫 크기</span>
                {(Object.keys(PET_SIZES) as PetSizeKey[]).map((key) => (
                    <button
                        key={key}
                        type="button"
                        onClick={() => onPetSizeChange(key)}
                        aria-pressed={petSize === key}
                        className={`rounded px-1.5 py-0.5 text-[11px] font-bold transition-colors ${
                            petSize === key ? "bg-amber-700 text-amber-100" : "text-amber-900/60 hover:bg-amber-100"
                        }`}
                    >
                        {PET_SIZE_LABELS[key]}
                    </button>
                ))}
            </div>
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
    onDeleted,
    onError,
}: {
    quest: Quest;
    canWrite: boolean;
    completing: boolean;
    onComplete: (quest: Quest, point: { x: number; y: number }) => void;
    onDeleted: () => void;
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
            onDeleted();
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
                onClick={(e) => onComplete(quest, { x: e.clientX, y: e.clientY })}
                disabled={!canWrite || completing || mode === "confirmDelete"}
                aria-label={completing ? "완료 처리 중" : "퀘스트 완료"}
                className="mt-0.5 size-4 shrink-0 rounded-full border-2 border-amber-600 transition-colors hover:bg-amber-200 disabled:cursor-default disabled:opacity-50"
            />
            <div className="min-w-0 flex-1">
                <QuestCardContent content={quest.content} completing={completing} />
                {quest.end_date && <p className="mt-0.5 text-[11px] text-stone-400">~ {quest.end_date}</p>}
                {mode === "confirmDelete" && (
                    <div className="mt-1.5 rounded border border-amber-800/20 bg-amber-50 px-2 py-1.5 text-xs">
                        <p className="font-medium text-amber-950">정말이냐? 후회하게 만들어주겠다...</p>
                        <div className="mt-1 flex gap-1.5">
                            <button
                                type="button"
                                onClick={confirmDelete}
                                disabled={deleteMutation.isPending}
                                className="rounded bg-red-500 px-2 py-0.5 font-bold text-white hover:bg-red-600 disabled:opacity-50"
                            >
                                포기한다
                            </button>
                            <button
                                type="button"
                                onClick={() => setMode("view")}
                                className="rounded border border-amber-300 bg-white px-2 py-0.5 font-bold text-amber-900 hover:bg-amber-50"
                            >
                                역시 하겠다
                            </button>
                        </div>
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
