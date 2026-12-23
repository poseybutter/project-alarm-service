"use client";

import { useEffect } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import AuthGuard from "@/components/AuthGuard";
import { useAuth } from "@/components/AuthProvider";
import { PageSpinner } from "@/components/Spinner";
import { useHomeController } from "../hooks/useHomeController";
import { HomeScreen } from "./HomeScreen";

// 수정 창은 열 때만 불러온다 (dnd-kit 등을 첫 로드에 싣지 않기 위함)
const TaskEditorDialog = dynamic(() => import("@/features/tasks/components/editor/TaskEditorDialog").then((m) => m.TaskEditorDialog), { ssr: false });

/** 홈 라우트 — 로그인·권한 처리와 실제 연결만. 화면은 HomeScreen (팀 이름·전환은 화면 제목, 메뉴는 공통 틀 도크) */
export default function HomePage() {
    const { member, loading, accessDenied } = useAuth();
    const router = useRouter();
    const controller = useHomeController();

    // 403(승인 대기·활성 팀 없음)은 로그인 화면이 아니라 대기 화면으로
    useEffect(() => {
        if (!loading && !member) router.push(accessDenied ? "/pending" : "/login");
    }, [accessDenied, loading, member, router]);

    if (loading) return <PageSpinner />;
    if (!member) return null;

    return (
        <AuthGuard>
            <HomeScreen
                controller={controller}
                renderTaskEditor={(task, c) => (
                    <TaskEditorDialog
                        task={task}
                        onClose={c.actions.closeTaskEditor}
                        onSaved={c.actions.taskSaved}
                        onDelete={() => c.actions.deleteTask(task.id)}
                    />
                )}
            />
        </AuthGuard>
    );
}
