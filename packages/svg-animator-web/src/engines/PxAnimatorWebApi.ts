// @px-area engine
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

import { getAnimatorConfig, PxTimelineEngine, PxFillMode, type PxDocument, type PxEngineCallbacks, type PxAnimatorRuntimeConfig, type PxCompiledAnimation, type PxCompiledKeyframe, PxDiagnosticCode, PxDiagnosticKind } from '@pixodesk/svg-animator-core';
import { normalizeBindings, PxValueKind, type PxRuntimeAnimation, clampSeekMs, isValidPlaybackRate, seekCeilingMs, shouldWireOwnTriggers } from '@pixodesk/svg-animator-core/engine';
import { cssPlaybackDirection, PX_DEFAULT_DURATION_MS, PX_DEFAULT_ITERATIONS, mapChannelKeyframes, type PxChannelLerp } from '@pixodesk/svg-animator-core/internal';
import { bezierToSvgPath, camelCaseToKebabWordIfNeeded, clamp, composeTransformParts, cubicBezier, kebabToCamelCaseWord, splitEasing, toRGBA, createDiagnostics } from '@pixodesk/svg-animator-core/internal';
import { getSelector } from './PxAnimatorFrameLoop';
import { setupEngineTriggers } from '../triggers/PxAnimatorTriggers';
import type { PxEngineAnimationPlayerApi, PxNativeRangeOffset } from '../shared/PxAnimatorWebTypes';
import type { PxNativeMeasuredRange } from '../scroll/PxScrollDriver';


/** One WAAPI keyframe's CSS: the property it writes and the value, before the `offset` / `easing`. */
interface CssValue { key: string; value: string }

/**
 * The CSS a channel's keyframe writes — by its KIND (decided once, at conversion): a colour as
 * `rgba()`, a parts record / per-part channel into `transform` (with CSS units), `d` as `path("…")`,
 * a percent number as `%`, a number with its unit, anything else as it is.
 */
function cssValuesOf(propName: string, channel: PxCompiledAnimation): Array<CssValue> {
    switch (channel.kind) {
        case PxValueKind.color: return channel.keyframes.map(kf => ({ key: propName, value: toRGBA(kf.value) }));
        case PxValueKind.transform: return channel.keyframes.map(kf => ({ key: TRANSFORM, value: composeTransformParts(kf.value, { withUnits: true }) }));
        case PxValueKind.translate: return channel.keyframes.map(kf => ({ key: TRANSFORM, value: 'translate(' + kf.value.map(v => v + 'px').join(',') + ')' }));
        case PxValueKind.scale: return channel.keyframes.map(kf => ({ key: TRANSFORM, value: 'scale(' + kf.value.join(',') + ')' }));
        case PxValueKind.rotate: return channel.keyframes.map(kf => ({ key: TRANSFORM, value: 'rotate(' + kf.value + 'deg)' }));
        case PxValueKind.skew: return channel.keyframes.map(kf => ({ key: TRANSFORM, value: 'skewX(' + kf.value + 'deg)' }));
        // Animated path: the CSS `d` presentation-attr syntax `path("…")`, via the same bezierToSvgPath
        // the CSS export uses. forceCurves: CSS/WAAPI only interpolates `path()` values with IDENTICAL
        // command sequences — uniform all-`C` output keeps every keyframe structurally equal (mixed L/C,
        // e.g. round-corner radius 0 vs >0, would go DISCRETE → 50% flip).
        case PxValueKind.path: return channel.keyframes.map(kf => ({ key: propName, value: 'path("' + kf.value.paths.map(bz => bezierToSvgPath(bz, true)).join('') + '")' }));
        // Percent-based CSS properties (offset-distance): the wire carries 0..1 numbers, the property
        // needs a <length-percentage> — the same maths and units as the frames engine.
        case PxValueKind.percent: return channel.keyframes.map(kf => ({ key: propName, value: (kf.value * 100) + '%' }));
        case PxValueKind.number: return channel.keyframes.map(kf => ({ key: propName, value: '' + kf.value + numberUnitOf(propName, channel.unit) }));
        case PxValueKind.numberList: return channel.keyframes.map(kf => ({ key: propName, value: '' + kf.value }));
        case PxValueKind.discrete: return channel.keyframes.map(kf => ({ key: propName, value: kf.value }));
    }
}

