"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { signOut } from "@/infrastructure/supabase/auth";
import { useAuth } from "@/components/AuthProvider";
import { GameButton } from "@/components/auth/GameButton";
import { Hourglass } from "@/components/auth/Pix";
import { AuthLogo, Chip } from "@/components/auth/atoms";
import { forgetJoinTeam, isValidJoinTeamId, readJoinTeam } from "@/shared/utils/joinTeamLink";

type AccessRequestResponse = {
    status?: "pending" | "not_pending";
    requestedTeam?: { id: string; name: string } | null;
    message?: string;
};

type MeResponse = {
    email?: string;
    name?: string;
    status?: "pending" | "active" | "rejected" | string;
};

export default function PendingPage() {
    const router = useRouter();
    const { reloadTeamContext } = useAuth();
    const [sandFrame, setSandFrame] = useState(0);
    const [me, setMe] = useState<MeResponse | null>(null);
    // 가입 요청 팀 — undefined: 확인 중, null: 팀 미지정
    const [requestedTeam, setRequestedTeam] = useState<{ id: string; name: string } | null | undefined>(undefined);
    const [joinError, setJoinError] = useState<string | null>(null);

    // 팀 가입 링크로 들어왔으면 그 팀으로 요청하고, 아니면 현재 요청 팀을 보여 준다 (/api/access-request)
    useEffect(() => {
        let cancelled = false;
        void (async () => {
            const fromUrl = new URLSearchParams(window.location.search).get("team");
            const teamId = isValidJoinTeamId(fromUrl) ? fromUrl : readJoinTeam();
            try {
                const res = teamId
                    ? await fetch("/api/access-request", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ teamId }),
                      })
                    : await fetch("/api/access-request", { cache: "no-store" });
                const data = (await res.json().catch(() => ({}))) as AccessRequestResponse;
                if (cancelled) return;
                // 처리됐거나(성공) 다시 시도해도 안 되는 링크(없는 팀·대기 아님)는 지운다
                if (teamId && (res.ok || res.status === 404 || res.status === 409)) forgetJoinTeam();
                if (res.ok) {
                    setRequestedTeam(data.requestedTeam ?? null);
                    return;
                }
                if (teamId) setJoinError(data.message ?? "가입 요청 팀을 저장하지 못했어요.");
                // 실패하면 현재 요청 팀이라도 다시 확인한다
                const current = await fetch("/api/access-request", { cache: "no-store" });
                const currentData = (await current.json().catch(() => ({}))) as AccessRequestResponse;
                if (!cancelled) setRequestedTeam(current.ok ? (currentData.requestedTeam ?? null) : null);
            } catch {
                if (!cancelled) setRequestedTeam(null);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, []);

    // 모래시계 애니메이션
    useEffect(() => {
        const id = setInterval(() => setSandFrame((f) => (f + 1) % 4), 700);
        return () => clearInterval(id);
    }, []);

    // /api/auth/me 폴링 — 최초 1회 + 15초 간격
    useEffect(() => {
        let cancelled = false;
        async function fetchMe() {
            try {
                const res = await fetch("/api/auth/me", {
                    cache: "no-store",
                });
                if (!res.ok) return;
                const data: MeResponse = await res.json();
                if (cancelled) return;
                setMe(data);
                if (data.status === "active") {
                    // 클라이언트 라우팅만 하면 AuthProvider 의 팀 컨텍스트(403 상태)가
                    // 그대로라 홈이 튕긴다 → 팀 컨텍스트를 다시 불러온 뒤 이동한다
                    await reloadTeamContext();
                    if (cancelled) return;
                    router.push("/");
                } else if (data.status === "rejected") {
                    router.push("/login?rejected=1");
                }
            } catch {
                // 네트워크 일시 오류는 다음 폴링에서 재시도
            }
        }
        void fetchMe();
        const id = setInterval(fetchMe, 15000);
        return () => {
            cancelled = true;
            clearInterval(id);
        };
    }, [router, reloadTeamContext]);

    async function handleLogout() {
        // 서버 로그아웃(감사 로그) + 로컬 세션 정리(signOut scope:"local")를 함께 수행
        await signOut();
        router.push("/login");
    }

    const userEmail = me?.email ?? "—";
    const userName = me?.name ?? "신청자";

    return (
        <div
            className="min-h-screen w-full bg-gradient-to-b from-amber-50/40 via-white to-stone-50 text-stone-900 flex flex-col relative"
            style={{
                fontFamily:
                    "'SUIT Variable', 'Pretendard Variable', system-ui, sans-serif",
            }}
        >
            <div
                className="absolute inset-0 opacity-30 pointer-events-none"
                style={{
                    backgroundImage:
                        "radial-gradient(circle at 1px 1px, #b45309 1px, transparent 0)",
                    backgroundSize: "20px 20px",
                    maskImage:
                        "radial-gradient(900px 700px at 50% 50%, #000, transparent 80%)",
                    WebkitMaskImage:
                        "radial-gradient(900px 700px at 50% 50%, #000, transparent 80%)",
                }}
            />

            <div className="relative h-16 px-10 flex items-center justify-between border-b-2 border-stone-200 bg-white/80 backdrop-blur">
                <AuthLogo size={28} />
                <div className="flex items-center gap-3">
                    <Chip tone="amber" icon="⏳">
                        승인 대기 중
                    </Chip>
                    <span className="text-[13px] text-stone-500 font-medium">
                        {userName} · {userEmail}
                    </span>
                    <GameButton
                        variant="ghost"
                        size="sm"
                        onClick={handleLogout}
                    >
                        로그아웃
                    </GameButton>
                </div>
            </div>

            <div className="relative flex-1 flex items-center justify-center p-8">
                <div className="w-full max-w-[720px]">
                    <div
                        className="bg-white border-2 border-stone-800 rounded-xl overflow-hidden"
                        style={{ boxShadow: "0 8px 0 0 #1c1917" }}
                    >
                        <div className="h-9 bg-amber-400 border-b-2 border-stone-800 grid place-items-center relative">
                            <div className="text-[11px] font-extrabold text-amber-950 tracking-widest font-mono-auth">
                                ★ GUARDIAN&apos;S GATE · 관문 ★
                            </div>
                            <div className="absolute right-3 top-1/2 -translate-y-1/2 flex gap-1.5">
                                <span className="w-2.5 h-2.5 bg-amber-700 border border-amber-900" />
                                <span className="w-2.5 h-2.5 bg-amber-700 border border-amber-900" />
                            </div>
                        </div>

                        <div className="p-10 text-center">
                            <div className="flex justify-center mb-5">
                                <div className="relative p-4 bg-amber-50 border-2 border-amber-300 rounded-lg auth-swing">
                                    <Hourglass scale={5} />
                                    <div
                                        className="absolute left-1/2 -translate-x-1/2 w-[6px] h-[6px] bg-amber-600 auth-sandfall"
                                        style={{
                                            top: `${50 + sandFrame * 3}%`,
                                        }}
                                    />
                                </div>
                            </div>

                            <h1 className="text-[28px] font-black tracking-tight leading-[1.15] text-stone-900">
                                관문 앞에서 대기 중…
                            </h1>
                            <p className="text-[14px] text-stone-500 mt-3 leading-relaxed max-w-[480px] mx-auto">
                                길드장 주먹펴고 일어서가 신청서를 살펴보고
                                소속 팀을 정하고 있어요. 승인되면{" "}
                                <b className="text-amber-700">
                                    이 화면이 자동으로 넘어가요
                                </b>
                                . 창을 닫았다가 나중에 다시 로그인해도
                                괜찮아요.
                            </p>

                            {requestedTeam !== undefined && (
                                <div className={`mt-6 rounded-lg border-2 px-4 py-3 text-left text-[13px] leading-relaxed ${requestedTeam ? "border-emerald-300 bg-emerald-50 text-emerald-900" : "border-amber-300 bg-amber-50 text-amber-900"}`}>
                                    {requestedTeam ? (
                                        <>
                                            <b>{requestedTeam.name}</b> 팀에 가입을 요청했어요. 그 팀 관리자가 승인하면 들어갈 수 있어요.
                                        </>
                                    ) : (
                                        <>
                                            <b>가입할 팀이 아직 정해지지 않았어요.</b> 팀 관리자에게 팀 가입 링크를 받아 열어 주세요.
                                        </>
                                    )}
                                    {joinError && <span className="mt-1 block text-[12px] text-red-700">{joinError}</span>}
                                </div>
                            )}

                            <div className="mt-8 grid grid-cols-[1fr_24px_1fr_24px_1fr] items-center">
                                {[
                                    {
                                        label: "신청서 제출",
                                        sub: "✓ 완료",
                                        state: "done" as const,
                                        emoji: "📜",
                                    },
                                    {
                                        label: "길드장 검토 중",
                                        sub: "⏳ 자동으로 확인 중",
                                        state: "now" as const,
                                        emoji: "🔍",
                                    },
                                    {
                                        label: "워크스페이스 입장",
                                        sub: "곧 만나요",
                                        state: "todo" as const,
                                        emoji: "🏰",
                                    },
                                ].map((s, i) => (
                                    <PendingStep
                                        key={s.label}
                                        step={s}
                                        connectorIndex={i}
                                    />
                                ))}
                            </div>

                            {/*
                              승인 담당은 게임 속 길드장 NPC(퀘스트 펫과 같은 캐릭터)로 보여준다.
                              실제 승인·팀 배정은 관리자가 하므로 실존 인물의 이름·연락처는 적지 않는다
                            */}
                            <div className="mt-8 p-4 rounded-lg bg-stone-50 border-2 border-stone-200 flex items-center gap-3 text-left">
                                <div className="shrink-0 rounded-md bg-amber-50 border-2 border-amber-300 p-1">
                                    <Image src="/npc.webp" alt="" width={44} height={44} className="size-11 object-contain" />
                                </div>
                                <div className="flex-1">
                                    <div className="text-[10px] text-stone-400 font-mono-auth font-extrabold tracking-widest">
                                        승인 담당 길드장
                                    </div>
                                    <div className="text-[14px] font-extrabold mt-0.5 flex items-center gap-1.5">
                                        주먹펴고 일어서
                                        <Chip tone="amber" icon="🛡️">
                                            관문지기
                                        </Chip>
                                    </div>
                                    <div className="text-[12px] text-stone-500 mt-1 leading-relaxed">
                                        &ldquo;신청서는 잘 받았다. 승인하면 네가 갈 팀으로 바로
                                        안내하겠다.&rdquo;
                                        <span className="block text-[11px] text-stone-400 mt-0.5">
                                            이 화면은 15초마다 승인 여부를 확인해요.
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                </div>
            </div>
        </div>
    );
}

function PendingStep({
    step,
    connectorIndex,
}: {
    step: {
        label: string;
        sub: string;
        state: "done" | "now" | "todo";
        emoji: string;
    };
    connectorIndex: number;
}) {
    const boxShadow =
        step.state === "todo"
            ? "none"
            : `0 3px 0 0 ${step.state === "done" ? "#047857" : "#b45309"}`;
    return (
        <>
            <div
                className={`flex flex-col items-center gap-2 py-3 rounded-lg border-2 transition-all ${step.state === "now" ? "bg-amber-50 border-amber-400 shadow-[0_0_0_3px_rgba(245,158,11,0.18)]" : "border-transparent"}`}
            >
                <div
                    className={`w-12 h-12 rounded-md grid place-items-center font-black text-[18px] border-2 ${step.state === "done" ? "bg-emerald-400 border-emerald-700 text-emerald-950" : step.state === "now" ? "bg-amber-400 border-amber-700 text-amber-950" : "bg-stone-100 border-stone-300 text-stone-400"}`}
                    style={{ boxShadow }}
                >
                    {step.state === "done" ? "✓" : step.emoji}
                </div>
                <div>
                    <div
                        className={`text-[13px] font-extrabold ${step.state === "todo" ? "text-stone-400" : "text-stone-900"}`}
                    >
                        {step.label}
                    </div>
                    <div className="text-[11px] text-stone-500 font-mono-auth font-bold mt-0.5">
                        {step.sub}
                    </div>
                </div>
            </div>
            {connectorIndex < 2 && (
                <div className="grid grid-cols-3 gap-1">
                    {[0, 1, 2].map((k) => (
                        <div
                            key={k}
                            className="h-1.5 rounded-sm"
                            style={{
                                background:
                                    connectorIndex === 0
                                        ? k === 2
                                            ? "#f59e0b"
                                            : "#10b981"
                                        : "#d6d3d1",
                            }}
                        />
                    ))}
                </div>
            )}
        </>
    );
}
