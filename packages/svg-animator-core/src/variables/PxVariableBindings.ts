// @px-area variables
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

/**
 * WHERE a document uses its variables, and the document with their values written in (docs/library/variables.md).
 *
 * - A formula (`=…`, 1.48) may stand wherever a STATIC value is written: a node attribute, an item of a pair or a list,
 *   a part of a `transform` record, a `style` declaration, a player effect's setting — and a keyframe's `value` under
 *   `animate` (1.51). Never elsewhere in `animate` (a keyframe's time, easing, a loop), never in `meta`, never in the keys
 *   that name or structure a node (`type`, `id`, `children`), never in `textContent` — text is always text (1.48).
 * - Resolving writes each binding's current value in its place, in a COPY that shares every untouched subtree. Every
 *   stage after it — validation, materialization, rendering — sees plain values, as before variables existed.
 */

import { PxVariableType } from '../format/PxAnimatorConstants';
import {
    PxEffectsSchema, PxKeyframeSchema, PxPropertyAnimationSchema, PxShowOneChildEffectSchema, PxShowOneChildWhenSchema, PxTimelineTrackSchema,
    type PxDocument, type PxNode, type PxVariableDefinition,
} from '../format/PxAnimatorTypes';
import { TransformPart } from '../effects/shared/transformParts';
import { schemaKeys } from '../schema/PxSchema';
import { isBindingText, PxFormulaResultType, PxVariableBinding, type PxVariableReader, type PxVariableValue } from './PxFormula';
import { PX_RANDOM_BASE_VARIABLE } from './PxFormulaFunctions';

/** Node keys a binding never stands in. @internal */
const STRUCTURAL_NODE_KEYS: ReadonlySet<string> = new Set(['type', 'id', 'children', 'animate', 'meta', 'animator', 'domType', 'textContent']);
/** Keys of an animated value — inside them a string is a keyframe value, not a binding. */
const ANIMATED_VALUE_KEYS: ReadonlySet<string> = new Set(['keyframes', 'loop']);
const EFFECTS_KEY = 'effects';
const STYLE_KEY = 'style';
const ANIMATE_KEY = 'animate';
const META_KEY = 'meta';
const ID_KEY = 'id';
const CHILDREN_KEY = 'children';
const ANIMATOR_KEY = 'animator';
const TIMELINES_KEY = 'timelines';
const FLOWS_KEY = 'flows';
const SCROLL_TYPE = 'scroll';

/** The `meta` key the player marks a node with when its bound values are written straight to its element (§7) —
 *  in memory only, never written to a file. @internal */
export const PX_VARIABLE_NODE_MARK = 'pxVariableNode';

/** The `meta` key a group's bound `showOneChild` position keeps its binding text under in the web player's live mode (1.42) —
 *  the index itself is resolved (the document validates), the text read again as the variables change; in memory only. @internal */
export const PX_SHOW_ONE_CHILD_POSITION_MARK = 'pxShowOneChildPosition';

/** The `meta` key a node keeps its bound `effects.transformBy` parts under in the web player's live mode — part → the node's
 *  key; `applyTransformByEffect` marks each such part's wrapper, so a change is written to it, no rebuild. In memory only. @internal */
export const PX_TRANSFORM_PART_MARK = 'pxTransformParts';

/** CSS properties a variable can be delivered to as a CSS custom property (§8): presentation properties whose value is
 *  one whole value. camelCase, as the node's keys. @internal */
export const PX_CSS_DELIVERABLE_PROPERTIES: ReadonlySet<string> = new Set([
    'fill', 'stroke', 'opacity', 'fillOpacity', 'strokeOpacity', 'strokeWidth', 'stopColor', 'stopOpacity', 'color',
]);

/** One place a document reads its variables. @public @advanced */
export interface PxBindingSite {
    /** Child indexes from the root to the node. */
    readonly nodePath: ReadonlyArray<number>;
    /** Keys from the node to the value: `['fill']`, `['transform', 'translate', 0]`, `['style', 'fill']`,
     *  `['effects', 'repeater', 'copies']`. */
    readonly keyPath: ReadonlyArray<string | number>;
    /** The text as written. */
    readonly text: string;
    /** The parsed binding; `undefined` when the text does not parse (then `error` says why). */
    readonly binding: PxVariableBinding | undefined;
    readonly error?: string;
}

