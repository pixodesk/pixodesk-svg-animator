/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// A stream that is one whole timeline (1.58, `{ "timeline": "reveal" }`) — one the scrolling or a variable moves: what the plan makes of
// it beside the streams of steps, what never reaches it, and what the checks say.

import { describe, expect, it } from 'vitest';
import type { PxActions, PxDocument, PxStream } from '../format/PxAnimatorTypes';
import { PxStopPlaybackBehavior, flowStepKey as k, playedFlowOf } from '../format/PxAnimatorConstants';
import { attributeOwnersOf, isOneTimelineFlow, leadUnitOf, planUnits, routeActions, switchStepsOf, PxUnheardReason, type PxUnitPlan } from './PxUnits';
import { PxTimelineIssueKind, timelineIssues } from './PxTimelineChecks';

const track = (timeline: string) => ({ timeline, keyframes: [{ time: 0, value: 0 }, { time: 100, value: 1 }] });

/** A page with a ball that bounces by the clock, a picture revealed by the scrolling, and a bar a variable moves. */
function page(streams: Array<PxStream>, actions: PxActions = []): PxDocument {
    return {
        type: 'svg', viewBox: '0 0 100 100',
        animator: {
            timelines: [{ name: 'bounce', outTime: 100 }, { name: 'reveal', type: 'scroll', outTime: 100 }, { name: 'bar', outTime: 100, currentTime: 40 }, { name: 'held', type: 'scroll', holdOnScreen: true, outTime: 100 }, { name: 'sink', outTime: 100 }],
            flows: [{ name: 'Page', whenStopped: PxStopPlaybackBehavior.animateToStart, streams }, { name: 'Later', streams: [{ name: 'S', steps: [{ name: 'down', timeline: 'sink' }] }] }],
            actions,
        },
        children: [
            { type: 'circle', id: 'ball', animate: { cy: { byTimeline: [track('bounce')] } } },
            { type: 'rect', id: 'picture', animate: { opacity: { byTimeline: [track('reveal'), track('held')] }, x: { byTimeline: [track('bar'), track('sink')] } } },
        ],
    };
}
const ball: PxStream = { name: 'Ball', steps: [{ name: 'up', timeline: 'bounce' }] };
const planOf = (doc: PxDocument, run?: Parameters<typeof planUnits>[1]): PxUnitPlan => {
    const plan = planUnits(doc, run);
    if (!plan) throw new Error('no plan');
    return plan;
};
const said = (plan: PxUnitPlan) => plan.units.map(u => [u.inFlow ?? null, u.flow ?? null, u.steps.map(s => s.id), u.scroll, u.driven]);
const issuesOf = (doc: PxDocument) => timelineIssues(doc).map(i => [i.kind, i.id, i.at]);

describe('a stream that is a timeline — the plan', () => {
    it('is a unit beside the streams of steps, in the file\'s order: a scroll timeline, and one a variable moves', () => {
        expect(said(planOf(page([{ timeline: 'reveal' }, ball, { timeline: 'bar' }])))).toEqual([
            ['Page', null, ['reveal'], true, false],
            [null, 'Page', [k('Page', 'up')], false, false],
            ['Page', null, ['bar'], false, true],
        ]);
    });

    it('the player is read from the first stream of steps, wherever the timeline stands', () => {
        expect(leadUnitOf(planOf(page([{ timeline: 'reveal' }, ball])))).toBe(1);
        expect(leadUnitOf(planOf(page([{ timeline: 'reveal' }, { timeline: 'bar' }])))).toBe(0);
    });

    it('one a clock moves, one the file lacks, and its steps when it has both: not played', () => {
        expect(said(planOf(page([ball, { timeline: 'sink' }, { timeline: 'gone' }, { timeline: 'reveal', steps: [{ name: 'down', timeline: 'sink' }] }])))).toEqual([
            [null, 'Page', [k('Page', 'up')], false, false],
            ['Page', null, ['reveal'], true, false],
        ]);
    });

    it('it goes with its flow: the page\'s `playFlow` of another does not play it', () => {
        expect(said(planOf(page([ball, { timeline: 'reveal' }]), { flow: 'Later' }))).toEqual([[null, 'Later', [k('Later', 'down')], false, false]]);
    });

    it('a flow with nothing else in it is still the one the file plays', () => {
        const doc = page([{ timeline: 'reveal' }]);
        expect(playedFlowOf(doc.animator)).toBe('Page');
        expect(said(planOf(doc))).toEqual([['Page', null, ['reveal'], true, false]]);
    });

    it('the first of two on one attribute, and of two on one timeline, keeps it', () => {
        const plan = planOf(page([ball, { timeline: 'held' }, { timeline: 'reveal' }, { timeline: 'held' }]));
        expect(said(plan).map(u => u[2])).toEqual([[k('Page', 'up')], ['held'], ['reveal']]);
        expect(plan.droppedSteps).toEqual([{ timeline: 3, flowStep: 'held', inFlow: 'Page' }]);
        expect(attributeOwnersOf(page([]), plan).filter(c => c.attribute === 'opacity').map(c => [c.units, c.owners])).toEqual([[[1, 2], [1]]]);
    });
});

