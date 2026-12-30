/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// A step that plays a flow (1.56, `step.flow`): a slide show whose slides are flows of their own. The flow starts with the step, ends it, goes
// back as the step is left; the outer flow has the one playback.

import type { PxActions, PxDocument, PxFlow } from '@pixodesk/svg-animator-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSvgAnimationPlayer as createPlayer } from './PxAnimator';

type Player = ReturnType<typeof createPlayer>;

const track = (timeline: string, from: number, to: number, ms: number) => ({ timeline, keyframes: [{ time: 0, value: from }, { time: ms, value: to }] });

/** The slides: `intro` (a title that comes in, 300 ms, beside a sun, 600 ms) and `chart` (its bars grow, then wait for a click to shrink);
 *  between them a plain step, `pause` (200 ms). Drawn at 1. */
function slides(actions: PxActions, show: Partial<PxFlow> = {}, more: ReadonlyArray<PxFlow> = []): PxDocument {
    const timeline = (name: string, outTime: number, rest: object = {}) => ({ name, engine: 'js', outTime, ...rest });
    return {
        type: 'svg', viewBox: '0 0 100 100',
        animator: {
            playByDefault: 'Show',
            timelines: [timeline('title', 300), timeline('sun', 600), timeline('grow', 400), timeline('shrink', 400), timeline('gap', 200), timeline('beat', 100, { iterations: 'infinite' })],
            flows: [
                { name: 'Show', whenOutOfView: 'continue', streams: [{ name: 'Slides', steps: [{ name: 'intro', flow: 'Intro' }, { name: 'pause', timeline: 'gap' }, { name: 'chart', flow: 'Chart' }] }], ...show },
                { name: 'Intro', streams: [{ name: 'Title', steps: [{ name: 'in', timeline: 'title' }] }, { name: 'Sun', steps: [{ name: 'rise', timeline: 'sun' }] }] },
                { name: 'Chart', streams: [{ name: 'Bars', steps: [{ name: 'grow', timeline: 'grow' }, { name: 'shrink', timeline: 'shrink' }] }] },
                ...more,
            ],
            actions,
        },
        children: [
            { type: 'rect', id: 'title', x: 1, width: 1, height: 1, animate: { x: { byTimeline: [track('title', 100, 200, 300), track('gap', 500, 600, 200)] } } },
            { type: 'rect', id: 'sun', x: 1, width: 1, height: 1, animate: { x: { byTimeline: [track('sun', 100, 200, 600)] } }, effects: { show: { when: { flowSteps: [{ flow: 'Intro', step: 'rise' }] } } } },
            { type: 'rect', id: 'bars', x: 1, width: 1, height: 1, animate: { x: { byTimeline: [track('grow', 100, 200, 400), track('shrink', 200, 100, 400), track('beat', 0, 9, 100)] } } },
        ],
    } as PxDocument;
}

const load = { name: 'flow.start' as const, triggers: [{ event: 'load' as const }] };
const on = (name: 'flow.pause' | 'flow.resume' | 'flow.stop', event: 'click') => ({ name, triggers: [{ event }] });
/** Each slide goes on to the next once it has finished. */
const goesOn = { name: 'flow.next' as const, with: { flow: 'Show', transition: { duration: 0 } }, triggers: [{ event: 'flowStep.finished' as const }] };
const shrinkOnClick = { name: 'flow.goTo' as const, with: { flow: 'Chart', step: 'shrink' }, when: { flowStep: { flow: 'Chart', step: 'grow' } }, triggers: [{ event: 'click' as const }] };

