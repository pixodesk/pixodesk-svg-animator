/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// The plan (2026-11-22; units 2026-11-20; 1.54 — streams) — what plays: the streams of one flow (`playByDefault`, else the first), or the first timeline;
// a timeline playing by itself is a unit of its own steps (the whole of it, a step per segment); one document per step over
// the same picture, the clash rule, the page's lists.

import { describe, expect, it } from 'vitest';
import type { PxDocument, PxNode } from '../format/PxAnimatorTypes';
import { PxDocStage } from '../format/PxDocStage';
import { prepareDocument } from '../pipeline/PxPrepareDocument';
import { PX_DEFAULT_TIMELINE, PxTimelineEngine, flowStepKey as k, getAnimatorConfig, materialKey } from '../format/PxAnimatorConstants';
import { attributeOwnersOf, planUnits, stepDocumentOf, switchStepsOf, unitConfigOf, type PxUnitPlan } from './PxUnits';
import { timelineWindowsOf } from './PxTimelineWindows';
import { isRecord } from '../schema/PxSchema';

const plain = (doc: PxDocument): PxDocument => prepareDocument(prepareDocument(doc, { stage: PxDocStage.resolved }), { engine: PxTimelineEngine.js });

/** The bell button of the design doc, reduced: the shine on the default timeline (the flow `ambient` plays it), a
 *  `pointer` flow on `grow` + `dip`, a `notice` flow on `ring`, a `scrollIn` flow on the scroll timeline. */
function bell(): PxDocument {
    return {
        type: 'svg', viewBox: '0 0 100 100',
        animator: {
            timelines: [
                { outTime: 4000, iterations: 'infinite' },
                { name: 'grow', outTime: 150, segments: [{ name: 'idle', inTime: 0, outTime: 0 }] },
                { name: 'dip', outTime: 200 },
                { name: 'ring', outTime: 1400, segments: [{ name: 'calm', inTime: 0, outTime: 0 }, { name: 'ringing', inTime: 0, outTime: 600 }] },
                { name: 'reveal', type: 'scroll', outTime: 1000 },
            ],
            flows: [
                // 1.54: one flow, four streams side by side; a step on the timeline with no name leaves its timeline out
                { name: 'bell', streams: [
                    { name: 'ambient', steps: [{ name: 'shine' }] },
                    { name: 'pointer', steps: [{ name: 'idle', timeline: 'grow', segment: 'idle' }, { name: 'hover', timeline: 'grow' }, { name: 'press', timeline: 'dip' }] },
                    { name: 'notice', steps: [{ name: 'calm', timeline: 'ring', segment: 'calm' }, { name: 'ringing', timeline: 'ring', segment: 'ringing' }] },
                    { name: 'scrollIn', steps: [{ name: 'shown', timeline: 'reveal' }] },
                ] },
            ],
            actions: [
                { name: 'flow.start', triggers: [{ event: 'load' }] },
                { name: 'flow.goTo', with: { flow: 'bell', step: 'hover' }, triggers: [{ event: 'hoverIn' }] },
                { name: 'flow.goTo', with: { flow: 'bell', step: 'ringing' }, triggers: [{ event: 'click' }] },
                { name: 'flow.next', with: { flow: 'bell', stream: 'notice' }, triggers: [{ event: 'keyDown' }] },
                { name: 'flow.pause', with: { flow: 'bell' }, triggers: [{ event: 'hoverOut' }] },
                // 1.29: "at its end, go to hover" is an entry of the list
                { name: 'flow.goTo', with: { flow: 'bell', step: 'hover' }, triggers: [{ event: 'flowStep.finished' }], when: { flowStep: { flow: 'bell', step: 'press' } } },
            ],
        },
        children: [
            { type: 'rect', id: 'shine', x: 0, animate: { x: { keyframes: [{ time: 0, value: 0 }, { time: 4000, value: 40 }] } } },
            { type: 'rect', id: 'bg', width: 5, opacity: 0.5, animate: {
                opacity: { byTimeline: [{ timeline: 'grow', keyframes: [{ time: 0, value: 0 }, { time: 150, value: 1 }] }] },
                width: { byTimeline: [{ timeline: 'dip', keyframes: [{ time: 0, value: 10 }, { time: 200, value: 20 }] }] },
            } },
            { type: 'g', id: 'bell', opacity: 1, animate: {
                opacity: { byTimeline: [{ timeline: 'reveal', keyframes: [{ time: 0, value: 0 }, { time: 1000, value: 1 }] }] },
            } },
            { type: 'circle', id: 'badge', r: 4, animate: {
                r: { byTimeline: [{ timeline: 'ring', keyframes: [{ time: 0, value: 0 }, { time: 600, value: 0 }, { time: 800, value: 4 }] }] },
            } },
        ],
    };
}

