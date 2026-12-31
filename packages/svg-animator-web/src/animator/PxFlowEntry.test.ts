/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// The Entry of a stream (1.55, `when.entry`): several ways lead out of it, each with its own condition or trigger; the first that holds is
// taken as the stream starts, the plain one is its `initialStep`, and with none it waits there.

import type { PxActions, PxDocument, PxFlow, PxStream } from '@pixodesk/svg-animator-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSvgAnimationPlayer as createPlayer } from './PxAnimator';

type Player = ReturnType<typeof createPlayer>;

const track = (timeline: string, from: number, to: number) => ({ byTimeline: [{ timeline, keyframes: [{ time: 0, value: from }, { time: 1000, value: to }] }] });

/** A door: open or closed as a variable says when it appears; drawn at x 7. */
function door(actions: PxActions, stream: Partial<PxStream> = {}, flow: Partial<PxFlow> = {}, engine: 'js' | 'native' = 'js'): PxDocument {
    return {
        type: 'svg', viewBox: '0 0 100 100',
        animator: {
            definitions: { variables: { isOpen: { type: 'boolean', defaultValue: false }, isLocked: { type: 'boolean', defaultValue: false } } },
            timelines: [{ name: 'open', engine, outTime: 1000 }, { name: 'closed', engine, outTime: 1000 }, { name: 'locked', engine, outTime: 1000 }],
            flows: [{ name: 'Door', whenOutOfView: 'continue', streams: [
                { name: 'Leaf', steps: [{ name: 'closed', timeline: 'closed' }, { name: 'open', timeline: 'open' }, { name: 'locked', timeline: 'locked' }], ...stream },
            ], ...flow }],
            actions,
        },
        children: [{ type: 'rect', id: 'leaf', x: 7, width: 1, height: 1, animate: { x: { byTimeline: [
            ...track('closed', 100, 200).byTimeline, ...track('open', 300, 400).byTimeline, ...track('locked', 500, 600).byTimeline,
        ] } } }],
    } as PxDocument;
}

const entry = { flow: 'Door' };
const load = { name: 'flow.start' as const, triggers: [{ event: 'load' as const }] };
const out = (step: string, condition?: string, more: object = {}) => ({ name: 'flow.goTo' as const, with: { flow: 'Door', step, ...more }, when: { entry, ...(condition ? { condition } : {}) } });
const outOn = (step: string, event: 'click', condition?: string) => ({ ...out(step, condition), triggers: [{ event }] });

