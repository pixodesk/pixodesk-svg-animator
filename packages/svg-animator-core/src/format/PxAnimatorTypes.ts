// @px-area validation
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

import type { KeysMatch, PxInfer, PxSchema, PxValidationContext, PxValidationFinding, PxRemoveIndex } from '../schema/PxSchema';
import { implementsInterface, px, PxValidationFindingKind, reportValidationError } from '../schema/PxSchema';
// Constants live in their own module so importing one does not pull the schema engine
// in; re-exported here so this module's public surface is unchanged. See there.
export * from './PxAnimatorConstants';
import { getAnimatorConfig, INTERNAL_ATTRS, isPxDocument, PX_DEFAULT_DURATION_MS, PX_DEFAULT_ITERATIONS, PX_DEFAULT_UNITS_PER_EM, PX_TRANSFORM_PART_KEYS, PX_PLAYBACK_DEFAULTS, PxTimelineEngineSetting, PxCloneOmit, PxPathOverflow, PxGradientSpreadMethod, PxGradientType, PxLengthAdjust, PxEasingType, PxLoopRepeatAt, PxLoopDirection, PxMaskType, PxTextPathMethod, PxTextPathSpacing, PxStrokeTrimSubPaths, PxUnits,
    followsElement, PX_SCROLL_MOMENT_ORDER,
    // Wire enums named in review §2.7 — used as VALUES by the schemas below.
    PxAlongPathMode, PxFillMode, PxStopPlaybackBehavior, PxWhenFinished, PxOutOfViewBehavior, PxWhenIdle, PxHoldAt, PxPlaybackDirection,
    PxScrollAxis, PxScrollFollows, PxScrollLine, PxScrollMoment, PxTriggerEvent, PxTriggerList, allowedTriggerEvents, PxValueKind, PxVariableType,
    PX_ACTION_EVENTS, PX_ALL_TRIGGER_EVENTS, PX_STEP_EVENTS, PxFlowAction, PxTimelineAction, PxVariableAction, PxTransitionStart, PxSameAttribute, PxTransitionStepState, PxNextStepStart, PxIfInterrupted, type PxActionEvent } from './PxAnimatorConstants';
import type { PxActionName, PxPlaybackState, PxScrollSettings, PxTimelineEngine, PxTransformPartKey } from './PxAnimatorConstants';
// Version stamps are parsed by the reader's own parser (review §2.10) so the validator and the
// reader can never disagree on what counts as a stamp. `PxWireVersion` imports only
// `PxSchemaVersion`, so this edge creates no cycle.
import { parseWireVersion } from '../version/PxWireVersion';
import { animatorOf } from './PxDocStage';
// Variables (schema 1.27): the validator checks the document with every binding replaced by its default, plus the
// bindings themselves. These modules import only TYPES from here, so the edges create no cycle.
import { isVariableName, variableNameKey, type PxFormulaProblem, type PxVariableValue } from '../variables/PxFormula';
import type { PxVariablesApi } from '../variables/PxVariablesRuntime';
import type { PxFlowHandle, PxFlowRuntime } from '../playback/PxFlows';
import { collectBindingSites, firstKeyframeValue, formulaResultTypeOf, isAnimatedVariableValue, isKeyframeSite, isPerFrameVariable, isTimelineSettingSite, nodeAtPath, predefinedVariableOf, resolveVariableBindings, variableDefaultFits, viewBoxCenterOf, type PxBindingSite } from '../variables/PxVariableBindings';
// The diagnostics channel's payload, named by `PxEngineCallbacks` below (review §5).
// `PxDiagnostics` imports nothing, so this edge creates no cycle either.
import type { PxDiagnosticKind, PxDiagnosticsConfig } from '../playback/PxDiagnostics';

// ============================================================================
// EASING
// ============================================================================

/** A step easing (1.41) — the value holds until the next keyframe, then jumps to it (`{ "type": "step" }`). @public */
export interface _PxStepEasing {
    type: typeof PxEasingType.step;
}

/** @public @advanced */
export const PxStepEasingSchema = implementsInterface<_PxStepEasing>()(px.object({
    type: px.literal(PxEasingType.step),
}));
/** @public */
export type PxStepEasing = PxInfer<typeof PxStepEasingSchema>;

/** An easing itself — a cubic bezier `[x1, y1, x2, y2]` or an easing object ({@link PxEasingType}, 1.41). @public @advanced */
export const PxEasingSchema = px.union([
    px.tuple([px.number(), px.number(), px.number(), px.number()] as const),
    PxStepEasingSchema,
]);
/** @public */
export type PxEasing = PxInfer<typeof PxEasingSchema>;

/**
 * Easing function definition.
 * Can be a named reference to a predefined easing, a cubic-bezier array [x1, y1, x2, y2] or an easing object (1.41).
 *
 * @example "ease-in" | [0.68, -0.55, 0.265, 1.55] | { "type": "step" }
 *
 * `string | [x1, y1, x2, y2] | { type: 'step' }`
 * @public @advanced
 */
export const PxEasingOrRefSchema = px.union([
    px.string(),
    px.tuple([px.number(), px.number(), px.number(), px.number()] as const),
    PxStepEasingSchema,
]);

/**
 * Easing function definition.
 * Can be a named reference to a predefined easing or a cubic-bezier array [x1, y1, x2, y2].
 *
 * @example "ease-in" | "easeOut" | [0.68, -0.55, 0.265, 1.55]
 */
export type PxEasingOrRef = PxInfer<typeof PxEasingOrRefSchema>;


// ============================================================================
// KEYFRAME
// ============================================================================

/**
 * A single animation keyframe defining the state at a specific point in time.
 *
 * THE AUTHORED FORM: `time` / `value` / `easing` / `tangentIn` / `tangentOut`.
 * Locked to `PxKeyframeSchema` by the `KeysMatch` assertion below, so this interface and the
 * validator cannot drift apart. The compiled form ({@link PxCompiledKeyframe}) uses the same keys.
 */
export interface _PxKeyframe {

    /** Timestamp in milliseconds from animation start */
    time?: number;

    /** The value of the animated property at this keyframe */
    value?: _PxKeyframeValue;

    /** Easing function applied to the interval from this keyframe to the next */
    easing?: PxEasingOrRef;

    /**
     * Outgoing spatial tangent `[dx, dy]` for motion-along-path interpolation
     * (translate animations only).
     *
     * Stored as a *delta relative to* this keyframe's translate position —
     * the cubic Bezier segment between this kf and the next is built from
     * `(P0=value, P1=value+tangentOut, P2=next.value+next.tangentIn, P3=next.value)`.
     *
     * Defined when the segment leaving this keyframe is curved.
     */
    tangentOut?: [number, number];

    /**
     * Incoming spatial tangent `[dx, dy]` for motion-along-path interpolation
     * (translate animations only). Delta relative to this keyframe's translate
     * position. See `tangentOut` for the segment construction.
     *
     * Defined when the segment arriving at this keyframe is curved.
     */
    tangentIn?: [number, number];

}

/**
 * Allowed shapes for a single keyframe `value` across the wire schema:
 *  - `number`                       — scalar properties (rotate-degree, opacity, offset-distance, …)
 *  - `Array<number>`                — vector properties (translate `[x,y]`, scale `[sx,sy]`, stroke-dasharray, RGBA …)
 *  - `string`                       — color (hex / `url(#…)` / named) and other string-valued props
 *  - `PxTransformParts`             — unified body `transform` parts record
 *                                     `{translate, rotate, scale, origin}`
 *  - `{ paths: Array<PxBezierPath> }` — animated SVG path `d` value
 *  - `Array<PxGradientStop>`        — gradient `stops` timeline (each kf value is
 *                                     the FULL `[{offset, color}, …]` snapshot)
 *
 * Plugged into `PxKeyframeSchema.value` / `.v` — every keyframe value on the
 * wire is validated against this union. The inferred TS type of `PxKeyframe`
 * stays permissive (`value?: any` via the generic default) so the duck-typed
 * interpolator code in `PxDefinitions.ts` (`prevV?.paths`,
 * `Array.isArray(prevV)`, …) keeps working without per-shape narrowing.
 */
export type _PxKeyframeValue =
    | string
    | number
    | Array<number>
    | PxTransformParts
    | { pathData: string }
    | Array<_PxGradientStop>;

// `string | number | Array<number> | PxTransformParts | { pathData: string }`
//
// `{ pathData: "M…" }` is the ONE form for animated path geometry: a single `d` string
// (a compound shape is one string with several `M…` sub-paths). The Lottie-style
// `{ paths: [{v,i,o,c}] }` array was retired 2026-09-11 — it lives on only as the
// interpolator's INTERNAL shape (`normalizePathValue` in `PxDefinitions.ts`).
//
// `PxTransformPartsSchema` is declared later in this file — `px.lazy` defers the lookup
// until validation time so the declarations stay in narrative order without a TDZ at load.
/** The `{pathData}` keyframe value of an animated path `d`. @internal */
export const PxPathDataValueSchema = px.object({ pathData: px.string() });

/** @public @advanced */
export const PxKeyframeValueSchema = implementsInterface<_PxKeyframeValue>()(px.union([
    px.string(), // e.g. for colors
    px.number(),
    px.array(px.number()),
    // ORDER LAW: the key-discriminated object shape (`{pathData}`) comes BEFORE the
    // all-optional transform-parts record. In default (non-strict) mode that record accepts
    // ANY object (every key optional, unknown keys ignored), so listing it earlier made
    // Union.sanitize route `{pathData}` values into it and strip them to `{}` —
    // silent morph-data loss (repro: the editor's keyframeValueSanitize spec). Validity is
    // order-independent (`some()`); only sanitize routing depends on this order.
    PxPathDataValueSchema,
    // Gradient `stops` timeline — each kf value is the full stops-array snapshot.
    px.lazy<Array<_PxGradientStop>>(() => px.array(PxGradientStopSchema), []),
    px.lazy<PxTransformParts>(() => PxTransformPartsSchema, {}),
]));

/** A single keyframe `value` — union of all wire-allowed shapes. */
export type PxKeyframeValue = PxInfer<typeof PxKeyframeValueSchema>;

// `{ time?:number, t?:number, value?:PxKeyframeValue, v?:PxKeyframeValue,
//    easing?:Easing, e?:Easing, tangentOut?:[dx,dy], tangentIn?:[dx,dy] }`
//
// `value` / `v` validate against {@link PxKeyframeValueSchema} — malformed
// keyframe values are now schema errors instead of passing as `px.any()`
// (SCHEMA-DESIGN I-5). The `_PxKeyframe` interface keeps `value?: any` (and
// `PxKeyframe<T = any>` its generic default) so the duck-typed interpolator
// access in `PxDefinitions.ts` stays untyped-permissive at compile time.
// LONG SPELLINGS ONLY (review §1.2/§6.1): the short aliases (`t`/`v`/`e`/`to`/`ti`)
// were removed outright — one clear spelling, no mixing ambiguity.
/** @public @advanced */
export const PxKeyframeSchema = implementsInterface<_PxKeyframe>()(px.object({
    time: px.number().optional(),
    value: PxKeyframeValueSchema.optional(),
    easing: PxEasingOrRefSchema.optional(),
    tangentOut: px.tuple([px.number(), px.number()] as const).optional(),
    tangentIn: px.tuple([px.number(), px.number()] as const).optional(),
    // (`selected` — editor timeline-selection UI state — was REMOVED from the wire
    // (review §1.3): editor data lives under `meta`. The editor still carries it on
    // its internal COPY-PASTE payload, which never validates against this schema.)
}));

/**
 * A single animation keyframe defining the state at a specific point in time.
 *
 * Generic over the keyframe `value` type for callers that know the per-property
 * value shape (e.g. `PxKeyframe<PxVec2>` in the effect appliers). Defaults to
 * `any`, matching the schema (`value` is stored as `px.any()` on the wire).
 * @public
 */
// The authored type, generic over the value type.
export type PxKeyframe<T = unknown> = Omit<_PxKeyframe, 'value'> & { value?: T };
// Locks the interface to the schema at the default instantiation.
const _ck_PxKeyframe: KeysMatch<PxInfer<typeof PxKeyframeSchema>, _PxKeyframe> = true;


// ============================================================================
// LOOP
// ============================================================================

/**
 * Defines how a property's keyframe animation is extended beyond its defined keyframe range
 * by continuously repeating a chosen segment of the sequence.
 *
 * The repeated segment is a contiguous run of keyframe *intervals* (gaps between consecutive
 * keyframes). Which end of the sequence is repeated is controlled by `before`, and whether
 * each repetition plays in the same direction or alternates is controlled by `alternate`.
 *
 * **Relationship to `animator.iterations`**
 *
 * `PxLoop` and `animator.iterations` are independent mechanisms operating at different levels:
 *
 * - `PxLoop` is a **pre-processing step**: it expands the property's keyframe list to fill the
 *   full `animator.duration` before any playback begins. The runtime sees a single, fully
 *   expanded keyframe sequence — it has no knowledge of the loop.
 *
 * - `animator.iterations` repeats the **entire document timeline** (all properties, all
 *   elements) as a unit, after the expanded keyframes are already in place.
 *
 * The two compose independently: a property with `loop: true` inside a document with
 * `iterations: "infinite"` will cycle its own segment within each document iteration, and
 * that iteration will itself repeat forever — loop-within-loop.
 */
export interface _PxLoop {

    /**
     * Number of keyframe intervals (gaps between consecutive keyframes) that form the repeating
     * segment.
     *
     * - `undefined` → the entire keyframe sequence is used as the loop segment.
     * - `N`         → only the first `N` intervals (when `repeatAt: 'start'`) or the last `N`
     *                 intervals (when `repeatAt: 'end'`) are looped. Clamped to `[1, keyframes.length - 1]`.
     */
    segmentCount?: number;

    /**
     * Which end of the keyframe sequence the repetition fills — see {@link PxLoopRepeatAt}.
     * `'start'` repeats ahead of the first keyframe (intro loop); `'end'` (default)
     * repeats past the last (idle/outro loop).
     */
    repeatAt?: PxLoopRepeatAt;

    /**
     * How successive repetitions play — see {@link PxLoopDirection}.
     *
     * - `'normal'` (default) → **cycle**: every repetition replays the segment the same way round.
     * - `'alternate'`        → **ping-pong**: repetitions alternate forward and backward
     *                          (even repetitions play forward, odd ones in reverse).
     */
    direction?: PxLoopDirection;
}

// `{ segmentCount?:number, repeatAt?:'start'|'end', direction?:'normal'|'alternate' }`
/** @public @advanced */
export const PxLoopSchema = implementsInterface<_PxLoop>()(px.object({
    segmentCount: px.number().optional(),
    repeatAt: px.enum([PxLoopRepeatAt.start, PxLoopRepeatAt.end] as const, PxLoopRepeatAt.end).optional(),
    direction: px.enum([PxLoopDirection.normal, PxLoopDirection.alternate] as const, PxLoopDirection.normal).optional(),
}));

/**
 * Defines how a property's keyframe animation is extended beyond its defined keyframe range
 * by continuously repeating a chosen segment of the sequence.
 * @public
 */
export type PxLoop = PxInfer<typeof PxLoopSchema>;
const _ck_PxLoop: KeysMatch<PxLoop, _PxLoop> = true; // the key sets are identical


// ============================================================================
// PROPERTY ANIMATION
// ============================================================================

/**
 * Animation definition for a single CSS/SVG property.
 * Contains an array of keyframes that define how the property changes over time.
 */
export interface _PxPropertyAnimation {

    /**
     * Optional static / base value for the animated property.
     *
     * Two uses:
     *  - structured static: `{value}` with no keyframes is the static form of
     *    the universal animatable pattern (`PxAnimatable<T>`);
     *  - base + keyframes: when both are present, `value` is the baseline the
     *    animation starts from. For most properties keyframe values are
     *    complete and `value` is just the pre-tick DOM baseline; slots with
     *    patch semantics (the editor's extended-d `shape` effect) merge each
     *    keyframe's partial value over this base.
     */
    value?: _PxKeyframeValue;

    /** Array of keyframes defining the animation timeline */
    keyframes?: Array<_PxKeyframe>;

    /**
     * Optional loop configuration. When set, the keyframe sequence is expanded at pre-processing
     * time to fill the gap between the keyframe range and `animator.duration` by repeating a
     * chosen segment. `true` is shorthand for the default {@link PxLoop} (loop the last segment
     * after the final keyframe, cycling forward). See {@link PxLoop} for details.
     *
     * Note: this operates independently of `animator.iterations` — see {@link _PxLoop} for the
     * interaction between the two.
     */
    loop?: PxLoop | boolean;

    /**
     * Motion-along-path "auto-orient" flag. Only meaningful for translate
     * animations whose keyframes carry spatial tangents (`tangentIn` /
     * `tangentOut`): when true, the element rotates so its local X axis aligns
     * with the path tangent at the current position. The rotation is computed
     * from the cubic-Bezier derivative at the eased progress along the
     * arc-length-parametrised segment.
     */
    autoOrient?: boolean;

    /**
     * How a motion-along-path `transform` animation is RENDERED: `'sampled'` (default,
     * absent) — the path is pre-sampled into plain transform keyframes;
     * `'offsetPath'` — the browser drives it as a CSS Motion Path (`offset-path` /
     * `offset-distance`). Written by the editor, consumed by `materializeAllInTree`.
     */
    alongPathMode?: 'sampled' | 'offsetPath';

    /**
     * What the attribute does on each of the file's timelines (2026-11-20) — one entry per timeline, by its `id`: its
     * `keyframes`, from that timeline's time 0. A file with one timeline needs no id and keeps the plain `keyframes`
     * above; with several, every timeline has an id and every keyframe list is here (2026-11-26 — plain `keyframes`
     * beside a timeline with no id still play as its, reported as `unnamedAmongSeveral`). On a timeline with no keyframes
     * for it, the attribute has the node's own value.
     */
    byTimeline?: Array<_PxTimelineTrack>;
}

/**
 * One timeline's track of an attribute — an entry of {@link _PxPropertyAnimation.byTimeline} (2026-11-20). The same
 * keys as the plain animation, plus the timeline it is on.
 * @public
 */
export interface _PxTimelineTrack {
    /** The timeline's `id` — one of `animator.timelines`. */
    timeline: string;
    /** The attribute's LOCAL value on this timeline — static, held over its whole time (1.39); with `keyframes`, they play. */
    value?: _PxKeyframeValue;
    keyframes?: Array<_PxKeyframe>;
    loop?: PxLoop | boolean;
    autoOrient?: boolean;
    alongPathMode?: 'sampled' | 'offsetPath';
}

/** @public @advanced */
export const PxTimelineTrackSchema = implementsInterface<_PxTimelineTrack>()(px.object({
    timeline: px.string(),
    value: PxKeyframeValueSchema.optional(),
    keyframes: px.array(PxKeyframeSchema).optional(),
    loop: px.union([PxLoopSchema, px.boolean()]).optional(),
    autoOrient: px.boolean().optional(),
    alongPathMode: px.enum([PxAlongPathMode.sampled, PxAlongPathMode.offsetPath] as const, PxAlongPathMode.sampled).optional(),
}));
/** @public */
export type PxTimelineTrack = PxInfer<typeof PxTimelineTrackSchema>;
const _ck_PxTimelineTrack: KeysMatch<PxTimelineTrack, _PxTimelineTrack> = true;

// `{ value?:KeyframeValue, keyframes?:Keyframe[], loop?:Loop|boolean, autoOrient?:bool, alongPathMode?:'sampled'|'offsetPath', byTimeline?:TimelineTrack[] }`
// (the `kfs` alias was removed outright — review §1.2/§6.1: one spelling only)
/** @public @advanced */
export const PxPropertyAnimationSchema = implementsInterface<_PxPropertyAnimation>()(px.object({
    value: PxKeyframeValueSchema.optional(),
    keyframes: px.array(PxKeyframeSchema).optional(),
    loop: px.union([PxLoopSchema, px.boolean()]).optional(),
    autoOrient: px.boolean().optional(),
    alongPathMode: px.enum([PxAlongPathMode.sampled, PxAlongPathMode.offsetPath] as const, PxAlongPathMode.sampled).optional(),
    byTimeline: px.array(PxTimelineTrackSchema).optional(),
}));

/** Animation definition for a single CSS/SVG property — the authored form. @public */
export type PxPropertyAnimation = _PxPropertyAnimation;
// KeysMatch compares only the KEY SETS, so it still locks the schema to the interface even
// though the two disagree about the VALUE type of `keyframes` (above). Worth having here in
// particular: this is the object that carried the `kfs` alias until it was deleted.
const _ck_PxPropertyAnimation: KeysMatch<PxInfer<typeof PxPropertyAnimationSchema>, _PxPropertyAnimation> = true;


/**
 * Record of transform parts forming a single transform `value`. Each present
 * key contributes one segment of the composed CSS transform string at render /
 * interpolation time, in the canonical order
 * `translate, translate(+origin), rotate, scale, translate(-origin)`.
 *
 * `origin` is meaningful only when `rotate` or `scale` is also present in the
 * same record — see "When does origin belong inside a keyframe value?" in
 * `file-format-remaining-design-issues2.md`.
 */
export interface _PxTransformParts {

    /** Translation offset `[x, y]` in user units. */
    translate?: [number, number];

    /** Rotation in degrees. */
    rotate?: number;

    /** Skew (skewX) in degrees, pivoting at `origin` — composed between `rotate`
     *  and `scale` (matches Lottie's transform order). */
    skew?: number;

    /** Scale factor `[sx, sy]`. */
    scale?: [number, number];

    /**
     * Pivot for rotate / scale `[x, y]`. Only meaningful alongside `rotate` or
     * `scale` in the same record.
     */
    origin?: [number, number];
}

// `{ translate?:[x,y], rotate?:deg, skew?:deg, scale?:[sx,sy], origin?:[x,y] }`
/** @public @advanced */
export const PxTransformPartsSchema = implementsInterface<_PxTransformParts>()(px.object({
    translate: px.tuple([px.number(), px.number()] as const).optional(),
    rotate: px.number().optional(),
    skew: px.number().optional(),
    scale: px.tuple([px.number(), px.number()] as const).optional(),
    origin: px.tuple([px.number(), px.number()] as const).optional(),
}));

/** Record of transform parts forming a single transform `value`. @public */
export type PxTransformParts = PxInfer<typeof PxTransformPartsSchema>;
const _ck_PxTransformParts: KeysMatch<PxTransformParts, _PxTransformParts> = true; // the key sets are identical

/** The structured-static wrapper `{value: parts}` of a `transform` slot (legacy beside the bare record). @internal */
export const PxTransformValueWrapperSchema = px.object({ value: PxTransformPartsSchema });

/**
 * Unified `transform` slot value. Valid shapes:
 *
 * - **Bare parts record** — `{translate:[100,100], rotate:45, scale:[1.5,1.5],
 *   origin:[25,25]}` — THE canonical lightweight static (SCHEMA-DESIGN §2/S1):
 *   the authored parts verbatim, the exact record grammar animated keyframe
 *   values use. Unambiguous because a body attr never carries animation — that
 *   lives in the parallel `animate` channel (R2); the parts keys are disjoint
 *   from the animation-wrapper keys.
 * - **SVG transform string** — `"translate(125,125)rotate(45)…translate(-25,-25)"`.
 *   The pre-rendered/browser form (origin baked into a pivot sandwich) and the
 *   foreign-SVG import path. Read forever.
 * - **Structured static** — `{value: PxTransformParts}`. Read-accepted legacy
 *   spelling of the record.
 * - **Animated** — `{keyframes: [{time, value: PxTransformParts, …}, …]}`.
 *   Legacy inline form (the editor writes the `animate` channel instead).
 *
 * Replaces the earlier convention of putting each animated transform part
 * under its own top-level attribute name (`translate`, `rotate`, `scale`,
 * `origin`).
 * @public @advanced
 */
export const PxTransformValueSchema = px.union([
    px.string(),
    PxTransformPartsSchema,
    PxTransformValueWrapperSchema,
    PxPropertyAnimationSchema,
]);

/** Unified `transform` slot value: string | structured static | animated. @public */
export type PxTransformValue = PxInfer<typeof PxTransformValueSchema>;


// ============================================================================
// COMPILED ANIMATION — the low layer
// ============================================================================
//
// What the `plain` stage lowers every `animate` entry to, and what the engines play. The same
// keyframe keys as the authored form; the values are typed by `kind` and nothing is left to
// resolve: no `loop`, no named easing, `time` required, times in content ms. An entry is
// all authored or all compiled. The editor writes the authored form only.

/** A resolved cubic-bezier easing `[x1, y1, x2, y2]` — the only easing a compiled keyframe carries. @public @advanced */
export const PxCubicBezierSchema = px.tuple([px.number(), px.number(), px.number(), px.number()] as const);

