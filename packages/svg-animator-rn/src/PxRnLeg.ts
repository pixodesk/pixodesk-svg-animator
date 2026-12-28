// @px-area engine
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// ONE STEP'S PLAYBACK on React Native — what core's flow switch drives, and a file of one timeline is. JavaScript keeps the time
// (`createRunClock`); the picture moves on the UI thread ({@link PxRnMotion}). The two are never read from each other: a jump is
// told to both, and in between the picture moves on by itself.
//
// | | the time | the picture |
// |---|---|---|
// | at rest | 0 | `REST_MS` — the drawing, or the first frame (`whenIdle`) |
// | the delay | below 0, `getTotalTime()` says 0 | still at rest |
// | a step not drawn yet | stands still | the step before — it begins once React has drawn it ({@link PxRnLeg.drawn}) |

import { PxDiagnosticCode, PxDiagnosticKind, getAnimatorConfig, type PxDiagnostics } from '@pixodesk/svg-animator-core';
import {
    clampSeekMs, composeApiExtras, createRunClock, isValidPlaybackRate, seekCeilingMs, type PxApiExtrasTarget, type PxFlowStepPlayer,
} from '@pixodesk/svg-animator-core/engine';
import type { PxPlaybackListeners } from '@pixodesk/svg-animator-core';
import { endlessRunMs, REST_MS } from './PxRnTracks';
import type { PxRnContent } from './PxRnCompile';

/** The picture's place on the whole playback, ms — kept on the UI thread. @internal */
export interface PxRnMotion {
    /** The picture at `ms`; whatever moved it is over. */
    place(ms: number): void;
    /** It stays where it stands. */
    hold(): void;
    /** It moves on from where it stands to `ms`, at `speed` content ms per ms, after `waitMs`. `arrive`: it got there — not told
     *  when another call replaced the movement. */
    moveTo(ms: number, speed: number, waitMs: number, arrive: () => void): void;
}

/** What a leg is made from. @internal */
export interface PxRnLegOptions {
    /** What it plays, as it is now — a variable's change draws it anew, its timing stays. */
    content(): PxRnContent;
    /** Built to be started: it waits the stream's `delay`; not: the stream goes to it from another step, at once. */
    readonly waits: boolean;
    /** React has drawn it already. */
    readonly isDrawn: boolean;
    readonly motion: PxRnMotion;
    readonly listeners: PxPlaybackListeners;
    readonly raf: (cb: () => void) => void;
    diag(): PxDiagnostics;
}

/** One step's playback. @internal */
export interface PxRnLeg extends PxFlowStepPlayer {
    /** React has drawn its content: the picture is its own from now on. */
    drawn(): void;
}

