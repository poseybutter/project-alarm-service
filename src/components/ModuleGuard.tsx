"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "./AuthProvider";
import type { ModuleKey } from "@/features/team-context/types";

interface ModuleGuardProps {
    module: ModuleKey;
    children: React.ReactNode;
}

/**
 * 꺼진 모듈 화면은 영역 자체가 없는 것처럼 다룬다 — 안내 없이 홈으로 보낸다 (뒤로 가기로 돌아오지 않게 replace).
 * 메뉴·탭은 이미 숨기므로 여기 오는 건 주소 직접 입력·예전 링크·해당 화면에서 팀 전환뿐이다.
 * 앱 마스터(db/V89)는 modules 에 모든 모듈이 들어 있어 통과한다.
 */
export default function ModuleGuard({ module, children }: ModuleGuardProps) {
    const { loading, modules } = useAuth();
    const router = useRouter();
    const blocked = !loading && !modules.has(module);

    useEffect(() => {
        if (blocked) router.replace("/home");
    }, [blocked, router]);

    if (loading || blocked) return null;

    return <>{children}</>;
}
