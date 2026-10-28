"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/infrastructure/supabase/client";
import { useAuth } from "@/components/AuthProvider";

// 구독마다 고유한 채널 이름을 보장하기 위한 카운터.
// supabase.channel(topic)은 같은 topic이 이미 있으면 "기존(이미 subscribe된) 채널"을
// 그대로 반환하는데, 그 채널에 .on()을 다시 호출하면
// "cannot add postgres_changes callbacks after subscribe()" 에러가 난다.
// 이 훅이 여러 컴포넌트(NotificationButton·changelog 등)에서 동시에 쓰이거나
// StrictMode로 재마운트될 때 topic이 충돌하므로 매 구독마다 이름을 고유화한다.
let channelSeq = 0;

const EMPTY_READ_IDS: ReadonlySet<number> = new Set();

export type Notification = {
    id: number;
    version: string;
    title: string;
    body: string;
    commit_sha: string | null;
    created_at: string;
};

/**
 * 버전 업데이트(changelog) 알림 훅.
 * - 읽지 않은 알림 개수 (unreadCount)
 * - markAllRead(): 모든 알림 읽음 처리
 * - Supabase realtime으로 새 알림 실시간 감지
 *
 * notification_reads RLS(app_owns_player_id)는 본인 이메일의 active players 행만
 * 허용하므로, 현재 팀 멤버십의 player id(본인 이메일의 players 행)를 사용한다.
 */
export function useNotifications() {
    // 현재 팀 멤버십에 연결된 player id (team-context 가 내려줌).
    // players 를 email+team 으로 다시 찾으면 멤버십과 어긋날 수 있다.
    const { playerId } = useAuth();

    const [notifications, setNotifications] = useState<Notification[]>([]);
    // 읽음 상태는 어느 player 것인지 함께 둔다. 팀 전환·첫 로드 중에는 현재
    // player 의 읽음을 아직 모르므로 안 읽음으로 세지 않는다 (점 깜빡임 방지).
    const [reads, setReads] = useState<{
        playerId: number;
        ids: Set<number>;
    } | null>(null);
    const readsReady = playerId != null && reads?.playerId === playerId;
    const readIds: ReadonlySet<number> =
        readsReady && reads ? reads.ids : EMPTY_READ_IDS;
    // 겹친 load 중 마지막 요청만 반영한다 (realtime·팀 전환으로 동시에 돌 수 있음)
    const loadSeq = useRef(0);
    const readRetriedFor = useRef<number | null>(null);

    // 1. 알림 목록 + 읽음 상태 로드 — 두 쿼리가 끝난 뒤 함께 반영한다
    const load = useCallback(async () => {
        const seq = ++loadSeq.current;
        const [{ data: notifs }, readRows] = await Promise.all([
            supabase
                .from("notifications")
                .select("*")
                .order("created_at", { ascending: false }),
            playerId == null
                ? null
                : supabase
                      .from("notification_reads")
                      .select("notification_id")
                      .eq("player_id", playerId),
        ]);
        if (seq !== loadSeq.current) return;
        setNotifications((notifs as Notification[]) ?? []);
        if (playerId == null || !readRows || readRows.error) return;
        setReads({
            playerId,
            ids: new Set(
                (readRows.data ?? []).map((r) => r.notification_id as number),
            ),
        });
    }, [playerId]);

    useEffect(() => {
        // load 의 setState 는 모두 await 이후에 일어난다.
        void (async () => {
            await load();
        })();
    }, [load, playerId]);

    // 2. realtime 구독: 새 알림 + 본인 읽음 변경
    useEffect(() => {
        const channel = supabase
            .channel(`notifications-realtime-${++channelSeq}`)
            .on(
                "postgres_changes",
                { event: "*", schema: "public", table: "notifications" },
                () => {
                    void load();
                },
            );
        // 읽음 변경은 본인 것만 화면에 영향을 준다.
        // 필터 없이 구독하면 다른 사용자의 읽음 처리마다 리페치가 돈다.
        if (playerId != null) {
            channel.on(
                "postgres_changes",
                {
                    event: "*",
                    schema: "public",
                    table: "notification_reads",
                    filter: `player_id=eq.${playerId}`,
                },
                () => {
                    void load();
                },
            );
        }
        channel.subscribe();

        return () => {
            supabase.removeChannel(channel).catch(console.error);
        };
    }, [load, playerId]);

    // 4. 모든 알림 읽음 처리
    const markAllRead = useCallback(async () => {
        if (playerId == null) return;
        // 읽음 조회가 실패해 준비되지 않았으면 player 당 한 번만 다시 불러온다.
        // 준비되면 이 함수가 새로 만들어져 호출부(changelog 진입 effect)에서 다시
        // 시도된다. 횟수를 묶지 않으면 실패가 이어질 때 effect 와 서로 계속 부른다.
        if (!readsReady) {
            if (readRetriedFor.current !== playerId) {
                readRetriedFor.current = playerId;
                void load();
            }
            return;
        }
        const unread = notifications.filter((n) => !readIds.has(n.id));
        if (unread.length === 0) return;

        // 진행 중인 load 가 끝나며 낙관적 업데이트를 덮어쓰지 않도록 무효화한다
        loadSeq.current += 1;
        // 낙관적 업데이트
        setReads((prev) => {
            if (prev?.playerId !== playerId) return prev;
            const next = new Set(prev.ids);
            unread.forEach((n) => next.add(n.id));
            return { playerId, ids: next };
        });

        const { error } = await supabase.from("notification_reads").upsert(
            unread.map((n) => ({ player_id: playerId, notification_id: n.id })),
            { onConflict: "player_id,notification_id", ignoreDuplicates: true },
        );
        if (error) {
            console.error("[markAllRead]", error.message);
            void load(); // 실패 시 서버 상태로 복구
        }
    }, [playerId, readsReady, notifications, readIds, load]);

    const unreadCount = readsReady
        ? notifications.filter((n) => !readIds.has(n.id)).length
        : 0;

    return { notifications, unreadCount, readIds, markAllRead, reload: load };
}
