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
import { planUnits, PxStepPart } from './PxUnits';

const step = (flow: string, name: string) => ({ flow, step: name });

const DOC: PxDocument = {
    type: 'svg',
    animator: {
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

    it('what holds now: the steps whose parts play, and the material they play — the timeline, and the segment of the part', () => {
        const plan = planUnits(DOC);
        if (!plan) throw new Error('no plan');
        const now = showNowOf(plan, [[{ step: k('story', 'b'), part: PxStepPart.main }], [{ step: k('lamp', 'on'), part: PxStepPart.main }]]);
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
        const now = showNowOf(plan, [[{ step: k('card', 'a'), part: PxStepPart.main }]]);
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
    it('a position, rounded down; out of range or absent — none (an absent `when.index` is read as 0 before)', () => {
        expect(shownOptionOf(1, 3)).toBe(1);
        expect(shownOptionOf(2.9, 3)).toBe(2);
        expect(shownOptionOf(3, 3)).toBeUndefined();
        expect(shownOptionOf(-1, 3)).toBeUndefined();
        expect(shownOptionOf(undefined, 3)).toBeUndefined();
    });

    it('the lowering keeps it on the group with its children as options — each child given an id', () => {
        const doc: PxDocument = { type: 'svg', children: [
            { type: 'g', id: 'g', effects: { showOneChild: { when: { index: 1 } } }, children: [{ type: 'rect', id: 'a' }, { type: 'rect' }] },
        ] };
        const out = materializeNodeEffects(doc).root;
        const g = (out.children ?? [])[0];
        const options = g.effects?.showOneChild?.options ?? [];
        expect(g.effects?.showOneChild?.when?.index).toBe(1);
        expect(options[0]).toEqual({ element: '#a' });
        expect(options[1].element).toBe('#' + String((g.children ?? [])[1].id));
        expect(showOneOfTargetsOf(out as PxDocument)).toEqual([{ which: 1, options: ['a', String((g.children ?? [])[1].id)] }]);
    });
});