const nodeById = (doc: PxDocument, id: string): PxNode | undefined => {
    const find = (n: PxNode): PxNode | undefined => n.id === id ? n : (n.children ?? []).map(find).find(Boolean);
    return find(doc as PxNode);
};

/** The plan, or a failed test. */
const planOf = (doc: PxDocument): PxUnitPlan => {
    const plan = planUnits(doc);
    if (!plan) throw new Error('no plan');
    return plan;
};

/** An attribute's plain keyframes in a document, as [time, value] pairs. */
const keyframesOf = (d: PxDocument, id: string, prop: string): unknown => {
    const animate: unknown = nodeById(d, id)?.animate;
    const entry = isRecord(animate) ? animate[prop] : undefined;
    return isRecord(entry) && Array.isArray(entry.keyframes) ? entry.keyframes.map(kf => isRecord(kf) ? [kf.time, kf.value] : kf) : undefined;
};

describe('the plan', () => {
    it('the default timeline alone, with no segment and no flow: no plan (today\'s player); a flow: its unit, its steps by key', () => {
        expect(planUnits(plain({ type: 'svg', animator: { timelines: [{ outTime: 1000 }] }, children: [] }))).toBeUndefined();
        const plan = planUnits(plain({ type: 'svg', animator: { timelines: [{ outTime: 1000 }],
            flows: [{ name: 'f', streams: [{ name: 'Stream1', steps: [{ name: 'a' }, { name: 'b' }] }] }] }, children: [] }));
        expect(plan?.units.map(u => [u.flow, u.steps.map(s => s.id)])).toEqual([['f', [k('f', 'a'), k('f', 'b')]]]);
    });

    it('a unit per stream of the playing flow, in the file\'s order; scroll moves its own', () => {
        const plan = planOf(plain(bell()));
        expect(plan.units.map(u => u.flow)).toEqual(['bell', 'bell', 'bell', 'bell']);
        expect(plan.units.map(u => [u.stream, u.timelines, u.scroll])).toEqual([
            ['ambient', [0], false],
            ['pointer', [1, 2], false],
            ['notice', [3], false],
            ['scrollIn', [4], true],
        ]);
    });

    it('a step on a timeline the file lacks, or on one another stream uses, is not read', () => {
        const doc = bell();
        const streams = doc.animator?.flows?.[0]?.streams;
        streams?.[1]?.steps?.push({ name: 'lost', timeline: 'nope' });
        streams?.push({ name: 'other', steps: [{ name: 'taken', timeline: 'ring' }] });
        const plan = planOf(plain(doc));
        expect(plan.units.flatMap(u => u.steps.map(s => s.id))).toEqual([k('bell', 'shine'), k('bell', 'idle'), k('bell', 'hover'), k('bell', 'press'),
            k('bell', 'calm'), k('bell', 'ringing'), k('bell', 'shown')]);
        expect(plan.droppedSteps).toEqual([{ timeline: 3, flowStep: k('bell', 'taken') }]);
    });

    it('a timeline whose name an earlier one has is not read; with flows, a timeline no flow plays is material — it does not play (1.35)', () => {
        const doc = bell();
        doc.animator?.timelines?.push({ name: 'grow', outTime: 50 }, { name: 'spare', outTime: 500 });
        const plan = planOf(plain(doc));
        expect(plan.timelines.map(t => t.name)).toEqual([PX_DEFAULT_TIMELINE, 'grow', 'dip', 'ring', 'reveal', 'spare']);
        expect(plan.units.map(u => u.timelines)).toEqual([[0], [1, 2], [3], [4]]);
    });

    it('every named timeline\'s window by its name', () => {
        expect([...timelineWindowsOf(bell())]).toEqual([
            ['grow', { windowStart: 0, windowEnd: 150 }], ['dip', { windowStart: 0, windowEnd: 200 }],
            ['ring', { windowStart: 0, windowEnd: 1400 }], ['reveal', { windowStart: 0, windowEnd: 1000 }],
        ]);
    });

    it('two timelines and no flow: the first plays — both, side by side, when a flow has a stream for each (1.54; a story from 1.47)', () => {
        const first = planOf(plain({ type: 'svg', animator: { timelines: [{ name: 'moon', outTime: 1000 }, { name: 'sun', outTime: 500 }] }, children: [] }));
        expect(first.units.map(u => [u.flow, u.steps.map(s => s.id)])).toEqual([[undefined, ['moon']]]);
        const both = planOf(plain({ type: 'svg', animator: { flows: [{ name: 'sky', streams: [{ name: 'a', steps: [{ name: 'up', timeline: 'moon' }] }, { name: 'b', steps: [{ name: 'down', timeline: 'sun' }] }] }],
            timelines: [{ name: 'moon', outTime: 1000 }, { name: 'sun', outTime: 500 }] }, children: [] }));
        expect(both.units.map(u => [u.flow, u.stream, u.steps.map(s => s.id)])).toEqual([['sky', 'a', [k('sky', 'up')]], ['sky', 'b', [k('sky', 'down')]]]);
    });

    it('a timeline that plays by itself is a unit of its own steps: the whole of it, then one per segment (1.35)', () => {
        const c = planOf(plain({ type: 'svg', animator: {
            timelines: [{ outTime: 2000, segments: [{ name: 'intro', inTime: 0, outTime: 1000 }, { name: 'loop', inTime: 1000, outTime: 2000, iterations: 'infinite' }] }],
        }, children: [] }));
        expect(c.units[0].steps.map(s => [s.id, s.implied, s.initial])).toEqual([
            ['default', true, true], [materialKey(PX_DEFAULT_TIMELINE, 'intro'), true, false], [materialKey(PX_DEFAULT_TIMELINE, 'loop'), true, false]]);
        expect(c.units[0].steps[2].step).toMatchObject({ segment: 'loop', inTime: 1000, outTime: 2000, iterations: 'infinite' });
        // with a flow and nothing chosen, the file plays its first flow: the default timeline no flow plays is material
        const d = planOf(plain({ type: 'svg', animator: {
            timelines: [{ outTime: 2000 }, { name: 'h', outTime: 150 }, { name: 'p', outTime: 200 }],
            flows: [{ name: 'pointer', streams: [{ name: 'Stream1', steps: [{ name: 'hover', timeline: 'h' }, { name: 'press', timeline: 'p' }] }] }],
        }, children: [] }));
        expect(d.units.map(u => [u.flow, u.steps.map(s => s.id)])).toEqual([['pointer', [k('pointer', 'hover'), k('pointer', 'press')]]]);
    });

    it('a file plays ONE flow — the one it names, else its first; a chosen flow with no steps plays nothing; a flow or a stream with no name is not read (1.54)', () => {
        const doc = bell();
        doc.animator?.flows?.push({ name: 'second', streams: [{ name: 'only', steps: [{ name: 'dipping', timeline: 'dip' }] }] }, { name: 'empty' });
        expect(new Set(planOf(plain(doc)).units.map(u => u.flow))).toEqual(new Set(['bell']));
        if (doc.animator) doc.animator.playByDefault = 'second';
        expect(planOf(plain(doc)).units.map(u => [u.flow, u.stream])).toEqual([['second', 'only']]);
        if (doc.animator) doc.animator.playByDefault = 'empty';
        expect(planOf(plain(doc)).units).toEqual([]);
        const noStreamName = planOf(plain({ type: 'svg', animator: { timelines: [{ name: 't', outTime: 100 }],
            flows: [{ name: 'f', streams: [{ name: '', steps: [{ name: 'a', timeline: 't' }] }] }] }, children: [] }));
        expect(noStreamName.units).toEqual([]);
        const unnamed = planOf(plain({ type: 'svg', animator: { timelines: [{ name: 't', outTime: 100 }],
            flows: [{ name: '', streams: [{ name: 'Stream1', steps: [{ name: 'a', timeline: 't' }] }] }] }, children: [] }));
        expect(unnamed.units.map(u => [u.flow, u.steps.map(s => s.id)])).toEqual([[undefined, ['t']]]);
    });

    // the page names timelines by their names (1.36: `default` is no word for the one with no name — the player's own request
    // names that one by its empty name, PX_DEFAULT_TIMELINE); its own whole step has the id `default` (internal)
    it('the page says what plays: a flow, or timelines whole and by themselves — by their names only (1.36; one `flow` 1.54)', () => {
        const doc = bell();
        doc.animator?.flows?.push({ name: 'quiet', streams: [{ name: 'only', steps: [{ name: 'still', timeline: 'dip' }] }] });
        const prepared = plain(doc);
        expect(planUnits(prepared, { flow: 'quiet' })?.units.map(u => [u.flow, u.steps[0].id])).toEqual([['quiet', k('quiet', 'still')]]);
        expect(planUnits(prepared, { flow: 'bell' })?.units.map(u => u.stream)).toEqual(['ambient', 'pointer', 'notice', 'scrollIn']);
        // a flow and timelines beside it — a timeline one of its streams plays stays that stream's
        expect(planUnits(prepared, { flow: 'quiet', timelines: ['grow', 'dip'] })?.units.map(u => [u.flow, u.steps[0].id])).toEqual([['quiet', k('quiet', 'still')], [undefined, 'grow']]);
        const timelines = planUnits(prepared, { timelines: ['grow', PX_DEFAULT_TIMELINE] });
        expect(timelines?.units.map(u => [u.flow, u.steps.map(s => s.id)])).toEqual([[undefined, ['grow', materialKey('grow', 'idle')]], [undefined, ['default']]]);
        // `default` names no timeline of this file
        expect(planUnits(prepared, { timelines: ['default'] })?.units).toEqual([]);
        expect(planUnits(prepared, { flow: 'nope' })?.units).toEqual([]);
    });

    it('the default timeline is the one with NO name, wherever it stands; plain keyframes are its (2026-11-22)', () => {
        const doc = plain({ type: 'svg', animator: { timelines: [{ name: 'first', outTime: 300 }, { outTime: 1000 }] },
            children: [{ type: 'rect', id: 'r', x: 0, animate: { x: { keyframes: [{ time: 0, value: 0 }, { time: 1000, value: 10 }] } } }] });
        const plan = planOf(doc);
        // its name is '' (PX_DEFAULT_TIMELINE); its own whole step has the id `default`
        expect(plan.timelines.map(t => [t.name, t.isDefault])).toEqual([['first', false], [PX_DEFAULT_TIMELINE, true]]);
        // no flows, nothing chosen: the first timeline plays (1.47) — the page asks for the other
        expect(plan.units.map(u => u.steps[0].id)).toEqual(['first']);
        const both = planUnits(doc, { timelines: ['first', PX_DEFAULT_TIMELINE] });
        expect(both?.units.map(u => u.steps[0].id)).toEqual(['first', 'default']);
        const story = { type: 'svg', animator: { flows: [{ name: 'f', streams: [{ name: 's', steps: [{ name: 'whole' }] }] }], timelines: [{ name: 'first', outTime: 300 }, { outTime: 1000 }] },
            children: [{ type: 'rect', id: 'r', x: 0, animate: { x: { keyframes: [{ time: 0, value: 0 }, { time: 1000, value: 10 }] } } }] } as PxDocument;
        const onDefaultPlan = planOf(plain(story));
        expect(onDefaultPlan.units.map(u => u.steps[0].id)).toEqual([k('f', 'whole')]);
        const onDefault = stepDocumentOf(plain(story), onDefaultPlan, 0, 0, attributeOwnersOf(plain(story), onDefaultPlan));
        expect(keyframesOf(onDefault, 'r', 'x')).toEqual([[0, 0], [1000, 10]]);
    });
});

