/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// A STEP'S MOMENTS (1.50): `flowStep.started` — the step begins to play (its change's hand-over begins; its flow's first step
// as the flow starts) — and `flowStep.finished`, its natural end; every action may be set off by them (a step's end: flow
// actions and `variable.set` only until then).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSvgAnimationPlayer as createPlayer } from '../index';
import type { PxActions, PxDocument } from '@pixodesk/svg-animator-core';

type Entry = PxActions[number];

/** The fish: one flow `all` — its stream `fish` on `tf` (`stay` repeats for ever, `right` plays once, 1 s, then back to `stay`), its
 *  stream `sea` on `tw`, and the streams `bell` and `rain`, which wait at a first step on a point of their timeline (1.54: a flow starts
 *  as a whole). */
function story(actions: PxActions, options: { order?: ReadonlyArray<string>; start?: 'load' | 'hoverIn' } = {}): PxDocument {
    const track = (timeline: string, ms: number) => ({ byTimeline: [{ timeline, keyframes: [{ time: 0, value: 0 }, { time: ms, value: 30 }] }] });
    return {
        type: 'svg', viewBox: '0 0 100 100',
        animator: {
            timelines: [
                { name: 'tf', engine: 'js', outTime: 2000, segments: [
                    { name: 'stay', inTime: 0, outTime: 1000, iterations: 'infinite' },
                    { name: 'right', inTime: 1000, outTime: 2000 },
                ] },
                { name: 'tw', engine: 'js', outTime: 1000, iterations: 'infinite' },
                { name: 'bell', engine: 'js', outTime: 3000, segments: [{ name: 'quiet', inTime: 0, outTime: 0 }] },
                { name: 'rain', engine: 'js', outTime: 3000, iterations: 'infinite', segments: [{ name: 'dry', inTime: 0, outTime: 0 }] },
            ],
            definitions: { variables: { fish: { type: 'string', defaultValue: 'stay' }, started: { type: 'number', defaultValue: 0 } } },
            flows: [{ name: 'all', whenIdle: 'firstFrame', streams: [
                ...(options.order ?? ['fish', 'sea']).map(name => name === 'fish'
                    ? { name, steps: [{ name: 'stay', timeline: 'tf', segment: 'stay' }, { name: 'right', timeline: 'tf', segment: 'right' }] }
                    : { name, steps: [{ name: 'waves', timeline: 'tw' }] }),
                { name: 'bell', steps: [{ name: 'quiet', timeline: 'bell', segment: 'quiet' }, { name: 'ringing', timeline: 'bell' }] },
                { name: 'rain', steps: [{ name: 'dry', timeline: 'rain', segment: 'dry' }, { name: 'falling', timeline: 'rain' }] },
            ] }],
            actions: [
                { name: 'flow.start', with: { flow: 'all' }, triggers: [{ event: options.start ?? 'load' }] },
                { name: 'flow.goTo', with: { flow: 'all', step: 'right' }, when: { flowStep: at('stay'), condition: "=fish == 'right'" } },
                { name: 'flow.goTo', with: { flow: 'all', step: 'stay' }, triggers: [{ event: 'flowStep.finished' }], when: { flowStep: at('right') } },
                ...actions,
            ],
        },
        children: [
            { type: 'rect', id: 'f', x: 0, width: 1, height: 1, animate: { x: track('tf', 2000) } },
            { type: 'rect', id: 'w', x: 0, width: 1, height: 1, animate: { x: track('tw', 1000) } },
            { type: 'rect', id: 'b', x: 0, width: 1, height: 1, animate: { x: track('bell', 3000) } },
            { type: 'rect', id: 'r', x: 0, width: 1, height: 1, animate: { x: track('rain', 3000) } },
        ],
    };
}

const at = (step: string) => ({ flow: 'all', step });
const started = (step: string) => ({ triggers: [{ event: 'flowStep.started' as const }], when: { flowStep: at(step) } });
const finished = (step: string) => ({ triggers: [{ event: 'flowStep.finished' as const }], when: { flowStep: at(step) } });
const xOf = (id: string): number => Number(document.querySelectorAll('rect')[['f', 'w', 'b', 'r'].indexOf(id)]?.getAttribute('x'));
const hoverIn = (): void => { document.querySelector('svg')?.dispatchEvent(new MouseEvent('mouseenter')); };

