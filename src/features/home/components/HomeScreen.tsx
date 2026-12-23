"use client";

import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { ArcadeBanner, ArcadeButton, ArcadeConfirm, ArcadePanel, ArcadeToast } from "@/components/arcade";
import type { Task } from "@/shared/types";
import { HOME_COPY, HOME_LINKS, seasonBannerText } from "../content/homeCopy";
import type { HomeController } from "../model/homePort";
import { AchievementsPanel } from "./sections/AchievementsPanel";
import { ActivityPanel } from "./sections/ActivityPanel";
import { CharacterPanel } from "./sections/CharacterPanel";
import { GuestPanels } from "./sections/GuestPanels";
import { MissionsPanel } from "./sections/MissionsPanel";
import { MyTasksPanel } from "./sections/MyTasksPanel";
import { StatusStrip } from "./sections/StatusStrip";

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

    return (
        <div className="arc-root arc-home">
            <main className="arc-home-main">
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
                        {view.character?.state === "ready" && <StatusStrip character={view.character.value} />}
                        <div className="arc-home-top">
                            <h1 className="arc-home-title">
                                {HOME_COPY.title(view.teamName)}
                                <span className="arc-blink" aria-hidden="true">
                                    _
                                </span>
                            </h1>
                            {view.season && <SeasonBannerLink banner={view.season} />}
                        </div>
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
                                {view.missions && (
                                    <div className="arc-home-column">
                                        <MissionsPanel missions={view.missions} onComplete={actions.completeMission} />
                                    </div>
                                )}
                                {(view.myTasks || view.activity) && (
                                    <div className="arc-home-column">
                                        {view.myTasks && (
                                            <MyTasksPanel
                                                items={view.myTasks.items}
                                                readOnly={view.myTasks.readOnly}
                                                onOpen={actions.openTaskEditor}
                                                onStatus={actions.changeTaskStatus}
                                            />
                                        )}
                                        {view.activity && <ActivityPanel activity={view.activity} />}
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
