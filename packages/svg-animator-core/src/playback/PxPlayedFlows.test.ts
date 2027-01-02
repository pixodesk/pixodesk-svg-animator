/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// Entry (1.55) and a step that plays a flow (1.56), before anything runs: the keys, the entries laid flat, the plan, the checks.

import { describe, expect, it } from 'vitest';
import {
    PxTimelineEngine, actionEntryOf, describeFlowStepKey, flatActionsOf, flatConditionsOf, flowEntryKey, flowEntryKeyOfRef, flowEntryOfKey, flowStepKey, flowStepOfKey, flowStepViewsOf,
    isFlowPlayedAround, playedFlowOf,
} from '../format/PxAnimatorConstants';
import type { PxActions, PxDocument, PxFlow, PxFlowStep } from '../format/PxAnimatorTypes';
import { PxDocStage } from '../format/PxDocStage';
import { prepareDocument } from '../pipeline/PxPrepareDocument';
import { PxTimelineIssueKind, timelineIssues } from './PxTimelineChecks';
import { areUnitsNeverTogether, attributeOwnersOf, planUnits } from './PxUnits';

const track = (timeline: string) => ({ timeline, keyframes: [{ time: 0, value: 1 }, { time: 100, value: 2 }] });

/** A slide show: the stream `Slides` plays `Intro` (a title, a sun), then `Chart`; `Chart` is not in `more` when a case writes its own. */
function show(steps: ReadonlyArray<PxFlowStep> = [{ name: 'intro', flow: 'Intro' }, { name: 'chart', flow: 'Chart' }], more: ReadonlyArray<PxFlow> = [], actions: PxActions = []): PxDocument {
    return {
        type: 'svg',
        animator: {
            playByDefault: 'Show',
            timelines: ['title', 'sun', 'grow', 'gap'].map(name => ({ name, outTime: 100 })),
            flows: [
                { name: 'Intro', delay: 700, streams: [{ name: 'Title', steps: [{ name: 'in', timeline: 'title' }] }, { name: 'Sun', steps: [{ name: 'rise', timeline: 'sun' }] }] },
                { name: 'Chart', streams: [{ name: 'Bars', steps: [{ name: 'grow', timeline: 'grow' }] }] },
                { name: 'Show', streams: [{ name: 'Slides', steps: [...steps] }] },
                ...more,
            ],
            actions,
        },
        children: [
            { type: 'rect', id: 'a', animate: { x: { byTimeline: [track('title'), track('grow')] }, y: { byTimeline: [track('title'), track('sun')] } } },
        ],
    };
}
const planOf = (doc: PxDocument) => planUnits(prepareDocument(prepareDocument(doc, { stage: PxDocStage.resolved }), { engine: PxTimelineEngine.js }));
const issuesOf = (doc: PxDocument) => timelineIssues(doc).map(i => [i.kind, i.id ?? i.attribute ?? '', i.at ?? '']);

describe('Entry as a key (1.55)', () => {
    it('is no step\'s key, whatever the names; and reads as a person writes it', () => {
        const key = flowEntryKey('Door', 'Leaf');
        expect([flowEntryOfKey(key), flowStepOfKey(key), describeFlowStepKey(key)]).toEqual([{ flow: 'Door', stream: 'Leaf' }, undefined, 'Door › Leaf › Entry']);
        expect(flowEntryOfKey(flowStepKey('Door', 'Leaf'))).toBeUndefined();
        expect(describeFlowStepKey(flowEntryKey('Door', ''))).toBe('Door › Entry');
    });

    it('a pointer that names no stream is the flow\'s only one', () => {
        const flows: Array<PxFlow> = [{ name: 'Door', streams: [{ name: 'Leaf' }] }, { name: 'Sea', streams: [{ name: 'A' }, { name: 'B' }] }];
        expect(flowEntryKeyOfRef({ flow: 'Door' }, flows)).toBe(flowEntryKey('Door', 'Leaf'));
        expect(flowEntryKeyOfRef({ flow: 'Sea' }, flows)).toBe(flowEntryKey('Sea', ''));
        expect(flowEntryKeyOfRef({ flow: 'Sea', stream: 'B' }, flows)).toBe(flowEntryKey('Sea', 'B'));
        expect([flowEntryKeyOfRef(undefined, flows), flowEntryKeyOfRef({}, flows)]).toEqual([undefined, undefined]);
    });

    it('an entry laid flat holds at it, with a trigger and without — and is written back the same', () => {
        const entry = { name: 'flow.goTo' as const, with: { flow: 'Door', step: 'open' }, when: { entry: { flow: 'Door', stream: 'Leaf' }, condition: '=unlocked' } };
        const flat = flatActionsOf([{ ...entry, triggers: [{ event: 'click' }] }]);
        expect(flat.map(a => a.from)).toEqual([flowEntryKey('Door', 'Leaf')]);
        expect(actionEntryOf(flat[0])).toEqual({ ...entry, triggers: [{ event: 'click' }] });
        expect(flatConditionsOf([entry]).map(c => [c.from, c.condition])).toEqual([[flowEntryKey('Door', 'Leaf'), '=unlocked']]);
    });
});

