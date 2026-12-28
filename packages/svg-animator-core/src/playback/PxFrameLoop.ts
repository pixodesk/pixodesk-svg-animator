// @px-area engine
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

import { type PxDocument, type PxEngineAnimationPlayerApi, type PxEngineCallbacks } from '../format/PxAnimatorTypes';
import { composeApiExtras, type PxComposedAnimationPlayerApi } from './PxDeclarativePlayback';
import { getAnimatorConfig, PX_DEFAULT_ITERATIONS, PxPlaybackDirection, PxTimelineEngine , fillModeOf } from '../format/PxAnimatorConstants';
import { PxTimeTimelineSchema } from '../format/PxAnimatorTypes';
import { camelCaseToKebabWordIfNeeded, clamp, PX_DEFAULT_DURATION_MS, PX_STYLE_ATTR_NAMES } from '../util/PxAnimatorUtil';
import { calcAnimationValues, normalizeBindings } from '../animation/PxDefinitions';
import { createMotionPathSegments } from '../materialize/PxMotionPath';
import { clampSeekMs, isValidPlaybackRate, PX_RATE_REJECTED } from './PxPlaybackTime';


/** The scheduling a host offers on `globalThis`. Core compiles without the DOM types (platform-neutral), so a
 *  browser's or React Native's frame scheduler is OPTIONAL here; the timers every JS host has are the fallback. */
interface FrameHost {
    requestAnimationFrame?: (cb: () => void) => number;
    cancelAnimationFrame?: (handle: number) => void;
    setTimeout: typeof setTimeout;
    clearTimeout: typeof clearTimeout;
}
type FrameHandle = number | ReturnType<typeof setTimeout>;

// Frame scheduling — resolved LAZILY from globalThis on every call so test
// harnesses that install fake timers (and hosts that polyfill rAF late) are
// honored. Falls back to a ~60fps setTimeout when rAF is unavailable.
function requestFrame(cb: () => void): FrameHandle {
    const host: FrameHost = globalThis;
    return typeof host.requestAnimationFrame === 'function' ? host.requestAnimationFrame(cb) : host.setTimeout(cb, 16);
}

function cancelFrame(handle: FrameHandle): void {
    const host: FrameHost = globalThis;
    if (typeof host.cancelAnimationFrame === 'function' && typeof handle === 'number') { host.cancelAnimationFrame(handle); return; }
    host.clearTimeout(handle);
}

/**
 * Platform adapter interface for abstracting platform-specific operations.
 * @public
 */
export interface PxPlatformAdapter {

    /** Check if the root element is still connected/mounted */
    isConnected(): boolean;

    /** Set an attribute on an element by id */
    setAttribute(id: string, attrName: string, value: string): void;

    /** Puts back every attribute it set, as it found it (2026-11-22) — a player that stops lets go of what it holds: a flow's
     *  step that is left, a player that is destroyed, a picture at rest with `whenIdle: static`. None: it rests on the first frame. */
    release?(): void;
}

/**
 * Creates an animation player that drives the animation with a frame loop.
 * This is the abstract/platform-agnostic version.
 *
 * @param adapter Platform adapter for DOM/environment operations.
 * @param callbacks Optional lifecycle callbacks.
 * @returns The engine's primitives with `playback` composed on top — a page uses `playback`, a player author may
 *   compose further.
 * @public @advanced
 */