describe('the ways out of Entry (1.55)', () => {
    const made: Array<Player> = [];
    const told: Array<string> = [];
    const play = (document_: PxDocument, variables?: Record<string, boolean>): Player => {
        const api = createPlayer({ container: '#box', document: document_, ...(variables ? { variables } : {}),
            onWarning: w => told.push(JSON.stringify(w)), onError: w => told.push(String(w) + JSON.stringify(w)), onFlowStepChange: (step, previous) => told.push(previous + '>' + step), onPlaybackFinish: () => told.push('finish'), onPlaybackStop: () => told.push('stop') });
        made.push(api);
        return api;
    };
    const run = (ms: number): void => { vi.advanceTimersByTime(ms); };
    const click = (): void => { document.querySelector('svg')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); run(40); };
    const x = (): number => Number(document.querySelector('rect')?.getAttribute('x'));

    beforeEach(() => {
        document.body.innerHTML = '<div id="box"></div>';
        told.length = 0;
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'] });
    });
    afterEach(() => {
        made.splice(0).forEach(api => api.destroy());
        vi.useRealTimers();
    });

    const twoWays = [load, out('locked', '=isLocked'), out('open', '=isOpen')];

    it('the first way that holds is taken as the stream starts, in the file\'s order', () => {
        expect(play(door(twoWays, { initialStep: 'closed' }), { isOpen: true }).flow.get()).toBe('open');
        document.body.innerHTML = '<div id="box"></div>';
        expect(play(door(twoWays, { initialStep: 'closed' }), { isOpen: true, isLocked: true }).flow.get()).toBe('locked');
        expect(told).toEqual(['>open', '>locked']);
        run(20);
        expect(x()).toBeGreaterThan(500);
    });

    it('none holds: the plain way — the step `initialStep` names', () => {
        const api = play(door(twoWays, { initialStep: 'closed' }));
        expect(api.flow.get()).toBe('closed');
        run(500);
        expect(x()).toBeGreaterThan(130);
    });

    it('none holds and there is no plain way: it waits at Entry, showing the picture as drawn — and goes as a condition turns true', () => {
        const api = play(door(twoWays));
        run(3000);
        expect([api.flow.get(), api.timeline.getState(), x(), told]).toEqual([undefined, 'playing', 7, []]);
        api.variables.set('isOpen', true);
        run(60);
        expect([api.flow.get(), told]).toEqual(['open', ['>open']]);
        run(1100);
        expect([x(), told]).toEqual([400, ['>open', 'finish']]);
    });

    it('paused at Entry it does not go; it does as it carries on', () => {
        const api = play(door(twoWays));
        run(50);
        api.flow.pause();
        expect(api.timeline.getState()).toBe('paused');
        api.variables.set('isOpen', true);
        run(200);
        expect(api.flow.get()).toBe(undefined);
        api.flow.resume();
        run(60);
        expect(api.flow.get()).toBe('open');
    });

    it('a way out on a click: it waits for it; the condition is read at the click; "any step" is never Entry', () => {
        const api = play(door([load, outOn('open', 'click', '=!isLocked'), { name: 'flow.goTo', with: { flow: 'Door', step: 'locked' }, triggers: [{ event: 'click' }] }]), { isLocked: true });
        run(50);
        click();
        expect(api.flow.get()).toBe(undefined);
        api.variables.set('isLocked', false);
        run(50);
        expect(api.flow.get()).toBe(undefined);
        click();
        expect(api.flow.get()).toBe('open');
        click();
        expect(api.flow.get()).toBe('locked');
    });

    it('a click that starts the flow and is a way out of Entry does both', () => {
        const api = play(door([{ name: 'flow.start', triggers: [{ event: 'click' }] }, outOn('open', 'click')]));
        run(50);
        expect([api.timeline.getState(), x()]).toEqual(['off', 7]);
        click();
        expect([api.flow.get(), api.timeline.getState()]).toEqual(['open', 'playing']);
    });

    it('a stop goes back to Entry; a start reads the ways again', () => {
        const api = play(door(twoWays, { initialStep: 'closed' }), { isOpen: true });
        run(500);
        api.flow.stop();
        expect([api.flow.get(), api.timeline.getState(), x()]).toEqual([undefined, 'off', 7]);
        api.variables.set('isOpen', false);
        run(50);
        expect(api.flow.get()).toBe(undefined);
        api.flow.start();
        expect(api.flow.get()).toBe('closed');
        api.variables.set('isLocked', true);
        run(50);
        expect(api.flow.get()).toBe('closed');
        api.flow.start();
        expect([api.flow.get(), told]).toEqual(['locked', ['>open', 'stop', '>closed', 'closed>locked']]);
    });

    it('`nextOrEntry` past the last step goes through Entry — straight to its first way that holds', () => {
        const api = play(door([...twoWays, { name: 'flow.nextOrEntry', with: { flow: 'Door' }, triggers: [{ event: 'click' }] }], { initialStep: 'closed' }), { isLocked: true });
        expect(api.flow.get()).toBe('locked');
        api.variables.set('isLocked', false); api.variables.set('isOpen', true);
        run(50);
        click();
        expect([api.flow.get(), told]).toEqual(['open', ['>locked', 'locked>open']]);
        api.variables.set('isOpen', false);
        api.flow.goTo('locked');
        run(50);
        click();
        expect(api.flow.get()).toBe('closed');
    });

    it('`nextOrEntry` with no way that holds rests at Entry until one does', () => {
        const api = play(door([...twoWays, { name: 'flow.nextOrEntry', with: { flow: 'Door' }, triggers: [{ event: 'click' }] }]), { isLocked: true });
        api.variables.set('isLocked', false);
        run(50);
        click();
        expect([api.flow.get(), x()]).toEqual([undefined, 7]);
        api.variables.set('isOpen', true);
        run(60);
        expect(api.flow.get()).toBe('open');
    });

    it('a way out with a blend: from the picture as drawn', () => {
        const api = play(door([load, out('open', '=isOpen', { transition: { duration: 400 } })]), { isOpen: true });
        run(200);
        expect(api.flow.get()).toBe('open');
        // half way from 7 to about 320
        expect(x()).toBeGreaterThan(120);
        expect(x()).toBeLessThan(220);
        run(300);
        expect(x()).toBeGreaterThan(330);
    });

    it('the flow\'s `delay` is waited before the first step, and at Entry before a condition is read', () => {
        const api = play(door(twoWays, { initialStep: 'closed' }, { delay: 500 }));
        run(400);
        expect(x()).toBe(7);
        run(400);
        expect(x()).toBeGreaterThan(110);
        api.destroy();
        document.body.innerHTML = '<div id="box"></div>';
        const waits = play(door(twoWays, {}, { delay: 500 }));
        waits.variables.set('isOpen', true);
        run(400);
        expect(waits.flow.get()).toBe(undefined);
        run(200);
        expect(waits.flow.get()).toBe('open');
    });

    it('`whenIdle: firstFrame`: Entry shows the first frame of the step `initialStep` names', () => {
        const api = play(door([...twoWays.slice(1)], { initialStep: 'closed' }, { whenIdle: 'firstFrame' }));
        run(50);
        expect([api.timeline.getState(), x()]).toEqual(['off', 100]);
    });

    it('`whenIdle: firstFrame` with a condition or a trigger on every way: the first frame of the first way the file lists', () => {
        play(door(twoWays, {}, { whenIdle: 'firstFrame' }));
        run(50);
        // it stands on a moment of 1 ms
        expect(x()).toBeCloseTo(500, 0);
        document.body.innerHTML = '<div id="box"></div>';
        // in the order of the file — a trigger and a condition alike
        play(door([load, outOn('open', 'click'), out('locked', '=isLocked')], {}, { whenIdle: 'firstFrame' }));
        run(50);
        expect(x()).toBeCloseTo(300, 0);
        click();
        run(500);
        expect(x()).toBeGreaterThan(330);
    });

    it('`whenIdle: static` with no plain way: the picture as drawn', () => {
        play(door(twoWays, {}, { whenIdle: 'static' }));
        run(50);
        expect(x()).toBe(7);
    });

    it('next at Entry goes to the first step, previous nowhere, `previousOrLast` to the last', () => {
        const api = play(door(twoWays));
        api.flow.previous();
        run(50);
        expect(api.flow.get()).toBe(undefined);
        api.flow.next();
        run(50);
        expect(api.flow.get()).toBe('closed');
        api.flow.stop();
        api.flow.previousOrLast();
        run(50);
        expect(api.flow.get()).toBe('locked');
        expect(api.flow.getAll()).toEqual(['closed', 'open', 'locked']);
    });

    it('a stream with no way out of its own starts at its first step, as ever', () => {
        expect(play(door([load])).flow.get()).toBe('closed');
    });
});
