// @px-area engine
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

import { getAnimatorConfig, PxPlaybackDirection, PxTimelineEngine, type PxDocument, type PxNode } from '@pixodesk/svg-animator-core';
import { calcAnimationValues, normalizeBindings, toDomProps } from '@pixodesk/svg-animator-core/engine';
import { createMotionPathSegments } from '@pixodesk/svg-animator-core/internal';
import { PX_DEFAULT_DURATION_MS, sanitizeAttributeValue } from '@pixodesk/svg-animator-core/internal';
import { toRnPropName, toRnPropValue } from './PxRnPropNames';

/** A prop's value in the form a react-native-svg view takes. @internal */
export type PxRnPropValue = string | number | Array<number>;

/**
 * Sampled animation tracks for ONE element: prop name → per-sample values.
 *
 * The compiler densely samples every animated property through core's
 * `calcAnimationValues` — the exact function the web frames engine renders
 * with — so RN playback is value-identical to the web player. Easing, loops,
 * transform composition, color interpolation and path morphing are all baked
 * into the samples at compile time; the UI-thread worklet only indexes arrays.
 * @internal
 */
export interface PxElementTracks {
    /** Element id (after id regeneration). */
    id: string;
    /** react-native-svg prop name → one value per sample. */
    props: Record<string, Array<PxRnPropValue>>;
    /** The same props as the picture is DRAWN — what shows while nothing plays (`whenIdle: static`). */
    drawn?: Record<string, PxRnPropValue>;
}

/** @internal */
export interface PxCompiledTracks {
    /** Per-iteration duration, ms. */
    duration: number;
    /** Iteration count (Infinity for 'infinite'). */
    iterations: number;
    /** a PxPlaybackDirection */
    direction: PxPlaybackDirection;
    /** Delay before start, ms (positive = wait). */
    delay: number;
    /** WAAPI-style fill mode (default 'forwards'). */
    fill: string;
    /** When true, snap back to the start after a natural finish. */
    resetOnFinish: boolean;
    /** Sample step, ms. */
    stepMs: number;
    /** Number of samples per iteration (>= 2; sample i is at time i*stepMs). */
    sampleCount: number;
    /** Tracks for every animated element. */
    elements: Array<PxElementTracks>;
}

/** @internal */
export interface CompileTracksOptions {
    /** Target sample rate, samples/second. Default 60 (one per frame). */
    sampleRate?: number;
    /** Hard cap on samples per iteration (memory guard). Default 600. */
    maxSamples?: number;
    /**
     * Sample values in the form the NATIVE react-native-svg views expect
     * (currently: `transform` as a 6-number matrix rather than an SVG string).
     *
     * Defaults to `false` — the plain SVG form, which is what react-native-web
     * hands straight to the DOM. Only the component knows the platform, so it
     * decides; every consumer that does not opt in keeps DOM-compatible values.
     */
    native?: boolean;
}



/** What SVG starts from where the file writes no attribute — for the props that have one number for it. A `strokeDasharray` that is
 *  not written draws a whole line: one dash longer than any (Android's dash effect takes no empty list). A colour or a path
 *  not written has no such value (a colour is inherited): the first frame stands in. */
const SVG_START_VALUES: Record<string, PxRnPropValue> = {
    opacity: 1, fillOpacity: 1, strokeOpacity: 1, stopOpacity: 1, floodOpacity: 1,
    strokeWidth: 1, strokeDashoffset: 0, strokeDasharray: [1e6, 0],
    x: 0, y: 0, dx: 0, dy: 0, cx: 0, cy: 0, startOffset: 0,
};
const IDENTITY_MATRIX: ReadonlyArray<number> = [1, 0, 0, 1, 0, 0];

