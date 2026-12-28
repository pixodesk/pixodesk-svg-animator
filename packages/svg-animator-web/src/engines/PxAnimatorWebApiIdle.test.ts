/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// What the WAAPI engine shows while off (`whenIdle`). A browser animation with no time shows nothing of its own; one that
// stands at 0, paused, shows its first frame.
//
// jsdom has no Web Animations API, so the two classes the engine constructs are stubbed — with the one rule that matters
// here: a cancelled animation has no time, and giving it one makes it a paused animation.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSvgAnimationPlayer } from '../animator/PxAnimator';
import type { PxDocumentJson } from '@pixodesk/svg-animator-core';

const DUR = 1000;

const created: Array<StubAnimation> = [];

class StubKeyframeEffect {
    constructor(readonly target: Element, readonly keyframes: unknown, private readonly timing: EffectTiming) {}
    getTiming(): EffectTiming { return this.timing; }
    updateTiming(): void {}
}

class StubAnimation {
    playState: AnimationPlayState = 'idle';
    playbackRate = 1;
    onfinish: (() => void) | null = null;
    onremove: (() => void) | null = null;
    private time: number | null = null;
    constructor(readonly effect: StubKeyframeEffect) { created.push(this); }
    get currentTime(): number | null { return this.time; }
    set currentTime(time: number | null) { this.time = time; if (this.playState === 'idle') this.playState = 'paused'; }
    play(): void { this.time ??= 0; this.playState = 'running'; }
    pause(): void { this.time ??= 0; this.playState = 'paused'; }
    cancel(): void { this.time = null; this.playState = 'idle'; }
    finish(): void { this.playState = 'finished'; }
}

/** What each built animation shows: `drawing` — none of its own; `first` — it stands at 0. */
const shown = (): Array<string> => created.map(a =>
    a.playState === 'idle' ? 'drawing' : a.playState === 'paused' && a.currentTime === 0 ? 'first' : `${a.playState} ${a.currentTime}`);

function player(stream: Record<string, unknown>, timeline: Record<string, unknown> = {}) {
    const document_: PxDocumentJson = {
        type: 'svg',
        viewBox: '0 0 100 100',
        animator: {
            timelines: [{ name: 't', engine: 'native', outTime: DUR, ...timeline }],
            flows: [{ name: 'f', streams: [{ name: 's', ...stream, steps: [{ name: 'a', timeline: 't' }] }] }],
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

describe('WAAPI engine — what shows while off (`whenIdle`)', () => {

    it('firstFrame: the first frame before the first start, and again after a stop — the state stays `off`', () => {
        const api = player({ whenIdle: 'firstFrame' });
        expect(shown()).toEqual(['first']);
        expect(api.timeline.getState()).toBe('off');

        api.timeline.start();
        expect(created[0].playState).toBe('running');
        created[0].currentTime = 400;
        api.timeline.stop();
        expect(shown()).toEqual(['first']);
        expect(api.timeline.getState()).toBe('off');
    });

    it('firstFrame: after a finish that goes back to the start', () => {
        const api = player({ whenIdle: 'firstFrame' }, { whenFinished: 'jumpToStart' });
        api.timeline.start();
        created[0].playState = 'finished';
        created[0].onfinish?.();
        expect(shown()).toEqual(['first']);
        expect(api.timeline.getState()).toBe('finished');
    });

    it('static, written or not: no animation holds anything', () => {
        for (const stream of [{ whenIdle: 'static' }, {}]) {
            created.length = 0;
            const api = player(stream);
            expect(shown()).toEqual(['drawing']);
            api.timeline.start();
            api.timeline.stop();
            expect(shown()).toEqual(['drawing']);
            api.destroy();
        }
    });

    it('a destroyed player holds nothing, whatever it showed', () => {
        const api = player({ whenIdle: 'firstFrame' });
        api.destroy();
        expect(shown()).toEqual(['drawing']);
    });
});
