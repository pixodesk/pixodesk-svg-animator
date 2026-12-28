/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// react-native-reanimated for a test: the values and animations `SvgAnimator.tsx` uses, on the test's fake clock. What a
// phone does and a simpler stand-in would hide (read in Reanimated 4.1's `mutables.ts`, `valueSetter.ts`, `timing.ts`):
//
//   - a write from JavaScript waits for the UI thread — a read right after it still gives the old value
//   - an animation begins where the value stands THEN, not where it stood when it was asked for
//   - a new timing to the same target, set over a running one, goes on with the old one's start
//   - a timing to where the value already stands ends at once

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

// ── the two threads ──

let onUi = false;
const waiting: Array<() => void> = [];
const runUi = (job: () => void): void => {
    const was = onUi;
    onUi = true;
    try { job(); } finally { onUi = was; }
};
/** On the UI thread — at once when already there, else after the JavaScript that runs now. */
function toUi(job: () => void): void {
    if (onUi) { job(); return; }
    waiting.push(job);
    if (waiting.length === 1) setTimeout(() => runUi(() => { for (const next of waiting.splice(0)) next(); }), 0);
}

export const runOnUI = <A extends Array<unknown>>(worklet: (...args: A) => void) => (...args: A): void => toUi(() => worklet(...args));
export const runOnJS = <A extends Array<unknown>>(fn: (...args: A) => void) => (...args: A): void => { setTimeout(() => fn(...args), 0); };

// ── the values ──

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

    set value(next: number | Animation) { toUi(() => this.put(next)); }

    private put(next: number | Animation): void {
        const before = this.running;
        this.stop();
        if (typeof next === 'number') { this.held = next; return; }
        const isTiming = (a: Animation): boolean => a.passes === 1 && !a.waitMs;
        if (isTiming(next) && this.held === next.to) { next.onEnd?.(true); return; }
        const goesOn = before && isTiming(before.animation) && isTiming(next) && before.animation.to === next.to ? before : undefined;
        this.running = { animation: next, from: goesOn?.from ?? this.held, startedAt: goesOn?.startedAt ?? Date.now() };
        if (next.passes < 0) return;
        const left = this.running.startedAt + next.waitMs + next.durationMs * next.passes - Date.now();
        // a timer holds 2^31 ms at most — an animation as long as that never ends here
        if (left < 2 ** 31) this.running.timer = setTimeout(() => runUi(() => { this.stop(); next.onEnd?.(true); }), left);
    }

    /** Stays where it is. */
    stop(): void {
        this.held = this.value;
        clearTimeout(this.running?.timer);
        this.running = null;
    }
}

/** Every shared value made since the last {@link reset}. */
export const sharedValues: Array<SharedValueStandIn> = [];
/** Every derived one. */
export const derivedValues: Array<{ readonly value: number }> = [];

/** A new page: no value, nothing waiting. */
export function reset(): void {
    for (const list of [waiting, sharedValues, derivedValues]) list.length = 0;
}

export function useSharedValue(initial: number): SharedValueStandIn {
    const ref = useRef<SharedValueStandIn | null>(null);
    if (!ref.current) {
        ref.current = new SharedValueStandIn(initial);
        sharedValues.push(ref.current);
    }
    return ref.current;
}

export function useDerivedValue(updater: () => number): { readonly value: number } {
    const latest = useRef(updater);
    latest.current = updater;
    const ref = useRef<{ readonly value: number } | null>(null);
    if (!ref.current) {
        ref.current = { get value() { return latest.current(); } };
        derivedValues.push(ref.current);
    }
    return ref.current;
}

export const cancelAnimation = (value: SharedValueStandIn): void => toUi(() => value.stop());
export const withTiming = (to: number, { duration }: { duration: number }, onEnd?: OnEnd): Animation =>
    ({ waitMs: 0, durationMs: duration, to, passes: 1, alternates: false, onEnd });
export const withRepeat = (animation: Animation, passes: number, alternates: boolean, onEnd?: OnEnd): Animation =>
    ({ ...animation, passes, alternates, onEnd });
export const withDelay = (waitMs: number, animation: Animation): Animation => ({ ...animation, waitMs });
export const Easing = { linear: undefined };
export const ReduceMotion = { Never: 'never' };
/** The updater as it is, for the drawing stand-in to read whenever it is looked at. */
export const useAnimatedProps = (updater: () => Record<string, unknown>): { read(): Record<string, unknown> } => ({ read: updater });
export const useAnimatedReaction = (): void => {};
export default { createAnimatedComponent: <T>(component: T): T => component };