/** A resolved cubic-bezier easing `[x1, y1, x2, y2]`. @public @advanced */
export type PxCubicBezier = PxInfer<typeof PxCubicBezierSchema>;

/** A compiled colour `[r, g, b, a]`, every channel 0..1 — always four. @public @advanced */
export const PxRgbaSchema = px.tuple([px.number(), px.number(), px.number(), px.number()] as const);

/** A compiled colour `[r, g, b, a]`, every channel 0..1. @public @advanced */
export type PxRgba = PxInfer<typeof PxRgbaSchema>;

/** A compiled keyframe holding a `V`. */
const compiledKeyframe = <V>(value: PxSchema<V>) => px.object({
    time: px.number(),
    value,
    easing: PxCubicBezierSchema.optional(),
});

/** A compiled `transform` keyframe: a motion path's tangents stay for the frame loop (the native engine samples them away). */
const PxCompiledTransformKeyframeSchema = px.extendedObject(compiledKeyframe(PxTransformPartsSchema), {
    tangentIn: px.tuple([px.number(), px.number()] as const).optional(),
    tangentOut: px.tuple([px.number(), px.number()] as const).optional(),
});

/** A compiled keyframe holding a `V` — the fields every kind shares (only `transform` keyframes carry tangents). @public @advanced */
export type PxCompiledKeyframe<V> = Omit<PxInfer<typeof PxCompiledTransformKeyframeSchema>, 'value'> & { value: V };

/** A `d` value once compiled: the parsed bezier paths. @public @advanced */
export type PxPathValue = PxInfer<typeof PxNormalizedPathValueSchema>;

/** A compiled entry's tracks on the file's other timelines (2026-11-20) — the same kind; each compiled with its own
 *  timeline's window (its loop fills that window). What the player splits per timeline; see `byTimeline`. */
const compiledTracks = <V>(keyframe: PxSchema<V>) =>
    px.array(px.object({ timeline: px.string(), keyframes: px.array(keyframe) })).optional();

const compiledMember = <K extends PxValueKind, V>(kind: K, value: PxSchema<V>) =>
    px.object({ kind: px.literal(kind), keyframes: px.array(compiledKeyframe(value)), byTimeline: compiledTracks(compiledKeyframe(value)) });

/** One member per `kind` — the value each kind holds. */
const PX_COMPILED_MEMBERS = [
    px.extendedObject(compiledMember(PxValueKind.number, px.number()), {
        /** The one unit every authored value carried (`"20%"` → `20` + `"%"`) — written back with it. */
        unit: px.string().optional(),
    }),
    compiledMember(PxValueKind.percent, px.number()),
    compiledMember(PxValueKind.rotate, px.number()),
    compiledMember(PxValueKind.skew, px.number()),
    compiledMember(PxValueKind.color, PxRgbaSchema),
    compiledMember(PxValueKind.path, px.lazy<PxPathValue>(() => PxNormalizedPathValueSchema, { paths: [] })),
    px.object({
        kind: px.literal(PxValueKind.transform),
        keyframes: px.array(PxCompiledTransformKeyframeSchema),
        /** With tangents: the frame loop turns the element along the path. */
        autoOrient: px.boolean().optional(),
        byTimeline: compiledTracks(PxCompiledTransformKeyframeSchema),
    }),
    compiledMember(PxValueKind.numberList, px.array(px.number())),
    compiledMember(PxValueKind.translate, px.array(px.number())),
    compiledMember(PxValueKind.scale, px.array(px.number())),
    compiledMember(PxValueKind.discrete, px.string()),
] as const;

/** A compiled animation — one property's keyframes, explicit and typed by `kind`. @public @advanced */
export const PxCompiledAnimationSchema = px.discriminatedUnion('kind', PX_COMPILED_MEMBERS);

/** A compiled animation — one property's keyframes, explicit and typed by `kind`. @public @advanced */
export type PxCompiledAnimation = PxInfer<typeof PxCompiledAnimationSchema>;

/** The `animate` entry union around an authored schema — the player's, or one that WIDENS it (the editor's). @internal */
export const anyPropertyAnimationSchemaOf = <A>(authored: PxSchema<A>) => px.discriminatedUnion('kind', PX_COMPILED_MEMBERS, authored);

/** An `animate` entry: authored (no `kind` — what the editor writes) or compiled. @public @advanced */
export const PxAnyPropertyAnimationSchema = anyPropertyAnimationSchemaOf(PxPropertyAnimationSchema);

/** An `animate` entry: authored or compiled. @public @advanced */
export type PxAnyPropertyAnimation = PxInfer<typeof PxAnyPropertyAnimationSchema>;

/** Whether an `animate` entry is in the compiled form. @public @advanced */
export function isCompiledAnimation(anim: PxAnyPropertyAnimation): anim is PxCompiledAnimation {
    return 'kind' in anim;
}


// ============================================================================
// ANIMATION DEFINITION
// ============================================================================

/**
 * Complete animation definition containing one or more property animations.
 * Each key is a CSS/SVG property name (e.g., "opacity", "transform", "fill").
 * (Per-key transform parts — "translate", "rotate", … — are the DEPRECATED spelling: still
 * read, warned as PX1107; spell the pose as a `transform` record, or `effects.transformBy`.)
 *
 * @example
 * { "opacity": { keyframes: [...] }, "transform": { keyframes: [...] } }
 */
export interface _PxAnimationDefinition {
    [property: string]: PxAnyPropertyAnimation;
}

// `Record<propName, PropertyAnimation | CompiledAnimation>`
/** @public @advanced */
export const PxAnimationDefinitionSchema = implementsInterface<_PxAnimationDefinition>()(
    px.record(PxAnyPropertyAnimationSchema)
);

/**
 * Complete animation definition containing one or more property animations.
 * Each key is a CSS/SVG property name (e.g., "opacity", "scale", "rotate").
 * @public
 */
export type PxAnimationDefinition = PxInfer<typeof PxAnimationDefinitionSchema>;


// ============================================================================
// ELEMENT ANIMATION
// ============================================================================

/**
 * Element animation specification. Can be:
 * - A string referencing a named animation from `definitions.animations`
 * - An array of named references
 * - An inline `AnimationDefinition` object
 * - A mixed array of references and inline definitions
 *
 * @example
 * "fadeIn"
 * ["fadeIn", "spin"]
 * { opacity: { keyframes: [...] } }
 * ["fadeIn", { transform: { keyframes: [...] } }]
 */
export type _PxElementAnimation =
    | string
    | string[]
    | PxAnimationDefinition
    | (string | PxAnimationDefinition)[];

// `string | Array<string|AnimationDefinition> | AnimationDefinition`
/** @public @advanced */
export const PxElementAnimationSchema = implementsInterface<_PxElementAnimation>()(px.union([
    px.string(),
    px.array(px.union([px.string(), PxAnimationDefinitionSchema])),
    PxAnimationDefinitionSchema,
]));

/**
 * Element animation specification.
 * Can be a string reference, array of references, inline definition, or a mixed array.
 * @public
 */
export type PxElementAnimation = PxInfer<typeof PxElementAnimationSchema>;


// ============================================================================
// TRIGGER
// ============================================================================

/**
 * WHEN — which interactions call the built-in actions. Lists of
 * events from the OPEN vocabulary {@link PxTriggerEvent}; each a single event or several, like `animate`'s
 * references. The state rule, over stopped · playing · paused: `start` acts when stopped, `pause` when playing,
 * `resume` when paused, `stop` when playing or paused — so `click` in `start` and `pause` toggles through all
 * three. Each list names only the events that make sense for it ({@link allowedTriggerEvents}); `resume` is
 * DERIVED when the file does not name it ({@link derivedResume}). HOW a stop looks is the flow's `whenStopped`
 * setting: the entries say only WHEN.
 *
 * WHY THESE NAMES (outside reviews, 2026-10/11; the playback, 2026-11-10):
 * `actions` (`actionTriggers` until 1.29) — one list for everything that happens on an event: each entry names a BUTTON
 * an event presses. The four playback actions ARE the handle's
 * methods (`timeline.start()` / `timeline.stop()` / `timeline.pause()` / `timeline.resume()`) and the edges of the components' `playback`
 * prop: `flow.start` / `flow.stop` bracket a PLAYBACK (one instance of the animation being in effect), `flow.pause` /
 * `flow.resume` bracket a FREEZE inside it. A pause and a resume have one possible behavior, so there is no
 * `whenPaused`; `whenFinished` and `whenOutOfView` are the clock's and the gate's rules, not page events, so no entry
 * names them. Which list an event is read from in each
 * state: `triggerActionFor`.
 */
/**
 * One entry of `animator.actions` (1.33, 2026-11-24) — "when this happens, only when that holds, do this":
 *
 * | Part | Key | |
 * |---|---|---|
 * | what | `name` + `with` | a function of the player, and what it is given — {@link PxActionArgs} |
 * | set off by | `triggers` | any one of them — {@link _PxTriggerEventObject} |
 * | only when | `when` | all of it — {@link _PxActionWhen} |
 *
 * WHY these keys (the owner, 2026-11-24): an entry had ten flat keys in three roles, and a reader could not tell an
 * argument from an event's field. `name` (was `action` — `actions › action` said the word twice) · `with`, what the
 * function is given, as an event's own `with` is what it carries · `when`, what must hold — one object, as `with` is.
 * One entry with several triggers is one arrow in a graph.
 * @public
 */
export interface _PxActionEntry {
    /** The function — one of the built-in action names ({@link PxActionName}), the same word as the page's call. */
    name: PxActionName;
    /** What the function is given — its arguments, by `name` ({@link PxActionArgs}). */
    with?: PxActionArgs[PxActionName];
    /** What sets it off — any one of them. An entry with none does nothing yet. */
    triggers?: Array<_PxTriggerEventObject>;
    /** What must hold for it to act — all of it. */
    when?: _PxActionWhen;
}

/** The arguments of each action (`with`, 1.33) — the same object the page's call takes. @public */
export interface PxActionArgs {
    'flow.start': PxFlowPlaybackActionArgs;
    'flow.play': PxFlowPlaybackActionArgs;
    'flow.stop': PxFlowPlaybackActionArgs;
    'flow.pause': PxFlowPlaybackActionArgs;
    'flow.resume': PxFlowPlaybackActionArgs;
    'timeline.playSegment': PxPlaySegmentActionArgs;
    'flow.goTo': PxGoToActionArgs;
    'flow.next': PxFlowStepActionArgs;
    'flow.previous': PxFlowStepActionArgs;
    'flow.nextOrEntry': PxFlowStepActionArgs;
    'flow.previousOrLast': PxFlowStepActionArgs;
    'variable.set': PxVariableSetActionArgs;
}

/** `with` of `variable.set` (1.49) — the same as the page's `player.variables.set(variable, value)`. @public */
export interface PxVariableSetActionArgs {
    /** The variable — a name of `definitions.variables`. */
    variable: string;
    /** Its new value, of the variable's type — or a formula (`"=roll + 1"`, `"=!open"`, `"=random(1, 6, 1)"`) worked out each
     *  time the entry acts, `random()` rolling again. A value of the wrong type is not set (a warning). */
    value: PxVariableValue;
}

/** `with` of `flow.start` · `flow.play` · `flow.stop` · `flow.pause` · `flow.resume` (1.54; `timeline.start` … until then, naming a
 *  timeline) — a flow has ONE playback: every stream of it does what the action says. No action starts or stops one stream alone.
 *
 *  | names | the call |
 *  |---|---|
 *  | nothing | `player.getFlow().start()` — the flow that plays |
 *  | `flow` | `player.getFlow(flow).start()` — that flow |
 *  @public */
export interface PxFlowPlaybackActionArgs {
    /** The flow — a `name` of `animator.flows`. None: the flow that plays. */
    flow?: string;
}

/** `with` of `timeline.playSegment` (1.35) — plays one segment of a timeline: a play request, so what played before stops
 *  (the same as `player.getTimeline(timeline).playSegment(segment)`). @public */
export interface PxPlaySegmentActionArgs {
    /** The timeline — a `name` of `animator.timelines`. None: the timeline with no name. */
    timeline?: string;
    /** The segment — a `name` of that timeline's `segments`. */
    segment: string;
}

/** `with` of `flow.goTo`. @public */
export interface PxGoToActionArgs {
    /** The flow — a `name` of `animator.flows` (1.35: every flow action names its flow). */
    flow: string;
    /** The step it goes to — a step's `name`, unique in its flow: the stream that holds it goes there. */
    step: string;
    /** How the two steps hand over — none: a cut. See {@link _PxStepTransition}. */
    transition?: PxStepTransition;
}

/** `with` of `flow.next` · `flow.previous` · `flow.nextOrEntry` · `flow.previousOrLast`. @public */
export interface PxFlowStepActionArgs {
    /** The flow it steps through — a `name` of `animator.flows` (1.35: a move names its flow). */
    flow: string;
    /** The stream that moves (1.54) — a `name` of that flow's `streams`. May be left out in a flow with one stream; with
     *  several, a move that names none moves nothing — a flow has no steps of its own to go through. */
    stream?: string;
    /** How the two steps hand over — none: a cut. See {@link _PxStepTransition}. */
    transition?: PxStepTransition;
}

/** A pointer at a flow step from outside its flow (1.35): a step's `name` is unique only in its flow, so the pointer says
 *  both. @public */
export interface _PxFlowStepRef {
    /** A `name` of `animator.flows`. */
    flow: string;
    /** The `name` of one of that flow's steps, in whichever of its streams. */
    step: string;
}

/** @public @advanced */
export const PxFlowStepRefSchema = implementsInterface<_PxFlowStepRef>()(px.object({
    flow: px.string(),
    step: px.string(),
}));
/** @public */
export type PxFlowStepRef = PxInfer<typeof PxFlowStepRefSchema>;
const _ck_PxFlowStepRef: KeysMatch<PxFlowStepRef, _PxFlowStepRef> = true;

/** A pointer at a stream's Entry (1.55) — where the stream stands before its first step. @public */
export interface _PxFlowEntryRef {
    /** A `name` of `animator.flows`. */
    flow: string;
    /** The `name` of one of that flow's streams. None: its only one. */
    stream?: string;
}

/** @public @advanced */
export const PxFlowEntryRefSchema = implementsInterface<_PxFlowEntryRef>()(px.object({
    flow: px.string(),
    stream: px.string().optional(),
}));
/** @public */
export type PxFlowEntryRef = PxInfer<typeof PxFlowEntryRefSchema>;
const _ck_PxFlowEntryRef: KeysMatch<PxFlowEntryRef, _PxFlowEntryRef> = true;

/** A pointer at material from outside its timeline (1.35): a timeline — the whole of it — or one of its segments (a
 *  segment's `name` is unique only in its timeline). @public */
export interface _PxTimelineSegmentRef {
    /** A `name` of `animator.timelines`; none: the timeline with no name (1.36 — `default` until then). */
    timeline?: string;
    /** A `name` of that timeline's `segments`. None: the whole timeline. */
    segment?: string;
}

/** @public @advanced */
export const PxTimelineSegmentRefSchema = implementsInterface<_PxTimelineSegmentRef>()(px.object({
    timeline: px.string().optional(),
    segment: px.string().optional(),
}));
/** @public */
export type PxTimelineSegmentRef = PxInfer<typeof PxTimelineSegmentRefSchema>;
const _ck_PxTimelineSegmentRef: KeysMatch<PxTimelineSegmentRef, _PxTimelineSegmentRef> = true;

/**
 * What must hold for an entry to act (`when`, 1.33) — all of it. WHY one object: the conditions are a fixed few that all
 * must hold — nothing to list; the same word stands in `effects.show` and `effects.showOneChild`, with the keys of its place.
 * @public
 */
export interface _PxActionWhen {
    /** The flow is at this step (1.35: pointers — a flow and a step). None: at any step. WHY one (1.38 — a list until then): an
     *  entry is one connector, one arrow from one step; from several steps — an entry each. */
    flowStep?: PxFlowStepRef;
    /** The stream is at its Entry (1.55) — the entry is one of its ways out, instead of `flowStep`. As the stream starts, its ways out
     *  with a condition and no trigger are tried in order: the first that holds is taken, else the stream's `initialStep`. With
     *  neither, the stream waits at Entry until a condition turns true or a trigger comes. "Any step" (no `flowStep`) is never Entry. */
    entry?: PxFlowEntryRef;
    /** A formula on variables that must be true — `"=unlocked"`, `"=progress >= 1"`. */
    condition?: string;
}

/** @public @advanced */
export const PxActionWhenSchema = implementsInterface<_PxActionWhen>()(px.object({
    flowStep: PxFlowStepRefSchema.optional(),
    entry: PxFlowEntryRefSchema.optional(),
    condition: px.string().optional(),
}));
/** @public */
export type PxActionWhen = PxInfer<typeof PxActionWhenSchema>;
const _ck_PxActionWhen: KeysMatch<PxActionWhen, _PxActionWhen> = true;

/**
 * One action as the engines read it — an entry of `actions` laid flat, one action per trigger ({@link flatActionsOf}): the
 * action, its event and where it is heard, what it acts on, `from` (the entry's `when.flowStep`) and the `condition`. NOT a wire shape: the file says {@link _PxActionEntry}.
 * @public @advanced
 */
export interface _PxFlatAction {
    name: PxActionName;
    /** The timeline `timeline.playSegment` plays a segment of. */
    timeline?: string;
    /** The segment `timeline.playSegment` plays (1.35). */
    segment?: string;
    /** The step `flow.goTo` goes to — its KEY (`flowStepKey(flow, step)`, 1.35): a step's name is unique only in its flow. */
    flowStep?: string;
    /** The flow it acts on — none (a playback action): the flow that plays. */
    flow?: string;
    /** A move's stream (1.54) — none: the flow's only one. */
    stream?: string;
    /** The event that does it — a page event, or `flowStep.finished`. */
    event: PxActionEvent;
    /** Where it is heard: one of this file's elements, `"#id"`. */
    element?: string;
    /** Where it is heard: an element of the page around it, a CSS selector. */
    selector?: string;
    /** The event's own fields it must have — see {@link _PxTriggerEventFilter}. */
    with?: _PxTriggerEventFilter;
    /** Only while a flow is at this step — its KEY (`flowStepKey`), or a stream at its Entry (`flowEntryKey`, 1.55). None: at any step. */
    from?: string;
    /** A flow action's hand-over between the two steps — its `with.transition`. */
    transition?: PxStepTransition;
    /** A formula on variables that must be true when the event comes. */
    condition?: string;
    /** `variable.set`'s variable (1.49). */
    variable?: string;
    /** `variable.set`'s value — plain, or a `=formula` worked out as it acts. */
    value?: PxVariableValue;
}
/** @public @advanced */
export type PxFlatAction = _PxFlatAction;

/**
 * An entry with no triggers and a `when.condition` (1.33, D5) as the engines read it ({@link flatConditionsOf}): it acts at
 * the moment its `when` becomes true — the condition turns true, or the flow arrives at one of `from` with the condition
 * already true. NOT a wire shape. @public @advanced
 */
export interface _PxFlatCondition {
    name: PxActionName;
    /** The timeline `timeline.playSegment` plays a segment of. */
    timeline?: string;
    /** The segment `timeline.playSegment` plays (1.35). */
    segment?: string;
    /** The step `flow.goTo` goes to — its KEY (`flowStepKey`, 1.35). */
    flowStep?: string;
    /** The flow it acts on — none (a playback action): the flow that plays. */
    flow?: string;
    /** A move's stream (1.54) — none: the flow's only one. */
    stream?: string;
    /** Only while a flow is at this step — its key — or a stream at its Entry (`flowEntryKey`, 1.55); none: at any step. */
    from?: string;
    /** A flow action's hand-over between the two steps — its `with.transition`. */
    transition?: PxStepTransition;
    /** The formula on variables — `=name` or `=…`; it acts when this turns true. */
    condition: string;
    /** `variable.set`'s variable and value (1.49). */
    variable?: string;
    value?: PxVariableValue;
}
/** @public @advanced */
export type PxFlatCondition = _PxFlatCondition;

/**
 * `with` — the event counts only WITH these fields of the browser's own event (2026-11-15): a LISTED set, so an editor
 * can offer a control for each and a typo is caught; the player is a plain filter. `metaOrCtrlKey` is the one alias:
 * ⌘ on a Mac, Ctrl elsewhere — whichever is down.
 * @public
 */
export interface _PxTriggerEventFilter {
    /** The key, the browser's `key` — `"Enter"`, `"ArrowRight"`, `"s"`. */
    key?: string;
    /** The physical key, the browser's `code` — `"Space"`, `"KeyS"`. */
    code?: string;
    ctrlKey?: boolean;
    shiftKey?: boolean;
    altKey?: boolean;
    metaKey?: boolean;
    /** ⌘ or Ctrl, whichever is down — one entry for "⌘S on a Mac, Ctrl+S elsewhere". */
    metaOrCtrlKey?: boolean;
}

/** @public @advanced */
export const PxTriggerEventFilterSchema = implementsInterface<_PxTriggerEventFilter>()(px.object({
    key: px.string().optional(),
    code: px.string().optional(),
    ctrlKey: px.boolean().optional(),
    shiftKey: px.boolean().optional(),
    altKey: px.boolean().optional(),
    metaKey: px.boolean().optional(),
    metaOrCtrlKey: px.boolean().optional(),
}));
/** @public */
export type PxTriggerEventFilter = PxInfer<typeof PxTriggerEventFilterSchema>;

/**
 * One trigger of an entry of `actions` (1.33; an event object since 2026-11-15) — the EVENT, WHERE it is heard
 * (`element`, one of this file's elements, `"#id"`; `selector`, an element of the page, a CSS selector) and WITH which of
 * its own fields (`with`). Neither place: the whole picture. Always an object — no bare word (the owner, 2026-11-24: the
 * list holds several kinds of trigger, told apart by their key).
 * @public
 */
export interface _PxTriggerEventObject {
    /** A page event, or `flowStep.finished` — the current step reached its end (a flow action only). */
    event: PxActionEvent;
    /** One of this file's elements, `"#id"` — its fresh id is followed when the player renames ids. */
    element?: string;
    /** An element of the page around it, a CSS selector — a site builder's button, a card, a menu item. */
    selector?: string;
    /** The event's own fields it must have — see {@link _PxTriggerEventFilter}. */
    with?: _PxTriggerEventFilter;
}

/** An event object whose `event` is one of `events`. */
function triggerObjectSchema(events: ReadonlyArray<PxActionEvent>) {
    return px.object({
        event: px.enum(events),
        element: px.string().optional(),
        selector: px.string().optional(),
        with: PxTriggerEventFilterSchema.optional(),
    });
}

/** An event object, over every event. @public @advanced */
export const PxTriggerEventObjectSchema = implementsInterface<_PxTriggerEventObject>()(triggerObjectSchema(PX_ACTION_EVENTS));
/** @public */
export type PxTriggerEventObject = PxInfer<typeof PxTriggerEventObjectSchema>;

/**
 * How the previous step (the one left) hands over to the next step (the one entered) — `transition` on a connector: the
 * `with` of `flow.goTo` and the four stepping actions, or a page call's argument (2026-12-02). Written there only; none:
 * a cut. The first value of each key is its default.
 * @public
 */
export interface _PxStepTransition {
    /** When it starts — see {@link PxTransitionStart}. Default `immediately`; an entry set off by `flowStep.finished`:
     *  `durationBeforePreviousStepEnds`. */
    starts?: PxTransitionStart;
    /** How long both steps are on screen together, mixed, ms. 0 (default): a cut — the other keys have nothing to say. */
    duration?: number;
    /** The curve of the mix — the file's easing; none: linear. */
    easing?: PxEasingOrRef;
    /** An attribute both steps animate — see {@link PxSameAttribute}. A value that cannot be mixed (a word, two paths of
     *  different shape) switches at the middle. */
    sameAttribute?: PxSameAttribute;
    /** The previous step meanwhile — see {@link PxTransitionStepState}. */
    previousStep?: PxTransitionStepState;
    /** The next step meanwhile — see {@link PxTransitionStepState}: `frozen` = on its starting frame; it plays when the
     *  transition is over. */
    nextStep?: PxTransitionStepState;
    /** Where the next step starts — see {@link PxNextStepStart}; `previousStepProgress` only with `starts: immediately`. */
    nextStepStartsAt?: PxNextStepStart;
    /** Another change asked for while this one runs — see {@link PxIfInterrupted}. */
    ifInterrupted?: PxIfInterrupted;
}