describe('a step\'s moments (1.50)', () => {
    const made: Array<ReturnType<typeof createPlayer>> = [];
    const play = (actions: PxActions, options: { order?: ReadonlyArray<string>; start?: 'load' | 'hoverIn' } = {}): ReturnType<typeof createPlayer> => {
        const api = createPlayer({ container: '#box', document: story(actions, options), suppressWarnings: true });
        made.push(api);
        return api;
    };
    const frames = (ms = 100): void => { vi.advanceTimersByTime(ms); };

    beforeEach(() => {
        document.body.innerHTML = '<div id="box"></div>';
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'] });
    });
    afterEach(() => {
        made.splice(0).forEach(api => api.destroy());
        vi.useRealTimers();
    });

    for (const order of [['fish', 'sea'], ['sea', 'fish']]) {
        it(`C1 — a command taken once: "when \`right\` starts, \`fish\` = \`stay\`" — streams ${order.join(', ')}`, () => {
            const set: Entry = { name: 'variable.set', with: { variable: 'fish', value: 'stay' }, ...started('right') };
            const api = play([set], { order });
            frames();
            api.variables.set('fish', 'right');
            frames();
            expect(api.getFlow('all')?.getStream('fish')?.get()).toBe('right');
            expect(api.variables.get('fish')).toBe('stay');
            frames(1200);
            expect(api.getFlow('all')?.getStream('fish')?.get()).toBe('stay');
            frames(1500);
            expect(api.getFlow('all')?.getStream('fish')?.get()).toBe('stay');
        });

        it(`C2 — a stream beside another starts as a step starts — streams ${order.join(', ')}`, () => {
            play([{ name: 'flow.goTo', with: { flow: 'all', step: 'ringing' }, ...started('right') }], { order });
            frames(300);
            expect(xOf('b')).toBeCloseTo(0, 1);
            made[made.length - 1].variables.set('fish', 'right');
            frames(600);
            expect(xOf('b')).toBeGreaterThan(2);
        });

        it(`C3 — the rain starts with a step and stops as the next one starts — streams ${order.join(', ')}`, () => {
            const api = play([
                { name: 'flow.goTo', with: { flow: 'all', step: 'falling' }, ...started('right') },
                { name: 'flow.goTo', with: { flow: 'all', step: 'dry' }, ...started('stay') },
            ], { order });
            frames();
            api.variables.set('fish', 'right');
            frames(600);
            expect(xOf('r')).toBeGreaterThan(2);
            api.variables.set('fish', 'stay');
            frames(1200);
            expect(api.getFlow('all')?.getStream('fish')?.get()).toBe('stay');
            expect(xOf('r')).toBeCloseTo(0, 1);
        });

        it(`a playback action at a step's end — streams ${order.join(', ')}: the flow pauses as \`right\` ends, the sea with it`, () => {
            const api = play([{ name: 'flow.pause', with: { flow: 'all' }, ...finished('right') }], { order });
            frames();
            api.variables.set('fish', 'right');
            frames(1300);
            const paused = xOf('w');
            frames(500);
            expect(xOf('w')).toBe(paused);
        });
    }

    it('D3 — the first step starts as its flow starts — at load, heard by every flow, whatever the order', () => {
        const api = play([
            { name: 'variable.set', with: { variable: 'started', value: '=started + 1' }, ...started('stay') },
            { name: 'variable.set', with: { variable: 'started', value: '=started + 10' }, ...started('waves') },
        ], { order: ['sea', 'fish'] });
        frames();
        expect(api.variables.get('started')).toBe(11);
    });

    it('D3 — at load, a stream listed after the others hears the first step\'s start (told once every unit listens)', () => {
        play([{ name: 'flow.goTo', with: { flow: 'all', step: 'ringing' }, ...started('waves') }], { order: ['sea', 'fish'] });
        frames(600);
        expect(xOf('b')).toBeGreaterThan(2);
    });

    it('D3 — a flow that starts on a hover: its first step starts then, not at load', () => {
        const api = play([{ name: 'variable.set', with: { variable: 'started', value: '=started + 1' }, ...started('stay') }], { start: 'hoverIn' });
        frames();
        expect(api.variables.get('started')).toBe(0);
        hoverIn();
        frames();
        expect(api.variables.get('started')).toBe(1);
    });

    it('D2 — a step starts as its hand-over begins: a waiting change replaced starts nothing', () => {
        const api = play([
            { name: 'variable.set', with: { variable: 'started', value: '=started + 1' }, ...started('right') },
            // a click asks for `right`, waiting for `stay`'s pass to end; a second click takes it back before that
            { name: 'flow.goTo', with: { flow: 'all', step: 'right', transition: { duration: 200, starts: 'whenPreviousStepEnds' } }, triggers: [{ event: 'click' }], when: { flowStep: at('stay') } },
            { name: 'flow.goTo', with: { flow: 'all', step: 'stay' }, triggers: [{ event: 'click' }], when: { flowStep: at('right') } },
        ]);
        frames(100);
        document.querySelector('svg')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        frames(100);
        expect(api.getFlow('all')?.getStream('fish')?.get()).toBe('right');
        document.querySelector('svg')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        frames(1500);
        expect(api.getFlow('all')?.getStream('fish')?.get()).toBe('stay');
        expect(api.variables.get('started')).toBe(0);
    });

    it('the order at one moment: the sets first — a move\'s condition reads the new value', () => {
        const api = play([
            { name: 'variable.set', with: { variable: 'started', value: 1 }, ...started('right') },
            { name: 'flow.goTo', with: { flow: 'all', step: 'ringing' }, triggers: [{ event: 'flowStep.started' }], when: { flowStep: at('right'), condition: '=started == 1' } },
        ]);
        frames();
        api.variables.set('fish', 'right');
        frames(600);
        expect(xOf('b')).toBeGreaterThan(2);
    });

    it('another flow follows (C7): the sea goes to its step as `right` starts — and a go-to the step that starts does not loop', () => {
        const api = play([
            { name: 'flow.goTo', with: { flow: 'all', step: 'waves' }, ...started('right') },
            { name: 'flow.goTo', with: { flow: 'all', step: 'right' }, ...started('right') },
            { name: 'variable.set', with: { variable: 'started', value: '=started + 1' }, ...started('waves') },
        ]);
        frames();
        expect(api.variables.get('started')).toBe(1);
        api.variables.set('fish', 'right');
        frames(300);
        expect(api.variables.get('started')).toBe(2);
        expect(api.getFlow('all')?.getStream('fish')?.get()).toBe('right');
    });
});
