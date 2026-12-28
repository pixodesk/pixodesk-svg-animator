// @px-area control
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// ============================================================================
// THE WINDOW OF A CHANGE (2026-11-26; transitions 2026-12-02) — the `duration` of a change A → B as ONE temporary playback:
// both sides sampled at the frame rate, mixed per kind of value (`transition.sameAttribute`, along its `easing`), written
// as compiled channels of one plain document. Every engine plays it the same way — the frame loop, the native one, a
// pre-rendered build. A jump's blend is a window too: the picture where it stands → the frame it jumps to.
//
// | piece | what it is |
// |---|---|
// | a source | a document — a step's (`stepDocumentOf`), or a window's (a change asked for while one plays) — its playback ms at the window's start, its ms per window ms (0: held), how long it plays in the window |
// | `leaving` | A where it is — playing on, or `frozen` |
// | `entering` | B from where it starts — playing, or `frozen` |
// | the shared value | a side with nothing for an attribute the other side has — no track, no local value — takes part with the
// | | node's own value (1.39, P6): blue → red blends. Unwritten: an ancestor's for an inherited attribute (fill), else the
// | | attribute's initial value (opacity 1, no transform — `PX_ATTRIBUTE_INITIAL_VALUES`); none (stroke `none`): the other side's. |
// | | A document with no nodes (pre-rendered, 2026-12-08): the element's animations' own `value`, through the bindings |
// | shown on one side only | an element with `effects.show` shown while one side plays and hidden while the other does (a source's
// | | `show`): its `opacity` is 0 on the side that hides it, and the window mixes it as any attribute (2026-12-08) — `mixed` fades it
// | | in / out along the easing; `nextStepWins` / `previousStepWins` switch it at the start / end. One inside an element that fades
// | | the same way fades with it, not twice. Both stay displayed in the window (`showNowOf` — both steps on screen) |
// | the document | the plain document's tree with no `animate`, the window's channels as shared animations bound by element id, one timeline of the window's length, played once, held at its end |
// ============================================================================

import type { PxCompiledAnimation, PxCubicBezier, PxDocument, PxEasingOrRef } from '../format/PxAnimatorTypes';
import { getAnimatorConfig, getDefinitions, PX_DEFAULT_ITERATIONS, PxPlaybackDirection, PxSameAttribute, PxTimelineEngine, PxWhenFinished, PxWhenIdle, ownFlowOf } from '../format/PxAnimatorConstants';
import { PxTimeTimelineSchema } from '../format/PxAnimatorTypes';
import { easingOf, isStepEasing, normalizeBindings, resolveEasing } from '../animation/PxDefinitions';
import { windowChannel, type PxWindowPiece } from '../animation/PxRuntimeChannel';
import { isShownIn, showInTargetsOf, type PxShowNow } from './PxShowIn';
import { compileStaticChannel } from '../animation/PxDefinitions';
import { animatorOf } from '../format/PxDocStage';
import { camelCaseToKebabWordIfNeeded, clamp, cubicBezier, kebabToCamelCaseWord, PX_ATTRIBUTE_INITIAL_VALUES, PX_DEFAULT_DURATION_MS } from '../util/PxAnimatorUtil';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** One part a side plays in the window. @internal */
export interface PxWindowSource {
    /** Its document — a step's (`stepDocumentOf`), or a window's. */
    readonly doc: PxDocument;
    /** Its playback ms at the window's start — iterations included. */
    readonly atMs: number;
    /** Its playback ms per window ms; 0: held at `atMs`. */
    readonly rate: number;
    /** How long it plays in the window before the next source of its side; none: to the window's end. */
    readonly forMs?: number;
    /** What holds while it plays — its steps on screen, the material they play (`showNowOf`): an element shown on one side
     *  only fades (2026-12-08); none — every element as it is. */
    readonly show?: PxShowNow;
}