const TRANSFORM = 'transform';

/** CSS lengths a browser refuses as a plain number (Chromium: `height: 30` is invalid, `30px` is fine); `x`, `y`, `r`… take one. */
const PX_WHEN_PLAIN = new Set(['width', 'height', 'font-size', 'letter-spacing', 'word-spacing']);

/** A number channel's CSS unit: its own, else `px` on a length that needs one — the SVG attribute reads a plain number as px. */
function numberUnitOf(propName: string, unit: string | undefined): string {
    if (unit) return unit;
    return PX_WHEN_PLAIN.has(camelCaseToKebabWordIfNeeded(propName)) ? 'px' : '';
}

/**
 * Clips keyframes to the [0, duration] range.
 * If a keyframe pair straddles a boundary (t=0 or t=duration), inserts an interpolated
 * keyframe at the boundary with the correct value and split easing, so WAAPI sees
 * exact start/end values rather than out-of-range ones.
 * Every keyframe before the window (or after it): the nearest one's value holds through it — a local value (1.39, one
 * keyframe at 0) on a segment step that starts later was dropped.
 */
function clipKeyframesToDuration<V>(
    keyframes: Array<PxCompiledKeyframe<V>>,
    duration: number,
    lerp: PxChannelLerp<V>,
): Array<PxCompiledKeyframe<V>> {
    const result: Array<PxCompiledKeyframe<V>> = [];

    for (let i = 0; i < keyframes.length; i++) {
        const kf = keyframes[i];
        const t = kf.time;

        if (t < 0) {
            // If the next keyframe is in range, interpolate value at t=0
            const next = keyframes[i + 1];
            if (next && next.time >= 0) {
                const localFrac = (0 - t) / (next.time - t);
                const easedFrac = kf.easing ? cubicBezier(kf.easing)(localFrac) : localFrac;
                const { right: rightEasing } = splitEasing(kf.easing, localFrac);
                result.push({ time: 0, value: lerp(kf.value, next.value, easedFrac), easing: rightEasing });
            } else if (!next) {
                // the last keyframe is before the window: its value holds
                result.push({ time: 0, value: kf.value });
            }
            continue;
        }

        if (t > duration) {
            // If the previous keyframe was in range, interpolate value at t=duration
            const prev = keyframes[i - 1];
            // the first keyframe is after the window: its value holds from the start
            if (!prev) result.push({ time: 0, value: kf.value });
            if (prev && prev.time <= duration) {
                const localFrac = (duration - prev.time) / (t - prev.time);
                const easedFrac = prev.easing ? cubicBezier(prev.easing)(localFrac) : localFrac;
                const { left: leftEasing } = splitEasing(prev.easing, localFrac);
                if (result.length > 0) result[result.length - 1] = { ...result[result.length - 1], easing: leftEasing };
                result.push({ time: duration, value: lerp(prev.value, kf.value, easedFrac), easing: undefined });
            }
            break;
        }

        result.push(kf);
    }

    return result;
}

/**
 * Converts an element's runtime channels into a map of Web Animations API Keyframe arrays, one per
 * animated property.
 *
 * For each channel the function:
 * 1. Clips keyframes to [0, duration], interpolating boundary values when a pair straddles an edge.
 * 2. Normalizes keyframe time values to the [0, 1] offset range (time / duration).
 * 3. Writes each keyframe's CSS by the channel's kind (`cssValuesOf`).
 * 4. Ensures the keyframe sequence always starts at offset: 0 and ends at offset: 1 — a
 *    requirement of the Web Animations API for correct looping behavior. If the first keyframe
 *    starts after 0 or the last keyframe ends before 1, a copy of that keyframe is inserted at the
 *    boundary with the adjusted offset.
 *
 * A value the browser rejects (`CSS.supports` false) adds its property to `unsupportedSet`, so the
 * caller can decide whether to fall back to the frame-loop animator.
 */
