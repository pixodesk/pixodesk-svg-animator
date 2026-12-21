/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// Every action is accountable (2026-12-21): each has an owner (`actionOwnerOf`), and every entry of a file goes somewhere —
// a unit, the player, or `unheard` with its reason (`routeRules`). Until then "anything else" went to the first unit, where an
// entry at a later flow's step was never heard.

import { describe, expect, it } from 'vitest';
import type { PxActionName, PxActionRule, PxDocument } from '../format/PxAnimatorTypes';
import { PX_ACTION_NAMES, PxActionOwner, actionOwnerOf, actionRulesOf, flowStepKey, isFlowAction, isPlaybackAction } from '../format/PxAnimatorConstants';
import { planUnits, PxUnheardReason, routeRules, type PxUnitPlan } from './PxUnits';

/** The fish and the sea: the flow `fish` on `tf` (`stay`, `right`), the flow `sea` on `tw`, a story of `order`; `tx` plays
 *  no flow. */
function story(order: ReadonlyArray<string>, actions: NonNullable<NonNullable<PxDocument['animator']>['actions']>): PxDocument {
    return {
        type: 'svg', viewBox: '0 0 10 10',
        animator: {
            timelines: [
                { name: 'tf', outTime: 2000, segments: [{ name: 'stay', inTime: 0, outTime: 1000 }, { name: 'right', inTime: 1000, outTime: 2000 }] },
                { name: 'tw', outTime: 1000 },
                { name: 'tx', outTime: 1000 },
            ],
            flows: [
                { name: 'fish', steps: [{ name: 'stay', timeline: 'tf', segment: 'stay' }, { name: 'right', timeline: 'tf', segment: 'right' }] },
                { name: 'sea', steps: [{ name: 'waves', timeline: 'tw' }] },
            ],
            playByDefault: { story: 'all' },
            stories: [{ name: 'all', flows: [...order] }],
            actions,
        },
    };
}

const planOf = (doc: PxDocument): PxUnitPlan => {
    const plan = planUnits(doc);
    if (!plan) throw new Error('no plan');
    return plan;
};

const RIGHT = flowStepKey('fish', 'right');

/** One entry of `name` heard on a click while the fish is at `right` — a playback one on `timeline`. */
function entryAtRight(name: PxActionName, timeline: string): NonNullable<NonNullable<PxDocument['animator']>['actions']>[number] {
    const when = { flowStep: { flow: 'fish', step: 'right' } };
    const triggers = [{ event: 'click' as const }];
    if (isPlaybackAction(name)) return { name, with: { timeline }, triggers, when };
    if (isFlowAction(name)) return name === 'flow.goTo' ? { name, with: { flow: 'fish', step: 'stay' }, triggers, when } : { name, with: { flow: 'fish' }, triggers, when };
    if (name === 'timeline.playSegment') return { name, with: { timeline: 'tx', segment: 'nope' }, triggers, when };
    return { name, with: { variable: 'fish', value: 'stay' }, triggers, when };
}

describe('every action has an owner', () => {
    it('each of the action names: a timeline\'s, a flow\'s or the player\'s', () => {
        const owners = PX_ACTION_NAMES.map(name => [name, actionOwnerOf(name)]);
        expect(owners).toEqual([
            ['timeline.start', PxActionOwner.timeline], ['timeline.play', PxActionOwner.timeline], ['timeline.stop', PxActionOwner.timeline],
            ['timeline.pause', PxActionOwner.timeline], ['timeline.resume', PxActionOwner.timeline],
            ['timeline.playSegment', PxActionOwner.player],
            ['flow.goTo', PxActionOwner.flow], ['flow.next', PxActionOwner.flow], ['flow.previous', PxActionOwner.flow],
            ['flow.nextOrEntry', PxActionOwner.flow], ['flow.previousOrLast', PxActionOwner.flow],
            ['variable.set', PxActionOwner.player],
        ]);
    });
});

