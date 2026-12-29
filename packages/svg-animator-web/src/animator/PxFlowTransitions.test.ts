/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// Transitions between flow steps (2026-12-02) — the connector's `transition` (`starts`, `duration`, `easing`,
// `sameAttribute`, `previousStep`, `nextStep`, `nextStepStartsAt`, `ifInterrupted`) and a timeline's `jumpTransition`, on
// the web player's frame loop.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSvgAnimationPlayer as createPlayer } from '../index';
import type { PxDocument, PxJumpTransition, PxStepTransition, PxTimelineSegment } from '@pixodesk/svg-animator-core';

/** Every player a test makes is destroyed after it — a live frame loop otherwise outlives its test's fake timers. */
const made: Array<ReturnType<typeof createPlayer>> = [];
const createSvgAnimationPlayer: typeof createPlayer = (options) => {
    const api = createPlayer(options);
    made.push(api);
    return api;
};

/** Opacity runs 0 → 1 over content 0…3000 ms, so it says where the playhead is. */
const OPACITY = { opacity: { keyframes: [{ time: 0, value: 0 }, { time: 3000, value: 1 }] } };
/** The content ms on screen. */
const contentMs = (): number => Number(document.querySelector('rect')?.getAttribute('opacity')) * 3000;

/** The flow `f` over one timeline: `a` loops 0–1000, `b` loops 2000–3000 (and `c` 1000–2000 when asked for). */
function flowDoc(o: { threeSteps?: boolean; atEnd?: PxStepTransition; aOnce?: boolean } = {}): PxDocument {
    const segments: Array<PxTimelineSegment> = [
        { name: 'a', inTime: 0, outTime: 1000, ...(o.aOnce ? {} : { iterations: 'infinite' as const }) },
        { name: 'b', inTime: 2000, outTime: 3000, iterations: 'infinite' },
        ...(o.threeSteps ? [{ name: 'c', inTime: 1000, outTime: 2000, iterations: 'infinite' as const }] : []),
    ];
    return {
        type: 'svg', viewBox: '0 0 10 10',
        animator: {
            timelines: [{ engine: 'js', outTime: 3000, segments }],
            flows: [{ name: 'f', streams: [{ name: 'Stream1', steps: segments.map(s => ({ name: s.name, segment: s.name })) }] }],
            actions: [
                { name: 'flow.start', triggers: [{ event: 'load' }] },
                ...(o.atEnd ? [{ name: 'flow.goTo' as const, with: { flow: 'f', step: 'b', transition: o.atEnd },
                    triggers: [{ event: 'flowStep.finished' as const }], when: { flowStep: { flow: 'f', step: 'a' } } }] : []),
            ],
        },
        children: [
            { type: 'rect', id: 'r', width: 10, height: 10, animate: OPACITY },
            { type: 'circle', id: 'onlyA', r: 1, effects: { show: { when: { flowSteps: [{ flow: 'f', step: 'a' }] } } } },
            { type: 'circle', id: 'onlyB', r: 1, effects: { show: { when: { flowSteps: [{ flow: 'f', step: 'b' }] } } } },
        ],
    };
}

/** Whether an element shown only in some steps is shown — the circles in order: `onlyA`, `onlyB` (ids are the player's own). */
const shown = (id: 'onlyA' | 'onlyB'): boolean => {
    const el = document.querySelector(id === 'onlyA' ? 'circle:nth-of-type(1)' : 'circle:nth-of-type(2)');
    if (!(el instanceof SVGElement)) throw new Error('no ' + id);
    return el.style.display !== 'none';
};

const fakeTimers = (): void => {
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
};