/** True when a site's value can be written straight to the rendered element: on a node with no effects (or only
 *  `show`, 1.33 — it changes no geometry), outside `effects`, not a keyframe's value, not a timeline's setting. Everything else
 *  is rebuilt (§7). @internal */
export function isDirectWriteSite(site: PxBindingSite, node: { readonly effects?: unknown }): boolean {
    return (node.effects === undefined || hasOnlyShow(node.effects)) && site.keyPath[0] !== EFFECTS_KEY && !isKeyframeSite(site)
        && !isTimelineSettingSite(site);
}

/** The key of a time timeline's playhead (1.53) — read live: its change moves the playhead, never a rebuild. */
const CURRENT_TIME_KEY = 'currentTime';

/** The settings of a time timeline a formula may stand in — `playbackSpeed` (1.52: a number read when a playback starts),
 *  `currentTime` (1.53: where the playhead stands, followed live). @internal */
export const PX_TIMELINE_FORMULA_KEYS: ReadonlyArray<string> = ['playbackSpeed', CURRENT_TIME_KEY];

/** …and of a flow: `delay` (1.52; a timeline's until 1.54). @internal */
export const PX_FLOW_FORMULA_KEYS: ReadonlyArray<string> = ['delay'];

/** A site in a setting of the animator — `animator.timelines[i].playbackSpeed` (1.52), `.currentTime` (1.53), a flow's `delay`
 *  (`animator.flows[i].delay`, 1.54); a change of a speed or a delay rebuilds the player. @public @advanced */
export function isTimelineSettingSite(site: Pick<PxBindingSite, 'nodePath' | 'keyPath'>): boolean {
    return site.nodePath.length === 0 && site.keyPath[0] === ANIMATOR_KEY;
}

/** A site in a time timeline's `currentTime` (1.53) — its change moves that timeline's playhead, live. @internal */
export function isTimelineCurrentTimeSite(site: Pick<PxBindingSite, 'nodePath' | 'keyPath'>): boolean {
    return isTimelineSettingSite(site) && site.keyPath[1] === TIMELINES_KEY && site.keyPath[3] === CURRENT_TIME_KEY;
}

/** The index (in `animator.timelines`) of the timeline a {@link isTimelineCurrentTimeSite} site is in. @internal */
export function timelineIndexOfSite(site: Pick<PxBindingSite, 'keyPath'>): number | undefined {
    const at = site.keyPath[2];
    return typeof at === 'number' ? at : undefined;
}

/** A site in a keyframe's `value` under `animate` (1.51) — its change rebuilds the player. @public @advanced */
export function isKeyframeSite(site: Pick<PxBindingSite, 'keyPath'>): boolean {
    return site.keyPath[0] === ANIMATE_KEY;
}

/** The predefined variables that change on every frame — a keyframe's formula may not read them (each change would
 *  rebuild the player, 1.51). @internal */
export function isPerFrameVariable(name: string): boolean {
    return name === PxPredefinedVariable.pointer || name === PxPredefinedVariable.pointerOver || name === PxPredefinedVariable.pointerDown
        || name === PxPredefinedVariable.playbackCurrentTime || name === PxPredefinedVariable.playbackCurrentProgress
        || name === PxPredefinedVariable.playbackIterationProgress;
}

/** The `effects.transformBy` part a site stands in (`rotate`, or an item of `translate`) — `undefined` anywhere else. The keys are
 *  read at call time (see `hasOnlyShow`). @internal */
export function transformByPartOf(site: Pick<PxBindingSite, 'keyPath'>): TransformPart | undefined {
    const path = site.keyPath;
    if (path.length < 3 || path[0] !== EFFECTS_KEY || path[1] !== schemaKeys(PxEffectsSchema).transformBy) return undefined;
    return Object.values(TransformPart).find(part => part === path[2]);
}

