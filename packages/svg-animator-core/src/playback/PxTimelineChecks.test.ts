/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// The checks of timelines, segments, flows and flow steps (2026-11-20; flows 2026-11-22; 1.35) — a clean file, then one
// mistake at a time.

import { describe, expect, it } from 'vitest';
import type { PxDocument } from '../format/PxAnimatorTypes';
import { PX_DEFAULT_TIMELINE } from '../format/PxAnimatorConstants';
import { PxTimelineIssueKind, timelineIssues } from './PxTimelineChecks';

/** The flow `pointer` (idle · press on `grow` + `dip`), a `notice` flow on `ring`, the scroll `reveal` and the shine's
 *  default timeline no flow plays (material). */
function bell(): PxDocument {
    return {
        type: 'svg', viewBox: '0 0 100 100',
        animator: {
            // 1.47: both flows play — a story of the two, chosen
            playByDefault: { story: 'bell' },
            stories: [{ name: 'bell', flows: ['pointer', 'notice'] }],
            timelines: [
                { outTime: 4000, iterations: 'infinite' },
                { name: 'grow', outTime: 150, segments: [{ name: 'idle', inTime: 0, outTime: 0 }] },
                { name: 'dip', outTime: 200 },
                { name: 'ring', outTime: 1400 },
                { name: 'reveal', type: 'scroll', outTime: 1000 },
            ],
            flows: [
                { name: 'pointer', steps: [{ name: 'idle', timeline: 'grow', segment: 'idle' }, { name: 'press', timeline: 'dip' }] },
                { name: 'notice', steps: [{ name: 'ringing', timeline: 'ring' }] },
            ],
            actions: [
                { name: 'timeline.start', triggers: [{ event: 'load' }] },
                { name: 'flow.next', with: { flow: 'notice' }, triggers: [{ event: 'keyDown' }] },
                { name: 'timeline.pause', with: { timeline: 'ring' }, triggers: [{ event: 'hoverOut' }] },
            ],
        },
        children: [
            { type: 'rect', id: 'shine', animate: { x: { keyframes: [{ time: 0, value: 0 }, { time: 4000, value: 40 }] } } },
            { type: 'rect', id: 'bg', animate: {
                opacity: { byTimeline: [{ timeline: 'grow', keyframes: [{ time: 0, value: 1 }] }, { timeline: 'dip', keyframes: [{ time: 0, value: 0.5 }] }] },
                translate: { byTimeline: [{ timeline: 'grow', keyframes: [{ time: 0, value: [0, 0] }] }] },
                scale: { byTimeline: [{ timeline: 'dip', keyframes: [{ time: 0, value: [1, 1] }] }] },
            } },
        ],
    };
}

// the fixtures below keep a timeline with no name beside named ones on purpose (the older spelling, still played): its own
// finding, `unnamedAmongSeveral`, is checked in its own case at the end
const kinds = (doc: PxDocument) => timelineIssues(doc).filter(i => i.kind !== PxTimelineIssueKind.unnamedAmongSeveral)
    .map(i => [i.kind, i.key ?? i.attribute ?? '', i.id ?? '', i.at ?? '']);