/** The animated props of `node` as it is drawn: its own attribute, else its `style`, else what SVG starts from. */
function drawnValuesOf(node: PxNode | undefined, props: Record<string, Array<PxRnPropValue>>, tag: string | undefined, native: boolean): Record<string, PxRnPropValue> {
    const written = new Map<string, PxRnPropValue>();
    const write = (attrs: Record<string, unknown>): void => {
        const normalized = toDomProps(attrs);
        for (const key of Object.keys(normalized)) {
            const rnProp = toRnPropName(key);
            if (!rnProp || written.has(rnProp) || !(rnProp in props)) continue;
            const value = sanitizeAttributeValue(key, normalized[key]);
            if (value !== undefined) written.set(rnProp, toRnPropValue(rnProp, String(value), tag, native));
        }
    };
    if (node) {
        const { type: _type, children: _children, style, animate: _animate, meta: _meta, effects: _effects, ...attrs } = node;
        write(attrs);
        if (style) write({ ...style });
    }
    const out: Record<string, PxRnPropValue> = {};
    for (const rnProp of Object.keys(props)) {
        const start = rnProp === 'transform' ? (native && tag !== 'svg' ? [...IDENTITY_MATRIX] : '') : SVG_START_VALUES[rnProp];
        out[rnProp] = written.get(rnProp) ?? start ?? props[rnProp][0];
    }
    return out;
}

// @px-importance important
/**
 * Compiles a MATERIALIZED document (run `prepareDocument(doc, { engine: 'native', freshIds: true })`
 * first) into densely sampled per-element tracks.
 * @internal
 */
export function compileTracks(doc: PxDocument, opts?: CompileTracksOptions): PxCompiledTracks {
    const config = getAnimatorConfig(doc) || {};

    const duration = +(config.duration || PX_DEFAULT_DURATION_MS);
    const _iterations = config.iterations;
    let iterations = 1;
    if (typeof _iterations === 'number') iterations = _iterations || 1;
    if (_iterations === 'infinite') iterations = Infinity;
    if (iterations < 1) iterations = 1;

    const native = opts?.native ?? false;
    const sampleRate = opts?.sampleRate ?? 60;
    const maxSamples = opts?.maxSamples ?? 600;
    let sampleCount = Math.max(2, Math.round((duration / 1000) * sampleRate) + 1);
    if (sampleCount > maxSamples) sampleCount = maxSamples;
    const stepMs = duration / (sampleCount - 1);

    const nodeById = new Map<string, PxNode>();
    const indexNodes = (n: PxNode): void => {
        if (n && typeof n.id === 'string') nodeById.set(n.id, n);
        (n?.children ?? []).forEach(indexNodes);
    };
    indexNodes(doc);

    const bindings = normalizeBindings(doc, PxTimelineEngine.js) || [];
    const segments = createMotionPathSegments();   // this compile's own: every element is sampled many times

    const elements: Array<PxElementTracks> = [];
    for (const binding of bindings) {

        const node = nodeById.get(binding.id);
        // `toRnPropValue` needs the tag to leave the root `<Svg>`'s transform as a string (see its `tag` parameter)
        const tag = node ? String(node.type) : undefined;
        const props: Record<string, Array<PxRnPropValue>> = {};
        for (let i = 0; i < sampleCount; i++) {
            const t = i === sampleCount - 1 ? duration : i * stepMs;
            const values = calcAnimationValues(binding.channels, t, segments);
            for (const [attr, value] of Object.entries(values)) {
                const rnProp = toRnPropName(attr);
                if (!rnProp) continue;
                let arr = props[rnProp];
                if (!arr) {
                    arr = props[rnProp] = new Array(sampleCount);
                    // A prop can appear late (e.g. attrs whose first kf is
                    // beyond t=0) — backfill earlier samples with the first
                    // computed value so the array is always fully populated.
                    for (let j = 0; j < i; j++) arr[j] = toRnPropValue(rnProp, value, tag, native);
                }
                arr[i] = toRnPropValue(rnProp, value, tag, native);
            }
        }
        // Forward-fill any holes (attr disappeared from a later sample).
        for (const arr of Object.values(props)) {
            for (let i = 1; i < sampleCount; i++) {
                if (arr[i] === undefined) arr[i] = arr[i - 1];
            }
        }

        if (Object.keys(props).length > 0) {
            elements.push({ id: binding.id, props, drawn: drawnValuesOf(node, props, tag, native) });
        }
    }

    return {
        duration,
        iterations,
        direction: config.direction || PxPlaybackDirection.normal,
        delay: config.delay || 0,
        fill: config.fill ?? 'forwards',
        resetOnFinish: !!config.resetOnFinish,
        stepMs,
        sampleCount,
        elements,
    };
}

