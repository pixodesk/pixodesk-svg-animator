// @px-area control
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

import { PxOutOfViewBehavior, type PxResolvedGate } from '../format/PxAnimatorConstants';

/**
 * THE VISIBILITY GATE — permission to run, separate from whatever starts the animation. One rule for every platform; each
 * brings its own measuring ({@link PxVisibilityMeter}): the web an `IntersectionObserver`, React Native its layout.
 *
 * The triggers' event lists say what STARTS an animation; the timeline's `actions.outOfView` /
 * `inViewThreshold` / `inViewDebounce` say whether it may RUN (D5). The two are independent, so
 * "start on click, but pause while scrolled away" is sayable. What leaving the screen does is the
 * executor's (1.26): it presses the real buttons — pause, or a hard stop — and undoes them on return.
 *
 * Three rules decide everything here:
 *  - OPEN at `inViewThreshold`, CLOSE only at zero visibility. One value, two edges, so a
 *    graphic resting on the boundary cannot flap between playing and paused.
 *  - A pending open waits `inViewDebounce` ms and is cancelled if visibility falls back below
 *    the threshold, so scrolling straight past a graphic starts nothing.
 *  - A hidden page, an app in the background, is off screen — the meter says 0 then.
 *
 * FAILS OPEN. No meter (jsdom, SSR, an old engine) means the animation plays as if fully visible. A page that cannot
 * measure is better off animating than frozen, and failing closed would silently stop every animation in environments
 * that never had the API.
 */

/** What the gate drives — the player's executor. The gate decides WHEN; the executor what leaving and returning do
 *  (`actions.outOfView`: pause / resume, or a hard stop / start — the real buttons, so the state and the callbacks
 *  follow, 1.26). @internal */
export interface PxGateHost {
    /** None of it on screen. */
    leaveView(): void;
    /** Back on screen: undo what `leaveView` did. */
    returnToView(): void;
}

/** Permission to run, wired for every document. @internal */
export interface PxVisibilityGate {
    /** A trigger fired: `run` presses its button once the gate lets it through. `immediate` skips the gate for a direct
     *  interaction (a click or a hover happens on something the reader can already see, and must never wait out a timer). */
    requestStart(immediate: boolean, run: () => void): void;
    /** Detaches the measuring and any pending timer. */
    dispose(): void;
}

/** The platform's measuring: tells the visible share, 0 – 1 (0 for a hidden page), whenever it may have changed. Returns the
 *  undo. @internal */
export type PxVisibilityMeter = (measured: (ratio: number) => void) => () => void;

/** A gate that is always open and measures nothing — a `continue` out-of-view behavior, or no way to measure. */
function openGate(): PxVisibilityGate {
    return {
        requestStart: (_immediate: boolean, run: () => void) => run(),
        dispose: () => { /* nothing attached */ },
    };
}

/** Whether visibility governs this document at all. `continue` means "run wherever it is",
 *  which also means it must not WAIT to be seen before starting (review: plan §4 example G). @internal */
export function isGated(outOfView: PxOutOfViewBehavior): boolean {
    return outOfView !== PxOutOfViewBehavior.continue;
}

// @px-importance important
/** Builds the gate for one document. Returns an always-open one when visibility does not govern
 *  it, or when nothing can measure (`meter` undefined). @internal */
export function createVisibilityGate(gate: PxResolvedGate, host: PxGateHost, meter: PxVisibilityMeter | undefined): PxVisibilityGate {
    if (!isGated(gate.outOfView) || !meter) return openGate();

    const threshold = gate.inViewThreshold;
    const debounceMs = gate.inViewDebounce;

    /** Enough of it is on screen AND the dwell has elapsed. `undefined` until the first
     *  measurement arrives, so that measurement always counts as a transition — an animation the
     *  HOST already started through the API must be paused by the first report of "off screen",
     *  not silently left running because the gate had never been open. */
    let isOpen: boolean | undefined = undefined;
    /** A trigger fired while the gate was shut; its button is pressed once the gate opens. */
    let pendingRun: (() => void) | undefined;
    let openTimer: ReturnType<typeof setTimeout> | undefined;

    const cancelPendingOpen = (): void => {
        if (openTimer !== undefined) {
            clearTimeout(openTimer);
            openTimer = undefined;
        }
    };

    const open = (): void => {
        openTimer = undefined;
        if (isOpen === true) return;
        isOpen = true;
        // Whichever of the two owes a play, exactly one happens: a trigger's button, or the gate undoing what it did.
        const run = pendingRun;
        pendingRun = undefined;
        if (run) run();
        else host.returnToView();
    };

    const close = (): void => {
        cancelPendingOpen();
        if (isOpen === false) return;
        isOpen = false;
        // The executor decides what there is to pause or stop — including an animation the HOST started through the
        // API — and remembers it for the return.
        host.leaveView();
    };

    /** One measurement in, one decision out. The threshold governs OPENING (including its dwell);
     *  only zero visibility CLOSES. Between the two nothing changes. A threshold of 0 means ANY
     *  visible pixel — not "no pixels": the gate never opens on a ratio of 0. */
    const apply = (ratio: number): void => {
        if (ratio > 0 && ratio >= threshold) {
            if (isOpen === true || openTimer !== undefined) return;
            if (debounceMs > 0) openTimer = setTimeout(open, debounceMs);
            else open();
            return;
        }
        if (ratio <= 0) {
            close();
            return;
        }
        // The middle band: still visible, but no longer visible ENOUGH. An open gate stays open
        // (hysteresis); a pending open is abandoned, since the dwell is about staying visible.
        if (isOpen !== true) cancelPendingOpen();
    };

    const stopMeasuring = meter(apply);

    return {
        requestStart: (immediate: boolean, run: () => void) => {
            if (immediate || isOpen === true) {
                cancelPendingOpen();
                isOpen = true;
                pendingRun = undefined;
                run();
                return;
            }
            pendingRun = run;
        },
        dispose: () => {
            cancelPendingOpen();
            stopMeasuring();
        },
    };
}