describe('transform parts written apart (`effects.transformBy`, 2026-12-21)', () => {
    /** The fish: its position moved by `right` and `down`, its turn by `down` only — a stream plays each of the two timelines. */
    const fish = (): PxDocument => ({
        type: 'svg', viewBox: '0 0 100 100',
        animator: {
            timelines: [{ name: 'right', outTime: 1000 }, { name: 'down', outTime: 1000 }],
            flows: [{ name: 'both', streams: [{ name: 'a', steps: [{ name: 'right', timeline: 'right' }] }, { name: 'b', steps: [{ name: 'down', timeline: 'down' }] }] }],
        },
        children: [{ type: 'rect', id: 'fish', width: 10, height: 10, effects: { transformBy: {
            translate: { value: [0, 0], byTimeline: [{ timeline: 'right', keyframes: [{ time: 0, value: [0, 0] }, { time: 1000, value: [50, 0] }] },
                { timeline: 'down', keyframes: [{ time: 0, value: [0, 0] }, { time: 1000, value: [0, 50] }] }] },
            rotate: { value: 0, byTimeline: [{ timeline: 'down', keyframes: [{ time: 0, value: 0 }, { time: 1000, value: 45 }] }] },
        } } }],
    });
    const claimsOf = (doc: PxDocument): Array<[string, ReadonlyArray<number>]> =>
        attributeOwnersOf(doc, planOf(doc)).filter(c => c.units.length).map(c => [c.attribute, c.units]);

    it('the authored file: each part its own — the position moved by both, the turn by one', () => {
        expect(claimsOf(prepareDocument(fish(), { stage: PxDocStage.resolved }))).toEqual([['transformBy.translate', [0, 1]], ['transformBy.rotate', [1]]]);
    });

    it('the plain document: no part counted as `transformBy.` again — its wrappers carry them', () => {
        expect(claimsOf(plain(fish())).filter(([attribute]) => attribute.startsWith('transformBy.'))).toEqual([]);
    });
});

