// @px-area engine
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// Scroll-timeline PROGRESS MATH — pure functions, no DOM. The reference implementation for `timeline: { type: 'scroll' }`
// when the player measures by itself (`engine: 'js'`, `smoothing`, and the fallback of `auto`): the DOM driver in
// svg-animator-web measures rects and offsets and calls in here. The seven moment words are the same points as the
// browser's own range names (`cssRangeOfMoment`), so both engines agree.

import { clamp, PX_DEFAULT_DURATION_MS } from '../util/PxAnimatorUtil';
import type { PxAnimatorRuntimeConfig } from '../format/PxAnimatorTypes';
import { clampShare, followsElement, PxScrollAxis, PxScrollMoment, scrollLineShare, type PxScrollMomentSettings, type PxScrollSettings } from '../format/PxAnimatorConstants';


/** Is this document scroll-driven? (`animator.timelineSource === 'scroll'`) @internal */
export function isScrollTimeline(config: PxAnimatorRuntimeConfig | undefined): boolean {
    return config?.timelineSource === 'scroll';
}

/**
 * The seek-space length (ms) a scroll progress of 1 maps to: duration × finite
 * iterations. `'infinite'` is meaningless on a finite progress timeline (see design doc
 * D4) — treated as 1 with the read-side warning left to the consumer.
 * @internal
 */
export function scrollTotalDurationMs(config: PxAnimatorRuntimeConfig | undefined): number {
    const duration = (typeof config?.duration === 'number' && config.duration > 0)
        ? config.duration : PX_DEFAULT_DURATION_MS;
    const iterations = (typeof config?.iterations === 'number' && config.iterations > 0)
        ? config.iterations : 1;
    return duration * iterations;
}

/** The two default moments of a scroll timeline — what an absent `firstFrameWhen` / `lastFrameWhen` means:
 *  `appears` → `gone` for an element, the held stretch `fullyIn` → `startsToLeave` when held, the whole scroll
 *  otherwise. @internal */
export function scrollDefaultMoments(scroll: PxScrollSettings | undefined): [PxScrollMomentSettings, PxScrollMomentSettings] {
    if (scroll?.holdOnScreen) return [{ moment: PxScrollMoment.fullyIn }, { moment: PxScrollMoment.startsToLeave }];
    if (!followsElement(scroll?.follows)) return [{ scrolled: 0 }, { scrolled: 1 }];
    return [{ moment: PxScrollMoment.appears }, { moment: PxScrollMoment.gone }];
}

/** The moment a scroll timeline uses for one end: the file's, when it fits what is followed — a word or an exact
 *  place for an element, a share scrolled for a scroll, a distance after the first frame (the last frame, either kind,
 *  1.52) — else the default. @internal */
export function scrollMomentFor(scroll: PxScrollSettings | undefined, end: 'first' | 'last'): PxScrollMomentSettings {
    const [first, last] = scrollDefaultMoments(scroll);
    const given = end === 'first' ? scroll?.firstFrameWhen : scroll?.lastFrameWhen;
    const fallback = end === 'first' ? first : last;
    if (!given) return fallback;
    if (given.scrolledBy !== undefined) return end === 'last' && given.scrolledBy > 0 ? given : fallback;
    const ofElement = scroll?.holdOnScreen || followsElement(scroll?.follows);
    const fits = ofElement ? given.scrolled === undefined : given.scrolled !== undefined;
    return fits ? given : fallback;
}

/** The px of scrolling one pass takes when the last frame is a distance after the first (`{ scrolledBy }`, 1.52) —
 *  `undefined` otherwise. @internal */
export function scrollRepeatPx(scroll: PxScrollSettings | undefined): number | undefined {
    const last = scroll?.lastFrameWhen;
    return last?.scrolledBy !== undefined && last.scrolledBy > 0 ? last.scrolledBy : undefined;
}

/** Passes closer than this to a whole one are taken as it. */
const PASS_EPSILON = 1e-9;

/** How a number of passes since the first frame becomes the progress the engines seek to (`× duration × iterations`):
 *  finite `iterations` — held before the first pass and after the last; `'infinite'` — the place inside the current pass,
 *  before the first frame too (1.52). @internal */
export function scrollProgressOfPasses(passes: number, iterations: number | 'infinite' | undefined): number {
    if (iterations === 'infinite') {
        const place = passes - Math.floor(passes);
        // a hair below a whole pass is its start — the arithmetic of the moments, not a place the scrolling reached
        return place > 1 - PASS_EPSILON ? 0 : place;
    }
    const count = typeof iterations === 'number' && iterations > 0 ? iterations : 1;
    return clamp(passes / count, 0, 1);
}

/**
 * Where a moment happens on an element's journey, in `u`-space: `u` = the distance scrolled since the element's start
 * edge reached the screen's end edge — 0 when it is about to appear, `size + screen` when it is gone. The seven words
 * adapt to the size (an element taller than the screen is `fullyIn` once it fills it); an exact place is literal: the
 * line `element` of the element at the line `screen` of the screen, `u = (1 − screen) × screenSize + element × size`.
 * @internal
 */
