/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// The checks of timelines, segments, flows and flow steps (2026-11-20; flows 2026-11-22; 1.35) — a clean file, then one
// mistake at a time.

import { describe, expect, it } from 'vitest';
import type { PxDocument } from '../format/PxAnimatorTypes';
import { getAnimatorConfig, PX_DEFAULT_TIMELINE } from '../format/PxAnimatorConstants';
import { PxTimelineIssueKind, timelineIssues } from './PxTimelineChecks';

/** One flow `bell`: the stream `pointer` (idle · press on `grow` + `dip`) and the stream `notice` on `ring`; the scroll `reveal` and
 *  the shine's default timeline no step plays (material). */
function bell(): PxDocument {
    return {
        type: 'svg', viewBox: '0 0 100 100',
        animator: {
            timelines: [
                { outTime: 4000, iterations: 'infinite' },
                { name: 'grow', outTime: 150, segments: [{ name: 'idle', inTime: 0, outTime: 0 }] },
                { name: 'dip', outTime: 200 },
                { name: 'ring', outTime: 1400 },
                { name: 'reveal', type: 'scroll', outTime: 1000 },
            ],
            flows: [{ name: 'bell', streams: [
                { name: 'pointer', steps: [{ name: 'idle', timeline: 'grow', segment: 'idle' }, { name: 'press', timeline: 'dip' }] },
                { name: 'notice', steps: [{ name: 'ringing', timeline: 'ring' }] },
            ] }],
            actions: [
                { name: 'flow.start', triggers: [{ event: 'load' }] },
                { name: 'flow.next', with: { flow: 'bell', stream: 'notice' }, triggers: [{ event: 'keyDown' }] },
                { name: 'flow.pause', with: { flow: 'bell' }, triggers: [{ event: 'hoverOut' }] },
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
    it('the bell file is clean — a stream over several timelines, its transform parts on two of them', () => {
        // its timeline with no name is the older spelling — that finding aside (see `kinds`), it is clean
        expect(kinds(bell())).toEqual([]);
    });

    // 2026-11-22: the timeline with no name is called '' (PX_DEFAULT_TIMELINE), no longer `default`
    it('a repeated timeline, flow, stream or segment name — two timelines with no name are two default ones', () => {
        const doc = bell();
        const grow = doc.animator?.timelines?.[1];
        if (grow && grow.type !== 'scroll') grow.segments?.push({ name: 'idle', inTime: 0, outTime: 10 });
        doc.animator?.timelines?.push({ name: 'grow' }, { outTime: 10 });
        doc.animator?.flows?.push({ name: 'bell', streams: [{ name: 'a' }] });
        doc.animator?.flows?.[0]?.streams?.push({ name: 'notice' });
        expect(kinds(doc)).toEqual([
            [PxTimelineIssueKind.idDuplicate, 'segments', 'idle', 'grow'],
            [PxTimelineIssueKind.idDuplicate, 'timelines', 'grow', ''],
            [PxTimelineIssueKind.idDuplicate, 'timelines', PX_DEFAULT_TIMELINE, ''],
            [PxTimelineIssueKind.idDuplicate, 'flows', 'bell', ''],
            [PxTimelineIssueKind.idDuplicate, 'streams', 'notice', 'bell'],
        ]);
    });

    it('a timeline whose name is `default` is an ordinary one — no repeated name beside the one with no name (2026-11-22)', () => {
        const doc = bell();
        doc.animator?.timelines?.push({ name: 'default', outTime: 10 });
        expect(kinds(doc)).toEqual([]);
    });

    it('references that name nothing: a step\'s timeline and segment, a stream\'s start, an action\'s stream and flow, a track\'s timeline', () => {
        const doc = bell();
        const streams = doc.animator?.flows?.[0]?.streams;
        streams?.[0]?.steps?.push({ name: 'lost', timeline: 'nope' }, { name: 'missing', timeline: 'grow', segment: 'nope4' });
        // a step of ANOTHER stream is no start of this one (1.54)
        if (streams?.[1]) streams[1].initialStep = 'press';
        doc.animator?.actions?.push({ name: 'flow.previous', with: { flow: 'bell', stream: 'nope2' }, triggers: [{ event: 'click' }] },
            { name: 'flow.next', with: { flow: 'gone' }, triggers: [{ event: 'click' }] });
        doc.children?.push({ type: 'rect', id: 'stray', animate: { x: { byTimeline: [{ timeline: 'nope3', keyframes: [{ time: 0, value: 1 }] }] } } });
        expect(kinds(doc)).toEqual([
            [PxTimelineIssueKind.referenceNotFound, 'timeline', 'nope', 'bell › lost'],
            [PxTimelineIssueKind.referenceNotFound, 'segment', 'nope4', 'bell › missing'],
            [PxTimelineIssueKind.referenceNotFound, 'initialStep', 'press', 'bell › notice'],
            [PxTimelineIssueKind.referenceNotFound, 'stream', 'nope2', 'flow.previous'],
            [PxTimelineIssueKind.referenceNotFound, 'flow', 'gone', 'flow.next'],
            [PxTimelineIssueKind.referenceNotFound, 'timeline', 'nope3', 'stray'],
        ]);
    });

    it('one timeline in two streams; a step on a PART of the scroll timeline (the whole of it is a step)', () => {
        const doc = bell();
        const reveal = doc.animator?.timelines?.[4];
        // a scroll timeline has no segments in the schema — a file that writes one anyway is told the step is not read
        if (reveal) Object.assign(reveal, { segments: [{ name: 'half', inTime: 0, outTime: 500 }] });
        doc.animator?.flows?.[0]?.streams?.[1]?.steps?.push({ name: 'taken', timeline: 'grow' });
        doc.animator?.flows?.[0]?.streams?.[0]?.steps?.push({ name: 'scrolled', timeline: 'reveal', segment: 'half' });
        expect(kinds(doc)).toEqual([
            [PxTimelineIssueKind.partOfScrollTimeline, '', 'reveal', 'bell › scrolled'],
            [PxTimelineIssueKind.timelineShared, '', 'grow', 'bell › taken'],
        ]);
    });

    it('a flow with no name, with no stream; a stream with no name; a choice the file lacks; a move naming no stream of several (1.54)', () => {
        const doc = bell();
        doc.animator?.flows?.push({ name: '', streams: [{ name: 's', steps: [{ name: 'a', timeline: 'dip' }] }] }, { name: 'hollow' });
        doc.animator?.flows?.[0]?.streams?.push({ name: '' });
        doc.animator?.actions?.push({ name: 'flow.next', with: { flow: 'bell' }, triggers: [{ event: 'click' }] });
        if (doc.animator) doc.animator.playByDefault = 'missing';
        expect(kinds(doc)).toEqual([
            [PxTimelineIssueKind.flowUnnamed, 'flows', '', ''],
            [PxTimelineIssueKind.streamUnnamed, 'streams', '', 'bell'],
            [PxTimelineIssueKind.flowWithoutStream, 'streams', 'hollow', ''],
            [PxTimelineIssueKind.streamNotNamed, 'stream', 'bell', 'flow.next'],
            [PxTimelineIssueKind.referenceNotFound, 'flow', 'missing', 'playByDefault'],
        ]);
    });

    // 1.54: no stories — a timeline two streams play is the case above ("one timeline in two streams")
    it.skip('a story\'s timeline one of its flows plays — the flow keeps it (1.47)', () => {});

    it('an attribute two streams move — `pointer` and `notice`; transform parts count as one', () => {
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
    it('transform parts written apart (`effects.transformBy`): each part its own — a part two streams move is named', () => {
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
            flows: [{ name: 'Flow', streams: [{ name: 'Stream1', steps: [{ name: 'a', segment: 'in' }] }] }] },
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
    // 1.58: the one step of its stream is reported too — it plays as it did; the timeline is a stream by itself
    it('the clock\'s keys on it, and a step on it, are reported; a stream that is the timeline itself is not (1.58)', () => {
        const json: unknown = JSON.parse(JSON.stringify({
            type: 'svg', viewBox: '0 0 10 10',
            animator: {
                timelines: [{ name: 'bar', currentTime: 400, iterations: 3, playbackSpeed: 2, segments: [] }, { name: 'spin' }],
                flows: [{ name: 'F', streams: [{ name: 'Stream1', steps: [{ name: 'a', timeline: 'bar' }, { name: 'b', timeline: 'spin' }] }] }],
            },
            children: [],
        }));
        const issues = timelineIssues(json as PxDocument);
        expect(issues.filter(i => i.kind === PxTimelineIssueKind.clockKeyNotRead).map(i => [i.key, i.id])).toEqual([['playbackSpeed', 'bar'], ['iterations', 'bar']]);
        expect(issues.filter(i => i.kind === PxTimelineIssueKind.stepOnDrivenTimeline).map(i => [i.id, i.at])).toEqual([['bar', expect.stringContaining('a')]]);
        const own: unknown = JSON.parse(JSON.stringify({ type: 'svg', viewBox: '0 0 10 10', animator: { timelines: [{ name: 'bar', currentTime: 400 }, { name: 'spin' }],
            flows: [{ name: 'F', streams: [{ name: 'one', steps: [{ name: 'a', timeline: 'bar' }] }, { name: 'two', steps: [{ name: 'b', timeline: 'spin' }] }] }] }, children: [] }));
        expect(timelineIssues(own as PxDocument)).toEqual([{ kind: PxTimelineIssueKind.stepOnDrivenTimeline, id: 'bar', at: 'F › a' }]);
        const itself: unknown = JSON.parse(JSON.stringify({ type: 'svg', viewBox: '0 0 10 10', animator: { timelines: [{ name: 'bar', currentTime: 400 }, { name: 'spin' }],
            flows: [{ name: 'F', streams: [{ timeline: 'bar' }, { name: 'two', steps: [{ name: 'b', timeline: 'spin' }] }] }] }, children: [] }));
        expect(timelineIssues(itself as PxDocument)).toEqual([]);
    });
});

describe('iterations that end inside a pass', () => {
    it('are rounded up in the runtime view, and reported — a timeline\'s and a segment\'s; whole ones and `infinite` are not', () => {
        const of = (iterations: number | 'infinite'): PxDocument => ({ type: 'svg', animator: { timelines: [{ outTime: 100, iterations,
            segments: [{ name: 'part', inTime: 0, outTime: 50, iterations: 0.5 }] }] } });
        const found = (doc: PxDocument) => timelineIssues(doc).filter(i => i.kind === PxTimelineIssueKind.iterationsNotWhole).map(i => [i.id, i.at]);
        expect(found(of(1.5))).toEqual([['', undefined], ['part', '']]);
        expect(found(of(2))).toEqual([['part', '']]);
        expect(found(of('infinite'))).toEqual([['part', '']]);
        expect([1.5, 2, 'infinite' as const].map(n => getAnimatorConfig(of(n))?.iterations)).toEqual([2, 2, 'infinite']);
    });
});