/** True when a bound `effects.transformBy` part can be written straight to its wrapper: the node's effects are `transformBy`
 *  (and `show`) alone — any other effect (a repeater, a reference) shapes the tree, so a change rebuilds. @internal */
export function isDirectWriteTransformPartSite(site: PxBindingSite, node: { readonly effects?: unknown }): boolean {
    if (transformByPartOf(site) === undefined || typeof node.effects !== 'object' || node.effects === null) return false;
    const keys = Object.keys(node.effects);
    const effects = schemaKeys(PxEffectsSchema);
    return keys.includes(effects.transformBy) && keys.every(key => key === effects.transformBy || key === effects.show);
}

/** The keys a bound part's wrappers are found by (`meta.pxVariableNode`): one per part; the origin is two wrappers, `+` and `-`
 *  (four with a motion-path turn — two of each). @internal */
export function transformPartWrapperKeys(nodeKey: string, part: TransformPart): Array<string> {
    return part === TransformPart.Origin ? [transformPartWrapperKey(nodeKey, part, false), transformPartWrapperKey(nodeKey, part, true)] : [transformPartWrapperKey(nodeKey, part, false)];
}

/** One wrapper's key: the node's key, the part, and for the origin its sign (`invert`: the `-origin` wrapper). @internal */
export function transformPartWrapperKey(nodeKey: string, part: TransformPart, invert: boolean): string {
    return nodeKey + '|' + part + (part === TransformPart.Origin ? (invert ? '-' : '+') : '');
}

/** A `showOneChild` position bound to a variable (`effects.showOneChild.when.position`, 1.44) — the web player reads it live: a change
 *  switches the children's opacity, no rebuild (1.42; {@link PX_SHOW_ONE_CHILD_INDEX_MARK}). The keys are read at call time
 *  (see `hasOnlyShow`). @internal */
export function isShowOneChildPositionSite(site: PxBindingSite): boolean {
    const path = site.keyPath;
    return path.length === 4 && path[0] === EFFECTS_KEY && path[1] === schemaKeys(PxEffectsSchema).showOneChild
        && path[2] === schemaKeys(PxShowOneChildEffectSchema).when && path[3] === schemaKeys(PxShowOneChildWhenSchema).position;
}

/** An effects bucket that holds `show` alone. The key is read at call time: this module loads inside the format's
 *  own import cycle, before the schema exists. */
function hasOnlyShow(effects: unknown): boolean {
    if (typeof effects !== 'object' || effects === null) return false;
    const keys = Object.keys(effects);
    return keys.length === 1 && keys[0] === schemaKeys(PxEffectsSchema).show;
}

/** A stable key for a node path — `""` for the root, `"0/2"` for the root's first child's third child. @internal */
export function nodeKeyOf(nodePath: ReadonlyArray<number>): string {
    return nodePath.join('/');
}

/** The place a site's binding stands — the node and the key path; what `random()` keeps its number for (1.45). @internal */
export function bindingPlaceOf(site: Pick<PxBindingSite, 'nodePath' | 'keyPath'>): string {
    return nodeKeyOf(site.nodePath) + ':' + site.keyPath.join('.');
}

