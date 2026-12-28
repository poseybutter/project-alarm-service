"use client";

import { ArcadeDockBadge, ArcadeDockButton } from "@/components/arcade";
import { SHELL_ACCOUNT, SHELL_COPY, SHELL_NAV } from "@/features/shell/content/shellNav";
import { ShellDockView } from "@/features/shell/components/ShellDockView";
import { buildShellStatus } from "@/features/shell/model/shellModel";
import { TaskEditor } from "@/features/tasks/components/editor/TaskEditor";
import { HomeScreen } from "../components/HomeScreen";
import { FIXTURE_PROJECTS } from "./homeFixture";
import { useHomeFixture } from "./useHomeFixture";

/**
 * 견본 데이터로 그린 홈 화면 (/dev/arcade/home) — 공통 틀 도크도 견본 값으로 함께 보여 준다.
 * 실제 화면은 레이아웃의 AppShell 이 로그인한 사용자에게만 도크를 붙인다.
 */
export function HomeFixtureScreen({ variant }: { variant: "member" | "guest" }) {
    const controller = useHomeFixture(variant);
    const character = controller.view?.character?.state === "ready" ? controller.view.character.value : null;
    const status = buildShellStatus({
        player: character ? { exp: character.exp, attend_streak: character.streak } : null,
        openQuests: controller.view?.missions?.items.length ?? null,
        gamification: Boolean(character),
    });
    return (
        <>
            <HomeScreen
                controller={controller}
                renderTaskEditor={(task, c) => (
                    <TaskEditor
                        task={task}
                        projects={{ state: "ready", list: FIXTURE_PROJECTS, retry: () => {} }}
                        onSubmit={async (form, projectId) => {
                            controller.fixture.saveTask(task.id, form, projectId);
                            c.actions.closeTaskEditor();
                            return { ok: true };
                        }}
                        onDelete={() => c.actions.deleteTask(task.id)}
                        onClose={c.actions.closeTaskEditor}
                    />
                )}
            />
            <ShellDockView
                navItems={SHELL_NAV}
                pathname="/home"
                status={status}
                notification={
                    <ArcadeDockButton icon={SHELL_COPY.notifications.icon} label={SHELL_COPY.notifications.label} badge={<ArcadeDockBadge count={3} />} />
                }
                account={<ArcadeDockButton icon={SHELL_ACCOUNT.trigger.icon} label={SHELL_ACCOUNT.trigger.label} />}
            />
        </>
    );
}
