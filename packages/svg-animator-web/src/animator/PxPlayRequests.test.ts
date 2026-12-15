/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// What plays (1.35; 1.47) — the file's one choice (`playByDefault`; not written, its first story, flow, timeline); a PLAY REQUEST (`playFlows`, `playTimelines`, a timeline's `start()` /
// `playSegment()`, the action `timeline.playSegment`) says exactly what plays, and whatever played before stops; the calls
// on a flow's handle steer it.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSvgAnimationPlayer as createPlayer } from '../index';
import { PxDiagnosticCode, type PxActions, type PxDocument } from '@pixodesk/svg-animator-core';

/** Every player a test makes is destroyed after it — a live frame loop otherwise outlives its test's fake timers. */
const made: Array<ReturnType<typeof createPlayer>> = [];
const createSvgAnimationPlayer: typeof createPlayer = (options) => {
    const api = createPlayer(options);
    made.push(api);
    return api;
};

/** `a` moves x 0 → 30 on timeline `ta` (segments `in` 0–1000, `out` 2000–3000); `b` moves x 0 → 30 on `tb`. The flow
 *  `one` plays `ta`, the flow `two` plays `tb`; the file plays a story of both (of both timelines, with no flows) — only
 *  the first (`one`) when `parkTwo` (1.47: nothing chosen — `parked` until then). */
function doc(options: { parkTwo?: boolean; noFlows?: boolean; actions?: PxActions } = {}): PxDocument {
    const track = (timeline: string) => ({ byTimeline: [{ timeline, keyframes: [{ time: 0, value: 0 }, { time: 3000, value: 30 }] }] });
    return {
        type: 'svg', viewBox: '0 0 100 100',
        animator: {
            timelines: [
                { name: 'ta', engine: 'js', outTime: 3000, segments: [{ name: 'in', inTime: 0, outTime: 1000 }, { name: 'out', inTime: 2000, outTime: 3000 }] },
                { name: 'tb', engine: 'js', outTime: 3000 },
            ],
            ...(options.noFlows ? {} : { flows: [
                { name: 'one', steps: [{ name: 'whole', timeline: 'ta' }] },
                { name: 'two', steps: [{ name: 'only', timeline: 'tb' }] },
            ] }),
            ...(options.parkTwo ? {} : { playByDefault: { story: 'both' }, stories: [options.noFlows ? { name: 'both', timelines: ['ta', 'tb'] } : { name: 'both', flows: ['one', 'two'] }] }),
            actions: options.actions ?? [{ name: 'timeline.start', triggers: [{ event: 'load' }] }],
        },
        children: [
            { type: 'rect', id: 'a', x: 0, width: 1, height: 1, animate: { x: track('ta') } },
            { type: 'rect', id: 'b', x: 0, width: 1, height: 1, animate: { x: track('tb') } },
        ],
    };
}

const xOf = (i: number): number => Number(document.querySelectorAll('rect')[i]?.getAttribute('x'));

