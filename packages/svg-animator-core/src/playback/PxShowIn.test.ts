/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// `effects.show` (1.31; `showIn` until 1.33) — the rule, the steps current now, and the lowering that keeps it.

import { describe, expect, it } from 'vitest';
import type { PxDocument, PxNode } from '../format/PxAnimatorTypes';
import { materializeNodeEffects } from '../effects/PlayerEffectsUtil';
import { flowStepKey as k, materialKey, PX_DEFAULT_TIMELINE } from '../format/PxAnimatorConstants';
import { isShownIn, showInTargetsOf, showNowOf, showOneOfTargetsOf, shownOptionOf } from './PxShowIn';
import { planUnits } from './PxUnits';

const step = (flow: string, name: string) => ({ flow, step: name });

const DOC: PxDocument = {
    type: 'svg',
    animator: {
        // 1.47: both flows play — a story of the two, chosen
        playByDefault: { story: 'both' },
        stories: [{ name: 'both', flows: ['story', 'lamp'] }],
        timelines: [{ name: 'main', outTime: 2000, segments: [{ name: 'a', inTime: 0, outTime: 1000 }, { name: 'b', inTime: 1000, outTime: 2000 }] },
            { name: 'l', outTime: 2000, segments: [{ name: 'off', inTime: 0, outTime: 1000 }, { name: 'on', inTime: 1000, outTime: 2000 }] }],
        flows: [
            { name: 'story', initialStep: 'b', steps: [{ name: 'a', timeline: 'main', segment: 'a' }, { name: 'b', timeline: 'main', segment: 'b' }] },
            { name: 'lamp', steps: [{ name: 'off', timeline: 'l', segment: 'off' }, { name: 'on', timeline: 'l', segment: 'on' }] },
        ],
        bindings: [{ element: '#pre', animateWith: [], show: { when: { flowSteps: [step('lamp', 'on')] } } }],
    },
    children: [
        { type: 'g', id: 'g1', effects: { show: { when: { flowSteps: [step('story', 'a')] } } }, children: [
            { type: 'rect', id: 'r1', effects: { show: { when: { flowSteps: [step('story', 'b'), step('lamp', 'on')] } } } },
            { type: 'rect', id: 'r2', effects: { show: { when: { timelineSegments: [{ timeline: 'l', segment: 'on' }, { timeline: 'main' }] } } } },
        ] },
        { type: 'rect', effects: { show: { when: { flowSteps: [step('story', 'a')] } } } },   // no id: the lowering gives it one
    ],
};

describe('effects.show (1.31; `showIn` until 1.33; pointers 1.35) — the rule', () => {
    it('shown while any pointer holds — a listed step current, listed material playing; none listed — always', () => {
        const now = { steps: new Set([k('story', 'b'), k('lamp', 'on')]), materials: new Set([materialKey('l', 'on')]) };
        expect(isShownIn({ flowSteps: [k('story', 'a'), k('lamp', 'on')], materials: [] }, now)).toBe(true);
        expect(isShownIn({ flowSteps: [k('story', 'a')], materials: [] }, now)).toBe(false);
        expect(isShownIn({ flowSteps: [], materials: [materialKey('l', 'on')] }, now)).toBe(true);
        expect(isShownIn({ flowSteps: [], materials: [materialKey('l', 'off')] }, now)).toBe(false);
        expect(isShownIn({ flowSteps: [], materials: [] }, { steps: new Set(), materials: new Set() })).toBe(true);
    });

    it('what holds now: the steps on screen, and the material they play — the timeline, and the segment', () => {
        const plan = planUnits(DOC);
        if (!plan) throw new Error('no plan');
        const now = showNowOf(plan, [[k('story', 'b')], [k('lamp', 'on')]]);
        expect([...now.steps].sort()).toEqual([k('lamp', 'on'), k('story', 'b')]);
        expect([...now.materials].sort()).toEqual([materialKey('l'), materialKey('l', 'on'), materialKey('main'), materialKey('main', 'b')].sort());
        // a flow that does not play is at no step
        expect([...showNowOf(plan, [[], []]).steps]).toEqual([]);
    });

    it('the timeline with no name: a step and a pointer leave it out — its segment plays as `{ segment }` (1.36)', () => {
        const plan = planUnits({
            type: 'svg', viewBox: '0 0 10 10',
            animator: {
                timelines: [{ outTime: 1000, segments: [{ name: 'in', inTime: 0, outTime: 400 }, { name: 'rest', inTime: 400, outTime: 1000 }] }],
                flows: [{ name: 'card', steps: [{ name: 'a', segment: 'in' }, { name: 'b', segment: 'rest' }] }],
            },
            children: [],
        });
        if (!plan) throw new Error('no plan');
        const now = showNowOf(plan, [[k('card', 'a')]]);
        expect([...now.materials].sort()).toEqual([materialKey(PX_DEFAULT_TIMELINE), materialKey(PX_DEFAULT_TIMELINE, 'in')].sort());
        expect(isShownIn({ flowSteps: [], materials: [materialKey(PX_DEFAULT_TIMELINE, 'in')] }, now)).toBe(true);
        expect(isShownIn({ flowSteps: [], materials: [materialKey(PX_DEFAULT_TIMELINE, 'rest')] }, now)).toBe(false);
    });

    it('the elements that say it: the tree\'s nodes with an id, then the bindings (bare ids)', () => {
        expect(showInTargetsOf(DOC).map(t => t.id + ':' + [...t.flowSteps, ...t.materials].join('+'))).toEqual([
            'g1:' + k('story', 'a'), 'r1:' + k('story', 'b') + '+' + k('lamp', 'on'), 'r2:' + materialKey('l', 'on') + '+' + materialKey('main'), 'pre:' + k('lamp', 'on')]);
    });

    it('the lowering keeps it on the node — the one effect it keeps — and gives a node with no id one', () => {
        const out = materializeNodeEffects(DOC).root;
        const kids = (out.children ?? []) as Array<PxNode>;
        expect(kids[0].effects).toEqual({ show: { when: { flowSteps: [step('story', 'a')] } } });
        expect(kids[0].id).toBe('g1');
        expect(typeof kids[1].id).toBe('string');
        expect(kids[1].effects).toEqual({ show: { when: { flowSteps: [step('story', 'a')] } } });
        expect(showInTargetsOf(out as PxDocument).length).toBe(5);
    });
});

