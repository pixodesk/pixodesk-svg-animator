// @px-area control
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// ============================================================================
// THE TIMING OF A CHANGE A → B (2026-12-06, taken out of `PxFlowSwitch.ts`) — pure: the connector's `transition`, where A
// plays and B's pass in; when the window starts and what each side plays in it out. The switch calls these pieces, and so can
// an editor that draws a transition — one rule for both.
//
// | Piece | Says |
// |---|---|
// | `flowStartsOf` · `flowEndStartsOf` | when a change asked for (an event, the page) · set off at A's end starts — a frozen A is never cut short |
// | `flowChangeStartOf` | where in A's playback the window starts: at once, at the end of the pass that plays, or `duration` before it |
// | `flowEndStartMsOf` | an at-end connector that counts back: `duration` before A's end |
// | `flowNextStartMsOf` | where B starts: its beginning, or A's progress through its pass (`nextStepStartsAt`) |
// | `flowLeavingRateOf` · `flowEnteringRateOf` | each side's ms per window ms — 0 when it holds (frozen, not playing) |
// | `flowWindowSidesOf` | all of it at once: both sides and where B goes on after the window |
//
// Times are a step's PLAYBACK ms — its passes counted (the switch's `getTotalTime`), not one pass's own ms.
// ============================================================================

import type { PxStepTransition } from '../format/PxAnimatorTypes';
import { PxNextStepStart, PxTransitionStart, PxTransitionStepState } from '../format/PxAnimatorConstants';

/** A frame late is no next pass, ms. */
const EPS = 0.5;

/** A step where it is, as a change reads it. @internal */
export interface PxStepPlaybackNow {
    /** Its playback ms now — passes counted. */
    readonly atMs: number;
    /** One pass, ms; 0 — none known. */
    readonly passMs: number;
    /** Its whole playback, ms — `Infinity` when it repeats for ever. */
    readonly totalMs: number;
    /** Its playback ms per real ms. */
    readonly speed: number;
    /** It plays (not paused, stopped or finished). */
    readonly playing: boolean;
}

/** The step a change goes to. @internal */
export interface PxStepPass {
    readonly passMs: number;
    readonly speed: number;
}

/** One side of a window: from its playback ms `atMs`, `rate` of its ms per window ms (0: held). @internal */
export interface PxWindowSide {
    readonly atMs: number;
    readonly rate: number;
}

/** What plays in a change's window. @internal */
export interface PxFlowWindowSides {
    readonly durationMs: number;
    readonly leaving: PxWindowSide;
    readonly entering: PxWindowSide;
    /** B's playback ms when the window ends — where it goes on. */
    readonly arriveAtMs: number;
}

/** The window's real ms — the transition's `duration`, none below 0. @internal */
export function flowBlendMsOf(tr: { readonly duration?: number } | undefined): number {
    return Math.max(0, tr?.duration ?? 0);
}

/** When a change asked for by an event or the page starts — a frozen previous step is never cut short. @internal */
export function flowStartsOf(tr: PxStepTransition | undefined): PxTransitionStart {
    const starts = tr?.starts ?? PxTransitionStart.immediately;
    return starts === PxTransitionStart.durationBeforePreviousStepEnds && tr?.previousStep === PxTransitionStepState.frozen
        ? PxTransitionStart.whenPreviousStepEnds : starts;
}

/** When an at-end connector's change starts — its default counts back; `immediately` is the step's end. @internal */
export function flowEndStartsOf(tr: PxStepTransition | undefined): PxTransitionStart {
    const starts = tr?.starts ?? PxTransitionStart.durationBeforePreviousStepEnds;
    if (starts === PxTransitionStart.immediately) return PxTransitionStart.whenPreviousStepEnds;
    return starts === PxTransitionStart.durationBeforePreviousStepEnds && tr?.previousStep === PxTransitionStepState.frozen
        ? PxTransitionStart.whenPreviousStepEnds : starts;
}

/** The next step starts at the previous one's progress — only a change that starts at once, asked for. @internal */
export function shouldStartFromProgress(tr: PxStepTransition | undefined, atEnd: boolean): boolean {
    return !atEnd && tr?.nextStepStartsAt === PxNextStepStart.previousStepProgress && flowStartsOf(tr) === PxTransitionStart.immediately;
}