/** A window to build. @internal */
export interface PxWindowSpec {
    readonly durationMs: number;
    readonly leaving: ReadonlyArray<PxWindowSource>;
    readonly entering: ReadonlyArray<PxWindowSource>;
    readonly sameAttribute?: PxSameAttribute;
    readonly easing?: PxEasingOrRef;
    /** Samples per second — 60 when none. */
    readonly sampleRate?: number;
}

const DEFAULT_SAMPLE_RATE = 60;
/** The shared animations a window document binds — one per element. */
const WINDOW_ANIMATION_PREFIX = '__pxWindow';

/** One pass of a playback — what its playback ms are mapped by. @internal */
export interface PxPlaybackPass {
    /** One pass, ms. */
    readonly duration: number;
    /** A count, `infinite`, or none — the default. */
    readonly iterations: number | 'infinite' | undefined;
    readonly direction: PxPlaybackDirection | undefined;
}

/** A document's playback ms → its channels' own ms: its pass, iteration and direction — as the frame loop plays it. */
function localMsOf(doc: PxDocument): (ms: number) => number {
    const config = getAnimatorConfig(doc) ?? {};
    const raw = config.iterations;
    return playbackToLocalMs({
        duration: +(config.duration || PX_DEFAULT_DURATION_MS),
        iterations: typeof raw === 'number' ? (raw || PX_DEFAULT_ITERATIONS) : raw === 'infinite' ? 'infinite' : undefined,
        direction: config.direction,
    });
}

/** Playback ms → the pass's own ms (0 – `duration`): its iteration and direction, as the frame loop plays it — what a window
 *  samples each side at; an editor drawing a transition too (2026-12-06). @internal */
export function playbackToLocalMs(pass: PxPlaybackPass): (playbackMs: number) => number {
    let iterations = typeof pass.iterations === 'number' ? pass.iterations : pass.iterations === 'infinite' ? Infinity : 1;
    if (iterations < 1) iterations = 1;
    const duration = pass.duration > 0 ? pass.duration : PX_DEFAULT_DURATION_MS;
    const direction = pass.direction || PxTimeTimelineSchema.defaults.iterationDirection;
    return (ms) => {
        const t = clamp(ms, 0, iterations * duration);
        const iteration = Math.min(Math.max(0, Math.ceil(t / duration) - 1), iterations - 1);
        const p = clamp((t - iteration * duration) / duration, 0, 1);
        const back = direction === PxPlaybackDirection.reverse
            || (direction === PxPlaybackDirection.alternate && iteration % 2 === 1)
            || (direction === PxPlaybackDirection.alternateReverse && iteration % 2 === 0);
        return (back ? 1 - p : p) * duration;
    };
}

/** One side's channels by element id and attribute, laid out as the pieces of the window it plays. */
interface SideLayout {
    readonly pieces: ReadonlyArray<{ readonly from: number; readonly to: number; readonly localMs: (w: number) => number; readonly channels: ReadonlyMap<string, Readonly<Record<string, PxCompiledAnimation>>>;
        readonly show: PxShowNow | undefined }>;
}

function layoutOf(sources: ReadonlyArray<PxWindowSource>, durationMs: number): SideLayout {
    let from = 0;
    const pieces = sources.map(src => {
        const to = src.forMs === undefined ? durationMs : Math.min(durationMs, from + src.forMs);
        const start = from;
        const toLocal = localMsOf(src.doc);
        const channels = new Map(normalizeBindings(src.doc, PxTimelineEngine.native).map(b => [b.id, b.channels] as const));
        from = to;
        return { from: start, to, localMs: (w: number) => toLocal(src.atMs + src.rate * (w - start)), channels, show: src.show };
    });
    return { pieces };
}

