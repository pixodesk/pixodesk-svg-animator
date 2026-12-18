// @px-area effects
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/


import { hasPathRotation, keyframeWith, partsRecord, ReadKind, readAnimatable, TransformPart, type ReadPart } from '../shared/transformParts';
import { PxChannelNumberSchema, PxVec2Schema, type PxAnimatable, type PxNode, type PxPropertyAnimation, type PxTransformByEffect, type PxTransformParts, type PxVec2 } from '../../format/PxAnimatorTypes';
import type { ApplyContext } from '../shared/types';
import { PX_TRANSFORM_PART_MARK, PX_VARIABLE_NODE_MARK, transformPartWrapperKey } from '../../variables/PxVariableBindings';


// @px-importance important
/**
 * TRANSFORMATION → one `<g>` wrapper per part (translate/rotate/scale/skew),
 * with origin emitted as SEPARATE `+origin` / `-origin` wrappers flanking the
 * rotate/scale pair.
 *
 * Per-wrapper kfs:
 *  - each wrapper carries ONE animatable quantity, so animated origin / rotate /
 *    scale all play correctly per their own keyframe timelines — nothing is
 *    baked into another part's wrapper.
 *  - the `+o · ... · -o` sandwich pivots rotate+scale around the (possibly
 *    animated) origin; translates compose flat (commute).
 *
 * Wrapper nesting (outer → inner):
 *
 *     translate → +origin → rotate → scale → -origin → skew → element
 *
 * Composition: `M = translate(t) · +origin(t) · rotate(t) · scale(t) · -origin(t) · skew`
 * (skew is appended innermost and not composed here).
 */
