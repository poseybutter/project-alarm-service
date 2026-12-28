import type { MouseEvent } from "react";
import { ArcadeButton, ArcadePanel } from "@/components/arcade";
import { HOME_COPY } from "../../content/homeCopy";
import type { MissionModel } from "../../model/homeViewModel";
import type { ScreenPoint } from "@/features/feedback/model/screenFeedback";

const COPY = HOME_COPY.missions;

/** 일일 미션 — 내 미완료 퀘스트. [ ] 를 누르면 완료하고 EXP 를 받는다 (완료한 미션은 목록에서 빠진다) */
export function MissionsPanel({
    missions,
    onComplete,
    onRetry,
}: {
    missions: MissionModel;
    onComplete: (questId: number, at: ScreenPoint) => void;
    onRetry: () => void;
}) {
    const ready = missions.state === "ready";
    return (
        <ArcadePanel
            title={COPY.title}
            icon={HOME_COPY.icons.missions}
            meta={ready ? (missions.busy ? COPY.busy : COPY.remaining(missions.items.length)) : undefined}
        >
            {missions.state === "loading" ? (
                <p className="arc-home-empty">{COPY.loading}</p>
            ) : missions.state === "error" ? (
                <div className="arc-home-empty">
                    <p className="arc-home-note">{COPY.error}</p>
                    <ArcadeButton onClick={onRetry}>{COPY.retry}</ArcadeButton>
                </div>
            ) : missions.items.length === 0 ? (
                <p className="arc-home-empty">{COPY.empty}</p>
            ) : (
                <ul className="arc-home-missions">
                    {missions.items.map((mission) => (
                        <li key={mission.id} className="arc-home-mission">
                            <button
                                type="button"
                                className="arc-home-mission-check"
                                disabled={missions.readOnly || missions.busy}
                                aria-label={COPY.completeAria(mission.title)}
                                onClick={(event: MouseEvent) => onComplete(mission.id, { x: event.clientX, y: event.clientY })}
                            >
                                {COPY.todo}
                            </button>
                            <div className="arc-home-mission-text">
                                <span>{mission.title}</span>
                                {(mission.project || mission.due) && (
                                    <span className="arc-task-muted">
                                        {[mission.project, mission.due && COPY.due(mission.due)].filter(Boolean).join(" · ")}
                                    </span>
                                )}
                            </div>
                            <span className="arc-home-mission-reward">{COPY.reward(mission.reward)}</span>
                        </li>
                    ))}
                </ul>
            )}
        </ArcadePanel>
    );
}