/** The blend's weight of B at a window ms — the easing's curve over the window; linear when none. */
function weightOf(doc: PxDocument, durationMs: number, easing: PxEasingOrRef | undefined): (w: number) => number {
    // a step (1.41): all A until the window's end, then B
    if (easing !== undefined && isStepEasing(easingOf(easing, getDefinitions(doc)))) return w => (w >= durationMs ? 1 : 0);
    return windowWeightOf(durationMs, easing === undefined ? undefined : resolveEasing(easing, getDefinitions(doc)));
}

/** B's weight at a window ms — `bezier`'s curve over the window; linear when none. An editor drawing a transition calls it too
 *  (2026-12-06). @internal */
export function windowWeightOf(durationMs: number, bezier: PxCubicBezier | undefined): (windowMs: number) => number {
    const curve = bezier ? cubicBezier(bezier) : undefined;
    return (w) => {
        const p = durationMs > 0 ? clamp(w / durationMs, 0, 1) : 1;
        return curve ? curve(p) : p;
    };
}

/** A part document's one timeline record — its engine and frame rate are the window's. */
function firstTimelineOf(doc: PxDocument): Record<string, unknown> | undefined {
    const animator = animatorOf(doc);
    const list = isRecord(animator) && Array.isArray(animator.timelines) ? animator.timelines : [];
    return isRecord(list[0]) ? list[0] : undefined;
}

/** A node and its ancestors, nearest first — an inherited attribute it leaves unwritten comes from them. */
interface NodeInTree {
    readonly node: Record<string, unknown>;
    readonly ancestors: ReadonlyArray<Record<string, unknown>>;
}

/** Every node of the tree with an `id`, by it — where a side with nothing reads an attribute's shared value. */
function nodesById(root: unknown): Map<string, NodeInTree> {
    const out = new Map<string, NodeInTree>();
    const visit = (node: unknown, ancestors: ReadonlyArray<Record<string, unknown>>): void => {
        if (!isRecord(node)) return;
        if (typeof node.id === 'string' && !out.has(node.id)) out.set(node.id, { node, ancestors });
        if (Array.isArray(node.children)) for (const child of node.children) visit(child, [node, ...ancestors]);
    };
    visit(root, []);
    return out;
}

/** A node's own value of `prop` — its `style` first (it overrides the attribute), either spelling. */
function ownValueOf(node: Record<string, unknown>, prop: string): unknown {
    const names = [...new Set([prop, kebabToCamelCaseWord(prop), camelCaseToKebabWordIfNeeded(prop)])];
    const style = isRecord(node.style) ? node.style : undefined;
    for (const name of names) if (style && style[name] !== undefined) return style[name];
    for (const name of names) if (node[name] !== undefined) return node[name];
    return undefined;
}

/** The shared value of `prop`: the node's own, an ancestor's for an inherited attribute, else the attribute's initial value
 *  (`PX_ATTRIBUTE_INITIAL_VALUES`); undefined when none of them says. */
function sharedValueOf(at: NodeInTree | undefined, prop: string): unknown {
    if (!at) return undefined;
    const own = ownValueOf(at.node, prop);
    if (own !== undefined) return own;
    const initial = PX_ATTRIBUTE_INITIAL_VALUES.get(camelCaseToKebabWordIfNeeded(prop));
    if (initial?.inherits) for (const ancestor of at.ancestors) {
        const inherited = ownValueOf(ancestor, prop);
        if (inherited !== undefined) return inherited;
    }
    return initial?.value;
}

/** A document with no nodes — a pre-rendered one (2026-12-08): each element's shared values, by its id, then the attribute — its
 *  animations' own `value` (written beside the tracks), through the bindings. */
function boundValuesOf(base: PxDocument): Map<string, Map<string, unknown>> {
    const out = new Map<string, Map<string, unknown>>();
    const animator = base.animator;
    const animations = animator?.definitions?.animations;
    if (!animator?.bindings || !isRecord(animations)) return out;
    for (const binding of animator.bindings) {
        const id = binding.element.startsWith('#') ? binding.element.slice(1) : binding.element;
        const byProp = out.get(id) ?? new Map<string, unknown>();
        for (const name of binding.animateWith) {
            const definition = animations[name];
            if (!isRecord(definition)) continue;
            for (const [prop, anim] of Object.entries(definition)) if (isRecord(anim) && 'value' in anim && anim.value !== undefined && !byProp.has(prop)) byProp.set(prop, anim.value);
        }
        if (byProp.size) out.set(id, byProp);
    }
    return out;
}

