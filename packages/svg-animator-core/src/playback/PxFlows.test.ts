/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// Flows (2026-11-22; states 11-20, segments 11-15) — the platform-neutral half: the steps as a flow plays them, checking
// the ids, the rules' repair.

import { describe, expect, it } from 'vitest';
import { PxActionsSchema, PxTimelineSegmentSchema, type PxActionObject, type PxActionRule, type PxDocument, type PxFlowStep, type PxTimelineSegment } from '../format/PxAnimatorTypes';
import { PxFlowAction, PxFlowPastEnd, PxStepEvent, PxTriggerList, PxWhenFinished, actionEntryOf, actionRulesOf, flowStepKey as k, flowStepViewsOf } from '../format/PxAnimatorConstants';
import { atEndActionOf, duplicateFlowStepIds, flowStepReferenceIssues } from './PxFlows';
import { planUnits, switchStepsOf } from './PxUnits';

// 1.29: a step's "at its end, go there" is an entry of `actions` (`flowStep.finished`, `when.flowStep`) — the helper takes
// it on the step as `atEnd`, as the tests read it, and writes it as the file has it. 1.35: a step plays a segment of its
// timeline — the helper takes the segment's range and settings on the step and writes them as a segment named after it.
type TestStep = { name: string; segment?: Omit<PxTimelineSegment, 'name'>; atEnd?: PxActionObject };

/** A one-timeline document (0…3000 ms, the timeline `t`) with these steps in the flow `f` — and the steps of the flow as
 *  the switch reads them. */
function flowOf(testSteps: Array<TestStep>, timeline: Record<string, unknown> = { outTime: 3000 }) {
    const rules: Array<PxActionRule> = [];
    const segments: Array<PxTimelineSegment> = [];
    const steps = testSteps.map(({ atEnd, segment, name }): PxFlowStep => {
        if (atEnd !== undefined) rules.push({ ...atEnd, event: PxStepEvent.finished, from: k('f', name) });
        if (!segment) return { name, timeline: 't' };
        const seg = name + segments.length;
        segments.push({ name: seg, ...segment });
        return { name, timeline: 't', segment: seg };
    });
    const doc = { type: 'svg', animator: { timelines: [{ name: 't', ...timeline, segments }], flows: [{ name: 'f', steps }], actions: rules.map(actionEntryOf) } } as PxDocument;
    const plan = planUnits(doc);
    const unit = plan?.units[0];
    return { plan, unit, steps: unit && plan ? switchStepsOf(unit, plan, rules) : [] };
}

