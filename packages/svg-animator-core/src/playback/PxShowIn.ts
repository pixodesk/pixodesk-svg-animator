// @px-area control
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// ============================================================================
// SHOW (1.33; `showIn` 1.31; pointers 1.35) — `effects.show: { when: { flowSteps, timelineSegments } }`: an element shown
// only while one of its pointers holds; hidden (`display: none`) otherwise, at once. One plain rule for every platform (the
// names here keep the 1.31 word — they are the player's own):
//
// | piece | what it does |
// |---|---|
// | `showInTargetsOf` | the elements that say it: the tree's nodes (the lowering keeps the effect), a pre-rendered file's bindings |
// | `showNowOf` | what holds now: the steps on screen (two in a change's window), the material they play |
// | `isShownIn` | shown while ANY pointer holds — a step current, a segment or a timeline playing; none listed: shown always |
// | `flowNameOfUnit` | what a unit is called — its flow's name, or the name of the timeline that plays by itself |
//
// A step or a segment the file lacks never holds (`validateDocument` warns). A flow that does not play is at no step.
//
// `showOneChild` (1.33; `showOneOf` 1.32) lives here too — a group shows one of its children (`showOneOfTargetsOf`,
// `shownOptionOf`). The two HIDE THE SAME WAY (`display: none` on the element itself); change both together.
// ============================================================================

import type { PxDocument, PxNode, PxShowEffect } from '../format/PxAnimatorTypes';
import { flowStepKeysOf, getBindings, materialKey, PX_DEFAULT_TIMELINE } from '../format/PxAnimatorConstants';
import type { PxUnit, PxUnitPlan } from './PxUnits';
import { PX_SHOW_ONE_CHILD_POSITION_MARK } from '../variables/PxVariableBindings';

/** One element shown only while some pointers hold — its id (bare, as rendered), the steps (KEYS) and the material
 *  (`materialKey`s). @internal */
export interface PxShowInTarget {
    readonly id: string;
    readonly flowSteps: ReadonlyArray<string>;
    readonly materials: ReadonlyArray<string>;
}

/** What holds now for `show` (1.35): the steps current or playing (KEYS), the material playing (`materialKey`s). @internal */
export interface PxShowNow {
    readonly steps: ReadonlySet<string>;
    readonly materials: ReadonlySet<string>;
}

/** The material keys of `show.when.timelineSegments` — what is not a pointer is left out. */
function materialsOf(show: PxShowEffect): Array<string> {
    const out: Array<string> = [];
    for (const ref of show.when.timelineSegments ?? []) {
        // no timeline (1.36): the one with no name — its name is none (`PX_DEFAULT_TIMELINE`) in the keys too
        if (ref) out.push(materialKey(typeof ref.timeline === 'string' ? ref.timeline : PX_DEFAULT_TIMELINE, typeof ref.segment === 'string' ? ref.segment : undefined));
    }
    return out;
}

/** A target of `show`. */
const targetOf = (id: string, show: PxShowEffect): PxShowInTarget => ({ id, flowSteps: flowStepKeysOf(show.when.flowSteps), materials: materialsOf(show) });

/** Every element of `doc` that says `effects.show`: the tree's nodes with an id, then the bindings (a pre-rendered file
 *  has no nodes). @internal */
export function showInTargetsOf(doc: PxDocument): Array<PxShowInTarget> {
    const out: Array<PxShowInTarget> = [];
    const walk = (node: PxNode): void => {
        const show = node.effects?.show;
        if (show && typeof node.id === 'string') out.push(targetOf(node.id, show));
        if (Array.isArray(node.children)) node.children.forEach(walk);
    };
    walk(doc);
    for (const binding of getBindings(doc) ?? []) {
        if (!binding.show) continue;
        const id = binding.element.startsWith('#') ? binding.element.slice(1) : binding.element;
        out.push(targetOf(id, binding.show));
    }
    return out;
}

/** One group that shows one of its children: `which` — its `when.index`: a number, or binding text (a pre-rendered binding;
 *  the web player's live mode, 1.42); `options` —
 *  the children's bare ids, in order; none (a binding that lists none) — the children of `group` as rendered. @internal */