/** The attribute a show fades. */
const OPACITY = 'opacity';

/** Each element shown on one side only (see the top of the file): per side, per piece, whether it is shown — its fade. An
 *  element inside one that fades the same way is left out: it fades with it. */
function showFadesOf(base: PxDocument, nodes: ReadonlyMap<string, NodeInTree>, sides: ReadonlyArray<SideLayout>): Map<string, ReadonlyArray<ReadonlyArray<boolean>>> {
    const all = new Map<string, ReadonlyArray<ReadonlyArray<boolean>>>();
    for (const target of showInTargetsOf(base)) {
        // a piece that says nothing of what holds shows it as it is
        const shown = sides.map(side => side.pieces.map(p => !p.show || isShownIn(target, p.show)));
        const flat = shown.flat();
        if (flat.every(f => f) || flat.every(f => !f)) continue;
        all.set(target.id, shown);
    }
    const same = (a: ReadonlyArray<ReadonlyArray<boolean>> | undefined, b: ReadonlyArray<ReadonlyArray<boolean>>): boolean =>
        !!a && a.length === b.length && a.every((side, i) => side.length === b[i].length && side.every((f, j) => f === b[i][j]));
    const out = new Map<string, ReadonlyArray<ReadonlyArray<boolean>>>();
    for (const [id, shown] of all) {
        const ancestors = nodes.get(id)?.ancestors ?? [];
        if (!ancestors.some(a => typeof a.id === 'string' && same(all.get(a.id), shown))) out.set(id, shown);
    }
    return out;
}

/** The tree with no node's `animate` — the window's channels are bound by element id. */
function withoutAnimate(node: unknown): unknown {
    if (!isRecord(node)) return node;
    const { animate: _a, children, ...rest } = node;
    return Array.isArray(children) ? { ...rest, children: children.map(withoutAnimate) } : rest;
}