describe('a step that plays a flow (1.56) — what plays', () => {
    it('its view says the flow, no timeline', () => {
        const { flows, timelines } = show().animator ?? {};
        expect(flowStepViewsOf(flows, timelines).filter(v => v.flow === 'Show').map(v => [v.name, v.plays, v.timeline])).toEqual([['intro', 'Intro', undefined], ['chart', 'Chart', undefined]]);
    });

    it('with no `playByDefault`, the first flow no step plays; every flow played by another — the first', () => {
        const doc = show();
        delete doc.animator?.playByDefault;
        expect(playedFlowOf(doc.animator)).toBe('Show');
        expect(playedFlowOf({ flows: [{ name: 'A', streams: [{ name: 's', steps: [{ name: '1', flow: 'B' }] }] }, { name: 'B', streams: [{ name: 's', steps: [{ name: '2', flow: 'A' }] }] }] })).toBe('A');
    });

    it('the plan: the flow\'s streams within the step\'s, without settings of their own', () => {
        const plan = planOf(show());
        expect(plan?.units.map(u => [u.flow, u.stream, u.within?.unit, u.within?.steps.map(describeFlowStepKey), u.settings.delay])).toEqual([
            ['Show', 'Slides', undefined, undefined, undefined],
            ['Intro', 'Title', 0, ['Show › intro'], undefined],
            ['Intro', 'Sun', 0, ['Show › intro'], undefined],
            ['Chart', 'Bars', 0, ['Show › chart'], undefined],
        ]);
    });

    it('two slides may move one attribute and be on one timeline; two streams of one slide may not', () => {
        const plan = planOf(show());
        if (!plan) throw new Error('no plan');
        // the outer stream moves nothing itself while its step plays the flow
        expect([[1, 3], [2, 3], [0, 1], [1, 2]].map(([a, b]) => areUnitsNeverTogether(plan, a, b))).toEqual([true, true, true, false]);
        expect(attributeOwnersOf(show(), plan).map(c => [c.attribute, c.units, c.owners])).toEqual([['x', [1, 3], [1, 3]], ['y', [1, 2], [1]]]);
        expect(issuesOf(show())).toEqual([[PxTimelineIssueKind.attributeSplit, 'y', 'a']]);
        const shared = show(undefined, [{ name: 'End', streams: [{ name: 'E', steps: [{ name: 'again', timeline: 'title' }] }] }]);
        shared.animator?.flows?.[2]?.streams?.[0]?.steps?.push({ name: 'end', flow: 'End' });
        expect(planOf(shared)?.droppedSteps).toEqual([]);
    });

    it('a flow inside a flow: known at any depth', () => {
        const flows = [...show().animator?.flows ?? [], { name: 'Book', streams: [{ name: 's', steps: [{ name: 'all', flow: 'Show' }] }] }];
        expect([isFlowPlayedAround(flows, 'Book', 'Intro'), isFlowPlayedAround(flows, 'Intro', 'Book'), isFlowPlayedAround(flows, 'Show', 'Show')]).toEqual([true, false, true]);
    });
});

describe('the checks of both', () => {
    it('a slide show and ways out of Entry are clean', () => {
        const doc = show(undefined, [], [
            { name: 'flow.goTo', with: { flow: 'Show', step: 'chart' }, when: { entry: { flow: 'Show' }, condition: '=true' } },
            { name: 'flow.goTo', with: { flow: 'Intro', step: 'rise' }, when: { entry: { flow: 'Intro', stream: 'Sun' } }, triggers: [{ event: 'click' }] },
        ]);
        doc.children = [];
        expect(issuesOf(doc)).toEqual([]);
    });

    it('one mistake at a time', () => {
        const mistake = (step: PxFlowStep, more: ReadonlyArray<PxFlow> = [], actions: PxActions = []) => {
            const doc = show([step], more, actions);
            doc.children = [];
            return issuesOf(doc);
        };
        const kind = PxTimelineIssueKind;
        expect(mistake({ name: 'a', flow: 'Nope' })).toEqual([[kind.referenceNotFound, 'Nope', 'Show › a']]);
        expect(mistake({ name: 'a', flow: 'Show' })).toEqual([[kind.flowPlaysItself, 'Show', 'Show › a']]);
        expect(mistake({ name: 'a', flow: 'Intro', timeline: 'gap' })).toEqual([[kind.stepPlaysTwoThings, 'Intro', 'Show › a']]);
        expect(mistake({ name: 'a', flow: 'Intro' }, [{ name: 'Book', streams: [{ name: 's', steps: [{ name: 'b', flow: 'Show' }] }, { name: 't', steps: [{ name: 'c', flow: 'Intro' }] }] }])).toEqual([[kind.flowPlayedTwice, 'Intro', 'Book › c']]);
        // two shows with one slide: only one of them plays
        expect(mistake({ name: 'a', flow: 'Intro' }, [{ name: 'Other', streams: [{ name: 's', steps: [{ name: 'b', flow: 'Intro' }] }] }])).toEqual([]);
        const nowhere: PxActions = [{ name: 'flow.goTo', with: { flow: 'Show', step: 'a' }, when: { entry: { flow: 'Intro' } }, triggers: [{ event: 'click' }] }];
        expect(mistake({ name: 'a', flow: 'Chart' }, [], nowhere)).toEqual([[kind.referenceNotFound, 'Intro › Entry', 'flow.goTo']]);
    });

    it('a stream that scrolls, in a flow a step plays, does not play there', () => {
        const doc = show([{ name: 'a', flow: 'Page' }], [{ name: 'Page', streams: [{ name: 'Scroll', steps: [{ name: 'p', timeline: 'page' }] }] }]);
        doc.children = [];
        doc.animator?.timelines?.push({ name: 'page', type: 'scroll' });
        // a step on it is reported too (1.58: a scroll timeline is a stream by itself)
        expect(issuesOf(doc)).toEqual([[PxTimelineIssueKind.stepOnDrivenTimeline, 'page', 'Page › p'], [PxTimelineIssueKind.streamCannotBePlayed, 'Scroll', 'Page']]);
    });
});