export function convertToWebApiKeyframes(
    channels: PxRuntimeAnimation,
    unsupportedSet: Set<string>,
    config: PxAnimatorRuntimeConfig
): Map<string, Keyframe[]> {
    const result = new Map<string, Keyframe[]>();

    for (const [propName, channel] of Object.entries(channels)) {
        const duration = config.duration || 1;
        const clipped = mapChannelKeyframes(channel, (keyframes, lerp) => clipKeyframesToDuration(keyframes, duration, lerp));
        const css = cssValuesOf(propName, clipped);
        const cssKeyframes: Keyframe[] = [];

        for (let i = 0; i < clipped.keyframes.length; i++) {
            const kf = clipped.keyframes[i];
            const { key, value } = css[i];
            // The easing is on the SOURCE keyframe: it applies from this kf to the next, matching the
            // WAAPI convention — resolved already when the channel was converted.
            const cssKf: Keyframe = {
                offset: clamp(kf.time / duration, 0, 1),
                easing: kf.easing ? 'cubic-bezier(' + kf.easing.join(',') + ')' : undefined,
            };
            // `CSS.supports` takes a CSS PROPERTY name, so it must be asked in kebab-case —
            // `CSS.supports('strokeDasharray', …)` is always false. Prop names reach us in
            // either form (the app materializes trim paths as camelCase `strokeDasharray` /
            // `strokeDashoffset` / `strokeOpacity`), and an unsupported entry makes the caller
            // discard EVERY animation on the document, so a false negative here is costly.
            if (!CSS.supports(camelCaseToKebabWordIfNeeded(key), value)) unsupportedSet.add(key);
            cssKf[kebabToCamelCaseWord(key)] = value;

            // Keyframes need to start with offset:0 to work correctly with loops
            if (i === 0 && (cssKf.offset || 0) > 0) {
                cssKeyframes.push({ ...cssKf, offset: 0 });
            }

            cssKeyframes.push(cssKf);
        }

        // Keyframes need to end with offset:1 to work correctly with loops
        if (cssKeyframes.length > 0 && (cssKeyframes[cssKeyframes.length - 1].offset || 0) < 1) {
            cssKeyframes.push({
                ...cssKeyframes[cssKeyframes.length - 1],
                offset: 1
            });
        }

        if (cssKeyframes.length > 0) {
            result.set(propName, cssKeyframes);
        }
    }

    return result;
}

/**
 * Creates an animator instance that uses the native Web Animations API.
 *
 * This is the preferred, more performant animator. It will return null if the
 * animation configuration contains properties not supported by the browser's
 * Web Animations API implementation, unless forceEvenIfHasUnsupportedAttrs is true.
 *
 * @param callbacks Optional lifecycle callbacks.
 * @param rootElement Root element.
 * @param forceEvenIfHasUnsupportedAttrs If true, an animator will be created even if some CSS properties are not supported.
 * @returns An PxAnimationPlayerApi instance, or null if unsupported features are used and not forced.
 */
/** Native scroll-timeline payload (`timeline.engine: 'native'` / `auto`; see PxScrollDriver.createNativeScrollTimeline): the
 *  browser-native timeline every Animation attaches to, plus optional range offsets. */
export interface PxWebApiScrollTimeline {
    timeline: AnimationTimeline;
    rangeStart?: PxNativeRangeOffset;
    rangeEnd?: PxNativeRangeOffset;
    /** Ranges (and passes) in px the sizes decide (1.52) — applied to every animation, again when the sizes change. */
    measured?: PxNativeMeasuredRange;
}