/**
 * Wire prop → the prop name the NATIVE view actually declares.
 *
 * react-native-svg's JS layer renames some props on the way down: a
 * `transform` (string or matrix) is parsed by `extractProps` and handed to the
 * native component as `matrix` — the Fabric spec has no `transform` prop at
 * all. Values sent through reanimated's animated-props path skip that JS
 * rename, so they must already use the native name or the native view drops
 * them silently. This is ONLY for the animated path; plain React renders still
 * go through the JS layer and must keep the wire name.
 */
export const NATIVE_PROP_NAME: Record<string, string> = {
    transform: 'matrix',
};

/** The place of a playback that is at rest, ms: a hair before its start — what moves on from there shows the first frame. @internal */
export const REST_MS = -0.001;

/** Not a frame: the picture as it is drawn ({@link frameOfRun}). @internal */
export const DRAWN_FRAME = -1e9;

/**
 * The frame a place on the whole playback shows, ms within one iteration — core's `iterationTimeOf` as a worklet (the UI
 * thread cannot call core). `evenBack` / `oddBack`: whether the 1st, 3rd … and the 2nd, 4th … pass play backwards.
 * `restsDrawn`: at rest ({@link REST_MS}) it is no frame but the drawing ({@link DRAWN_FRAME}) — `whenIdle: static`.
 * @internal
 */
export function frameOfRun(runMs: number, durationMs: number, evenBack: boolean, oddBack: boolean, restsDrawn = false): number {
    'worklet';
    if (restsDrawn && runMs <= REST_MS) return DRAWN_FRAME;
    if (!(durationMs > 0) || !(runMs > 0)) return evenBack ? durationMs : 0;
    // the end of a pass belongs to it; the hair's breadth: 3 × duration ÷ duration may come out a little above 3
    const pass = Math.max(Math.ceil(runMs / durationMs - 1e-9) - 1, 0);
    const local = Math.min(Math.max(runMs - pass * durationMs, 0), durationMs);
    return (pass % 2 === 0 ? evenBack : oddBack) ? durationMs - local : local;
}

/** Longer than an app lives (30 years), ms. */
const NEVER_MS = 1e12;

/** How far an endless playback moves: the end of an odd pass — where one pass ends, for a phone that skips the movement
 *  (reduced motion). @internal */
export function endlessRunMs(durationMs: number): number {
    return (2 * Math.ceil(NEVER_MS / 2 / durationMs) + 1) * durationMs;
}

/**
 * Worklet-safe sample lookup: returns the per-prop values at time `tMs`
 * (already mapped into a single iteration by the caller) — at {@link DRAWN_FRAME} the values as drawn. Kept deliberately
 * trivial — runs on the UI thread every frame.
 *
 * `native = true` applies {@link NATIVE_PROP_NAME} — pass it only on the
 * reanimated animated-props path of a real device. Props that are applied by
 * re-rendering through React (and therefore still pass through react-native-svg's
 * JS layer), and every value on the web, must keep the wire name.
 * @internal
 */
export function sampleProps(
    tracks: PxElementTracks,
    tMs: number,
    stepMs: number,
    sampleCount: number,
    native = false
): Record<string, PxRnPropValue> {
    'worklet';
    const out: Record<string, PxRnPropValue> = {};
    // Defensive: this runs on the UI thread, where a throw is a hard crash
    // with no React boundary to catch it.
    if (!tracks || !tracks.props || !(stepMs > 0)) return out;

    const drawn = tMs <= DRAWN_FRAME ? tracks.drawn : undefined;
    let idx = Math.round(tMs / stepMs);
    if (idx < 0) idx = 0;
    if (idx >= sampleCount) idx = sampleCount - 1;
    for (const key in tracks.props) {
        const values = tracks.props[key];
        if (!values) continue;
        const value = drawn && drawn[key] !== undefined ? drawn[key] : values[idx];
        if (value === undefined) continue;
        const name = native && key === 'transform' ? 'matrix' : key;
        out[name] = value;
    }
    return out;
}
