/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// A stream's `delay` in the WAAPI engine: waited by every start, never part of the player's time.
//
// jsdom has no Web Animations API, so the two classes the engine constructs are stubbed — with the two browser rules that
// matter here: `currentTime` counts the effect's delay, and the end of a run back THROUGH a delay is never reported.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSvgAnimationPlayer } from '../animator/PxAnimator';
import type { PxDocumentJson } from '@pixodesk/svg-animator-core';

const DUR = 1000;
const DELAY = 300;

const created: Array<StubAnimation> = [];

class StubKeyframeEffect {
    constructor(readonly target: Element, readonly keyframes: unknown, private timing: EffectTiming) {}
    getTiming(): EffectTiming { return this.timing; }
    updateTiming(timing: EffectTiming): void { this.timing = { ...this.timing, ...timing }; }
}

class StubAnimation {
    private kept: AnimationPlayState = 'idle';
    playbackRate = 1;
    onfinish: (() => void) | null = null;
    onremove: (() => void) | null = null;
    private time: number | null = null;
    constructor(readonly effect: StubKeyframeEffect) { created.push(this); }
    /** As the browser computes it: a playing animation that stands at or past the end of its run is `finished`. */
    get playState(): AnimationPlayState {
        if (this.kept !== 'running' || this.time === null) return this.kept;
        return (this.playbackRate > 0 ? this.time >= this.end : this.time <= 0) ? 'finished' : 'running';
    }
    set playState(state: AnimationPlayState) { this.kept = state; }
    get delay(): number { return this.effect.getTiming().delay ?? 0; }
    get end(): number { return this.delay + DUR; }
    get currentTime(): number | null { return this.time; }
    set currentTime(time: number | null) { this.time = time; if (this.playState === 'idle') this.playState = 'paused'; }
    play(): void {
        this.time ??= this.playbackRate > 0 ? 0 : this.end;
        if (this.playbackRate > 0 && this.time >= this.end) this.time = 0;
        if (this.playbackRate < 0 && this.time <= 0) this.time = this.end;
        this.playState = 'running';
    }
    pause(): void { this.time ??= 0; this.playState = 'paused'; }
    cancel(): void { this.time = null; this.playState = 'idle'; }
    finish(): void { this.playState = 'finished'; }
    /** The browser's clock moves on. */
    run(ms: number): void {
        if (this.kept !== 'running' || this.time === null) return;
        this.time += ms * this.playbackRate;
        const atEnd = this.playbackRate > 0 && this.time >= this.end;
        const atStart = this.playbackRate < 0 && this.time <= 0;
        if (!atEnd && !atStart) return;
        if (atStart && this.delay > 0) return;
        this.time = atEnd ? this.end : 0;
        this.playState = 'finished';
        this.onfinish?.();
    }
}

const run = (ms: number): void => created.forEach(a => a.run(ms));

function player(stream: Record<string, unknown> = {}, timeline: Record<string, unknown> = {}) {
    const document_: PxDocumentJson = {
        type: 'svg',
        viewBox: '0 0 100 100',
        animator: {
            timelines: [{ name: 't', engine: 'native', outTime: DUR, ...timeline }],
            flows: [{ name: 'f', streams: [{ name: 's', delay: DELAY, ...stream, steps: [{ name: 'a', timeline: 't' }] }] }],
        },
        children: [{
            type: 'rect', id: 'r1', opacity: 0.5,
            animate: { opacity: { keyframes: [{ time: 0, value: 0 }, { time: DUR, value: 1 }] } },
        }],
    };
    return createSvgAnimationPlayer({ document: document_, container: '#stage' });
}

beforeEach(() => {
    created.length = 0;
    document.body.innerHTML = '<div id="stage"></div>';
    vi.stubGlobal('KeyframeEffect', StubKeyframeEffect);
    vi.stubGlobal('Animation', StubAnimation);
    vi.stubGlobal('CSS', { supports: () => true });
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('WAAPI engine — the delay is not part of the time', () => {

    it('0 while it is waited, then the content\'s own time; the end is the duration', () => {
        const { timeline } = player();
        timeline.start();
        run(DELAY / 2);
        expect(timeline.getCurrentTime()).toBe(0);
        expect(timeline.getTotalTime()).toBe(0);
        expect(timeline.getState()).toBe('playing');
        run(DELAY / 2 + 400);
        expect(timeline.getCurrentTime()).toBe(400);
        run(DUR);
        expect(timeline.getTotalTime()).toBe(DUR);
        expect(timeline.getState()).toBe('finished');
    });

    it('a seek lands on the frame it names, and plays on from there without waiting', () => {
        const { timeline } = player();
        timeline.setCurrentTime(400);
        expect(created[0].currentTime).toBe(DELAY + 400);
        expect(timeline.getCurrentTime()).toBe(400);
        timeline.resume();
        run(100);
        expect(timeline.getCurrentTime()).toBe(500);

        timeline.setCurrentTime(0);
        run(100);
        expect(timeline.getCurrentTime()).toBe(100);
    });

    it('a stop that plays back arrives, and the next start waits again', () => {
        const { timeline } = player({ whenStopped: 'animateToStart' });
        timeline.start();
        run(DELAY + 400);
        timeline.stop();
        expect(timeline.getState()).toBe('returning');
        expect(timeline.getCurrentTime()).toBe(400);
        run(100);
        expect(timeline.getCurrentTime()).toBe(300);
        run(300);
        expect(timeline.getState()).toBe('off');
        expect(created[0].playState).toBe('idle');

        timeline.start();
        run(DELAY);
        expect(timeline.getCurrentTime()).toBe(0);
        run(100);
        expect(timeline.getCurrentTime()).toBe(100);
    });

    it('a finish that plays back arrives', () => {
        const { timeline } = player({}, { whenFinished: 'animateToStart' });
        timeline.start();
        run(DELAY + DUR);
        run(DUR);
        expect(timeline.getState()).toBe('finished');
        expect(created[0].playState).toBe('idle');
    });

    it('a play on the way back turns around where it is', () => {
        const { timeline } = player({ whenStopped: 'animateToStart' });
        timeline.start();
        run(DELAY + 400);
        timeline.stop();
        run(100);
        timeline.play();
        run(200);
        expect(timeline.getCurrentTime()).toBe(500);
        run(DUR);
        expect(timeline.getState()).toBe('finished');
    });

    it('a stop while the delay is waited rests on the next frame — there is nothing to play back', () => {
        const { timeline } = player({ whenStopped: 'animateToStart' });
        timeline.start();
        run(DELAY / 2);
        timeline.stop();
        expect(timeline.getCurrentTime()).toBe(0);
        run(16);
        expect(timeline.getState()).toBe('off');
        expect(created[0].playState).toBe('idle');
    });

    it('the speed turned round and back keeps the place, in the content and in the delay', () => {
        const { timeline } = player();
        timeline.start();
        run(DELAY + 400);
        timeline.setSpeed(-1);
        expect(timeline.getCurrentTime()).toBe(400);
        timeline.setSpeed(2);
        expect(timeline.getCurrentTime()).toBe(400);
        expect(created[0].currentTime).toBe(DELAY + 400);

        timeline.stop();
        timeline.setSpeed(1);
        timeline.start();
        run(DELAY / 2);
        timeline.pause();
        timeline.setSpeed(-1);
        timeline.setSpeed(1);
        timeline.resume();
        run(DELAY / 2);
        expect(timeline.getCurrentTime()).toBe(0);
        run(100);
        expect(timeline.getCurrentTime()).toBe(100);
    });
});
