import { ArcadePanel } from "@/components/arcade";
import { HOME_COPY } from "../../content/homeCopy";
import type { GuestModel } from "../../model/homeViewModel";

const COPY = HOME_COPY.guest;

/** 게스트 화면 — 안내 + (업무 모듈이 켜진 팀이면) 팀원별 현황·마감 임박 업무 */
export function GuestPanels({ memberName, guest }: { memberName: string; guest: GuestModel | null }) {
    return (
        <div className="arc-home-column">
            <ArcadePanel title={memberName} icon={HOME_COPY.icons.guest} meta={<span className="arc-home-badge">{COPY.badge}</span>}>
                <p className="arc-home-note">{COPY.intro}</p>
            </ArcadePanel>
            {guest && (
                <>
                    <ArcadePanel title={COPY.membersTitle} icon={HOME_COPY.icons.members}>
                        <ul className="arc-home-list">
                            {guest.members.map((m) => (
                                <li key={m.name}>
                                    <span className="arc-home-face" aria-hidden="true">
                                        {m.name.charAt(0)}
                                    </span>
                                    <span className="arc-home-list-main">
                                        {m.name}
                                        {m.starred && (
                                            <span role="img" aria-label={COPY.starred} title={COPY.starred}>
                                                {" "}
                                                {HOME_COPY.icons.starred}
                                            </span>
                                        )}
                                    </span>
                                    <span className="arc-home-task-muted">{COPY.memberCounts(m.doing, m.done)}</span>
                                </li>
                            ))}
                        </ul>
                    </ArcadePanel>
                    <ArcadePanel title={COPY.urgentTitle} icon={HOME_COPY.icons.urgent} meta={HOME_COPY.tasks.count(guest.urgent.length)}>
                        {guest.urgent.length === 0 ? (
                            <p className="arc-home-empty">{COPY.urgentEmpty}</p>
                        ) : (
                            <ul className="arc-home-list">
                                {guest.urgent.map((t) => (
                                    <li key={t.id}>
                                        <span className="arc-home-face" aria-hidden="true">
                                            {t.member.charAt(0)}
                                        </span>
                                        <span className="arc-home-list-main">
                                            {t.title}
                                            <span className="arc-home-task-muted"> · {t.member}</span>
                                        </span>
                                        <span className="arc-home-task-due" data-alert>
                                            {t.dday}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </ArcadePanel>
                </>
            )}
        </div>
    );
}
