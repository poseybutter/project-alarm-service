"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/infrastructure/supabase/client";
import { useAuth } from "@/components/AuthProvider";
import QuestTodoPanel from "@/features/quests/components/QuestTodoPanel";
import { myOpenQuestsKey, useMyOpenQuestsQuery } from "@/features/quests/hooks/useQuests";
import {
    DEFAULT_POSITION,
    PET_SIZE,
    clampPetPosition,
    panelPlacement,
    type PetPosition,
} from "@/features/quests/components/questPetPosition";

const STORAGE_KEY = "quest-pet-position";
/** 이만큼 움직이면 클릭이 아니라 드래그로 본다 */
const DRAG_THRESHOLD = 4;

// 채널 이름 충돌 방지 (useNotifications 와 같은 이유 — 같은 topic 재사용 시 subscribe 이후 .on() 오류)
let channelSeq = 0;

function readStoredPosition(): PetPosition {
    if (typeof window === "undefined") return DEFAULT_POSITION;
    try {
        const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
        if (typeof parsed?.right === "number" && typeof parsed?.bottom === "number") {
            return { right: parsed.right, bottom: parsed.bottom };
        }
    } catch {
        // 저장값이 없거나 깨졌으면 기본 위치
    }
    return DEFAULT_POSITION;
}

function subscribeViewport(onChange: () => void) {
    window.addEventListener("resize", onChange);
    return () => window.removeEventListener("resize", onChange);
}
// useSyncExternalStore 는 같은 값이면 같은 참조를 요구하므로 문자열로 비교한다
const getViewport = () => `${window.innerWidth}x${window.innerHeight}`;
const getServerViewport = () => "0x0";

/**
 * 퀘스트 펫 — "주먹펴고 일어서" NPC 가 화면 구석에 떠서 페이지를 옮겨도 따라다닌다.
 * - 누르면 퀘스트 TODO 패널이 열리고, 끌면 위치를 옮긴다 (위치는 브라우저에 저장)
 * - 남은 퀘스트 수를 배지로 보여주고, Realtime 으로 다른 화면의 변경을 반영한다
 * - 로그인 화면·관리자 영역·게스트·게이미피케이션 모듈이 꺼진 팀에서는 나타나지 않는다
 */
export default function QuestPet() {
    const { member, teamId, loading, modules } = useAuth();
    const pathname = usePathname();
    const visible =
        !loading &&
        Boolean(member && teamId) &&
        member !== "GUEST" &&
        modules.has("gamification") &&
        pathname !== "/login" &&
        pathname !== "/pending" &&
        !pathname.startsWith("/admin") &&
        !pathname.startsWith("/auth");

    if (!visible) return null;
    return <QuestPetBody />;
}