/** The part of its pass `ms` is through, 0 – 1 — a full pass reads as 0 (the beginning). @internal */
export function progressOf(ms: number, passMs: number | undefined): number {
    if (!passMs || passMs <= 0 || !Number.isFinite(ms)) return 0;
    const p = (ms % passMs) / passMs;
    return p >= 1 ? 0 : Math.max(0, p);
}

/** Where in A's playback a change asked for at `a.atMs` starts its window (`handAtMs`), and the end of the pass it waits for
 *  (none — it starts at once): at once (`atEnd` — its moment already come; `immediately`; A not playing), else at the end
 *  of the pass that plays — `duration × speed` before it when it counts back, at once with less left. @internal */
export function flowChangeStartOf(tr: PxStepTransition | undefined, atEnd: boolean, a: PxStepPlaybackNow, blendMs: number): { readonly handAtMs: number; readonly passEndMs: number | undefined } {
    const starts = flowStartsOf(tr);
    if (atEnd || starts === PxTransitionStart.immediately || !a.playing || a.passMs <= 0) return { handAtMs: a.atMs, passEndMs: undefined };
    const passEndMs = Math.min(a.totalMs, Math.max(1, Math.ceil((a.atMs - EPS) / a.passMs)) * a.passMs);
    const back = starts === PxTransitionStart.durationBeforePreviousStepEnds ? blendMs * a.speed : 0;
    return { handAtMs: Math.max(a.atMs, passEndMs - back), passEndMs };
}

/** An at-end connector that counts back: the playback ms of A where its change starts — `duration × speed` before A's end;
 *  none — at A's end (it does not count back, no duration, or A repeats for ever). @internal */
export function flowEndStartMsOf(tr: PxStepTransition | undefined, a: { readonly totalMs: number; readonly speed: number }, blendMs: number): number | undefined {
    if (flowEndStartsOf(tr) !== PxTransitionStart.durationBeforePreviousStepEnds) return undefined;
    const back = blendMs * a.speed;
    if (back <= 0 || !Number.isFinite(a.totalMs)) return undefined;
    return Math.max(0, a.totalMs - back);
}

/** Where B starts, its playback ms: its beginning, or A's progress through its pass (`nextStepStartsAt`). @internal */
export function flowNextStartMsOf(tr: PxStepTransition | undefined, atEnd: boolean, aAtMs: number, aPassMs: number | undefined, bPassMs: number): number {
    return shouldStartFromProgress(tr, atEnd) ? progressOf(aAtMs, aPassMs) * bPassMs : 0;
}

/** A's ms per window ms — 0 when it is frozen or not playing. @internal */
export function flowLeavingRateOf(tr: PxStepTransition | undefined, playing: boolean, speed: number): number {
    return tr?.previousStep === PxTransitionStepState.frozen || !playing ? 0 : speed;
}

/** B's ms per window ms — 0 when it is frozen. @internal */
export function flowEnteringRateOf(tr: PxStepTransition | undefined, speed: number): number {
    return tr?.nextStep === PxTransitionStepState.frozen ? 0 : speed;
}

/** What plays in the window of a change from A (`a`, where the window starts) to B (`b`): A from where it is (at the end of
 *  the pass it waited for at the latest), B from its start or A's progress, each at its rate; and where B goes on. None —
 *  no duration: a cut. @internal */
export function flowWindowSidesOf(tr: PxStepTransition | undefined, atEnd: boolean, a: PxStepPlaybackNow, b: PxStepPass, blendMs: number,
    passEndMs?: number): PxFlowWindowSides | undefined {
    if (blendMs <= 0) return undefined;
    const leaving: PxWindowSide = {
        atMs: passEndMs !== undefined ? Math.min(a.atMs, passEndMs) : a.atMs,
        rate: flowLeavingRateOf(tr, a.playing, a.speed),
    };
    const entering: PxWindowSide = { atMs: flowNextStartMsOf(tr, atEnd, a.atMs, a.passMs, b.passMs), rate: flowEnteringRateOf(tr, b.speed) };
    return { durationMs: blendMs, leaving, entering, arriveAtMs: entering.atMs + entering.rate * blendMs };
}
