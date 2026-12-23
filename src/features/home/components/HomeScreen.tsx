"use client";

import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { ArcadeBanner, ArcadeButton, ArcadeConfirm, ArcadePanel, ArcadeStatusBar, ArcadeTeamPrompt, ArcadeToast } from "@/components/arcade";
import { SHELL_COPY } from "@/features/shell/content/shellNav";
import type { Task } from "@/shared/types";
import { HOME_COPY, HOME_LINKS, seasonBannerText } from "../content/homeCopy";
import type { HomeController } from "../model/homePort";
import { AchievementsPanel } from "./sections/AchievementsPanel";
import { ActivityPanel } from "./sections/ActivityPanel";
import { CharacterPanel } from "./sections/CharacterPanel";
import { GuestPanels } from "./sections/GuestPanels";
import { MissionsPanel } from "./sections/MissionsPanel";
import { MyTasksPanel } from "./sections/MyTasksPanel";

// 이벤트가 있을 때만 뜨는 연출 — 첫 로드 번들에서 뺀다 (개편 랭크업 화면으로 교체 예정)
const LevelUpOverlay = dynamic(() => import("@/components/LevelUpOverlay"), { ssr: false });
const MvpOverlay = dynamic(() => import("@/components/MvpOverlay"), { ssr: false });
const ExpPopup = dynamic(() => import("@/components/ExpPopup"), { ssr: false });

/**
 * 홈 화면 — HomeController 계약만 받아 그린다 (실제 연결·견본 연결 공통).
 * 수정 창은 renderTaskEditor 로 받는다: 실제 화면은 기존 TaskEditModal, 견본은 없음(다음 PR 에서 새 수정 창).
 */
export function HomeScreen({
    controller,
    renderTaskEditor,
}: {
    controller: HomeController;
    renderTaskEditor?: (task: Task, controller: HomeController) => ReactNode;
}) {
    const { status, view, actions, celebration } = controller;
    const teamName = controller.team.teams.find((t) => t.id === controller.team.currentTeamId)?.name ?? view?.teamName ?? "";

    return (
        <div className="arc-root arc-home">
            <main className="arc-home-main">
                {status === "ready" && view?.character?.state === "ready" && (
                    // 좁은 화면 위쪽 상태 바 — 같은 값이 아래 캐릭터 카드에 있어 화면 읽기에서는 건너뛴다
                    <ArcadeStatusBar
                        hidden
                        level={SHELL_COPY.level(view.character.value.level)}
                        exp={SHELL_COPY.exp(view.character.value.progress)}
                        progress={view.character.value.progress}
                        items={[
                            { key: "streak", text: `${SHELL_COPY.streak.icon}${view.character.value.streak}` },
                            ...(view.missions?.state === "ready"
                                ? [{ key: "missions", text: `${SHELL_COPY.missions.icon}${view.missions.items.length}` }]
                                : []),
                        ]}
                    />
                )}
                {/* 팀 제목은 조회가 실패해도 남겨 다른 팀으로 옮길 수 있게 한다 */}
                <div className="arc-home-top">
                    <ArcadeTeamPrompt
                        teams={controller.team.teams}
                        currentTeamId={controller.team.currentTeamId}
                        teamName={teamName}
                        screen={HOME_COPY.screenName}
                        onSwitch={actions.switchTeam}
                        switching={controller.team.switching}
                        error={controller.team.error}
                        switchLabel={HOME_COPY.teamSwitch}
                    />
                    {status === "ready" && view?.season && <SeasonBannerLink banner={view.season} />}
                </div>
                {status === "loading" && <p className="arc-home-loading">{HOME_COPY.loading}</p>}
                {status === "error" && (
                    <ArcadePanel title={HOME_COPY.error.title} icon={HOME_COPY.icons.error}>
                        <ArcadeButton onClick={actions.retry} disabled={controller.retrying}>
                            {controller.retrying ? HOME_COPY.error.retrying : HOME_COPY.error.retry}
                        </ArcadeButton>
                    </ArcadePanel>
                )}
                {status === "ready" && view && (
                    <>
                        {view.mode === "guest" ? (
                            <GuestPanels memberName={view.memberName} guest={view.guest} />
                        ) : (
                            <div className="arc-home-grid">
                                {(view.character || view.achievements) && (
                                    <div className="arc-home-column">
                                        {view.character && (
                                            <CharacterPanel
                                                character={view.character}
                                                canAttend={view.canAttend}
                                                attending={controller.attending}
                                                onAttend={actions.attend}
                                            />
                                        )}
                                        {view.achievements && <AchievementsPanel achievements={view.achievements} />}
                                    </div>
                                )}
                                {(view.missions || view.activity) && (
                                    <div className="arc-home-column">
                                        {view.missions && <MissionsPanel missions={view.missions} onComplete={actions.completeMission} onRetry={actions.retryMissions} />}
                                        {view.activity && <ActivityPanel activity={view.activity} />}
                                    </div>
                                )}
                                {view.myTasks && (
                                    <div className="arc-home-column">
                                        <MyTasksPanel
                                            items={view.myTasks.items}
                                            readOnly={view.myTasks.readOnly}
                                            onOpen={actions.openTaskEditor}
                                            onStatus={actions.changeTaskStatus}
                                        />
                                    </div>
                                )}
                            </div>
                        )}
                    </>
                )}
            </main>

            {controller.editingTask && renderTaskEditor?.(controller.editingTask, controller)}

            <ArcadeConfirm
                open={controller.confirm !== null}
                title={controller.confirm?.title ?? ""}
                body={<span className="arc-home-prewrap">{controller.confirm?.body}</span>}
                confirmLabel={controller.confirm?.confirmLabel ?? HOME_COPY.confirm.ok}
                onConfirm={() => actions.resolveConfirm(true)}
                onCancel={() => actions.resolveConfirm(false)}
            />

            {celebration.levelUp && (
                <LevelUpOverlay show level={celebration.levelUp.level} levelName={celebration.levelUp.rank} onClose={actions.dismissLevelUp} />
            )}
            {celebration.mvp && (
                <MvpOverlay
                    show
                    mvpName={celebration.mvp.name}
                    weekExp={celebration.mvp.weekExp}
                    taskCount={celebration.mvp.taskCount}
                    onClose={actions.dismissMvp}
                />
            )}
            {celebration.expGains.map((gain) => (
                <ExpPopup key={gain.id} amount={gain.amount} x={gain.at.x} y={gain.at.y} type={gain.kind} onDone={() => actions.expGainDone(gain.id)} />
            ))}

            <ArcadeToast message={controller.toast} onClose={actions.dismissToast} />
        </div>
    );
}

function SeasonBannerLink({ banner }: { banner: NonNullable<HomeController["view"]>["season"] & object }) {
    const text = seasonBannerText(banner);
    return (
        <ArcadeBanner href={HOME_LINKS.hallOfFame} icon={text.icon} kicker={banner.subLabel ?? undefined} title={text.title} badge={text.badge} sub={text.sub} bob />
    );
}