describe('a change between flow steps — the connector\'s `transition` (2026-12-02)', () => {
    fakeTimers();

    it('no transition: a cut — the next step from its start; the flow is in it from the request (D7)', () => {
        const changes: Array<[string, string]> = [];
        const api = createSvgAnimationPlayer({ document: flowDoc(), container: '#box', onFlowStepChange: (s, p) => changes.push([s, p]) });
        vi.advanceTimersByTime(500);
        api.flow.goTo('b');
        expect(api.flow.get()).toEqual('b');
        expect(changes).toEqual([['b', 'a']]);
        vi.advanceTimersByTime(100);
        expect(contentMs()).toBeGreaterThan(2000);
        expect(contentMs()).toBeLessThan(2200);
    });

    it('a `duration`: both on screen, mixed — then the next step plays on from where the window left it', () => {
        const api = createSvgAnimationPlayer({ document: flowDoc(), container: '#box' });
        vi.advanceTimersByTime(500);
        api.flow.goTo('b', { transition: { duration: 400 } });
        vi.advanceTimersByTime(200);                       // the window's middle: A at ~700, B at ~2200, half each
        expect(contentMs()).toBeGreaterThan(1200);
        expect(contentMs()).toBeLessThan(1700);
        vi.advanceTimersByTime(300);                       // past the window: B at ~2500
        expect(contentMs()).toBeGreaterThan(2400);
        expect(contentMs()).toBeLessThan(2600);
    });

    it('`sameAttribute: nextStepWins` — in the window the next step\'s value', () => {
        const api = createSvgAnimationPlayer({ document: flowDoc(), container: '#box' });
        vi.advanceTimersByTime(500);
        api.flow.goTo('b', { transition: { duration: 400, sameAttribute: 'nextStepWins' } });
        vi.advanceTimersByTime(200);
        expect(contentMs()).toBeGreaterThan(2100);
        expect(contentMs()).toBeLessThan(2300);
    });

    it('`previousStep: frozen` — the previous step stands where it was asked to change', () => {
        const api = createSvgAnimationPlayer({ document: flowDoc(), container: '#box' });
        vi.advanceTimersByTime(500);
        api.flow.goTo('b', { transition: { duration: 400, sameAttribute: 'previousStepWins', previousStep: 'frozen' } });
        vi.advanceTimersByTime(200);
        expect(contentMs()).toBeGreaterThan(450);
        expect(contentMs()).toBeLessThan(560);
    });

    it('`nextStep: frozen` — the next step stands on its starting frame, then plays when the transition is over', () => {
        const api = createSvgAnimationPlayer({ document: flowDoc(), container: '#box' });
        vi.advanceTimersByTime(500);
        api.flow.goTo('b', { transition: { duration: 400, sameAttribute: 'nextStepWins', nextStep: 'frozen' } });
        vi.advanceTimersByTime(200);
        expect(contentMs()).toBeGreaterThan(1990);
        expect(contentMs()).toBeLessThan(2050);
        vi.advanceTimersByTime(300);                       // 100 ms after the window: B from its start
        expect(contentMs()).toBeGreaterThan(2050);
        expect(contentMs()).toBeLessThan(2200);
    });

    it('`starts: whenPreviousStepEnds` — the previous step plays to the end of its pass first', () => {
        const api = createSvgAnimationPlayer({ document: flowDoc(), container: '#box' });
        vi.advanceTimersByTime(200);
        api.flow.goTo('b', { transition: { starts: 'whenPreviousStepEnds' } });
        expect(api.flow.get()).toEqual('b');
        vi.advanceTimersByTime(300);                       // 500: A alone
        expect(contentMs()).toBeLessThan(600);
        vi.advanceTimersByTime(600);                       // 1100: B since the pass ended at 1000
        expect(contentMs()).toBeGreaterThan(2000);
        expect(contentMs()).toBeLessThan(2200);
    });

    it('`starts: durationBeforePreviousStepEnds` — the window is the pass\'s last `duration` ms', () => {
        const api = createSvgAnimationPlayer({ document: flowDoc(), container: '#box' });
        vi.advanceTimersByTime(200);
        api.flow.goTo('b', { transition: { starts: 'durationBeforePreviousStepEnds', duration: 400 } });
        vi.advanceTimersByTime(300);                       // 500: A alone, before its last 400 ms
        expect(contentMs()).toBeLessThan(600);
        vi.advanceTimersByTime(300);                       // 800: the window — A at ~800, B at ~2200
        expect(contentMs()).toBeGreaterThan(1200);
        expect(contentMs()).toBeLessThan(1800);
    });

    it('`previousStep: frozen` with `durationBeforePreviousStepEnds` reads as `whenPreviousStepEnds` — never cut short', () => {
        const api = createSvgAnimationPlayer({ document: flowDoc(), container: '#box' });
        vi.advanceTimersByTime(200);
        api.flow.goTo('b', { transition: { starts: 'durationBeforePreviousStepEnds', duration: 400, previousStep: 'frozen', sameAttribute: 'previousStepWins' } });
        vi.advanceTimersByTime(600);                       // 800: A alone, playing to its end
        expect(contentMs()).toBeGreaterThan(700);
        expect(contentMs()).toBeLessThan(900);
        vi.advanceTimersByTime(400);                       // 1200: the window — A frozen at the end of its pass
        expect(contentMs()).toBeGreaterThan(950);
        expect(contentMs()).toBeLessThan(1050);
    });

    it('`nextStepStartsAt: previousStepProgress` — the next step starts at the % of its pass the previous one is through', () => {
        const api = createSvgAnimationPlayer({ document: flowDoc(), container: '#box' });
        vi.advanceTimersByTime(500);                       // A half way through its pass
        api.flow.goTo('b', { transition: { nextStepStartsAt: 'previousStepProgress' } });
        vi.advanceTimersByTime(50);
        expect(contentMs()).toBeGreaterThan(2480);
        expect(contentMs()).toBeLessThan(2620);
    });

    it('`previousStepProgress` with a start at the previous step\'s end reads as the beginning', () => {
        const api = createSvgAnimationPlayer({ document: flowDoc(), container: '#box' });
        vi.advanceTimersByTime(500);
        api.flow.goTo('b', { transition: { starts: 'whenPreviousStepEnds', nextStepStartsAt: 'previousStepProgress' } });
        vi.advanceTimersByTime(600);                       // 1100: B 100 ms from its beginning
        expect(contentMs()).toBeGreaterThan(2000);
        expect(contentMs()).toBeLessThan(2200);
    });

    it('`switchImmediately` during the window: a new window from the picture where it is — back to A is a change like any other', () => {
        const api = createSvgAnimationPlayer({ document: flowDoc(), container: '#box' });
        vi.advanceTimersByTime(500);
        api.flow.goTo('b', { transition: { duration: 400 } });
        vi.advanceTimersByTime(200);
        api.flow.goTo('a', { transition: { duration: 400, sameAttribute: 'nextStepWins' } });
        expect(api.flow.get()).toEqual('a');
        vi.advanceTimersByTime(200);                       // A from its beginning, on top
        expect(contentMs()).toBeGreaterThan(100);
        expect(contentMs()).toBeLessThan(300);
        vi.advanceTimersByTime(300);                       // A alone, playing on
        expect(contentMs()).toBeGreaterThan(400);
        expect(contentMs()).toBeLessThan(600);
    });

    it('`switchImmediately` during the wait: the newest request wins — back to the previous step, it simply stays', () => {
        const changes: Array<[string, string]> = [];
        const api = createSvgAnimationPlayer({ document: flowDoc(), container: '#box', onFlowStepChange: (s, p) => changes.push([s, p]) });
        vi.advanceTimersByTime(200);
        api.flow.goTo('b', { transition: { starts: 'whenPreviousStepEnds' } });
        vi.advanceTimersByTime(200);
        api.flow.goTo('a');
        expect(changes).toEqual([['b', 'a'], ['a', 'b']]);
        vi.advanceTimersByTime(700);                       // 1100: A round once more — the change never came
        expect(api.flow.get()).toEqual('a');
        expect(contentMs()).toBeLessThan(1000);
    });

    it('`finishFirst`: a request waits its turn — every request runs, in order; a next counts from the last one asked for', () => {
        const api = createSvgAnimationPlayer({ document: flowDoc({ threeSteps: true }), container: '#box' });
        vi.advanceTimersByTime(500);
        api.flow.goTo('b', { transition: { duration: 400, ifInterrupted: 'finishFirst' } });
        vi.advanceTimersByTime(100);
        api.flow.goTo('c');
        expect(api.flow.get()).toEqual('c');
        vi.advanceTimersByTime(100);                       // 700: still A → B, half way — A at ~700, B at ~2200
        expect(contentMs()).toBeGreaterThan(1200);
        expect(contentMs()).toBeLessThan(1700);
        vi.advanceTimersByTime(250);                       // 950: A → B done at 900, then B → C — a cut
        expect(contentMs()).toBeGreaterThan(1000);
        expect(contentMs()).toBeLessThan(1150);
    });

    it('`finishFirst` while the previous step plays to its end: the change is made whole, then the way back', () => {
        const api = createSvgAnimationPlayer({ document: flowDoc(), container: '#box' });
        vi.advanceTimersByTime(200);
        api.flow.goTo('b', { transition: { starts: 'whenPreviousStepEnds', ifInterrupted: 'finishFirst' } });
        vi.advanceTimersByTime(200);
        api.flow.goTo('a', { transition: { duration: 400 } });
        expect(api.flow.get()).toEqual('a');
        vi.advanceTimersByTime(800);                       // 1200: B came at 1000; B → A mixes — B at ~2200, A at ~200
        expect(contentMs()).toBeGreaterThan(900);
        expect(contentMs()).toBeLessThan(1500);
        vi.advanceTimersByTime(400);                       // 1600: A alone
        expect(contentMs()).toBeLessThan(1000);
    });

    it('a stop while a change plays: the change is dropped — the flow is back at its first step, at rest (1.54)', () => {
        const api = createSvgAnimationPlayer({ document: flowDoc(), container: '#box' });
        vi.advanceTimersByTime(500);
        api.flow.goTo('b', { transition: { duration: 400 } });
        vi.advanceTimersByTime(100);
        api.timeline.stop();
        vi.advanceTimersByTime(50);
        expect(api.flow.get()).toEqual('a');
        expect(api.timeline.getState()).toBe('off');
        expect([shown('onlyA'), shown('onlyB')]).toEqual([true, false]);   // the window is gone: A alone, at rest
    });

    it('elements shown only in some steps follow the steps on screen: both in a window (R2)', () => {
        const api = createSvgAnimationPlayer({ document: flowDoc(), container: '#box' });
        vi.advanceTimersByTime(500);
        expect([shown('onlyA'), shown('onlyB')]).toEqual([true, false]);
        api.flow.goTo('b', { transition: { duration: 400 } });
        vi.advanceTimersByTime(200);
        expect([shown('onlyA'), shown('onlyB')]).toEqual([true, true]);
        vi.advanceTimersByTime(300);
        expect([shown('onlyA'), shown('onlyB')]).toEqual([false, true]);
    });
});