export function createAdapterSvgAnimationPlayer(
    doc: PxDocument,
    adapter: PxPlatformAdapter,
    callbacks?: PxEngineCallbacks
): PxComposedAnimationPlayerApi {

    const config = getAnimatorConfig(doc) || {};

    const bindings = normalizeBindings(doc, PxTimelineEngine.js);
    // this animator's own motion-path segment table: each Bezier segment is built once, for its life
    const segments = createMotionPathSegments();

    // iterations: either number or Infinity
    const _iterations = config.iterations;
    let iterations: number = 1;
    if (typeof _iterations === 'number') iterations = _iterations || PX_DEFAULT_ITERATIONS;
    if (_iterations === 'infinite') iterations = Infinity;
    if (iterations < 1) iterations = 1;

    const duration = +(config.duration || PX_DEFAULT_DURATION_MS); // per-iteration duration (ms), cannot be 0!
    const totalDuration = duration && iterations ?
        duration * (iterations === Infinity ? Infinity : iterations) :
        (duration ? (iterations ?? PX_DEFAULT_ITERATIONS) * duration : 0);

    // direction handling
    // What an omitted field means is the SCHEMA's statement — read, not restated here.
    const direction = config.direction || PxTimeTimelineSchema.defaults.iterationDirection; // a PxPlaybackDirection

    // fill handling — mirrors the Web Animations API `fill` semantics as closely
    // as a frame-writer can. Default 'forwards' (hold final state) matches the
    // waapi engine and the config doc.
    const fill = config.fill ?? fillModeOf(undefined, undefined);
    const fillsForwards = fill === 'forwards' || fill === 'both';
    const fillsBackwards = fill === 'backwards' || fill === 'both';   // `whenIdle: firstFrame`

    ////////////////////////////////////////////////////////////////

    let timerId: FrameHandle | null = null;
    let playing = false;

    // Accumulated logical time before the current run (ms). A positive
    // config.delay means "wait before starting" → the animation starts at
    // NEGATIVE logical time and reaches 0 after `delay` ms (same convention as
    // the Web Animations API). A negative config.delay means "seek into the
    // animation" → positive start time.
    let timeBeforeLastStartMs = -(config.delay || 0);
    /** Where every later start from rest begins: a positive delay is waited again, a negative one skips ahead at the first start
     *  only — as in the waapi engine. */
    const restTimeMs = Math.min(-(config.delay || 0), 0);
    let lastStartedTs = 0; // timestamp when last started/resumed
    let playbackRate = 1;

    let finishCalled = false; // ensures onFinish called once

    // Frame rate throttling
    const frameRate = config.frameRate;
    const minFrameIntervalMs = frameRate && frameRate > 0 ? 1000 / frameRate : 0;
    let lastRenderTs = 0; // timestamp of last render

    // Raw logical time — may be negative during the delay phase; not clamped
    // to the [0, totalDuration] range at the top end either. Internal use only.
    const getRawAnimTime = () => {
        // compute effective elapsed time (ms), taking playbackRate into account
        const runningElapsed = lastStartedTs ? (Date.now() - lastStartedTs) * playbackRate : 0;
        return timeBeforeLastStartMs + runningElapsed;
    };

    const getAnimCurrentTime = () => {
        let time = getRawAnimTime();

        // clamp to [0, totalDuration]
        if (Number.isFinite(totalDuration) && time > (totalDuration as number)) time = totalDuration as number;
        if (time < 0) time = 0;
        return time;
    };


    ////////////////////////////////////////////////////////////////


    // separate render function that uses a given currentTime (ms)
    function renderFrame(currentTimeMs: number) {

        function getEffectiveProgress() {
            // If no duration or duration === 0, set iteration/progress accordingly
            const safeDuration = duration > 0 ? duration : 1; // avoid division by zero

            let rawProgress = 0;
            let iteration = 0;
            if (duration > 0) {

                // rawProgress is normalized progress within the current iteration:
                // - first iteration: [0 .. 1]
                // - following iterations: (0 .. 1]
                //
                // iteration is the zero-based iteration index
                //
                // Examples (safeDuration = 3):
                // currentTimeMs = 0       → rawProgress = 0       , iteration = 0
                // currentTimeMs = 3       → rawProgress = 1       , iteration = 0
                // currentTimeMs = 3.0001  → rawProgress = 0.0001  , iteration = 1

                currentTimeMs = clamp(currentTimeMs, 0, iterations * safeDuration);

                iteration = Math.max(0, Math.ceil(currentTimeMs / safeDuration) - 1);
                iteration = Math.min(iteration, iterations - 1);

                // Time elapsed since the start of the current iteration
                const iterationTime = currentTimeMs - iteration * safeDuration;

                // Normalized progress (preserves fractional overflow after boundaries)
                rawProgress = clamp(iterationTime / safeDuration, 0, 1);
            } else {
                rawProgress = currentTimeMs; // We shouldn't be here
            }


            // compute per-iteration directional progress
            // start with baseProgress = rawProgress in [0,1)

            let baseProgress = rawProgress;
            // apply direction rules:
            // - normal: as is
            // - reverse: progress = 1 - baseProgress
            // - alternate: reverse on odd iterations
            // - alternateReverse: reverse on even iterations
            const dir = direction || 'normal';
            let effectiveProgress = baseProgress;
            if (dir === 'reverse') {
                effectiveProgress = 1 - baseProgress;
            } else if (dir === 'alternate') {
                if (iteration % 2 === 1) effectiveProgress = 1 - baseProgress;
            } else if (dir === PxPlaybackDirection.alternateReverse) {
                // alternateReverse: start reversed on iteration 0
                if (iteration % 2 === 0) effectiveProgress = 1 - baseProgress;
            } // else 'normal' -> keep
            return effectiveProgress;
        }
        let effectiveProgress = getEffectiveProgress(); // else 'normal' -> keep

        ////////////////////////////////////////////////////////////////

        // FIXME - pre-calc defs, then use

        for (const binding of bindings || []) {
            const animDef = binding.channels;
            if (!animDef || typeof animDef !== 'object' || Array.isArray(animDef)) {
                console.warn('Empty or unresolved binding', binding);
                continue;
            }

            // Calculate interpolated values for this binding's animation
            const computedValues = calcAnimationValues(animDef, effectiveProgress * duration, segments);

            // Apply each computed attribute
            for (const [attrName, value] of Object.entries(computedValues)) {
                adapter.setAttribute(binding.id, attrName, value);
            }
        }
    }


    /** The rest pose — what shows with no playback, as `whenIdle` says: the first frame, or the picture as drawn (every
     *  attribute let go of). An adapter that cannot put its values back rests on the first frame. */
    const renderIdle = () => {
        if (fillsBackwards || !adapter.release) renderFrame(0);
        else adapter.release();
    };


    ////////////////////////////////////////////////////////////////

    const tick = () => {

        // if root element provided and detached, stop
        if (!adapter.isConnected()) {
            // stop animation loop (we'll let external code call play/resume)
            // do not call onFinish here. It's a detach situation.
            pauseAnim();
            return;
        }

        const currentTime = getAnimCurrentTime();

        // Delay phase (raw time < 0): the animation hasn't started yet.
        // With fill 'backwards'/'both' hold the first frame; otherwise leave
        // the element's static attributes untouched — mirrors WAAPI fill.
        // Checked BEFORE throttling so boundary states can't be skipped.
        const rawTime = getRawAnimTime();
        if (rawTime < 0 && playbackRate > 0) {
            if (fillsBackwards) renderFrame(0);
            return;
        }

        // Detect reverse playback reaching the start (natural end for rate < 0)
        // — mirrors WAAPI, where reverse playback fires `finish` at time 0.
        // pauseAnim runs FIRST (its trailing render must not clobber the
        // boundary frame rendered below).
        if (playbackRate < 0 && rawTime <= 0) {
            pauseAnim();
            renderFrame(0);
            if (!finishCalled) {
                finishCalled = true;
                callbacks?.onFinish?.();
            }
            return;
        }

        // Detect finished (natural end, forward playback)
        if (playbackRate > 0 && totalDuration && Number.isFinite(totalDuration) && currentTime >= (totalDuration as number)) {
            pauseAnim();
            // Render the end state — the final frame when filling forwards, the rest pose otherwise
            if (fillsForwards) renderFrame(totalDuration as number);
            else renderIdle();
            // call onFinish once
            if (!finishCalled) {
                finishCalled = true;
                callbacks?.onFinish?.();
            }
            return;
        }

        // Frame rate throttling: skip render if not enough time has passed.
        // Applies only to normal in-flight frames — boundary states above are
        // always rendered, so a throttled tick can never swallow the finish.
        if (minFrameIntervalMs > 0) {
            const now = Date.now();
            if (lastRenderTs && (now - lastRenderTs) < minFrameIntervalMs) {
                // Not enough time elapsed, skip this frame but continue the loop
                return;
            }
            lastRenderTs = now;
        }

        // Otherwise render normal frame
        renderFrame(currentTime);
    };


    ////////////////////////////////////////////////////////////////


    if (config.delay && config.delay < 0) {
        // Negative delay = seek into the animation; render the seeked frame.
        renderFrame(getAnimCurrentTime());
    } else if (fillsBackwards) {
        // Before the first start: the first frame. `static` needs no write — the picture is as drawn.
        renderFrame(0);
    }

    ////////////////////////////////////////////////////////////////

    const _isPlaying = () => {
        if (!playing) return false;
        if (!adapter.isConnected()) { return false; }
        if (playbackRate < 0) {
            // Reverse playback finishes when it reaches the start.
            return getRawAnimTime() > 0;
        }
        if (Number.isFinite(totalDuration) && getAnimCurrentTime() >= (totalDuration as number)) return false;
        return true;
    };

    const loopAnim = (isFirst?: boolean) => {
        if (timerId !== null) {
            cancelFrame(timerId);
            timerId = null;
        }

        if (!(isFirst || _isPlaying())) {
            // finished or not playing
            return;
        }

        timerId = requestFrame(() => {
            timerId = null;
            tick();
            loopAnim();
        });
    };

    const startAnim = () => {
        if (playing) return;

        // If the animation has already reached its natural end (for the current
        // playback direction), rewind to the opposite end before resuming —
        // mirrors the Web Animations API, where calling play() on a finished
        // animation auto-rewinds. Without this, resuming from the boundary
        // would re-finish on the first tick and leave the animation stuck.
        if (playbackRate >= 0) {
            if (Number.isFinite(totalDuration) && timeBeforeLastStartMs >= (totalDuration as number)) {
                timeBeforeLastStartMs = restTimeMs;
                if (restTimeMs < 0) renderIdle();   // the rest pose while the delay is waited, not the held end
            }
        } else {
            // Reverse playback starting at (or before) the start: seek to the end.
            if (timeBeforeLastStartMs <= 0) {
                if (!Number.isFinite(totalDuration)) {
                    // Cannot rewind to an infinite end (WAAPI throws here) —
                    // warn and stay stopped instead of "finishing" instantly.
                    console.warn('play: cannot start reverse playback of an infinite animation from time 0');
                    return;
                }
                timeBeforeLastStartMs = totalDuration as number;
            }
        }

        // starting playback opens a new finish episode (mirrors WAAPI, where
        // play() always re-arms the finished promise / finish event)
        finishCalled = false;

        playing = true;
        lastStartedTs = Date.now();
        // The frame it starts from shows at once, as WAAPI's play() does — a start from the tick of a frame would otherwise paint
        // the picture as drawn for one frame. Not while a delay is waited: that shows the rest pose.
        if (timeBeforeLastStartMs >= 0) renderFrame(getAnimCurrentTime());
        loopAnim(true);
    };

    const pauseAnim = () => {
        if (!playing) return;
        // Capture the RAW logical time — during the delay phase it is negative
        // and must stay negative, otherwise pausing would silently swallow the
        // remaining delay. Clamp only the top end.
        let raw = getRawAnimTime();
        if (Number.isFinite(totalDuration) && raw > (totalDuration as number)) raw = totalDuration as number;
        timeBeforeLastStartMs = raw;
        lastStartedTs = 0;
        playing = false;

        if (timerId !== null) {
            cancelFrame(timerId);
            timerId = null;
        }
        // Render a frame at the paused time to keep the DOM consistent —
        // except during the delay phase, where rendering would violate the
        // fill semantics (only 'backwards'/'both' show frame 0 before start).
        if (raw >= 0) {
            renderFrame(raw);
        } else if (fillsBackwards) {
            renderFrame(0);
        }
    };

    const cancelAnim = () => {
        pauseAnim();

        timeBeforeLastStartMs = restTimeMs;
        lastStartedTs = 0;
        playing = false;
        finishCalled = false;

        renderIdle();
    };

    const finishAnim = (callOnFinish = true) => {
        // jump to the end
        if (Number.isFinite(totalDuration)) {
            timeBeforeLastStartMs = totalDuration as number;
        } else {
            // infinity animations: set to current time (no-op)
            timeBeforeLastStartMs = getAnimCurrentTime();
        }
        lastStartedTs = 0;
        playing = false;
        // cancel any pending frame — pause/destroy early-return when not
        // playing, so a frame left queued here would never be cleaned up
        if (timerId !== null) {
            cancelFrame(timerId);
            timerId = null;
        }
        // Render the end state honoring `fill` (same rule as the natural
        // finish in `tick()`, and same as WAAPI where fill:'none' reverts even
        // after an explicit finish()).
        if (fillsForwards) renderFrame(timeBeforeLastStartMs);
        else renderIdle();

        if (callOnFinish && !finishCalled) {
            finishCalled = true;
            callbacks?.onFinish?.();
        }
    };

    ////////////////////////////////////////////////////////////////

    const api: PxEngineAnimationPlayerApi = {

        "isReady": () => true,

        "getRootElement": () => null,

        "isPlaying": (): boolean => { return _isPlaying(); },

        "play": () => {
            startAnim();
            callbacks?.onPlay?.();
        },
        "pause": () => {
            pauseAnim();
            callbacks?.onPause?.();
        },
        "jumpToStart": () => {
            cancelAnim();
        },
        "jumpToEnd": () => {
            finishAnim(true);
        },

        "getPlaybackSpeed": (): number => playbackRate,

        "setPlaybackSpeed": (rate: number) => {
            if (!isValidPlaybackRate(rate)) {
                console.warn(PX_RATE_REJECTED);
                return;
            }
            // Preserve the RAW logical time when changing rate — during the
            // delay phase it is negative and clamping it to 0 would skip the
            // remaining delay. Clamp only the top end.
            let current = getRawAnimTime();
            if (Number.isFinite(totalDuration) && current > (totalDuration as number)) current = totalDuration as number;
            // a direction change opens a new finish episode
            if ((rate < 0) !== (playbackRate < 0)) finishCalled = false;
            playbackRate = rate;
            timeBeforeLastStartMs = current;
            if (playing) lastStartedTs = Date.now();
        },

        "getTotalTime": (): number | null => { return getAnimCurrentTime(); },

        "setTotalTime": (newTime: number) => {
            // One clamp rule for every engine (review §3).
            newTime = clampSeekMs(newTime, totalDuration as number);

            timeBeforeLastStartMs = newTime;
            if (playing) lastStartedTs = Date.now();
            // seeking re-arms the finish notification (mirrors WAAPI)
            if (!Number.isFinite(totalDuration) || newTime < (totalDuration as number)) finishCalled = false;
            // render immediately to reflect the change
            renderFrame(getAnimCurrentTime());
        },

        "destroy": () => {
            api.jumpToStart();
            // a player that stops lets go of what it holds (2026-11-22): the attributes as it found them
            adapter.release?.();
            callbacks?.onDestroy?.();
        }
    };

    ////////////////////////////////////////////////////////////////

    // `playback` is composed ON TOP of the engine — the one shared rule (review §10)
    return composeApiExtras(api, config, requestFrame);
}


