import type { MouseEvent } from "react";
import { ArcadeMeter, ArcadePanel, ArcadeStat } from "@/components/arcade";
import { HOME_COPY } from "../../content/homeCopy";
import type { HomeViewModel } from "../../model/homeViewModel";
import type { ScreenPoint } from "@/features/feedback/model/screenFeedback";

const COPY = HOME_COPY.character;

/** 내 캐릭터 — 랭크·EXP·이번 달 EXP·연속 출석, 출석 체크 */
export function CharacterPanel({
    character,
    canAttend,
    attending,
    onAttend,
}: {
    character: NonNullable<HomeViewModel["character"]>;
    canAttend: boolean;
    attending: boolean;
    onAttend: (at: ScreenPoint) => void;
}) {
    if (character.state === "notConfigured") {
        return (
            <ArcadePanel title={COPY.title} icon={HOME_COPY.icons.character}>
                <p className="arc-home-note">{COPY.notConfigured}</p>
            </ArcadePanel>
        );
    }
    const c = character.value;
    const attendButton = canAttend && (
        <button
            type="button"
            className="arc-home-attend"
            data-done={c.attended || undefined}
            disabled={c.attended || attending}
            aria-label={c.attended ? COPY.attendedAria : undefined}
            onClick={(event: MouseEvent) => onAttend({ x: event.clientX, y: event.clientY })}
        >
            {c.attended ? (
                COPY.attended
            ) : attending ? (
                COPY.attending
            ) : (
                <>
                    <span aria-hidden="true">{HOME_COPY.icons.sun} </span>
                    {COPY.attend}
                </>
            )}
        </button>
    );
    return (
        <ArcadePanel title={COPY.title} icon={HOME_COPY.icons.character} actions={attendButton} bodyClassName="arc-home-character">
            <div className="arc-home-stage">
                <span aria-hidden="true" className="arc-home-star" />
                <span aria-hidden="true" className="arc-home-star" data-late />
                <div aria-hidden="true" className="arc-home-ground" />
                {c.avatarUrl ? (
                    // 사진이 있으면 사진 (설계 결정 D10 얼굴 규칙) — 외부 주소라 next/image 대신 img
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={c.avatarUrl} alt="" className="arc-home-hero arc-home-photo" />
                ) : (
                    <span aria-hidden="true" className="arc-home-hero">
                        {HOME_COPY.icons.hero}
                    </span>
                )}
                <span aria-hidden="true" className="arc-home-prop">
                    {HOME_COPY.icons.stageProp}
                </span>
                <span className="arc-home-nameplate">
                    <span className="arc-home-level">{COPY.levelBadge(c.level)}</span>
                    {c.name}
                </span>
            </div>
            <div className="arc-home-character-body">
                <span className="arc-home-rank">
                    <span aria-hidden="true">{HOME_COPY.icons.rank} </span>
                    {c.rank}
                </span>
                <div className="arc-home-exp">
                    <div className="arc-home-exp-row">
                        <span>{COPY.exp(c.exp)}</span>
                        <span>{COPY.toNext(c.expToNext)}</span>
                    </div>
                    <ArcadeMeter value={c.progress} label={COPY.progressLabel(c.rank, c.progress)} />
                </div>
                <div className="arc-stats">
                    <ArcadeStat value={c.monthExp.toLocaleString()} label={COPY.monthExp} />
                    <ArcadeStat value={c.streak} label={COPY.streak} />
                </div>
            </div>
        </ArcadePanel>
    );
}
