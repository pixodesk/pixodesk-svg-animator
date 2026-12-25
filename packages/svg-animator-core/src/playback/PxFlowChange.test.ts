/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// The timing of a change A → B and its mix as pure pieces (2026-12-06): the rules alone, and the pieces sampled by hand equal
// the window document the switch plays.

import { describe, expect, it } from 'vitest';
import { PxNextStepStart, PxSameAttribute, PxTransitionStart, PxTransitionStepState } from '../format/PxAnimatorConstants';
import type { PxDocument } from '../format/PxAnimatorTypes';
import { prepareDocument } from '../pipeline/PxPrepareDocument';
import { interpolateNum } from '../util/PxAnimatorUtil';
import { windowValueOf } from '../animation/PxRuntimeChannel';
import { flowChangeStartOf, flowEndStartMsOf, flowWindowSidesOf, type PxStepPlaybackNow } from './PxFlowChange';
import { flowWindowDocumentOf, playbackToLocalMs, windowWeightOf } from './PxFlowWindow';

/** A plays: 1000 ms a pass, three passes, at ×1, now at 1250 ms (its second pass, a quarter in). */
const A: PxStepPlaybackNow = { atMs: 1250, passMs: 1000, totalMs: 3000, speed: 1, playing: true };
const B = { passMs: 800, speed: 2 };

describe('a change\'s timing (taken out of the switch, 2026-12-06)', () => {
    it('when the window starts: at once · at the end of the pass · `duration × speed` before it · at once when A does not play', () => {
        const at = (starts: PxTransitionStart, a: PxStepPlaybackNow = A) => flowChangeStartOf({ starts, duration: 300 }, false, a, 300);
        expect([
            at(PxTransitionStart.immediately),
            at(PxTransitionStart.whenPreviousStepEnds),
            at(PxTransitionStart.durationBeforePreviousStepEnds),
            at(PxTransitionStart.whenPreviousStepEnds, { ...A, playing: false }),
        ]).toEqual([
            { handAtMs: 1250, passEndMs: undefined },
            { handAtMs: 2000, passEndMs: 2000 },
            { handAtMs: 1700, passEndMs: 2000 },
            { handAtMs: 1250, passEndMs: undefined },
        ]);
        // a frozen A is never cut short: counting back reads as its end
        expect(flowChangeStartOf({ starts: PxTransitionStart.durationBeforePreviousStepEnds, duration: 300, previousStep: PxTransitionStepState.frozen }, false, A, 300))
            .toEqual({ handAtMs: 2000, passEndMs: 2000 });
    });

    it('an at-end connector counts back by default — none when it says `immediately`, or A repeats for ever', () => {
        expect([
            flowEndStartMsOf({ duration: 300 }, A, 300),
            flowEndStartMsOf({ duration: 300, starts: PxTransitionStart.immediately }, A, 300),
            flowEndStartMsOf({ duration: 300 }, { ...A, totalMs: Infinity }, 300),
            flowEndStartMsOf({ duration: 300 }, { ...A, speed: 2 }, 300),
        ]).toEqual([2700, undefined, undefined, 2400]);
    });

    it('the window\'s sides: A from where it is at its speed, B from its start at its own; frozen sides hold; B from A\'s progress when asked', () => {
        expect(flowWindowSidesOf({ duration: 300 }, false, A, B, 300)).toEqual({
            durationMs: 300, leaving: { atMs: 1250, rate: 1 }, entering: { atMs: 0, rate: 2 }, arriveAtMs: 600,
        });
        const frozen = flowWindowSidesOf({ duration: 300, previousStep: PxTransitionStepState.frozen, nextStep: PxTransitionStepState.frozen }, false, A, B, 300);
        expect([frozen?.leaving.rate, frozen?.entering.rate, frozen?.arriveAtMs]).toEqual([0, 0, 0]);
        // a quarter through A's pass → a quarter into B's
        expect(flowWindowSidesOf({ duration: 300, nextStepStartsAt: PxNextStepStart.previousStepProgress }, false, A, B, 300)?.entering.atMs).toBe(200);
        // waited for the pass's end: A is taken there at the latest
        expect(flowWindowSidesOf({ duration: 300 }, false, { ...A, atMs: 2010 }, B, 300, 2000)?.leaving.atMs).toBe(2000);
        // no duration: a cut
        expect(flowWindowSidesOf({ duration: 0 }, false, A, B, 0)).toBeUndefined();
    });
});

