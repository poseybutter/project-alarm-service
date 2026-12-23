import { HOME_COPY } from "../../content/homeCopy";
import type { CharacterModel } from "../../model/homeViewModel";

const COPY = HOME_COPY.status;

/**
 * 모바일 위쪽 상태 바 — 레벨·EXP 진행률·연속 출석. 좁은 화면에서만 보인다 (CSS).
 * 같은 값이 아래 캐릭터 카드에 있으므로 화면 읽기에서는 건너뛴다.
 */
export function StatusStrip({ character }: { character: CharacterModel }) {
    return (
        <div className="arc-home-status" aria-hidden="true">
            <span className="arc-home-status-level">{COPY.level(character.level)}</span>
            <div className="arc-home-status-exp">
                <span>{COPY.exp(character.progress)}</span>
                <div className="arc-meter" data-size="sm">
                    <div className="arc-meter-fill" style={{ width: `${character.progress}%` }} />
                </div>
            </div>
            <span>
                {HOME_COPY.icons.streak}
                {character.streak}
            </span>
        </div>
    );
}
