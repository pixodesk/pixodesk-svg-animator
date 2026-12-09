/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// The STEP easing (1.41): `{ "type": "step" }` on a keyframe (or named in `definitions.easings`) holds its value until the next
// keyframe and jumps there — compiled as ordinary keyframes, so every engine plays it.

import { describe, expect, it } from 'vitest';
import { PxEasingType, PxTimelineEngine } from '../format/PxAnimatorConstants';
import type { PxCompiledAnimation, PxKeyframe } from '../format/PxAnimatorTypes';
import { compileAnimation, expandStepEasings, type PxCompileContext } from './PxDefinitions';

const CTX: PxCompileContext = { windowStart: 0, windowEnd: 1000, engine: PxTimelineEngine.js };
const STEP = { type: PxEasingType.step };
const times = (ch: PxCompiledAnimation): Array<number> => ch.keyframes.map(kf => kf.time);
const values = (ch: PxCompiledAnimation): Array<unknown> => ch.keyframes.map(kf => kf.value);

describe('the step easing (1.41) — a hold and an instant jump, as ordinary keyframes', () => {
    it('a step segment holds its value to a hair before the next keyframe; the last one stays as it is', () => {
        const ch = compileAnimation('opacity', { keyframes: [{ time: 0, value: 1, easing: STEP }, { time: 500, value: 0, easing: STEP }, { time: 1000, value: 1 }] }, CTX);
        expect(values(ch)).toEqual([1, 1, 0, 0, 1]);
        expect(times(ch)[0]).toBe(0);
        expect(times(ch)[1]).toBeCloseTo(500, 2);
        expect(times(ch)[1]).toBeLessThan(500);
        expect(times(ch)[2]).toBe(500);
        expect(ch.keyframes.every(kf => kf.easing === undefined)).toBe(true);
    });

    it('a name in `definitions.easings` that is a step; a curve stays a curve; unsorted keyframes are sorted first', () => {
        const defs = { easings: { snap: STEP } };
        const out = expandStepEasings([{ time: 600, value: 2 }, { time: 0, value: 1, easing: 'snap' }], defs);
        expect(out.map(kf => [kf.time, kf.value])).toEqual([[0, 1], [599.999, 1], [600, 2]]);
        const curve: Array<PxKeyframe> = [{ time: 0, value: 1, easing: [0.4, 0, 0.2, 1] }, { time: 100, value: 2 }];
        expect(expandStepEasings(curve, undefined)).toEqual(curve);
    });

    it('a step out of a keyframe drops its tangent out — the segment holds', () => {
        const out = expandStepEasings([{ time: 0, value: { translate: [0, 0] }, easing: STEP, tangentOut: [10, 0] }, { time: 100, value: { translate: [50, 0] } }], undefined);
        expect(out[0]).toEqual({ time: 0, value: { translate: [0, 0] } });
    });
});
