"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { useAuth } from "@/components/AuthProvider";
import { useDocumentPip } from "@/hooks/useDocumentPip";
import QuestTodoPanel, { type QuestPetEvent } from "@/features/quests/components/QuestTodoPanel";
import { useMyOpenQuestsQuery } from "@/features/quests/hooks/useQuests";
import { useQuestsRealtime } from "@/features/quests/hooks/useQuestsRealtime";
import {
    QUEST_WINDOW_CHANNEL,
    QUEST_WINDOW_NAME,
    QUEST_WINDOW_PATH,
    canOpenQuestWindow,
    questWindowFeatures,
    readStoredDetachedSize,
    storeDetachedSize,
} from "@/features/quests/components/questPortal";
import {
    DEFAULT_PET_SIZE,
    DEFAULT_POSITION,
    PET_SIZES,
    clampPetPosition,
    isPetSizeKey,
    MIN_PANEL_SIZE,
    panelGripCorner,
    panelPlacement,
    petInLowerHalf,
    type PanelSize,
    type PetPosition,
    type PetSizeKey,
} from "@/features/quests/components/questPetPosition";

// 이벤트 때만 뜨는 연출은 첫 로드 번들에서 뺀다 (HomePage 와 같은 방식)
const ExpPopup = dynamic(() => import("@/components/ExpPopup"), { ssr: false });
const LevelUpOverlay = dynamic(() => import("@/components/LevelUpOverlay"), { ssr: false });

const STORAGE_KEY = "quest-pet-position";
const SIZE_STORAGE_KEY = "quest-pet-size";
const PANEL_SIZE_STORAGE_KEY = "quest-pet-panel-size";
/** 이 폭 미만(모바일)은 펫 옆 패널 대신 하단 시트 */
const MOBILE_SHEET_MAX_WIDTH = 640;
/** 이만큼 움직이면 클릭이 아니라 드래그로 본다 */
const DRAG_THRESHOLD = 4;
/** 대기 중 위아래로 떠오르는 높이(px) */
const BOB_HEIGHT = 10;
/** 말풍선이 떠 있는 시간 */
const BUBBLE_MS = 2600;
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

function readStoredSize(): PetSizeKey {
    if (typeof window === "undefined") return DEFAULT_PET_SIZE;
    try {
        const stored = localStorage.getItem(SIZE_STORAGE_KEY);
        return isPetSizeKey(stored) ? stored : DEFAULT_PET_SIZE;
    } catch {
        return DEFAULT_PET_SIZE;
    }
}