describe('an element shown in one step only fades in a transition — as any attribute the two steps differ in (2026-12-08)', () => {
    fakeTimers();

    /** The opacity drawn of `onlyA` / `onlyB` — 1 when nothing is written. */
    const opacityOf = (id: 'onlyA' | 'onlyB'): number => {
        const el = document.querySelector(id === 'onlyA' ? 'circle:nth-of-type(1)' : 'circle:nth-of-type(2)');
        const v = el?.getAttribute('opacity');
        return v === null || v === undefined ? 1 : Number(v);
    };

    it('`mixed` (the default): the one leaving fades out, the one coming fades in, along the transition; then it is hidden', () => {
        const api = createSvgAnimationPlayer({ document: flowDoc(), container: '#box' });
        vi.advanceTimersByTime(500);
        api.flow.goTo('b', { transition: { duration: 400 } });
        vi.advanceTimersByTime(200);
        expect([shown('onlyA'), shown('onlyB')]).toEqual([true, true]);
        expect(opacityOf('onlyA')).toBeCloseTo(0.5, 1);
        expect(opacityOf('onlyB')).toBeCloseTo(0.5, 1);
        vi.advanceTimersByTime(300);
        expect([shown('onlyA'), shown('onlyB')]).toEqual([false, true]);
        expect(opacityOf('onlyB')).toBe(1);
    });

    it('`nextStepWins`: at once — the one leaving is not seen, the one coming is; `previousStepWins`: as it was until the end', () => {
        const next = createSvgAnimationPlayer({ document: flowDoc(), container: '#box' });
        vi.advanceTimersByTime(500);
        next.flow.goTo('b', { transition: { duration: 400, sameAttribute: 'nextStepWins' } });
        vi.advanceTimersByTime(200);
        expect([opacityOf('onlyA'), opacityOf('onlyB')]).toEqual([0, 1]);
        made.splice(0).forEach(p => p.destroy());

        document.body.innerHTML = '<div id="box"></div>';
        const previous = createSvgAnimationPlayer({ document: flowDoc(), container: '#box' });
        vi.advanceTimersByTime(500);
        previous.flow.goTo('b', { transition: { duration: 400, sameAttribute: 'previousStepWins' } });
        vi.advanceTimersByTime(200);
        expect([opacityOf('onlyA'), opacityOf('onlyB')]).toEqual([1, 0]);
    });

    it('its own opacity is what fades: a node written at 0.6 fades 0.6 → 0', () => {
        const doc = flowDoc();
        const onlyA = doc.children?.[1];
        if (onlyA && typeof onlyA === 'object' && !Array.isArray(onlyA)) Object.assign(onlyA, { opacity: 0.6 });
        const api = createSvgAnimationPlayer({ document: doc, container: '#box' });
        vi.advanceTimersByTime(500);
        api.flow.goTo('b', { transition: { duration: 400 } });
        vi.advanceTimersByTime(200);
        expect(opacityOf('onlyA')).toBeCloseTo(0.3, 1);
    });

    it('inside a group that fades the same way it fades with it — not twice', () => {
        const doc = flowDoc();
        const inner = { type: 'circle', id: 'innerA', r: 1, effects: { show: { when: { flowSteps: [{ flow: 'f', step: 'a' }] } } } };
        const group = { type: 'g', id: 'groupA', effects: { show: { when: { flowSteps: [{ flow: 'f', step: 'a' }] } } }, children: [inner] };
        const withGroup: PxDocument = { ...doc, children: [...(doc.children ?? []), group] };
        const api = createSvgAnimationPlayer({ document: withGroup, container: '#box' });
        vi.advanceTimersByTime(500);
        api.flow.goTo('b', { transition: { duration: 400 } });
        vi.advanceTimersByTime(200);
        expect(Number(document.querySelector('g')?.getAttribute('opacity'))).toBeCloseTo(0.5, 1);
        expect(document.querySelector('g circle')?.getAttribute('opacity') ?? null).toBe(null);
    });
});