export function applyTransformByEffect(node: PxNode, fx: PxTransformByEffect | undefined, ctx: ApplyContext): PxNode {
    if (!fx) return node;

    // The element's own `transform` string is the frame-0 baseline; wrappers
    // carry the full (animated) transform, so the baseline is dropped.
    delete node.transform;
    // the parts bound to a variable in the web player's live mode: their wrappers are marked — a change is written to them
    const bound = boundPartsOf(node);
    const used = new Map<string, number>();
    const mark = (part: TransformPart, invert = false): WrapperMark | undefined => {
        const nodeKey = bound?.[part];
        if (typeof nodeKey !== 'string') return undefined;
        const key = transformPartWrapperKey(nodeKey, part, invert);
        // an id of its own — the origin's wrappers come twice with a motion-path turn
        const n = used.get(key) ?? 0;
        used.set(key, n + 1);
        const id = 'pxv-' + nodeKey.replace(/\//g, '_') + '-' + part + (part === TransformPart.Origin ? (invert ? '-minus' : '-plus') : '') + (n ? '-' + n : '');
        return { key, id };
    };

    // Innermost first. Order outer→inner: [+o, t, -o, +o, r, skew, s, -o] for
    // auto-orient (translate carries motion-path rotation that must pivot around
    // origin too), else [t, +o, r, skew, s, -o] (translate composes flat).
    // Skew sits BETWEEN rotate and scale, inside the origin sandwich — the canonical
    // slot shared with the unified body transform and Lottie (see skew-support.plan.md).
    let n = node;
    n = wrapOrigin(n, fx.origin, /*invert=*/true, mark(TransformPart.Origin, true));                       // -origin (r/k/s sandwich)
    n = wrapTransformPart(n, TransformPart.Scale, readAnimatable(normalizeScale(fx.scale), PxVec2Schema), mark(TransformPart.Scale));
    n = wrapTransformPart(n, TransformPart.Skew, readAnimatable(fx.skew, PxChannelNumberSchema), mark(TransformPart.Skew));
    n = wrapTransformPart(n, TransformPart.Rotate, readAnimatable(fx.rotate, PxChannelNumberSchema), mark(TransformPart.Rotate));
    n = wrapOrigin(n, fx.origin, /*invert=*/false, mark(TransformPart.Origin));                            // +origin (r/k/s sandwich)

    if (hasPathRotation(fx.translate)) {
        // Sandwich translate with its own +o/-o so the motion-path tangent
        // rotation built into the translate wrapper pivots around origin
        // (the `[+o, t_path_ao, -o]` branch).
        n = wrapOrigin(n, fx.origin, /*invert=*/true, mark(TransformPart.Origin, true));                   // -origin (translate sandwich)
        n = wrapTransformPart(n, TransformPart.Translate, readAnimatable(fx.translate, PxVec2Schema), mark(TransformPart.Translate));
        n = wrapOrigin(n, fx.origin, /*invert=*/false, mark(TransformPart.Origin));                        // +origin (translate sandwich)
    } else {
        n = wrapTransformPart(n, TransformPart.Translate, readAnimatable(fx.translate, PxVec2Schema), mark(TransformPart.Translate));
    }

    // The OUTERMOST wrapper takes the element's id (B4/A1): an id names the WHOLE
    // transformed unit — same law as `repeaterEffect`, the editor's heavy render,
    // and `ctx.idMap` (which already points at the outer wrapper). Leaving it on
    // the core makes a live `<use href>` / the maskedBy-generated `<use>` resolve to
    // the UNtransformed element in the DOM.
    if (n !== node && node.id) {
        n.id = node.id;
        delete node.id;
    }
    return n;
}

/**
 * The wire `effects.transformBy.scale` is a FACTOR (1.5 = 150%) in every form —
 * bare static, `{value:…}` and `{keyframes:…}` alike (one convention; the old
 * bare-static PERCENT form is gone) — so no
 * normalization is needed any more. Kept as a named identity so the call site
 * still documents the convention decision.
 */
function normalizeScale(raw: PxAnimatable<PxVec2> | undefined): PxAnimatable<PxVec2> | undefined {
    return raw;
}

/** The parts a node has bound in the web player's live mode — part → the node's key (`PX_TRANSFORM_PART_MARK`). */
function boundPartsOf(node: PxNode): { readonly [part: string]: unknown } | undefined {
    const meta: unknown = node.meta;
    const parts = meta && typeof meta === 'object' ? (meta as { readonly [k: string]: unknown })[PX_TRANSFORM_PART_MARK] : undefined;
    return parts && typeof parts === 'object' ? parts as { readonly [part: string]: unknown } : undefined;
}

/** A bound part's wrapper: the key the web player finds it by (`meta.pxVariableNode`) and its own id. */
interface WrapperMark {
    readonly key: string;
    readonly id: string;
}

/** A static wrapper; marked: an id and `meta.pxVariableNode`, so the web player finds it after materialization. */
function staticWrapper(inner: PxNode, transform: { value: PxTransformParts }, mark: WrapperMark | undefined): PxNode {
    if (mark === undefined) return { type: 'g', transform, children: [inner] };
    return { type: 'g', id: mark.id, transform, meta: { [PX_VARIABLE_NODE_MARK]: mark.key }, children: [inner] };
}

/**
 * The `transform` of one part's static wrapper — what {@link applyTransformByEffect} draws, and what the web player writes
 * when a bound part's variable changes (no rebuild). The origin: `translate(±origin)`. `undefined`: no value of the part's
 * kind — no wrapper (identity). @internal
 */
export function transformByPartWrapperTransform(part: TransformPart, value: unknown, invert = false): { value: PxTransformParts } | undefined {
    if (part === TransformPart.Rotate || part === TransformPart.Skew) {
        return PxChannelNumberSchema.is(value) ? { value: partsRecord(part, value, undefined) } : undefined;
    }
    if (!PxVec2Schema.is(value)) return undefined;
    if (part === TransformPart.Origin) return { value: { translate: invert ? [-value[0], -value[1]] : value } };
    return { value: partsRecord(part, value, undefined) };
}

/** Wraps `inner` in a `<g>` carrying a single transform part, static or animated. */
function wrapTransformPart<T extends number | PxVec2>(inner: PxNode, part: TransformPart, v: ReadPart<T>, mark?: WrapperMark): PxNode {
    if (v.kind === ReadKind.Static) {
        return staticWrapper(inner, { value: partsRecord(part, v.value, undefined) }, mark);
    }
    if (v.kind === ReadKind.Animated) {
        const animTr: PxPropertyAnimation = { keyframes: v.keyframes.map(kf => keyframeWith(kf, partsRecord(part, kf.value, undefined))) };
        if (v.autoOrient) animTr.autoOrient = true;
        if (v.loop !== undefined) animTr.loop = v.loop;
        return {
            type: 'g',
            animate: { transform: animTr },
            children: [inner],
        };
    }
    return inner;
}

/**
 * Wraps `inner` in a `<g translate>` that shifts by `+origin` (invert=false) or
 * `-origin` (invert=true). Origin is animatable — keyframes are carried through.
 *
 * Emitted as a `{translate}` PartsRecord (not the `{origin}` field) so a `+o`
 * wrapper is just a plain translate in the walker's eyes: the walker composes
 * the origin-sandwich rotation/scale around origin by stacking the wrappers,
 * NOT by reading `origin` off the rotate/scale wrapper's parts record.
 */
function wrapOrigin(inner: PxNode, raw: PxAnimatable<PxVec2> | undefined, invert: boolean, mark?: WrapperMark): PxNode {
    if (raw === undefined) return inner;
    const v = readAnimatable(raw, PxVec2Schema);
    const sign = (value: PxVec2): PxVec2 => invert ? [-value[0], -value[1]] : value;

    if (v.kind === ReadKind.Absent) return inner;
    if (v.kind === ReadKind.Static) {
        // identity — skip (a bound origin at [0, 0] keeps its wrapper: a change is written to it)
        if (v.value[0] === 0 && v.value[1] === 0 && mark === undefined) return inner;
        return staticWrapper(inner, { value: { translate: sign(v.value) } }, mark);
    }
    if (v.kind === ReadKind.Animated) {
        const animTr: PxPropertyAnimation = { keyframes: v.keyframes.map(kf => keyframeWith(kf, { translate: sign(kf.value) })) };
        if (v.loop !== undefined) animTr.loop = v.loop;
        return {
            type: 'g',
            animate: { transform: animTr },
            children: [inner],
        };
    }
    return inner;
}