/** @public @advanced */
export const PxStepTransitionSchema = implementsInterface<_PxStepTransition>()(px.object({
    starts: px.enum([PxTransitionStart.immediately, PxTransitionStart.whenPreviousStepEnds, PxTransitionStart.durationBeforePreviousStepEnds] as const,
        PxTransitionStart.immediately).optional(),
    duration: px.number(0).optional(),
    easing: PxEasingOrRefSchema.optional(),
    sameAttribute: px.enum([PxSameAttribute.mixed, PxSameAttribute.nextStepWins, PxSameAttribute.previousStepWins] as const, PxSameAttribute.mixed).optional(),
    previousStep: px.enum([PxTransitionStepState.playing, PxTransitionStepState.frozen] as const, PxTransitionStepState.playing).optional(),
    nextStep: px.enum([PxTransitionStepState.playing, PxTransitionStepState.frozen] as const, PxTransitionStepState.playing).optional(),
    nextStepStartsAt: px.enum([PxNextStepStart.beginning, PxNextStepStart.previousStepProgress] as const, PxNextStepStart.beginning).optional(),
    ifInterrupted: px.enum([PxIfInterrupted.switchImmediately, PxIfInterrupted.finishFirst] as const, PxIfInterrupted.switchImmediately).optional(),
}));
/** @public */
export type PxStepTransition = PxInfer<typeof PxStepTransitionSchema>;
const _ck_PxStepTransition: KeysMatch<PxStepTransition, _PxStepTransition> = true;

/**
 * How a JUMP of a timeline is made (1.37) — read by every jump word: `whenStopped`
 * `jumpToStart` / `jumpToEnd`, `whenFinished` `jumpToStart`. With a `duration` the picture goes straight from where it is
 * to that frame, standing still meanwhile; none: at once. The playback's own type — it shares nothing with a flow's
 * {@link _PxStepTransition}.
 * @public
 */
export interface _PxJumpTransition {
    /** How long the jump takes, ms. 0 (default): at once. */
    duration?: number;
    /** Its curve — the file's easing; none: linear. */
    easing?: PxEasingOrRef;
}

/** @public @advanced */
export const PxJumpTransitionSchema = implementsInterface<_PxJumpTransition>()(px.object({
    duration: px.number(0).optional(),
    easing: PxEasingOrRefSchema.optional(),
}));
/** @public */
export type PxJumpTransition = PxInfer<typeof PxJumpTransitionSchema>;
const _ck_PxJumpTransition: KeysMatch<PxJumpTransition, _PxJumpTransition> = true;

/** @public @advanced */
export const PxFlowPlaybackActionArgsSchema = implementsInterface<PxFlowPlaybackActionArgs>()(px.object({
    flow: px.string().optional(),
}));
/** @public @advanced */
export const PxGoToActionArgsSchema = implementsInterface<PxGoToActionArgs>()(px.object({
    flow: px.string(),
    step: px.string(),
    transition: PxStepTransitionSchema.optional(),
}));
/** @public @advanced */
export const PxFlowStepActionArgsSchema = implementsInterface<PxFlowStepActionArgs>()(px.object({
    flow: px.string(),
    stream: px.string().optional(),
    transition: PxStepTransitionSchema.optional(),
}));
/** @public @advanced */
export const PxPlaySegmentActionArgsSchema = implementsInterface<PxPlaySegmentActionArgs>()(px.object({
    timeline: px.string().optional(),
    segment: px.string(),
}));

/** @public @advanced */
export const PxVariableSetActionArgsSchema = implementsInterface<PxVariableSetActionArgs>()(px.object({
    variable: px.string(),
    value: px.union([px.number(), px.string(), px.boolean(), px.array(px.number())]),
}));

/** One entry whose `name` is `name`: its arguments' schema, and the events its triggers may name. */
function entrySchemaOf<N extends PxActionName, W>(name: N, args: PxSchema<W>, events: ReadonlyArray<PxActionEvent>) {
    return px.object({
        name: px.literal(name),
        with: args.optional(),
        triggers: px.validItems(triggerObjectSchema(events)).optional(),
        when: PxActionWhenSchema.optional(),
    });
}

/** A playback action's events: its own page events ({@link allowedTriggerEvents}) and a step's moments (1.50). */
const playbackEventsOf = (list: PxTriggerList): ReadonlyArray<PxActionEvent> => [...allowedTriggerEvents(list), ...PX_STEP_EVENTS];

/** One entry of `actions` — see {@link _PxActionEntry}. A member per action, so the schema states each one's arguments
 *  and the events it may be set off by; a trigger naming another event fails strict validation, and the document repair
 *  drops that trigger. Every action may name a step's moments (1.50 — a step's end: flow actions and `variable.set` only
 *  until then); a playback action only its own page events ({@link allowedTriggerEvents}). @public @advanced */
export const PxActionEntrySchema = implementsInterface<_PxActionEntry>()(px.closedDiscriminatedUnion('name', [
    entrySchemaOf(PxTriggerList.startPlayback, PxFlowPlaybackActionArgsSchema, playbackEventsOf(PxTriggerList.startPlayback)),
    entrySchemaOf(PxTriggerList.playPlayback, PxFlowPlaybackActionArgsSchema, playbackEventsOf(PxTriggerList.playPlayback)),
    entrySchemaOf(PxTriggerList.stopPlayback, PxFlowPlaybackActionArgsSchema, playbackEventsOf(PxTriggerList.stopPlayback)),
    entrySchemaOf(PxTriggerList.pausePlayback, PxFlowPlaybackActionArgsSchema, playbackEventsOf(PxTriggerList.pausePlayback)),
    entrySchemaOf(PxTriggerList.resumePlayback, PxFlowPlaybackActionArgsSchema, playbackEventsOf(PxTriggerList.resumePlayback)),
    entrySchemaOf(PxTimelineAction.playSegment, PxPlaySegmentActionArgsSchema, PX_ACTION_EVENTS),
    entrySchemaOf(PxFlowAction.goTo, PxGoToActionArgsSchema, PX_ACTION_EVENTS),
    entrySchemaOf(PxFlowAction.next, PxFlowStepActionArgsSchema, PX_ACTION_EVENTS),
    entrySchemaOf(PxFlowAction.previous, PxFlowStepActionArgsSchema, PX_ACTION_EVENTS),
    entrySchemaOf(PxFlowAction.nextOrEntry, PxFlowStepActionArgsSchema, PX_ACTION_EVENTS),
    entrySchemaOf(PxFlowAction.previousOrLast, PxFlowStepActionArgsSchema, PX_ACTION_EVENTS),
    entrySchemaOf(PxVariableAction.set, PxVariableSetActionArgsSchema, PX_ACTION_EVENTS),
] as const));
/** One entry of `animator.actions`. @public */
export type PxActionEntry = PxInfer<typeof PxActionEntrySchema>;

/** `animator.actions` — a LIST of entries, each "when this happens, only when that holds, do this" (1.33; one flat action
 *  per entry until then). The repair keeps an entry and drops what in it does not fit (a trigger naming an event its action
 *  may not have); an entry whose `name` is no action is dropped whole. An absent list, like an empty one, means nothing starts it; a file that plays by itself has
 *  `{ "name": "flow.start", "triggers": [ { "event": "load" } ] }`. WHY one list: every "when X happens, do Y" of the
 *  file is one of these — the step's "at its end, go there" too (`flowStep.finished`). What a timeline does by itself is
 *  its own `when…` keys. @public @advanced */
export const PxActionsSchema = px.array(PxActionEntrySchema);

/** The `actions` list — see {@link _PxActionEntry}. @public */
export type PxActions = PxInfer<typeof PxActionsSchema>;

/** The list the `actions` prop / option takes (every surface, `bind` included) — the same shape the FILE has, or entries
 *  typed one by one as {@link PxActionEntry}. WHY the same power as the file: an override that cannot say what a file can
 *  is a trap. @public @advanced */
export type PxActionsInput = PxActions | ReadonlyArray<PxActionEntry>;

/** Where a step goes at its end — what {@link atEndActionOf} reads off the `flowStep.finished` entries. @internal */
export interface PxActionObject {
    name: PxFlowAction;
    flowStep?: string;
    flow?: string;
    /** The hand-over at that end — the entry's `with.transition`. */
    transition?: PxStepTransition;
    /** The entry's `when.condition` — it goes on only while true (2026-12-04); none — always. */
    condition?: string;
}

const PxStopPlaybackPresetSchema = px.enum([PxStopPlaybackBehavior.jumpToStart, PxStopPlaybackBehavior.animateToStart, PxStopPlaybackBehavior.jumpToEnd,
    PxStopPlaybackBehavior.animateToEnd, PxStopPlaybackBehavior.animateToEndAndBack] as const, PX_PLAYBACK_DEFAULTS.stopPlaybackBehavior);
const PxOutOfViewPresetSchema = px.enum([PxOutOfViewBehavior.pause, PxOutOfViewBehavior.continue, PxOutOfViewBehavior.stop] as const, PX_PLAYBACK_DEFAULTS.outOfViewBehavior);
/** `timeline.whenFinished` — a plain word, like `whenIdle`. @public @advanced */
export const PxWhenFinishedSchema = px.enum([PxWhenFinished.hold, PxWhenFinished.jumpToStart, PxWhenFinished.animateToStart] as const, PX_PLAYBACK_DEFAULTS.whenFinished);


// ============================================================================
// DEFS
// ============================================================================

/**
 * A single character's embedded outline (glyph-mode text). Coordinates and
 * advance are in the owning {@link _PxGlyphFont}'s `unitsPerEm` units, so the
 * player can render text without the original font. See svga.text.design.md.
 */
export interface _PxGlyph {
    /** Advance width, in the font's `unitsPerEm`. */
    width: number;
    /** Outline path data, in the font's `unitsPerEm` (empty for whitespace). Named
     *  `pathData`, never `d`: `d` is SVG's name for the node ATTRIBUTE only, and every
     *  structure of ours spells the concept out (review §2.4). */
    pathData: string;
}

export const PxGlyphSchema = implementsInterface<_PxGlyph>()(px.object({
    width: px.number(),
    pathData: px.string(),
}));

/** @public */
export type PxGlyph = PxInfer<typeof PxGlyphSchema>;
const _ck_PxGlyph: KeysMatch<PxGlyph, _PxGlyph> = true; // the key sets are identical

/**
 * The used glyphs of one font, keyed by character. Referenced by a text's
 * `font-family` (the key in {@link _PxDefs.fonts}).
 */
export interface _PxGlyphFont {
    /** CSS family name, e.g. "Roboto". */
    fontFamily: string;
    /** Font-style notation, e.g. "" | "italic" (review §5.2 — `style` would collide with the node's CSS `style`). */
    fontStyle: string;
    /** Ascent, in `unitsPerEm` units (baseline placement). */
    ascent: number;
    /** Units per em the glyph `width`/`pathData` are expressed in. Default 1000. */
    unitsPerEm?: number;
    /** Outlines of the used characters, keyed by the character itself. */
    glyphs: { [char: string]: PxGlyph; };
}

export const PxGlyphFontSchema = implementsInterface<_PxGlyphFont>()(px.object({
    fontFamily: px.string(),
    fontStyle: px.string(),
    ascent: px.number(),
    unitsPerEm: px.number(PX_DEFAULT_UNITS_PER_EM).optional(),
    glyphs: px.record(PxGlyphSchema),
}));

/** @public */
export type PxGlyphFont = PxInfer<typeof PxGlyphFontSchema>;
const _ck_PxGlyphFont: KeysMatch<PxGlyphFont, _PxGlyphFont> = true; // the key sets are identical

/**
 * One declared variable (`definitions.variables.<name>`, schema 1.27; docs/library/variables.md):
 * a named, typed value with a default. A static value anywhere in the document may be written `"=name"`
 * or `"=…"` instead of the value itself — see `PxBinding`.
 */
export interface _PxVariableDefinition {
    /** What kind of value it holds — {@link PxVariableType}. */
    type: PxVariableType;
    /** The value the file gives — required, so a file always draws without any code. Plain, or animated:
     *  `{ "keyframes": […] }`, the form any value in the format takes. */
    defaultValue: unknown;
    /** An `enum`'s values, in their order (1.57) — texts; the variable holds one of them, and only an `enum` has them. */
    values?: Array<string>;
    /** For whoever reads the file, and the editor's panel. */
    description?: string;
    /** A predefined variable this one follows while the host gives it no value (`"player.pointer"`). */
    defaultSource?: string;
    /** The page is told each time its value changes (1.52): the attribute `data-px-var--<name>` on the animation's element,
     *  `onVariableChange`, `player.variables.get()`. `true` — at most ten times a second, the last value always;
     *  `'everyFrame'` — every frame it changes. Absent: not told. See {@link PxTellPage}. */
    tellPage?: boolean | PxTellPage;
}

/** `tellPage`'s word for "every frame it changes" (1.52) — `true` tells at most ten times a second. @public */
export const PxTellPage = {
    everyFrame: 'everyFrame',
} as const;
export type PxTellPage = typeof PxTellPage[keyof typeof PxTellPage];

/** @public @advanced */
export const PxVariableDefinitionSchema = implementsInterface<_PxVariableDefinition>()(px.object({
    type: px.enum([PxVariableType.number, PxVariableType.vector, PxVariableType.color, PxVariableType.string,
        PxVariableType.boolean, PxVariableType.image, PxVariableType.numberList, PxVariableType.path, PxVariableType.enum] as const),
    defaultValue: px.defined(),
    values: px.array(px.string()).optional(),
    description: px.string().optional(),
    defaultSource: px.string().optional(),
    // no stated default: absent is "not told", which is neither `true` nor the word
    tellPage: px.union([px.boolean(), px.literal(PxTellPage.everyFrame)]).optional(),
}));

/** One declared variable. @public */
export type PxVariableDefinition = PxInfer<typeof PxVariableDefinitionSchema>;
const _ck_PxVariableDefinition: KeysMatch<PxVariableDefinition, _PxVariableDefinition> = true; // the key sets are identical

/**
 * Reusable definitions library for easings, animations, fonts and variables.
 * Defined once here, referenced by name on elements (or, for animations, from bindings).
 * (`styles` — named style presets — was removed on 2026-09-13, review 2.13: nothing wrote it.)
 */
export interface _PxDefs {

    /** Named easings — a cubic bezier, or an easing object (1.41) */
    easings?: { [name: string]: PxEasing; };

    /** Named animation definitions that can be referenced by elements */
    animations?: { [name: string]: PxAnimationDefinition; };

    /** Embedded fonts — per-font glyph outlines, keyed by the text's `font-family`.
     *  Lets glyph-mode `<text>` render without an external font. */
    fonts?: { [fontName: string]: PxGlyphFont; };

    /** Declared variables, by name (schema 1.27). */
    variables?: { [name: string]: PxVariableDefinition; };

    /** Named sets of default values for the declared variables (schema 1.27): `{ foggyDay: { ballBg: "green" } }`.
     *  Choosing one swaps those variables' defaults — the player's `variant` option. */
    variableVariants?: { [variant: string]: { [variable: string]: unknown; }; };
}

// `{ easings?:Record<name,[x1,y1,x2,y2]>, animations?:Record<name,AnimationDefinition>, fonts?:Record<fontName,PxGlyphFont> }`
/** @public @advanced */
export const PxDefinitionsSchema = implementsInterface<_PxDefs>()(px.object({
    easings: px.record(PxEasingSchema).optional(),
    animations: px.record(PxAnimationDefinitionSchema).optional(),
    fonts: px.record(PxGlyphFontSchema).optional(),
    variables: px.record(PxVariableDefinitionSchema).optional(),
    variableVariants: px.record(px.record(px.defined())).optional(),
}));

/** Reusable definitions library for easings, animations, fonts and variables. @public */
export type PxDefinitions = PxInfer<typeof PxDefinitionsSchema>;
const _ck_PxDefs: KeysMatch<PxDefinitions, _PxDefs> = true; // the key sets are identical


// ============================================================================
// SCROLL TIMELINE — the parts of `timeline: { type: 'scroll' }`
// ============================================================================

/** A line across the element or the screen: a named line, or a share 0–1 from the start edge. @public @advanced */
export const PxScrollLineSchema = px.union([
    px.enum([PxScrollLine.top, PxScrollLine.center, PxScrollLine.bottom, PxScrollLine.left, PxScrollLine.right] as const),
    px.number(),
]);

/** An exact place: the line `domElement` of the followed DOM element is at the line `screen` of the screen — literal,
 *  it does not adapt to the size. `{ domElement: 'top', screen: 0.8 }` = its top is 80 % down the screen. (`element`
 *  until 2026-11-15: the bare word now means one of this file's own elements.) @public @advanced */
export const PxScrollPlaceSchema = px.object({
    domElement: PxScrollLineSchema,
    screen: PxScrollLineSchema,
});

/** A share 0–1 of all there is to scroll — the moment form of `pageScroll` / `containerScroll`. @public @advanced */
export const PxScrollScrolledSchema = px.object({
    scrolled: px.number(),
});

/** A distance after the first frame, px of scrolling — the LAST frame's fourth form (1.52): one pass of the timeline per
 *  that many px, whatever the page's or the element's size. With `iterations: 'infinite'` the pass repeats without end.
 *  @public @advanced */
export const PxScrollScrolledBySchema = px.object({
    scrolledBy: px.number(),
});

/** One end of the stretch: one of the seven words (they adapt to the size), an exact place, or a share scrolled.
 *  @public @advanced */
export const PxScrollMomentSchema = px.union([
    px.enum([PxScrollMoment.appears, PxScrollMoment.halfIn, PxScrollMoment.fullyIn, PxScrollMoment.centered,
        PxScrollMoment.startsToLeave, PxScrollMoment.halfOut, PxScrollMoment.gone] as const),
    PxScrollPlaceSchema,
    PxScrollScrolledSchema,
]);

/** A moment as a file writes it. @public */
export type PxScrollMomentWire = PxInfer<typeof PxScrollMomentSchema>;

/** The last frame's moment: the three forms of the first, or a distance after it (`{ scrolledBy }`, 1.52).
 *  @public @advanced */
export const PxScrollLastMomentSchema = px.union([
    px.enum([PxScrollMoment.appears, PxScrollMoment.halfIn, PxScrollMoment.fullyIn, PxScrollMoment.centered,
        PxScrollMoment.startsToLeave, PxScrollMoment.halfOut, PxScrollMoment.gone] as const),
    PxScrollPlaceSchema,
    PxScrollScrolledSchema,
    PxScrollScrolledBySchema,
]);

/** The last frame's moment as a file writes it. @public */
export type PxScrollLastMomentWire = PxInfer<typeof PxScrollLastMomentSchema>;

/** `holdOnScreen` as an object — where it is held and for how long. @public @advanced */
export const PxHoldOnScreenSchema = px.object({
    /** Where on the screen it stays. Default `top`. */
    at: px.enum([PxHoldAt.top, PxHoldAt.center, PxHoldAt.bottom] as const, PxHoldAt.top).optional(),
    /** How many screens of scrolling it is held for — the player makes that room. Absent = the page's own tall section. */
    forScreens: px.number().optional(),
    /** px from `at`. Default 0. */
    offset: px.number(0).optional(),
});

/** @public */
export type PxHoldOnScreen = PxInfer<typeof PxHoldOnScreenSchema>;


// ============================================================================
// TIMELINE — what advances the animation's progress (review §2.1)
// ============================================================================
//
// `animator.timeline` is a discriminated object: `type?: 'time' | 'scroll'` — who moves the playhead, the clock or
// the scrolling. Each member carries ONLY its own keys, so a key that means nothing for a type cannot be written.
// The flat spelling (`timelineSource` + `scroll` + the clock keys at the animator root) is the internal runtime
// view only (see `resolveAnimatorTimeline`).

// Time-driven — playback on its own clock (not scroll): something STARTS it (trigger) and it has the
// WAAPI playback dynamics. `type` is OPTIONAL: an absent `type` (or an absent
// `timeline` altogether) means this one — the common case declares nothing.
// `resetOnFinish` has no slot here: its successor is `timeline.whenFinished: 'jumpToStart'` (review §13).
/** `timeline.engine` — HOW the animated attributes get updated (every timeline type;
 *  default `auto`). Not `mode`: an implementation preference, not a behavior switch. */
const PxTimelineEngineSchema = px.enum([PxTimelineEngineSetting.auto, PxTimelineEngineSetting.native, PxTimelineEngineSetting.js] as const, PxTimelineEngineSetting.auto).optional();

/**
 * A TIMELINE SEGMENT (1.35) — a named part of its timeline: where it begins and ends (`inTime` – `outTime`), how often it
 * repeats and in which direction. Everything else of how it plays — speed, `whenStopped`, `whenFinished`, `jumpTransition`
 * — is its timeline's; it never waits (1.46 — a segment could say those five until then). Left out, it plays once, forward.
 * `inTime` = `outTime` is A POINT: it holds that frame, and a step on it never ends by itself (its `flowStep.finished`
 * entries are not read) — it is left by an event. A step that plays a whole timeline plays as the timeline does, loop and
 * direction included, but not its delay. A segment plays nothing by itself: a flow step plays it, or the page
 * (`player.getTimeline(t).playSegment(s)`, the action `timeline.playSegment`). A Lottie marker is one (a name, a time and a
 * length). Only a time timeline has segments.
 * @public
 */
export interface PxTimelineSegment extends Partial<Pick<_PxTimeTimeline, 'iterations' | 'iterationDirection'>> {
    /** What a step, `show` and the page call it — and what the editor shows. Unique in its timeline: a later segment with
     *  a name already used there is not read, with a warning. */
    name: string;
    /** CONTENT ms where it begins. */
    inTime: number;
    /** CONTENT ms where it ends. Equal to `inTime`: a point — it holds that frame. */
    outTime: number;
}

/** @public @advanced */
export const PxTimelineSegmentSchema = implementsInterface<PxTimelineSegment>()(px.object({
    name: px.string(),
    inTime: px.number(),
    outTime: px.number(),
    // no stated defaults: repeats and direction left out are once, forward — said by the rule above, the same for every segment
    iterations: px.union([px.number(), px.literal('infinite')]).optional(),
    iterationDirection: px.enum([PxPlaybackDirection.normal, PxPlaybackDirection.reverse, PxPlaybackDirection.alternate, PxPlaybackDirection.alternateReverse] as const).optional(),
}));
const _ck_PxTimelineSegment: KeysMatch<PxInfer<typeof PxTimelineSegmentSchema>, Required<PxTimelineSegment>> = true;

/**
 * A FLOW STEP (2026-11-22; 1.35: inside its flow, pointing at its material) — a box of its flow: it plays ONE timeline —
 * the whole of it, or one of its segments. Of the steps of one flow exactly one is current; while it is current, its
 * segment plays with the ordinary playback, by the segment's settings. How two steps hand over is the connector's:
 * {@link _PxStepTransition}. An entrance or an exit is a step of its own, left at its end by a `flowStep.finished` entry.
 * @public
 */
export interface _PxFlowStep {
    /** What the actions, `show` and the page call it (`{ flow, step }`, `player.getFlow(f).goTo(step)`) — and what the editor
     *  shows. Unique in its flow: a later step with a name already used there is ignored, with a warning (PX1115). */
    name: string;
    /** The timeline it plays — a `name` of `animator.timelines`; none: the timeline with no name (1.36 — `default` until then). */
    timeline?: string;
    /** The segment of that timeline it plays — none: the whole timeline (its own `inTime` / `outTime`). */
    segment?: string;
    /** Instead of a timeline — the flow it plays (1.56), a `name` of `animator.flows`: every stream of that flow starts as the step does and is
     *  back at its Entry once the step is left. The step has finished when every one of them has. That flow has no playback of its own:
     *  this one starts, stops and pauses it, and its settings are not read. Not its own flow, straight or through another; and not a flow
     *  that a step of another stream plays at the same time. */
    flow?: string;
}

/** @public @advanced */
export const PxFlowStepSchema = implementsInterface<_PxFlowStep>()(px.object({
    name: px.string(),
    timeline: px.string().optional(),
    segment: px.string().optional(),
    flow: px.string().optional(),
}));
/** @public */
export type PxFlowStep = PxInfer<typeof PxFlowStepSchema>;
const _ck_PxFlowStep: KeysMatch<PxFlowStep, _PxFlowStep> = true;

/** A step as the engines read it — its segment's range, repeats and direction laid flat on it and `initial` from its flow's
 *  stream's `initialStep` (`flowStepViewsOf`). `id` is its KEY — unique in the file (`flowStepKey(flow, name)`); `name` is its own.
 *  NOT a wire shape. @public @advanced */
export interface PxFlowStepView extends Partial<Pick<_PxTimeTimeline, 'inTime' | 'outTime' | 'iterations' | 'iterationDirection'>> {
    id: string;
    name: string;
    flow: string;
    /** The stream it is in (1.54). */
    stream: string;
    timeline?: string;
    /** The segment it plays — none: the whole timeline. */
    segment?: string;
    /** The flow it plays (1.56, its own `flow`) — then no timeline: `flow` here is the one it is IN. */
    plays?: string;
    /** Where its stream starts — the stream's `initialStep` names it. */
    initial?: boolean;
}