describe('an at-end connector (`flowStep.finished`)', () => {
    fakeTimers();

    it('by default it counts back: the next step starts `duration` before the end — the last ms play under it', () => {
        const api = createSvgAnimationPlayer({ document: flowDoc({ aOnce: true, atEnd: { duration: 400 } }), container: '#box' });
        vi.advanceTimersByTime(800);                       // 200 ms into the window 600–1000: A at ~800, B at ~2200, half each
        expect(contentMs()).toBeGreaterThan(1200);
        expect(contentMs()).toBeLessThan(1800);
        expect(api.flow.get()).toEqual('b');               // the flow is in B from the change (D7)
        vi.advanceTimersByTime(300);                       // 1100: B alone, 500 ms in
        expect(contentMs()).toBeGreaterThan(2400);
        expect(contentMs()).toBeLessThan(2600);
    });

    it('`starts: immediately` reads as `whenPreviousStepEnds` — the step ends first', () => {
        const api = createSvgAnimationPlayer({ document: flowDoc({ aOnce: true, atEnd: { starts: 'immediately', duration: 400 } }), container: '#box' });
        vi.advanceTimersByTime(800);
        expect(contentMs()).toBeGreaterThan(700);          // A alone, not yet at its end
        expect(contentMs()).toBeLessThan(900);
        expect(api.flow.get()).toEqual('a');
    });

    it('`previousStep: frozen`: the step ends first and stands at its last frame while the next one blends in', () => {
        createSvgAnimationPlayer({ document: flowDoc({ aOnce: true, atEnd: { duration: 400, previousStep: 'frozen', sameAttribute: 'previousStepWins' } }), container: '#box' });
        vi.advanceTimersByTime(800);
        expect(contentMs()).toBeGreaterThan(700);
        expect(contentMs()).toBeLessThan(900);
        vi.advanceTimersByTime(400);                       // 1200: the window — A at its end
        expect(contentMs()).toBeGreaterThan(950);
        expect(contentMs()).toBeLessThan(1050);
    });
});

