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
// | `showNowOf` | what holds now: the steps whose parts play (two in a change's window), the material those parts play |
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
import { PxStepPart, type PxUnit, type PxUnitPlan } from './PxUnits';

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

/** One group that shows one of its children: `which` — its `when.index`: a number, or (a pre-rendered binding) binding text; `options` —
 *  the children's bare ids, in order; none (a binding that lists none) — the children of `group` as rendered. @internal */
export interface PxShowOneOfTarget {
    readonly which: number | string | undefined;
    readonly options?: ReadonlyArray<string>;
    /** The group's bare id — a pre-rendered binding's element. */
    readonly group?: string;
}

const bareId = (ref: string): string => ref.startsWith('#') ? ref.slice(1) : ref;

/** Every group of `doc` that says `effects.showOneChild` with its options listed (the lowering lists them), then the bindings. @internal */
export function showOneOfTargetsOf(doc: PxDocument): Array<PxShowOneOfTarget> {
    const out: Array<PxShowOneOfTarget> = [];
    const walk = (node: PxNode): void => {
        const fx = node.effects?.showOneChild;
        if (fx?.options) out.push({ which: fx.when?.index, options: fx.options.map(o => bareId(o.element)) });
        if (Array.isArray(node.children)) node.children.forEach(walk);
    };
    walk(doc);
    for (const binding of getBindings(doc) ?? []) {
        const fx = binding.showOneChild;
        if (fx) out.push(fx.options ? { which: fx.when?.index, options: fx.options.map(o => bareId(o.element)) } : { which: fx.when?.index, group: bareId(binding.element) });
    }
    return out;
}

/** The option shown: `which` rounded down, if it is a position among `count`; none otherwise (no default here — an absent
 *  `which` was read as `0` by then). @internal */
export function shownOptionOf(which: number | undefined, count: number): number | undefined {
    if (which === undefined || !Number.isFinite(which)) return undefined;
    const at = Math.floor(which);
    return at >= 0 && at < count ? at : undefined;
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

/** What holds now (1.35) — every playing unit's parts: their steps, and the material they play (the timeline, and the
 *  segment of the part when it is one). `parts`: per unit of `plan`, by index. @internal */
export function showNowOf(plan: PxUnitPlan, parts: ReadonlyArray<ReadonlyArray<{ readonly step: string; readonly part: PxStepPart }>>): PxShowNow {
    const steps = new Set<string>();
    const materials = new Set<string>();
    plan.units.forEach((unit, i) => {
        for (const { step: key, part } of parts[i] ?? []) {
            const step = unit.steps.find(s => s.id === key);
            if (!step) continue;
            if (!step.implied) steps.add(key);
            const at = part === PxStepPart.inTransition ? step.inTransition?.timeline : part === PxStepPart.outTransition ? step.outTransition?.timeline : step.timeline;
            const timeline = at !== undefined ? plan.timelines[at] : undefined;
            if (!timeline) continue;
            // the timeline with no name: a pointer leaves its timeline out (1.36 — `default` until then)
            const name = timeline.isDefault ? PX_DEFAULT_TIMELINE : timeline.name;
            materials.add(materialKey(name));
            const segment = part === PxStepPart.inTransition ? step.inTransition?.segment.name
                : part === PxStepPart.outTransition ? step.outTransition?.segment.name : step.step.segment;
            if (segment !== undefined) materials.add(materialKey(name, segment));
        }
    });
    return { steps, materials };
}
