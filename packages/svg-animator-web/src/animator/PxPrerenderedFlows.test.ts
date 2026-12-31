/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// The pre-rendered builds plan flows as the full player does (2026-11-22): a document bound by id into an SVG already
// on the page — shared animations and bindings, no children — with two flows side by side.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PxDocumentJson } from '@pixodesk/svg-animator-core';
import { createPrerenderedAnimator } from '../engines/PxAnimatorBind';
import type { PxAnimationPlayerApi } from '../shared/PxAnimatorWebTypes';

/** The default timeline fades #a in (0 → 1 over 1 s); the stream `pulse` moves #b on the timeline `p` (0 → 8 over 1 s). */
const DOC: PxDocumentJson = {
    id: 'pic', type: 'svg',
    animator: {
        timelines: [{ engine: 'js', outTime: 1000, iterations: 'infinite' }, { name: 'p', engine: 'js', outTime: 1000, iterations: 'infinite' }],
        flows: [
            { name: 'both', streams: [{ name: 'ambient', steps: [{ name: 'glow' }] }, { name: 'pulse', steps: [{ name: 'beat', timeline: 'p' }] }] },
            { name: 'pulseOnly', streams: [{ name: 'pulse', steps: [{ name: 'beating', timeline: 'p' }] }] },
        ],
        actions: [{ name: 'flow.start', triggers: [{ event: 'load' }] }],
        definitions: { animations: {
            fade: { opacity: { keyframes: [{ time: 0, value: 0 }, { time: 1000, value: 1 }] } },
            move: { x: { byTimeline: [{ timeline: 'p', keyframes: [{ time: 0, value: 0 }, { time: 1000, value: 8 }] }] } },
        } },
        bindings: [{ element: '#a', animateWith: ['fade'] }, { element: '#b', animateWith: ['move'] }],
    },
};

/** Drawn as its Entry shows it — `A` starts with opacity 0 and x 100 — while its own look is opacity 1 at x 5: `B` moves neither, `Other` is
 *  another flow, on a timeline of its own. */
const DRAWN_AT_ENTRY = (engine: 'js' | 'native' = 'js'): PxDocumentJson => ({
    id: 'pic', type: 'svg',
    animator: {
        timelines: [{ name: 'A', engine, outTime: 1000 }, { name: 'B', engine, outTime: 1000 }, { name: 'C', engine, outTime: 1000 }],
        flows: [
            { name: 'Main', whenIdle: 'firstFrame', streams: [{ name: 'S', initialStep: 'a', steps: [{ name: 'a', timeline: 'A' }, { name: 'b', timeline: 'B' }] }] },
            { name: 'Other', streams: [{ name: 'S', steps: [{ name: 'c', timeline: 'C' }] }] },
            { name: 'Holds', streams: [{ name: 'S', steps: [{ name: 'plays', flow: 'Main' }, { name: 'after', timeline: 'C' }] }] },
        ],
        actions: [{ name: 'flow.start', triggers: [{ event: 'load' }] }],
        definitions: { animations: {
            fade: { opacity: { value: 1, byTimeline: [{ timeline: 'A', keyframes: [{ time: 0, value: 0 }, { time: 1000, value: 1 }] }] } },
            move: { x: { value: 5, byTimeline: [{ timeline: 'A', keyframes: [{ time: 0, value: 100 }, { time: 1000, value: 200 }] }] },
                y: { value: 2, byTimeline: [{ timeline: 'B', keyframes: [{ time: 0, value: 30 }, { time: 1000, value: 40 }] }, { timeline: 'C', keyframes: [{ time: 0, value: 60 }, { time: 1000, value: 70 }] }] } },
        } },
        bindings: [{ element: '#a', animateWith: ['fade'] }, { element: '#b', animateWith: ['move'] }],
    },
});

const attr = (id: string, name: string): number => Number(document.getElementById(id)?.getAttribute(name));

describe('the pre-rendered player — streams side by side (2026-11-22)', () => {
    let api: PxAnimationPlayerApi | undefined;
    beforeEach(() => {
        document.body.innerHTML = '<svg id="pic" viewBox="0 0 10 10"><rect id="a" opacity="0.9"/><rect id="b" x="5"/></svg>';
        vi.useFakeTimers({
            toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'],
        });
    });
    afterEach(() => {
        api?.destroy();
        vi.useRealTimers();
    });

    it('both streams move their own element — `ambient` on the default timeline, `pulse` on `p`', () => {
        api = createPrerenderedAnimator({ document: DOC });
        vi.advanceTimersByTime(500);
        expect(attr('a', 'opacity')).toBeGreaterThan(0.3);
        expect(attr('a', 'opacity')).toBeLessThan(0.7);
        expect(attr('b', 'x')).toBeGreaterThan(2);
        expect(attr('b', 'x')).toBeLessThan(6);
        // `flow` is the flow that plays; each of its streams by its name (1.54)
        expect(api.flow.getStream('ambient')?.get()).toEqual('glow');
        expect(api.getFlow('both')?.getStream('pulse')?.get()).toEqual('beat');
    });

    describe('drawn as its Entry shows it: an element\'s own value is the `value` beside its tracks (2026-12-31)', () => {
        beforeEach(() => { document.body.innerHTML = '<svg id="pic" viewBox="0 0 10 10"><rect id="a" opacity="0"/><rect id="b" x="100" y="2"/></svg>'; });
        const seen = (): Array<number> => [attr('a', 'opacity'), attr('b', 'x'), attr('b', 'y')];

        it('a step on a timeline that does not move it shows it; stopped, the drawn picture is back', () => {
            api = createPrerenderedAnimator({ document: DRAWN_AT_ENTRY(), flow: 'Main' });
            vi.advanceTimersByTime(500);
            expect(attr('a', 'opacity')).toBeCloseTo(0.5, 1);
            api.flow.goTo('b');
            vi.advanceTimersByTime(500);
            expect(seen().slice(0, 2)).toEqual([1, 5]);
            expect(attr('b', 'y')).toBeGreaterThan(33);
            api.flow.stop();
            vi.advanceTimersByTime(50);
            expect(seen()).toEqual([0, 100, 2]);
        });

        it('another flow, which moves neither', () => {
            api = createPrerenderedAnimator({ document: DRAWN_AT_ENTRY(), flow: 'Other' });
            vi.advanceTimersByTime(500);
            expect(seen().slice(0, 2)).toEqual([1, 5]);
            expect(attr('b', 'y')).toBeGreaterThan(63);
        });

        it('a step that plays a flow leaves what that flow moves to it, and shows the rest itself', () => {
            api = createPrerenderedAnimator({ document: DRAWN_AT_ENTRY(), flow: 'Holds' });
            vi.advanceTimersByTime(500);
            expect(attr('a', 'opacity')).toBeCloseTo(0.5, 1);
            expect(attr('b', 'x')).toBeGreaterThan(130);
            expect(attr('b', 'y')).toBe(2);
            api.flow.goTo('after');
            vi.advanceTimersByTime(500);
            expect(attr('b', 'y')).toBeGreaterThan(63);
        });
    });

    it('the page says what runs: `flow: "pulseOnly"` — the default timeline holds nothing', () => {
        api = createPrerenderedAnimator({ document: DOC, flow: 'pulseOnly' });
        vi.advanceTimersByTime(500);
        expect(attr('a', 'opacity')).toBeCloseTo(0.9, 2);
        expect(attr('b', 'x')).toBeGreaterThan(2);
    });
});