/** One timeline playing 0–3000 by itself; its jumps blend by `jumpTransition` (its first frame shown at rest). */
function jumpDoc(jumpTransition: PxJumpTransition, o: { whenStopped?: 'jumpToStart' | 'jumpToEnd' | 'animateToEnd'; whenFinished?: 'jumpToStart' } = {}): PxDocument {
    return {
        type: 'svg', viewBox: '0 0 10 10',
        animator: {
            timelines: [{ engine: 'js', outTime: 3000, jumpTransition, ...(o.whenFinished ? { whenFinished: o.whenFinished } : {}) }], flows: [{ name: 'Flow1', whenIdle: 'firstFrame', whenStopped: o.whenStopped ?? 'jumpToStart', streams: [{ name: 'Stream1', steps: [{ name: 'Timeline1' }] }] }],
            actions: [{ name: 'flow.start', triggers: [{ event: 'load' }] }],
        },
        children: [{ type: 'rect', id: 'r', width: 10, height: 10, animate: OPACITY }],
    };
}

describe('a jump that blends — a timeline\'s `jumpTransition` (2026-12-02)', () => {
    fakeTimers();

    it('a stop to the start: stopped at once (state, one stop event); the picture, standing still, blends there, then rests', () => {
        const stops: Array<string> = [];
        const api = createSvgAnimationPlayer({ document: jumpDoc({ duration: 400 }), container: '#box', onPlaybackStop: () => stops.push('stop') });
        vi.advanceTimersByTime(1500);
        api.timeline.stop();
        expect(api.timeline.getState()).toBe('off');
        expect(stops).toEqual(['stop']);
        vi.advanceTimersByTime(200);                       // half way between the still 1500 and 0
        expect(contentMs()).toBeGreaterThan(500);
        expect(contentMs()).toBeLessThan(1000);
        vi.advanceTimersByTime(400);                       // past the blend: at rest on the first frame
        expect(contentMs()).toBeLessThan(50);
        expect(api.timeline.getState()).toBe('off');
        expect(stops).toEqual(['stop']);
    });

    it('a start during the blend plays from the start', () => {
        const api = createSvgAnimationPlayer({ document: jumpDoc({ duration: 400 }), container: '#box' });
        vi.advanceTimersByTime(1500);
        api.timeline.stop();
        vi.advanceTimersByTime(200);
        api.timeline.start();
        expect(api.timeline.getState()).toBe('playing');
        vi.advanceTimersByTime(300);
        expect(contentMs()).toBeGreaterThan(200);
        expect(contentMs()).toBeLessThan(400);
    });

    it('a stop to the end: it blends to the end of its pass and rests finished', () => {
        const api = createSvgAnimationPlayer({ document: jumpDoc({ duration: 400 }, { whenStopped: 'jumpToEnd' }), container: '#box' });
        vi.advanceTimersByTime(1000);
        api.timeline.stop();
        expect(api.timeline.getState()).toBe('finished');
        vi.advanceTimersByTime(200);                       // half way between the still 1000 and 3000
        expect(contentMs()).toBeGreaterThan(1700);
        expect(contentMs()).toBeLessThan(2300);
        vi.advanceTimersByTime(400);
        expect(contentMs()).toBeGreaterThan(2950);
        expect(api.timeline.getState()).toBe('finished');
    });

    it('`whenFinished: jumpToStart` blends too: at the natural end the picture blends back to the start, the playback stays finished', () => {
        const finishes: Array<string> = [];
        const api = createSvgAnimationPlayer({ document: jumpDoc({ duration: 400 }, { whenFinished: 'jumpToStart' }), container: '#box',
            onPlaybackFinish: () => finishes.push('finish') });
        vi.advanceTimersByTime(3250);                      // ~200 ms into the blend from 3000 to 0
        expect(finishes).toEqual(['finish']);
        expect(api.timeline.getState()).toBe('finished');
        expect(contentMs()).toBeGreaterThan(1000);
        expect(contentMs()).toBeLessThan(2400);
        vi.advanceTimersByTime(400);
        expect(contentMs()).toBeLessThan(50);
        expect(api.timeline.getState()).toBe('finished');
        api.timeline.play();                               // a button ends the rest: it plays again from the start
        vi.advanceTimersByTime(300);
        expect(api.timeline.getState()).toBe('playing');
        expect(contentMs()).toBeGreaterThan(200);
        expect(contentMs()).toBeLessThan(400);
    });

    it('a stop `animateToEnd`, then `whenFinished: jumpToStart` — the finish\'s jump blends', () => {
        const api = createSvgAnimationPlayer({ document: jumpDoc({ duration: 400 }, { whenStopped: 'animateToEnd', whenFinished: 'jumpToStart' }), container: '#box' });
        vi.advanceTimersByTime(2000);
        api.timeline.stop();
        vi.advanceTimersByTime(1250);                      // 3250: arrived at 3000, ~200 ms into the blend back
        expect(contentMs()).toBeGreaterThan(1000);
        expect(contentMs()).toBeLessThan(2400);
        vi.advanceTimersByTime(400);
        expect(contentMs()).toBeLessThan(50);
        expect(api.timeline.getState()).toBe('finished');
    });

    it('a stop blends back to the start by the timeline\'s `jumpTransition` (1.54; a stop entry\'s own until then) — on a click', () => {
        const d = jumpDoc({ duration: 400 });
        const animator = d.animator;
        if (!animator || !Array.isArray(animator.actions)) throw new Error('no actions');
        animator.actions.push({ name: 'flow.stop', triggers: [{ event: 'click' }] });
        const api = createSvgAnimationPlayer({ document: d, container: '#box' });
        vi.advanceTimersByTime(1500);
        document.querySelector('svg')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(api.timeline.getState()).toBe('off');
        vi.advanceTimersByTime(200);
        expect(contentMs()).toBeGreaterThan(500);
        expect(contentMs()).toBeLessThan(1000);
    });
});