export function scrollMomentU(moment: PxScrollMomentSettings, subjectSize: number, scrollportSize: number): number {
    const s = subjectSize, vp = scrollportSize;
    switch (moment.moment) {
        case PxScrollMoment.appears: return 0;
        case PxScrollMoment.halfIn: return Math.min(s, vp) / 2;
        case PxScrollMoment.fullyIn: return Math.min(s, vp);
        case PxScrollMoment.centered: return (s + vp) / 2;
        case PxScrollMoment.startsToLeave: return Math.max(s, vp);
        case PxScrollMoment.halfOut: return Math.max(s, vp) + Math.min(s, vp) / 2;
        case PxScrollMoment.gone: return s + vp;
    }
    const element = clampShare(scrollLineShare(moment.domElement, 0));
    const screen = clampShare(scrollLineShare(moment.screen, 1));
    return (1 - screen) * vp + element * s;
}

/** Progress 0..1 between two points: taken in scroll order (two points that come out reversed are swapped — nothing
 *  ever jumps); a stretch of no length steps from 0 to 1 at its point. */
function progressBetween(at: number, a: number, b: number): number {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    if (hi <= lo) return at >= hi ? 1 : 0;
    return clamp((at - lo) / (hi - lo), 0, 1);
}

/**
 * Progress ∈ [0, 1] of a scroll timeline that follows an ELEMENT across the screen. With a distance as the last frame
 * (`{ scrolledBy }`, 1.52) the passes are counted from the first frame instead — see {@link scrollProgressOfPasses}.
 *
 * @param subjectStart   the followed element's start edge in screen coordinates (`rect.top − screenRect.top`)
 * @param subjectSize    its size on the axis
 * @param scrollportSize the screen's size on the axis
 * @internal
 */
export function scrollViewProgress(
    subjectStart: number, subjectSize: number, scrollportSize: number, scroll: PxScrollSettings | undefined,
    iterations?: number | 'infinite',
): number {
    const u = scrollportSize - subjectStart;
    const a = scrollMomentU(scrollMomentFor(scroll, 'first'), subjectSize, scrollportSize);
    const repeat = scrollRepeatPx(scroll);
    if (repeat !== undefined) return scrollProgressOfPasses((u - a) / repeat, iterations);
    const b = scrollMomentU(scrollMomentFor(scroll, 'last'), subjectSize, scrollportSize);
    return progressBetween(u, a, b);
}

/**
 * Progress ∈ [0, 1] of a scroll timeline that follows how far something is SCROLLED, between the two shares.
 * `maxOffset === 0` (nothing to scroll) reports 1, matching the CSS spec's rule that a zero-length timeline is at 100%.
 * @internal
 */
export function scrollOffsetProgress(offset: number, maxOffset: number, scroll: PxScrollSettings | undefined, iterations?: number | 'infinite'): number {
    const repeat = scrollRepeatPx(scroll);
    if (repeat !== undefined) {
        // px from the first frame's share of the scroll, one pass per `repeat` px (1.52)
        const startPx = clampShare(scrollMomentFor(scroll, 'first').scrolled ?? 0) * Math.max(0, maxOffset);
        return scrollProgressOfPasses((offset - startPx) / repeat, iterations);
    }
    const raw = maxOffset > 0 ? clamp(offset / maxOffset, 0, 1) : 1;
    const start = clampShare(scrollMomentFor(scroll, 'first').scrolled ?? 0);
    const end = clampShare(scrollMomentFor(scroll, 'last').scrolled ?? 1);
    return progressBetween(raw, start, end);
}

/**
 * The physical axis: `vertical` → `y`, `horizontal` → `x`; absent = the way the page scrolls — vertical in
 * horizontal writing (the default), horizontal in vertical writing modes.
 * @internal
 */
export function scrollResolveAxis(axis: PxScrollAxis | undefined, writingMode: string | undefined): 'x' | 'y' {
    if (axis === PxScrollAxis.vertical) return 'y';
    if (axis === PxScrollAxis.horizontal) return 'x';
    const verticalWriting = !!writingMode && writingMode.startsWith('vertical');
    return verticalWriting ? 'x' : 'y';
}

/** An exponential ease only approaches its target: the last sliver (0.1 % of progress — 1 ms of a 1 s animation) is
 *  snapped, so a frame loop ends instead of idling. */
const SMOOTHING_SETTLE = 0.001;

/**
 * One step of `smoothing` (GSAP's `scrub: <seconds>`): the shown progress chases the measured one over `dtSec`,
 * frame-rate independent, and lands exactly once it is near. `smoothingSec` ≤ 0 → the target at once.
 * @internal
 */
export function scrollSmoothedStep(shown: number, target: number, dtSec: number, smoothingSec: number): number {
    if (smoothingSec <= 0) return target;
    const next = shown + (target - shown) * (1 - Math.exp(-dtSec / smoothingSec));
    return Math.abs(target - next) < SMOOTHING_SETTLE ? target : next;
}
