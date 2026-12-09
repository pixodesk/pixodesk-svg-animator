// @px-area effects
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/


/**
 * Lightweight, dependency-free applier for "player-effects" SVGA JSON.
 *
 * Input: the JSON produced by `SvgaJsonWithPlayerEffectsSerializationUtil`, where
 * structure-creating effects are left UN-applied on `node.effects`. This module
 * reads those effects and MATERIALIZES them into a plain node tree (extra `<g>`
 * wrappers, copies, mask defs) that renders identically to the heavy editor path.
 *
 * Design goals (intentional): minimal, transparent, no merging/optimization. It
 * is fine to emit more nodes than strictly necessary — the only contract is "same
 * result on screen". Each effect lives in its own file; this module only wires
 * them into the recursion. Nothing here imports outside `effects/`, so the whole
 * folder can move into the Player codebase verbatim.
 */

import { identifyContentRefTargets, splitForContentRef } from './reference/contentRefSplit';
import { applyFillGradientEffect, applyStrokeGradientEffect } from './paint/gradientEffect';
import { applyClipPathEffect } from './clipping/clipPathEffect';
import { applyMaskedByEffect, collectMaskAncestorChains } from './clipping/maskedByEffect';
import { applyRefAndTransformationEffect, applyRefHref } from './reference/refEffect';
import { applyRepeaterEffect } from './transform/repeaterEffect';
import { applyAllRetimeEffects } from './reference/retimeEffect';
import { applyTextPathEffect } from './text/textPathEffect';
import { applyTextGlyphsAlongPath, applyTextGlyphsEffect } from './text/textGlyphsEffect';
import { applyStrokeTrimEffect } from './stroke/strokeTrimEffect';
import { getDefinitions } from '../format/PxAnimatorConstants';
import { resolveTimelineEngine, getAnimatorConfig } from '../format/PxAnimatorConstants';
import type { PxAnimationDefinition, PxNode, PxPropertyAnimation, PxShowEffect, PxShowOneChildEffect } from '../format/PxAnimatorTypes';
import { PxEasingType } from '../format/PxAnimatorConstants';
import { shownOptionOf } from '../playback/PxShowIn';
import type { ApplyContext, ApplyResult } from './shared/types';
import { clone, genId, indexById, spliceDefs } from './shared/util';

export type { PxNode } from '../format/PxAnimatorTypes';
export type { ApplyResult } from './shared/types';


/**
 * Applies all player-effects in `root` and returns a materialized copy plus any
 * generated <defs> nodes, warnings and errors. `root` is not mutated.
 *
 * Two passes:
 *  1. `applyPlayerEffects_exceptRetime` — materializes every effect except retime.
 *  2. `applyPlayerEffects_retime` — applies retime, cloning the NOW-materialized
 *     subtrees so retimed `<use>`s see the same wrappers/animations the heavy
 *     editor path would produce.
 *
 * Pre-pass identifies every element that is the target of a `<use>` with
 * `ref:{type:'content'}` and allocates a fresh "inner" id for it; pass 1 then
 * splits those sources into outer-translate + inner-content layers so the use
 * can target the inner layer.
 * @public @advanced
 */
export function materializeNodeEffects(root: PxNode): ApplyResult {
    const ctx: ApplyContext = {
        defs: [], warnings: [], errors: [],
        idMap: new Map(), nextId: 0,
        contentRefInnerIds: new Map(),
        maskAncestorChains: new Map(),
        // Resolved engine: `frames` ONLY when explicitly set; auto/waapi/unset →
        // waapi (we're not 100% sure it's frames, and CSS/WAAPI need the inline form).
        engine: resolveTimelineEngine(getAnimatorConfig(root)?.engine),
        glyphs: getDefinitions(root)?.fonts,
    };

    const working = clone(root);
    indexById(working, ctx.idMap);
    identifyContentRefTargets(working, ctx, () => genId(ctx, 'inner'));
    collectMaskAncestorChains(working, ctx);

    const afterPass1 = applyPlayerEffects_exceptRetime(working, ctx);
    const out = applyPlayerEffects_retime(afterPass1, ctx);
    spliceDefs(out, ctx.defs);

    return { root: out, defs: ctx.defs, warnings: ctx.warnings, errors: ctx.errors };
}