// @px-importance important
/** @internal */
export function createLeg(o: PxRnLegOptions): PxRnLeg {
    const { motion } = o;
    const { duration, iterations, resetOnFinish, fill } = o.content().tracks;
    // How far a seek may go: unbounded when endless (review §3).
    const ceiling = seekCeilingMs(duration, iterations);
    const hasEnd = Number.isFinite(ceiling);
    /** Whether the picture stays at the end it reached — else it goes back to rest (`resetOnFinish`, no forwards fill). */
    const holdsEnd = !resetOnFinish && fill !== 'none' && fill !== 'backwards';
    const clock = createRunClock(ceiling);

    let rate = 1;
    let isPlaying = false;
    let isDrawn = o.isDrawn;
    let isDestroyed = false;
    /** The next start waits the whole delay — not after a pause or a seek. */
    let delayDue = true;
    let isAtRest = true;

    const delayMs = (): number => o.waits ? o.content().tracks.delay : 0;
    const isBackwards = (): boolean => rate < 0;

    const place = (ms: number): void => {
        isAtRest = ms === REST_MS;
        if (isDrawn) motion.place(ms);
    };

    /** The picture moves on from where it stands — to the end, or back to the start. */
    const moveOn = (): void => {
        isPlaying = true;
        // not drawn yet: the time waits for the picture
        if (!isDrawn) { clock.stop(); return; }
        const speed = Math.abs(rate);
        const waitMs = isBackwards() ? 0 : clock.waitLeft() / speed;   // what is left of the delay — a way back has none
        if (isAtRest && !clock.waitLeft()) place(clock.now());
        motion.moveTo(isBackwards() ? 0 : hasEnd ? ceiling : endlessRunMs(duration), speed, waitMs, arrived);
    };

    const arrived = (): void => {
        if (isDestroyed) return;
        isPlaying = false;
        const endMs = isBackwards() ? 0 : hasEnd ? ceiling : duration;
        clock.seek(endMs);
        clock.stop();
        place(holdsEnd ? endMs : REST_MS);
        player.playExecutor.onNaturalFinish();
    };

    /** Nothing is left of a wait or of the way so far. */
    const toRest = (): void => {
        isPlaying = false;
        clock.seek(0);
        clock.stop();
        delayDue = true;
        place(REST_MS);
    };

    // the engine's primitives — `composeApiExtras` builds the public `timeline` on top
    const api: PxApiExtrasTarget & Pick<PxFlowStepPlayer, 'destroy'> = {
        isPlaying: () => isPlaying,
        play: () => {
            if (isPlaying) return;
            // a play at the end begins again, from rest; a run backwards from the start begins at the end (as WAAPI's `play()`)
            if (!isBackwards()) { if (hasEnd && clock.now() >= ceiling) toRest(); }
            else if (hasEnd && !clock.waitLeft()) {
                if (clock.now() <= 0) clock.seek(ceiling);
                // the way back begins at the last frame, also where the finish did not hold it
                if (clock.now() >= ceiling) place(ceiling);
            }
            // from rest the delay is waited first; a run backwards has none
            const waits = delayDue && !isBackwards() && delayMs() > 0;
            delayDue = false;
            clock.start(rate, waits ? -delayMs() : undefined);
            moveOn();
        },
        pause: () => {
            isPlaying = false;
            clock.stop();
            if (isDrawn) motion.hold();
        },
        jumpToStart: toRest,
        getPlaybackSpeed: () => rate,
        setPlaybackSpeed: (next) => {
            if (!isValidPlaybackRate(next)) {
                o.diag().warn(PxDiagnosticKind.usage, PxDiagnosticCode.rateRejected);
                return;
            }
            rate = next;
            if (!isPlaying) return;
            clock.start(rate);   // on from the time it is, at the new speed
            moveOn();
        },
        // The engine's one clock: ms from the start of the WHOLE playback (review §3); the per-iteration reads are
        // composed on top (`composeApiExtras`).
        getTotalTime: () => clock.now(),
        setTotalTime: (ms) => {
            delayDue = false;
            const at = clampSeekMs(ms, ceiling);
            clock.seek(at);
            place(at);
            // a seek while it plays goes on from there
            if (isPlaying) moveOn(); else clock.stop();
        },
        destroy: () => {
            isDestroyed = true;
            isPlaying = false;
            clock.stop();
        },
    };

    const doc = o.content().doc;
    const player = composeApiExtras(api, {
        ...(doc ? getAnimatorConfig(doc) : undefined), playbackListeners: o.listeners, duration, iterations: iterations === Infinity ? 'infinite' : iterations,
    }, o.raf);
    // a negative delay skips ahead, at the first start only: it stands there from the beginning
    if (delayMs() < 0) api.setTotalTime(-delayMs());
    // drawn already: the picture is this leg's from now on, wherever the one before left it
    else place(REST_MS);

    return Object.assign(player, {
        drawn: () => {
            if (isDrawn || isDestroyed) return;
            isDrawn = true;
            motion.place(isAtRest ? REST_MS : clock.now());
            if (!isPlaying) return;
            clock.start(rate);
            moveOn();
        },
    });
}