/** WHEN a flow plays, and what shows while it does not (1.54 — a timeline's keys until then): the settings of its one playback —
 *  every stream of it starts, stops, pauses and leaves the screen together. The page's `timelineOptions` take them too. @public */
export interface _PxFlowSettings {
    /** Wait before it starts, ms. Negative skips ahead. Waited whenever the flow starts from rest — every `flow.start`, a
     *  `flow.play` from rest — never on a resume from a pause, nor as it goes from a step to another. */
    delay?: number;
    /** What is shown while IDLE — before the first play, back at the start after a jump or an animate there: `static` (default) = the SVG as it
     *  is in the file, no animation applied; `firstFrame` = the first frame of the step it stands at.
     *  Named after the state it governs, WAAPI's `idle`; see {@link PxWhenIdle}. */
    whenIdle?: PxWhenIdle;
    /** Where a stop takes the picture, and how (1.29; `actions["flow.stop"]` until then): `jumpToStart` (default),
     *  `animateToStart` (the `returning` state), `jumpToEnd`, `animateToEnd` (after the current pass; both rest `finished`,
     *  then `whenFinished` applies), `animateToEndAndBack`. For a flow of ONE timeline — one stream with one step; a flow of more
     *  goes back to its first steps at once, whatever this says. */
    whenStopped?: PxStopPlaybackBehavior;
    /** None of it on screen — the visibility gate's closing edge (1.29; `actions.outOfView` until then): `pause`
     *  (default), `continue`, `stop`. Back in view, the gate undoes what it did (resumes, or starts again). */
    whenOutOfView?: PxOutOfViewBehavior;
    /** How much must be on screen to count as in view (0–1, default 0.5; 0 = any visible pixel). */
    inViewThreshold?: number;
    /** How long that must hold, ms (default 150). WHY `debounce`, not `delay`: a pending open is CANCELLED when
     *  visibility drops below the threshold before the time is up — scrolling straight past starts nothing. */
    inViewDebounce?: number;
}

/** The settings' schemas, one place — a flow's, and the page's `timelineOptions`'. @internal */
const FLOW_SETTING_SCHEMAS = {
    delay: px.number(0).optional(),
    whenIdle: px.enum([PxWhenIdle.static, PxWhenIdle.firstFrame] as const, PX_PLAYBACK_DEFAULTS.whenIdle).optional(),
    whenStopped: PxStopPlaybackPresetSchema.optional(),
    whenOutOfView: PxOutOfViewPresetSchema.optional(),
    inViewThreshold: px.number(PX_PLAYBACK_DEFAULTS.inViewThreshold).optional(),
    inViewDebounce: px.number(PX_PLAYBACK_DEFAULTS.inViewDebounce).optional(),
};

/** @public @advanced */
export const PxFlowSettingsSchema = implementsInterface<_PxFlowSettings>()(px.object(FLOW_SETTING_SCHEMAS));
/** @public */
export type PxFlowSettings = PxInfer<typeof PxFlowSettingsSchema>;
const _ck_PxFlowSettings: KeysMatch<PxFlowSettings, _PxFlowSettings> = true;

/**
 * A STREAM (1.54) — one of two things, played beside the other streams of its flow:
 *
 * | written | what it is |
 * |---|---|
 * | `{ name, steps }` | steps that take turns: exactly one is current |
 * | `{ timeline }` (1.58) | one whole timeline that no clock moves — a scroll timeline, or one its `currentTime` moves |
 *
 * The streams of a flow play at the same time and do not move each other's steps. When they play is the flow's
 * ({@link _PxFlowSettings}) — a timeline of its own hears none of it: the scrolling, or the variable, moves it from the first moment.
 * A connector (`flow.goTo`, `flow.next` …) always means "one of": at the same time is said only by a flow having several streams.
 * @public
 */
export interface _PxStream {
    /** What an action and the page call it (`player.getFlow(f).getStream(name)`) — and what the editor shows. Unique in its flow. Every
     *  stream of steps has one; one with a `timeline` has none — it is called by its timeline. */
    name?: string;
    /** The step it starts at — a `name` of its `steps`. None: its first step — or, when `actions` has ways out of its Entry (`when.entry`,
     *  1.55), only those lead out of it. WHY on the parent: the start is said once — as
     *  dotLottie's `initial`, XState's `initial` and SCXML's `initial`. */
    initialStep?: string;
    /** Its steps, in order — `next` / `previous` follow it. A step's name is unique in the whole flow. */
    steps?: Array<PxFlowStep>;
    /** Instead of steps (1.58) — a timeline the scrolling or a variable moves, a `name` of `animator.timelines`: the whole of it, from the
     *  flow's first moment. No step, no Entry, no connector; the flow's start, stop and pause do not touch it. A timeline a clock moves has
     *  no place here: it is a step's. */
    timeline?: string;
}

/** @public @advanced */
export const PxStreamSchema = implementsInterface<_PxStream>()(px.object({
    name: px.string().optional(),
    initialStep: px.string().optional(),
    steps: px.array(PxFlowStepSchema).optional(),
    timeline: px.string().optional(),
}));
/** @public */
export type PxStream = PxInfer<typeof PxStreamSchema>;
const _ck_PxStream: KeysMatch<PxStream, _PxStream> = true;

/**
 * A FLOW (2026-11-22; 1.54: it holds streams) — one complete behaviour of the file: its streams, played at the same time, and
 * when they play. A start plays every stream from its first step; a stop takes every stream back there; a paused flow does not
 * move its streams until it carries on. One flow of a file plays: the one `playByDefault` names, else the first. A file with no flow plays its first timeline.
 * @public
 */
export interface _PxFlow extends _PxFlowSettings {
    /** What an action and the page call it (`player.getFlow(name)`) — and what the editor shows. Unique in the list. */
    name: string;
    /** What plays, at the same time — each a chain of steps, or a timeline that no clock moves (1.58). */
    streams?: Array<PxStream>;
}

/** @public @advanced */
export const PxFlowSchema = implementsInterface<_PxFlow>()(px.object({
    name: px.string(),
    ...FLOW_SETTING_SCHEMAS,
    streams: px.array(PxStreamSchema).optional(),
}));
/** @public */
export type PxFlow = PxInfer<typeof PxFlowSchema>;
const _ck_PxFlow: KeysMatch<PxFlow, _PxFlow> = true;

/**
 * The time-driven timeline. Declared as an interface so a rename inside the schema below is a
 * COMPILE error rather than a silent wire-format change — `resolveAnimatorTimeline` reads the
 * timeline through `any`, so without this lock nothing else in the repo would notice.
 */
export interface _PxTimeTimeline {
    /** What steps, tracks (`byTimeline`), actions and the page call it — and what the editor shows; unique in `timelines`
     *  (1.35; `id` until then). None: the default timeline — at most one, and nothing may name it. */
    name?: string;
    /** Its named parts (1.35) — what flow steps and the page play. See {@link PxTimelineSegment}. */
    segments?: Array<PxTimelineSegment>;
    /** Optional: an absent `type` (or an absent `timeline`) already means this member. */
    type?: 'time';
    /** How the animated attributes get updated. Default `auto`. WHY `engine`, not `mode`: it picks HOW attributes
     *  are driven (an implementation preference), not WHAT you see; see {@link PxTimelineEngineSetting} for `native`. */
    engine?: PxTimelineEngineSetting;
    /** Target fps for the player's frame loop — a parameter of the `engine` chosen above, so it
     *  sits beside it. Uncapped when absent; ignored by every engine except the frame loop. */
    frameRate?: number;
    /** CONTENT ms where the window begins (first-use review §4). Default 0. WHY `inTime` / `outTime`, not
     *  `startTime` / `endTime`: they are the editor's in and out points — positions in the CONTENT, not in the playback
     *  (a playback with `iterations: 3` has one `outTime` and three passes). */
    inTime?: number;
    /** CONTENT ms where the window ends. The editor always writes it; absent, the player derives
     *  it — the max raw keyframe time across all animations, else the old default length. */
    outTime?: number;
    /** The SPEED one pass plays at: 1 (default) = one content ms per playback ms, 2 = twice as fast, 0.5 = half. The
     *  handle's `timeline.setSpeed()` replaces it at runtime; `timeline.setDurationAtSpeed(ms)` is the same knob asked for as a
     *  length. WHY a speed, not a duration (`playDuration` until 1.15): every player spells speed as a factor
     *  (lottie-web `setSpeed`, WAAPI `playbackRate`, GSAP `timeScale`) and a factor needs no knowledge of the content's
     *  length. WHY `playback…` (`playSpeed` until 1.21): "playback speed" is how media players say it, and the handle's
     *  family reads the same (`timeline.getDurationAtSpeed()`, `timeline.getCurrentTimeAtSpeed()`). Must be positive; direction is
     *  `iterationDirection`. */
    playbackSpeed?: number;
    /** Where the playhead stands, CONTENT ms (1.53) — a number holds that frame; a formula (`"=step * 400"`) follows its
     *  variables as they change; clamped to the window. Written: no clock moves this timeline — it always runs, no trigger
     *  starts it, and the clock's keys (`playbackSpeed`, `iterations`, …) are not read. In a flow it is a stream by
     *  itself — `{ "timeline": "bar" }` (1.58). */
    currentTime?: number;
    /** How long the playhead takes to catch up with a new `currentTime`, ms (1.53) — the scroll timeline's `smoothing`.
     *  Default 0: at once. */
    smoothing?: number;
    /** Repeat count, or `'infinite'` — WAAPI's word and values. */
    iterations?: number | 'infinite';
    /** Each iteration's direction (`reverse` applies to a single pass too — still one iteration). WAAPI's
     *  `direction`, with `iteration` in front because it is per iteration — a scroll timeline has an axis direction of
     *  its own; `alternateReverse` is `alternate-reverse` in the format's camelCase, like every value. */
    iterationDirection?: PxPlaybackDirection;
    /** How a jump is made — read by every jump word: `whenStopped` `jumpToStart` / `jumpToEnd`, `whenFinished`
     *  `jumpToStart` (1.37). None: at once. A `flow.stop` entry may say its own
     *  (`with.jumpTransition`). See {@link _PxJumpTransition}. */
    jumpTransition?: PxJumpTransition;
    /** What the picture shows once the playback is `finished` — the natural end, or a stop that went there: `hold` the
     *  last frame (default), `jumpToStart` / `animateToStart` back to the rest pose. The playback stays `finished` either
     *  way. The runtime view derives `fill` from it and `whenIdle`. (`atEnd` until 1.25, `actions.finish` until 1.23.) */
    whenFinished?: PxWhenFinished;
}

/** The time-driven member of {@link PxTimelineSchema} — what an absent `type` selects. Exported
 *  so a reader can ask it what an omitted field means (`PxTimeTimelineSchema.defaults.whenIdle`).
 *  @public @advanced */
export const PxTimeTimelineSchema = implementsInterface<_PxTimeTimeline>()(px.object({
    name: px.string().optional(),
    segments: px.array(PxTimelineSegmentSchema).optional(),
    type: px.literal('time').optional(),
    engine: PxTimelineEngineSchema,
    frameRate: px.number().optional(),
    // First-use review §4: the content WINDOW replaces `duration` — `inTime`/`outTime` are
    // content ms (the editing in/out points). `outTime` has a DERIVED default (max keyframe
    // time), so the schema states no constant for it.
    inTime: px.number(0).optional(),
    outTime: px.number().optional(),
    playbackSpeed: px.number(1).optional(),
    // 1.53: absent = the clock moves it — no constant to state
    currentTime: px.number().optional(),
    smoothing: px.number(0).optional(),
    iterations: px.union([px.number(PX_DEFAULT_ITERATIONS), px.literal('infinite')], PX_DEFAULT_ITERATIONS).optional(),
    iterationDirection: px.enum([PxPlaybackDirection.normal, PxPlaybackDirection.reverse, PxPlaybackDirection.alternate, PxPlaybackDirection.alternateReverse] as const, PxPlaybackDirection.normal).optional(),
    jumpTransition: PxJumpTransitionSchema.optional(),
    whenFinished: PxWhenFinishedSchema.optional(),
}));
const _ck_PxTimeTimeline: KeysMatch<PxInfer<typeof PxTimeTimelineSchema>, _PxTimeTimeline> = true;

// Scroll-driven — the scrolling moves the playhead; nothing starts, pauses or finishes it, so none of the clock keys
// exist here. One member for every case: `follows` says what is followed (an element across the screen, or how far
// something is scrolled), `firstFrameWhen` / `lastFrameWhen` the stretch, `holdOnScreen` a held element.
// Inside the player the `…DomElement` words become the browser's ViewTimeline, the `…Scroll` words its ScrollTimeline.

/** The scroll timeline. Locked by an interface, like the time member. */
export interface _PxScrollTimeline {
    /** What tracks (`byTimeline`), steps and actions call it — and what the editor shows; unique in `timelines` (1.35; `id`
     *  until then). None: the default timeline (at most one). */
    name?: string;
    type: 'scroll';
    /** What the playhead follows. Default `thisDomElement`. */
    follows?: PxScrollFollows;
    /** A CSS selector in the page: the element for `pageDomElement`, the scrolling box for `containerScroll`. */
    selector?: string;
    /** When the first frame is shown. Default `appears` (an element), `{ scrolled: 0 }` (a scroll), `fullyIn` (held). */
    firstFrameWhen?: PxScrollMomentWire;
    /** When the last frame is shown. Default `gone` (an element), `{ scrolled: 1 }` (a scroll), `startsToLeave` (held). Or a
     *  distance after the first frame, `{ scrolledBy: px }` (1.52) — one pass per that many px. */
    lastFrameWhen?: PxScrollLastMomentWire;
    /** Held in place on the screen while the page scrolls on, and plays meanwhile — instead of `follows`. */
    holdOnScreen?: boolean | PxHoldOnScreen;
    /** Which way the scrolling goes. Absent = the way the page scrolls. */
    axis?: PxScrollAxis;
    /** How long the playhead takes to catch up with the scrolling, ms. */
    smoothing?: number;
    /** CONTENT ms where the window begins. Default 0. */
    inTime?: number;
    /** CONTENT ms where the window ends — the keyframes spread between the two moments end here. */
    outTime?: number;
    /** How many times it plays between the two moments. Finite — or `'infinite'` with `lastFrameWhen: { scrolledBy }`
     *  (1.52): one pass per that many px, without end, forwards and backwards from the first frame. */
    iterations?: number | 'infinite';
    /** How the animated attributes get updated. Default `auto`. */
    engine?: PxTimelineEngineSetting;
}

/** The scroll member of {@link PxTimelineSchema}. @public @advanced */
export const PxScrollTimelineSchema = implementsInterface<_PxScrollTimeline>()(px.object({
    name: px.string().optional(),
    type: px.literal('scroll'),
    follows: px.enum([PxScrollFollows.thisDomElement, PxScrollFollows.parentDomElement, PxScrollFollows.pageDomElement,
        PxScrollFollows.pageScroll, PxScrollFollows.containerScroll] as const, PxScrollFollows.thisDomElement).optional(),
    selector: px.string().optional(),
    firstFrameWhen: PxScrollMomentSchema.optional(),
    lastFrameWhen: PxScrollLastMomentSchema.optional(),
    holdOnScreen: px.union([px.boolean(), PxHoldOnScreenSchema]).optional(),
    // no stated default: absent is "the way the page scrolls", which is neither value
    axis: px.enum([PxScrollAxis.vertical, PxScrollAxis.horizontal] as const).optional(),
    smoothing: px.number().optional(),
    inTime: px.number(0).optional(),
    outTime: px.number().optional(),
    iterations: px.union([px.number(), px.literal('infinite')]).optional(),
    engine: PxTimelineEngineSchema,
}));
const _ck_PxScrollTimeline: KeysMatch<PxInfer<typeof PxScrollTimelineSchema>, _PxScrollTimeline> = true;

/** @public @advanced */
export const PxTimelineSchema = px.discriminatedUnion('type', [
    PxTimeTimelineSchema,   // first = the member an absent `type` selects
    PxScrollTimelineSchema,
]);
/** @public */
export type PxTimeline = PxInfer<typeof PxTimelineSchema>;


// ============================================================================
// ANIMATOR CONFIG
// ============================================================================

/**
 * Global animation configuration that applies to all animations in the document.
 * Defines timing, playback behavior, and rendering strategy.
 */
export interface _PxAnimatorConfig {

    /** RUNTIME VIEW ONLY (not wire — the wire spells it `timeline.engine`, on every
     *  timeline type; same word both sides). How the animated attributes get updated;
     *  see {@link PxTimelineEngineSetting}. */
    engine?: PxTimelineEngineSetting;

    /** RUNTIME VIEW ONLY (not wire — the wire spells the window `timeline.inTime`/`outTime`).
     *  The resolved CONTENT WINDOW LENGTH in ms (`outTime − inTime`): the engines' one length. */
    duration?: number;

    /** RUNTIME VIEW ONLY. The resolved window start in CONTENT ms — `normalizeBindings` shifts
     *  every keyframe time by it, so the engines keep sampling from 0. Default 0. */
    inTime?: number;

    /** RUNTIME VIEW ONLY. The file's `timeline.playbackSpeed` — the speed the player starts at; the handle's
     *  `timeline.setSpeed()` replaces it. Absent = 1. */
    playbackSpeed?: number;

    /** Delay before animation starts in milliseconds */
    delay?: number;

    /** RUNTIME VIEW ONLY. The file's `timeline.currentTime` (1.53) — where a variable holds the playhead (a formula
     *  travels as its text; the engines never read it — the units stand the timeline there). */
    currentTime?: number;

    /** RUNTIME VIEW ONLY. The file's `timeline.smoothing` of a time timeline (1.53) — how long its playhead takes to
     *  catch up with a new `currentTime`, ms. */
    smoothing?: number;

    /**
     * Number of times to repeat the entire document timeline. Use `"infinite"` for endless loop.
     *
     * This repeats **all properties across all elements** as a unit. It is independent of
     * per-property `loop` configuration: if a property uses `loop`, its keyframes are already
     * expanded to fill `duration` before `iterations` takes effect — the two do not interfere,
     * but they do compose (a looping property inside an infinitely iterating document loops
     * within each iteration).
     */
    iterations?: number | "infinite";

    /** After a natural finish, snap the document back to its start state (same
     *  mechanics as a `jumpToStart` stop). Off by default — the animation
     *  holds its end state per `fill`. */
    resetOnFinish?: boolean;

    /**
     * Defines which values are applied before/after the active animation period
     * (maps directly to the Web Animations API `fill` option).
     * Defaults to `'forwards'` when not set so that elements hold their final
     * state after the animation ends — consistent with Lottie and other animation
     * runtimes. Without this default, seeking to the last frame would cause
     * elements to revert to their pre-animation state.
     */
    fill?: PxFillMode;

    /** Direction of animation playback */
    direction?: PxPlaybackDirection;

    /** RUNTIME VIEW ONLY — the wire spells it `timeline.frameRate`. Target frame rate for the
     *  player's frame loop; ignored by WAAPI, React Native and the pre-rendered CSS export. */
    frameRate?: number;

    /** WHAT HAPPENS ON AN EVENT — the list of entries (wire AND view: the root of `animator`, beside `timelines`, since
     *  an entry may name any timeline or step; `actionTriggers` until 1.29). Absent and `[]` are the same: nothing starts
     *  it (the manual document); a file that plays by itself has `{ "name": "flow.start", "triggers": [{ "event": "load" }] }`. WHY: a
     *  default nobody wrote is a guess. A scroll timeline reads none: nothing starts it. */
    actions?: PxActions;
    /** RUNTIME VIEW ONLY — `actions` laid flat, one action per trigger (`flatActionsOf`): what the engines read. */
    flatActions?: Array<PxFlatAction>;
    /** RUNTIME VIEW ONLY — the entries with no triggers that act when their `when` becomes true (`flatConditionsOf`, 1.33). */
    flatConditions?: Array<PxFlatCondition>;
    /** RUNTIME VIEW — the playing flow's `whenStopped`, carried through (the executor reads it). */
    whenStopped?: PxStopPlaybackBehavior;
    /** RUNTIME VIEW — the default timeline's `jumpTransition`, carried through: how its jumps are made. */
    jumpTransition?: PxJumpTransition;
    /** RUNTIME VIEW — the playing flow's `whenOutOfView`, carried through (the gate reads it). */
    whenOutOfView?: PxOutOfViewBehavior;
    /** The wire's rest pose, carried through so a WRITER round-trips it; the engines read `fill`. */
    whenIdle?: PxWhenIdle;
    /** The wire's `whenFinished`, carried through (the executor reads it; the engines read `fill` / `resetOnFinish`). */
    whenFinished?: PxWhenFinished;
    /** RUNTIME VIEW ONLY — the steps of every flow as the engines read them (`flowStepViewsOf`): the player plans them (`PxUnits`). */
    flowStepViews?: Array<PxFlowStepView>;
    /** The flows, as written (wire AND view; `stateMachines` 11-20) — each holds its steps (1.35). */
    flows?: Array<PxFlow>;
    /** The flow that plays when the page says nothing (wire AND view; 1.54 — a flow's `name`; a story, a flow or a timeline from
     *  1.47). None: the first flow with steps. */
    playByDefault?: string;
    inViewThreshold?: number;
    inViewDebounce?: number;

    /** Named easings, animations and embedded fonts — referenced by elements and bindings */
    definitions?: PxDefinitions;

    /**
     * The bind-by-id document (a pre-rendered SVG + JS export, no `children`): the elements
     * already exist as markup, so instead of carrying them again the document lists WHICH
     * element plays WHICH named animations — see {@link _PxBinding}. Written by the editor's
     * exporter only; a self-contained document keeps its keyframes on the nodes (`node.animate`).
     *
     * @example [{ element: "#_px_3cnuvau3", animateWith: ["a0"] }]
     */
    bindings?: Array<PxBinding>;

    /**
     * RUNTIME VIEW ONLY (not wire) — what ADVANCES the animation. `'time'` (default)
     * is the player's own clock; `'scroll'` is scroll-linked playback ("scrubbing"), matching
     * CSS scroll-driven animations.
     *
     * The wire spells this as the first timeline's `type` ('time' — or absent — vs 'scroll');
     * `resolveAnimatorTimeline` folds it into this field for the engines.
     * Distinct from a `flow.start` action of `actions`, which says what STARTS the animation: one
     * names the beginning, this one names what moves the playhead afterwards.
     */
    timelineSource?: string;

    /** RUNTIME VIEW ONLY (not wire) — the scroll timeline's own settings, only consulted when
     *  `timelineSource: 'scroll'`. The wire spells them inside `timeline`. */
    scroll?: PxScrollSettings;

    /** The timelines — THE wire spelling (2026-11-20; one `timeline` object until then): a flat list, each a
     *  discriminated `{ type?: 'time' | 'scroll', … }` object. The first is the default one — plain keyframes ride it,
     *  `player.timeline` reads it; every other has an `id`. The flat fields above are the internal runtime view
     *  `resolveAnimatorTimeline` produces from the first. */
    timelines?: Array<PxTimeline>;

    /**
     * WIRE FORMAT VERSION, `"a.b.c"` — the layering, not a build number:
     *   `a.b`  the PLAYER schema. A reader at `a.b` reads any file at `a.[b' <= b]`.
     *   `c`    the EDITOR's extension on top of that player schema (`meta.*`). The player
     *          ignores it entirely; it is scoped to `(a,b)` and restarts when `b` moves.
     *
     * A mismatch on its own means NOTHING and must never warn: a bump says the schema gained
     * something, not that this document uses it. The number is consulted only when a
     * conversion needs it, or when unknown content was actually met — where it turns
     * "something is wrong" into "written for 1.5, this build reads 1.1; update the player".
     *
     * ABSENT means unknown, never "oldest": no version is assumed and no migration is guessed.
     *
     * WHY `version`, not `schemaVersion`: inside `animator` the word already says whose version it is, and the
     * three-part number is this format's own (above), not semver — a longer name would promise the wrong thing.
     */
    version?: string;
}

// ============================================================================
// BINDINGS — the bind-by-id document (a pre-rendered SVG + JS export)
// ============================================================================

/**
 * `effects.show` (1.33; `showIn` since 1.31) — the element is shown only while its `when` holds: one of `when.flowSteps`
 * is current, in any flow; hidden (`display: none`) otherwise, at once. A flow that does not run counts as at its start
 * step. An empty list says nothing: shown always. HIDDEN THE SAME WAY AS `showOneChild` ({@link _PxShowOneChildEffect}) —
 * change both together. WHY an effect: it is the player's behaviour on the element, not an SVG attribute — and it needs the
 * flows at run time, so it is the one effect the lowering keeps on the node (and the pre-rendered SVG on the element's
 * binding). WHY `when`: the test is one part, later settings (how it appears) another — they never mix in one object;
 * and it is the `when` an entry of `actions` has.
 * @public
 */