describe('flows — the steps as a flow plays them', () => {
    it('in LIST order — not by their place on the timeline — with the defaults stated', () => {
        const { unit, steps } = flowOf([
            { name: 'late', segment: { inTime: 2000, outTime: 3000 } },
            { name: 'early', segment: { inTime: 0, outTime: 1000, iterations: 'infinite' }, atEnd: { action: PxFlowAction.next, flow: 'f' } },
        ]);
        expect(steps.map(s => s.id)).toEqual([k('f', 'late'), k('f', 'early')]);   // `next` from `late` goes to `early`
        expect(unit?.steps.map(s => s.step.inTime)).toEqual([2000, 0]);
        expect(steps[0]).toMatchObject({ initial: false, endless: false });
        // its `flow.next` as a move (1.43 — `{ step: 1 }` until then): on by one, it stays past the last
        expect(steps[1]).toMatchObject({ ends: [{ then: { move: { delta: 1, pastEnd: PxFlowPastEnd.stay } } }], endless: true });
    });

    it('a name used twice in a flow: the first wins, the later is reported (PX1115) — the same name in two flows is two steps', () => {
        const { unit } = flowOf([{ name: 'a', segment: { inTime: 0, outTime: 1000 } }, { name: 'a', segment: { inTime: 1000, outTime: 2000 } }, { name: 'b' }]);
        expect(unit?.steps.map(s => [s.id, s.step.inTime])).toEqual([[k('f', 'a'), 0], [k('f', 'b'), undefined]]);
        expect(duplicateFlowStepIds([{ name: 'f', steps: [{ name: 'a', timeline: 't' }, { name: 'a', timeline: 't' }, { name: 'b', timeline: 't' }] }])).toEqual([k('f', 'a')]);
        expect(duplicateFlowStepIds([{ name: 'f', steps: [{ name: 'a', timeline: 't' }] }, { name: 'g', steps: [{ name: 'a', timeline: 't' }] }])).toEqual([]);
    });

    it('a go-to names its step; a go-to to nothing reads as hold; previous steps back', () => {
        const [a, b, c] = flowOf([
            { name: 'a', segment: { inTime: 0, outTime: 1000 }, atEnd: { action: PxFlowAction.goTo, flow: 'f', flowStep: k('f', 'b') } },
            { name: 'b', segment: { inTime: 1000, outTime: 2000 }, atEnd: { action: PxFlowAction.goTo, flow: 'f', flowStep: k('f', 'nope') } },
            { name: 'c', segment: { inTime: 2000, outTime: 3000 }, atEnd: { action: PxFlowAction.previous, flow: 'f' } },
        ]).steps;
        // 2026-12-04: a step's ways on at its end are a list (branches on a condition) — here one each, or none
        expect(a.ends.map(e => e.then)).toEqual([{ flowStep: k('f', 'b') }]);
        expect(b.ends).toEqual([]);
        expect(c.ends.map(e => e.then)).toEqual([{ move: { delta: -1, pastEnd: PxFlowPastEnd.stay } }]);   // 1.43: the move (`{ step: -1 }` until then)
    });

    it('a scroll timeline: a part of it is no step; the whole of it is one (2026-11-22)', () => {
        const scroll = { type: 'scroll', outTime: 1000 };
        // a part of a scroll timeline is not read — no flow plays: the timeline plays by itself
        const part = flowOf([{ name: 'a', segment: { inTime: 0, outTime: 500 } }], scroll);
        expect(part.unit?.flow).toBeUndefined();
        expect(part.unit?.steps.map(s => s.id)).toEqual(['t']);
        // the whole of it is a step, and the flow is moved by the scrolling
        const whole = flowOf([{ name: 'a' }], scroll);
        expect(whole.unit?.steps.map(s => s.id)).toEqual([k('f', 'a')]);
        expect(whole.unit?.scroll).toBe(true);
    });

    // 1.33: `isFlowActionObject` is gone — a step's end is a flow action's rule; its `whenFinished` a picture word only
    it('an action object is told from a picture word', () => {
        const next = actionRulesOf([{ name: PxFlowAction.next, with: { flow: 'f' }, triggers: [{ event: PxStepEvent.finished }] }]);
        const start = actionRulesOf([{ name: PxTriggerList.startPlayback, triggers: [{ event: PxStepEvent.finished }] }]);
        expect(atEndActionOf('a', next)).toEqual({ action: PxFlowAction.next, flow: 'f' });
        expect(atEndActionOf('a', start)).toBeUndefined();
        // 1.46: a segment has no `whenFinished` at all — neither a picture word nor an action object is one of its keys
        const strict = () => ({ errors: [], warnings: [], strict: true });
        expect(PxTimelineSegmentSchema.isValid({ name: 's', inTime: 0, outTime: 1 }, strict(), [])).toBe(true);
        expect(PxTimelineSegmentSchema.isValid({ name: 's', inTime: 0, outTime: 1, whenFinished: PxWhenFinished.hold }, strict(), [])).toBe(false);
        expect(PxTimelineSegmentSchema.isValid({ name: 's', inTime: 0, outTime: 1, whenFinished: { action: PxFlowAction.next } }, strict(), [])).toBe(false);
    });

    it('a step plays its segment by the segment\'s settings; a step of the whole timeline by the timeline\'s (1.35)', () => {
        // 1.46: a segment says its repeats and direction only — a `playbackSpeed` left in an older file is not read
        const views = flowStepViewsOf([{ name: 'f', initialStep: 'b', steps: [{ name: 'a', timeline: 't', segment: 'loop' }, { name: 'b', timeline: 't' }, { name: 'c', timeline: 't', segment: 'gone' }] }],
            [{ name: 't', outTime: 3000, segments: [{ name: 'in', inTime: 0, outTime: 500, iterationDirection: 'reverse' }, { name: 'loop', inTime: 500, outTime: 3000, iterations: 'infinite', playbackSpeed: 2 }] }]);
        // `c` names a segment its timeline lacks: not read
        expect(views).toEqual([
            { id: k('f', 'a'), name: 'a', flow: 'f', timeline: 't', segment: 'loop', inTime: 500, outTime: 3000, iterations: 'infinite' },
            { id: k('f', 'b'), name: 'b', flow: 'f', timeline: 't', initial: true },
        ]);
    });
});

describe('flows — where a step goes on at its end (1.29: a `flowStep.finished` entry)', () => {
    const entries = actionRulesOf([
        { name: PxTriggerList.startPlayback, triggers: [{ event: 'click' }] },                                                    // not a step's end
        // 1.38: one step per entry — from a and from b, an entry each
        { name: PxFlowAction.goTo, with: { flow: 'f', step: 'c' }, triggers: [{ event: PxStepEvent.finished }], when: { flowStep: { flow: 'f', step: 'a' } } },
        { name: PxFlowAction.goTo, with: { flow: 'f', step: 'c' }, triggers: [{ event: PxStepEvent.finished }], when: { flowStep: { flow: 'f', step: 'b' } } },
        { name: PxFlowAction.next, with: { flow: 'f' }, triggers: [{ event: PxStepEvent.finished }] },                          // no `when`: any step
    ]);

    it('the first entry whose `when.flowStep` names the step; one with none is every step\'s', () => {
        expect(atEndActionOf(k('f', 'a'), entries)).toEqual({ action: PxFlowAction.goTo, flowStep: k('f', 'c'), flow: 'f' });
        expect(atEndActionOf(k('f', 'b'), entries)).toEqual({ action: PxFlowAction.goTo, flowStep: k('f', 'c'), flow: 'f' });
        expect(atEndActionOf(k('f', 'c'), entries)).toEqual({ action: PxFlowAction.next, flow: 'f' });
    });

    it('no entry for the step — it holds (undefined)', () => {
        expect(atEndActionOf(k('f', 'a'), [entries[0]])).toBeUndefined();
        expect(atEndActionOf(k('f', 'a'), undefined)).toBeUndefined();
    });
});