// A LOCAL VALUE (1.39, 2026-12-06): `value` on a `byTimeline` entry — the attribute's static value on that timeline. A change
// between steps on two timelines mixes it with the shared value (the node's own) when the other side has nothing (P6).
describe('a local value on one timeline — `byTimeline[].value` (1.39)', () => {
    fakeTimers();

    /** Two timelines, a step each: `one` on `t1`, `two` on `t2`. `width` is 10 shared, 30 on `t2`; `height` (when asked)
     *  runs 10 → 50 on `t1`. */
    const twoTimelines = (o: { heightOnT1?: boolean } = {}): PxDocument => ({
        type: 'svg', viewBox: '0 0 100 100',
        animator: {
            timelines: [{ name: 't1', engine: 'js', outTime: 1000, iterations: 'infinite' }, { name: 't2', engine: 'js', outTime: 1000, iterations: 'infinite' }],
            flows: [{ name: 'f', streams: [{ name: 'Stream1', steps: [{ name: 'one', timeline: 't1' }, { name: 'two', timeline: 't2' }] }] }],
            actions: [{ name: 'flow.start', triggers: [{ event: 'load' }] }],
        },
        children: [{
            type: 'rect', id: 'r', width: 10, height: 10,
            animate: {
                width: { byTimeline: [{ timeline: 't2', value: 30 }] },
                ...(o.heightOnT1 ? { height: { byTimeline: [{ timeline: 't1', keyframes: [{ time: 0, value: 10 }, { time: 1000, value: 50 }] }] } } : {}),
            },
        }],
    });
    const attr = (name: string): number => Number(document.querySelector('rect')?.getAttribute(name));

    it('its timeline shows the local value, the other the shared one — a cut switches at once', () => {
        const api = createSvgAnimationPlayer({ document: twoTimelines(), container: '#box' });
        vi.advanceTimersByTime(100);
        expect(attr('width')).toBe(10);
        api.flow.goTo('two');
        vi.advanceTimersByTime(100);
        expect(attr('width')).toBe(30);
        api.flow.goTo('one');
        vi.advanceTimersByTime(100);
        expect(attr('width')).toBe(10);
    });

    it('a `duration`: the shared value blends to the local one, and back (P6)', () => {
        const api = createSvgAnimationPlayer({ document: twoTimelines(), container: '#box' });
        vi.advanceTimersByTime(100);
        api.flow.goTo('two', { transition: { duration: 400 } });
        vi.advanceTimersByTime(200);                       // the window's middle: half each
        expect(attr('width')).toBeGreaterThan(15);
        expect(attr('width')).toBeLessThan(25);
        vi.advanceTimersByTime(300);
        expect(attr('width')).toBe(30);
        api.flow.goTo('one', { transition: { duration: 400 } });
        vi.advanceTimersByTime(200);
        expect(attr('width')).toBeGreaterThan(15);
        expect(attr('width')).toBeLessThan(25);
        vi.advanceTimersByTime(300);
        expect(attr('width')).toBe(10);
    });

    it('an attribute one step animates blends to the shared value of the step with nothing — no pop at the end (P6)', () => {
        const api = createSvgAnimationPlayer({ document: twoTimelines({ heightOnT1: true }), container: '#box' });
        vi.advanceTimersByTime(500);                       // height ~30 on t1
        api.flow.goTo('two', { transition: { duration: 400, previousStep: 'frozen' } });
        vi.advanceTimersByTime(200);                       // half way from ~30 to the shared 10
        expect(attr('height')).toBeGreaterThan(15);
        expect(attr('height')).toBeLessThan(25);
        vi.advanceTimersByTime(300);
        expect(attr('height')).toBe(10);
    });

    // 2026-12-06: the node may leave its shared value unwritten — it is the attribute's default (opacity 1, no transform), or
    // for an inherited one (fill) its parent's
    /** `r` writes no `opacity`, `fill` or `transform`; on `t2` they are 0, blue, translate 40 — the group's fill is red. */
    const unwritten = (): PxDocument => ({
        type: 'svg', viewBox: '0 0 100 100',
        animator: {
            timelines: [{ name: 't1', engine: 'js', outTime: 1000, iterations: 'infinite' }, { name: 't2', engine: 'js', outTime: 1000, iterations: 'infinite' }],
            flows: [{ name: 'f', streams: [{ name: 'Stream1', steps: [{ name: 'one', timeline: 't1' }, { name: 'two', timeline: 't2' }] }] }],
            actions: [{ name: 'flow.start', triggers: [{ event: 'load' }] }],
        },
        children: [{
            type: 'g', fill: '#ff0000',
            children: [{
                type: 'rect', id: 'r', width: 10, height: 10,
                animate: {
                    opacity: { byTimeline: [{ timeline: 't2', value: 0 }] },
                    fill: { byTimeline: [{ timeline: 't2', value: '#0000ff' }] },
                    transform: { byTimeline: [{ timeline: 't2', value: { translate: [40, 0] } }] },
                },
            }],
        }],
    });
    const rect = (): Element | null => document.querySelector('rect');
    /** The rect's opacity — no attribute: 1. */
    const opacity = (): number => { const v = rect()?.getAttribute('opacity'); return v === null || v === undefined ? 1 : Number(v); };
    /** The rect's own fill, its red and blue — no attribute: the group's red. */
    const redBlue = (): [number, number] => {
        const v = rect()?.getAttribute('fill');
        if (v === null || v === undefined) return [255, 0];
        const hex = /^#([0-9a-f]{2})[0-9a-f]{2}([0-9a-f]{2})/i.exec(v);
        if (hex) return [parseInt(hex[1], 16), parseInt(hex[2], 16)];
        const rgb = /(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)/.exec(v);
        return rgb ? [Number(rgb[1]), Number(rgb[3])] : [NaN, NaN];
    };
    /** The rect's x offset — no transform: 0. */
    const shiftX = (): number => { const v = rect()?.getAttribute('transform'); const m = v ? /translate\(\s*(-?[\d.]+)/.exec(v) : null; return m ? Number(m[1]) : 0; };

    it('an unwritten shared value reads as the default: the other timeline shows opacity 1, not the local 0; a duration fades 1 → 0 and back', () => {
        const api = createSvgAnimationPlayer({ document: unwritten(), container: '#box' });
        vi.advanceTimersByTime(100);
        expect([opacity(), shiftX()]).toEqual([1, 0]);
        api.flow.goTo('two', { transition: { duration: 400 } });
        vi.advanceTimersByTime(200);
        expect(opacity()).toBeGreaterThan(0.3);
        expect(opacity()).toBeLessThan(0.7);
        expect(shiftX()).toBeGreaterThan(10);
        expect(shiftX()).toBeLessThan(30);
        vi.advanceTimersByTime(300);
        expect([opacity(), shiftX()]).toEqual([0, 40]);
        api.flow.goTo('one', { transition: { duration: 400 } });
        vi.advanceTimersByTime(200);
        expect(opacity()).toBeGreaterThan(0.3);
        expect(opacity()).toBeLessThan(0.7);
        vi.advanceTimersByTime(300);
        expect([opacity(), shiftX()]).toEqual([1, 0]);
    });

    it('an inherited attribute (fill) unwritten on the node: the blend starts from the parent\'s', () => {
        const api = createSvgAnimationPlayer({ document: unwritten(), container: '#box' });
        vi.advanceTimersByTime(100);
        api.flow.goTo('two', { transition: { duration: 400 } });
        vi.advanceTimersByTime(200);                       // half way from the group's red to blue
        const [red, blue] = redBlue();
        expect(red).toBeGreaterThan(60);
        expect(red).toBeLessThan(200);
        expect(blue).toBeGreaterThan(60);
        expect(blue).toBeLessThan(200);
    });

    it('other attributes: an unwritten stroke width blends from its default 1; a stroke of `none` (nothing to blend) switches without a fault', () => {
        const doc = unwritten();
        const group = doc.children?.[0];
        const r = group?.children?.[0];
        if (!r) throw new Error('no rect');
        Object.assign(r, { stroke: 'none', animate: {
            strokeWidth: { byTimeline: [{ timeline: 't2', value: 5 }] },
            stroke: { byTimeline: [{ timeline: 't2', value: '#ff0000' }] },
        } });
        const api = createSvgAnimationPlayer({ document: doc, container: '#box' });
        vi.advanceTimersByTime(100);
        api.flow.goTo('two', { transition: { duration: 400 } });
        vi.advanceTimersByTime(200);
        const width = Number(rect()?.getAttribute('stroke-width'));
        expect(width).toBeGreaterThan(2);
        expect(width).toBeLessThan(4);
        vi.advanceTimersByTime(300);
        expect([Number(rect()?.getAttribute('stroke-width')), rect()?.getAttribute('stroke')?.replace(/\s/g, '')]).toEqual([5, expect.stringMatching(/^(#ff0000|rgba?\(255,0,0(,1)?\))$/i)]);
    });
});
