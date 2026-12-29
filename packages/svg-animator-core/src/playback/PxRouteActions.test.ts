/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// Every action is accountable (2026-12-21): each has an owner (`actionOwnerOf`), and every entry of a file goes somewhere —
// a unit, the player, or `unheard` with its reason (`routeActions`). Until then "anything else" went to the first unit, where an
// entry at a later flow's step was never heard.

import { describe, expect, it } from 'vitest';
import type { PxActionName, PxFlatAction, PxDocument } from '../format/PxAnimatorTypes';
import { PX_ACTION_NAMES, PxActionOwner, actionOwnerOf, flatActionsOf, flowStepKey, isFlowAction, isPlaybackAction } from '../format/PxAnimatorConstants';
import { planUnits, PxUnheardReason, routeActions, type PxUnitPlan } from './PxUnits';

/** The fish and the sea: one flow `all`, its streams in `order` — `fish` on `tf` (`stay`, `right`), `sea` on `tw`; no step plays
 *  `tx`. */
function story(order: ReadonlyArray<string>, actions: NonNullable<NonNullable<PxDocument['animator']>['actions']>): PxDocument {
    return {
        type: 'svg', viewBox: '0 0 10 10',
        animator: {
            timelines: [
                { name: 'tf', outTime: 2000, segments: [{ name: 'stay', inTime: 0, outTime: 1000 }, { name: 'right', inTime: 1000, outTime: 2000 }] },
                { name: 'tw', outTime: 1000 },
                { name: 'tx', outTime: 1000 },
            ],
            flows: [{ name: 'all', streams: order.map(name => name === 'fish'
                ? { name, steps: [{ name: 'stay', timeline: 'tf', segment: 'stay' }, { name: 'right', timeline: 'tf', segment: 'right' }] }
                : { name, steps: [{ name: 'waves', timeline: 'tw' }] }) }],
            actions,
        },
    };
}

const planOf = (doc: PxDocument): PxUnitPlan => {
    const plan = planUnits(doc);
    if (!plan) throw new Error('no plan');
    return plan;
};

const RIGHT = flowStepKey('all', 'right');

/** One entry of `name` heard on a click while the fish is at `right` — a playback one names the flow: its one playback. */
function entryAtRight(name: PxActionName): NonNullable<NonNullable<PxDocument['animator']>['actions']>[number] {
    const when = { flowStep: { flow: 'all', step: 'right' } };
    const triggers = [{ event: 'click' as const }];
    if (isPlaybackAction(name)) return { name, with: { flow: 'all' }, triggers, when };
    if (isFlowAction(name)) return name === 'flow.goTo' ? { name, with: { flow: 'all', step: 'stay' }, triggers, when } : { name, with: { flow: 'all', stream: 'fish' }, triggers, when };
    if (name === 'timeline.playSegment') return { name, with: { timeline: 'tx', segment: 'nope' }, triggers, when };
    return { name, with: { variable: 'fish', value: 'stay' }, triggers, when };
}

describe('every action has an owner', () => {
    it('each of the action names: a playback\'s, a move\'s or the player\'s', () => {
        const owners = PX_ACTION_NAMES.map(name => [name, actionOwnerOf(name)]);
        expect(owners).toEqual([
            ['flow.start', PxActionOwner.playback], ['flow.play', PxActionOwner.playback], ['flow.stop', PxActionOwner.playback],
            ['flow.pause', PxActionOwner.playback], ['flow.resume', PxActionOwner.playback],
            ['timeline.playSegment', PxActionOwner.player],
            ['flow.goTo', PxActionOwner.move], ['flow.next', PxActionOwner.move], ['flow.previous', PxActionOwner.move],
            ['flow.nextOrEntry', PxActionOwner.move], ['flow.previousOrLast', PxActionOwner.move],
            ['variable.set', PxActionOwner.player],
        ]);
    });
});