// @px-importance important
/**
 * Pass 1 — materialize every effect except retime. Retime is preserved on the
 * original (now wrapped-inner) node so pass 2 can find and apply it.
 *
 * After wrapping, the outer-most wrapper for a node with `originalId` is written
 * back into `ctx.idMap` so retime's clone target picks up the FULL materialized
 * subtree, not the bare un-wrapped original.
 *
 * If the node is a content-ref target, `splitForContentRef` re-shapes the
 * materialized result into outer-translate + inner-rest layers — the outer keeps
 * the original id, the inner gets the pre-allocated inner id so the `<use>` can
 * target it.
 */
function applyPlayerEffects_exceptRetime(node: PxNode, ctx: ApplyContext): PxNode {
    if (node.children) node.children = node.children.map(child => applyPlayerEffects_exceptRetime(child, ctx));

    const fx = node.effects;
    const originalId = typeof node.id === 'string' ? node.id : undefined;
    const innerIdForContentRef = originalId ? ctx.contentRefInnerIds.get(originalId) : undefined;

    if (!fx && !innerIdForContentRef) return node;

    const { transformBy, repeater, maskedBy, clipPath, strokeTrim, clone: cloneFx, fillGradient, strokeGradient, textPath, text, show, showOneChild } = fx ?? {};
    if (fx) delete node.effects;

    let n = node;
    // Glyph text: replace the <text>/<tspan> subtree with baked <path> outlines
    // BEFORE any wrapper. Along-path glyphs place+rotate each glyph to the
    // referenced path's tangent; plain glyphs lay out horizontally.
    let consumedByGlyphs = false;
    if (text?.useGlyphs) {
        if (textPath) {
            // Path geometry is INLINE (`textPath.pathData`, static or keyframed) — no `<path>`
            // def lookup. textLength passes through as a full PxAnimatable — static stretches
            // the run; animated re-spaces the glyphs over time (same per-glyph sampled
            // keyframe machinery as animated startOffset and a moving path).
            const glyphed = applyTextGlyphsAlongPath(n, ctx, textPath.pathData, textPath.startOffset, textPath.textLength, textPath.pathOverflow);
            if (glyphed) { n = glyphed; consumedByGlyphs = true; } // native textPath NOT applied
        } else {
            n = applyTextGlyphsEffect(n, text, ctx);
            consumedByGlyphs = true;
        }
    }
    // textPath wraps the host's own children in a `<textPath>` — must run BEFORE any
    // structural wrapper (trim/repeater/mask) so the wrapping happens on the un-cloned
    // content first. Skipped when glyphs consumed it.
    if (!consumedByGlyphs) n = applyTextPathEffect(n, textPath, ctx);
    // Paint-gradient defs are generated FIRST, before any structural wrapper —
    // the gradient effect sits on the innermost element (alongside its `fill`
    // / `stroke` body attrs), so it must materialize before trim/repeater/
    // mask wrap around it. `<linearGradient>` defs themselves don't get
    // wrapped — they live in `ctx.defs` independent of the structure walk.
    n = applyFillGradientEffect(n, fillGradient, ctx);
    n = applyStrokeGradientEffect(n, strokeGradient, ctx);
    n = applyStrokeTrimEffect(n, strokeTrim, ctx);         // innermost shape
    n = applyRepeaterEffect(n, repeater, ctx);
    n = applyMaskedByEffect(n, maskedBy, transformBy, ctx);          // mask sits on inner element
    n = applyClipPathEffect(n, clipPath, ctx);                         // clip-path ref on the element

    if (innerIdForContentRef && originalId) {
        // This node is the SOURCE of a content-ref `<use>` → split into
        // outer-translate + inner-rest + bare element so the use can target the
        // inner layer. But it may ALSO be a content-ref CONSUMER itself (a
        // `<use>` that both references content and is referenced — the nested
        // case): rewrite its OWN ref href first so the split moves a resolved
        // body inward, not the dangling editor-side content id.
        applyRefHref(n, cloneFx, ctx);
        n = splitForContentRef(n, transformBy, originalId, innerIdForContentRef, ctx);
    } else {
        n = applyRefAndTransformationEffect(n, cloneFx, transformBy, ctx);
    }

    // Hand off the retime slice to pass 2 (keeps it nested under `clone`). The
    // ref part (type/source) was consumed above.
    if (cloneFx?.retime) node.effects = { clone: { retime: cloneFx.retime } };
    if (originalId) ctx.idMap.set(originalId, n);                       // outer wrapper is the clone target
    keepShow(n, show, ctx);
    keepShowOneChild(n, node, showOneChild, ctx);
    return n;
}

/** `showOneChild` (1.33; `showOneOf` 1.32) is kept like `show`, on the outermost node, with the group's children listed as
 *  its options — each child's outermost node, given an id if it has none, so the player finds them after any wrapping
 *  and id renaming. */
