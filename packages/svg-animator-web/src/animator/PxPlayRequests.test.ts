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
 *  `one` plays `ta`, the flow `two` plays `tb`, the flow `both` plays each in a stream of its own; the file plays the first
 *  (`one`) — `both` with `options.both` (1.54) — or, with no flows, its first timeline. */
function doc(options: { both?: boolean; noFlows?: boolean; actions?: PxActions } = {}): PxDocument {
    const track = (timeline: string) => ({ byTimeline: [{ timeline, keyframes: [{ time: 0, value: 0 }, { time: 3000, value: 30 }] }] });
    return {
        type: 'svg', viewBox: '0 0 100 100',
        animator: {
            timelines: [
                { name: 'ta', engine: 'js', outTime: 3000, segments: [{ name: 'in', inTime: 0, outTime: 1000 }, { name: 'out', inTime: 2000, outTime: 3000 }] },
                { name: 'tb', engine: 'js', outTime: 3000 },
            ],
            ...(options.noFlows ? {} : { flows: [
                { name: 'one', streams: [{ name: 'Stream1', steps: [{ name: 'whole', timeline: 'ta' }] }] },
                { name: 'two', streams: [{ name: 'Stream1', steps: [{ name: 'only', timeline: 'tb' }] }] },
                { name: 'both', streams: [{ name: 'a', steps: [{ name: 'first', timeline: 'ta' }] }, { name: 'b', steps: [{ name: 'second', timeline: 'tb' }] }] },
            ], ...(options.both ? { playByDefault: 'both' } : {}) }),
            actions: options.actions ?? [{ name: 'flow.start', triggers: [{ event: 'load' }] }],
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

    it('the file plays one flow, its first — another holds nothing; `playByDefault` names another (1.54)', () => {
        createSvgAnimationPlayer({ document: doc(), container: '#box' });
        vi.advanceTimersByTime(1000);
        expect(xOf(0)).toBeGreaterThan(8);
        expect(xOf(1)).toBeCloseTo(0, 1);
        document.body.innerHTML = '<div id="box"></div>';
        createSvgAnimationPlayer({ document: doc({ both: true }), container: '#box' });
        vi.advanceTimersByTime(1000);
        expect(xOf(0)).toBeGreaterThan(8);
        expect(xOf(1)).toBeGreaterThan(8);     // its streams side by side
    });

    it('an action that names a flow that does not play does nothing — the page starts it', () => {
        const api = createSvgAnimationPlayer({ document: doc({ actions: [
            { name: 'flow.start', triggers: [{ event: 'load' }] },
            { name: 'flow.goTo', with: { flow: 'two', step: 'only' }, triggers: [{ event: 'click' }] },
        ] }), container: '#box' });
        document.querySelector('svg')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        vi.advanceTimersByTime(1000);
        expect(xOf(1)).toBeCloseTo(0, 1);
        api.playFlow('two');
        vi.advanceTimersByTime(1000);
        expect(xOf(1)).toBeGreaterThan(8);
    });

    // 1.54: no stories — `playFlow` and the `flow` option are the four cases below
    it.skip('playStory: the story\'s flows play — whatever played before stops and holds nothing (1.47)', () => {});

    it('playFlow: that flow plays, every stream of it from its start — whatever played before stops and holds nothing (1.54)', () => {
        const api = createSvgAnimationPlayer({ document: doc(), container: '#box' });
        vi.advanceTimersByTime(1000);
        expect(xOf(0)).toBeGreaterThan(8);
        expect(xOf(1)).toBeCloseTo(0, 1);
        api.playFlow('two');
        vi.advanceTimersByTime(500);
        expect(xOf(0)).toBeCloseTo(0, 1);      // `one` holds nothing: the node's own x
        expect(xOf(1)).toBeGreaterThan(3);     // `two` from its start
        expect(api.getFlow('one')?.get()).toBeUndefined();
        expect(api.getFlow('two')?.get()).toEqual('only');
        api.playFlow('both');
        vi.advanceTimersByTime(1000);
        expect(xOf(0)).toBeGreaterThan(8);
        expect(xOf(1)).toBeGreaterThan(8);
    });

    it('a flow the file does not have plays nothing, with a warning (PX1507)', () => {
        const warnings: Array<unknown> = [];
        createSvgAnimationPlayer({ document: doc(), container: '#box', flow: 'nope', onWarning: (w) => warnings.push(w.code) });
        vi.advanceTimersByTime(1000);
        expect(xOf(0)).toBeCloseTo(0, 1);
        expect(warnings).toContain(PxDiagnosticCode.runListNameUnknown);
    });

    it('the `flow` option says what plays from the start — in place of the file\'s choice (1.54)', () => {
        createSvgAnimationPlayer({ document: doc(), container: '#box', flow: 'two' });
        vi.advanceTimersByTime(1000);
        expect(xOf(1)).toBeGreaterThan(8);
        expect(xOf(0)).toBeCloseTo(0, 1);
    });

    it('the five buttons are the flow\'s: every stream of it does it — a stream has moves only; `getFlow()` is the flow that plays (1.54)', () => {
        const api = createSvgAnimationPlayer({ document: doc({ both: true, actions: [] }), container: '#box' });
        vi.advanceTimersByTime(500);
        expect([xOf(0), xOf(1)]).toEqual([0, 0]);                          // no action: nothing starts by itself
        api.getFlow()?.start();
        vi.advanceTimersByTime(500);
        expect(xOf(0)).toBeGreaterThan(3);
        expect(xOf(1)).toBeGreaterThan(3);
        api.getFlow('both')?.pause();
        expect(api.timeline.getState()).toBe('paused');
        const a = xOf(0), b = xOf(1);
        vi.advanceTimersByTime(500);
        expect([xOf(0), xOf(1)]).toEqual([a, b]);
        api.getFlow('both')?.resume();
        vi.advanceTimersByTime(500);
        expect(xOf(0)).toBeGreaterThan(a);
        expect(xOf(1)).toBeGreaterThan(b);
        expect(Object.keys(api.getFlow('both')?.getStream('b') ?? {})).not.toContain('pause');
        api.flow.stop();
        vi.advanceTimersByTime(100);
        expect([xOf(0), xOf(1)]).toEqual([0, 0]);
        expect(api.getFlow('both')?.getStreams()).toEqual(['a', 'b']);
        expect(api.getFlow('both')?.getStream('nope')).toBeUndefined();
        expect(api.getFlow('both')?.getStream()).toBeUndefined();          // several: which one must be said
        expect(api.getFlow('one')?.getStream()?.getAll()).toEqual(['whole']);
    });

    it('next on a flow with several streams moves nothing, with a warning (PX1511); on its stream it does (1.54)', () => {
        const warnings: Array<unknown> = [];
        const api = createSvgAnimationPlayer({ document: doc({ both: true }), container: '#box', onWarning: (w) => warnings.push(w.code) });
        api.flow.next();
        expect(warnings).toContain(PxDiagnosticCode.streamNotNamed);
        expect(api.flow.getStream('b')?.get()).toBe('second');
    });

    it('a flow\'s delay is waited by a start, and again by the next one — not as it goes from a step to another (1.54)', () => {
        const d = doc();
        const flow = d.animator?.flows?.[0];
        if (flow) flow.delay = 400;
        const stream = flow?.streams?.[0];
        if (stream) Object.assign(stream, { steps: [{ name: 'in', timeline: 'ta', segment: 'in' }, { name: 'out', timeline: 'ta', segment: 'out' }] });
        const api = createSvgAnimationPlayer({ document: d, container: '#box' });
        vi.advanceTimersByTime(300);
        expect(xOf(0)).toBeCloseTo(0, 1);                                  // waiting
        vi.advanceTimersByTime(400);
        expect(xOf(0)).toBeGreaterThan(1);
        api.flow.goTo('out');
        vi.advanceTimersByTime(200);
        expect(xOf(0)).toBeGreaterThan(20.5);                              // `out` plays at once: 2000–3000
        api.flow.start();                                                  // from the first step — after the delay
        vi.advanceTimersByTime(300);
        expect(xOf(0)).toBeCloseTo(0, 1);
        expect(api.flow.get()).toBe('in');
        vi.advanceTimersByTime(500);
        expect(xOf(0)).toBeGreaterThan(1);
        expect(xOf(0)).toBeLessThan(10);
    });

    it('a start action starts every stream of the flow it names, or of the one that plays (1.54)', () => {
        const click = () => document.querySelector('svg')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        createSvgAnimationPlayer({ document: doc({ both: true, actions: [{ name: 'flow.start', triggers: [{ event: 'click' }] }] }), container: '#box' });
        click();
        vi.advanceTimersByTime(1000);
        expect(xOf(0)).toBeGreaterThan(8);
        expect(xOf(1)).toBeGreaterThan(8);
        document.body.innerHTML = '<div id="box"></div>';
        createSvgAnimationPlayer({ document: doc({ both: true, actions: [{ name: 'flow.start', with: { flow: 'both' }, triggers: [{ event: 'click' }] }] }), container: '#box' });
        click();
        vi.advanceTimersByTime(1000);
        expect(xOf(0)).toBeGreaterThan(8);
        expect(xOf(1)).toBeGreaterThan(8);
    });

    it('a timeline no step plays stays still, whatever the actions say — until the page plays it (1.54)', () => {
        const d = doc();
        if (d.animator?.flows) d.animator.flows = d.animator.flows.slice(0, 1);      // only `one`, on `ta`
        const api = createSvgAnimationPlayer({ document: d, container: '#box' });
        vi.advanceTimersByTime(1000);
        expect(xOf(0)).toBeGreaterThan(8);
        expect(xOf(1)).toBe(0);
        api.playTimelines(['tb']);
        vi.advanceTimersByTime(1000);
        expect(xOf(1)).toBeGreaterThan(8);
    });

    it('a flow\'s handle steers a flow that plays; one that does not: nothing, with a warning (PX1508)', () => {
        const warnings: Array<unknown> = [];
        const api = createSvgAnimationPlayer({ document: doc(), container: '#box', onWarning: (w) => warnings.push(w.code) });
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
        const api = createSvgAnimationPlayer({ document: doc(), container: '#box' });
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

    it('`onDestroy` is told once, by `destroy()` — not by a change of step or a play request', () => {
        const onDestroy = vi.fn();
        const steps: PxDocument = { ...doc(), animator: { ...doc().animator,
            flows: [{ name: 'one', streams: [{ name: 'Stream1', steps: [{ name: 'first', timeline: 'ta' }, { name: 'second', timeline: 'tb' }] }] }] } };
        const api = createSvgAnimationPlayer({ document: steps, container: '#box', onDestroy });
        vi.advanceTimersByTime(100);
        api.flow.next();
        vi.advanceTimersByTime(100);
        expect(api.flow.get()).toBe('second');
        api.playTimelines(['ta']);
        vi.advanceTimersByTime(100);
        expect(onDestroy).not.toHaveBeenCalled();
        api.destroy();
        expect(onDestroy).toHaveBeenCalledTimes(1);
    });
});