describe('a step that plays a flow (1.56)', () => {
    const made: Array<Player> = [];
    const told: Array<string> = [];
    const play = (document_: PxDocument): Player => {
        const api = createPlayer({ container: '#box', document: document_, onWarning: w => told.push(JSON.stringify(w)), onError: w => told.push(JSON.stringify(w)),
            onFlowStepChange: (step, previous, flow) => told.push(flow + ':' + previous + '>' + step), onPlaybackFinish: () => told.push('finish'), onPlaybackStop: () => told.push('stop') });
        made.push(api);
        return api;
    };
    const run = (ms: number): void => { vi.advanceTimersByTime(ms); };
    const click = (): void => { document.querySelector('svg')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); run(40); };
    const rect = (n: number): Element | null => document.querySelectorAll('rect').item(n);
    const x = (): Array<number> => [0, 1, 2].map(n => Math.round(Number(rect(n)?.getAttribute('x'))));
    const isShown = (n: number): boolean => { const el = rect(n); return el instanceof SVGElement && el.style.display !== 'none' && el.getAttribute('display') !== 'none'; };

    beforeEach(() => {
        document.body.innerHTML = '<div id="box"></div>';
        told.length = 0;
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'] });
    });
    afterEach(() => {
        made.splice(0).forEach(api => api.destroy());
        vi.useRealTimers();
    });

    it('nothing of the slides plays before the show does', () => {
        const api = play(slides([]));
        run(500);
        expect([api.timeline.getState(), api.flow.get(), x(), isShown(1), told]).toEqual(['off', 'intro', [1, 1, 1], false, []]);
    });

    it('the flow starts with the step — every stream of it — and the step ends when the last of them has', () => {
        const api = play(slides([load, goesOn]));
        run(150);
        expect(x()[0]).toBeGreaterThan(130);
        expect([x()[2], isShown(1), api.getFlow('Intro')?.getStream('Sun')?.get()]).toEqual([1, true, 'rise']);
        run(300);
        // the title has finished, the sun has not
        expect([api.flow.get(), x()[0]]).toEqual(['intro', 200]);
        run(300);
        expect(api.flow.get()).toBe('pause');
        // the slide that is left lets go; the title rides the step's own timeline now
        expect([x()[0] >= 500, x()[1], isShown(1)]).toEqual([true, 1, false]);
        run(250);
        expect(api.flow.get()).toBe('chart');
        run(600);
        expect([api.timeline.getState(), x()]).toEqual(['finished', [1, 1, 200]]);
        expect(told).toEqual(['Show:intro>pause', 'Show:pause>chart', 'finish']);
    });

    it('its connectors work while the step is on, and hear nothing before or after', () => {
        const api = play(slides([load, goesOn, shrinkOnClick]));
        run(50);
        click();
        run(1000);
        expect(api.flow.get()).toBe('chart');
        expect(api.getFlow('Chart')?.get()).toBe('grow');
        click();
        expect([api.getFlow('Chart')?.get(), told.includes('Chart:grow>shrink')]).toEqual(['shrink', true]);
        run(600);
        expect(x()[2]).toBe(100);
        api.flow.goTo('pause');
        run(40);
        expect([x()[2], api.getFlow('Chart')?.get()]).toEqual([1, undefined]);
        // back again: from its Entry
        api.flow.goTo('chart');
        run(100);
        expect(api.getFlow('Chart')?.get()).toBe('grow');
    });

    it('a pause, a resume and a stop are the outer flow\'s', () => {
        const api = play(slides([load, goesOn]));
        run(150);
        api.flow.pause();
        const at = x();
        run(1000);
        expect([x(), api.timeline.getState()]).toEqual([at, 'paused']);
        api.flow.resume();
        run(100);
        expect(x()[0]).toBeGreaterThan(at[0]);
        api.flow.stop();
        run(50);
        expect([x(), api.timeline.getState(), isShown(1)]).toEqual([[1, 1, 1], 'off', false]);
        api.flow.start();
        run(150);
        expect([api.flow.get(), x()[0] > 130, x()[0] < 170]).toEqual(['intro', true, true]);
    });

    it('its own start and pause are not used: the call says so, the action does nothing', () => {
        const api = play(slides([load, { name: 'flow.pause', with: { flow: 'Intro' }, triggers: [{ event: 'click' }] }]));
        run(100);
        click();
        expect(api.timeline.getState()).toBe('playing');
        api.getFlow('Intro')?.pause();
        expect([api.timeline.getState(), told.length, told[0]?.includes('1508')]).toEqual(['playing', 1, true]);
    });

    it('an endless flow never ends its step; a click does', () => {
        const api = play(slides([load, goesOn, { name: 'flow.goTo', with: { flow: 'Show', step: 'pause' }, when: { flowStep: { flow: 'Show', step: 'intro' } }, triggers: [{ event: 'click' }] }],
            { streams: [{ name: 'Slides', steps: [{ name: 'intro', flow: 'Beat' }, { name: 'pause', timeline: 'gap' }] }] }, [{ name: 'Beat', streams: [{ name: 'B', steps: [{ name: 'beat', timeline: 'beat' }] }] }]));
        run(5000);
        expect(api.flow.get()).toBe('intro');
        click();
        expect(api.flow.get()).toBe('pause');
    });

    it('a way out that waits for the step\'s end waits for the flow', () => {
        const api = play(slides([load, { name: 'flow.goTo', with: { flow: 'Show', step: 'chart', transition: { starts: 'whenPreviousStepEnds' } }, triggers: [{ event: 'click' }] }]));
        run(100);
        click();
        expect([x()[2], x()[0] > 130]).toEqual([1, true]);
        run(200);
        expect(x()[2]).toBe(1);
        run(400);
        expect([api.flow.get(), x()[2] > 100]).toEqual(['chart', true]);
    });

    it('a blend into and out of the step: the slide plays on in the window, then lets go', () => {
        const api = play(slides([load, { name: 'flow.goTo', with: { flow: 'Show', step: 'chart', transition: { duration: 200 } }, triggers: [{ event: 'click' }] }]));
        run(100);
        click();
        expect([isShown(1), x()[1] > 110, x()[2] > 100]).toEqual([true, true, true]);
        run(250);
        expect([isShown(1), x()[1], x()[2] > 150]).toEqual([false, 1, true]);
        expect(api.timeline.getState()).toBe('playing');
    });

    it('the show\'s `delay` is waited before the first slide\'s flow starts — a slide gone to does not wait it', () => {
        const api = play(slides([load, goesOn], { delay: 500 }));
        run(400);
        expect([api.flow.get(), x(), isShown(1)]).toEqual(['intro', [1, 1, 1], false]);
        // a pause holds the wait too
        api.flow.pause();
        run(1000);
        expect(x()).toEqual([1, 1, 1]);
        api.flow.resume();
        run(250);
        expect([x()[0] > 100, isShown(1)]).toEqual([true, true]);
        api.flow.goTo('chart');
        run(100);
        expect(x()[2]).toBeGreaterThan(110);
    });

    it('a flow inside a flow inside a flow; one that plays around itself is not read', () => {
        const deep = play(slides([load, goesOn], { streams: [{ name: 'Slides', steps: [{ name: 'part', flow: 'Part' }, { name: 'pause', timeline: 'gap' }] }] },
            [{ name: 'Part', streams: [{ name: 'P', steps: [{ name: 'intro', flow: 'Intro' }] }] }]));
        run(150);
        expect(x()[0]).toBeGreaterThan(130);
        run(600);
        expect(deep.flow.get()).toBe('pause');
        deep.destroy();
        document.body.innerHTML = '<div id="box"></div>';
        told.length = 0;
        const around = play(slides([load], { streams: [{ name: 'Slides', steps: [{ name: 'part', flow: 'Part' }, { name: 'pause', timeline: 'gap' }] }] },
            [{ name: 'Part', streams: [{ name: 'P', steps: [{ name: 'again', flow: 'Show' }] }] }]));
        expect(around.flow.get()).toBe('pause');
        expect(told.filter(t => t.includes('flowPlaysItself')).length).toBe(2);
    });

    it('a file that does not say which flow plays: the first one that no step plays', () => {
        const document_ = slides([load]);
        const { playByDefault: _named, flows = [], ...rest } = document_.animator ?? {};
        const api = play({ ...document_, animator: { ...rest, flows: [...flows].reverse() } });
        expect(api.flow.get()).toBe('intro');
    });

    it('its Entry has ways out too; a flow at its Entry has not finished', () => {
        const api = play(slides([load, goesOn, { ...shrinkOnClick, when: { entry: { flow: 'Chart' } } }],
            { streams: [{ name: 'Slides', initialStep: 'chart', steps: [{ name: 'pause', timeline: 'gap' }, { name: 'chart', flow: 'Chart' }] }] }));
        run(3000);
        expect([api.flow.get(), api.getFlow('Chart')?.get(), x()[2], api.timeline.getState()]).toEqual(['chart', undefined, 1, 'playing']);
        click();
        expect(api.getFlow('Chart')?.get()).toBe('shrink');
        run(600);
        expect(api.timeline.getState()).toBe('finished');
    });
});
