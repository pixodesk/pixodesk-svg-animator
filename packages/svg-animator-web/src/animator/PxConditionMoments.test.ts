/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// WHEN a connector's condition is read (2026-12-20) — a step stops for good only when nothing leads out of it:
//
// | Connector | Its condition is read |
// |---|---|
// | at a step's end (`flowStep.finished`) | at the end — and again whenever a variable changes while the step rests there |
// | …one that counts back (a `duration`) | at its moment, `duration` before the end — not as the step starts |
// | set off by a condition (no triggers), its transition waiting (`starts`) | PENDING: the flow stays; read again at the end of the pass that plays |

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSvgAnimationPlayer as createPlayer } from '../index';
import type { PxActions, PxDocument, PxStepTransition } from '@pixodesk/svg-animator-core';

type Entry = PxActions[number];
type Player = ReturnType<typeof createPlayer>;

/** `idle` and `done` play once (1 s), `loading` repeats for ever (a pass 1 s), `thrice` three times; two variables. */
function doc(actions: PxActions): PxDocument {
    return {
        type: 'svg', viewBox: '0 0 10 10',
        animator: {
            timelines: [{ engine: 'js', outTime: 4000, segments: [
                { name: 'idle', inTime: 0, outTime: 1000 },
                { name: 'loading', inTime: 1000, outTime: 2000, iterations: 'infinite' },
                { name: 'done', inTime: 2000, outTime: 3000 },
                { name: 'thrice', inTime: 3000, outTime: 4000, iterations: 3 },
            ] }],
            definitions: { variables: { unlocked: { type: 'boolean', defaultValue: false }, progress: { type: 'number', defaultValue: 0 } } },
            flows: [{ name: 'f', streams: [{ name: 'Stream1', steps: [
                { name: 'idle', segment: 'idle' },
                { name: 'loading', segment: 'loading' },
                { name: 'done', segment: 'done' },
                { name: 'thrice', segment: 'thrice' },
            ] }] }],
            actions,
        },
        children: [{ type: 'rect', id: 'r', width: 10, height: 10 }],
    };
}

const WAITS: PxStepTransition = { starts: 'whenPreviousStepEnds' };
const start: Entry = { name: 'flow.start', triggers: [{ event: 'load' }] };
/** At `from`'s end, go to `to` — while `condition` holds (none: always). */
const atEnd = (from: string, to: string, condition?: string, transition?: PxStepTransition): Entry => ({
    name: 'flow.goTo', with: { flow: 'f', step: to, ...(transition ? { transition } : {}) }, triggers: [{ event: 'flowStep.finished' }],
    when: { flowStep: { flow: 'f', step: from }, ...(condition !== undefined ? { condition } : {}) },
});
/** Set off by `condition` while the flow is at `from`. */
const onCondition = (from: string, to: string, condition: string, transition?: PxStepTransition): Entry => ({
    name: 'flow.goTo', with: { flow: 'f', step: to, ...(transition ? { transition } : {}) },
    when: { flowStep: { flow: 'f', step: from }, condition },
});
/** On a click while the flow is at `from`. */
const onClick = (from: string, to: string, transition?: PxStepTransition): Entry => ({
    name: 'flow.goTo', with: { flow: 'f', step: to, ...(transition ? { transition } : {}) }, triggers: [{ event: 'click' }],
    when: { flowStep: { flow: 'f', step: from } },
});
const click = (): void => { document.querySelector('svg')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); };