export interface _PxShowEffect {
    when: _PxShowWhen;
}

/** `effects.show.when` — what must hold for the element to show: ANY of its pointers (1.35). @public */
export interface _PxShowWhen {
    /** Shown while one of these steps is current — or plays, during a change. */
    flowSteps?: Array<PxFlowStepRef>;
    /** Shown while one of these plays — a segment as any part of a step (its main part, its in- or out-transition) or by
     *  the page's call; a whole timeline while any part of it plays. */
    timelineSegments?: Array<PxTimelineSegmentRef>;
}

/** @public @advanced */
export const PxShowWhenSchema = implementsInterface<_PxShowWhen>()(px.object({
    flowSteps: px.array(PxFlowStepRefSchema).optional(),
    timelineSegments: px.array(PxTimelineSegmentRefSchema).optional(),
}));
/** @public @advanced */
export const PxShowEffectSchema = implementsInterface<_PxShowEffect>()(px.object({
    when: PxShowWhenSchema,
}));
/** @public */
export type PxShowEffect = PxInfer<typeof PxShowEffectSchema>;
const _ck_PxShowEffect: KeysMatch<PxShowEffect, _PxShowEffect> = true;

/** One child `showOneChild` can show — as the lowering lists them (`element`: `'#id'`, the id renaming follows it). @public */
export interface _PxShowOneChildOption {
    element: string;
}
/** @public @advanced */
export const PxShowOneChildOptionSchema = implementsInterface<_PxShowOneChildOption>()(px.object({
    element: px.string(),
}));

/**
 * `effects.showOneChild` (1.33; `showOneOf` since 1.32) — on a group: of its children exactly ONE is shown, `when.position`
 * says which (1.44; `when.index` until then); the others are hidden — opacity 0 and no pointer events (1.42; `display: none` until then, as `show` still
 * does). A keyframed position (1.42) becomes each child's own `opacity` keyframes, switching at its keys — every engine
 * plays it as any animation (a sprite). WHY `when`: the same shape as `show` — the test in `when`, later
 * settings beside it.
 * @public
 */
export interface _PxShowOneChildEffect {
    when?: _PxShowOneChildWhen;
    /** The children, as the lowering lists them (the plain document, a pre-rendered file's binding) — none: the group's own. */
    options?: Array<_PxShowOneChildOption>;
}

/** `effects.showOneChild.when` — which child shows. @public */
export interface _PxShowOneChildWhen {
    /** The child shown, counted as a designer's layer list shows them (1.44): `1` the child drawn on TOP — the LAST in
     *  `children` — `2` the one under it, … (`index` until then: `0` the first in `children`). A fraction is rounded down;
     *  out of range: the top or the bottom one (1.42). Static, `=name`, `=…` or keyframes (1.42 — a sprite; each
     *  key switches at once, as a step easing). Default `1`. */
    position?: number | _PxPropertyAnimation;
}

/** @public @advanced */
export const PxShowOneChildWhenSchema = implementsInterface<_PxShowOneChildWhen>()(px.object({
    position: px.union([px.number(1), PxPropertyAnimationSchema]).optional(),
}));
/** @public @advanced */
export const PxShowOneChildEffectSchema = implementsInterface<_PxShowOneChildEffect>()(px.object({
    when: PxShowOneChildWhenSchema.optional(),
    options: px.array(PxShowOneChildOptionSchema).optional(),
}));
/** @public */
export type PxShowOneChildEffect = PxInfer<typeof PxShowOneChildEffectSchema>;
const _ck_PxShowOneChildEffect: KeysMatch<PxShowOneChildEffect, _PxShowOneChildEffect> = true;

/**
 * One binding: WHICH element (`target`, `#id`-spelled like every element reference) plays
 * WHICH named animations (`animateWith` — names into `definitions.animations`, applied in
 * order, always an array).
 *
 * `…With` is the format's naming convention for "by name, from `definitions`" (review 2.12):
 * a bare key holds the thing itself (`node.animate` holds keyframes); `<key>With` holds an
 * ARRAY of names of the same concept (`animateWith` → `definitions.animations`). Two kinds of
 * reference, two spellings — `source` / `target` point at ELEMENTS (`#id`), `…With` points at
 * DEFINITIONS. Nothing else uses the convention yet; it is written down here so the next
 * key that refers to a definition by name spells it the same way.
 */
export interface _PxBinding {
    /** The element to animate — one of this file's elements, written `'#id'`; NOT a CSS selector (no `.class`, no
     *  `svg > g`). WHY `element` (`target` until 2026-11-15): a first reader knows the word; it is the format's one word
     *  for "one of this file's own elements" — a binding's, an event's — where a page element is a `selector`. */
    element: string;
    /** Names into `definitions.animations`, applied in order. */
    animateWith: Array<string>;
    /** The element's `effects.show` (1.33; `showIn` 1.31) — a pre-rendered SVG has no nodes, so it rides here. */
    show?: _PxShowEffect;
    /** The group's `effects.showOneChild` (1.33; `showOneOf` 1.32) — `when.position` may be written as a binding (`=name`)
     *  here: the pre-rendered player reads it from its variables. */
    showOneChild?: _PxShowOneChildEffect;
}

/** @public @advanced */
export const PxBindingSchema = implementsInterface<_PxBinding>()(px.object({
    element: px.string(),
    animateWith: px.array(px.string()),
    show: PxShowEffectSchema.optional(),
    showOneChild: PxShowOneChildEffectSchema.optional(),
}));

/** @public */
export type PxBinding = PxInfer<typeof PxBindingSchema>;
const _ck_PxBinding: KeysMatch<PxBinding, _PxBinding> = true; // the key sets are identical

// The WIRE format (review §2.1): playback dynamics live only inside `timeline` —
// the flat spelling (`trigger`/`delay`/`iterations`/`fill`/`direction`/`resetOnFinish`/
// `timelineSource`/`scroll`) is NOT part of the format. It exists only as the internal
// runtime VIEW (`_PxAnimatorConfig`) that `resolveAnimatorTimeline` produces for the engines.
/** @public @advanced */
export const PxAnimatorConfigSchema = implementsInterface<_PxAnimatorConfig>()(px.object({
    // (`mode`, `duration` and `frameRate` live INSIDE `timeline` on the wire — §2.8; they exist
    // at this level only on the runtime view, like the rest of the playback dynamics.)
    // THE spelling of "what advances progress" — the clock or the scrolling (review §2.1); several since 2026-11-20.
    // the flow that plays when the page says nothing — none: the first (1.54)
    playByDefault: px.string().optional(),
    timelines: px.array(PxTimelineSchema).optional(),
    flows: px.array(PxFlowSchema).optional(),
    actions: PxActionsSchema.optional(),
    definitions: PxDefinitionsSchema.optional(),
    bindings: px.array(PxBindingSchema).optional(),
    // Declared HERE because this is a closed object: an undeclared key would be stripped by
    // `sanitize` and flagged by strict validation on our own files.
    version: px.string().optional(),
}));

/**
 * The document's `animator` block as written in a file: `timeline`, `definitions`, `bindings`,
 * `version` — the playback dynamics live inside `timeline` (review §2.1).
 * A flat key (`duration`, `trigger`, …) does not type-check here: the player drops it.
 * @public
 */
export type PxAnimatorConfig = PxInfer<typeof PxAnimatorConfigSchema>;

/**
 * The flat runtime view of the `animator` block: `timeline` folded into top-level `duration`,
 * `trigger`, `delay`, `iterations`, `fill`, `direction`, `resetOnFinish`, `timelineSource` /
 * `scroll`, `engine`, `frameRate`. Not a file format — `getAnimatorConfig` and
 * `resolveAnimatorTimeline` return it, `nestAnimatorTimeline` turns it back into a
 * {@link PxAnimatorConfig}. A superset of the written shape.
 * @public @advanced
 */
export type PxAnimatorRuntimeConfig = _PxAnimatorConfig;



// ============================================================================
// NODE
// ============================================================================

/**
 * Per-attribute value shape on the element body. A property key carries either:
 * - a primitive (string/number) — static SVG attribute
 * - a number array — static number-LIST attribute (`strokeDasharray: [16, 16]`);
 *   the canonical static form for list attrs (the "5,5" string form is also
 *   accepted). Raw arrays are unambiguous — only plain OBJECTS need the
 *   `{value}` wrapper.
 * - a `{value: …}` object — structured static parametric source (record-shaped
 *   static value, used by attributes whose static representation is itself a
 *   record — notably `transform: {value: PxTransformParts}`)
 * - a `{keyframes}` object — inline property animation
 *
 * The unified rule (primitive/array | `{value}` | `{keyframes}`) applies across
 * the format. For most attributes the `{value}` form is rarely used on the body
 * (a primitive suffices for static); for `transform` it is the canonical
 * structured-static shape. See `PxTransformValueSchema`.
 */
/**
 * Value of an open (undeclared) attribute key on a node — i.e. a BODY attribute.
 *
 * STATIC ONLY (R2/J3): a body attr never carries its own animation. Animation goes
 * in the parallel `animate` channel, keyed by attribute name — that is what keeps a
 * document degradable to valid static SVG. `PxPropertyAnimationSchema` used to be a
 * member here, which made an inline `"opacity": {keyframes:[…]}` schema-LEGAL even
 * though nothing writes it and nothing reads it; worse, being an all-optional object
 * schema it was ALSO what (accidentally) validated the transform parts record. The
 * parts record is now declared explicitly, so the two are no longer conflated.
 * @public @advanced
 */
export const PxAttrValueSchema = px.union([
    px.string(),
    px.number(),
    px.array(px.number()),
    // Structured static — `{value: …}` (read-accepted transitional spelling, S1).
    // `defined`, not `any`: the KEY's presence is what identifies this branch (V6).
    px.object({ value: px.defined() }),
    // Bare transform parts record — the canonical static `transform` on the wire (T2).
    PxTransformPartsSchema,
]);

/** Per-attribute value: primitive/number-array for static, `{value}` for structured
 *  static, or a bare transform parts record. NEVER an animation — see `animate` (R2). * @public
 */
export type PxAttrValue = string | number | Array<number> | { value: unknown } | PxTransformParts;


/**
 * Base interface for all SVG elements.
 * Named properties take precedence over the index signature when accessed.
 */
export interface _PxNode {

    /** SVG element type (e.g., "circle", "rect", "path", "g") */
    type: string;

    /** A REAL `type` attribute, for the elements that have one (`<feTurbulence
     *  type="fractalNoise">`, `<feFuncR type="table">`) — `type` itself is the tag name.
     *  The renderer turns this back into the attribute. */
    domType?: string;

    /** Text content of a `<text>` / `<tspan>` — the one text-content key (the DOM property name). */
    textContent?: string;

    /** Child elements (for container elements like <g>) */
    children?: PxNode[];

    /** Meta informaion about this element — the editor's, opaque to the player. */
    meta?: unknown;

    /**
     * Player-effects bucket (transformation/repeater/maskedBy/strokeTrim/retime/ref)
     * emitted by the Editor's lightweight design format. `materializeNodeEffects`
     * materializes and removes these before any other normalization, so the
     * Player never observes a non-empty `effects` after entry-point processing.
     *
     * Typed against `PxEffectsSchema` (closed object — strict-mode validation
     * flags unknown effect keys). Adding a new effect requires extending the
     * `_PxEffects` interface AND the schema in lockstep.
     */
    effects?: PxEffects;

    /**
     * In-place property animations for this element. Same shape as the
     * `node.animate` values: string ref, array of refs, inline
     * definition (`{propName: PxPropertyAnimation}`), or mixed array.
     * The static initial value of an animated property is still carried as a
     * plain attribute on the body.
     */
    animate?: PxElementAnimation;

    /**
     * Inline style declarations for this element — camelCase CSS property names, exactly like
     * React's `style` prop (`whiteSpace`, `pointerEvents`, `mixBlendMode`) → value. The web
     * player writes them to `element.style`, React Native applies them as props; an explicit
     * attribute on the node wins. An OBJECT only: no CSS text, no preset names
     * (`definitions.styles` was removed — review 2.13).
     */
    style?: Record<string, string | number>;

    /**
     * Every other key is an SVG attribute under its camelCase DOM name — the spelling React
     * uses (`strokeWidth`, `fontSize`, `viewBox`, `clipPath`), which is what the editor writes.
     * The player renders it to the standard attribute (`stroke-width`) and accepts that kebab
     * spelling on the way in. A value is either a primitive (static) or a PxPropertyAnimation
     * (in-place animation `{ keyframes: [...] }`).
     */
    [camelCaseDomKey: string]: unknown;
}

// ============================================================================
// PLAYER-EFFECTS BUCKET — INTERFACES + SCHEMAS (linked via `implementsInterface`)
// ============================================================================
//
// Schemas for the `node.effects` payload emitted by the Editor's lightweight
// design format. `materializeNodeEffects` (in `effects/PlayerEffectsUtil.ts`)
// materializes and removes these before any other normalization, so the Player
// never observes a non-empty `effects` after entry-point processing.
//
// Each effect is declared as a `_Px*` interface, paired with a `Px*Schema`
// wrapped in `implementsInterface<_Px*>()(…)`. The runtime schema and the
// compile-time interface drift together: a new field added to either without
// matching the other is a TS error. `KeysMatch` asserts key-set equality so
// renames are caught too. This is the same pattern used by `PxKeyframe`,
// `PxLoop`, etc. earlier in this file.
//
// `effects/types.ts` re-exports these types so the applier internals
// (`effects/*.ts`) can still `import from './types'` unchanged.

/** Fixed-length 2-number tuple. `[x, y]` for positions, `[sx, sy]` for scale, …. @public */
export type PxVec2 = [number, number];

// The VALUE grammars of the animatable channels — `readAnimatable` casts static and keyframe values with them.
/** @internal */
export const PxVec2Schema = px.tuple([px.number(), px.number()] as const);
/** @internal */
export const PxChannelNumberSchema = px.number();
/** A path slot's value: the `d` string, or the `{pathData}` keyframe-value object. @internal */
export const PxPathValueSchema = px.union([px.string(), PxPathDataValueSchema]);

/**
 * Animatable wire value — the ONE grammar for every animatable slot:
 *
 *   T                      — raw static (non-object T)
 *   { value: T }           — structured static
 *   PxPropertyAnimation    — animated: `{value?, keyframes, loop?, autoOrient?}`
 *
 * The animated form IS `PxPropertyAnimation` — the exact object `node.animate`
 * channels use — so effect slots and node attributes share one schema, one
 * reader (`effects/transformParts.readAnimatable`) and one loop-materialization
 * path. `value` inside the animated form is the optional static baseline (see
 * `_PxPropertyAnimation.value`).
 *
 * Generic over the per-kf value type `T` for compile-time narrowing of the
 * static / `{value}` forms. The animated form uses the lib's non-generic
 * `PxKeyframe` (whose `value` is `any`) — kf values are read with care in the
 * applier (the visualModel walker / `interpParts` know per-property shapes).
 * @internal
 */
export type PxAnimatable<T> = T | { value: T } | _PxPropertyAnimation;

// ORDER LAW (same medicine as PxKeyframeValueSchema): in every animatable union the
// PropertyAnimation member comes BEFORE the bare `{value}` wrapper. Union.sanitize takes
// the first member that validates, and default-mode object validation tolerates unknown
// keys — wrapper-first would route `{value, keyframes}` to the wrapper and silently strip
// the keyframes. A `{value}`-only static hitting PropertyAnimation first loses nothing
// (it declares `value` too). Validity is order-independent; only repair cares.

// PxAnimatable<number> — static number OR `{value}` static OR PxPropertyAnimation.
const PxAnimatableNumberSchema = px.union([
    PxChannelNumberSchema,
    PxPropertyAnimationSchema,
    px.object({ value: PxChannelNumberSchema }),
]);

// PxAnimatable<PxVec2> — static `[x,y]` OR `{value:[x,y]}` OR PxPropertyAnimation.
// `as const` on the tuples is REQUIRED for TS to infer `[number, number]` (a
// fixed-length tuple = `PxVec2`) instead of the looser `number[]`.
const PxAnimatableVec2Schema = px.union([
    PxVec2Schema,
    PxPropertyAnimationSchema,
    px.object({ value: PxVec2Schema }),
]);

// PxAnimatable<string> — static `"M…"` OR `{value:"M…"}` OR PxPropertyAnimation.
const PxAnimatableStringSchema = px.union([
    px.string(),
    PxPropertyAnimationSchema,
    px.object({ value: px.string() }),
]);

// ── CHANNEL vs CONFIG (V2) — the split is declared in the SOURCE, twice over ──
// An effect slot is one of exactly two kinds, and both declarations must agree:
//   channel (samplable per frame) → interface `PxAnimatable<T>` + a named
//                                   `PxAnimatable*Schema` in the schema
//   static config (read once)     → the bare type + a bare `px.*()` slot
// Never hand-inline the `[T, {value:T}, PxPropertyAnimation]` union at a slot:
// the NAME is what makes the split machine-readable. Editor side mirrors this
// with `isAnimatable: true` on the value's config.


/** Per-part editor transform (`transformBy` effect). All parts optional and animatable. */
export interface _PxTransformByEffect {
    translate?: PxAnimatable<PxVec2>;
    rotate?: PxAnimatable<number>;
    scale?: PxAnimatable<PxVec2>;
    /** Skew (skewX) in degrees — a NUMBER (matches the editor's scalar skew part). */
    skew?: PxAnimatable<number>;
    origin?: PxAnimatable<PxVec2>;
}
/** @public @advanced */
export const PxTransformByEffectSchema = implementsInterface<_PxTransformByEffect>()(px.object({
    translate: PxAnimatableVec2Schema.optional(),
    rotate: PxAnimatableNumberSchema.optional(),
    scale: PxAnimatableVec2Schema.optional(),
    skew: PxAnimatableNumberSchema.optional(),
    origin: PxAnimatableVec2Schema.optional(),
}));
/** @public */
export type PxTransformByEffect = PxInfer<typeof PxTransformByEffectSchema>;
const _ck_PxTransformByEffect: KeysMatch<PxTransformByEffect, _PxTransformByEffect> = true;


/** Per-copy repeater offsets. Each part is animatable; per-copy values scale
 *  with the copy index `i` (translate/rotate/skew × i; scale per-axis `v^i`).
 *  Static repeater values pass through as a structured `transform: {value:…}` on
 *  the per-copy wrapper; animated values are emitted as `animate.transform.keyframes`
 *  with each kf value scaled by `i`. See `effects/repeaterEffect.ts`.
 *
 *  NAMING — why `repeater`, NOT `repeat` (SCHEMA-DESIGN R5 / issues N6): this
 *  effect repeats in SPACE (N copies, each with a compounding per-copy delta), but
 *  in an ANIMATION format a bare `repeat` reads as TIME — and this format has real
 *  time-repetition concepts for it to be confused with: `animator.iterations`,
 *  per-property `loop {segmentCount, alternate}`, and SVG/SMIL's own
 *  `repeatCount`/`repeatDur`. The agent noun keeps it unambiguously spatial, and
 *  matches the term the audience already knows (After Effects "Repeater",
 *  Lottie shape item `rp`). Same principle as `maskedBy` over `mask`: prefer the
 *  form that preserves the right MEANING over the grammatically uniform one. */
export interface _PxRepeaterEffect {
    copies?: number;
    translate?: PxAnimatable<PxVec2>;
    rotate?: PxAnimatable<number>;
    /** Per-copy skew (skewX) increment in degrees — copy `i` is skewed by `skew × i`. */
    skew?: PxAnimatable<number>;
    scale?: PxAnimatable<PxVec2>;       // per-copy FACTOR (0.85 = 85% per copy), like every other scale
    origin?: PxAnimatable<PxVec2>;
}
/** @public @advanced */
export const PxRepeaterEffectSchema = implementsInterface<_PxRepeaterEffect>()(px.object({
    // STATIC config, not a channel (V2/SCHEMA-DESIGN R5): the copy COUNT is read
    // once at expansion time and never sampled — plain number, no `keyframes`.
    copies: px.number().optional(),
    translate: PxAnimatableVec2Schema.optional(),
    rotate: PxAnimatableNumberSchema.optional(),
    skew: PxAnimatableNumberSchema.optional(),
    scale: PxAnimatableVec2Schema.optional(),
    origin: PxAnimatableVec2Schema.optional(),
}));
/** @public */
export type PxRepeaterEffect = PxInfer<typeof PxRepeaterEffectSchema>;
const _ck_PxRepeaterEffect: KeysMatch<PxRepeaterEffect, _PxRepeaterEffect> = true;


/** Mask source ref + standard `<mask>` attributes.
 *  `source` is `#id` (canonical ref spelling, SCHEMA-DESIGN §4 E-5); bare `id` is legacy, read-only.
 *  `start`/`size` are the `<mask>` viewport — its `x`/`y` and `width`/`height` in
 *  `maskUnits` space. Absent = SVG's implicit mask region (−10% … 120% of the
 *  bounding box), which is also the editor's default — so they only appear when a
 *  document (typically an imported SVG) carries explicit mask bounds. */
export interface _PxMaskedByEffect {
    /** The element that becomes the mask — one of this file's elements, `#id`. (`source` until 2026-11-15.) */
    sourceElement?: string;
    maskType?: string;
    maskUnits?: string;
    maskContentUnits?: string;
    // Mask viewport in `maskUnits` space — the SVG `<mask>` attrs verbatim (B5).
    // NOT `start`/`size` pairs: those were the EDITOR's model FIELD names, never a
    // wire spelling — the editor has always written these four scalars, so the old
    // pair declaration meant the player silently dropped every non-default viewport.
    x?: number;
    y?: number;
    width?: number;
    height?: number;
}
/** @public @advanced */
export const PxMaskedByEffectSchema = implementsInterface<_PxMaskedByEffect>()(px.object({
    sourceElement: px.string().optional(),
    // SVG's own initial values — what a <mask> does when the attribute is not there.
    maskType: px.enum([PxMaskType.luminance, PxMaskType.alpha] as const, PxMaskType.luminance).optional(),
    maskUnits: px.enum([PxUnits.userSpaceOnUse, PxUnits.objectBoundingBox] as const, PxUnits.objectBoundingBox).optional(),
    maskContentUnits: px.enum([PxUnits.userSpaceOnUse, PxUnits.objectBoundingBox] as const, PxUnits.userSpaceOnUse).optional(),
    x: px.number().optional(),
    y: px.number().optional(),
    width: px.number().optional(),
    height: px.number().optional(),
}));
/** @public */
export type PxMaskedByEffect = PxInfer<typeof PxMaskedByEffectSchema>;
const _ck_PxMaskedByEffect: KeysMatch<PxMaskedByEffect, _PxMaskedByEffect> = true;


/**
 * Clip-path effect — clips the host element to a vector path. `pathData` is a standard
 * animatable slot (same grammar as the body `d` ATTRIBUTE, which keeps SVG's own name):
 * static = plain SVG path-data string (one or more subpaths); animated = `{keyframes}`
 * whose values are `{pathData:"M…"}`.
 * At apply time an animated slot lands on the generated `<path>`'s `animate.d`, so the
 * player's frame loop rewrites the clip path's `d` attribute per frame. `clip-path`
 * is a live reference, so the browser re-clips each frame (unlike `<marker>` —
 * verified across SMIL/CSS/JS/WAAPI).
 *
 * At apply time the effect generates a `<clipPath><path d/></clipPath>` def and sets
 * `clip-path="url(#auto-id)"` on the host (materializer pattern, like `maskedBy` /
 * gradient). See `effects/clipPathEffect.ts`.
 */
export interface _PxClipPathEffect {
    pathData?: PxAnimatable<string>;
}
/** @public @advanced */
export const PxClipPathEffectSchema = implementsInterface<_PxClipPathEffect>()(px.object({
    pathData: PxAnimatableStringSchema.optional(),
}));
export type PxClipPathEffect = PxInfer<typeof PxClipPathEffectSchema>;
const _ck_PxClipPathEffect: KeysMatch<PxClipPathEffect, _PxClipPathEffect> = true;


/**
 * Stroke-trim effect. `range[0..1]` is the visible fraction of the STROKE; `offset`
 * shifts the visible window along the path (also a fraction). Both are animatable.
 * `subPaths` says what that fraction is measured over: `separate` (default) trims
 * each sub-path against its own length; `combined` chains all descendant sub-path
 * lengths into one virtual path ("Trim All As One") so the window slides across
 * siblings — see `effects/strokeTrimEffect.ts`.
 *
 * NAME — renamed from `trimPath` (2026-08, hard rename, no legacy alias): this
 * trims the STROKE only. It emits `stroke-dasharray` / `stroke-dashoffset` (plus
 * `stroke-opacity` for the empty-range hide) and NEVER rewrites `d`, so the fill
 * is untouched. Lottie's same-named `ty:'tm'` is a path OPERATOR that rewrites
 * geometry (and therefore does change the fill) — the old name imported that
 * wrong mental model from the format most authors convert from.
 */
