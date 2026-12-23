/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/
// A plain number on a CSS length the browser refuses without a unit (`width`, `height`, `font-size`, `letter-spacing`:
// Chromium says `height: 30` is invalid, `30px` is fine) is written with `px` by the Web Animations engine — the SVG
// attribute reads a plain number as px, so the meaning stays. Without it a forced native engine lost the animation: a
// media player's bars stayed 4 px lines, a jar never filled (2026-12-22).
//
// jsdom has no Web Animations API: the two classes are stubbed and the keyframes each effect got are kept.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSvgAnimationPlayer } from '../animator/PxAnimator';
import type { PxDocument } from '@pixodesk/svg-animator-core';

const DUR = 1000;
let made: Array<Array<Record<string, unknown>>> = [];
class StubKeyframeEffect {
    constructor(readonly target: Element, keyframes: Array<Record<string, unknown>>, private readonly timing: EffectTiming) { made.push(keyframes); }
    getTiming(): EffectTiming { return this.timing; }
    updateTiming(): void {}
}
class StubAnimation {
    playState: AnimationPlayState = 'idle';
    playbackRate = 1;
    currentTime: number | null = 0;
    onfinish: (() => void) | null = null;
    onremove: (() => void) | null = null;
    constructor(readonly effect: StubKeyframeEffect) {}
    play(): void { this.playState = 'running'; }
    pause(): void { this.playState = 'paused'; }
    cancel(): void { this.playState = 'idle'; }
    finish(): void { this.playState = 'finished'; }
}

/** A Chromium-like rule: these four need a unit; `x`, `y`, `opacity` take a plain number. */
const NEEDS_UNIT = ['width', 'height', 'font-size', 'letter-spacing'];
const PLAIN = /^-?\d+(\.\d+)?$/;

/** A bar that grows 4 → 90 while it moves up, and a label whose size and spacing change. */
function doc(engine: string): PxDocument {
    return {
        type: 'svg', viewBox: '0 0 100 100',
        animator: { timelines: [{ engine, outTime: DUR }], actions: [] },
        children: [
            {
                type: 'rect', id: 'bar', x: 10, y: 96, width: 18, height: 4,
                animate: {
                    height: { keyframes: [{ time: 0, value: 4 }, { time: DUR, value: 90 }] },
                    width: { keyframes: [{ time: 0, value: 18 }, { time: DUR, value: 20 }] },
                    y: { keyframes: [{ time: 0, value: 96 }, { time: DUR, value: 10 }] },
                    opacity: { keyframes: [{ time: 0, value: 0.5 }, { time: DUR, value: 1 }] },
                },
            },
            {
                type: 'text', id: 'label', x: 10, y: 20, textContent: 'Hi',
                animate: {
                    fontSize: { keyframes: [{ time: 0, value: 12 }, { time: DUR, value: 16 }] },
                    letterSpacing: { keyframes: [{ time: 0, value: 0 }, { time: DUR, value: 2 }] },
                },
            },
        ],
    } as PxDocument;
}

/** Every value an effect got for `prop` (camelCase, as WAAPI keyframes spell it). */
const valuesOf = (prop: string): Array<unknown> => made.flatMap(kfs => kfs.filter(kf => prop in kf).map(kf => kf[prop]));

beforeEach(() => {
    made = [];
    document.body.innerHTML = '<div id="stage"></div>';
    vi.stubGlobal('KeyframeEffect', StubKeyframeEffect);
    vi.stubGlobal('Animation', StubAnimation);
    vi.stubGlobal('CSS', { supports: (prop: string, value: string) => !(NEEDS_UNIT.includes(prop) && PLAIN.test(value)) });
});
afterEach(() => {
    vi.unstubAllGlobals();
});

describe('WAAPI engine — a plain number on a CSS length that needs a unit', () => {
    it('writes width, height, font-size and letter-spacing with px; x, y and opacity stay plain', () => {
        createSvgAnimationPlayer({ document: doc('native'), container: '#stage', suppressWarnings: true });
        expect(valuesOf('height')).toEqual(['4px', '90px']);
        expect(valuesOf('width')).toEqual(['18px', '20px']);
        expect(valuesOf('fontSize')).toEqual(['12px', '16px']);
        expect(valuesOf('letterSpacing')).toEqual(['0px', '2px']);
        expect(valuesOf('y')).toEqual(['96', '10']);
        expect(valuesOf('opacity')).toEqual(['0.5', '1']);
    });

    it('so the engine left to choose (auto) keeps the native engine — nothing it refuses', () => {
        createSvgAnimationPlayer({ document: doc('auto'), container: '#stage', suppressWarnings: true });
        expect(valuesOf('height')).toEqual(['4px', '90px']);
    });
});