describe('the mix as pieces equals the window the player plays', () => {
    /** One rect: its width runs `from` → `to` over a 1000 ms pass, played twice back and forth. */
    const docOf = (from: number, to: number): PxDocument => prepareDocument({
        type: 'svg', viewBox: '0 0 100 100',
        animator: { timelines: [{ outTime: 1000, iterations: 2, iterationDirection: 'alternate' }] },
        children: [{ type: 'rect', id: 'r', width: from, height: 10, animate: { width: { keyframes: [{ time: 0, value: from }, { time: 1000, value: to }] } } }],
    } as PxDocument);

    it('A at 1250 ms (its second pass, going back) and B from 200 ms, eased: every window sample', () => {
        const a = docOf(0, 100), b = docOf(200, 300);
        const easing: [number, number, number, number] = [0.42, 0, 0.58, 1];
        const window = flowWindowDocumentOf(a, {
            durationMs: 400, leaving: [{ doc: a, atMs: 1250, rate: 1 }], entering: [{ doc: b, atMs: 200, rate: 1 }], easing, sameAttribute: PxSameAttribute.mixed,
        });
        const animations = window.animator?.definitions?.animations ?? {};
        const channel = Object.values(animations)[0]?.width;
        const keyframes = (channel && 'keyframes' in channel ? channel.keyframes : []) ?? [];
        expect(keyframes.length).toBeGreaterThan(10);
        const pass = { duration: 1000, iterations: 2, direction: 'alternate' as const };
        const localA = playbackToLocalMs(pass), localB = playbackToLocalMs(pass);
        const weight = windowWeightOf(400, easing);
        for (const kf of keyframes) {
            const w = kf.time ?? 0;
            const valueA = interpolateNum(0, 100, localA(1250 + w) / 1000);
            const valueB = interpolateNum(200, 300, localB(200 + w) / 1000);
            const expected = windowValueOf(valueA, valueB, weight(w), PxSameAttribute.mixed, interpolateNum);
            expect(Number(kf.value), 'at ' + w).toBeCloseTo(expected ?? NaN, 6);
        }
    });

    // 2026-12-08: a pre-rendered document has no nodes — a side with nothing for an attribute took no shared value, so a
    // local value popped instead of blending (P6)
    it('a document with no nodes (pre-rendered): a side with nothing for the attribute blends from its bound animation\'s `value`', () => {
        const base = {
            type: 'svg', viewBox: '0 0 100 100',
            animator: { timelines: [{ outTime: 1000 }], bindings: [{ element: '#r', animateWith: ['a0'] }], definitions: { animations: { a0: { width: { value: 50, byTimeline: [] } } } } },
        } as PxDocument;
        const still = prepareDocument({ type: 'svg', viewBox: '0 0 100 100', animator: { timelines: [{ outTime: 1000 }] }, children: [] } as PxDocument);
        const b = docOf(200, 300);
        const window = flowWindowDocumentOf(base, { durationMs: 400, leaving: [{ doc: still, atMs: 0, rate: 1 }], entering: [{ doc: b, atMs: 0, rate: 0 }], sameAttribute: PxSameAttribute.mixed });
        const channel = Object.values(window.animator?.definitions?.animations ?? {})[0]?.width;
        const keyframes = (channel && 'keyframes' in channel ? channel.keyframes : []) ?? [];
        expect([Number(keyframes[0]?.value), Number(keyframes[keyframes.length - 1]?.value)]).toEqual([50, 200]);
    });
});

