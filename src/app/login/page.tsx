"use client";

import { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { signInWithGoogle } from "@/infrastructure/supabase/auth";
import { isValidJoinTeamId, rememberJoinTeam } from "@/shared/utils/joinTeamLink";
import { LoginScreen } from "@/features/identity/components/LoginScreen";
import { resolveLoginError } from "@/features/identity/loginErrors";

function LoginContent() {
    const searchParams = useSearchParams();
    // 팀 가입 링크(/login?team=<id>) — 로그인 뒤 대기 화면이 이 팀으로 가입을 요청한다
    const joinTeamId = searchParams.get("team");
    useEffect(() => {
        rememberJoinTeam(joinTeamId);
    }, [joinTeamId]);

    return (
        <LoginScreen
            errorMessage={resolveLoginError(searchParams)}
            hasJoinLink={isValidJoinTeamId(joinTeamId)}
            onLogin={() => {
                void signInWithGoogle();
            }}
        />
    );
}

export default function LoginPage() {
    return (
        <Suspense fallback={null}>
            <LoginContent />
        </Suspense>
    );
}
