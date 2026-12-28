/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// `when.condition` (1.33, D5) in the core: the entries with no triggers the engines watch, how a unit gets its share, and
// when a condition holds.

import { describe, expect, it } from 'vitest';
import type { PxActions, PxDocument } from '../format/PxAnimatorTypes';
import { flatActionsOf, conditionEntryOf, flatConditionsOf, flowStepKey as k, getAnimatorConfig } from '../format/PxAnimatorConstants';
import { isConditionTrue } from '../variables/PxFormula';
import { planUnits, unitConfigOf } from './PxUnits';

const ENTRIES: PxActions = [
    { name: 'flow.start', triggers: [{ event: 'load' }] },
    { name: 'flow.goTo', with: { flow: 'f', step: 'done', transition: { starts: 'whenPreviousStepEnds' } }, when: { flowStep: { flow: 'f', step: 'loading' }, condition: '=progress >= 1' } },
    { name: 'flow.goTo', with: { flow: 'f', step: 'done' }, triggers: [{ event: 'click' }], when: { condition: '=unlocked' } },
    { name: 'flow.next', with: { flow: 'f' } },
];

describe('condition rules (1.33)', () => {
    it('only an entry with no triggers and a condition is watched; it goes back to the same entry', () => {
        const actions = flatConditionsOf(ENTRIES);
        expect(actions).toEqual([{ name: 'flow.goTo', flowStep: k('f', 'done'), flow: 'f', from: k('f', 'loading'), transition: { starts: 'whenPreviousStepEnds' }, condition: '=progress >= 1' }]);
        expect(conditionEntryOf(actions[0])).toEqual({ ...ENTRIES[1], triggers: [] });
        // the one with a trigger is a flat action, its condition on it
        expect(flatActionsOf(ENTRIES).map(r => r.condition)).toEqual([undefined, '=unlocked']);
    });

    it('a unit gets the watched entries of its own steps', () => {
        const doc: PxDocument = {
            type: 'svg',
            animator: {
                timelines: [{ name: 't', outTime: 3000, segments: [{ name: 'idle', inTime: 0, outTime: 1000 }, { name: 'loading', inTime: 1000, outTime: 2000 },
                    { name: 'done', inTime: 2000, outTime: 3000 }] }],
                flows: [{ name: 'f', streams: [{ name: 'Stream1', steps: [{ name: 'idle', timeline: 't', segment: 'idle' }, { name: 'loading', timeline: 't', segment: 'loading' },
                    { name: 'done', timeline: 't', segment: 'done' }] }] }],
                actions: ENTRIES,
            },
        };
        const plan = planUnits(doc);
        const unit = plan?.units[0];
        expect(plan && unit ? getAnimatorConfig(unitConfigOf(doc, unit, plan))?.flatConditions : undefined)
            .toEqual([{ name: 'flow.goTo', flowStep: k('f', 'done'), flow: 'f', from: k('f', 'loading'), transition: { starts: 'whenPreviousStepEnds' }, condition: '=progress >= 1' }]);
    });

    it('a condition holds only when it gives true', () => {
        const read = (name: string): number | boolean | undefined => name === 'progress' ? 1 : name === 'unlocked' ? true : name === 'count' ? 3 : undefined;
        expect(isConditionTrue('=unlocked', read)).toBe(true);
        expect(isConditionTrue('=progress >= 1', read)).toBe(true);
        expect(isConditionTrue('=progress < 1', read)).toBe(false);
        expect(isConditionTrue('=count', read)).toBe(false);      // a number is not true
        expect(isConditionTrue('=missing', read)).toBe(false);
        expect(isConditionTrue('=1 >', read)).toBe(false);         // does not parse
    });
});