describe('every entry goes somewhere — whatever the story\'s order', () => {
    for (const order of [['fish', 'sea'], ['sea', 'fish']]) {
        const fishAt = order.indexOf('fish'), seaAt = order.indexOf('sea');

        // G2: an entry at the fish's `right` is heard by its owner — the player's by the player, a flow's by the fish, a playback
        // one by the unit that plays its timeline; its step limit kept (read from every flow)
        for (const name of PX_ACTION_NAMES) {
            for (const timeline of isPlaybackAction(name) ? ['tf', 'tw'] : ['']) {
                it(`${name}${timeline ? ' on ' + timeline : ''} at the fish's right — story ${order.join(', ')}`, () => {
                    const doc = story(order, [entryAtRight(name, timeline)]);
                    const routed = routeRules(actionRulesOf(doc.animator?.actions), planOf(doc));
                    expect(routed.unheard).toEqual([]);
                    const heardBy = routed.byUnit.map((rules, i) => rules.length ? i : -1).filter(i => i >= 0);
                    const all: Array<PxActionRule> = [...routed.byUnit.flat(), ...routed.player];
                    expect(all.every(r => r.from === RIGHT)).toBe(true);
                    switch (actionOwnerOf(name)) {
                        case PxActionOwner.player: expect([heardBy, routed.player.length]).toEqual([[], 1]); break;
                        case PxActionOwner.flow: expect([heardBy, routed.player.length]).toEqual([[fishAt], 0]); break;
                        case PxActionOwner.timeline: expect([heardBy, routed.player.length]).toEqual([[timeline === 'tf' ? fishAt : seaAt], 0]); break;
                    }
                });
            }
        }
    }

    // G3: nothing goes missing — every entry is a unit's, the player's, or unheard with its reason
    it('every entry is accounted for; the unheard say why', () => {
        const doc = story(['sea', 'fish'], [
            { name: 'timeline.start', triggers: [{ event: 'load' }] },
            { name: 'timeline.pause', with: { timeline: 'tx' }, triggers: [{ event: 'click' }] },
            { name: 'flow.next', with: { flow: 'nope' }, triggers: [{ event: 'click' }] },
            { name: 'flow.goTo', with: { flow: 'fish', step: 'nope' }, triggers: [{ event: 'click' }] },
            { name: 'variable.set', with: { variable: 'fish', value: 'right' }, triggers: [{ event: 'click' }] },
        ]);
        const rules = actionRulesOf(doc.animator?.actions);
        const routed = routeRules(rules, planOf(doc));
        const heard = new Set<PxActionRule>([...routed.player, ...routed.unheard.map(u => u.rule)]);
        for (const r of rules) if (routed.byUnit.some(list => list.some(u => u.action === r.action && u.event === r.event && u.from === r.from))) heard.add(r);
        expect(rules.filter(r => !heard.has(r))).toEqual([]);
        expect(routed.unheard.map(u => [u.rule.action, u.reason])).toEqual([
            ['timeline.pause', PxUnheardReason.timelineNotPlaying],
            ['flow.next', PxUnheardReason.flowNotPlaying],
            ['flow.goTo', PxUnheardReason.flowNotPlaying],
        ]);
        // `timeline.start` with no timeline: every unit a clock drives
        expect(routed.byUnit.map(list => list.filter(r => r.action === 'timeline.start').length)).toEqual([1, 1]);
    });

    it('a playback entry on one timeline of a flow over several, at a step of another flow: unheard — it would need two step limits', () => {
        const doc: PxDocument = {
            type: 'svg', viewBox: '0 0 10 10',
            animator: {
                timelines: [{ name: 'ta', outTime: 1000 }, { name: 'tb', outTime: 1000 }, { name: 'tc', outTime: 1000 }],
                flows: [
                    { name: 'two', steps: [{ name: 'a', timeline: 'ta' }, { name: 'b', timeline: 'tb' }] },
                    { name: 'one', steps: [{ name: 'c', timeline: 'tc' }] },
                ],
                playByDefault: { story: 'all' },
                stories: [{ name: 'all', flows: ['two', 'one'] }],
                actions: [{ name: 'timeline.pause', with: { timeline: 'ta' }, triggers: [{ event: 'click' }], when: { flowStep: { flow: 'one', step: 'c' } } }],
            },
        };
        const routed = routeRules(actionRulesOf(doc.animator?.actions), planOf(doc));
        expect(routed.unheard.map(u => u.reason)).toEqual([PxUnheardReason.stepOfAnotherFlow]);
    });
});
