/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// The PLAYER'S OWN entries — `variable.set` and `timeline.playSegment` belong to no flow: one handler hears them for the
// whole picture, whatever the story's order and whatever plays first (a scroll timeline wires no triggers). A step limit
// (`when.flowStep`) is read from every flow, whoever hears the entry (2026-12-21).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSvgAnimationPlayer as createPlayer } from '../index';
import type { PxActions, PxDocument, PxFlowStep } from '@pixodesk/svg-animator-core';

type SetEntry = Extract<PxActions[number], { name: 'variable.set' }>;

/** The steps of each stream. */
const STEPS: Record<string, Array<PxFlowStep>> = {
    fish: [{ name: 'stay', timeline: 'tf', segment: 'stay' }, { name: 'right', timeline: 'tf', segment: 'right' }],
    sea: [{ name: 'waves', timeline: 'tw' }],
    scrollIn: [{ name: 'in', timeline: 'reveal' }],
};

/** A fish and the sea: one flow `all`, its streams `order` — `fish` on `tf` (`stay` repeats for ever, `right` plays once, 1 s), `sea` on `tw`, `scrollIn`
 *  on the scroll timeline `reveal`; no step plays `tx` (segment `out` 2000–3000). */
function story(order: ReadonlyArray<string>, actions: PxActions): PxDocument {
    const track = (timeline: string) => ({ byTimeline: [{ timeline, keyframes: [{ time: 0, value: 0 }, { time: 3000, value: 30 }] }] });
    return {
        type: 'svg', viewBox: '0 0 100 100',
        animator: {
            timelines: [
                { name: 'tf', engine: 'js', outTime: 2000, segments: [
                    { name: 'stay', inTime: 0, outTime: 1000, iterations: 'infinite' },
                    { name: 'right', inTime: 1000, outTime: 2000 },
                ] },
                { name: 'tw', engine: 'js', outTime: 1000, iterations: 'infinite' },
                { name: 'tx', engine: 'js', outTime: 3000, segments: [{ name: 'out', inTime: 2000, outTime: 3000 }] },
                { name: 'reveal', type: 'scroll', engine: 'js', outTime: 1000 },
            ],
            definitions: { variables: { fish: { type: 'string', defaultValue: 'stay' } } },
            flows: [{ name: 'all', streams: order.map(name => ({ name, steps: STEPS[name] })) }],
            actions: [{ name: 'flow.start', triggers: [{ event: 'load' }] }, ...actions],
        },
        children: [
            { type: 'rect', id: 'f', x: 0, width: 1, height: 1, animate: { x: track('tf') } },
            { type: 'rect', id: 'w', x: 0, width: 1, height: 1, animate: { x: track('tw') } },
            { type: 'rect', id: 'x', x: 0, width: 1, height: 1, animate: { x: track('tx') } },
        ],
    };
}

const at = (step: string) => ({ flow: 'all', step });
const set = (value: string, rest: Pick<SetEntry, 'triggers' | 'when'> = {}): SetEntry =>
    ({ name: 'variable.set', with: { variable: 'fish', value }, triggers: [{ event: 'click' }], ...rest });
/** "at `stay`, while `fish == 'right'` → `right`", and back to `stay` at `right`'s end — the owner's fish, 2026-12-21. */
const MOVES: PxActions = [
    { name: 'flow.goTo', with: { flow: 'all', step: 'right' }, when: { flowStep: at('stay'), condition: "=fish == 'right'" } },
    { name: 'flow.goTo', with: { flow: 'all', step: 'stay' }, triggers: [{ event: 'flowStep.finished' }], when: { flowStep: at('right') } },
];
const click = (): void => { document.querySelector('svg')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); };
const xOf = (id: string): number => Number(document.querySelectorAll('rect')[['f', 'w', 'x'].indexOf(id)]?.getAttribute('x'));

