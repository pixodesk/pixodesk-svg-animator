/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

import { assert, describe, expect, it } from 'vitest';
import { generateNewIds, materializeAllInTree, PxPlaybackDirection, PxTimelineEngine, type PxDocument, type PxNode } from '@pixodesk/svg-animator-core';
import { isReversedIteration, iterationTimeOf } from '@pixodesk/svg-animator-core/engine';
import { compileTracks, DRAWN_FRAME, endlessRunMs, frameOfRun, REST_MS, sampleProps } from './PxRnTracks';
import { toRnPropName } from './PxRnPropNames';

function makeDoc(): PxDocument {
    return {
        type: 'svg',
        viewBox: '0 0 200 200',
        animator: { timelines: [{ engine: 'js', outTime: 1000, iterations: 2, iterationDirection: 'alternate' }] },
        children: [
            {
                type: 'rect',
                id: 'r1',
                x: 0, y: 0, width: 50, height: 50, fill: '#3b82f6',
                animate: {
                    opacity: { keyframes: [{ time: 0, value: 1 }, { time: 1000, value: 0 }] },
                    fill: { keyframes: [{ time: 0, value: '#3b82f6' }, { time: 1000, value: '#ec4899' }] },
                    'stroke-width': { keyframes: [{ time: 0, value: 1 }, { time: 1000, value: 5 }] },
                },
            },
            {
                type: 'g',
                id: 'g1',
                animate: {
                    translate: { keyframes: [{ time: 0, value: [0, 0] }, { time: 1000, value: [100, 100] }] },
                },
                children: [{ type: 'circle', cx: 0, cy: 0, r: 10, fill: '#000' }],
            },
        ],
    };
}

function compile(doc = makeDoc(), opts?: Parameters<typeof compileTracks>[1]) {
    const materialized = generateNewIds(materializeAllInTree(doc, PxTimelineEngine.js));
    return compileTracks(materialized, opts);
}