export interface _PxStrokeTrimEffect {
    offset?: PxAnimatable<number>;
    range?: PxAnimatable<PxVec2>;
    subPaths?: PxStrokeTrimSubPaths;
}
/** @public @advanced */
export const PxStrokeTrimEffectSchema = implementsInterface<_PxStrokeTrimEffect>()(px.object({
    offset: PxAnimatableNumberSchema.optional(),
    range: PxAnimatableVec2Schema.optional(),
    subPaths: px.enum([PxStrokeTrimSubPaths.separate, PxStrokeTrimSubPaths.combined] as const, PxStrokeTrimSubPaths.separate).optional(),
}));
/** @public */
export type PxStrokeTrimEffect = PxInfer<typeof PxStrokeTrimEffectSchema>;
const _ck_PxStrokeTrimEffect: KeysMatch<PxStrokeTrimEffect, _PxStrokeTrimEffect> = true;


/** Ref-attr naming rule: `source` = ref to an EXTERNAL element
 *  (clone/maskedBy/retime); `coreId` = a unit's own survivor; `partOf` = a derived node's host.
 *
 *  `<use>` retime: pure timing — the source ref lives ONCE, on the parent `clone.source`
 *  (review §4.3; retime's own duplicate `source` was removed outright — no consumer ever
 *  read it: the materializer follows `href`). Lottie's layer timing, in the timeline's own words:
 *  `offset` (Lottie `st`, document ms the source's time 0 lands on), `stretch` (Lottie `sr`, After
 *  Effects' word: 2 = twice as long, half speed), `inTime` / `outTime` (Lottie `ip` / `op`) — a
 *  VISIBILITY WINDOW on the document timeline, both or neither, implemented (2026-08) as an opacity
 *  gate on a player-side wrapper `<g>`, independent of the `offset` / `stretch` remap (see
 *  `effects/retimeEffect.ts`). WHY these keys (`start` / `timeCrop: [a, b]` until 1.20): a window is
 *  spelled as two named points everywhere else in the format (the timeline's `inTime` / `outTime`,
 *  the scroll `range`); tuples are for vectors and points. `offset`, not `start`: that word is a
 *  trigger list and an action elsewhere. */
export interface _PxRetimeEffect {
    offset?: number;
    stretch?: number;
    inTime?: number;
    outTime?: number;
}
/** @public @advanced */
export const PxRetimeEffectSchema = implementsInterface<_PxRetimeEffect>()(px.object({
    offset: px.number(0).optional(),
    stretch: px.number(1).optional(),
    inTime: px.number().optional(),
    outTime: px.number().optional(),
}));
/** @public */
export type PxRetimeEffect = PxInfer<typeof PxRetimeEffectSchema>;
const _ck_PxRetimeEffect: KeysMatch<PxRetimeEffect, _PxRetimeEffect> = true;


/**
 * `<use>` CLONE — merges the former `ref` + `retime` effects. A `<use>` is a clone
 * of something: `type`/`source` say WHAT it clones, `retime` says WHEN.
 *   - `omit: 'translate'` → content-ref: the source's own translate is left out (the
 *     clone stays where the `<use>` put it, still rotates/scales with the source);
 *     absent → direct / whole-element link (keeps translate). A future `'transform'`
 *     value may leave out the whole transform.
 *   - `source` = the source element ref, `#id` (canonical spelling, SCHEMA-DESIGN §4 E-5;
 *     bare `id` is legacy, read-only). Lives once here; the player follows `href`.
 *   - `retime` = optional time-shift (nested).
 * Omitted entirely when all-default (a bare `<use href>` carries no `clone` bucket).
 */
export interface _PxCloneEffect {
    omit?: string;
    /** The element or symbol copied — one of this file's elements, `#id`. (`source` until 2026-11-15.) */
    sourceElement?: string;
    retime?: _PxRetimeEffect;
}
/** @public @advanced */
export const PxCloneEffectSchema = implementsInterface<_PxCloneEffect>()(px.object({
    // Subtractive on purpose: the `<use>` can only point at one wrapper layer of the
    // source, so the choices form a ladder — 'translate' now, maybe 'transform' later.
    omit: px.enum([PxCloneOmit.translate] as const).optional(),
    sourceElement: px.string().optional(),
    retime: PxRetimeEffectSchema.optional(),
}));
/** @public */
export type PxCloneEffect = PxInfer<typeof PxCloneEffectSchema>;
const _ck_PxCloneEffect: KeysMatch<PxCloneEffect, _PxCloneEffect> = true;


/** A single color stop. `offset` is in `[0, 1]`; `color` is a CSS color
 *  string (`#rrggbb`, `rgb(…)`, `rgba(…)`, or named). */
export interface _PxGradientStop {
    offset: number;
    color: string;
}
/** @public @advanced */
export const PxGradientStopSchema = implementsInterface<_PxGradientStop>()(px.object({
    offset: px.number(),
    color:  px.string(),
}));
/** @public */
export type PxGradientStop = PxInfer<typeof PxGradientStopSchema>;
const _ck_PxGradientStop: KeysMatch<PxGradientStop, _PxGradientStop> = true;

/** `PxAnimatable<Array<PxGradientStop>>` schema. Static is the bare array;
 *  `{value: […]}` wraps the same; the animated form is `PxPropertyAnimation`
 *  (one timeline whose each kf's `value` is the FULL stops array at that time).
 *  LAW (SCHEMA-DESIGN R5, S9): stops are ONE animatable value — whole-array
 *  snapshots on a single timeline, deliberately NO per-stop keyframes/easing
 *  (gradient GEOMETRY animates per-slot with independent timelines). */
/** The stops slot's value grammar — one whole-array snapshot. @internal */
export const PxGradientStopsSchema = px.array(PxGradientStopSchema);

const PxAnimatableGradientStopsSchema = px.union([
    PxGradientStopsSchema,
    px.object({ value: PxGradientStopsSchema }),
    PxPropertyAnimationSchema,
]);

/** Gradient paint effect — used by both `fillGradient` and `strokeGradient`
 *  (same shape, different host attribute). Linear: `start`/`end`. Radial:
 *  `center`/`radius`/`focal`. Stops animate as one timeline; geometry stays static. */
// (The old `_PxGradientGeometryAnimation` per-scalar channel record —
// `animate: {gradientX1: …}` — was REMOVED outright, read included: geometry
// animates on the `start`/`end`/`center`/`radius`/`focal` slots. Backward compat dropped
// deliberately. Frames-engine-only note still applies to animated geometry:
// CSS/WAAPI cannot animate gradient endpoints; `mode: 'auto'` handles it.)

export interface _PxFillGradientEffect {
    type: PxGradientType;                                 // 'linear' | 'radial'
    start?:  PxAnimatable<PxVec2>;                          // linear start  ([x1,y1]; review §4.2 — plain words, no abbreviations)
    end?:    PxAnimatable<PxVec2>;                          // linear end    ([x2,y2])
    center?: PxAnimatable<PxVec2>;                          // radial center ([cx,cy])
    radius?: PxAnimatable<number>;                        // radial radius (r)
    focal?:  PxAnimatable<PxVec2>;                          // radial focal point ([fx,fy])
    stops?: PxAnimatable<Array<_PxGradientStop>>;          // single animation timeline
    gradientUnits?:  string;                              // PxUnits values
    spreadMethod?:   string;                              // PxGradientSpreadMethod values
    gradientTransform?: string;                           // static only in v1
}
/** @public @advanced */
export const PxFillGradientEffectSchema = implementsInterface<_PxFillGradientEffect>()(px.object({
    // Contextual kind — the `type` convention, see `PxNodeBaseSchema.type`.
    type: px.enum([PxGradientType.linear, PxGradientType.radial] as const),
    start:  PxAnimatableVec2Schema.optional(),
    end:    PxAnimatableVec2Schema.optional(),
    center: PxAnimatableVec2Schema.optional(),
    radius: PxAnimatableNumberSchema.optional(),
    focal:  PxAnimatableVec2Schema.optional(),
    stops: PxAnimatableGradientStopsSchema.optional(),
    // SVG's own initial values — what a gradient does when the attribute is not there.
    gradientUnits:     px.enum([PxUnits.userSpaceOnUse, PxUnits.objectBoundingBox] as const, PxUnits.objectBoundingBox).optional(),
    spreadMethod:      px.enum([PxGradientSpreadMethod.pad, PxGradientSpreadMethod.reflect, PxGradientSpreadMethod.repeat] as const, PxGradientSpreadMethod.pad).optional(),
    gradientTransform: px.string().optional(),
}));
/** @public */
export type PxFillGradientEffect = PxInfer<typeof PxFillGradientEffectSchema>;
const _ck_PxFillGradientEffect: KeysMatch<PxFillGradientEffect, _PxFillGradientEffect> = true;

/** Stroke gradient is the same shape as fill gradient; the difference is
 *  only which host attribute (`fill` vs `stroke`) the applier rewrites. */
export type _PxStrokeGradientEffect = _PxFillGradientEffect;
/** @public @advanced */
export const PxStrokeGradientEffectSchema = PxFillGradientEffectSchema;
/** @public */
export type PxStrokeGradientEffect = PxFillGradientEffect;

/** Text-path effect on a `<text>` host. The path geometry is carried INLINE as
 *  `pathData` — a standard animatable slot: static = an SVG `d` string; animated =
 *  `{keyframes}` whose values are `{pathData:"M…"}` (every keyframe with the same point
 *  count, as for a body `d`). The applier generates a `<path>` def from it and wraps the
 *  text's children in a native `<textPath href="#…">` at apply time — an animated slot
 *  becomes that def's `animate.d`, which only the frame loop drives (`<textPath>` does not
 *  follow a CSS-animated `d`). Glyph text (`effects.text.useGlyphs`) re-samples each glyph's
 *  place on the moving path instead, so there it works on every engine. All SVG-native
 *  textPath attrs (`lengthAdjust`, `method`, `spacing`, `startOffset`, `textLength`) ride
 *  on this effect; `startOffset`/`textLength` accept the full `PxAnimatable<number>` shape.
 *
 *  `pathOverflow` controls what happens to glyphs past the end of an OPEN path:
 *   - `'extend'` (default): glyphs continue straight along the endpoint tangent
 *     (Lottie / native-glyph behavior). Browser text falls back to `'clip'` while the
 *     path animates (the tangent lead-in is computed for one geometry).
 *   - `'clip'`: glyphs past the end disappear (native `<textPath>` behavior). */
export interface _PxTextPathEffect {
    pathData: PxAnimatable<string>;                       // inline SVG `d`, static or keyframed
    pathOverflow?: string;                                // 'clip' | 'extend' (default 'extend')
    lengthAdjust?: string;                                // 'spacing' | 'spacingAndGlyphs'
    method?: string;                                      // 'align' | 'stretch'
    spacing?: string;                                     // 'auto' | 'exact'
    startOffset?: PxAnimatable<number>;
    textLength?: PxAnimatable<number>;
}
/** @public @advanced */
export const PxTextPathEffectSchema = implementsInterface<_PxTextPathEffect>()(px.object({
    pathData: PxAnimatableStringSchema,
    // `extend` is what an omitted pathOverflow means (glyphs continue along the tangent); the
    // other three are SVG's own initial values for the native <textPath> attributes.
    pathOverflow: px.enum([PxPathOverflow.clip, PxPathOverflow.extend] as const, PxPathOverflow.extend).optional(),
    lengthAdjust: px.enum([PxLengthAdjust.spacing, PxLengthAdjust.spacingAndGlyphs] as const, PxLengthAdjust.spacing).optional(),
    method: px.enum([PxTextPathMethod.align, PxTextPathMethod.stretch] as const, PxTextPathMethod.align).optional(),
    spacing: px.enum([PxTextPathSpacing.auto, PxTextPathSpacing.exact] as const, PxTextPathSpacing.exact).optional(),
    startOffset: PxAnimatableNumberSchema.optional(),
    textLength: PxAnimatableNumberSchema.optional(),
}));
/** @public */
export type PxTextPathEffect = PxInfer<typeof PxTextPathEffectSchema>;
const _ck_PxTextPathEffect: KeysMatch<PxTextPathEffect, _PxTextPathEffect> = true;


/**
 * `effects.text` — text-rendering options for a `<text>` node.
 *
 * `useGlyphs: true` tells the player to render this text from the embedded
 * per-glyph outlines in `definitions.fonts` (self-contained, no external
 * font) instead of a native `<text>`. See svga.text.design.md.
 */
export interface _PxTextEffect {
    useGlyphs?: boolean;
}
/** @public @advanced */
export const PxTextEffectSchema = implementsInterface<_PxTextEffect>()(px.object({
    useGlyphs: px.boolean().optional(),
}));
export type PxTextEffect = PxInfer<typeof PxTextEffectSchema>;
const _ck_PxTextEffect: KeysMatch<PxTextEffect, _PxTextEffect> = true;



/**
 * The full `node.effects` bucket. Closed — each known effect is declared
 * (strict-mode validation flags an unknown effect key as a wire-format drift).
 *
 * DESIGN LAW — attribute vs effect:
 *  - An ATTRIBUTE is a value the browser consumes as-is on that element
 *    (`fill="#f00"`, `opacity`, `d`); animating it is "this value over time" —
 *    one channel, zero structure. The test is STRUCTURE, not value-encoding
 *    complexity: `transform` has a parts-record wire value but lands in one
 *    attribute on the same element, so it stays an attribute.
 *  - An EFFECT is anything whose realization requires structure — generating defs
 *    (gradient, clipPath, maskedBy, textPath), wrapper nodes (transformation),
 *    clones (repeater, clone), or geometry-derived multi-attr rewrites (strokeTrim).
 *  - The same attribute name can sit on both sides, split by value: flat `fill`
 *    is an attribute; gradient fill is an effect (no value of `fill` IS a
 *    gradient — it needs a def + stops + a `url(#id)` indirection).
 *  New features follow the same test: pattern fills / filters need defs → effects.
 *
 * COMPOSITION ORDER (SCHEMA-DESIGN §R5): one bag per element — JSON key order
 * carries NO meaning and is never read. The applier composes in one hard-coded
 * order, innermost → outermost:
 *   glyphs/textPath → fill/strokeGradient → strokeTrim → repeater → maskedBy
 *   → clipPath → clone-href+transformBy         (retime = pass 2, time-remap only)
 * "Other" orders are expressed by STRUCTURE (nest elements), never by key order.
 * If authorable order is ever demanded: an explicit `effects.order: [names]`
 * extension — never key-order significance (JSON tooling silently reorders).
 */
export interface _PxEffects {
    transformBy?: _PxTransformByEffect;
    repeater?: _PxRepeaterEffect;
    maskedBy?: _PxMaskedByEffect;
    clipPath?: _PxClipPathEffect;
    strokeTrim?: _PxStrokeTrimEffect;
    clone?: _PxCloneEffect;
    fillGradient?: _PxFillGradientEffect;
    strokeGradient?: _PxStrokeGradientEffect;
    textPath?: _PxTextPathEffect;
    text?: _PxTextEffect;
    show?: _PxShowEffect;
    showOneChild?: _PxShowOneChildEffect;
}
/** @public @advanced */
export const PxEffectsSchema = implementsInterface<_PxEffects>()(px.object({
    transformBy: PxTransformByEffectSchema.optional(),
    repeater: PxRepeaterEffectSchema.optional(),
    maskedBy: PxMaskedByEffectSchema.optional(),
    clipPath: PxClipPathEffectSchema.optional(),
    strokeTrim: PxStrokeTrimEffectSchema.optional(),
    clone: PxCloneEffectSchema.optional(),
    fillGradient: PxFillGradientEffectSchema.optional(),
    strokeGradient: PxStrokeGradientEffectSchema.optional(),
    textPath: PxTextPathEffectSchema.optional(),
    text: PxTextEffectSchema.optional(),
    show: PxShowEffectSchema.optional(),
    showOneChild: PxShowOneChildEffectSchema.optional(),
}));
/** @public */
export type PxEffects = PxInfer<typeof PxEffectsSchema>;
const _ck_PxEffects: KeysMatch<PxEffects, _PxEffects> = true;

/**
 * Walks `root` and validates every `node.effects` bucket against `PxEffectsSchema`.
 * Returns an array of human-readable warning strings (empty when all good).
 * Doesn't mutate the tree. Called by `createAnimatorImpl` before applying effects.
 *
 * Pass `strict: true` to also flag undeclared keys (useful in dev / tests).
 * @internal — folded into `validateDocument`; on the `/internal` entry for the players.
 */
export function validateNodeEffects(root: PxNode, options?: { strict?: boolean }): Array<string> {
    const ctx = newCollectingContext(!!options?.strict);
    collectNodeEffectProblems(root, ctx, false);
    return ctx.errors;
}

/** The transform parts a per-key `animate` channel can (deprecatedly) name. */
const PX_PER_KEY_TRANSFORM_CHANNELS = ['translate', 'rotate', 'scale', 'skew', 'origin'] as const;

/**
 * Walks `root` and flags every node animating a transform PART as its own `animate` channel
 * (`animate.translate`, `animate.rotate`, …) — the DEPRECATED spelling (format review §6): two
 * such channels on one node are last-write-wins, so the composed forms replace it. Still read,
 * for files migrated from the pre-record era; new documents spell it `animate.transform`
 * (record keyframes), or `effects.transformBy` when the parts need independent timing.
 * Returns one human-readable warning per offending node (empty when all good); never mutates.
 * @internal — the players run it on load (PX1107); on the `/internal` entry.
 */
export function validateDeprecatedTransformChannels(root: PxNode): Array<string> {
    const warnings: Array<string> = [];
    const walk = (node: PxNode, path: Array<string>): void => {
        const animate = node?.animate as { [k: string]: unknown } | undefined;
        if (animate) {
            const hit = PX_PER_KEY_TRANSFORM_CHANNELS.filter((k) => animate[k] !== undefined);
            if (hit.length) {
                const where = node.id ? '#' + node.id : path.join('.');
                warnings.push(
                    'deprecated per-key transform channel(s) ' + hit.map((k) => 'animate.' + k).join(', ') + ' on ' + where +
                    ' — several on one node are last-write-wins. Use `animate.transform` record keyframes (value: { ' +
                    hit.join(', ') + ' }), or `effects.transformBy` for independently-timed parts.');
            }
        }
        if (node && Array.isArray(node.children)) {
            node.children.forEach((c, i) => walk(c, [...path, 'children', '[' + i + ']']));
        }
    };
    walk(root, [PX_VALIDATION_ROOT_SEGMENT]);
    return warnings;
}

/** The first path segment of every whole-document finding (`root.children[0]…`): the document
 *  itself, so a path can always be told apart from a node-relative one. @internal */
export const PX_VALIDATION_ROOT_SEGMENT = 'root';

/** A context that collects lines AND findings — what every document-level check reports into. */
function newCollectingContext(strict: boolean): PxValidationContext & { findings: Array<PxValidationFinding> } {
    return { errors: [], warnings: [], findings: [], strict };
}

/** Every node's `effects` bucket, judged on its own so one failing bucket cannot hide the next.
 *  The path is the breadcrumb a reader locates the node by (`root.children[0].effects…`);
 *  `once` drops a line the context already holds (the whole-document check reports each mistake once). */
function collectNodeEffectProblems(root: PxNode, ctx: PxValidationContext & { findings: Array<PxValidationFinding> }, once: boolean): void {
    const walk = (node: PxNode, path: Array<string>): void => {
        if (node && node.effects) {
            const own = newCollectingContext(!!ctx.strict);
            if (!PxEffectsSchema.isValid(node.effects, own, [...path, 'effects'])) {
                for (const [i, f] of own.findings.entries()) {
                    if (once && ctx.errors.includes(f.message)) continue;
                    ctx.errors.push(own.errors[i]);
                    ctx.findings.push(f);
                }
            }
        }
        if (node && Array.isArray(node.children)) {
            node.children.forEach((c, i) => walk(c, [...path, 'children', '[' + i + ']']));
        }
    };
    walk(root, [PX_VALIDATION_ROOT_SEGMENT]);
}

/**
 * Cross-checks glyph-mode text against the embedded faces (review §2.5).
 *
 * A `definitions.fonts` key IS the face name, matched against the node's `font-family`
 * verbatim — so a name with no entry renders a row of □ placeholder boxes behind nothing but
 * a console warning. Nothing else catches that: the schema validates each side's SHAPE, never
 * that the two agree.
 *
 * Deliberately silent in two legal cases:
 *  - the document embeds NO faces — browser-font text, a different situation entirely;
 *  - a node carries no `font-family` — with exactly one face embedded the player resolves it
 *    (`soleFont`), and with none there is nothing to name.
 *
 * The reverse (a face nothing references) is NOT reported: keeping the outlines of a text
 * whose glyph mode is currently off is legal and deliberate, so that toggling it back on
 * needs no font reload.
 */
export function validateGlyphFontRefs(root: PxNode, fonts: { [face: string]: unknown; } | undefined): Array<string> {
    const ctx = newCollectingContext(false);
    collectGlyphFontRefProblems(root, fonts, ctx);
    return ctx.errors;
}

function collectGlyphFontRefProblems(root: PxNode, fonts: { [face: string]: unknown; } | undefined, ctx: PxValidationContext): void {
    if (!fonts || !Object.keys(fonts).length) return;

    const walk = (node: PxNode, path: Array<string>, inherited: string | undefined, inGlyphText: boolean): void => {
        if (!node) return;
        // `font-family` inherits down the text tree, exactly as the renderer resolves it.
        const own = typeof node.fontFamily === 'string' ? node.fontFamily : undefined;
        const family = own ?? inherited;
        const isGlyphText = inGlyphText || (node.type === 'text' && !!node.effects?.text?.useGlyphs);
        // Report at the node that DECLARES the family — one problem per mistake, not one per
        // descendant that merely inherits it.
        if (isGlyphText && own && !Object.prototype.hasOwnProperty.call(fonts, own)) {
            reportValidationError(ctx, path, PxValidationFindingKind.missingReference,
                'glyph-mode text uses font-family "' + own + '", which has no entry in animator.definitions.fonts', { once: true });
        }
        if (Array.isArray(node.children)) {
            node.children.forEach((c, i) => walk(c, [...path, 'children', '[' + i + ']'], family, isGlyphText));
        }
    };
    walk(root, [PX_VALIDATION_ROOT_SEGMENT], undefined, false);
}

/**
 * Cross-checks named easing references against `definitions.easings` (review §2.9).
 *
 * A keyframe's `easing` is either a cubic-bezier array or the NAME of an entry in
 * `definitions.easings` — CSS keywords are deliberately not built in (player weight), so
 * `easing: "ease-in-out"` validates as a string, resolves to nothing, and plays LINEAR behind
 * one `console.warn`. That makes it the likeliest silent mistake in a generated document, and
 * the schema cannot catch it: it checks the shape of each side, never that the two agree.
 *
 * Only the wire spelling `easing` is read. The runtime view's `e` is an already-RESOLVED curve,
 * never a name, so it has nothing to cross-check.
 */
/** @internal — folded into `validateDocument`; on the `/internal` entry for the editor. */
export function validateEasingRefs(root: PxNode, easings: { [name: string]: unknown; } | undefined): Array<string> {
    const ctx = newCollectingContext(false);
    collectEasingRefProblems(root, easings, ctx);
    return ctx.errors;
}

function collectEasingRefProblems(root: PxNode, easings: { [name: string]: unknown; } | undefined, ctx: PxValidationContext): void {
    const walk = (node: unknown, path: Array<string>): void => {
        if (Array.isArray(node)) {
            node.forEach((item, i) => walk(item, [...path, '[' + i + ']']));
            return;
        }
        if (!node || typeof node !== 'object') return;
        const easing = (node as { easing?: unknown }).easing;
        if (typeof easing === 'string' && !(easings && Object.prototype.hasOwnProperty.call(easings, easing))) {
            reportValidationError(ctx, [...path, 'easing'], PxValidationFindingKind.missingReference,
                '"' + easing + '" names no entry in animator.definitions.easings — it will play linear', { once: true });
        }
        for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
            if (key === 'easing') continue;   // already handled; a string has nothing to walk
            if (value && typeof value === 'object') walk(value, [...path, key]);
        }
    };
    walk(root, [PX_VALIDATION_ROOT_SEGMENT]);
}

