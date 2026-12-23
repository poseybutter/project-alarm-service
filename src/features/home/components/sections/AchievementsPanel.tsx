import { ArcadePanel } from "@/components/arcade";
import { HOME_COPY } from "../../content/homeCopy";
import type { AchievementModel } from "../../model/homeViewModel";

const COPY = HOME_COPY.achievements;

/** 업적 — 달성한 것은 노란 칸, 못 한 것은 흐리게. 화면 읽기는 이름 뒤에 달성 여부·조건을 읽는다 */
export function AchievementsPanel({ achievements }: { achievements: AchievementModel }) {
    return (
        <ArcadePanel title={COPY.title} icon={HOME_COPY.icons.achievements} meta={COPY.count(achievements.earned, achievements.total)}>
            <ul className="arc-home-badges">
                {achievements.items.map((item) => (
                    <li
                        key={item.id}
                        className="arc-home-achievement"
                        data-earned={item.earned || undefined}
                        title={item.desc}
                    >
                        <span aria-hidden="true" className="arc-home-achievement-icon">
                            {item.icon}
                        </span>
                        <span className="arc-home-achievement-name">{item.name}</span>
                        <span className="arc-sr">{item.earned ? COPY.earned(item.desc) : COPY.locked(item.desc)}</span>
                    </li>
                ))}
            </ul>
        </ArcadePanel>
    );
}