describe('compileTracks', () => {
    it('captures animator config (duration, iterations, direction, fill default)', () => {
        const tracks = compile();
        expect(tracks.duration).toBe(1000);
        expect(tracks.iterations).toBe(2);
        expect(tracks.direction).toBe('alternate');
        expect(tracks.fill).toBe('forwards');
        expect(tracks.sampleCount).toBeGreaterThanOrEqual(2);
        expect(tracks.stepMs * (tracks.sampleCount - 1)).toBeCloseTo(1000, 6);
    });

    it('produces one track set per animated element', () => {
        const tracks = compile();
        expect(tracks.elements.length).toBe(2);
    });

    it('samples numeric props with endpoint accuracy (opacity 1 → 0)', () => {
        const tracks = compile();
        const rect = tracks.elements.find(e => 'opacity' in e.props);
        assert(rect, 'an element animates opacity');
        const op = rect.props.opacity;
        expect(op[0]).toBe(1);
        expect(op[op.length - 1]).toBe(0);
        // midpoint ≈ 0.5 (linear)
        expect(+op[Math.floor(op.length / 2)]).toBeCloseTo(0.5, 1);
    });

    it('converts attr names to react-native-svg prop names (stroke-width → strokeWidth)', () => {
        const tracks = compile();
        const rect = tracks.elements.find(e => 'opacity' in e.props);
        assert(rect, 'an element animates opacity');
        expect(rect.props.strokeWidth).toBeDefined();
        expect(rect.props['stroke-width']).toBeUndefined();
        expect(+rect.props.strokeWidth[0]).toBe(1);
        expect(+rect.props.strokeWidth[rect.props.strokeWidth.length - 1]).toBe(5);
    });

    it('samples color props as rgba strings', () => {
        const tracks = compile();
        const rect = tracks.elements.find(e => 'fill' in e.props);
        assert(rect, 'an element animates fill');
        expect(String(rect.props.fill[0])).toMatch(/^rgba\(/);
        expect(String(rect.props.fill[rect.props.fill.length - 1])).toMatch(/^rgba\(/);
        expect(rect.props.fill[0]).not.toBe(rect.props.fill[rect.props.fill.length - 1]);
    });

    it('samples transforms as MATRICES when targeting native views', () => {
        // react-native-svg parses a transform string into a matrix in JS during
        // render — a step reanimated's animated-props path skips. Feeding the
        // matrix directly is what makes animated transforms work on device.
        const tracks = compile(makeDoc(), { native: true });
        const g = tracks.elements.find(e => 'transform' in e.props);
        assert(g, 'an element animates transform');
        const first = g.props.transform[0] as Array<number>;
        const last = g.props.transform[g.props.transform.length - 1] as Array<number>;

        expect(Array.isArray(first)).toBe(true);
        expect(first).toHaveLength(6);
        // translate(0,0) → identity; translate(100,100) → tx/ty in slots 4/5
        expect(first).toEqual([1, 0, 0, 1, 0, 0]);
        expect(last).toEqual([1, 0, 0, 1, 100, 100]);
    });

    it('respects sampleRate and maxSamples options', () => {
        const coarse = compile(makeDoc(), { sampleRate: 10 });
        expect(coarse.sampleCount).toBe(11); // 1s at 10/s + endpoint
        const capped = compile(makeDoc(), { sampleRate: 1000, maxSamples: 50 });
        expect(capped.sampleCount).toBe(50);
    });

    it('every track array is fully populated (no holes)', () => {
        const tracks = compile();
        for (const el of tracks.elements) {
            for (const arr of Object.values(el.props)) {
                expect(arr.length).toBe(tracks.sampleCount);
                expect(arr.every(v => v !== undefined)).toBe(true);
            }
        }
    });
});

describe('sampleProps', () => {
    it('indexes the nearest sample and clamps at both ends', () => {
        const tracks = compile();
        const rect = tracks.elements.find(e => 'opacity' in e.props);
        assert(rect, 'an element animates opacity');
        const { stepMs, sampleCount } = tracks;

        expect(sampleProps(rect, 0, stepMs, sampleCount).opacity).toBe(1);
        expect(sampleProps(rect, 1000, stepMs, sampleCount).opacity).toBe(0);
        // out-of-range clamps
        expect(sampleProps(rect, -50, stepMs, sampleCount).opacity).toBe(1);
        expect(sampleProps(rect, 5000, stepMs, sampleCount).opacity).toBe(0);
        // midpoint
        expect(+sampleProps(rect, 500, stepMs, sampleCount).opacity).toBeCloseTo(0.5, 1);
    });
});

describe('toRnPropName', () => {
    it('camelCases kebab attrs and maps known overrides', () => {
        expect(toRnPropName('stroke-width')).toBe('strokeWidth');
        expect(toRnPropName('fill')).toBe('fill');
        expect(toRnPropName('xlink:href')).toBe('href');
    });
    it('drops web-only props', () => {
        expect(toRnPropName('class')).toBeUndefined();
        expect(toRnPropName('style')).toBeUndefined();
    });
});

describe('length-list props (stroke-dasharray)', () => {
    it('compiles stroke-dasharray into number arrays (rn-svg native shape)', () => {
        const doc: PxDocument = {
            type: 'svg', viewBox: '0 0 100 100',
            animator: { timelines: [{ engine: 'js', outTime: 1000 }] },
            children: [{
                type: 'path', id: 'p', d: 'M 0 50 L 100 50', stroke: '#000', fill: 'none',
                effects: { strokeTrim: { range: { keyframes: [{ time: 0, value: [0, 0.1] }, { time: 1000, value: [0, 1] }] } } },
            }],
        };
        const materialized = generateNewIds(materializeAllInTree(doc, PxTimelineEngine.native));
        const tracks = compileTracks(materialized);
        const el = tracks.elements.find(e => 'strokeDasharray' in e.props);
        expect(el).toBeDefined();
        assert(el, 'an element animates strokeDasharray');
        const first = el.props.strokeDasharray[0];
        expect(Array.isArray(first)).toBe(true);
        expect((first as number[]).every(n => typeof n === 'number' && Number.isFinite(n))).toBe(true);
        expect((first as number[]).length % 2).toBe(0);
    });
});

describe('animated <use> flattening (waapi materialization)', () => {
    it('inlines animated <use> clones so no live references remain', () => {
        const doc: PxDocument = {
            type: 'svg', viewBox: '0 0 300 200',
            animator: { timelines: [{ engine: 'js', outTime: 2000 }] },
            children: [
                { type: 'defs', children: [{ type: 'g', id: 'sym', children: [{
                    type: 'circle', id: 'c', cx: 30, cy: 40, r: 16, fill: '#f59e0b',
                    animate: { cy: { keyframes: [{ time: 0, value: 40 }, { time: 2000, value: 160 }] } },
                }] }] },
                { type: 'use', id: 'u1', href: '#sym' },
                { type: 'use', id: 'u2', href: '#sym', x: 80, effects: { clone: { sourceElement: '#sym', retime: { offset: -600 } } } },
            ],
        };
        const materialized = generateNewIds(materializeAllInTree(doc, PxTimelineEngine.native));
        const countUse = (n: PxNode): number =>
            (n.type === 'use' ? 1 : 0) + (n.children || []).reduce((s: number, c: PxNode) => s + countUse(c), 0);
        expect(countUse(materialized)).toBe(0);

        const tracks = compileTracks(materialized);
        const cyTracks = tracks.elements.filter(e => 'cy' in e.props);
        expect(cyTracks.length).toBe(2);
        expect(cyTracks[0].props.cy[0]).not.toBe(cyTracks[1].props.cy[0]);
    });
});

describe('compileTracks platform gating', () => {
    /** The DEFAULT is the DOM form. react-native-web passes values straight to
     *  the DOM, where a matrix array serializes to `transform="1,0,0,1,x,y"` —
     *  invalid, so the element silently stops moving. Web is the priority
     *  behavior; native is the one that has to opt in. */
    it('samples transforms as SVG STRINGS by default', () => {
        const tracks = compile();
        const g = tracks.elements.find(e => 'transform' in e.props);
        assert(g, 'an element animates transform');

        expect(typeof g.props.transform[0]).toBe('string');
        expect(String(g.props.transform[g.props.transform.length - 1]))
            .toContain('translate(100');
    });

    /** The whole native path end to end: compile → sample. Both halves have to
     *  agree, and neither is observable without a device — hence the test. */
    it('compile+sample delivers an animated `matrix` of numbers on native', () => {
        const tracks = compile(makeDoc(), { native: true });
        const g = tracks.elements.find(e => 'transform' in e.props);
        assert(g, 'an element animates transform');

        const start = sampleProps(g, 0, tracks.stepMs, tracks.sampleCount, true);
        const end = sampleProps(g, tracks.duration, tracks.stepMs, tracks.sampleCount, true);

        expect(start.transform).toBeUndefined();
        expect(start.matrix).toEqual([1, 0, 0, 1, 0, 0]);
        expect(end.matrix).toEqual([1, 0, 0, 1, 100, 100]);
    });

    /** …and the same compile targeted at the DOM must never emit `matrix`. */
    it('compile+sample delivers an animated `transform` string on web', () => {
        const tracks = compile();
        const g = tracks.elements.find(e => 'transform' in e.props);
        assert(g, 'an element animates transform');

        const end = sampleProps(g, tracks.duration, tracks.stepMs, tracks.sampleCount, false);
        expect(end.matrix).toBeUndefined();
        expect(String(end.transform)).toContain('translate(100');
    });
});

describe('frameOfRun — core\'s frame rule as a worklet', () => {
    const DIRECTIONS = [PxPlaybackDirection.normal, PxPlaybackDirection.reverse, PxPlaybackDirection.alternate, PxPlaybackDirection.alternateReverse];
    const frameOf = (runMs: number, durationMs: number, direction: PxPlaybackDirection): number =>
        frameOfRun(runMs, durationMs, isReversedIteration(0, direction), isReversedIteration(1, direction));

    it.each(DIRECTIONS)('%s: shows the frame core names, inside every pass and at each boundary', direction => {
        for (const durationMs of [400, 1000 / 3, 0.1, 1234.567]) {
            for (let tenths = 0; tenths <= 70; tenths++) {
                // a boundary in whole numbers only: elsewhere it is rounded, and the next test holds it
                if (tenths % 10 === 0 && !Number.isInteger(durationMs)) continue;
                const runMs = durationMs * tenths / 10;
                const expected = iterationTimeOf(runMs, { durationMs, iterations: 7, direction });
                expect(frameOf(runMs, durationMs, direction), direction + ' ' + runMs + ' of ' + durationMs).toBeCloseTo(expected, 6);
            }
        }
    });

    it('the end of a playback stays the end of its last pass, whatever the length', () => {
        for (let durationMs = 0.1; durationMs < 200; durationMs += 0.1) {
            for (let passes = 1; passes <= 50; passes++) expect(frameOf(durationMs * passes, durationMs, PxPlaybackDirection.normal)).toBeCloseTo(durationMs, 6);
        }
    });

    it('an endless playback moves for longer than an app lives, to where one pass ends', () => {
        for (const durationMs of [10, 1000 / 3, 60_000]) {
            const end = endlessRunMs(durationMs);
            expect(end).toBeGreaterThan(30 * 365 * 24 * 3600 * 1000);
            expect(frameOf(end, durationMs, PxPlaybackDirection.alternate)).toBeCloseTo(durationMs, 0);
        }
    });
});

describe('the picture as it is drawn — at rest, `whenIdle: static`', () => {
    const tracksOf = (node: Partial<PxNode>, animate: PxNode['animate'], native = false) =>
        compileTracks({ type: 'svg', animator: { timelines: [{ outTime: 1000 }] }, children: [{ type: 'path', id: 'p', ...node, animate }] }, { native }).elements[0];
    const from = (value: number | string) => ({ keyframes: [{ time: 0, value }, { time: 1000, value }] });
    const drawnOf = (node: Partial<PxNode>, animate: PxNode['animate'], native = false) => {
        const element = tracksOf(node, animate, native);
        return sampleProps(element, DRAWN_FRAME, 10, 101, native);
    };

    it('an attribute the file writes, in the form the view takes; else its `style`', () => {
        expect(drawnOf({ opacity: 0.3, strokeDasharray: '4 2' }, { opacity: from(1), strokeDasharray: from('9 9') })).toEqual({ opacity: 0.3, strokeDasharray: [4, 2] });
        expect(drawnOf({ style: { opacity: 0.6 } }, { opacity: from(1) })).toEqual({ opacity: 0.6 });
        expect(drawnOf({ transform: 'translate(3,4)' }, { transform: from('translate(9,9)') }, true)).toEqual({ matrix: [1, 0, 0, 1, 3, 4] });
    });

    it('one it does not write: what SVG starts from — a whole line, no movement; a colour stays its first frame', () => {
        expect(drawnOf({}, { opacity: from(0.2), strokeDashoffset: from(50), strokeDasharray: from('10 90') })).toEqual({ opacity: 1, strokeDashoffset: 0, strokeDasharray: [1e6, 0] });
        expect(drawnOf({}, { transform: from('translate(9,9)') }, true)).toEqual({ matrix: [1, 0, 0, 1, 0, 0] });
        expect(drawnOf({}, { transform: from('translate(9,9)') })).toEqual({ transform: '' });
        expect(drawnOf({}, { fill: from('#ff0000') }).fill).toEqual(tracksOf({}, { fill: from('#ff0000') }).props.fill[0]);
    });

    it('at rest only: a hair later it is the first frame — and with a first frame at rest never', () => {
        expect(frameOfRun(REST_MS, 400, false, false, true)).toBe(DRAWN_FRAME);
        expect(frameOfRun(REST_MS / 2, 400, false, false, true)).toBe(0);
        expect(frameOfRun(0, 400, false, false, true)).toBe(0);
        expect(frameOfRun(REST_MS, 400, false, false, false)).toBe(0);
        expect(frameOfRun(REST_MS, 400, true, true, false)).toBe(400);
    });
});