describe('a step\'s document', () => {
    it('a stream\'s step of a whole timeline: the timeline as it is, its tracks only, no actions — the unit wires them; its flow\'s settings (1.54)', () => {
        const doc = plain(bell());
        const plan = planOf(doc);
        const shine = stepDocumentOf(doc, plan, 0, 0, attributeOwnersOf(doc, plan));
        expect(shine.animator?.timelines).toEqual([{ outTime: 4000, iterations: 'infinite' }]);
        expect(shine.animator?.flows).toMatchObject([{ streams: [{ steps: [{}] }] }]);
        expect(getAnimatorConfig(shine)?.whenIdle).toBeUndefined();
        expect(shine.animator?.actions).toBeUndefined();
        expect(Object.keys(nodeById(shine, 'shine')?.animate ?? {})).toEqual(['x']);
        expect(nodeById(shine, 'bg')?.animate).toBeUndefined();
        expect(unitConfigOf(doc, plan.units[0], plan).animator?.actions).toEqual([{ name: 'flow.start', triggers: [{ event: 'load' }] }, { name: 'flow.pause', with: { flow: 'bell' }, triggers: [{ event: 'hoverOut' }] }]);
    });

    it('two streams side by side: each step\'s document carries its flow\'s delay and When idle (1.54)', () => {
        const doc: PxDocument = {
            type: 'svg', viewBox: '0 0 10 10',
            animator: {
                timelines: [{ name: 'ta', outTime: 1000 }, { name: 'tb', outTime: 1000 }],
                flows: [{ name: 'f', delay: 200, whenIdle: 'firstFrame', streams: [
                    { name: 'a', steps: [{ name: 'one', timeline: 'ta' }] },
                    { name: 'b', steps: [{ name: 'two', timeline: 'tb' }] },
                ] }],
            },
            children: [],
        };
        const plan = planOf(doc);
        const said = (unit: number): Array<unknown> => {
            const config = getAnimatorConfig(stepDocumentOf(doc, plan, unit, 0, attributeOwnersOf(doc, plan)));
            return [config?.delay, config?.whenIdle];
        };
        expect([said(0), said(1)]).toEqual([[200, 'firstFrame'], [200, 'firstFrame']]);
    });

    // RULE 4 (2026-12-05): a segment takes HOW its timeline plays (speed, ends), not HOW OFTEN — its loop, direction and delay are
    // its own, else once, forward, none; a step of the whole timeline repeats as its timeline does. The delay is the flow's (1.54)
    it('rule 4: a segment\'s step repeats only as it says; a whole-timeline step as its timeline; the flow\'s delay is waited by a start, not on the way from step to step', () => {
        const doc: PxDocument = {
            type: 'svg', viewBox: '0 0 10 10',
            animator: {
                timelines: [{
                    outTime: 2000, iterations: 'infinite', iterationDirection: 'alternate', playbackSpeed: 2, whenFinished: 'jumpToStart',
                    segments: [
                        { name: 'bare', inTime: 0, outTime: 1000 },
                        // 1.46: a segment says repeats and direction only — its `delay` (50 until then) is gone
                        { name: 'own', inTime: 1000, outTime: 2000, iterations: 3, iterationDirection: 'reverse' },
                    ],
                }],
                flows: [{ name: 'f', delay: 300, streams: [{ name: 'Stream1', steps: [{ name: 'bare', segment: 'bare' }, { name: 'own', segment: 'own' }, { name: 'whole' }] }] }],
            },
            children: [],
        };
        const plan = planOf(doc);
        const claims = attributeOwnersOf(doc, plan);
        const said = (i: number): Array<unknown> => {
            const t: unknown = stepDocumentOf(doc, plan, 0, i, claims).animator?.timelines?.[0];
            return isRecord(t) ? [t.iterations, t.iterationDirection, t.playbackSpeed, t.whenFinished] : [];
        };
        expect([said(0), said(1), said(2)]).toEqual([
            [undefined, undefined, 2, 'jumpToStart'],
            [3, 'reverse', 2, 'jumpToStart'],
            ['infinite', 'alternate', 2, 'jumpToStart'],
        ]);
        const delayOf = (fromRest: boolean): unknown => getAnimatorConfig(stepDocumentOf(doc, plan, 0, 1, claims, false, fromRest))?.delay;
        expect([delayOf(true), delayOf(false)]).toEqual([300, undefined]);
        expect(switchStepsOf(plan.units[0], plan).map(s => s.endless)).toEqual([false, false, true]);
    });

    it('a step on another timeline: its part and settings, its own track only — an attribute with no track there has no entry', () => {
        const doc = plain(bell());
        const plan = planOf(doc);
        const claims = attributeOwnersOf(doc, plan);
        const press = stepDocumentOf(doc, plan, 1, 2, claims);
        // its end goes on (an action): the stream's — the playback holds
        expect(press.animator?.timelines).toEqual([{ outTime: 200, whenFinished: 'hold' }]);
        expect(keyframesOf(press, 'bg', 'width')).toEqual([[0, 10], [200, 20]]);
        expect(keyframesOf(press, 'bg', 'opacity')).toBeUndefined();
        // a step of no length holds its first frame: a part one millisecond long
        expect(stepDocumentOf(doc, plan, 1, 0, claims).animator?.timelines?.[0]).toMatchObject({ inTime: 0, outTime: 1, iterations: 1 });
        // 1.29: the press's "at its end, go to hover" is the flow's entry too
        expect(unitConfigOf(doc, plan.units[1], plan).animator?.actions).toEqual([
            { name: 'flow.start', triggers: [{ event: 'load' }] }, { name: 'flow.goTo', with: { flow: 'bell', step: 'hover' }, triggers: [{ event: 'hoverIn' }] },
            { name: 'flow.pause', with: { flow: 'bell' }, triggers: [{ event: 'hoverOut' }] },
            { name: 'flow.goTo', with: { flow: 'bell', step: 'hover' }, triggers: [{ event: 'flowStep.finished' }], when: { flowStep: { flow: 'bell', step: 'press' } } },
        ]);
    });

    it('the shared animations of the pre-rendered path are promoted too — each step its own timeline\'s track', () => {
        const doc = bell();
        doc.children?.push({ type: 'rect', id: 'chip', width: 3 });
        if (doc.animator) {
            doc.animator.definitions = { animations: {
                chipGrow: { width: { byTimeline: [{ timeline: 'dip', keyframes: [{ time: 0, value: 6 }, { time: 200, value: 9 }] }] } },
                chipShine: { opacity: { keyframes: [{ time: 0, value: 0 }, { time: 4000, value: 1 }] } },
            } };
            doc.animator.bindings = [{ element: '#chip', animateWith: ['chipGrow', 'chipShine'] }];
        }
        const prepared = plain(doc);
        const plan = planOf(prepared);
        const claims = attributeOwnersOf(prepared, plan);
        const animationsOf = (d: PxDocument): Record<string, unknown> => {
            const a: unknown = d.animator?.definitions?.animations;
            return isRecord(a) ? a : {};
        };
        const shine = animationsOf(stepDocumentOf(prepared, plan, 0, 0, claims));
        expect(isRecord(shine.chipShine) && 'opacity' in shine.chipShine).toBe(true);    // the default timeline's
        expect(isRecord(shine.chipGrow) && 'width' in shine.chipGrow).toBe(false);       // on `dip`: not this step's
        const press = animationsOf(stepDocumentOf(prepared, plan, 1, 2, claims));
        const w = isRecord(press.chipGrow) ? press.chipGrow.width : undefined;
        expect(isRecord(w) && Array.isArray(w.keyframes) ? w.keyframes.map(kf => isRecord(kf) ? [kf.time, kf.value] : kf) : undefined)
            .toEqual([[0, 6], [200, 9]]);
    });

    it('a timeline with a name is reached by its tracks — alone in the file (a file written by hand; 1.40 spells it with plain keyframes), and as a flow\'s step', () => {
        const track = { byTimeline: [{ timeline: 'main', keyframes: [{ time: 0, value: 0 }, { time: 500, value: 50 }] }] };
        const alone = plain({ type: 'svg', animator: { timelines: [{ name: 'main', outTime: 500 }] }, children: [{ type: 'rect', id: 'r', x: 0, animate: { x: track } }] });
        const solo = planOf(alone);
        expect(solo.units.map(u => u.steps.map(s => s.id))).toEqual([['main']]);
        expect(keyframesOf(stepDocumentOf(alone, solo, 0, 0, attributeOwnersOf(alone, solo)), 'r', 'x')).toEqual([[0, 0], [500, 50]]);
        const machines = plain({
            type: 'svg',
            animator: {
                timelines: [{ name: 'main', outTime: 500 }, { name: 'other', outTime: 300 }],
                flows: [{ name: 'm', streams: [{ name: 'm1', steps: [{ name: 'a', timeline: 'main' }] }, { name: 'm2', steps: [{ name: 'b', timeline: 'other' }] }] }],
            },
            children: [{ type: 'rect', id: 'r', x: 0, animate: { x: track } }],
        });
        const plan = planOf(machines);
        expect(keyframesOf(stepDocumentOf(machines, plan, 0, 0, attributeOwnersOf(machines, plan)), 'r', 'x')).toEqual([[0, 0], [500, 50]]);
    });

    it('the actions go to their unit: a named stream\'s `next`, a start and a pause to every stream of the flow; a scroll stream hears none', () => {
        const doc = plain(bell());
        const plan = planOf(doc);
        expect(unitConfigOf(doc, plan.units[2], plan).animator?.actions).toEqual([
            { name: 'flow.start', triggers: [{ event: 'load' }] },
            { name: 'flow.goTo', with: { flow: 'bell', step: 'ringing' }, triggers: [{ event: 'click' }] },
            { name: 'flow.next', with: { flow: 'bell', stream: 'notice' }, triggers: [{ event: 'keyDown' }] },
            { name: 'flow.pause', with: { flow: 'bell' }, triggers: [{ event: 'hoverOut' }] },
        ]);
        expect(unitConfigOf(doc, plan.units[3], plan).animator?.actions).toBeUndefined();   // scroll: no list
        expect(stepDocumentOf(doc, plan, 3, 0, attributeOwnersOf(doc, plan)).animator?.timelines?.[0]).toMatchObject({ type: 'scroll', outTime: 1000 });
    });

    it('one of two streams\' ends: a next names its stream — the other stream\'s step does not go on by it (1.54)', () => {
        const base = bell();
        const next = (stream?: string) => ({ name: 'flow.next' as const, with: { flow: 'bell', ...(stream ? { stream } : {}) }, triggers: [{ event: 'flowStep.finished' as const }],
            when: { flowStep: { flow: 'bell', step: 'hover' } } });
        const endsOf = (stream?: string): Array<number> => {
            const doc = plain({ ...base, animator: { ...base.animator, actions: [next(stream)] } });
            const plan = planOf(doc);
            return switchStepsOf(plan.units[1], plan, getAnimatorConfig(doc)?.flatActions).map(st => st.ends.length);
        };
        expect(endsOf('pointer')).toEqual([0, 1, 0]);
        expect(endsOf('notice')).toEqual([0, 0, 0]);    // at the end of `hover`, `notice` goes on — `pointer` does not
        expect(endsOf()).toEqual([0, 0, 0]);            // names no stream of several: it moves none
    });

    it('a lone stream with one step on the file\'s one timeline is that timeline alone — its settings the timeline\'s; not once something needs the step (1.54)', () => {
        const of = (extra: Record<string, unknown>, timeline: Record<string, unknown> = {}): PxDocument => plain(JSON.parse(JSON.stringify({ type: 'svg', animator: {
            timelines: [{ outTime: 1000, ...timeline }], flows: [{ name: 'Flow1', delay: 200, whenOutOfView: 'continue', streams: [{ name: 'Stream1', steps: [{ name: 'Timeline1' }] }] }], ...extra }, children: [] })));
        const alone = of({ actions: [{ name: 'flow.start', with: { flow: 'Flow1' }, triggers: [{ event: 'load' }] }] });
        expect(planUnits(alone)).toBeUndefined();
        expect(getAnimatorConfig(alone)).toMatchObject({ delay: 200, whenOutOfView: 'continue', duration: 1000 });
        const needs = (entry: Record<string, unknown>): number | undefined => planUnits(of({ actions: [entry] }))?.units.length;
        expect(needs({ name: 'flow.goTo', with: { flow: 'Flow1', step: 'Timeline1' }, triggers: [{ event: 'click' }] })).toBe(1);
        expect(needs({ name: 'flow.start', triggers: [{ event: 'flowStep.finished' }] })).toBe(1);
        expect(needs({ name: 'flow.start', with: { flow: 'Other' }, triggers: [{ event: 'load' }] })).toBe(1);
        expect(needs({ name: 'flow.pause', triggers: [{ event: 'click' }], when: { flowStep: { flow: 'Flow1', step: 'Timeline1' } } })).toBe(1);
        expect(planUnits(of({}, { jumpTransition: { duration: 100 } }))?.units.length).toBe(1);
    });

    // 1.54: an action names a flow or a stream, never a timeline — nothing is copied per timeline any more
    it.skip('a rule naming one timeline of a flow over several is heard only while its step plays that one — "click: pause" copied per timeline acts once (2026-12-01)', () => {});

    it('the clash rule: an attribute two streams move stays with the first — a node\'s transform parts count as one', () => {
        const doc = plain({ type: 'svg', animator: {
            timelines: [{ name: 'a', outTime: 100 }, { name: 'b', outTime: 100 }],
            flows: [{ name: 'both', streams: [{ name: 'f1', steps: [{ name: 'one', timeline: 'a' }] }, { name: 'f2', steps: [{ name: 'two', timeline: 'b' }] }] },
                { name: 'flipped', streams: [{ name: 'f2', steps: [{ name: 'two', timeline: 'b' }] }, { name: 'f1', steps: [{ name: 'one', timeline: 'a' }] }] }],
        }, children: [{ type: 'rect', id: 'r', opacity: 1, animate: {
            opacity: { byTimeline: [{ timeline: 'a', keyframes: [{ time: 0, value: 0 }, { time: 100, value: 1 }] }, { timeline: 'b', keyframes: [{ time: 0, value: 1 }, { time: 100, value: 0 }] }] },
            scale: { byTimeline: [{ timeline: 'a', keyframes: [{ time: 0, value: [1, 1] }, { time: 100, value: [2, 2] }] }] },
            rotate: { byTimeline: [{ timeline: 'b', keyframes: [{ time: 0, value: 0 }, { time: 100, value: 90 }] }] },
        } }] });
        const plan = planOf(doc);
        const claims = attributeOwnersOf(doc, plan);
        expect(claims.filter(c => c.units.length > 1).map(c => c.attribute).sort()).toEqual(['opacity', 'transform']);
        const second = stepDocumentOf(doc, plan, 1, 0, claims);
        expect(nodeById(second, 'r')?.animate).toBeUndefined();          // f2 owns nothing here: f1 moves both
        // the streams' order turns the winner
        const flipped = planUnits(doc, { flow: 'flipped' });
        if (!flipped) throw new Error('no plan');
        const first = stepDocumentOf(doc, flipped, 0, 0, attributeOwnersOf(doc, flipped));
        // f2 owns both now: its own tracks play (the opacity, the rotation); `scale` has no track on its timeline
        expect(Object.keys(nodeById(first, 'r')?.animate ?? {}).sort()).toEqual(['opacity', 'rotate']);
    });

    // 2026-11-24 (F2): a pre-rendered file has no tree — the shared animations a binding plays are claimed by the element
    it('the clash rule on a pre-rendered file: by the binding\'s element — the second stream does not move what the first does', () => {
        const doc: PxDocument = { type: 'svg', animator: {
            timelines: [{ name: 'a', outTime: 100 }, { name: 'b', outTime: 100 }],
            flows: [{ name: 'both', streams: [{ name: 'f1', steps: [{ name: 'one', timeline: 'a' }] }, { name: 'f2', steps: [{ name: 'two', timeline: 'b' }] }] },
                { name: 'flipped', streams: [{ name: 'f2', steps: [{ name: 'two', timeline: 'b' }] }, { name: 'f1', steps: [{ name: 'one', timeline: 'a' }] }] }],
            definitions: { animations: { fade: {
                opacity: { byTimeline: [{ timeline: 'a', keyframes: [{ time: 0, value: 0 }, { time: 100, value: 1 }] }, { timeline: 'b', keyframes: [{ time: 0, value: 1 }, { time: 100, value: 0 }] }] },
            } } },
            bindings: [{ element: '#r', animateWith: ['fade'] }],
        } };
        const plan = planOf(doc);
        const claims = attributeOwnersOf(doc, plan);
        expect(claims.map(c => [c.element, c.attribute, c.units])).toEqual([['r', 'opacity', [0, 1]]]);
        const opacityOf = (d: PxDocument): unknown => {
            const animations = d.animator?.definitions?.animations;
            return animations && 'fade' in animations ? animations.fade?.opacity : undefined;
        };
        expect(opacityOf(stepDocumentOf(doc, plan, 0, 0, claims))).toBeDefined();
        expect(opacityOf(stepDocumentOf(doc, plan, 1, 0, claims))).toBeUndefined();   // f1 moves it: f2 does not
    });
});