describe('a stream that is a timeline — the flow\'s playback does not reach it', () => {
    const actions: PxActions = [{ name: 'flow.start', triggers: [{ event: 'load' }] }, { name: 'flow.stop', with: { flow: 'Page' }, triggers: [{ event: 'click' }] }, { name: 'flow.next', with: { flow: 'Page' }, triggers: [{ event: 'click' }] }];
    const routed = (streams: Array<PxStream>) => {
        const r = routeActions([{ name: 'flow.start' }, { name: 'flow.stop', flow: 'Page' }, { name: 'flow.next', flow: 'Page' }], planOf(page(streams, actions)));
        return [r.byUnit.map(list => list.map(a => a.name)), r.unheard.map(u => [u.action.name, u.reason])];
    };

    it('start and stop go to the steps\' stream, and `flow.next` has one stream to move', () => {
        expect(routed([{ timeline: 'reveal' }, ball])).toEqual([[[], ['flow.start', 'flow.stop', 'flow.next']], []]);
    });

    it('alone in its flow: nothing to start, and that is no mistake of the file — a move still is', () => {
        expect(routed([{ timeline: 'reveal' }])).toEqual([[[]], [['flow.next', PxUnheardReason.flowNotPlaying]]]);
    });

    it('beside one step the flow is still a flow of one timeline: a stop looks as `whenStopped` says', () => {
        const plan = planOf(page([ball, { timeline: 'reveal' }]));
        expect(isOneTimelineFlow(plan, plan.units[0])).toBe(true);
        expect(switchStepsOf(plan.units[0], plan).map(s => s.whenStopped)).toEqual([PxStopPlaybackBehavior.animateToStart]);
        // the older spelling — a step on it — makes two streams of steps
        const old = planOf(page([ball, { name: 'Scroll', steps: [{ name: 'p', timeline: 'reveal' }] }]));
        expect(isOneTimelineFlow(old, old.units[0])).toBe(false);
    });
});

describe('a stream that is a timeline — the checks', () => {
    const kind = PxTimelineIssueKind;

    it('beside a stream of steps: nothing to say', () => {
        expect(issuesOf(page([ball, { timeline: 'reveal' }, { timeline: 'bar' }]))).toEqual([]);
    });

    it('on a timeline a clock moves, on none of the file, with steps of its own', () => {
        expect(issuesOf(page([ball, { timeline: 'sink' }]))).toEqual([[kind.streamOnClockTimeline, 'sink', 'Page']]);
        expect(issuesOf(page([ball, { timeline: 'gone' }]))).toEqual([[kind.referenceNotFound, 'gone', 'Page']]);
        expect(issuesOf(page([ball, { timeline: 'bar', steps: [{ name: 'down', timeline: 'sink' }] }]))).toEqual([[kind.streamPlaysTwoThings, 'bar', 'Page']]);
    });

    it('a step on a timeline no clock moves — alone in its stream, and among others', () => {
        expect(issuesOf(page([ball, { name: 'Scroll', steps: [{ name: 'p', timeline: 'reveal' }] }]))).toEqual([[kind.stepOnDrivenTimeline, 'reveal', 'Page › p']]);
        expect(issuesOf(page([{ name: 'Ball', steps: [{ name: 'up', timeline: 'bounce' }, { name: 'p', timeline: 'reveal' }, { name: 'q', timeline: 'bar' }] }])))
            .toEqual([[kind.stepOnDrivenTimeline, 'reveal', 'Page › p'], [kind.stepOnDrivenTimeline, 'bar', 'Page › q']]);
    });

    it('two of one flow that hold the picture on screen: the second', () => {
        const doc = page([ball, { timeline: 'held' }, { timeline: 'pinned' }]);
        doc.animator?.timelines?.push({ name: 'pinned', type: 'scroll', holdOnScreen: true, outTime: 100 });
        expect(issuesOf(doc)).toEqual([[kind.holdsScreenTwice, 'pinned', 'Page']]);
    });

    it('in a flow that a step plays; one timeline twice, and one attribute in two', () => {
        const played = page([ball, { timeline: 'bar' }]);
        played.animator?.flows?.unshift({ name: 'Show', streams: [{ name: 'S', steps: [{ name: 'a', flow: 'Page' }] }] });
        expect(issuesOf(played)).toEqual([[kind.streamCannotBePlayed, 'bar', 'Page']]);
        expect(issuesOf(page([ball, { timeline: 'bar' }, { timeline: 'bar' }]))).toEqual([[kind.timelineShared, 'bar', 'Page']]);
        expect(issuesOf(page([ball, { timeline: 'reveal' }, { timeline: 'held' }]))).toEqual([[kind.attributeSplit, undefined, 'picture']]);
    });
});