/** A flow step's document moving nothing is no mistake of the file (another flow may hold its attributes) — the file
 *  is judged whole (2026-11-22). */
const shouldWarnNoBindings = (flowStep: boolean | undefined): boolean => !flowStep;

// @px-importance important
/** @internal Forced: never `null` (only an unforced call steps aside for unsupported attrs). */
export function createWebApiAnimator(
    doc: PxDocument, callbacks: PxEngineCallbacks | undefined, rootElement: Element | null | undefined,
    forceEvenIfHasUnsupportedAttrs: true, scrollTimeline?: PxWebApiScrollTimeline, flowStep?: boolean,
): PxEngineAnimationPlayerApi<Element>;
/** @internal */
export function createWebApiAnimator(
    doc: PxDocument, callbacks?: PxEngineCallbacks, rootElement?: Element | null,
    forceEvenIfHasUnsupportedAttrs?: boolean, scrollTimeline?: PxWebApiScrollTimeline, flowStep?: boolean,
): PxEngineAnimationPlayerApi<Element> | null;
export function createWebApiAnimator(
    doc: PxDocument,
    callbacks?: PxEngineCallbacks,
    rootElement?: Element | null,
    forceEvenIfHasUnsupportedAttrs?: boolean,
    scrollTimeline?: PxWebApiScrollTimeline,
    flowStep?: boolean,
): PxEngineAnimationPlayerApi<Element> | null {

    const config = getAnimatorConfig(doc) || {};

    // One channel for everything this engine has to say (API review §5).
    const diag = createDiagnostics(callbacks, '[PxAnimator]');

    // Use provided root element or try to find by selector
    if (!rootElement) {
        if (doc.id) {
            const rootSelector = getSelector(doc.id);
            rootElement = document.querySelector(rootSelector);
            if (!rootElement) diag.warn(PxDiagnosticKind.host, PxDiagnosticCode.noRootForSelector, rootSelector);
        } else {
            diag.warn(PxDiagnosticKind.host, PxDiagnosticCode.noRootElement);
        }
    }

    // WAAPI bindings: motion-along-path is materialized into plain `{ translate,
    // rotate }` transform kfs inside `normalizeAnimationDefinition` (gated on
    // `engine === 'waapi'`). The WAAPI keyframe builder then sees a vanilla
    // unified-transform animation — no DOM-style mutation, no offset-path.
    const bindings = normalizeBindings(doc, PxTimelineEngine.native);

    const animations: Array<Animation> = [];

    const _iterations = config.iterations;
    let iterations: number | undefined;
    if (typeof _iterations === 'number') iterations = _iterations;
    // endless passes on the browser's scroll timeline are counted from the sizes (`measured`, 1.52) — never Infinity there
    if (_iterations === 'infinite') iterations = scrollTimeline ? undefined : Infinity;
    // a range the sizes decide (1.52): its timing now; followed below, once the animations exist
    const measuredTiming = scrollTimeline?.measured?.now() ?? undefined;

    // A positive `delay` is waited by the browser: the effects hold it, and `Animation.currentTime` counts it. The player's
    // time does not (0 while it waits), so every read and seek here goes through `heldDelayMs` — what the effects hold now:
    //   - playing forward: the delay
    //   - playing backwards: none — the browser never reports the end of a run back through a delay
    const delayMs = Math.max(config.delay ?? 0, 0);
    let heldDelayMs = delayMs;

    const unsupportedSet = new Set<string>();

    // A document commonly produces many Animation objects (one per element ×
    // animated property), but the public callbacks describe the document
    // timeline as a whole — guard so each fires once per finish/remove episode.
    // `finishNotified` re-arms on play/cancel/seek.
    let finishNotified = false;
    let removeCalled = false;

    ////////////////////////////////////////////////////////////////

    // Warn if no bindings defined
    if (!bindings?.length && shouldWarnNoBindings(flowStep)) {
        diag.warn(PxDiagnosticKind.document, PxDiagnosticCode.noBindings);
    }

    // Pass 1 — every binding's keyframes, so support is known BEFORE any KeyframeEffect exists. A value the browser rejects
    // (e.g. a unitless rect `width`) makes this engine step aside for the frame loop; building the effects first only
    // made the browser log "Invalid keyframe value" for each element × property of animations that were never played.
    const prepared: Array<{ id: string; keyframesMap: ReturnType<typeof convertToWebApiKeyframes> }> = [];
    for (const binding of bindings || []) {
        prepared.push({ id: binding.id, keyframesMap: convertToWebApiKeyframes(binding.channels, unsupportedSet, config) });
    }

    if (!forceEvenIfHasUnsupportedAttrs && unsupportedSet.size) {
        diag.warn(PxDiagnosticKind.platform, PxDiagnosticCode.unsupportedAnimatedAttrs, [...unsupportedSet].join(', '));
        return null;
    }

    // Delay handling:
    // - Positive delay (e.g., 500): Wait before starting → use delay option (`delayMs`)
    // - Negative delay (e.g., -500): Start mid-animation → use currentTime to seek
    //   (Web Animations API doesn't reliably support negative delay values)
    // WAAPI `currentTime` spans ALL iterations, so a finite timeline clamps
    // the seek to duration × iterations (seeking to exactly the end must
    // land on the final frame, not wrap to 0); an infinite timeline wraps
    // within one iteration instead.
    let seekPosition: number | undefined;
    if (config.delay && config.delay < 0 && config.duration) {
        const rawSeek = -config.delay;
        seekPosition = iterations === Infinity
            ? rawSeek % config.duration
            : Math.min(rawSeek, config.duration * (iterations ?? PX_DEFAULT_ITERATIONS));
    }

    const effectOptions: KeyframeEffectOptions = {
        duration: config.duration,
        delay: delayMs || undefined,
        // Default to 'forwards' so elements hold their final state after the
        // animation ends — consistent with Lottie and other animation runtimes.
        // Without this, seeking to the last frame reverts elements to their
        // pre-animation state (the Web Animations API "after" phase with fill:'none').
        fill: config.fill ?? 'forwards',
        direction: config.direction ? cssPlaybackDirection(config.direction) : undefined,
        iterations: measuredTiming?.iterations ?? iterations,
        iterationStart: measuredTiming?.iterationStart,
    };

    /** Takes an animation in: its end and its removal are told once for all, a negative delay stands where it starts. */
    const keep = (anim: Animation): void => {
        if (callbacks?.onFinish) anim.onfinish = () => {
            if (finishNotified) return;
            finishNotified = true;
            callbacks.onFinish?.();
        };
        if (callbacks?.onDestroy) anim.onremove = () => {
            if (removeCalled) return;
            removeCalled = true;
            callbacks.onDestroy?.();
        };

        // Seek forward for negative delay (e.g., delay=-500 → seek to 500ms).
        // `!== undefined` — a seek of exactly 0 is still a seek.
        if (seekPosition !== undefined) anim.currentTime = seekPosition;

        animations.push(anim);
    };

    // Pass 2 — the effects
    for (const { id, keyframesMap } of prepared) {
        const selector = getSelector(id);

        // Use CSS selector to find elements
        const elements = rootElement?.querySelectorAll(selector) || document.querySelectorAll(selector);

        if (elements.length === 0) {
            diag.warn(PxDiagnosticKind.host, PxDiagnosticCode.noElementsForSelector, selector);
        }


        for (let i = 0; i < elements.length; i++) {
            const element = elements[i];

            for (const [, keyframes] of keyframesMap) {
                if (keyframes.length > 0) {
                    try {
                        const effect = new KeyframeEffect(element, keyframes, effectOptions);
                        // Native scroll timeline (`mode: 'native'` / `auto`): the browser computes
                        // progress AND applies values (compositor-driven). Range offsets are
                        // per-Animation in WAAPI.
                        const anim = new Animation(effect, scrollTimeline ? scrollTimeline.timeline : document.timeline);
                        if (scrollTimeline) {
                            // `rangeStart` / `rangeEnd` are newer WAAPI members the DOM typings lack
                            const rangeStart = measuredTiming?.rangeStart ?? scrollTimeline.rangeStart;
                            const rangeEnd = measuredTiming?.rangeEnd ?? scrollTimeline.rangeEnd;
                            if (rangeStart) Object.assign(anim, { rangeStart });
                            if (rangeEnd) Object.assign(anim, { rangeEnd });
                        }

                        keep(anim);
                    } catch (e) {
                        // Was a bare dump of the error object; the channel carries it as the
                        // DETAIL so a handler gets something it can act on (review §5).
                        diag.warn(PxDiagnosticKind.internal, PxDiagnosticCode.animationBuildFailed, e);
                    }
                }
            }
        }
    }

    // a flow's step that moves nothing takes its time all the same — a stream waiting at its Entry (1.55), a step that plays a flow (1.56):
    // the clock is an animation of no element (a page with no such animations: the frame loop's)
    if (!animations.length && flowStep && !scrollTimeline) {
        if (typeof Animation === 'undefined' && !forceEvenIfHasUnsupportedAttrs) return null;
        keep(new Animation(new KeyframeEffect(null, null, { ...effectOptions, duration: config.duration || PX_DEFAULT_DURATION_MS }), document.timeline));
    }

    // a range the sizes decide (1.52): every animation moved to the new range and passes when they change
    const unwatchRange = scrollTimeline?.measured?.watch(timing => {
        for (const anim of animations) {
            anim.effect?.updateTiming({ iterations: timing.iterations ?? iterations, iterationStart: timing.iterationStart ?? 0 });
            Object.assign(anim, { rangeStart: timing.rangeStart, rangeEnd: timing.rangeEnd });
        }
    });

    // What shows while off (`whenIdle`): a browser animation shows its `backwards` fill only once it has a time, so `firstFrame`
    // stands at 0, paused. `static` has no time: the picture as drawn. A scroll timeline is never off.
    const restsOnFirstFrame = !scrollTimeline && (config.fill === PxFillMode.backwards || config.fill === PxFillMode.both);
    const showIdle = (): void => { if (restsOnFirstFrame) animations.forEach(a => { a.currentTime = 0; }); };
    if (!(config.delay && config.delay < 0)) showIdle();   // a negative delay already stands at the frame it starts from

    ////////////////////////////////////////////////////////////////

    /** Turned backwards while the delay was still waited: it stands before its start, so its end is about to be reported —
     *  a browser `play()` would take it to the last frame first. */
    const turnedBackInDelay = (a: Animation): boolean => a.playState === 'finished' && typeof a.currentTime === 'number' && a.currentTime < 0;

    const api: PxEngineAnimationPlayerApi<Element> = {

        "isReady": () => true,

        "getRootElement": () => rootElement || null,

        "isPlaying": (): boolean => { return animations[0]?.playState === 'running'; },

        "play": () => {
            finishNotified = false; // re-arm finish notification
            animations.forEach(a => { if (!turnedBackInDelay(a)) a.play(); });
            callbacks?.onPlay?.();
        },
        "pause": () => {
            animations.forEach(a => a.pause());
            callbacks?.onPause?.();
        },
        "jumpToStart": () => {
            finishNotified = false; // re-arm finish notification
            animations.forEach(a => a.cancel());
            showIdle();
        },
        "jumpToEnd": () => {
            for (const a of animations) {
                try {
                    if (a.effect?.getTiming().iterations === Infinity) {
                        a.effect.updateTiming({ iterations: 1 });
                        a.finish();
                        a.effect.updateTiming({ iterations: Infinity });
                    } else {
                        a.finish();
                    }
                } catch (e) {
                    a.cancel();
                }
            }
            // Natural finish also reaches onFinish via the native `anim.onfinish`
            // handler wired at construction time.
        },

        "getPlaybackSpeed": (): number => animations[0]?.playbackRate ?? 1,
        "setPlaybackSpeed": (rate: number) => {
            // WAAPI itself accepts 0 and silently freezes; the other two engines reject it.
            // One answer everywhere (review §3) — `timeline.pause()` is how you stop.
            if (!isValidPlaybackRate(rate)) {
                diag.warn(PxDiagnosticKind.usage, PxDiagnosticCode.rateRejected);
                return;
            }
            const nextDelayMs = rate > 0 ? delayMs : 0;
            for (const a of animations) {
                const time = a.currentTime;
                a.playbackRate = rate;
                if (nextDelayMs === heldDelayMs) continue;
                a.effect?.updateTiming({ delay: nextDelayMs });
                if (typeof time === 'number') a.currentTime = time - heldDelayMs + nextDelayMs;   // the same frame, or the same rest of the wait
            }
            heldDelayMs = nextDelayMs;
        },
        "getTotalTime": (): number | null => {
            const first = animations[0];
            const res = first?.currentTime ?? null;
            if (res === null) return res;
            if (typeof res === 'number') return Math.max(res - heldDelayMs, 0);
            // a scroll-driven animation's time is a share (`CSSUnitValue`): its content ms from the computed timing (1.52)
            const timing = first?.effect?.getComputedTiming();
            if (!timing || typeof timing.progress !== 'number' || !config.duration) return null;
            return ((timing.currentIteration ?? 0) + timing.progress) * config.duration;
        },
        "setTotalTime": (time: number) => {
            // Clamp like every other engine (review §3). A duration is not always declared,
            // and a ceiling of 0 would pin every seek to the first frame — so clamp only when
            // the timeline length is actually known, and otherwise just floor at 0.
            const ceiling = seekCeilingMs(config.duration ?? 0, iterations ?? PX_DEFAULT_ITERATIONS);
            const seek = ceiling > 0 ? clampSeekMs(time, ceiling) : Math.max(0, time);
            finishNotified = false; // re-arm finish notification
            animations.forEach(a => {
                a.currentTime = seek + heldDelayMs;
            });
        },

        "destroy": () => {
            unwatchRange?.();
            animations.forEach(a => a.cancel());   // lets go of the picture — no rest pose is held
            animations.splice(0, animations.length);
            if (!removeCalled) {
                removeCalled = true;
                callbacks?.onDestroy?.();
            }
        }
    };

    ////////////////////////////////////////////////////////////////

    // D3 (scroll-timeline.design.md): triggers are inert on a scroll-driven document —
    // writers must not emit them; a doc that carries them anyway gets a warning.
    // Every time-driven document IS wired: no `triggers` means the defaults (`start: 'load'` behind
    // the gate's `pause` out-of-view behavior — so an unseen animation does not run).
    if (config.timelineSource === 'scroll') {
        if (config.actions) diag.warn(PxDiagnosticKind.usage, PxDiagnosticCode.scrollTriggerIgnored);
    } else if (shouldWireOwnTriggers(callbacks)) {
        // The disposer rides on destroy(), so the listeners go when the animator does (§14).
        const detachTriggers = setupEngineTriggers(api, config, diag, callbacks?.playbackListeners, callbacks?.conditionSources);
        const destroyEngine = api.destroy.bind(api);
        api.destroy = () => { detachTriggers(); destroyEngine(); };
    }

    // A progress-based timeline only tracks while the animation is PLAYING — start it
    // (no clock of its own involved; "playing" here means "bound to the timeline").
    if (scrollTimeline) {
        animations.forEach(a => a.play());
    }

    return api;
}