// @px-importance important
/** The window's document — see the top of the file. `base` is the plain, rendered document. @internal */
export function flowWindowDocumentOf(base: PxDocument, spec: PxWindowSpec): PxDocument {
    const durationMs = Math.max(1, spec.durationMs);
    const step = 1000 / (spec.sampleRate ?? DEFAULT_SAMPLE_RATE);
    const times: Array<number> = [];
    for (let t = 0; t < durationMs; t += step) times.push(t);
    times.push(durationMs);

    const leaving = layoutOf(spec.leaving, durationMs);
    const entering = layoutOf(spec.entering, durationMs);
    const weight = weightOf(base, durationMs, spec.easing);
    const sameAttribute = spec.sameAttribute ?? PxSameAttribute.mixed;

    // every element and attribute either side animates, B's channel the template (its unit wins)
    const templates = new Map<string, Map<string, PxCompiledAnimation>>();
    for (const side of [entering, leaving]) for (const piece of side.pieces) for (const [id, channels] of piece.channels) {
        const byProp = templates.get(id) ?? new Map<string, PxCompiledAnimation>();
        for (const [prop, ch] of Object.entries(channels)) if (!byProp.has(prop)) byProp.set(prop, ch);
        templates.set(id, byProp);
    }
    const nodes = nodesById(base);
    // no node (a pre-rendered document, 2026-12-08): the element's animations' own `value` — its shared value
    const bound = boundValuesOf(base);
    const sharedOf = (id: string, prop: string): unknown => nodes.has(id) ? sharedValueOf(nodes.get(id), prop) : bound.get(id)?.get(prop);
    // an element shown on one side only fades — its opacity, 0 on the side that hides it (2026-12-08)
    const fades = showFadesOf(base, nodes, [leaving, entering]);
    const sharedOpacityOf = (id: string): unknown => sharedOf(id, OPACITY) ?? PX_ATTRIBUTE_INITIAL_VALUES.get(OPACITY)?.value;
    for (const id of fades.keys()) {
        const byProp = templates.get(id) ?? new Map<string, PxCompiledAnimation>();
        const shared = byProp.has(OPACITY) ? undefined : compileStaticChannel(OPACITY, sharedOpacityOf(id));
        if (shared) byProp.set(OPACITY, shared);
        templates.set(id, byProp);
    }
    const hiddenOpacity = compileStaticChannel(OPACITY, 0);
    // a side with nothing for the attribute takes part with its shared value (1.39, P6): the node's own, an ancestor's for an
    // inherited attribute, or the attribute's initial value — none of them (stroke `none`, a path): as before
    const piecesOf = (side: SideLayout, sideIndex: number, id: string, prop: string): Array<PxWindowPiece> => {
        const own = side.pieces.map(p => ({ ch: p.channels.get(id)?.[prop], from: p.from, to: p.to, localMs: p.localMs }));
        const shownIn = prop === OPACITY ? fades.get(id)?.[sideIndex] : undefined;
        let out: Array<PxWindowPiece> = own;
        if (!own.some(p => p.ch)) {
            const shared = compileStaticChannel(prop, shownIn ? sharedOpacityOf(id) : sharedOf(id, prop));
            if (shared) out = own.map(p => ({ ...p, ch: shared }));
        }
        // shown on one side only: 0 on the pieces that hide it
        return shownIn && hiddenOpacity ? out.map((p, i) => shownIn[i] ? p : { ...p, ch: hiddenOpacity }) : out;
    };

    const animations: Record<string, Record<string, PxCompiledAnimation>> = {};
    const bindings: Array<Record<string, unknown>> = [];
    let n = 0;
    for (const [id, byProp] of templates) {
        const channels: Record<string, PxCompiledAnimation> = {};
        for (const [prop, template] of byProp) {
            const ch = windowChannel(template, { leaving: piecesOf(leaving, 0, id, prop), entering: piecesOf(entering, 1, id, prop), times, weight, sameAttribute });
            if (ch.keyframes.length) channels[prop] = ch;
        }
        if (!Object.keys(channels).length) continue;
        const name = WINDOW_ANIMATION_PREFIX + n++;
        animations[name] = channels;
        bindings.push({ element: '#' + id, animateWith: [name] });
    }

    const animator = animatorOf(base);
    const out: Record<string, unknown> = isRecord(animator) ? { ...animator } : {};
    delete out.timelines; delete out.flowSteps; delete out.flows; delete out.actions;
    const defs = isRecord(out.definitions) ? out.definitions : {};
    out.definitions = { ...defs, animations };
    // a pre-rendered file's own bindings keep what they carry besides animations (`show`, `showOneChild`)
    const own = Array.isArray(out.bindings) ? out.bindings.filter(isRecord).map(b => ({ ...b, animateWith: [] })) : [];
    out.bindings = [...own, ...bindings];
    // the engine and frame rate of the step it goes to — the window plays as its steps do
    const lead = spec.entering[0] ?? spec.leaving[0];
    const record = lead ? firstTimelineOf(lead.doc) : undefined;
    out.timelines = [{ ...(record?.engine !== undefined ? { engine: record.engine } : {}), ...(record?.frameRate !== undefined ? { frameRate: record.frameRate } : {}),
        outTime: durationMs, iterations: 1, whenFinished: PxWhenFinished.hold }];
    out.flows = ownFlowOf({ whenIdle: PxWhenIdle.firstFrame });
    const tree = withoutAnimate(base);
    return { ...(isRecord(tree) ? tree : {}), animator: out } as PxDocument;
}