describe('when a connector\'s condition is read (2026-12-20)', () => {
    const made: Array<{ destroy(): void }> = [];
    /** The fake clock, ms since the test began. */
    let clock = 0;
    const until = (ms: number): void => { vi.advanceTimersByTime(ms - clock); clock = ms; };
    const play = (actions: PxActions): Player => {
        const api = createPlayer({ container: '#box', document: doc(actions) });
        made.push(api);
        return api;
    };
    /** A player whose flow is at `step` from 100 ms on — its first pass ends at about 1100. */
    const playAt = (step: string, actions: PxActions): Player => {
        const api = play([start, ...actions]);
        until(100);
        api.flow.goTo(step);
        return api;
    };

    beforeEach(() => {
        document.body.innerHTML = '<div id="box"></div>';
        clock = 0;
        vi.useFakeTimers({
            toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'],
        });
    });
    afterEach(() => {
        made.splice(0).forEach(api => api.destroy());
        vi.useRealTimers();
    });

    describe('a step resting at its end', () => {
        it('goes on when an at-end connector\'s condition turns true after the end', () => {
            const api = play([start, atEnd('idle', 'done', '=unlocked')]);
            until(1300);
            expect(api.flow.get()).toBe('idle');
            until(4000);
            api.variables.set('unlocked', true);
            until(4100);
            expect(api.flow.get()).toBe('done');
        });

        it('of several, the first that holds; a variable that changes nothing for them moves nothing', () => {
            const api = play([start, atEnd('idle', 'done', '=unlocked'), atEnd('idle', 'loading', '=progress >= 1')]);
            until(1300);
            api.variables.set('progress', 0.5);
            until(1400);
            expect(api.flow.get()).toBe('idle');
            api.variables.set('progress', 1);
            until(1500);
            expect(api.flow.get()).toBe('loading');
        });

        it('not before its end: played again, a value that comes meanwhile waits for the end', () => {
            const api = play([start, atEnd('idle', 'done', '=unlocked')]);
            until(1300);
            api.timeline.start();
            until(1600);
            api.variables.set('unlocked', true);
            until(1900);
            expect(api.flow.get()).toBe('idle');
            until(2600);
            expect(api.flow.get()).toBe('done');
        });
    });

    describe('an at-end connector that counts back', () => {
        const BLEND: PxStepTransition = { duration: 300 };

        it('true as the step starts, false at its moment: it stays', () => {
            const api = play([start, atEnd('idle', 'done', '=unlocked', BLEND)]);
            api.variables.set('unlocked', true);
            until(100);
            // played from its start with the value true already: its end comes at 1100, its moment at 800
            api.timeline.start();
            until(400);
            api.variables.set('unlocked', false);
            until(1400);
            expect(api.flow.get()).toBe('idle');
        });

        it('false as the step starts, true at its moment: it starts its duration before the end', () => {
            const api = play([start, atEnd('idle', 'done', '=unlocked', BLEND)]);
            until(400);
            api.variables.set('unlocked', true);
            until(600);
            expect(api.flow.get()).toBe('idle');
            until(850);
            expect(api.flow.get()).toBe('done');
        });
    });

    describe('a connector set off by a condition, its transition waiting', () => {
        it('is pending — the flow stays until the pass ends, then goes', () => {
            const api = playAt('loading', [onCondition('loading', 'done', '=progress >= 1', WAITS)]);
            until(400);
            api.variables.set('progress', 1);
            until(900);
            expect(api.flow.get()).toBe('loading');
            until(1300);
            expect(api.flow.get()).toBe('done');
        });

        it('taken back before the pass ends: it stays — and goes at a later pass\'s end, true again', () => {
            const api = playAt('loading', [onCondition('loading', 'done', '=progress >= 1', WAITS)]);
            until(400);
            api.variables.set('progress', 1);
            until(700);
            api.variables.set('progress', 0);
            until(1300);
            expect(api.flow.get()).toBe('loading');
            until(1500);
            api.variables.set('progress', 1);
            until(1900);
            expect(api.flow.get()).toBe('loading');
            until(2300);
            expect(api.flow.get()).toBe('done');
        });

        it('of two, the one that holds at the pass\'s end goes', () => {
            const api = playAt('loading', [
                onCondition('loading', 'done', '=progress >= 1', WAITS),
                onCondition('loading', 'idle', '=progress < 0', WAITS),
            ]);
            until(400);
            api.variables.set('progress', 1);
            until(700);
            api.variables.set('progress', -1);
            until(900);
            expect(api.flow.get()).toBe('loading');
            until(1300);
            expect(api.flow.get()).toBe('idle');
        });

        it('both hold at the pass\'s end: the first in the file', () => {
            const api = playAt('loading', [
                onCondition('loading', 'done', '=progress >= 1', WAITS),
                onCondition('loading', 'idle', '=unlocked', WAITS),
            ]);
            until(400);
            api.variables.set('unlocked', true);
            until(600);
            api.variables.set('progress', 1);
            until(1300);
            expect(api.flow.get()).toBe('done');
        });

        it('another connector that starts at once goes first; the pending one is dropped', () => {
            const api = playAt('loading', [
                onCondition('loading', 'done', '=progress >= 1', WAITS),
                onCondition('loading', 'thrice', '=unlocked'),
            ]);
            until(400);
            api.variables.set('progress', 1);
            until(600);
            expect(api.flow.get()).toBe('loading');
            api.variables.set('unlocked', true);
            until(700);
            expect(api.flow.get()).toBe('thrice');
            until(1400);
            expect(api.flow.get()).toBe('thrice');
        });

        it('a click that starts at once goes first', () => {
            const api = playAt('loading', [onCondition('loading', 'done', '=progress >= 1', WAITS), onClick('loading', 'thrice')]);
            until(400);
            api.variables.set('progress', 1);
            until(600);
            click();
            until(700);
            expect(api.flow.get()).toBe('thrice');
            until(1400);
            expect(api.flow.get()).toBe('thrice');
        });

        it('a click that waits is kept: it goes at the pass\'s end, the pending one does not', () => {
            const api = playAt('loading', [onCondition('loading', 'done', '=progress >= 1', WAITS), onClick('loading', 'thrice', WAITS)]);
            until(400);
            api.variables.set('progress', 1);
            until(600);
            click();
            until(1400);
            expect(api.flow.get()).toBe('thrice');
        });

        it('a step that does not play: at once', () => {
            const api = play([onCondition('idle', 'done', '=progress >= 1', WAITS)]);   // nothing starts it: it rests at `idle`
            until(500);
            api.variables.set('progress', 1);
            until(600);
            expect(api.flow.get()).toBe('done');
        });

        it('a paused flow moves nothing: its condition is read as it carries on (1.54)', () => {
            const api = playAt('loading', [onCondition('loading', 'done', '=progress >= 1')]);
            until(400);
            api.flow.pause();
            api.variables.set('progress', 1);
            until(800);
            expect(api.flow.get()).toBe('loading');
            api.flow.resume();
            until(900);
            expect(api.flow.get()).toBe('done');
        });

        it('counting back: read its duration before the pass ends', () => {
            const api = playAt('loading', [onCondition('loading', 'done', '=progress >= 1', { starts: 'durationBeforePreviousStepEnds', duration: 300 })]);
            until(400);
            api.variables.set('progress', 1);
            until(700);
            expect(api.flow.get()).toBe('loading');
            until(950);
            expect(api.flow.get()).toBe('done');
        });

        it('a step that repeats three times: at the end of the pass that plays, not at the step\'s end', () => {
            const api = playAt('thrice', [onCondition('thrice', 'done', '=progress >= 1', WAITS)]);
            until(1400);
            api.variables.set('progress', 1);
            until(1900);
            expect(api.flow.get()).toBe('thrice');
            until(2300);
            expect(api.flow.get()).toBe('done');
        });

        it('at the step\'s end a pending one that holds goes before the step\'s own connector', () => {
            const api = play([start, atEnd('idle', 'loading'), onCondition('idle', 'done', '=unlocked', WAITS)]);
            until(400);
            api.variables.set('unlocked', true);
            until(1300);
            expect(api.flow.get()).toBe('done');
        });

        it('…none holds at the step\'s end: the step\'s own connector', () => {
            const api = play([start, atEnd('idle', 'loading'), onCondition('idle', 'done', '=unlocked', WAITS)]);
            until(400);
            api.variables.set('unlocked', true);
            until(700);
            api.variables.set('unlocked', false);
            until(1300);
            expect(api.flow.get()).toBe('loading');
        });

        it('the step\'s own connector that counts back does not start while a pending one holds', () => {
            const api = play([start, atEnd('idle', 'loading', undefined, { duration: 300 }), onCondition('idle', 'done', '=unlocked', WAITS)]);
            until(400);
            api.variables.set('unlocked', true);
            until(900);
            expect(api.flow.get()).toBe('idle');
            until(1300);
            expect(api.flow.get()).toBe('done');
        });
    });
});