describe('flows — the ids a go-to may use (PX1114)', () => {
    // 1.29: a step's end is an entry (`flowStep.finished`, `when.flowStep`) — the issue names that step
    it('reports an event\'s go-to and a step\'s end that name no step; the known ones and the other entries pass', () => {
        const issues = flowStepReferenceIssues({
            flowStepViews: [{ id: k('f', 'intro'), name: 'intro', flow: 'f' }, { id: k('f', 'loop'), name: 'loop', flow: 'f' }],
            actionRules: actionRulesOf([
                { name: PxTriggerList.startPlayback, triggers: [{ event: 'load' }] },
                { name: PxFlowAction.goTo, with: { flow: 'f', step: 'loop' }, triggers: [{ event: 'click' }] },
                { name: PxFlowAction.goTo, with: { flow: 'f', step: 'sucess' }, triggers: [{ event: 'click' }] },
                { name: PxFlowAction.goTo, with: { flow: 'f', step: 'lop' }, triggers: [{ event: PxStepEvent.finished }], when: { flowStep: { flow: 'f', step: 'intro' } } },
            ]),
        });
        const ids = [k('f', 'intro'), k('f', 'loop')];
        expect(issues).toEqual([
            { target: k('f', 'sucess'), ids },
            { target: k('f', 'lop'), flowStep: k('f', 'intro'), ids },
        ]);
    });
});

describe('flows — a `when.flowStep` that names no step (PX1114, 1.29)', () => {
    it('each unknown step of a `when.flowStep` is reported — a step of another flow too; the known ones pass', () => {
        const issues = flowStepReferenceIssues({
            flowStepViews: [{ id: k('f', 'intro'), name: 'intro', flow: 'f' }],
            actionRules: actionRulesOf([
                { name: PxTriggerList.pausePlayback, triggers: [{ event: 'click' }], when: { flowStep: { flow: 'f', step: 'intro' } } },
                { name: PxTriggerList.pausePlayback, triggers: [{ event: 'click' }], when: { flowStep: { flow: 'f', step: 'gone' } } },
                { name: PxFlowAction.next, with: { flow: 'f' }, triggers: [{ event: PxStepEvent.finished }], when: { flowStep: { flow: 'g', step: 'intro' } } },
            ]),
        });
        expect(issues).toEqual([{ target: k('f', 'gone'), ids: [k('f', 'intro')] }, { target: k('g', 'intro'), ids: [k('f', 'intro')] }]);
    });
});

describe('rules — the repair drops a rule that does not fit, rule by rule', () => {
    it('a rule with an unknown action or event is dropped; a good rule stays as written', () => {
        const good = [
            { name: 'timeline.start', triggers: [{ event: 'load' }] },
            { name: 'timeline.start', triggers: [{ event: 'click', selector: '.go', with: { metaOrCtrlKey: true } }] },
        ];
        const fixed = PxActionsSchema.castOrFix([good[0], { name: 'timeline.jump', triggers: [{ event: 'click' }] }, good[1], { name: 'timeline.start', triggers: [{ event: 'wave' }] }]);
        // the good entries as written; the unknown event heard nowhere
        expect(fixed.value.filter(e => e.triggers?.length)).toEqual(good);
        expect(actionRulesOf(fixed.value)).toEqual([
            { action: 'timeline.start', event: 'load' },
            { action: 'timeline.start', event: 'click', selector: '.go', with: { metaOrCtrlKey: true } },
        ]);
        expect(fixed.problems.length).toBe(2);
    });

    it('a state action takes any event and names its state', () => {
        const entries = [
            { name: PxFlowAction.next, with: { flow: 'f' }, triggers: [{ event: 'keyDown', with: { key: 'ArrowRight' } }] },
            { name: PxFlowAction.goTo, with: { flow: 'f', step: 'b' }, triggers: [{ event: 'pointerUp' }] },
        ];
        const fixed = PxActionsSchema.castOrFix(entries);
        expect(fixed.value).toEqual(entries);
        expect(fixed.problems).toEqual([]);
    });
});