/** Every binding in the document, in tree order. @public @advanced */
export function collectBindingSites(root: PxNode): Array<PxBindingSite> {
    const sites: Array<PxBindingSite> = [];
    const walkValue = (value: unknown, nodePath: ReadonlyArray<number>, keyPath: Array<string | number>): void => {
        if (isBindingText(value)) {
            const parsed = PxVariableBinding.parse(value);
            sites.push({ nodePath, keyPath: [...keyPath], text: value, binding: parsed.binding, error: parsed.error });
            return;
        }
        if (Array.isArray(value)) {
            value.forEach((item, i) => walkValue(item, nodePath, [...keyPath, i]));
            return;
        }
        if (isRecord(value)) {
            for (const key of Object.keys(value)) {
                if (ANIMATED_VALUE_KEYS.has(key)) continue;
                walkValue(value[key], nodePath, [...keyPath, key]);
            }
        }
    };
    // a keyframe's `value` under `animate` (1.51) — its time, easing and the loop stay closed
    const walkKeyframes = (keyframes: unknown, nodePath: ReadonlyArray<number>, keyPath: Array<string | number>): void => {
        if (!Array.isArray(keyframes)) return;
        const valueKey = schemaKeys(PxKeyframeSchema).value;
        keyframes.forEach((kf, i) => {
            if (isRecord(kf) && Object.prototype.hasOwnProperty.call(kf, valueKey)) walkValue(kf[valueKey], nodePath, [...keyPath, i, valueKey]);
        });
    };
    const walkAnimate = (animate: unknown, nodePath: ReadonlyArray<number>): void => {
        if (!isRecord(animate)) return;
        const animation = schemaKeys(PxPropertyAnimationSchema);
        const track = schemaKeys(PxTimelineTrackSchema);
        for (const attr of Object.keys(animate)) {
            // a named animation (a string, a list) holds no keyframes here
            const entry = animate[attr];
            if (!isRecord(entry)) continue;
            walkKeyframes(entry[animation.keyframes], nodePath, [ANIMATE_KEY, attr, animation.keyframes]);
            const tracks = entry[animation.byTimeline];
            if (!Array.isArray(tracks)) continue;
            tracks.forEach((t, i) => {
                if (isRecord(t)) walkKeyframes(t[track.keyframes], nodePath, [ANIMATE_KEY, attr, animation.byTimeline, i, track.keyframes]);
            });
        }
    };
    const walkNode = (node: PxNode, nodePath: Array<number>): void => {
        const record: Record<string, unknown> = node;
        for (const key of Object.keys(record)) {
            if (STRUCTURAL_NODE_KEYS.has(key)) continue;
            walkValue(record[key], nodePath, [key]);
        }
        walkAnimate(record[ANIMATE_KEY], nodePath);
        node.children?.forEach((child, i) => walkNode(child, [...nodePath, i]));
    };
    walkNode(root, []);
    // a clock timeline's playback speed (1.52) and playhead (1.53) — the root's animator
    const animator: unknown = (root as Record<string, unknown>)[ANIMATOR_KEY];
    const timelines = isRecord(animator) ? animator[TIMELINES_KEY] : undefined;
    if (Array.isArray(timelines)) {
        timelines.forEach((timeline, i) => {
            if (!isRecord(timeline) || timeline['type'] === SCROLL_TYPE) return;
            for (const key of PX_TIMELINE_FORMULA_KEYS) walkValue(timeline[key], [], [ANIMATOR_KEY, TIMELINES_KEY, i, key]);
        });
    }
    // a flow's delay (1.54)
    const flows = isRecord(animator) ? animator[FLOWS_KEY] : undefined;
    for (const [i, flow] of (Array.isArray(flows) ? flows : []).entries()) {
        if (isRecord(flow)) for (const key of PX_FLOW_FORMULA_KEYS) walkValue(flow[key], [], [ANIMATOR_KEY, FLOWS_KEY, i, key]);
    }
    return sites;
}

/** The node at a path, in a document (`undefined` when the path leads nowhere). @internal */
export function nodeAtPath(root: PxNode, nodePath: ReadonlyArray<number>): PxNode | undefined {
    let node: PxNode | undefined = root;
    for (const index of nodePath) node = node?.children?.[index];
    return node;
}

/** What {@link resolveVariableBindings} needs to know besides the current values. @internal */
export interface PxResolveBindingsOptions {
    /** The current value of a name. */
    readonly read: PxVariableReader;
    /** The custom property a variable is delivered to as CSS (`'--bg'`), or `undefined` for code delivery (§8). */
    readonly cssPropertyOf?: (name: string) => string | undefined;
    /** The animated default of a variable when that is its current value (§5) — `{ keyframes, … }`. */
    readonly animatedValueOf?: (name: string) => Record<string, unknown> | undefined;
    /** Mark the nodes whose bound values are written straight to their element: an `id` (when absent) and
     *  `meta.pxVariableNode` — so the player finds the rendered element after materialization (§7). The web player's live
     *  mode: a bound `showOneChild` position keeps its text too (1.42, `meta.pxShowOneChildPosition` — read as it changes). */
    readonly markDirectWriteNodes?: boolean;
    /** Told every value a formula gave — `undefined` when it gave none (1.48: the runtime reports that once per place). */
    readonly onValue?: (site: PxBindingSite, value: PxVariableValue | undefined) => void;
}

