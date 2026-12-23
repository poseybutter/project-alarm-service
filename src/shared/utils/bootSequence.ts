/**
 * 부팅 연출 엔진 — 선언한 타임라인과 경과 시간(ms)으로 단계별 화면 상태를 계산하는 순수 함수.
 * 타이머·DOM 을 모르므로 시간만 넣어 테스트한다. 시간 공급은 useBootSequence 가 맡는다.
 *
 * 단계 종류
 * - 나타나기: `at` 이 지나면 보인다 (text 없음)
 * - 타이핑: `at` 부터 `interval` 마다 `advance` 규칙으로 글자를 늘린다
 */

/** 현재 위치에서 다음 위치를 고르는 타이핑 규칙 */
export type TypingAdvance = (text: string, pos: number) => number;

export type BootStepDef = {
    id: string;
    /** 시작 시각 (ms, 연출 시작 기준) */
    at: number;
    typing?: {
        text: string;
        /** 한 걸음 간격 (ms) */
        interval: number;
        advance?: TypingAdvance;
    };
};

export type BootTimelineDef = {
    steps: readonly BootStepDef[];
    /** 모든 단계가 끝난 뒤에도 이 시각까지는 연출 중으로 본다 (대기 애니메이션 시작 시점 등) */
    holdUntil?: number;
};

export type BootStepState = {
    shown: boolean;
    /** 타이핑 단계에서 지금까지 보인 글자 수. 나타나기 단계는 0 */
    chars: number;
    /** 타이핑 중인지 (커서 표시용) */
    typing: boolean;
};

export type BootState = {
    steps: Record<string, BootStepState>;
    done: boolean;
};

type CompiledStep = {
    id: string;
    at: number;
    interval: number;
    /** positions[k] = k 걸음 뒤 위치. 타이핑이 없으면 null */
    positions: number[] | null;
};

export type CompiledTimeline = {
    steps: readonly CompiledStep[];
    endAt: number;
};

/** 한 글자씩 */
export const advanceByChar: TypingAdvance = (text, pos) => Math.min(pos + 1, text.length);

/** 공백은 바로 넘기고 글자 `count` 개씩, 줄바꿈에서는 한 박자 쉰다 (아스키 로고용) */
export function advanceByLetters(count: number): TypingAdvance {
    return (text, pos) => {
        let next = pos;
        let letters = 0;
        while (next < text.length) {
            const ch = text[next];
            next++;
            if (ch === "\n") break;
            if (ch !== " " && ++letters >= count) break;
        }
        return next;
    };
}

function typingPositions(text: string, advance: TypingAdvance): number[] {
    const positions = [0];
    let pos = 0;
    while (pos < text.length) {
        const next = advance(text, pos);
        // 규칙이 멈추면 끝으로 보낸다 (무한 반복 방지)
        pos = next > pos ? Math.min(next, text.length) : text.length;
        positions.push(pos);
    }
    return positions;
}

/** 타임라인을 한 번 펼쳐 둔다 — 매 프레임 계산은 조회만 한다 */
export function compileTimeline(def: BootTimelineDef): CompiledTimeline {
    const steps = def.steps.map<CompiledStep>((step) => ({
        id: step.id,
        at: step.at,
        interval: step.typing?.interval ?? 0,
        positions: step.typing ? typingPositions(step.typing.text, step.typing.advance ?? advanceByChar) : null,
    }));
    const endAt = steps.reduce(
        (end, step) => Math.max(end, step.at + (step.positions ? (step.positions.length - 1) * step.interval : 0)),
        def.holdUntil ?? 0,
    );
    return { steps, endAt };
}

/** 경과 시간의 화면 상태. elapsed 가 Infinity 면 모두 끝난 상태 */
export function bootStateAt(timeline: CompiledTimeline, elapsed: number): BootState {
    const steps: Record<string, BootStepState> = {};
    for (const step of timeline.steps) {
        const shown = elapsed >= step.at;
        if (!step.positions) {
            steps[step.id] = { shown, chars: 0, typing: false };
            continue;
        }
        const last = step.positions.length - 1;
        const taken = shown && step.interval > 0 ? Math.floor((elapsed - step.at) / step.interval) : shown ? last : 0;
        const index = Math.min(Math.max(taken, 0), last);
        steps[step.id] = { shown, chars: step.positions[index], typing: shown && index < last };
    }
    return { steps, done: elapsed >= timeline.endAt };
}

/** 상태가 바뀌었는지 비교할 짧은 열쇠 — 프레임마다 다시 그리지 않으려고 쓴다 */
export function bootStateKey(state: BootState): string {
    let key = state.done ? "1" : "0";
    for (const id in state.steps) {
        const s = state.steps[id];
        key += `|${s.shown ? 1 : 0}.${s.chars}`;
    }
    return key;
}