export interface PxShowOneOfTarget {
    readonly which: number | string | undefined;
    readonly options?: ReadonlyArray<string>;
    /** The group's bare id — a pre-rendered binding's element. */
    readonly group?: string;
}

const bareId = (ref: string): string => ref.startsWith('#') ? ref.slice(1) : ref;

/** The binding text of a bound index the web player's live mode kept on the group (1.42) — read again as variables change. */
function boundIndexTextOf(node: PxNode): string | undefined {
    const meta = node.meta;
    const text: unknown = typeof meta === 'object' && meta !== null ? Reflect.get(meta, PX_SHOW_ONE_CHILD_POSITION_MARK) : undefined;
    return typeof text === 'string' ? text : undefined;
}

/** Every group of `doc` that says `effects.showOneChild` with its options listed (the lowering lists them), then the bindings. @internal */
export function showOneOfTargetsOf(doc: PxDocument): Array<PxShowOneOfTarget> {
    const out: Array<PxShowOneOfTarget> = [];
    const walk = (node: PxNode): void => {
        const fx = node.effects?.showOneChild;
        // a keyframed index (1.42) is the children's own opacity animation by now — nothing to switch here
        const which = fx?.when?.position;
        if (fx?.options && typeof which !== 'object') out.push({ which: boundIndexTextOf(node) ?? which, options: fx.options.map(o => bareId(o.element)) });
        if (Array.isArray(node.children)) node.children.forEach(walk);
    };
    walk(doc);
    for (const binding of getBindings(doc) ?? []) {
        const fx = binding.showOneChild;
        const which = fx?.when?.position;
        if (fx && typeof which !== 'object') out.push(fx.options ? { which, options: fx.options.map(o => bareId(o.element)) } : { which, group: bareId(binding.element) });
    }
    return out;
}

/** The option shown for `position` (1.44): `1` the LAST of `count` (the one drawn on top), `2` the one before it, … — rounded
 *  down, clamped to the top and the bottom one (1.42); returned as an index into the options (0 the first). None: no options,
 *  or no number (an absent `position` was read as `1` by then). @internal */
export function shownOptionOf(position: number | undefined, count: number): number | undefined {
    if (position === undefined || !Number.isFinite(position) || count <= 0) return undefined;
    return count - Math.min(count, Math.max(1, Math.floor(position)));
}

/** The rule: shown while any pointer holds — a listed step current, listed material playing; none listed — always. @internal */
export function isShownIn(target: Pick<PxShowInTarget, 'flowSteps' | 'materials'>, now: PxShowNow): boolean {
    if (!target.flowSteps.length && !target.materials.length) return true;
    return target.flowSteps.some(key => now.steps.has(key)) || target.materials.some(key => now.materials.has(key));
}

/** What a unit is called — its flow's name, or the name of the timeline that plays by itself. @internal */
export function flowNameOfUnit(plan: PxUnitPlan, unit: PxUnit): string {
    return unit.flow ?? plan.timelines[unit.steps[0].timeline].name;
}

/** What holds now (1.35) — every playing unit's steps on screen, and the material they play (the timeline, and the
 *  segment when it is one). `playing`: per unit of `plan`, by index, the steps' keys. @internal */
export function showNowOf(plan: PxUnitPlan, playing: ReadonlyArray<ReadonlyArray<string>>): PxShowNow {
    const steps = new Set<string>();
    const materials = new Set<string>();
    plan.units.forEach((unit, i) => {
        for (const key of playing[i] ?? []) {
            const step = unit.steps.find(s => s.id === key);
            if (!step) continue;
            if (!step.implied) steps.add(key);
            const timeline = plan.timelines[step.timeline];
            if (!timeline) continue;
            // the timeline with no name: a pointer leaves its timeline out (1.36 — `default` until then); the file's only
            // timeline (1.40) — left out, or by its name
            const names = timeline.isDefault && timeline.id !== undefined ? [PX_DEFAULT_TIMELINE, timeline.id] : [timeline.isDefault ? PX_DEFAULT_TIMELINE : timeline.name];
            for (const name of names) {
                materials.add(materialKey(name));
                if (step.step.segment !== undefined) materials.add(materialKey(name, step.step.segment));
            }
        }
    });
    return { steps, materials };
}