/**
 * The document with every binding replaced by its current value — a copy that shares every untouched subtree; the
 * original is never mutated. A binding whose value is `undefined` (an unknown name, a formula over a non-number) leaves
 * its place ABSENT: the attribute reads as if it were not written. @internal
 */
export function resolveVariableBindings(doc: PxDocument, sites: ReadonlyArray<PxBindingSite>, options: PxResolveBindingsOptions): PxDocument {
    if (sites.length === 0) return doc;
    const copy = new CopyAlongPaths(doc);
    for (const site of sites) {
        const node = copy.nodeAt(site.nodePath);
        if (!node) continue;
        const name = site.binding && !site.binding.isFormula ? site.binding.names[0] : undefined;

        // an animated default: the whole attribute (or effect setting) becomes that animation
        const animated = name !== undefined ? options.animatedValueOf?.(name) : undefined;
        if (animated && site.keyPath.length === 1) {
            const key = String(site.keyPath[0]);
            const animate = copy.own(isRecord(node[ANIMATE_KEY]) ? node[ANIMATE_KEY] : {});
            animate[key] = animated;
            node[ANIMATE_KEY] = animate;
            const first = firstKeyframeValue(animated);
            if (first === undefined) delete node[key];
            else node[key] = first;
            continue;
        }
        if (animated && site.keyPath[0] === EFFECTS_KEY) {
            copy.setAt(node, site.keyPath, animated);
            continue;
        }
        const value = site.binding?.evaluate(options.read, bindingPlaceOf(site));
        options.onValue?.(site, value);

        // CSS delivery: `fill: var(--bg, value)` in the style, the attribute itself dropped
        const cssProperty = name !== undefined ? options.cssPropertyOf?.(name) : undefined;
        const cssKey = cssDeliverableKey(site.keyPath);
        if (cssProperty !== undefined && cssKey !== undefined) {
            const style = copy.own(isRecord(node[STYLE_KEY]) ? node[STYLE_KEY] : {});
            style[cssKey] = cssVarValue(cssProperty, value);
            node[STYLE_KEY] = style;
            if (site.keyPath[0] !== STYLE_KEY) delete node[cssKey];
            continue;
        }

        if (value === undefined && isTimelineSettingSite(site)) copy.setAt(node, site.keyPath, undefined);
        else if (value === undefined) copy.deleteAt(node, site.keyPath);
        else copy.setAt(node, site.keyPath, value);

        // the web player's live mode: a bound `showOneChild` position keeps its text — read again as it changes (1.42)
        if (options.markDirectWriteNodes && isShowOneChildPositionSite(site)) {
            const meta = copy.own(isRecord(node[META_KEY]) ? node[META_KEY] : {});
            meta[PX_SHOW_ONE_CHILD_POSITION_MARK] = site.text;
            node[META_KEY] = meta;
            continue;
        }
        // a bound `transformBy` part (transform-parts-mix S2): its wrapper is marked by the effect — the part noted on the node
        const part = transformByPartOf(site);
        if (options.markDirectWriteNodes && part !== undefined && isDirectWriteTransformPartSite(site, node)) {
            const meta = copy.own(isRecord(node[META_KEY]) ? node[META_KEY] : {});
            const parts = copy.own(isRecord(meta[PX_TRANSFORM_PART_MARK]) ? meta[PX_TRANSFORM_PART_MARK] : {});
            parts[part] = nodeKeyOf(site.nodePath);
            meta[PX_TRANSFORM_PART_MARK] = parts;
            node[META_KEY] = meta;
            continue;
        }
        if (options.markDirectWriteNodes && isDirectWriteSite(site, node)) {
            if (typeof node[ID_KEY] !== 'string' || !node[ID_KEY]) node[ID_KEY] = 'pxv-' + (nodeKeyOf(site.nodePath).replace(/\//g, '-') || 'root');
            const meta = copy.own(isRecord(node[META_KEY]) ? node[META_KEY] : {});
            meta[PX_VARIABLE_NODE_MARK] = nodeKeyOf(site.nodePath);
            node[META_KEY] = meta;
        }
    }
    return copy.root;
}

/** The node key a site lives at when it can be delivered as CSS: a whole top-level attribute, or a whole `style`
 *  declaration, of a property CSS can carry. @internal */
export function cssDeliverableKey(keyPath: ReadonlyArray<string | number>): string | undefined {
    if (keyPath.length === 1 && PX_CSS_DELIVERABLE_PROPERTIES.has(String(keyPath[0]))) return String(keyPath[0]);
    if (keyPath.length === 2 && keyPath[0] === STYLE_KEY && PX_CSS_DELIVERABLE_PROPERTIES.has(String(keyPath[1]))) return String(keyPath[1]);
    return undefined;
}

/** `var(--bg, #2a7fff)` — the value from code (or the file) as the fallback the page's CSS can override. @internal */
export function cssVarValue(cssProperty: string, fallback: PxVariableValue | undefined): string {
    return fallback === undefined ? 'var(' + cssProperty + ')' : 'var(' + cssProperty + ', ' + String(fallback) + ')';
}

/** The first keyframe's value of an animated value. @internal */
export function firstKeyframeValue(animated: Record<string, unknown>): PxVariableValue | undefined {
    const keyframes = animated['keyframes'];
    if (!Array.isArray(keyframes) || keyframes.length === 0) return undefined;
    const first: unknown = keyframes[0];
    const value = isRecord(first) ? first['value'] : undefined;
    return isVariableValue(value) ? value : undefined;
}

/** True for a value a variable can hold at all (any type). @internal */
export function isVariableValue(value: unknown): value is PxVariableValue {
    return typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean'
        || (Array.isArray(value) && value.every(item => typeof item === 'number'));
}

/** The kind of value a variable of `type` gives a formula: a number, true-or-false, a list of numbers (a vector, a
 *  number list) — every other type's value is text. @public @advanced */
export function formulaResultTypeOf(type: PxVariableType): PxFormulaResultType {
    switch (type) {
        case PxVariableType.number: return PxFormulaResultType.number;
        case PxVariableType.boolean: return PxFormulaResultType.boolean;
        case PxVariableType.vector:
        case PxVariableType.numberList: return PxFormulaResultType.list;
        case PxVariableType.color:
        case PxVariableType.string:
        case PxVariableType.image:
        case PxVariableType.path:
        case PxVariableType.enum: return PxFormulaResultType.string;
    }
}

/** True when `value` fits a variable of `type`. A vector has 2 numbers (3 kept open for a later 3D vector); an enum's own values:
 *  {@link variableTakes}. @public */
export function variableValueFits(type: PxVariableType, value: unknown): boolean {
    switch (type) {
        case PxVariableType.number: return typeof value === 'number' && Number.isFinite(value);
        case PxVariableType.vector: return Array.isArray(value) && (value.length === 2 || value.length === 3) && value.every(isFiniteNumber);
        case PxVariableType.numberList: return Array.isArray(value) && value.every(isFiniteNumber);
        case PxVariableType.boolean: return typeof value === 'boolean';
        case PxVariableType.color:
        case PxVariableType.string:
        case PxVariableType.image:
        case PxVariableType.path:
        case PxVariableType.enum: return typeof value === 'string';
    }
}

/** True when the variable `definition` declares may hold `value` — it fits the type and, for an enum (1.57), is one of its `values`. An
 *  enum that lists none takes any text, as a `string`. @public */
export function variableTakes(definition: Pick<PxVariableDefinition, 'type' | 'values'>, value: unknown): boolean {
    if (!variableValueFits(definition.type, value)) return false;
    return definition.type !== PxVariableType.enum || !definition.values?.length || definition.values.some(v => v === value);
}

/** True when a `defaultValue` (or a variant's value) is animated: `{ keyframes: […] }`. @internal */
export function isAnimatedVariableValue(value: unknown): value is Record<string, unknown> {
    return isRecord(value) && Array.isArray(value['keyframes']);
}

/** True when a declaration's default — plain or animated — fits its type. @internal */
export function variableDefaultFits(definition: PxVariableDefinition): boolean {
    const value = definition.defaultValue;
    if (isAnimatedVariableValue(value)) {
        const keyframes = value['keyframes'];
        return Array.isArray(keyframes) && keyframes.every(kf => isRecord(kf) && variableTakes(definition, kf['value']));
    }
    return variableTakes(definition, value);
}

function isFiniteNumber(value: unknown): boolean {
    return typeof value === 'number' && Number.isFinite(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// ── PREDEFINED VARIABLES ─────────────────────────────────────────────────────────────────────────

/** The variables the player provides (§5): every name starts with `player.`, so none can collide with a declared one
 *  (a declared name has no dot). The pointer's x and y are `player.pointer[0]` / `[1]` (1.48). @public */
export const PxPredefinedVariable = {
    pointer:                  'player.pointer',
    pointerOver:              'player.pointer.over',
    pointerDown:              'player.pointer.down',
    playbackCurrentTime:      'player.timeline.currentTime',
    playbackCurrentProgress:  'player.timeline.currentProgress',
    playbackIterationProgress: 'player.timeline.iterationProgress',
    prefersReducedMotion:     'player.prefers.reducedMotion',
    prefersColorScheme:       'player.prefers.colorScheme',
    /** A number 0 – 1 the player picks once when it starts — what every `random()` starts from (1.45). */
    random:                   PX_RANDOM_BASE_VARIABLE,
    /** Where the centre of the animation's box stands on the page, px from its top-left (1.52) — measured when the player
     *  starts and when the page's layout changes, never per frame. */
    place:                    'player.place',
} as const;
export type PxPredefinedVariable = typeof PxPredefinedVariable[keyof typeof PxPredefinedVariable];

/** The prefix every predefined name starts with. @internal */
export const PX_PREDEFINED_PREFIX = 'player.';

/** One predefined variable: its type and its value before the player first sets it. @internal */
export interface PxPredefinedDefinition {
    readonly name: PxPredefinedVariable;
    readonly type: PxVariableType;
    /** The default — the pointer's is the centre of the `viewBox`. */
    readonly defaultValue: (viewBoxCenter: [number, number]) => PxVariableValue;
}

/** The table of predefined variables. @internal */
export const PX_PREDEFINED_VARIABLES: ReadonlyArray<PxPredefinedDefinition> = [
    { name: PxPredefinedVariable.pointer, type: PxVariableType.vector, defaultValue: c => [c[0], c[1]] },
    { name: PxPredefinedVariable.pointerOver, type: PxVariableType.boolean, defaultValue: () => false },
    { name: PxPredefinedVariable.pointerDown, type: PxVariableType.boolean, defaultValue: () => false },
    { name: PxPredefinedVariable.playbackCurrentTime, type: PxVariableType.number, defaultValue: () => 0 },
    { name: PxPredefinedVariable.playbackCurrentProgress, type: PxVariableType.number, defaultValue: () => 0 },
    { name: PxPredefinedVariable.playbackIterationProgress, type: PxVariableType.number, defaultValue: () => 0 },
    { name: PxPredefinedVariable.prefersReducedMotion, type: PxVariableType.boolean, defaultValue: () => false },
    { name: PxPredefinedVariable.prefersColorScheme, type: PxVariableType.string, defaultValue: () => 'light' },
    { name: PxPredefinedVariable.random, type: PxVariableType.number, defaultValue: () => PX_RANDOM_BASE_DEFAULT },
    { name: PxPredefinedVariable.place, type: PxVariableType.vector, defaultValue: () => [0, 0] },
];

/** `player.random` where no player picks one — an editor's canvas, a baked export (1.45). @internal */
export const PX_RANDOM_BASE_DEFAULT = 0.5;

/** The predefined definition of a name, or `undefined`. @internal */
export function predefinedVariableOf(name: string): PxPredefinedDefinition | undefined {
    return PX_PREDEFINED_VARIABLES.find(p => p.name === name);
}

/** True when a name is one of the player's (`player.…`). @public @advanced */
export function isPredefinedVariableName(name: string): boolean {
    return predefinedVariableOf(name) !== undefined;
}

/** The centre of a document's `viewBox` (`[0, 0]` without one) — the pointer's default. @internal */
export function viewBoxCenterOf(root: PxNode): [number, number] {
    const viewBox = root['viewBox'];
    const parts = typeof viewBox === 'string' ? viewBox.trim().split(/[\s,]+/).map(Number)
        : Array.isArray(viewBox) ? viewBox.map(Number) : [];
    if (parts.length !== 4 || parts.some(n => !Number.isFinite(n))) return [0, 0];
    return [parts[0] + parts[2] / 2, parts[1] + parts[3] / 2];
}

// ── COPY ALONG PATHS ─────────────────────────────────────────────────────────────────────────────

/** Copies only the objects on the paths it writes — every other subtree stays shared with the original. A copy is
 *  made once per object (the set below is local to one resolution, not a cache). */
class CopyAlongPaths {
    readonly root: PxDocument;
    private readonly owned = new Set<object>();

    constructor(doc: PxDocument) {
        this.root = this.own(doc);
    }

    own<T extends object>(obj: T): T {
        if (this.owned.has(obj)) return obj;
        const copy: T = Array.isArray(obj) ? Object.assign([], obj) : { ...obj };
        this.owned.add(copy);
        return copy;
    }

    nodeAt(nodePath: ReadonlyArray<number>): Record<string, unknown> | undefined {
        let node: Record<string, unknown> = this.root;
        for (const index of nodePath) {
            const children = node[CHILDREN_KEY];
            if (!Array.isArray(children)) return undefined;
            const ownedChildren: Array<unknown> = this.own(children);
            node[CHILDREN_KEY] = ownedChildren;
            const child: unknown = ownedChildren[index];
            if (!isRecord(child)) return undefined;
            const ownedChild = this.own(child);
            ownedChildren[index] = ownedChild;
            node = ownedChild;
        }
        return node;
    }

    setAt(node: Record<string, unknown>, keyPath: ReadonlyArray<string | number>, value: unknown): void {
        const parent = this.parentOf(node, keyPath);
        if (parent) writeKey(parent, keyPath[keyPath.length - 1], value);
    }

    /** Removes the value. An ITEM is not removed from its list (that would shift the others): the whole top-level
     *  attribute goes, so the place reads as if it were not written. */
    deleteAt(node: Record<string, unknown>, keyPath: ReadonlyArray<string | number>): void {
        if (keyPath.some(k => typeof k === 'number')) {
            delete node[String(keyPath[0])];
            return;
        }
        const parent = this.parentOf(node, keyPath);
        if (parent && !Array.isArray(parent)) delete parent[String(keyPath[keyPath.length - 1])];
    }

    private parentOf(node: Record<string, unknown>, keyPath: ReadonlyArray<string | number>): Record<string, unknown> | Array<unknown> | undefined {
        let cur: Record<string, unknown> | Array<unknown> = node;
        for (let i = 0; i < keyPath.length - 1; i++) {
            const key = keyPath[i];
            const next: unknown = Array.isArray(cur) ? cur[Number(key)] : cur[String(key)];
            if (!(isRecord(next) || Array.isArray(next))) return undefined;
            const owned: Record<string, unknown> | Array<unknown> = this.own(next);
            writeKey(cur, key, owned);
            cur = owned;
        }
        return cur;
    }
}

function writeKey(target: Record<string, unknown> | Array<unknown>, key: string | number, value: unknown): void {
    if (Array.isArray(target)) target[Number(key)] = value;
    else target[String(key)] = value;
}