describe('what plays, and the play requests (1.35)', () => {
    beforeEach(() => {
        document.body.innerHTML = '<div id="box"></div>';
        vi.useFakeTimers({
            toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'],
        });
    });
    afterEach(() => {
        made.splice(0).forEach(api => api.destroy());
        vi.useRealTimers();
    });

    it('the file plays its one choice — a flow not chosen holds nothing (1.47; `parked` until then)', () => {
        createSvgAnimationPlayer({ document: doc({ parkTwo: true }), container: '#box' });
        vi.advanceTimersByTime(1000);
        expect(xOf(0)).toBeGreaterThan(8);
        expect(xOf(1)).toBeCloseTo(0, 1);
    });

    it('a rule that names a flow that does not play does nothing — the page starts it (1.47; a parked flow until then)', () => {
        const api = createSvgAnimationPlayer({ document: doc({ parkTwo: true, actions: [
            { name: 'timeline.start', triggers: [{ event: 'load' }] },
            { name: 'flow.goTo', with: { flow: 'two', step: 'only' }, triggers: [{ event: 'click' }] },
        ] }), container: '#box' });
        document.querySelector('svg')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        vi.advanceTimersByTime(1000);
        expect(xOf(1)).toBeCloseTo(0, 1);
        api.playFlows(['two']);
        vi.advanceTimersByTime(1000);
        expect(xOf(1)).toBeGreaterThan(8);
    });

    it('playStory: the story\'s flows play — whatever played before stops and holds nothing (1.47)', () => {
        const d = doc({ parkTwo: true });
        // `one` is chosen — a story in the file would otherwise be the first thing it plays
        if (d.animator) Object.assign(d.animator, { playByDefault: { flow: 'one' }, stories: [{ name: 'second', flows: ['two'] }] });
        const api = createSvgAnimationPlayer({ document: d, container: '#box' });
        vi.advanceTimersByTime(1000);
        expect(xOf(0)).toBeGreaterThan(8);
        expect(xOf(1)).toBeCloseTo(0, 1);
        api.playStory('second');
        vi.advanceTimersByTime(1000);
        expect(xOf(1)).toBeGreaterThan(8);
        expect(xOf(0)).toBeCloseTo(0, 1);
    });

    it('a story the file does not have plays nothing, with a warning (PX1507)', () => {
        const warnings: Array<unknown> = [];
        createSvgAnimationPlayer({ document: doc({ parkTwo: true }), container: '#box', story: 'nope', onWarning: (w) => warnings.push(w.code) });
        vi.advanceTimersByTime(1000);
        expect(xOf(0)).toBeCloseTo(0, 1);
        expect(warnings).toContain(PxDiagnosticCode.runListNameUnknown);
    });

    it('the `story` option says what plays from the start — in place of the file\'s choice (1.47)', () => {
        const d = doc({ parkTwo: true });
        // `one` is chosen — a story in the file would otherwise be the first thing it plays
        if (d.animator) Object.assign(d.animator, { playByDefault: { flow: 'one' }, stories: [{ name: 'second', flows: ['two'] }] });
        createSvgAnimationPlayer({ document: d, container: '#box', story: 'second' });
        vi.advanceTimersByTime(1000);
        expect(xOf(1)).toBeGreaterThan(8);
        expect(xOf(0)).toBeCloseTo(0, 1);
    });

    it('playFlows says exactly what plays: [one, two] side by side, then [two] — `one` stops', () => {
        const api = createSvgAnimationPlayer({ document: doc({ parkTwo: true }), container: '#box' });
        api.playFlows(['one', 'two']);
        vi.advanceTimersByTime(1000);
        expect(xOf(0)).toBeGreaterThan(8);
        expect(xOf(1)).toBeGreaterThan(8);
        api.playFlows(['two']);
        vi.advanceTimersByTime(500);
        expect(xOf(0)).toBeCloseTo(0, 1);      // `one` holds nothing: the node's own x
        expect(xOf(1)).toBeGreaterThan(3);     // `two` from its start
        expect(api.getFlow('one')?.get()).toBeUndefined();
        expect(api.getFlow('two')?.get()).toEqual('only');
    });

    it('a flow\'s handle steers a flow that plays; one that does not: nothing, with a warning (PX1508)', () => {
        const warnings: Array<unknown> = [];
        const api = createSvgAnimationPlayer({ document: doc({ parkTwo: true }), container: '#box', onWarning: (w) => warnings.push(w.code) });
        api.getFlow('two')?.next();
        expect(warnings).toContain(PxDiagnosticCode.flowNotPlaying);
        expect(api.getFlow('one')?.get()).toEqual('whole');
    });

    it('playTimelines: each whole and by itself — the flows stop', () => {
        const api = createSvgAnimationPlayer({ document: doc(), container: '#box' });
        vi.advanceTimersByTime(500);
        api.playTimelines(['tb']);
        vi.advanceTimersByTime(500);
        expect(xOf(0)).toBeCloseTo(0, 1);
        expect(xOf(1)).toBeGreaterThan(3);
        expect(api.getFlow('one')?.get()).toBeUndefined();
    });

    it('playSegment: a play request when the timeline plays in a flow; it rests at the segment\'s end; start() plays the whole', () => {
        const api = createSvgAnimationPlayer({ document: doc({ parkTwo: true }), container: '#box' });
        vi.advanceTimersByTime(500);
        api.getTimeline('ta')?.playSegment('out');
        expect(api.getFlow('one')?.get()).toBeUndefined();                  // the flow stopped
        vi.advanceTimersByTime(500);
        expect(xOf(0)).toBeGreaterThan(22);                                // inside `out`: 2000–3000
        expect(xOf(0)).toBeLessThan(28);
        vi.advanceTimersByTime(2000);
        expect(xOf(0)).toBeCloseTo(30, 0);                                 // rests at its end
        api.getTimeline('ta')?.start();
        vi.advanceTimersByTime(500);
        expect(xOf(0)).toBeGreaterThan(3);                                 // the whole timeline from 0
        expect(xOf(0)).toBeLessThan(7);
    });

    it('playSegment steers a timeline that plays by itself; a segment it lacks: nothing, with a warning (PX1509)', () => {
        const warnings: Array<unknown> = [];
        const api = createSvgAnimationPlayer({ document: doc({ noFlows: true }), container: '#box', onWarning: (w) => warnings.push(w.code) });
        vi.advanceTimersByTime(500);
        api.getTimeline('ta')?.playSegment('in');
        vi.advanceTimersByTime(500);
        expect(xOf(0)).toBeGreaterThan(3);
        expect(xOf(0)).toBeLessThan(7);
        expect(xOf(1)).toBeGreaterThan(8);                                 // `tb` plays on by itself, side by side
        api.getTimeline('ta')?.playSegment('nope');
        expect(warnings).toContain(PxDiagnosticCode.segmentNotFound);
    });

    it('the action `timeline.playSegment` plays a segment from the file\'s rules', () => {
        createSvgAnimationPlayer({ document: doc({ noFlows: true, actions: [
            { name: 'timeline.playSegment', with: { timeline: 'ta', segment: 'out' }, triggers: [{ event: 'click' }] },
        ] }), container: '#box' });
        document.querySelector('svg')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        vi.advanceTimersByTime(500);
        expect(xOf(0)).toBeGreaterThan(22);
        expect(xOf(0)).toBeLessThan(28);
    });
});