/**
 * Checks the `animator.version` stamp parses (review §2.10).
 *
 * The slot is `px.string()`, so `"v1"` validates and is then read as UNSTAMPED — the document
 * silently loses the one diagnostic that says which schema wrote it. Parsing is delegated to
 * {@link parseWireVersion} so this can never disagree with the reader.
 *
 * An ABSENT stamp is legal and silent: only a present-but-unparseable one is reported.
 */
/** @internal — folded into `validateDocument`; on the `/internal` entry for the editor. */
export function validateVersionStamp(doc: PxDocument): Array<string> {
    const ctx = newCollectingContext(false);
    collectVersionStampProblems(doc, ctx);
    return ctx.errors;
}

function collectVersionStampProblems(doc: PxDocument, ctx: PxValidationContext): void {
    const version = getAnimatorConfig(doc)?.version;
    if (version === undefined) return;
    if (parseWireVersion(version) !== undefined) return;
    reportValidationError(ctx, [PX_VALIDATION_ROOT_SEGMENT, 'animator', 'version'], PxValidationFindingKind.invalidValue,
        JSON.stringify(version) + ' is not a version stamp ("a.b" or "a.b.c") — it reads as unstamped', { once: true });
}

/** The scroll timeline's rules the schema cannot say: a moment fits what is followed, shares are 0–1, the two words
 *  come in scroll order, `pageDomElement` names its element, `holdOnScreen` stands instead of `follows`. The player keeps
 *  playing in each case — it takes the default, clamps, or takes the stretch in scroll order. */
function collectScrollProblems(doc: PxDocument, ctx: PxValidationContext): void {
    const timelines = (animatorOf(doc) as PxAnimatorConfig | undefined)?.timelines;
    if (!Array.isArray(timelines)) return;
    timelines.forEach((timeline, index) => {
        if (timeline && typeof timeline === 'object' && timeline.type === 'scroll') collectScrollTimelineProblems(timeline, index, ctx);
    });
}

function collectScrollTimelineProblems(timeline: _PxScrollTimeline, index: number, ctx: PxValidationContext): void {
    const path = (...keys: Array<string>) => [PX_VALIDATION_ROOT_SEGMENT, 'animator', 'timelines', String(index), ...keys];
    const held = timeline.holdOnScreen === true || (!!timeline.holdOnScreen && typeof timeline.holdOnScreen === 'object');
    const ofElement = held || followsElement(timeline.follows);
    if (held && (timeline.follows !== undefined || timeline.selector !== undefined)) {
        reportValidationError(ctx, path(timeline.follows !== undefined ? 'follows' : 'selector'), PxValidationFindingKind.invalidValue,
            'holdOnScreen follows its own held stretch — follows and selector are not used with it');
    }
    if (!held && timeline.follows === PxScrollFollows.pageDomElement && !timeline.selector) {
        reportValidationError(ctx, path('selector'), PxValidationFindingKind.missingValue,
            'follows "pageDomElement" needs a selector — without one the animation itself is followed');
    }
    if (!held && timeline.selector !== undefined && timeline.follows !== PxScrollFollows.pageDomElement && timeline.follows !== PxScrollFollows.containerScroll) {
        reportValidationError(ctx, path('selector'), PxValidationFindingKind.invalidValue,
            'a selector is used only with follows "pageDomElement" or "containerScroll"');
    }
    const checkShare = (value: unknown, keys: Array<string>): void => {
        if (typeof value === 'number' && (value < 0 || value > 1)) {
            reportValidationError(ctx, path(...keys), PxValidationFindingKind.invalidValue, value + ' is not a share — a share is 0–1');
        }
    };
    const words: Array<number> = [];
    const last = timeline.lastFrameWhen;
    // a distance after the first frame (1.52): fits both kinds; a positive number of px
    const repeatPx = last && typeof last === 'object' && 'scrolledBy' in last ? last.scrolledBy : undefined;
    if (repeatPx !== undefined && !(typeof repeatPx === 'number' && repeatPx > 0)) {
        reportValidationError(ctx, path('lastFrameWhen', 'scrolledBy'), PxValidationFindingKind.invalidValue,
            JSON.stringify(repeatPx) + ' is not a distance — px of scrolling, more than 0; the default moment is used');
    }
    if (timeline.iterations === 'infinite' && repeatPx === undefined) {
        reportValidationError(ctx, path('iterations'), PxValidationFindingKind.invalidValue,
            '"infinite" needs lastFrameWhen { scrolledBy } — endless passes cannot be spread between two moments; one pass is played');
    }
    for (const key of ['firstFrameWhen', 'lastFrameWhen'] as const) {
        const moment = timeline[key];
        if (moment === undefined || (typeof moment === 'object' && 'scrolledBy' in moment)) continue;
        const isScrolled = typeof moment === 'object' && 'scrolled' in moment;
        if (ofElement === isScrolled) {
            reportValidationError(ctx, path(key), PxValidationFindingKind.invalidValue, ofElement
                ? '{ scrolled } fits only follows "pageScroll" or "containerScroll" — the default moment is used'
                : 'a moment word or an exact place fits only an element — use { scrolled }; the default moment is used');
            continue;
        }
        if (typeof moment === 'string') words.push(PX_SCROLL_MOMENT_ORDER.indexOf(moment as PxScrollMoment));
        else if ('scrolled' in moment) checkShare(moment.scrolled, [key, 'scrolled']);
        else { checkShare(moment.domElement, [key, 'domElement']); checkShare(moment.screen, [key, 'screen']); }
    }
    if (words.length === 2 && words[0] > words[1]) {
        reportValidationError(ctx, path('lastFrameWhen'), PxValidationFindingKind.invalidValue,
            JSON.stringify(timeline.lastFrameWhen) + ' comes before ' + JSON.stringify(timeline.firstFrameWhen)
            + ' while scrolling on — the stretch is taken in scroll order');
    }
}

/**
 * THE one validation call (review §15). Checks a WHOLE document against the wire schema — plus
 * every node's `effects` bucket, the glyph-font and easing references and the version stamp —
 * and answers `{ valid, errors, findings }`: human-readable problem lines (`path: what is
 * wrong`) and their structured twins. Never throws. `strict` (the default) rejects keys the
 * schema does not declare — the right answer before you ship; `{ strict: false }` tolerates
 * them, which is what a READER wants: an unknown key usually means a newer writer. The player
 * itself only warns and skips what it cannot read; this is the yes/no for tooling, CI and
 * agents. The only other public check is the `isPxDocument` type guard — everything narrower
 * (`validateNodeEffects`, `diagnoseDocument`, …) is plumbing on the `/internal` entry.
 * @public
 */
export function validateDocument(doc: unknown, options?: { strict?: boolean }): PxValidationResult {
    const { errors, findings } = collectDocumentProblems(doc, options);
    return { valid: errors.length === 0, errors, findings };
}

// @px-importance important
/** The one validator behind {@link validateDocument} and {@link isValidPxDocument}: every problem
 *  as a line AND a finding, each mistake once. */
function collectDocumentProblems(doc: unknown, options?: { strict?: boolean }): { errors: Array<string>; findings: Array<PxValidationFinding> } {
    // Strict (the default) rejects keys the schema does not declare — the right answer for a
    // document you are about to ship. `strict: false` tolerates them, which is what a READER
    // wants: an unknown key usually means a newer writer — worth a warning, never a refusal.
    const strict = options?.strict !== false;
    const ctx = newCollectingContext(strict);
    // Bindings (`"=x"`, `"=…"`) stand for values: the schema checks the document as it reads with the
    // defaults written in, and the bindings are checked on their own below.
    const sites = doc && typeof doc === 'object' ? collectBindingSites(doc as PxNode) : [];
    const subject = sites.length ? withDefaultsWrittenIn(doc as PxDocument, sites) : doc;
    PxDocumentSchema.isValid(subject, ctx, [PX_VALIDATION_ROOT_SEGMENT]);
    if (subject && typeof subject === 'object') {
        collectNodeEffectProblems(subject as PxNode, ctx, true);
        const defs = getAnimatorConfig(subject as PxDocument)?.definitions;
        collectVariableProblems(doc as PxNode, defs, sites, ctx);
        collectGlyphFontRefProblems(subject as PxNode, defs?.fonts, ctx);
        collectEasingRefProblems(subject as PxNode, defs?.easings, ctx);
        collectVersionStampProblems(subject as PxDocument, ctx);
        collectScrollProblems(subject as PxDocument, ctx);
    }
    return { errors: ctx.errors, findings: ctx.findings };
}

/** The document with every binding replaced by its variable's default (an animated default: its first keyframe; a
 *  predefined variable: its predefined default) — what the schema checks. */
function withDefaultsWrittenIn(doc: PxDocument, sites: ReadonlyArray<PxBindingSite>): PxDocument {
    const declared = getAnimatorConfig(doc)?.definitions?.variables ?? {};
    const center = viewBoxCenterOf(doc);
    return resolveVariableBindings(doc, sites, {
        read: name => {
            const definition = Object.prototype.hasOwnProperty.call(declared, name) ? declared[name] : undefined;
            if (definition) {
                const value = definition.defaultValue;
                if (isAnimatedVariableValue(value)) return firstKeyframeValue(value);
                return typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean' || Array.isArray(value) ? value : undefined;
            }
            return predefinedVariableOf(name)?.defaultValue(center);
        },
    });
}

/** Why a default or a variant's value does not fit — an enum's names what it takes. */
function misfitText(definition: PxVariableDefinition): string {
    return 'does not fit the type "' + definition.type + '"' + (definition.type === PxVariableType.enum ? ' — it is one of: ' + (definition.values ?? []).join(', ') : '');
}

/** What is wrong with a definition's `values` (1.57): an enum has at least one, each once; no other type has any. */
function variableValuesProblem(definition: PxVariableDefinition): string | undefined {
    const values = definition.values;
    if (definition.type !== PxVariableType.enum) return values !== undefined ? 'only a variable of the type "enum" has values' : undefined;
    if (!values?.length) return 'an enum lists its values — ["sun", "rain"]';
    const twice = values.find((v, i) => values.indexOf(v) !== i);
    return twice !== undefined ? '"' + twice + '" is there twice' : undefined;
}

/**
 * The variables' own problems (schema 1.27): a declaration's name, default and `defaultSource`; a variant's entries;
 * every binding — does it parse, does each name it reads exist, does each operator of a formula get the kind of value
 * it reads, is its place also
 * animated (an attribute is animated or bound, never both).
 */
function collectVariableProblems(root: PxNode, defs: PxDefinitions | undefined, sites: ReadonlyArray<PxBindingSite>, ctx: PxValidationContext): void {
    const declared = defs?.variables ?? {};
    const typeOf = (name: string): PxVariableType | undefined =>
        (Object.prototype.hasOwnProperty.call(declared, name) ? declared[name].type : undefined) ?? predefinedVariableOf(name)?.type;
    const defsPath = [PX_VALIDATION_ROOT_SEGMENT, 'animator', 'definitions'];

    // names are unique ignoring case — an SVG + CSS file lower-cases them (1.48)
    const firstOfKey = new Map<string, string>();
    for (const [name, definition] of Object.entries(declared)) {
        const path = [...defsPath, 'variables', name];
        if (!isVariableName(name)) {
            reportValidationError(ctx, path, PxValidationFindingKind.invalidValue,
                '"' + name + '" is not a variable name — an English letter or _, then letters, digits or _; not a JS keyword, a formula word or a function');
        }
        const clash = firstOfKey.get(variableNameKey(name));
        if (clash !== undefined) {
            reportValidationError(ctx, path, PxValidationFindingKind.invalidValue, '"' + name + '" differs from "' + clash + '" only in letter case');
        } else firstOfKey.set(variableNameKey(name), name);
        const valuesProblem = variableValuesProblem(definition);
        if (valuesProblem !== undefined) reportValidationError(ctx, [...path, 'values'], PxValidationFindingKind.invalidValue, valuesProblem);
        if (!variableDefaultFits(definition)) {
            reportValidationError(ctx, [...path, 'defaultValue'], PxValidationFindingKind.typeMismatch, misfitText(definition));
        }
        if (definition.defaultSource !== undefined) {
            const source = predefinedVariableOf(definition.defaultSource);
            if (!source) {
                reportValidationError(ctx, [...path, 'defaultSource'], PxValidationFindingKind.missingReference,
                    '"' + definition.defaultSource + '" is not a variable the player provides');
            } else if (source.type !== definition.type) {
                reportValidationError(ctx, [...path, 'defaultSource'], PxValidationFindingKind.typeMismatch,
                    '"' + definition.defaultSource + '" is a ' + source.type + ', the variable a ' + definition.type);
            }
        }
    }

    for (const [variant, values] of Object.entries(defs?.variableVariants ?? {})) {
        for (const [name, value] of Object.entries(values)) {
            const path = [...defsPath, 'variableVariants', variant, name];
            const definition = Object.prototype.hasOwnProperty.call(declared, name) ? declared[name] : undefined;
            if (!definition) {
                reportValidationError(ctx, path, PxValidationFindingKind.missingReference, '"' + name + '" names no entry in animator.definitions.variables');
            } else if (!variableDefaultFits({ ...definition, defaultValue: value })) {
                reportValidationError(ctx, path, PxValidationFindingKind.typeMismatch, misfitText(definition));
            }
        }
    }

    for (const site of sites) {
        const path = [PX_VALIDATION_ROOT_SEGMENT, ...site.nodePath.flatMap(i => ['children', '[' + i + ']']),
            ...site.keyPath.map(k => typeof k === 'number' ? '[' + k + ']' : k)];
        if (!site.binding) {
            reportValidationError(ctx, path, PxValidationFindingKind.invalidValue, 'does not parse: ' + site.error);
            continue;
        }
        for (const name of site.binding.names) {
            const type = typeOf(name);
            if (type === undefined) {
                reportValidationError(ctx, path, PxValidationFindingKind.missingReference,
                    '"' + name + '" names no entry in animator.definitions.variables', { once: true });
            }
        }
        if (site.binding.isFormula) {
            const problems: Array<PxFormulaProblem> = [];
            site.binding.resultType(name => { const type = typeOf(name); return type === undefined ? undefined : formulaResultTypeOf(type); }, problems);
            for (const problem of problems) reportValidationError(ctx, path, PxValidationFindingKind.typeMismatch, problem.message);
        }
        // a keyframe's formula (1.51): never one that changes on every frame — each change rebuilds the player
        if (isKeyframeSite(site)) {
            for (const name of site.binding.names) {
                if (isPerFrameVariable(name)) {
                    reportValidationError(ctx, path, PxValidationFindingKind.invalidValue,
                        'a keyframe\'s formula cannot read "' + name + '" — it changes on every frame; use a formula on the attribute itself');
                }
            }
            continue;
        }
        // a clock timeline's delay or playback speed (1.52): read when a playback starts — never what changes on every frame
        if (isTimelineSettingSite(site)) {
            for (const name of site.binding.names) {
                if (isPerFrameVariable(name)) {
                    reportValidationError(ctx, path, PxValidationFindingKind.invalidValue,
                        'a timeline\'s formula cannot read "' + name + '" — it changes on every frame');
                }
            }
            continue;
        }
        const animate = nodeAtPath(root, site.nodePath)?.animate;
        if (animate && typeof animate === 'object' && !Array.isArray(animate) && site.keyPath.length >= 1
            && Object.prototype.hasOwnProperty.call(animate, String(site.keyPath[0]))) {
            reportValidationError(ctx, path, PxValidationFindingKind.invalidValue, 'is both animated and bound to a variable — the animation wins');
        }
    }
}


// ============================================================================
// NODE
// ============================================================================

/**
 * Base shape for all SVG element nodes.
 * Open object: validated known keys + arbitrary SVG attributes whose values are
 * either primitives (static) or PxPropertyAnimation objects (in-place animation).
 * Non-recursive — excludes `children` (circular reference). Used for type extraction via PxInfer.
 *
 * `{ type:string, style?:…, [key:string]: string|number|PxPropertyAnimation }`
 * @public @advanced
 */
export const PxNodeBaseSchema = px.openObject({
    // CONVENTION (SCHEMA-DESIGN R1 / issues N4): `type` is the ONE word for "what
    // kind of thing is this", discriminated by its CARRIER — here the node TAG
    // (`rect`, `text`), and inside a sub-object that object's kind (`fillGradient.type`,
    // `fillGradient.type`, editor `preset.type`). Each sits in its own object, so
    // the carrier disambiguates completely; synonyms (`cloneKind`, `presetShape`)
    // would add words that all mean "type" and still need the carrier to read.
    // Guarding a `type` SLOT against a wrong VALUE is the job of strict enums
    // (issues V3), never of distinct key names.
    type: px.string(),
    // The escape hatch for elements that carry a REAL `type` attribute — `<feTurbulence
    // type="fractalNoise">`, `<feFuncR type="table">`, `<feColorMatrix type="saturate">`.
    // `type` is taken by the tag name, so the attribute travels here and the renderer puts
    // it back (`PxAnimatorDOM.renderNode`, `PxRnRender`). Declared here — not merely
    // documented — because a wire key that is not in a schema is invisible to the
    // minifier's reserve list and gets renamed.
    domType: px.string().optional(),
    // Text content of a `<text>` / `<tspan>`. Declared, so a non-string value is a schema error
    // and the minifier reserves the key; `text` is NOT an alias for it and is not read anywhere.
    textContent: px.string().optional(),
    id: px.string().optional(),
    meta: px.any().optional(),
    // Player-effects bucket emitted by the Editor's lightweight design format.
    // Consumed and removed by `materializeNodeEffects` before any other normalization
    // (see `createAnimatorImpl`), so downstream code never sees it.
    effects: PxEffectsSchema.optional(),
    // `PxElementAnimation` (not just `PxAnimationDefinition`) — accepts
    // string ref / array of refs / inline definition / mixed array; mirrors
    // `node.animate` values and what `processNode` resolves at runtime.
    animate: PxElementAnimationSchema.optional(),
    style: px.record(px.union([px.string(), px.number()])).optional(),
}, PxAttrValueSchema);

// `let` so the lazy closure can capture the variable reference after assignment.
// By the time the lazy resolves (first isValid/sanitize call), PxNodeSchema is assigned.
// `PxNodeBaseSchema & { children?:PxNode[] }`
/** @public @advanced */
let PxNodeSchema: PxSchema<PxNode> = px.openObject({
    ...PxNodeBaseSchema._shape,
    children: px.lazy(() => px.array(PxNodeSchema), []).optional(),
}, PxAttrValueSchema);
export { PxNodeSchema };

/**
 * Base interface for all SVG elements.
 * Extends schema-derived typed fields; adds recursive children and the open
 * index signature for arbitrary SVG attributes under their camelCase DOM names
 * (cx, cy, r, fill, strokeWidth, …) — see `_PxNodeBase`.
 * Named properties take precedence over the index signature when accessed.
 * @public
 */
export interface PxNode extends PxInfer<typeof PxNodeBaseSchema> {
    children?: PxNode[];
    [camelCaseDomKey: string]: unknown;
}


// ============================================================================
// SVG NODE (ROOT)
// ============================================================================

/**
 * Root SVG element containing the entire animated graphic.
 * Extends PxNode with SVG-specific properties and global configuration.
 */
export interface _PxSvgNode extends PxNode {

    /** SVG viewport width. `number` OR an SVG length string (`"100%"`, `"12em"`) —
     *  percentages are legal SVG and appear in real documents. */
    width?: number | string;

    /** SVG viewport height — `number` or SVG length string, see `width`. */
    height?: number | string;

    /** FIXME - do we need it? SVG viewBox attribute defining coordinate system */
    viewBox?: string;

    /** Global animation configuration */
    animator?: PxAnimatorConfig;
}

/**
 * Extra fields present on the root SVG node, on top of PxNode.
 * Used for type extraction via PxInfer.
 *
 * `{ width?:number, height?:number, viewBox?:string, animator?:AnimatorConfig }`
 * @public @advanced
 */
export const PxSvgNodeRootSchema = px.object({
    // `"100%"` and other SVG length strings are legal here — a number-only slot rejected
    // real documents (e.g. apple-store-look-14-main.json) at the root <svg>.
    width: px.union([px.number(), px.string()]).optional(),
    height: px.union([px.number(), px.string()]).optional(),
    viewBox: px.string().optional(),
    animator: PxAnimatorConfigSchema.optional(),
});

/**
 * Root SVG element containing the entire animated graphic.
 * Extends PxNode (inheriting the open index signature) plus schema-derived
 * SVG-root fields.
 * @public
 */
export interface PxSvgNode extends PxNode, PxInfer<typeof PxSvgNodeRootSchema> {
}


// ============================================================================
// DOCUMENT
// ============================================================================

/**
 * Root document schema. `type` is the root tag — `svg`, or an HTML element (`div`, …) whose subtree holds HTML
 * and `svg` elements; elements are SVG inside `<svg>` and HTML outside it.
 * This is the root type for the entire file format.
 *
 * `{ type:'svg', style?:…, width?:number, height?:number,
 *    viewBox?:string, animator?:AnimatorConfig, children?:PxNode[],
 *    [svgAttr]: string|number|PxPropertyAnimation }`
 * @public @advanced
 */
export const PxDocumentSchema = px.openObject({
    ...PxNodeBaseSchema._shape,
    ...PxSvgNodeRootSchema._shape,
    type: px.string(),           // the root tag: `svg`, or an HTML element wrapping SVG content (`div`, …)
    children: px.array(PxNodeSchema).optional()
}, PxAttrValueSchema);

/**
 * The complete animated SVG document.
 * This is the root type for the entire file format.
 * @public
 */
export interface PxDocument extends PxSvgNode {
}

/** What a `.json` import produces from a given wire type: every string literal is widened to
 *  `string` and every tuple to a plain array, because TypeScript types an imported JSON file
 *  structurally. Objects and optionality are preserved; a record (index signature) also takes
 *  `undefined`, because elements that differ in keys get each missing one as `key?: undefined`. */
type PxWidenJsonImport<T> =
    T extends string ? string :
    T extends number ? number :
    T extends boolean ? boolean :
    T extends Array<infer U> ? Array<PxWidenJsonImport<U>> :
    T extends object ? { [K in keyof T]: PxWidenJsonImport<T[K]> | (string extends K ? undefined : never) } :
    T;

/**
 * The document as a `.json` IMPORT types it — {@link PxDocument} with every literal
 * union widened to `string` and tuples widened to arrays, so
 * `import animation from './animation.json'` passes straight into `doc` with no cast
 * (first-use review §5). Every player entry point takes this type and validates the values at
 * runtime as always; use `PxDocument` when BUILDING a document in code, for the
 * narrow literal types and autocomplete. WHY `PxDocumentJson` (`PxDocumentInput` until 1.21): it names what the
 * type IS — the shape a JSON import has — where "input" said nothing.
 * @public
 */
export type PxDocumentJson = PxWidenJsonImport<PxDocument>;

// @px-area schema
/**
 * Names the one type-level narrowing from {@link PxDocumentJson} (what a JSON import is typed
 * as) to {@link PxDocument} (the wire type the internals speak). Not a check: the
 * runtime validates and diagnoses real value mismatches on every create/bind path as before.
 * @public @advanced
 */
export function toPxDocument(doc: PxDocumentJson): PxDocument {
    return doc as PxDocument;
}


// ============================================================================
// API INTERFACES
// ============================================================================

// -- Callbacks: one chain, three levels (API review §9, §5) ----------------------------
//
//   PxDiagnosticsConfig          onWarning / onError / suppressWarnings / suppressErrors   — what `createDiagnostics` reads
//   PxEngineCallbacks            + onPlay / onPause / onFinish / onDestroy   — what an ENGINE takes (its raw clock signals)
//   PxAnimationPlayerCallbacks   + onReady / onPlaybackStart / onPlaybackStop / onPlaybackPause / onPlaybackResume /
//                                  onPlaybackFinish / onDestroy               — what every PUBLIC surface takes
//
// The playback events are the EXECUTOR's (it performs the buttons and sees the end); the engine's `onPlay` / `onPause` /
// `onFinish` never reach a page — a jump's internal pause, the end of a return leg, are not the user's. `onDestroy` is shared.
// The diagnostics rule (`onError` = this instance will not play; `onWarning` = it plays, but
// something was ignored, degraded or misspelled) is written on `PxDiagnosticsConfig`.

// @px-area engine
/**
 * The callbacks an ENGINE takes — the frame loop, WAAPI, React Native's sampler: the playback
 * lifecycle plus the diagnostics channel. Public surfaces take `PxAnimationPlayerCallbacks`.
 * @public
 */
export interface PxEngineCallbacks extends PxDiagnosticsConfig {

    /** The engine's clock started or continued — raw; the public `onPlaybackStart` / `onPlaybackResume` are the executor's. */
    onPlay?: () => void;

    /** The engine's clock stopped — raw (a user pause, the gate's hold, a jump's internal pause); the public
     *  `onPlaybackPause` is the executor's. */
    onPause?: () => void;

