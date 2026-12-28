/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// react-native-reanimated for a test: one shared value and the animations `SvgAnimator.tsx` gives it, on the test's fake
// clock. An animation runs from where the value stands, as Reanimated's do — a repeat begins each pass there again.

import { useRef } from 'react';

interface Animation {
    readonly waitMs: number;
    readonly durationMs: number;
    readonly to: number;
    /** Negative: for ever. */
    readonly passes: number;
    readonly alternates: boolean;
    readonly onEnd?: OnEnd;
}
type OnEnd = (finished?: boolean) => void;

export class SharedValueStandIn {
    private running: { animation: Animation; from: number; startedAt: number; timer?: ReturnType<typeof setTimeout> } | null = null;

    constructor(private held: number) {}

    get value(): number {
        if (!this.running) return this.held;
        const { animation, from, startedAt } = this.running;
        const t = Date.now() - startedAt - animation.waitMs;
        if (t <= 0) return from;
        const pass = Math.floor(t / Math.max(animation.durationMs, 1));
        const last = animation.passes - 1;
        const done = animation.passes > 0 && pass > last;
        const share = done ? 1 : t / Math.max(animation.durationMs, 1) - pass;
        const back = animation.alternates && (done ? last : pass) % 2 === 1;
        return from + (animation.to - from) * (back ? 1 - share : share);
    }

    set value(next: number | Animation) {
        this.stop();
        if (typeof next === 'number') { this.held = next; return; }
        this.running = { animation: next, from: this.held, startedAt: Date.now() };
        if (next.passes < 0) return;
        this.running.timer = setTimeout(() => { this.stop(); next.onEnd?.(true); }, next.waitMs + next.durationMs * next.passes);
    }

    /** Stays where it is. */
    stop(): void {
        this.held = this.value;
        clearTimeout(this.running?.timer);
        this.running = null;
    }
}

/** Every shared value made since the list was emptied — the player's playhead is the first. */
export const sharedValues: Array<SharedValueStandIn> = [];

export function useSharedValue(initial: number): SharedValueStandIn {
    const ref = useRef<SharedValueStandIn | null>(null);
    if (!ref.current) {
        ref.current = new SharedValueStandIn(initial);
        sharedValues.push(ref.current);
    }
    return ref.current;
}

export const cancelAnimation = (value: SharedValueStandIn): void => value.stop();
export const withTiming = (to: number, { duration }: { duration: number }, onEnd?: OnEnd): Animation =>
    ({ waitMs: 0, durationMs: duration, to, passes: 1, alternates: false, onEnd });
export const withRepeat = (animation: Animation, passes: number, alternates: boolean, onEnd?: OnEnd): Animation =>
    ({ ...animation, passes, alternates, onEnd });
export const withDelay = (waitMs: number, animation: Animation): Animation => ({ ...animation, waitMs });
export const runOnJS = <T>(fn: T): T => fn;
export const Easing = { linear: undefined };
export const useAnimatedProps = (): object => ({});
export const useAnimatedReaction = (): void => {};
export default { createAnimatedComponent: <T>(component: T): T => component };