function keepShowOneChild(n: PxNode, group: PxNode, showOneChild: PxShowOneChildEffect | undefined, ctx: ApplyContext): void {
    if (!showOneChild) return;
    const children = Array.isArray(group.children) ? group.children : [];
    const position = showOneChild.when?.position ?? 1;
    // a keyframed position (1.42, a sprite): each child's own opacity, switching at the keys — no effect left to run
    if (typeof position === 'object') {
        children.forEach((child, at) => showOneChildFrame(child, position, at, children.length));
        return;
    }
    const options = children.map(child => {
        if (typeof child.id !== 'string') child.id = genId(ctx, 'one');
        return { element: '#' + child.id };
    });
    n.effects = { ...(n.effects ?? {}), showOneChild: { when: { position }, options } };
}

/** What a child shows for an index value — its opacity and its pointer events (hidden: opacity 0, no pointer events, 1.42). */
const frameOpacity = (shown: boolean): number => (shown ? 1 : 0);
const framePointerEvents = (shown: boolean): string => (shown ? 'auto' : 'none');

/** A keyframed `showOneChild` position (1.42) as the child at `at` (its index in `children`)'s own animation: its `opacity`
 *  and `pointerEvents` keyframes at the position's keys, each a step (a sprite's frame switches at once); its static values
 *  from the first. A child's own opacity is replaced — it is not played inside the group (the editor disables it). */
function showOneChildFrame(child: PxNode, position: PxPropertyAnimation, at: number, count: number): void {
    const shownAt = (v: unknown): boolean => typeof v === 'number' && shownOptionOf(v, count) === at;
    const mapped = (of: (shown: boolean) => number | string): PxPropertyAnimation => mapPositionAnimation(position, v => of(shownAt(v)));
    const first = firstPositionValue(position);
    child.opacity = frameOpacity(shownAt(first));
    child.pointerEvents = framePointerEvents(shownAt(first));
    const own: PxAnimationDefinition = { opacity: mapped(frameOpacity), pointerEvents: mapped(framePointerEvents) };
    // its own animation kept beside it (a named one, a list) — its own opacity is not played (a later entry wins)
    const before = child.animate;
    child.animate = before === undefined ? own : Array.isArray(before) ? [...before, own] : typeof before === 'string' ? [before, own] : { ...before, ...own };
}

type Keyframes = NonNullable<PxPropertyAnimation['keyframes']>;

/** The position animation with every value mapped — its keyframes steps; its loop and tracks kept. */
function mapPositionAnimation(index: PxPropertyAnimation, map: (v: unknown) => number | string): PxPropertyAnimation {
    const keyframes = (kfs: Keyframes | undefined): Keyframes | undefined =>
        kfs?.map(kf => ({ time: kf.time, value: map(kf.value), easing: { type: PxEasingType.step } }));
    const out: PxPropertyAnimation = { ...index };
    if (index.value !== undefined) out.value = map(index.value);
    if (index.keyframes) out.keyframes = keyframes(index.keyframes);
    if (index.byTimeline) out.byTimeline = index.byTimeline.map(track => {
        const t = { ...track };
        if (track.value !== undefined) t.value = map(track.value);
        if (track.keyframes) t.keyframes = keyframes(track.keyframes);
        return t;
    });
    return out;
}

/** The position a keyframed `showOneChild` starts at — its value, else its first keyframe (its first track's), else 1. */
function firstPositionValue(position: PxPropertyAnimation): unknown {
    const track = position.byTimeline?.[0];
    return position.value ?? position.keyframes?.[0]?.value ?? track?.value ?? track?.keyframes?.[0]?.value ?? 1;
}

/** `show` (1.33; `showIn` 1.31) is the one effect kept: the flows need it at run time. It goes on the OUTERMOST node of
 *  the element's render — hiding that hides every wrapper an effect made — which gets an id if it has none, so the player
 *  finds it. */
function keepShow(n: PxNode, show: PxShowEffect | undefined, ctx: ApplyContext): void {
    if (!show) return;
    n.effects = { ...(n.effects ?? {}), show };
    if (typeof n.id !== 'string') n.id = genId(ctx, 'show');
}

/** Pass 2 — apply retime to every `<use>` that carries it. Follows the
 *  materialized `<use>.href` (not the editor-side `retime.source`). */
function applyPlayerEffects_retime(node: PxNode, ctx: ApplyContext): PxNode {
    applyAllRetimeEffects(node, ctx);
    return node;
}