// 2026-12-28: a pre-rendered SVG moves an element along a path by the browser's own `offset-path` — its transform with the same
// path stays in the file beside the `offsetDistance` track, and must not play too
describe('a pre-rendered motion path', () => {
    it('a step plays the distance along the path alone — not the transform beside it', () => {
        const doc = plain({
            type: 'svg', viewBox: '0 0 10 10',
            animator: {
                timelines: [{ name: 'Timeline1', outTime: 1000 }],
                flows: [{ name: 'Flow1', streams: [{ name: 'Stream1', steps: [{ name: 'Timeline1', timeline: 'Timeline1' }] }] }],
                definitions: { animations: { bar: {
                    transform: { alongPathMode: 'offsetPath', keyframes: [{ time: 0, value: { translate: [0, 0] }, tangentOut: [3, -5] }, { time: 1000, value: { translate: [6, 0] } }] },
                    offsetDistance: { keyframes: [{ time: 0, value: 0 }, { time: 1000, value: 1 }] },
                } } },
                bindings: [{ element: '#bar', animateWith: ['bar'] }],
            },
        });
        const plan = planOf(doc);
        const animations: unknown = stepDocumentOf(doc, plan, 0, 0, attributeOwnersOf(doc, plan)).animator?.definitions?.animations;
        const bar = isRecord(animations) ? animations.bar : undefined;
        expect(isRecord(bar) ? Object.keys(bar) : undefined).toEqual(['offsetDistance']);
    });
});

// 1.39 (2026-12-06): a local value — `value` on a `byTimeline` entry — is a track that holds it, so the step on its timeline
// plays it and the attribute is claimed there as by keyframes
describe('a local value on a timeline', () => {
    it('the step on its timeline holds it over the whole step; the step on another timeline has no entry for it', () => {
        const doc = plain({
            type: 'svg', viewBox: '0 0 10 10',
            animator: {
                timelines: [{ name: 't1', outTime: 1000 }, { name: 't2', outTime: 1000 }],
                flows: [{ name: 'f', streams: [{ name: 'Stream1', steps: [{ name: 'one', timeline: 't1' }, { name: 'two', timeline: 't2' }] }] }],
            },
            children: [{ type: 'rect', id: 'r', width: 10, height: 10, animate: { width: { byTimeline: [{ timeline: 't2', value: 30 }] } } }],
        });
        const plan = planOf(doc);
        const claims = attributeOwnersOf(doc, plan);
        expect(keyframesOf(stepDocumentOf(doc, plan, 0, 1, claims), 'r', 'width')).toEqual([[0, 30]]);
        expect(keyframesOf(stepDocumentOf(doc, plan, 0, 0, claims), 'r', 'width')).toBeUndefined();
    });
});