describe('timeline checks', () => {
    it('the bell file is clean — a flow over several timelines, its transform parts on two of them', () => {
        // its timeline with no name is the older spelling — that finding aside (see `kinds`), it is clean
        expect(kinds(bell())).toEqual([]);
    });

    // 2026-11-22: the timeline with no name is called '' (PX_DEFAULT_TIMELINE), no longer `default`
    it('a repeated timeline, flow or segment name — two timelines with no name are two default ones', () => {
        const doc = bell();
        const grow = doc.animator?.timelines?.[1];
        if (grow && grow.type !== 'scroll') grow.segments?.push({ name: 'idle', inTime: 0, outTime: 10 });
        doc.animator?.timelines?.push({ name: 'grow' }, { outTime: 10 });
        doc.animator?.flows?.push({ name: 'notice' });
        expect(kinds(doc)).toEqual([
            [PxTimelineIssueKind.idDuplicate, 'segments', 'idle', 'grow'],
            [PxTimelineIssueKind.idDuplicate, 'timelines', 'grow', ''],
            [PxTimelineIssueKind.idDuplicate, 'timelines', PX_DEFAULT_TIMELINE, ''],
            [PxTimelineIssueKind.idDuplicate, 'flows', 'notice', ''],
        ]);
    });

    it('a timeline whose name is `default` is an ordinary one — no repeated name beside the one with no name (2026-11-22)', () => {
        const doc = bell();
        doc.animator?.timelines?.push({ name: 'default', outTime: 10 });
        expect(kinds(doc)).toEqual([]);
    });

    it('references that name nothing: a step\'s timeline and segment, a flow\'s start, a rule\'s timeline and flow, a track\'s timeline', () => {
        const doc = bell();
        doc.animator?.flows?.[0]?.steps?.push({ name: 'lost', timeline: 'nope' }, { name: 'missing', timeline: 'grow', segment: 'nope4' });
        if (doc.animator?.flows?.[1]) doc.animator.flows[1].initialStep = 'nope5';
        doc.animator?.actions?.push({ name: 'timeline.stop', with: { timeline: 'nope2' }, triggers: [{ event: 'click' }] },
            { name: 'flow.next', with: { flow: 'gone' }, triggers: [{ event: 'click' }] });
        doc.children?.push({ type: 'rect', id: 'stray', animate: { x: { byTimeline: [{ timeline: 'nope3', keyframes: [{ time: 0, value: 1 }] }] } } });
        expect(kinds(doc)).toEqual([
            [PxTimelineIssueKind.referenceNotFound, 'timeline', 'nope', 'pointer › lost'],
            [PxTimelineIssueKind.referenceNotFound, 'segment', 'nope4', 'pointer › missing'],
            [PxTimelineIssueKind.referenceNotFound, 'initialStep', 'nope5', 'notice'],
            [PxTimelineIssueKind.referenceNotFound, 'timeline', 'nope2', 'timeline.stop'],
            [PxTimelineIssueKind.referenceNotFound, 'flow', 'gone', 'flow.next'],
            [PxTimelineIssueKind.referenceNotFound, 'timeline', 'nope3', 'stray'],
        ]);
    });

    it('one timeline in two flows; a step on a PART of the scroll timeline (the whole of it is a step)', () => {
        const doc = bell();
        const reveal = doc.animator?.timelines?.[4];
        // a scroll timeline has no segments in the schema — a file that writes one anyway is told the step is not read
        if (reveal) Object.assign(reveal, { segments: [{ name: 'half', inTime: 0, outTime: 500 }] });
        doc.animator?.flows?.[1]?.steps?.push({ name: 'taken', timeline: 'grow' });
        doc.animator?.flows?.[0]?.steps?.push({ name: 'scrolled', timeline: 'reveal', segment: 'half' });
        expect(kinds(doc)).toEqual([
            [PxTimelineIssueKind.partOfScrollTimeline, '', 'reveal', 'pointer › scrolled'],
            [PxTimelineIssueKind.timelineShared, '', 'grow', 'notice › taken'],
        ]);
    });

    it('a flow with no name; a story with no name, a story twice; what a story and the choice name the file lacks (1.47; a rule on a parked flow until then)', () => {
        const doc = bell();
        doc.animator?.flows?.push({ name: '', steps: [{ name: 'a', timeline: 'dip' }] });
        doc.animator?.stories?.push({ name: '' }, { name: 'bell' }, { name: 'gone', flows: ['nope'], timelines: ['lost'] });
        if (doc.animator) doc.animator.playByDefault = { flow: 'missing' };
        expect(kinds(doc)).toEqual([
            [PxTimelineIssueKind.flowUnnamed, 'flows', '', ''],
            [PxTimelineIssueKind.storyUnnamed, 'stories', '', ''],
            [PxTimelineIssueKind.idDuplicate, 'stories', 'bell', ''],
            [PxTimelineIssueKind.referenceNotFound, 'flow', 'nope', 'gone'],
            [PxTimelineIssueKind.referenceNotFound, 'timeline', 'lost', 'gone'],
            [PxTimelineIssueKind.referenceNotFound, 'flow', 'missing', 'playByDefault'],
        ]);
    });

    it('a story\'s timeline one of its flows plays — the flow keeps it (1.47)', () => {
        const doc = bell();
        doc.animator?.stories?.[0]?.flows?.splice(1);
        doc.animator?.stories?.[0] && (doc.animator.stories[0].timelines = ['dip', 'ring']);
        expect(kinds(doc)).toEqual([[PxTimelineIssueKind.timelineShared, '', 'dip', 'dip']]);
    });

    it('an attribute two flows move — `pointer` and `notice`; transform parts count as one', () => {
        const doc = bell();
        doc.children?.push({ type: 'rect', id: 'mixed', animate: {
            opacity: { byTimeline: [{ timeline: 'grow', keyframes: [{ time: 0, value: 1 }] }, { timeline: 'ring', keyframes: [{ time: 0, value: 0 }] }] },
            rotate: { byTimeline: [{ timeline: 'dip', keyframes: [{ time: 0, value: 0 }, { time: 200, value: 90 }] }] },
            scale: { byTimeline: [{ timeline: 'ring', keyframes: [{ time: 0, value: [2, 2] }] }] },
        } });
        expect(kinds(doc)).toEqual([
            [PxTimelineIssueKind.attributeSplit, 'opacity', '', 'mixed'],
            [PxTimelineIssueKind.attributeSplit, 'transform', '', 'mixed'],
        ]);
    });

    // 2026-12-21: parts written apart (`effects.transformBy`) play apart — each its own wrapper, the first unit keeps it; the
    // warning said nothing about them (it read `animate` only)
    it('transform parts written apart (`effects.transformBy`): each part its own — a part two flows move is named', () => {
        const doc = bell();
        doc.children?.push({ type: 'rect', id: 'fish', effects: { transformBy: {
            translate: { value: [0, 0], byTimeline: [{ timeline: 'grow', keyframes: [{ time: 0, value: [0, 0] }] }, { timeline: 'ring', keyframes: [{ time: 0, value: [5, 0] }] }] },
            rotate: { value: 0, byTimeline: [{ timeline: 'ring', keyframes: [{ time: 0, value: 0 }, { time: 200, value: 90 }] }] },
            scale: { value: [1, 1], byTimeline: [{ timeline: 'grow', keyframes: [{ time: 0, value: [1, 1] }] }, { timeline: 'dip', keyframes: [{ time: 0, value: [2, 2] }] }] },
        } } });
        expect(kinds(doc)).toEqual([[PxTimelineIssueKind.attributeSplit, 'transformBy.translate', '', 'fish']]);
    });

    it('plain keyframes beside byTimeline are the default timeline\'s — no finding (2026-11-22); with no default timeline, a finding', () => {
        const doc = bell();
        doc.children?.push({ type: 'rect', id: 'both', animate: {
            x: { keyframes: [{ time: 0, value: 0 }], byTimeline: [{ timeline: 'grow', keyframes: [{ time: 0, value: 1 }] }] },
        } });
        expect(kinds(doc).filter(k => k[3] === 'both')).toEqual([]);
        // several timelines, all named: plain keyframes are nobody's (a single named one takes them — 1.40, below)
        const named: PxDocument = { type: 'svg', animator: { timelines: [{ name: 'one', outTime: 100 }, { name: 'two', outTime: 100 }] },
            children: [{ type: 'rect', id: 'r', animate: { x: { keyframes: [{ time: 0, value: 0 }, { time: 100, value: 1 }] } } }] };
        expect(kinds(named)).toEqual([[PxTimelineIssueKind.keyframesWithoutDefault, 'x', '', 'r']]);
    });

    it('the file\'s only timeline, named or not, takes plain keyframes and left-out references — no finding (1.40, 2026-12-08)', () => {
        const only: PxDocument = { type: 'svg', animator: { timelines: [{ name: 'intro', outTime: 100, segments: [{ name: 'in', inTime: 0, outTime: 50 }] }],
            flows: [{ name: 'Flow', steps: [{ name: 'a', segment: 'in' }] }] },
            children: [{ type: 'rect', id: 'r', animate: { x: { keyframes: [{ time: 0, value: 0 }, { time: 100, value: 1 }] } } }] };
        expect(kinds(only)).toEqual([]);
    });

    it('several timelines, one with no name: a finding — with several, every timeline is named (2026-11-26); one timeline: none', () => {
        const unnamed = (doc: PxDocument) => timelineIssues(doc).filter(i => i.kind === PxTimelineIssueKind.unnamedAmongSeveral);
        expect(unnamed(bell()).map(i => [i.key, i.id])).toEqual([['timelines', '']]);
        const allNamed: PxDocument = { type: 'svg', animator: { timelines: [{ name: 'Timeline1', outTime: 100 }, { name: 'Timeline2', outTime: 100 }] } };
        expect(unnamed(allNamed)).toEqual([]);
        const one: PxDocument = { type: 'svg', animator: { timelines: [{ outTime: 100 }] } };
        expect(unnamed(one)).toEqual([]);
    });
});

describe('a timeline its currentTime moves (1.53)', () => {
    it('the clock\'s keys on it and a flow\'s step on it are reported — not read', () => {
        const json: unknown = JSON.parse(JSON.stringify({
            type: 'svg', viewBox: '0 0 10 10',
            animator: {
                timelines: [{ name: 'bar', currentTime: 400, iterations: 3, playbackSpeed: 2, segments: [] }, { name: 'spin' }],
                flows: [{ name: 'F', steps: [{ name: 'a', timeline: 'bar' }, { name: 'b', timeline: 'spin' }] }],
            },
            children: [],
        }));
        const issues = timelineIssues(json as PxDocument);
        expect(issues.filter(i => i.kind === PxTimelineIssueKind.clockKeyNotRead).map(i => [i.key, i.id])).toEqual([['playbackSpeed', 'bar'], ['iterations', 'bar']]);
        expect(issues.filter(i => i.kind === PxTimelineIssueKind.stepOnDrivenTimeline).map(i => [i.id, i.at])).toEqual([['bar', expect.stringContaining('a')]]);
    });
});