describe('every entry goes somewhere — whatever the streams\' order', () => {
    for (const order of [['fish', 'sea'], ['sea', 'fish']]) {
        const fishAt = order.indexOf('fish');

        // G2: an entry at the fish's `right` is heard by its owner — the player's by the player, a move by the fish, a playback
        // one by the whole flow — every stream of it (1.54); its step limit kept (read from every flow)
        for (const name of PX_ACTION_NAMES) {
            it(`${name} at the fish's right — streams ${order.join(', ')}`, () => {
                const doc = story(order, [entryAtRight(name)]);
                const routed = routeActions(flatActionsOf(doc.animator?.actions), planOf(doc));
                expect(routed.unheard).toEqual([]);
                const heardBy = routed.byUnit.map((actions, i) => actions.length ? i : -1).filter(i => i >= 0);
                const all: Array<PxFlatAction> = [...routed.byUnit.flat(), ...routed.player];
                expect(all.every(r => r.from === RIGHT)).toBe(true);
                switch (actionOwnerOf(name)) {
                    case PxActionOwner.player: expect([heardBy, routed.player.length]).toEqual([[], 1]); break;
                    case PxActionOwner.move: expect([heardBy, routed.player.length]).toEqual([[fishAt], 0]); break;
                    case PxActionOwner.playback: expect([heardBy, routed.player.length]).toEqual([[0, 1], 0]); break;
                }
            });
        }
    }

    // G3: nothing goes missing — every entry is a unit's, the player's, or unheard with its reason
    it('every entry is accounted for; the unheard say why', () => {
        const doc = story(['sea', 'fish'], [
            { name: 'flow.start', triggers: [{ event: 'load' }] },
            { name: 'flow.pause', with: { flow: 'gone' }, triggers: [{ event: 'click' }] },
            { name: 'flow.next', with: { flow: 'all' }, triggers: [{ event: 'click' }] },
            { name: 'flow.next', with: { flow: 'nope' }, triggers: [{ event: 'click' }] },
            { name: 'flow.goTo', with: { flow: 'all', step: 'nope' }, triggers: [{ event: 'click' }] },
            { name: 'variable.set', with: { variable: 'fish', value: 'right' }, triggers: [{ event: 'click' }] },
        ]);
        const actions = flatActionsOf(doc.animator?.actions);
        const routed = routeActions(actions, planOf(doc));
        const heard = new Set<PxFlatAction>([...routed.player, ...routed.unheard.map(u => u.action)]);
        for (const r of actions) if (routed.byUnit.some(list => list.some(u => u.name === r.name && u.event === r.event && u.from === r.from))) heard.add(r);
        expect(actions.filter(r => !heard.has(r))).toEqual([]);
        expect(routed.unheard.map(u => [u.action.name, u.reason])).toEqual([
            ['flow.pause', PxUnheardReason.flowNotPlaying],
            // a move naming no stream of several (1.54)
            ['flow.next', PxUnheardReason.streamNotNamed],
            ['flow.next', PxUnheardReason.flowNotPlaying],
            ['flow.goTo', PxUnheardReason.flowNotPlaying],
        ]);
        // `flow.start` naming nothing: every unit a clock drives
        expect(routed.byUnit.map(list => list.filter(r => r.name === 'flow.start').length)).toEqual([1, 1]);
    });

    // 1.54: an action names a stream, not a timeline — one step limit is enough
    it.skip('a playback entry on one timeline of a flow over several, at a step of another flow: unheard — it would need two step limits', () => {});

    it('what a playback action names says whom it reaches: nothing, or the flow — every stream of it; a stream it names is not read (one playback, 1.54)', () => {
        const reached = (args: { flow?: string; stream?: string } | undefined): Array<number> => {
            const doc = story(['fish', 'sea'], [{ name: 'flow.stop', ...(args ? { with: args } : {}), triggers: [{ event: 'click' }] }]);
            return routeActions(flatActionsOf(doc.animator?.actions), planOf(doc)).byUnit.flatMap((list, i) => list.length ? [i] : []);
        };
        expect([reached(undefined), reached({ flow: 'all' }), reached({ flow: 'all', stream: 'sea' }), reached({ flow: 'other' })]).toEqual([[0, 1], [0, 1], [0, 1], []]);
    });
});