function QuestPetBody() {
    const { member, teamId } = useAuth();
    const queryClient = useQueryClient();
    const reduceMotion = useReducedMotion();
    const { data: quests = [] } = useMyOpenQuestsQuery(teamId, member);

    const viewport = useSyncExternalStore(subscribeViewport, getViewport, getServerViewport);
    const [vw, vh] = viewport.split("x").map(Number);
    const [storedPosition, setStoredPosition] = useState<PetPosition>(readStoredPosition);
    const position = clampPetPosition(storedPosition, vw, vh);
    const [open, setOpen] = useState(false);
    const [dragging, setDragging] = useState(false);
    const dragRef = useRef<{ x: number; y: number; start: PetPosition; last: PetPosition; moved: boolean } | null>(null);
    const containerRef = useRef<HTMLDivElement>(null);

    // 다른 화면·다른 기기에서 바뀐 퀘스트를 배지와 패널에 반영한다 (홈 Realtime 구독과 같은 필터 규칙)
    useEffect(() => {
        if (!teamId) return;
        const refresh = () => {
            void queryClient.invalidateQueries({ queryKey: myOpenQuestsKey(teamId, member) });
        };
        const teamFilter = `team_id=eq.${teamId}`;
        const channel = supabase
            .channel(`quest-pet-${++channelSeq}`)
            .on("postgres_changes", { event: "INSERT", schema: "public", table: "quests", filter: teamFilter }, refresh)
            .on("postgres_changes", { event: "UPDATE", schema: "public", table: "quests", filter: teamFilter }, refresh)
            // DELETE 페이로드에는 PK 만 있어 필터를 걸면 이벤트가 오지 않는다
            .on("postgres_changes", { event: "DELETE", schema: "public", table: "quests" }, refresh)
            .subscribe();
        return () => {
            supabase.removeChannel(channel).catch(console.error);
        };
    }, [member, queryClient, teamId]);

    // 패널 밖을 누르거나 Esc 를 누르면 닫는다
    useEffect(() => {
        if (!open) return;
        const onPointerDown = (e: PointerEvent) => {
            if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") setOpen(false);
        };
        document.addEventListener("pointerdown", onPointerDown);
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("pointerdown", onPointerDown);
            document.removeEventListener("keydown", onKeyDown);
        };
    }, [open]);

    const savePosition = useCallback((next: PetPosition) => {
        setStoredPosition(next);
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch {
            // 저장이 막힌 환경(시크릿 창 등)에서는 이번 방문 동안만 유지
        }
    }, []);

    function onPointerDown(e: React.PointerEvent<HTMLButtonElement>) {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = { x: e.clientX, y: e.clientY, start: position, last: position, moved: false };
    }

    function onPointerMove(e: React.PointerEvent<HTMLButtonElement>) {
        const drag = dragRef.current;
        if (!drag) return;
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
        if (!drag.moved) {
            drag.moved = true;
            setDragging(true);
        }
        // right·bottom 기준이라 포인터가 오른쪽·아래로 가면 값이 줄어든다
        drag.last = clampPetPosition({ right: drag.start.right - dx, bottom: drag.start.bottom - dy }, vw, vh);
        setStoredPosition(drag.last);
    }

    function onPointerUp() {
        const drag = dragRef.current;
        dragRef.current = null;
        if (!drag) return;
        if (drag.moved) {
            setDragging(false);
            savePosition(drag.last);
            return;
        }
        setOpen((prev) => !prev);
    }

    const count = quests.length;
    const label = count > 0 ? `퀘스트 ${count}개 남음 — 눌러서 열기, 끌어서 옮기기` : "퀘스트 열기 — 끌어서 옮기기";

    return (
        <div ref={containerRef}>
            {open && (
                <div className="fixed z-[60]" style={panelPlacement(position, vw, vh)}>
                    <QuestTodoPanel onClose={() => setOpen(false)} />
                </div>
            )}
            <motion.button
                type="button"
                aria-label={label}
                aria-expanded={open}
                title={label}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={() => {
                    dragRef.current = null;
                    setDragging(false);
                }}
                onKeyDown={(e) => {
                    // 키보드 사용자는 Enter·Space 로 연다 (포인터 이벤트가 없으므로 따로 처리)
                    if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setOpen((prev) => !prev);
                    }
                }}
                animate={reduceMotion || dragging || open ? { y: 0 } : { y: [0, -4, 0] }}
                transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
                className={`fixed z-[60] touch-none select-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-amber-600 ${
                    dragging ? "cursor-grabbing" : "cursor-pointer"
                }`}
                style={{ right: position.right, bottom: position.bottom, width: PET_SIZE, height: PET_SIZE }}
            >
                <Image
                    src="/npc.webp"
                    alt=""
                    width={PET_SIZE}
                    height={PET_SIZE}
                    draggable={false}
                    className="pointer-events-none size-full object-contain drop-shadow-md"
                />
                {count > 0 && (
                    <span className="absolute -right-1 -top-1 flex min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[11px] font-bold leading-5 text-white shadow">
                        {count > 99 ? "99+" : count}
                    </span>
                )}
            </motion.button>
        </div>
    );
}
