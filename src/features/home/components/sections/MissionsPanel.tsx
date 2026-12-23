import type { MouseEvent } from "react";
import { ArcadePanel } from "@/components/arcade";
import { HOME_COPY } from "../../content/homeCopy";
import type { MissionModel } from "../../model/homeViewModel";
import type { ScreenPoint } from "../../model/homePort";

const COPY = HOME_COPY.missions;

/** 일일 미션 — 내 미완료 퀘스트. [ ] 를 누르면 완료하고 EXP 를 받는다 (완료한 미션은 목록에서 빠진다) */
export function MissionsPanel({ missions, onComplete }: { missions: MissionModel; onComplete: (questId: number, at: ScreenPoint) => void }) {
    return (
        <ArcadePanel title={COPY.title} icon={HOME_COPY.icons.missions} meta={COPY.remaining(missions.items.length)}>
            {missions.items.length === 0 ? (
                <p className="arc-home-empty">{COPY.empty}</p>
            ) : (
                <ul className="arc-home-missions">
                    {missions.items.map((mission) => (
                        <li key={mission.id} className="arc-home-mission">
                            <button
                                type="button"
                                className="arc-home-mission-check"
                                disabled={missions.readOnly}
                                aria-label={COPY.completeAria(mission.title)}
                                onClick={(event: MouseEvent) => onComplete(mission.id, { x: event.clientX, y: event.clientY })}
                            >
                                {COPY.todo}
                            </button>
                            <div className="arc-home-mission-text">
                                <span>{mission.title}</span>
                                {(mission.project || mission.due) && (
                                    <span className="arc-home-task-muted">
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