    /** The engine's clock reached an end — raw: the end of the last pass, an engine jump there, or the end of a return
     *  leg played backwards. The executor decides which of these is the playback's finish (`onPlaybackFinish`). */
    onFinish?: () => void;

    /** `destroy()`'s pair (review §11): the player was torn down — an unmount, a document
     *  swap, or an explicit `destroy()` call. */
    onDestroy?: () => void;

    /** The playback events (`onPlaybackStart` …) for the executor the engine's OWN triggers press — handed on to
     *  `setupAnimationTriggers`, never fired by the engine: a `load` trigger presses `flow.start` inside the engine's
     *  constructor, before the public api is composed, so the listeners must already be attached there. */
    playbackListeners?: PxPlaybackListeners;

    /** A flow's step (2026-11-22): the flow above wires the triggers and the gate once — the engine wires none. */
    triggersByFlow?: boolean;

    /** What the conditions of `actions` read (1.33, `when.condition`) — the player's variables; none: only a formula of
     *  constants can be true. */
    conditionSources?: PxConditionSources;
}

/** What the conditions of a player's `actions` read (1.33, `when.condition`): its variables, told when they change. @public @advanced */
export interface PxConditionSources {
    /** A variable's value now. */
    read(name: string): PxVariableValue | undefined;
    /** Told (on a frame) when a value changes; returns the undo. */
    onChange(listener: () => void): () => void;
    /** Whether an entry with no triggers that is already true when wired acts — false in a rebuild (it acted before). */
    readonly actOnStart: boolean;
    /** The file's own `variable.set` (1.49) — none: the player keeps no variables (the action does nothing). A variable a
     *  component's prop holds is not set: the app is asked (`onVariableChange`). */
    setFromFile?(name: string, value: PxVariableValue): void;
}

/** Whether an engine wires its document's triggers and gate itself — not for a flow's step, whose flow does. @public @advanced */
export function shouldWireOwnTriggers(callbacks: Pick<PxEngineCallbacks, 'triggersByFlow'> | undefined): boolean {
    return !callbacks?.triggersByFlow;
}

// @px-area entry
/**
 * What every PUBLIC surface takes, inline and under the same names — `createSvgAnimationPlayer({ onPlaybackFinish })`,
 * `createSvgAnimationPlayersFromPage`, the pre-rendered entries, and `<SvgAnimationPlayer onPlaybackFinish />` on React,
 * Vue and React Native (review §9, §24): the four buttons' events (MediaRecorder's set: one event per method, told
 * by the executor when it performs the act), the end, the teardown, and the diagnostics channel.
 *
 * ONE definition: the components derive their props from it instead of each spelling the same
 * names, which is how their comments had already started to drift.
 * @public
 */
export interface PxAnimationPlayerCallbacks extends PxDiagnosticsConfig {
    /** The player exists and the SVG is rendered (review §14) — the push twin of `isReady()`.
     *  Fires ONCE, always asynchronously (so the create call has returned): with an inline `document`
     *  effectively immediately, with a URL after the fetch. */
    onReady?: () => void;
    /** A playback began — `timeline.start()`, `timeline.play()` from rest, a `flow.start` / `flow.play` trigger,
     *  `playback` to `on` / `paused` from `off`, the gate starting it again; a returning picture turned around by a play.
     *  (`onPlay` until 1.23, which also fired for a resume.) */
    onPlaybackStart?: () => void;
    /** The playback was stopped — `timeline.stop()`, a `flow.stop` trigger, `playback="off"`, the gate's `stop` — at
     *  once, or on arrival for the stops that finish the pass first. A pause is `onPlaybackPause`, the natural end
     *  `onPlaybackFinish`, a removal `onDestroy`; a seek reports nothing. WHY no `onReset` (until 1.22): it fired for a
     *  mix no page could act on; the state is `timeline.getState() === 'off'`. */
    onPlaybackStop?: () => void;
    /** The playback was frozen — `timeline.pause()`, a `flow.pause` trigger, `playback="paused"`, or the gate's
     *  `pause` when it left the screen (1.26: the state reads `paused` then too). */
    onPlaybackPause?: () => void;
    /** The playback continued after a freeze — `timeline.resume()`, `timeline.play()`, a `flow.resume` trigger,
     *  `playback` back to `on`, or the gate when it is seen again. */
    onPlaybackResume?: () => void;
    /** The playback reached the end of its last pass by playing — the state is `finished` from here, whatever
     *  `whenFinished` then shows. Not for a stop that goes to the end (that is `onPlaybackStop`), never for a loop without
     *  end. WHY `finish`: one pair with the `finished` state — WAAPI's word. (`onFinish` until 1.25.) */
    onPlaybackFinish?: () => void;
    /** A flow went to another step (2026-11-22; `onStateChange` 11-20, `onSegmentChange` 11-15): `flowStep` is the new
     *  one's name, `previous` the one it left, `flow` the flow's name, `stream` the stream's (1.54). */
    onFlowStepChange?: (flowStep: string, previous: string, flow: string, stream: string) => void;
    /** `destroy()`'s pair (review §11): the player was torn down — an unmount, a document swap, or an explicit
     *  `destroy()` call. */
    onDestroy?: () => void;
}

/** The components' `flowSteps` prop (React, Vue; 1.35 — `flowStep` until then): the steps the page holds, one per stream
 *  — a lever, so the file's actions for that stream are not read while it is set. At mount a step that ends is shown at its
 *  end without playing, one that repeats plays; a change is a cut. A step the
 *  file lacks is ignored. @public */
export interface PxFlowStepProps {
    flowSteps?: Array<PxFlowStepRef>;
}

/** What runs, said by the page (2026-11-22) — the `flow` and `timelines` options and props of every surface. With none, the
 *  file says: the flow its `playByDefault` names, else its first. With any, exactly what they name runs: `flow` — that flow,
 *  its streams side by side (1.54; `story` and a list of `flows` until then); `timelines` — each of those timelines whole, by
 *  itself, by name. What does not run holds nothing: its attributes show the elements' own values and its actions are not
 *  heard. A change rebuilds the player's runners; the picture stays. @public */
export interface PxRunListProps {
    /** A flow of the file, by its `name`. */
    flow?: string;
    timelines?: Array<string>;
}


export type PxPoint2D = Array<number>;


// ============================================================================
// BEZIER PATH
// ============================================================================

/** Represents a vector path for SVG shape animations. */
export interface _PxBezierPath {

    /** An array of vertex points [[x, y], ...]. */
    v: Array<PxPoint2D>;

    /** An array of 'in' tangent handles for each vertex [[x, y], ...]. */
    i?: Array<PxPoint2D>;

    /** An array of 'out' tangent handles for each vertex [[x, y], ...]. */
    o?: Array<PxPoint2D>;

    /** A boolean indicating if the path is closed. */
    c?: boolean;
}

// `{ v:number[][], i?:number[][], o?:number[][], c?:boolean }`
/** @public @advanced */
export const PxBezierPathSchema = implementsInterface<_PxBezierPath>()(px.object({
    v: px.array(px.array(px.number())),
    i: px.array(px.array(px.number())).optional(),
    o: px.array(px.array(px.number())).optional(),
    c: px.boolean().optional(),
}));

/** Represents a vector path for SVG shape animations. @public */
export type PxBezierPath = PxInfer<typeof PxBezierPathSchema>;

/** A `d` keyframe value after normalization — the bezier paths the engines interpolate. @internal */
export const PxNormalizedPathValueSchema = px.object({ paths: px.array(PxBezierPathSchema) });
const _ck_PxBezierPath: KeysMatch<PxBezierPath, _PxBezierPath> = true; // the key sets are identical


// ============================================================================
// ANIMATION PLAYER API
// ============================================================================

/**
 * Basic animation controls common to every animation player.
 *
 * Generic over the platform's root-element type (`TRoot`) so this package stays
 * platform-neutral: the web player specializes it to the DOM `Element`, a
 * React Native player to its own view handle. Defaults to `unknown`.
 * @public
 */
// @px-area entry
/**
 * `player.playback` — everything a page does to the animation: the buttons, the state, the seeks, both clocks and the
 * speed. ONE object per
 * player, the same on every read, made of closures — `const { start } = player.playback` works. Calls made before the
 * document is ready are queued; after `destroy()` every call is a no-op. (Flat on the player until 1.25; `playOnce()`,
 * `jumpToStart()` and `jumpToEnd()` until 1.25 — a one-iteration timeline and `start()`, `stop()`, `setCurrentProgress()`
 * say the same.)
 *
 * ### The time contract (API review §3; schema-and-props--manual-review.md A1 / A5; …improvements.md §0)
 *
 * Every engine — the browser's WAAPI, the frame loop, React Native — answers these the same way. Two clocks only:
 * CONTENT time (ms as the keyframes are authored) and time AT THE CURRENT SPEED (content time ÷ |speed|).
 *
 * - **Plain time names are content ms inside the iteration.** `getCurrentTime()` is the content time of the frame on
 *   screen, `0..getDuration()`, the way lottie-web's `currentFrame`, Three.js `action.time` and GSAP `time()`
 *   read. A reversed pass of `alternate` counts down.
 * - **Progress counts iterations, in the order they play** (1.26): `getCurrentProgress()` is `1.2` 20 % into the second
 *   iteration; one number says the pass and the place in it, and nothing wraps.
 * - **`total…` names the whole playback**, every iteration included — GSAP's words exactly (`time` / `totalTime`,
 *   `duration` / `totalDuration`, `progress` / `totalProgress`): `getTotalTime()` / `setTotalTime()`,
 *   `getTotalProgress()`, `getTotalDuration()` (`null` when endless — the honest slider maximum). The delay sits before 0.
 * - **`…AtSpeed` names the same values at the current speed**: `getDurationAtSpeed()` = one pass ÷ |speed|,
 *   `getCurrentTimeAtSpeed()` = the playhead ÷ |speed|, `getTotalTimeAtSpeed()` = the playback's playhead ÷ |speed|.
 *   Derived from the position, so paused time never counts.
 * - **A seek clamps** to the pass or the playback; **a speed of 0 is rejected** with a warning, everywhere. Use `pause()`.
 * - **The seek rule** (1.26): a seek while `playing` keeps playing from there; in every other state the playback becomes
 *   `paused` at that frame, and `resume()` plays on from it. A seek reports nothing.
 *
 * The maths lives in `playback/PxPlaybackTime.ts`, and the members are composed once in `composeApiExtras`, so there
 * is one implementation rather than one per engine.
 * @public
 */
export interface PxTimelineControls {
    // ── the buttons ──
    /** Starts a playback FROM THE START — in every state: from `off` or `finished`, while `playing` (it restarts), while
     *  `paused` (the freeze is dropped) and while `returning`; the delay is waited again. Reports `onPlaybackStart`. To
     *  carry on instead of restarting, `play()`. (Until 1.25 the file's start behavior decided, `continue` by default.) */
    start(): void;
    /** Start or carry on — what a Play button wants (1.26): nothing while `playing`; `paused` resumes (`onPlaybackResume`);
     *  a picture on its way back to the start (`returning`, or a `whenFinished: 'animateToStart'` return) turns around and
     *  plays forward from where it is (`onPlaybackStart`); otherwise it starts from the start (`onPlaybackStart`). */
    play(): void;
    /** Ends the playback per its flow's `whenStopped` (a flow of several steps or streams: back at its first steps, at once): `jumpToStart` (default) or `animateToStart` (the `returning`
     *  state) back to the rest pose → `off`; `jumpToEnd` / `animateToEnd` to the end of the current pass → `finished`,
     *  then `whenFinished` applies; `animateToEndAndBack` on to the end of the pass, then backwards to the rest pose →
     *  `off`. Clears a freeze. Reports `onPlaybackStop` — on arrival for the stops that finish the pass first. A no-op
     *  when there is nothing to stop (`off`, `returning`). */
    stop(): void;
    /** Freezes the playback where it is — only while `playing`. Reports `onPlaybackPause`. */
    pause(): void;
    /** Continues the playback from the frozen frame — only while `paused`. Reports `onPlaybackResume`. */
    resume(): void;
    // ── the state ──
    /** The one state read — the playback's state: `off` (no playback) · `playing` · `paused` (also after a seek that was
     *  not made while playing) · `finished` (reached its end, whatever `whenFinished` then shows — until the next start
     *  or stop) · `returning` (no playback, but the picture still plays back to the rest pose — a stop with
     *  `animateToStart`) · `destroyed` (after `destroy()`, every call a no-op). */
    getState(): PxPlaybackState;
    /** A playback exists: `playing` · `paused` · `finished`. */
    isActive(): boolean;
    /** `getState() === 'playing'`. A picture moving back to the start is not playing (`returning`, or `finished`). */
    isPlaying(): boolean;
    // ── content time: one pass ──
    /** CONTENT ms of ONE pass of the content window (`outTime − inTime`) — one iteration, as WAAPI's `duration`,
     *  CSS `animation-duration` and lottie-web's `getDuration()` are. `null` before a document given as a URL has loaded. */
    getDuration(): number | null;
    /** The frame on screen: content ms inside the current iteration, `0..getDuration()`; a reversed pass of
     *  `alternate` counts down. `null` before ready. */
    getCurrentTime(): number | null;
    /** Seeks inside the CURRENT iteration, ms clamped to `[0, getDuration()]` (the pass keeps its direction). The seek
     *  rule: while `playing` it continues from there; otherwise the playback is `paused` at that frame. */
    setCurrentTime(time: number): void;
    /** The position counted in iterations, in the order they play: `0.5` half-way through the first, `1.2` 20 % into the
     *  second (an `alternate` second pass runs backwards, so that is the frame at 80 %). No upper bound on an endless
     *  playback. `null` before ready. (0–1 of the current iteration until 1.25 — `getCurrentTime() / getDuration()`
     *  reads that.) */
    getCurrentProgress(): number | null;
    /** Seeks to a position counted in iterations — the twin of `getCurrentProgress`: `setCurrentProgress(1.2)` is 20 % into
     *  the second iteration. Clamped to `[0, iterations]` (no upper bound when endless); nothing wraps, so `1` is the last
     *  frame of the first iteration. The seek rule as for `setCurrentTime`. */
    setCurrentProgress(progress: number): void;
    /** Which pass is playing, 0-based; the end of a pass belongs to it. */
    getCurrentIteration(): number;
    // ── content time: the whole playback ──
    /** The whole playback, ms: one pass × iterations; `null` when `iterations` is `'infinite'` (nothing to multiply —
     *  the honest answer instead of a division the page has to guard), and `null` before ready. The delay is not counted. */
    getTotalDuration(): number | null;
    /** The playhead on the WHOLE playback, ms — every iteration included; 0 while the delay waits; grows without bound on
     *  an endless file. `null` before ready. */
    getTotalTime(): number | null;
    /** Seeks on the whole playback, ms; clamped to `[0, getTotalDuration()]` (no upper bound when endless). The seek rule
     *  as for `setCurrentTime`. */
    setTotalTime(time: number): void;
    /** The playhead as 0–1 of the whole playback (GSAP's `totalProgress`); `null` when endless or before ready. */
    getTotalProgress(): number | null;
    // ── the speed ──
    /** The speed: 1 normal, 2 double, 0.5 half, negative plays backwards (on top of `iterationDirection` — a
     *  `reverse` pass at −1 plays forwards). The file's `timeline.playbackSpeed` is the initial value; `setSpeed`
     *  replaces it. (`getPlaybackSpeed()` until 1.25.) */
    getSpeed(): number;
    /** Changes the speed. A speed of 0 — or a non-finite one — is rejected with a warning; use `pause()`. */
    setSpeed(speed: number): void;
    // ── time at the current speed ──
    /** One pass in ms at the current speed: `getDuration() / |speed|`. `null` before ready.
     *  (`getPlaybackDuration()` until 1.25.) */
    getDurationAtSpeed(): number | null;
    /** The speed asked for as a length: sets the speed so that one pass takes `ms` at it. */
    setDurationAtSpeed(ms: number): void;
    /** The whole playback in ms at the current speed: `getTotalDuration() / |speed|`; `null` when endless or before ready. */
    getTotalDurationAtSpeed(): number | null;
    /** The playhead inside the iteration in ms at the current speed: `getCurrentTime() / |speed|`. Derived from the
     *  position, never a stopwatch — paused time and speed changes cannot confuse it. `null` before ready. */
    getCurrentTimeAtSpeed(): number | null;
    /** The playhead on the whole playback in ms at the current speed: `getTotalTime() / |speed|`. `null` before ready. */
    getTotalTimeAtSpeed(): number | null;
}

/** One timeline's handle — `player.getTimeline(name)` (1.35): its controls, and its segments. @public */
export interface PxTimelineHandle extends PxTimelineControls {
    /** Plays one of its segments from its start, by the segment's settings, and rests where it ends. Nothing is kept:
     *  `start()` plays the whole timeline again. While the timeline plays by itself it steers it; otherwise it is a PLAY
     *  REQUEST — whatever played before (flows too) stops. A name the timeline does not have does nothing, with a warning. */
    playSegment(segment: string): void;
}


/**
 * The player: its own lifecycle, and `timeline` — everything a page does to the animation ({@link PxTimelineControls}).
 *
 * Generic over the platform's root-element type (`TRoot`) so this package stays platform-neutral: the web player
 * specializes it to the DOM `Element`, a React Native player to its own view handle. Defaults to `unknown`.
 * @public
 */
export interface PxAnimationPlayerApi<TRoot = unknown> {
    /** The playback: the buttons, the state, the seeks, both clocks and the speed — see {@link PxTimelineControls}. Its buttons
     *  and speed act on what plays — every stream of the playing flow, as `flow.start()` does; its reads and seeks are of the
     *  first stream's timeline. */
    readonly timeline: PxTimelineControls;
    /** The flow that plays (1.35) — its buttons act on every stream of it, `goTo(step)` moves the stream that holds the step,
     *  `getStream(name)` is one stream; see {@link PxFlowHandle}. The same as `getFlow()`. */
    readonly flow: PxFlowHandle;
    /** One flow by its `name` (1.35), or — no name — the flow that plays (1.54); steers it while it plays; `undefined` for a
     *  name the file does not have. */
    getFlow(name?: string): PxFlowHandle | undefined;
    /** One timeline by its `name` — no name: the timeline with no name (1.36 — `"default"` until then) — the same kind of
     *  handle as `timeline`, acting on that timeline alone, and `playSegment` (1.35); `undefined` for a name the file does
     *  not have. */
    getTimeline(name?: string): PxTimelineHandle | undefined;
    /** A PLAY REQUEST (1.54; `playStory` and `playFlows`, several at once, until then): this flow plays, every stream of it
     *  from its start — whatever played before stops. The same as the components' `flow` prop. A name the file lacks: nothing
     *  plays. */
    playFlow(name: string): void;
    /** A PLAY REQUEST (1.35): these timelines play, each whole and by itself — whatever played before stops (flows too).
     *  The same as the components' `timelines` list. */
    playTimelines(names: Array<string>): void;
    /** The document's variables — read them, give them values, pick a variant (schema 1.27). */
    readonly variables: PxVariablesApi;
    /** Whether the document has loaded and the player is built — calls made earlier are queued. */
    isReady(): boolean;
    /** Returns the root element for the animation (platform-specific type). */
    getRootElement(): TRoot | null;
    /** Stops the animation and cleans up all associated resources. */
    destroy(): void;
}
/**
 * The imperative handle a framework component exposes through its ref: the player API minus
 * what the component itself owns — `isReady` (the document is inline, so it is always ready),
 * `getRootElement` (the framework renders it) and `destroy` (unmounting does it).
 *
 * ONE definition and ONE name (review §9): every framework package re-exports
 * `PxAnimationPlayerHandle` itself — the per-package aliases (`ReactAnimatorApi`, …) are gone, so the
 * three cannot drift (React Native's speed comment had already lost "negative plays backwards").
 * @public
 */
export type PxAnimationPlayerHandle = Omit<PxAnimationPlayerApi, 'isReady' | 'getRootElement' | 'destroy'>;


/** The playback events the executor tells — the public callbacks' playback subset, told when the act is PERFORMED. @public @advanced */
export type PxPlaybackListeners = Pick<PxAnimationPlayerCallbacks, 'onPlaybackStart' | 'onPlaybackStop' | 'onPlaybackPause' | 'onPlaybackResume' | 'onPlaybackFinish' | 'onFlowStepChange'>;

/**
 * The player's ONE executor of the buttons — what
 * the `actions` entries, the `playback` prop and the api's methods all call. It performs the timeline's `whenStopped`
 * and `whenFinished` on the engine, owns the states the engines cannot report — paused (resumable)
 * versus off, finished, returning — and tells the playback events.
 * @public @advanced
 */
export interface PxPlayExecutor {
    /** off · playing · paused · finished · returning — see {@link PxTimelineControls.getState}. */
    state(): PxPlaybackState;
    /** A playback from the start, in every state. */
    startPlayback(): void;
    /** Start or carry on: resume a pause, turn a return around, start otherwise; nothing while playing. */
    playPlayback(): void;
    /** The configured stop (the flow's `whenStopped`), or `behavior` — another manner, the player's own need (a flow of several steps
     *  jumps); nothing to stop when off or returning. */
    stopPlayback(behavior?: PxStopPlaybackBehavior): void;
    /** Freeze where it is (only while playing). */
    pausePlayback(): void;
    /** Continue from the paused position (only while paused). */
    resumePlayback(): void;
    /** A seek on the whole playback, ms, by the seek rule: playing keeps playing, any other state becomes paused there. */
    seek(totalMs: number): void;
    /** The visibility gate's closing edge, per `actions.outOfView`: `pause` pauses a playing playback, `stop` stops a playing
     *  or finished one at once (no animated return); a return leg ends at once. Remembers what it did, for {@link returnToView}. */
    leaveView(behavior: PxOutOfViewBehavior): void;
    /** The gate's opening edge: undoes what {@link leaveView} did — resumes its pause, starts again after its stop — unless
     *  something else changed the playback in between. */
    returnToView(): void;
    /** The playback events — one set; the composed api hands the player's callbacks in. */
    setListeners(listeners: PxPlaybackListeners | undefined): void;
    /** The engine's clock reached an end (its `onFinish`): the playback's natural end (`finished`, `onPlaybackFinish`, then
     *  `whenFinished`), or the end of a return leg (rest there). The engines' `onFinish` hook calls this. */
    onNaturalFinish(): void;
    /** A stop is on its way to the end of the pass, or a return leg is running — a flow asks before it hops on. */
    hasPendingMove?(): boolean;
    dispose(): void;
}

/** What an ENGINE constructs: the primitives — one clock for the whole playback (`getTotalTime` / `setTotalTime`), the
 *  speed, the raw `play` / `pause` (the clock on / off, with the engine's own `onPlay` / `onPause`), `jumpToStart` /
 *  `jumpToEnd`. Flat and internal: the public `player.playback` ({@link PxTimelineControls}) is composed ONCE on top
 *  of any engine (`composeApiExtras`: `finaliseAnimator` on the web, the handle builder on React Native), so no rule
 *  can drift between engines. @public @advanced */
export interface PxEngineAnimationPlayerApi<TRoot = unknown> {
    isReady(): boolean;
    getRootElement(): TRoot | null;
    /** The clock moves. */
    isPlaying(): boolean;
    /** The clock on (raw — the buttons are the executor's). */
    play(): void;
    /** The clock off (raw — the gate's hold and a jump's internal pause use it too). */
    pause(): void;
    jumpToStart(): void;
    jumpToEnd(): void;
    getPlaybackSpeed(): number;
    setPlaybackSpeed(speed: number): void;
    /** The engine's one clock: ms on the whole playback. */
    getTotalTime(): number | null;
    setTotalTime(time: number): void;
    destroy(): void;
    /** The player's one executor (D5), attached by the engine so triggers wired inside it and the composed api share one state. */
    playExecutor?: PxPlayExecutor;
    /** A flow over this playback (2026-11-22): what goes from step to step. */
    flowRuntime?: PxFlowRuntime;
}


// ============================================================================
// DEEP VALIDATION
// ============================================================================

/** What {@link validateDocument} answers: the yes/no, the problem lines, and their structured
 *  twins for code that must BRANCH on what went wrong. @public */
export interface PxValidationResult {
    valid: boolean;
    errors: Array<string>;
    /** The structured twin of `errors`, one finding per line — see `PxValidationContext.findings`. */
    findings: Array<PxValidationFinding>;
}

/**
 * The pre-§15 spelling of `validateDocument(doc, { strict: false })` — kept on the `/internal`
 * entry for the editor's read path; new code calls `validateDocument`. (The `is` prefix lied:
 * it returns an object, not a boolean.)
 * @internal
 */
export function isValidPxDocument(doc: unknown): PxValidationResult {
    return validateDocument(doc, { strict: false });
}