/** 지난번 패널 크기 — 없으면 undefined 로 두어 기본 크기를 쓴다 */
function readStoredPanelSize(): PanelSize | undefined {
    if (typeof window === "undefined") return undefined;
    try {
        const parsed = JSON.parse(localStorage.getItem(PANEL_SIZE_STORAGE_KEY) ?? "null");
        if (typeof parsed?.width === "number" && typeof parsed?.height === "number") {
            return { width: parsed.width, height: parsed.height };
        }
    } catch {
        // 저장값이 없거나 깨졌으면 기본 크기
    }
    return undefined;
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
 * - 누르면 퀘스트 TODO 패널이 열리고, 끌면 위치를 옮긴다 (위치·크기는 브라우저에 저장)
 * - 완료하면 EXP 팝업·레벨 업 연출을 띄우고, 완료·추가·삭제마다 말풍선과 점프로 반응한다
 * - 남은 퀘스트 수를 배지로 보여주고, Realtime 으로 다른 화면의 변경을 반영한다
 * - 로그인 화면·관리자 영역·게스트·게이미피케이션 모듈이 꺼진 팀·점수 행이 없는 팀에서는 나타나지 않는다
 */
export default function QuestPet() {
    const { member, teamId, playerId, loading, modules } = useAuth();
    const pathname = usePathname();
    const visible =
        !loading &&
        Boolean(member && teamId) &&
        member !== "GUEST" &&
        // 이 팀에 점수 행(players)이 연결되지 않은 사용자는 퀘스트를 만들 수 없다 (홈 "설정되지 않았습니다" 와 같은 조건)
        playerId !== null &&
        modules.has("gamification") &&
        pathname !== "/login" &&
        pathname !== "/pending" &&
        !pathname.startsWith("/admin") &&
        !pathname.startsWith("/auth") &&
        // 노션 임베드 페이지 (iframe)
        !pathname.startsWith("/embed/") &&
        // 작은 창 자체에는 펫을 띄우지 않는다
        pathname !== QUEST_WINDOW_PATH;

    if (!visible) return null;
    // 팀을 바꾸면 이전 팀의 완료 수·말풍선·열린 패널이 남지 않도록 통째로 새로 만든다
    return <QuestPetBody key={`${teamId}|${member}`} />;
}

function QuestPetBody() {
    const { member, teamId } = useAuth();
    const reduceMotion = useReducedMotion();
    const { data: quests = [] } = useMyOpenQuestsQuery(teamId, member);

    const viewport = useSyncExternalStore(subscribeViewport, getViewport, getServerViewport);
    const [vw, vh] = viewport.split("x").map(Number);
    const [storedPosition, setStoredPosition] = useState<PetPosition>(readStoredPosition);
    const [sizeKey, setSizeKey] = useState<PetSizeKey>(readStoredSize);
    const petSize = PET_SIZES[sizeKey];
    const position = clampPetPosition(storedPosition, vw, vh, petSize);
    const [open, setOpen] = useState(false);
    const [dragging, setDragging] = useState(false);
    const dragRef = useRef<{ x: number; y: number; start: PetPosition; last: PetPosition; moved: boolean } | null>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const [panelSize, setPanelSize] = useState<PanelSize | undefined>(readStoredPanelSize);
    const resizeRef = useRef<{ x: number; y: number; start: PanelSize; last: PanelSize } | null>(null);
    // 포털(미니창) — 앱을 최소화해도 다른 창 위에 남는다. 펫이 사라지는 화면으로 가면 함께 닫힌다
    const { supported: pipSupported, pipWindow, open: openPip, close: closePip } = useDocumentPip();
    // PiP 를 못 쓰는 Safari·Firefox PC 는 작은 창(window.open)으로 대신한다 — 항상 위는 아니다
    const [questWindowSupported] = useState(
        () =>
            typeof window !== "undefined" &&
            canOpenQuestWindow({
                finePointer: window.matchMedia?.("(pointer: fine)").matches ?? false,
                userAgent: navigator.userAgent,
                maxTouchPoints: navigator.maxTouchPoints ?? 0,
            }),
    );
    const questWindowRef = useRef<Window | null>(null);

    // 게이미피케이션 연출 상태 — 패널을 닫았다 열어도 이번 방문 동안 유지한다
    const [doneThisSession, setDoneThisSession] = useState(0);
    const [bubble, setBubble] = useState<{ id: number; text: string } | null>(null);
    const [expPopups, setExpPopups] = useState<{ id: number; amount: number; x: number; y: number }[]>([]);
    const [levelUp, setLevelUp] = useState<{ level: number; name: string } | null>(null);
    const bubbleSeq = useRef(0);
    const bubbleTimer = useRef<ReturnType<typeof setTimeout>>(null);

    const say = useCallback((text: string) => {
        if (bubbleTimer.current) clearTimeout(bubbleTimer.current);
        setBubble({ id: ++bubbleSeq.current, text });
        bubbleTimer.current = setTimeout(() => setBubble(null), BUBBLE_MS);
    }, []);

    useEffect(() => () => {
        if (bubbleTimer.current) clearTimeout(bubbleTimer.current);
    }, []);

    function handlePanelEvent(event: QuestPetEvent) {
        switch (event.type) {
            case "completed": {
                setDoneThisSession((n) => n + 1);
                const { result, point } = event;
                if (result.scored && point) {
                    const popupId = ++bubbleSeq.current;
                    setExpPopups((prev) => [...prev, { id: popupId, amount: result.amount, ...point }]);
                }
                if (result.levelUp && result.newLv) {
                    setLevelUp(result.newLv);
                    say(`레벨 업이다! ${result.newLv.name} 등급에 올랐구나!`);
                } else if (quests.length <= 1) {
                    say("모든 퀘스트 완료! 대단하구나!");
                } else {
                    say(result.scored ? `잘했다! +${result.amount} EXP` : "잘했다!");
                }
                break;
            }
            case "undone":
                setDoneThisSession((n) => Math.max(0, n - 1));
                say("흠... 다시 해보거라.");
                break;
            case "added":
                say("새 퀘스트를 받았구나!");
                break;
            case "deleted":
                say("...후회하게 될 거다.");
                break;
        }
    }

    // 다른 화면·다른 창·다른 기기에서 바뀐 퀘스트를 배지와 패널에 반영한다
    useQuestsRealtime(teamId, member);

    // 작은 창이 닫히면 펫이 알아챈다 (작은 창이 pagehide 때 보낸다)
    useEffect(() => {
        if (typeof BroadcastChannel === "undefined") return;
        const channel = new BroadcastChannel(QUEST_WINDOW_CHANNEL);
        channel.onmessage = (e: MessageEvent<{ type?: string }>) => {
            if (e.data?.type === "closed") {
                questWindowRef.current = null;
                say("돌아왔다!");
            }
        };
        return () => channel.close();
    }, [say]);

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

    function openPortal() {
        setOpen(false);
        if (!pipSupported) {
            openQuestWindow();
            return;
        }
        openPip(readStoredDetachedSize(), storeDetachedSize)
            .then((win) => {
                if (win) say("포털 너머에서 기다리겠다!");
            })
            .catch((error) => {
                console.error("[quest-pet] 미니창을 열지 못했습니다", error);
                say("포털이 열리지 않는구나...");
            });
    }

    /** Safari·Firefox — 클릭 안에서 바로 열어야 팝업 차단에 걸리지 않는다 */
    function openQuestWindow() {
        const win = window.open(
            QUEST_WINDOW_PATH,
            QUEST_WINDOW_NAME,
            questWindowFeatures(readStoredDetachedSize(), window.screen?.availWidth ?? window.innerWidth),
        );
        if (!win) {
            say("포털이 막혔구나... 팝업 차단을 풀어 보거라.");
            return;
        }
        questWindowRef.current = win;
        win.focus();
        say("포털 너머에서 기다리겠다!");
    }

    function returnFromPortal() {
        closePip();
        say("돌아왔다!");
    }

    function onGripPointerDown(e: React.PointerEvent<HTMLDivElement>, current: PanelSize) {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        resizeRef.current = { x: e.clientX, y: e.clientY, start: current, last: current };
    }

    function onGripPointerMove(e: React.PointerEvent<HTMLDivElement>) {
        const resize = resizeRef.current;
        if (!resize) return;
        const corner = panelGripCorner(position, vw, vh, petSize);
        const dx = e.clientX - resize.x;
        const dy = e.clientY - resize.y;
        // 손잡이가 왼쪽·위에 있으면 바깥(왼쪽·위)으로 끌수록 커진다
        resize.last = {
            width: Math.max(MIN_PANEL_SIZE.width, resize.start.width + (corner.horizontal === "left" ? -dx : dx)),
            height: Math.max(MIN_PANEL_SIZE.height, resize.start.height + (corner.vertical === "top" ? -dy : dy)),
        };
        setPanelSize(resize.last);
    }

    function onGripPointerUp() {
        const resize = resizeRef.current;
        resizeRef.current = null;
        if (!resize) return;
        try {
            localStorage.setItem(PANEL_SIZE_STORAGE_KEY, JSON.stringify(resize.last));
        } catch {
            // 저장이 막힌 환경에서는 이번 방문 동안만 유지
        }
    }

    function changeSize(next: PetSizeKey) {
        setSizeKey(next);
        try {
            localStorage.setItem(SIZE_STORAGE_KEY, next);
        } catch {
            // 저장이 막힌 환경에서는 이번 방문 동안만 유지
        }
    }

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
        drag.last = clampPetPosition({ right: drag.start.right - dx, bottom: drag.start.bottom - dy }, vw, vh, petSize);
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
        // 포털이 열려 있으면 미니창·작은 창을 앞으로 가져온다
        if (pipWindow) {
            pipWindow.focus();
            return;
        }
        const questWindow = questWindowRef.current;
        if (questWindow && !questWindow.closed) {
            questWindow.focus();
            return;
        }
        setOpen((prev) => !prev);
    }

    const isMobileSheet = vw < MOBILE_SHEET_MAX_WIDTH;
    const lowerHalf = petInLowerHalf(position, vh, petSize);
    const placement = panelPlacement(position, vw, vh, petSize, panelSize);
    const grip = panelGripCorner(position, vw, vh, petSize);
    const count = quests.length;
    const label = count > 0 ? `퀘스트 ${count}개 남음 — 눌러서 열기, 끌어서 옮기기` : "퀘스트 열기 — 끌어서 옮기기";

    return (
        <div ref={containerRef}>
            {/* 모바일 — 펫 옆 공간이 좁아 목록이 안 보이므로 하단 네비 위 시트로 연다 */}
            {open && isMobileSheet && (
                <>
                    <div className="fixed inset-0 z-[60] bg-black/30" onClick={() => setOpen(false)} aria-hidden />
                    <div className="fixed inset-x-2 bottom-[calc(var(--nav-height,0px)+0.5rem)] z-[61] h-[min(70dvh,560px)]">
                        <QuestTodoPanel
                            onClose={() => setOpen(false)}
                            onEvent={handlePanelEvent}
                            doneThisSession={doneThisSession}
                            petSize={sizeKey}
                            onPetSizeChange={changeSize}
                            onPortal={pipSupported || questWindowSupported ? openPortal : undefined}
                        />
                    </div>
                </>
            )}
            {open && !isMobileSheet && (
                <div className="fixed z-[60]" style={placement}>
                    <QuestTodoPanel
                        onClose={() => setOpen(false)}
                        onEvent={handlePanelEvent}
                        doneThisSession={doneThisSession}
                        petSize={sizeKey}
                        onPetSizeChange={changeSize}
                        onPortal={pipSupported || questWindowSupported ? openPortal : undefined}
                    />
                    {/* 크기 조절 손잡이 — 펫 반대쪽 모서리. 끌어서 바꾼 크기는 브라우저에 저장한다 */}
                    <div
                        role="separator"
                        aria-label="패널 크기 조절"
                        title="끌어서 패널 크기 조절"
                        onPointerDown={(e) =>
                            onGripPointerDown(e, { width: Number(placement.width), height: Number(placement.height) })
                        }
                        onPointerMove={onGripPointerMove}
                        onPointerUp={onGripPointerUp}
                        onPointerCancel={() => {
                            resizeRef.current = null;
                        }}
                        className={`absolute z-10 size-4 touch-none ${grip.vertical === "top" ? "-top-1" : "-bottom-1"} ${
                            grip.horizontal === "left" ? "-left-1" : "-right-1"
                        } ${
                            (grip.vertical === "top") === (grip.horizontal === "left") ? "cursor-nwse-resize" : "cursor-nesw-resize"
                        }`}
                    >
                        <span
                            aria-hidden
                            className={`absolute size-2.5 border-amber-800/60 ${grip.vertical === "top" ? "top-1 border-t-2" : "bottom-1 border-b-2"} ${
                                grip.horizontal === "left" ? "left-1 border-l-2" : "right-1 border-r-2"
                            }`}
                        />
                    </div>
                </div>
            )}
            {pipWindow &&
                createPortal(
                    <div className="h-screen">
                        <QuestTodoPanel
                            detached
                            onClose={returnFromPortal}
                            onEvent={handlePanelEvent}
                            doneThisSession={doneThisSession}
                            petSize={sizeKey}
                            onPetSizeChange={changeSize}
                        />
                    </div>,
                    pipWindow.document.body,
                )}
            {/* 말풍선 — 패널이 열려 있으면 패널 대사와 겹치므로 닫혀 있을 때만 */}
            {bubble && !open && (
                <motion.div
                    key={bubble.id}
                    role="status"
                    initial={{ opacity: 0, y: lowerHalf ? 6 : -6, scale: 0.9 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    className="pointer-events-none fixed z-[60] max-w-[220px] rounded-xl border-2 border-amber-800/40 bg-[#fffbeb] px-3 py-1.5 text-xs font-bold text-amber-950 shadow-lg"
                    style={
                        lowerHalf
                            ? { right: position.right, bottom: position.bottom + petSize + 6 }
                            : { right: position.right, top: vh - position.bottom + 6 }
                    }
                >
                    {bubble.text}
                </motion.div>
            )}
            <button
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
                className={`fixed z-[60] touch-none select-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-amber-600 ${
                    dragging ? "cursor-grabbing" : "cursor-pointer"
                }`}
                style={{ right: position.right, bottom: position.bottom, width: petSize, height: petSize }}
            >
                {/*
                  둥실 — CSS 애니메이션이라 React 렌더와 무관하게 끊김 없이 반복된다.
                  끌거나 패널을 열면 그 자리에서 멈춘다 (동작 줄이기 설정이면 globals.css 에서 끈다)
                */}
                <span
                    className="quest-pet-bob pointer-events-none absolute inset-0"
                    style={{
                        ["--quest-pet-bob" as string]: `-${BOB_HEIGHT}px`,
                        animationPlayState: dragging || open ? "paused" : "running",
                    }}
                >
                    {/* 말풍선이 바뀔 때마다 다시 마운트되어 한 번 폴짝 뛴다 */}
                    <motion.div
                        key={bubble?.id ?? 0}
                        className="pointer-events-none size-full"
                        initial={{ y: 0, rotate: 0 }}
                        animate={
                            reduceMotion || !bubble
                                ? undefined
                                : { y: [0, -22, 0, -8, 0], rotate: [0, -8, 8, -4, 0] }
                        }
                        transition={{ duration: 0.7, ease: "easeOut" }}
                    >
                        <Image
                            src="/npc.webp"
                            alt=""
                            width={petSize}
                            height={petSize}
                            draggable={false}
                            // 모든 페이지 첫 화면에 보이는 이미지라 지연 로딩하지 않는다 (LCP 경고)
                            loading="eager"
                            className="size-full object-contain drop-shadow-md"
                        />
                    </motion.div>
                    {count > 0 && (
                        <span className="absolute -right-1 -top-1 flex min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[11px] font-bold leading-5 text-white shadow">
                            {count > 99 ? "99+" : count}
                        </span>
                    )}
                </span>
            </button>
            {expPopups.map((p) => (
                <ExpPopup
                    key={p.id}
                    amount={p.amount}
                    x={p.x}
                    y={p.y}
                    type="quest"
                    onDone={() => setExpPopups((prev) => prev.filter((q) => q.id !== p.id))}
                />
            ))}
            {levelUp && (
                <LevelUpOverlay show level={levelUp.level} levelName={levelUp.name} onClose={() => setLevelUp(null)} />
            )}
        </div>
    );
}