describe('effects.showOneChild (1.32; `showOneOf` until 1.33) — the rule and the lowering', () => {
    // 1.42: out of range clamps to the top / the bottom one (none until then); 1.44: counted from the LAST child, from 1
    it('a position counts from the last child (the top of a layer list), from 1, rounded down; out of range — the top or the bottom one; absent or no options — none', () => {
        expect(shownOptionOf(1, 3)).toBe(2);
        expect(shownOptionOf(2.9, 3)).toBe(1);
        expect(shownOptionOf(3, 3)).toBe(0);
        expect(shownOptionOf(5, 3)).toBe(0);
        expect(shownOptionOf(-1, 3)).toBe(2);
        expect(shownOptionOf(undefined, 3)).toBeUndefined();
        expect(shownOptionOf(1, 0)).toBeUndefined();
    });

    it('the lowering keeps it on the group with its children as options — each child given an id', () => {
        const doc: PxDocument = { type: 'svg', children: [
            { type: 'g', id: 'g', effects: { showOneChild: { when: { position: 1 } } }, children: [{ type: 'rect', id: 'a' }, { type: 'rect' }] },
        ] };
        const out = materializeNodeEffects(doc).root;
        const g = (out.children ?? [])[0];
        const options = g.effects?.showOneChild?.options ?? [];
        expect(g.effects?.showOneChild?.when?.position).toBe(1);
        expect(options[0]).toEqual({ element: '#a' });
        expect(options[1].element).toBe('#' + String((g.children ?? [])[1].id));
        expect(showOneOfTargetsOf(out as PxDocument)).toEqual([{ which: 1, options: ['a', String((g.children ?? [])[1].id)] }]);
    });

    // 1.42: a keyframed position — a sprite — is each child's own opacity, switching at the keys; nothing left for a script to switch
    it('a keyframed position: each child gets step `opacity` and `pointerEvents` keyframes and its starting values; the effect goes', () => {
        const group: PxNode = {
            type: 'g', id: 'faces',
            // positions 3 (the first child — the bottom one), 1 (the last — the top), then out of range: the top one again
            effects: { showOneChild: { when: { position: { keyframes: [{ time: 0, value: 3 }, { time: 100, value: 1 }, { time: 200, value: -2 }] } } } },
            children: [{ type: 'rect', id: 'a', width: 1, height: 1 }, { type: 'rect', id: 'b', width: 1, height: 1 }, { type: 'rect', id: 'c', width: 1, height: 1 }],
        };
        const doc: PxDocument = { type: 'svg', viewBox: '0 0 10 10', animator: { timelines: [{ outTime: 300 }] }, children: [group] };
        const out = materializeNodeEffects(doc).root;
        expect(showOneOfTargetsOf(out as PxDocument)).toEqual([]);
        const kids = out.children?.[0]?.children ?? [];
        const opacityOf = (kid: PxNode | undefined): unknown => {
            const anim = kid?.animate;
            const own = anim && typeof anim === 'object' && !Array.isArray(anim) ? anim.opacity : undefined;
            return own && typeof own === 'object' && 'keyframes' in own ? own.keyframes?.map(kf => [kf.time, kf.value]) : undefined;
        };
        // the last key (-2) is out of range: the top child — the last
        expect(kids.map(opacityOf)).toEqual([[[0, 1], [100, 0], [200, 0]], [[0, 0], [100, 0], [200, 0]], [[0, 0], [100, 1], [200, 1]]]);
        expect(kids.map(kid => [kid.opacity, kid.pointerEvents])).toEqual([[1, 'auto'], [0, 'none'], [0, 'none']]);
        const first = kids[0]?.animate;
        const step = first && typeof first === 'object' && !Array.isArray(first) ? first.opacity : undefined;
        expect(step && typeof step === 'object' && 'keyframes' in step ? step.keyframes?.[0]?.easing : undefined).toEqual({ type: 'step' });
    });
});