describe('the player\'s own entries — heard whatever the streams\' order', () => {
    const made: Array<ReturnType<typeof createPlayer>> = [];
    const play = (order: ReadonlyArray<string>, actions: PxActions): ReturnType<typeof createPlayer> => {
        const api = createPlayer({ container: '#box', document: story(order, actions), suppressWarnings: true });
        made.push(api);
        return api;
    };
    const frames = (): void => { vi.advanceTimersByTime(100); };

    beforeEach(() => {
        document.body.innerHTML = '<div id="box"></div>';
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'] });
    });
    afterEach(() => {
        made.splice(0).forEach(api => api.destroy());
        vi.useRealTimers();
    });

    for (const order of [['fish', 'sea'], ['sea', 'fish']]) {
        it(`a set by its condition at a step of a flow — streams ${order.join(', ')}: it acts, the move does not repeat`, () => {
            const api = play(order, [...MOVES, set('stay', { triggers: [], when: { flowStep: at('right'), condition: "=fish == 'right'" } })]);
            frames();
            api.variables.set('fish', 'right');
            frames();
            expect(api.getFlow('all')?.getStream('fish')?.get()).toBe('right');
            expect(api.variables.get('fish')).toBe('stay');
            vi.advanceTimersByTime(1200);
            expect(api.getFlow('all')?.getStream('fish')?.get()).toBe('stay');
            vi.advanceTimersByTime(1500);
            expect(api.getFlow('all')?.getStream('fish')?.get()).toBe('stay');
        });

        it(`a set at a step's end — streams ${order.join(', ')}: it acts before the ways on are read`, () => {
            const api = play(order, [...MOVES, set('stay', { triggers: [{ event: 'flowStep.finished' }], when: { flowStep: at('right') } })]);
            frames();
            api.variables.set('fish', 'right');
            frames();
            expect(api.getFlow('all')?.getStream('fish')?.get()).toBe('right');
            vi.advanceTimersByTime(1200);
            expect(api.variables.get('fish')).toBe('stay');
            expect(api.getFlow('all')?.getStream('fish')?.get()).toBe('stay');
            vi.advanceTimersByTime(1500);
            expect(api.getFlow('all')?.getStream('fish')?.get()).toBe('stay');
        });

        it(`a set on a click at a step — streams ${order.join(', ')}: only while the flow is there`, () => {
            const api = play(order, [set('right', { when: { flowStep: at('stay') } })]);
            frames();
            click(); frames();
            expect(api.variables.get('fish')).toBe('right');
        });

        it(`on one click the set runs before a flow's move — streams ${order.join(', ')}: the move reads the new value`, () => {
            const api = play(order, [
                set('right'),
                { name: 'flow.goTo', with: { flow: 'all', step: 'right' }, triggers: [{ event: 'click' }], when: { flowStep: at('stay'), condition: "=fish == 'right'" } },
            ]);
            frames();
            click(); frames();
            expect(api.getFlow('all')?.getStream('fish')?.get()).toBe('right');
        });

        it(`a pause of another stream on a click at a step of the fish — streams ${order.join(', ')}: the sea stops`, () => {
            play(order, [{ name: 'flow.pause', with: { flow: 'all', stream: 'sea' }, triggers: [{ event: 'click' }], when: { flowStep: at('stay') } }]);
            vi.advanceTimersByTime(300);
            click(); frames();
            const paused = xOf('w');
            vi.advanceTimersByTime(500);
            expect(paused).toBeGreaterThan(0);
            expect(xOf('w')).toBe(paused);
        });

        it(`"Play a segment" on a click at a step — streams ${order.join(', ')}: it plays`, () => {
            play(order, [{ name: 'timeline.playSegment', with: { timeline: 'tx', segment: 'out' }, triggers: [{ event: 'click' }], when: { flowStep: at('stay') } }]);
            frames();
            click();
            vi.advanceTimersByTime(500);
            expect(xOf('x')).toBeGreaterThan(22);
            expect(xOf('x')).toBeLessThan(28);
        });
    }

    it('a flow whose first stream is on a scroll timeline: a set on a click acts (the scroll wires no triggers)', () => {
        const api = play(['scrollIn', 'fish'], [set('right')]);
        frames();
        click(); frames();
        expect(api.variables.get('fish')).toBe('right');
    });
});
