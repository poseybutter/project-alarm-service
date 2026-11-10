import AuthGuard from "@/components/AuthGuard";
import QuestWindowPage from "@/features/quests/components/QuestWindowPage";

// 라우트는 조립만 담당 — 도메인 구현은 features/quests
export default function Page() {
    return (
        <AuthGuard>
            <QuestWindowPage />
        </AuthGuard>
    );
}
