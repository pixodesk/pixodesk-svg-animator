// @px-area control
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// The timelines a `currentTime` moves (1.53): a variable changes, the playhead goes there — at once, or chased with its `smoothing`.
// One rule for every platform; the platform shows a playhead.

import type { PxDocument } from '../format/PxAnimatorTypes';
import { bindingPlaceOf, timelineIndexOfSite, type PxBindingSite } from '../variables/PxVariableBindings';
import type { PxVariablesRuntime } from '../variables/PxVariablesRuntime';
import { scrollSmoothedStep } from './PxScrollMath';
import { drivenPlayheadMs, drivenSmoothingMs, timelinesOf, type PxTimelineInfo } from './PxTimelineWindows';

/** A timeline its `currentTime` moves: where its playhead is shown, and where it goes. */
interface PxDrivenPlayhead {
    readonly info: PxTimelineInfo;
    /** Its name — `undefined`: the one with no name. */
    readonly name: string | undefined;
    shown: number;
    target: number;
}

/** What moves the playheads. @internal */
export interface PxDrivenPlayheads {
    /** The document as drawn now — each playhead stands where it says. */
    bind(doc: PxDocument): void;
    /** Each changed `currentTime` (`isTimelineCurrentTimeSite`): its new place, clamped to the window. */
    follow(sites: ReadonlyArray<PxBindingSite>): void;
    dispose(): void;
}

/** The longest step of the chase, seconds — a page that slept does not jump. */
const MAX_STEP_SEC = 0.1;

/** The playheads of a document's `currentTime` timelines; `show` puts one at `ms` (content ms). @internal */
export function createDrivenPlayheads(runtime: PxVariablesRuntime, show: (timeline: string | undefined, ms: number) => void, raf: (cb: () => void) => void): PxDrivenPlayheads {
    /** By their place in `animator.timelines`. */
    let playheads = new Map<number, PxDrivenPlayhead>();
    let looping = false;
    let disposed = false;
    let lastFrameMs = 0;

    const showAt = (playhead: PxDrivenPlayhead, ms: number): void => {
        playhead.shown = ms;
        show(playhead.name, ms);
    };

    /** One step a frame towards each target — frame-rate independent, the scroll timeline's own chase; stops once all are there. */
    const startLoop = (): void => {
        if (looping || disposed) return;
        looping = true;
        lastFrameMs = 0;
        const tick = (): void => {
            if (disposed) { looping = false; return; }
            const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
            const dtSec = lastFrameMs ? Math.min(MAX_STEP_SEC, (now - lastFrameMs) / 1000) : 1 / 60;
            lastFrameMs = now;
            let moving = false;
            for (const playhead of playheads.values()) {
                if (playhead.shown === playhead.target) continue;
                showAt(playhead, scrollSmoothedStep(playhead.shown, playhead.target, dtSec, drivenSmoothingMs(playhead.info) / 1000));
                if (playhead.shown !== playhead.target) moving = true;
            }
            if (moving) raf(tick);
            else looping = false;
        };
        raf(tick);
    };

    return {
        bind: doc => {
            playheads = new Map();
            const raw = doc.animator?.timelines;
            for (const info of timelinesOf(doc)) {
                if (!info.driven) continue;
                const at = Array.isArray(raw) ? raw.findIndex(t => t === info.timeline) : -1;
                const ms = drivenPlayheadMs(info) ?? 0;
                if (at >= 0) playheads.set(at, { info, name: info.isDefault ? undefined : info.name, shown: ms, target: ms });
            }
        },
        follow: sites => {
            let chase = false;
            for (const site of sites) {
                const at = timelineIndexOfSite(site);
                const playhead = at !== undefined ? playheads.get(at) : undefined;
                const target = playhead ? drivenPlayheadMs(playhead.info, site.binding?.evaluate(name => runtime.valueOf(name), bindingPlaceOf(site))) : undefined;
                if (!playhead || target === undefined || target === playhead.target) continue;
                playhead.target = target;
                if (drivenSmoothingMs(playhead.info) > 0) chase = true;
                else showAt(playhead, target);
            }
            if (chase) startLoop();
        },
        dispose: () => { disposed = true; },
    };
}
