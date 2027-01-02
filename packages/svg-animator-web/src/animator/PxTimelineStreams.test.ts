/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// A stream that is one whole timeline (1.58, `{ "timeline": "bar" }`), played: it follows its variable from the first moment, beside a stream
// of steps, and the flow's start, pause and stop do not touch it. (A scroll timeline by the same rule: the plan's tests, core.)

import type { PxActions, PxDocument, PxStream } from '@pixodesk/svg-animator-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSvgAnimationPlayer as createPlayer } from './PxAnimator';

type Player = ReturnType<typeof createPlayer>;

const track = (timeline: string, from: number, to: number) => ({ byTimeline: [{ timeline, keyframes: [{ time: 0, value: from }, { time: 1000, value: to }] }] });
const load: PxActions = [{ name: 'flow.start', triggers: [{ event: 'load' }] }];

/** A ball that bounces by the clock, and a bar as wide as `level` says. */
function page(streams: Array<PxStream>, actions: PxActions = load): PxDocument {
    const doc: unknown = {
        type: 'svg', viewBox: '0 0 100 100',
        animator: {
            definitions: { variables: { level: { type: 'number', defaultValue: 250 } } },
            timelines: [{ name: 'bounce', engine: 'js', outTime: 1000 }, { name: 'bar', engine: 'js', outTime: 1000, currentTime: '=level' }],
            flows: [{ name: 'Page', whenOutOfView: 'continue', streams }],
            actions,
        },
        children: [
            { type: 'circle', id: 'ball', cx: 5, animate: { cx: track('bounce', 10, 20) } },
            { type: 'rect', id: 'bar', x: 0, animate: { width: track('bar', 0, 100) } },
        ],
    };
    return doc as PxDocument;
}
const ball: PxStream = { name: 'Ball', steps: [{ name: 'up', timeline: 'bounce' }] };

describe('a stream that is a timeline (1.58)', () => {
    const made: Array<Player> = [];
    const told: Array<string> = [];
    const warned: Array<unknown> = [];
    const play = (document_: PxDocument): Player => {
        const api = createPlayer({ container: '#box', document: document_, onWarning: (...w) => warned.push(w), onPlaybackStart: () => told.push('start'), onPlaybackFinish: () => told.push('finish'),
            onFlowStepChange: (step, previous, flow, stream) => told.push([flow, stream, previous + '>' + step].join(' ')) });
        made.push(api);
        return api;
    };
    const run = (ms: number): void => { vi.advanceTimersByTime(ms); };
    const attr = (selector: string, name: string): number => Math.round(Number(document.querySelector(selector)?.getAttribute(name)));

    beforeEach(() => {
        document.body.innerHTML = '<div id="box"></div>';
        told.length = 0;
        warned.length = 0;
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'] });
    });
    afterEach(() => {
        made.splice(0).forEach(api => api.destroy());
        vi.useRealTimers();
    });

    it.each([['after', [ball, { timeline: 'bar' }]], ['before', [{ timeline: 'bar' }, ball]]])('stands where its variable says while the ball plays — written %s the steps', (_where, streams) => {
        const api = play(page(streams));
        run(500);
        expect([attr('circle', 'cx'), attr('rect', 'width')]).toEqual([15, 25]);
        api.variables.set('level', 700);
        run(40);
        expect(attr('rect', 'width')).toBe(70);
        run(1000);
        // the page hears the ball's playback only
        expect(told).toEqual(['start', 'finish']);
        expect(warned).toEqual([]);
    });

    it('a pause and a stop of the flow do not touch it, and it is no stream to ask for', () => {
        const api = play(page([{ timeline: 'bar' }, ball]));
        run(300);
        api.flow.pause();
        const held = attr('circle', 'cx');
        api.variables.set('level', 900);
        run(300);
        expect([attr('circle', 'cx'), attr('rect', 'width')]).toEqual([held, 90]);
        api.flow.stop();
        run(40);
        expect([attr('circle', 'cx'), attr('rect', 'width')]).toEqual([5, 90]);
        expect([api.flow.getStreams(), api.flow.get()]).toEqual([['Ball'], 'up']);
    });

    it('a flow that holds nothing else: it follows its variable, and the flow\'s start says nothing', () => {
        const api = play(page([{ timeline: 'bar' }]));
        run(100);
        expect(attr('rect', 'width')).toBe(25);
        api.flow.start();
        api.getFlow('Page')?.stop();
        run(100);
        expect(attr('rect', 'width')).toBe(25);
        expect([api.flow.getStreams(), warned]).toEqual([[], []]);
    });
});
