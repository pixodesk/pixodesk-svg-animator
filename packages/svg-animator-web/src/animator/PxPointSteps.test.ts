/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// A POINT (1.46) — a segment with `inTime` = `outTime`. A step on it holds that frame and is left by an event only: its
// `flowStep.finished` entries are not read. Two points and a connector's transition: the transition is the motion between
// them. `playSegment` on a point jumps there and holds.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSvgAnimationPlayer as createPlayer } from '../index';
import type { PxActions, PxDocument } from '@pixodesk/svg-animator-core';

/** Every player a test makes is destroyed after it — a live frame loop otherwise outlives its test's fake timers. */
const made: Array<ReturnType<typeof createPlayer>> = [];
const createSvgAnimationPlayer: typeof createPlayer = (options) => {
    const api = createPlayer(options);
    made.push(api);
    return api;
};

const onStep = (step: string) => ({ flowStep: { flow: 'f', step } });

/** A ball: x 0 → 30 on the timeline `ball` (0–1000 ms) with the points `red` (0) and `blue` (1000). The flow `f` starts on
 *  `red`; a click goes to the other point with a 300 ms transition; `red` also has an at-end entry to `blue` — never taken. */
function doc(options: { noFlows?: boolean; actions?: PxActions } = {}): PxDocument {
    return {
        type: 'svg', viewBox: '0 0 100 100',
        animator: {
            timelines: [{ name: 'ball', engine: 'js', outTime: 1000, segments: [
                { name: 'red', inTime: 0, outTime: 0 },
                { name: 'blue', inTime: 1000, outTime: 1000 },
            ] }],
            ...(options.noFlows ? {} : { flows: [{ name: 'f', streams: [{ name: 'Stream1', initialStep: 'red', steps: [
                { name: 'red', timeline: 'ball', segment: 'red' },
                { name: 'blue', timeline: 'ball', segment: 'blue' },
            ] }] }] }),
            actions: options.actions ?? [
                { name: 'flow.start', triggers: [{ event: 'load' }] },
                { name: 'flow.goTo', with: { flow: 'f', step: 'blue', transition: { duration: 300 } }, triggers: [{ event: 'click' }], when: onStep('red') },
                { name: 'flow.goTo', with: { flow: 'f', step: 'red', transition: { duration: 300 } }, triggers: [{ event: 'click' }], when: onStep('blue') },
                { name: 'flow.goTo', with: { flow: 'f', step: 'blue' }, triggers: [{ event: 'flowStep.finished' }], when: onStep('red') },
            ],
        },
        children: [
            { type: 'rect', id: 'a', x: 0, width: 1, height: 1, animate: { x: { byTimeline: [{ timeline: 'ball', keyframes: [{ time: 0, value: 0 }, { time: 1000, value: 30 }] }] } } },
        ],
    };
}

const x = (): number => Number(document.querySelector('rect')?.getAttribute('x'));
const click = (): void => { document.querySelector('svg')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); };

describe('a point (1.46): a step that holds one frame', () => {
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

    it('a step on a point holds its frame and never ends by itself — its at-end entry is not taken', () => {
        const api = createSvgAnimationPlayer({ document: doc(), container: '#box' });
        vi.advanceTimersByTime(2000);
        expect(api.getFlow('f')?.get()).toBe('red');
        expect(x()).toBeCloseTo(0, 1);
    });

    it('a click goes to the other point; the transition is the motion between them', () => {
        const api = createSvgAnimationPlayer({ document: doc(), container: '#box' });
        vi.advanceTimersByTime(500);
        click();
        vi.advanceTimersByTime(150);
        expect(x()).toBeGreaterThan(5);                                    // mixed: half-way through the 300 ms
        expect(x()).toBeLessThan(25);
        vi.advanceTimersByTime(1000);
        expect(api.getFlow('f')?.get()).toBe('blue');
        expect(x()).toBeCloseTo(30, 1);
        click();
        vi.advanceTimersByTime(1000);
        expect(api.getFlow('f')?.get()).toBe('red');
        expect(x()).toBeCloseTo(0, 1);
    });

    it('playSegment on a point jumps there and holds', () => {
        const api = createSvgAnimationPlayer({ document: doc({ noFlows: true }), container: '#box' });
        vi.advanceTimersByTime(200);
        api.getTimeline('ball')?.playSegment('blue');
        vi.advanceTimersByTime(50);
        expect(x()).toBeCloseTo(30, 1);
        vi.advanceTimersByTime(2000);
        expect(x()).toBeCloseTo(30, 1);
    });
});
