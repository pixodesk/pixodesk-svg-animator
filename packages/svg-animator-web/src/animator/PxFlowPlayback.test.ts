/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// A flow has ONE playback (1.54, core `PxFlowPlayback`): an event is answered once for all its streams, a start and a stop go to the
// first steps, one gate, and a paused flow moves no stream.

import type { PxActions, PxDocument, PxFlow, PxTimeline } from '@pixodesk/svg-animator-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSvgAnimationPlayer as createPlayer } from './PxAnimator';

type Player = ReturnType<typeof createPlayer>;

const track = (timeline: string, ms: number) => ({ byTimeline: [{ timeline, keyframes: [{ time: 0, value: 0 }, { time: ms, value: 100 }] }] });

/** The sea (its waves repeat for ever, a pass 1 s) and a fish that swims once, 300 ms, each in a stream of its own; `rest` is a point of
 *  the fish's timeline. */
function fish(actions: PxActions, flow: Partial<PxFlow> = {}, swim: Partial<PxTimeline> = {}): PxDocument {
    return {
        type: 'svg', viewBox: '0 0 100 100',
        animator: {
            timelines: [
                { name: 'waves', engine: 'js', outTime: 1000, iterations: 'infinite' },
                { name: 'swim', engine: 'js', outTime: 300, ...swim } as PxTimeline,
                { name: 'dive', engine: 'js', outTime: 2000, iterations: 'infinite' },
            ],
            flows: [{ name: 'F', streams: [
                { name: 'Sea', steps: [{ name: 'waves', timeline: 'waves' }] },
                { name: 'Fish', steps: [{ name: 'swim', timeline: 'swim' }, { name: 'dive', timeline: 'dive' }] },
            ], ...flow }],
            actions,
        },
        children: [
            { type: 'rect', id: 'w', x: 0, width: 1, height: 1, animate: { x: track('waves', 1000) } },
            { type: 'rect', id: 'f', x: 0, width: 1, height: 1, animate: { x: track('swim', 300), y: track('dive', 2000) } },
        ],
    };
}

const on = (name: 'flow.start' | 'flow.play' | 'flow.stop' | 'flow.pause', event: 'load' | 'click' | 'hoverIn' | 'hoverOut') => ({ name, triggers: [{ event }] });
const goTo = (step: string, event: 'click' | 'hoverIn') => ({ name: 'flow.goTo' as const, with: { flow: 'F', step }, triggers: [{ event }] });

describe('a flow has one playback (1.54)', () => {
    const made: Array<Player> = [];
    const play = (document_: PxDocument): Player => {
        const api = createPlayer({ container: '#box', document: document_ });
        made.push(api);
        return api;
    };
    const run = (ms: number): void => { vi.advanceTimersByTime(ms); };
    const svg = (): Element | null => document.querySelector('svg');
    const click = (): void => { svg()?.dispatchEvent(new MouseEvent('click', { bubbles: true })); run(20); };
    const hover = (event: 'mouseenter' | 'mouseleave'): void => { svg()?.dispatchEvent(new MouseEvent(event)); run(20); };
    /** What each timeline's playback is: the sea's, the fish's. */
    const states = (api: Player): Array<string | undefined> => ['waves', 'swim'].map(name => api.getTimeline(name)?.getState());
    const steps = (api: Player): Array<string | undefined> => ['Sea', 'Fish'].map(name => api.flow.getStream(name)?.get());

    // the visible share, as the test says it
    let measured: Array<(ratio: number) => void> = [];
    const show = (ratio: number): void => { measured.forEach(m => m(ratio)); run(200); };

    beforeEach(() => {
        document.body.innerHTML = '<div id="box"></div>';
        measured = [];
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'] });
        vi.stubGlobal('IntersectionObserver', class {
            constructor(tell: (entries: Array<{ intersectionRatio: number; isIntersecting: boolean }>) => void) {
                measured.push(ratio => tell([{ intersectionRatio: ratio, isIntersecting: ratio > 0 }]));
            }
            observe(): void { /* the test measures */ }
            disconnect(): void { /* nothing attached */ }
            unobserve(): void { /* nothing attached */ }
            takeRecords(): Array<never> { return []; }
        });
    });
    afterEach(() => {
        made.splice(0).forEach(api => api.destroy());
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('a click that plays and pauses: the streams do the same, though one has finished', () => {
        const api = play(fish([on('flow.play', 'click'), on('flow.pause', 'click')], { whenOutOfView: 'continue' }));
        expect(api.timeline.getState()).toBe('off');
        click();
        expect(states(api)).toEqual(['playing', 'playing']);
        run(600);
        expect(states(api)).toEqual(['playing', 'finished']);
        click();
        expect([api.timeline.getState(), ...states(api)]).toEqual(['paused', 'paused', 'finished']);
        click();
        expect([api.timeline.getState(), ...states(api)]).toEqual(['playing', 'playing', 'finished']);
        click();
        expect(states(api)).toEqual(['paused', 'finished']);
    });

    it('`play()` on a paused flow: what is paused carries on, what had finished stays, what never started starts', () => {
        const api = play(fish([goTo('dive', 'hoverIn')], { whenOutOfView: 'continue' }));
        api.flow.start();
        run(600);
        api.flow.pause();
        api.flow.play();
        expect(states(api)).toEqual(['playing', 'finished']);
        api.flow.stop();
        // a connector moves one stream of a flow at rest; paused, a play starts the other too
        hover('mouseenter');
        api.flow.pause();
        api.flow.play();
        expect([states(api)[0], steps(api)]).toEqual(['playing', ['waves', 'dive']]);
    });

    it('a stop as a step ends: the flow is back at its first steps, at rest', () => {
        const api = play(fish([on('flow.start', 'load'), { name: 'flow.goTo', with: { flow: 'F', step: 'swim' }, triggers: [{ event: 'click' }] },
            { name: 'flow.stop', triggers: [{ event: 'flowStep.finished' }], when: { flowStep: { flow: 'F', step: 'swim' } } }], { whenOutOfView: 'continue' }));
        run(100);
        expect(api.timeline.getState()).toBe('playing');
        run(400);
        expect([api.timeline.getState(), ...states(api)]).toEqual(['off', 'off', 'off']);
    });

    it('the pointer comes back: what was paused carries on, what had finished does not play again', () => {
        const api = play(fish([on('flow.play', 'hoverIn'), on('flow.pause', 'hoverOut')], { whenOutOfView: 'continue' }));
        hover('mouseenter');
        run(600);
        hover('mouseleave');
        hover('mouseenter');
        expect(states(api)).toEqual(['playing', 'finished']);
    });

    it('a click that starts and stops, after a connector moved one stream: all of them stop, the next click starts all', () => {
        const api = play(fish([on('flow.start', 'click'), on('flow.stop', 'click'), goTo('dive', 'hoverIn')], { whenOutOfView: 'continue' }));
        hover('mouseenter');
        expect([api.timeline.getState(), steps(api)]).toEqual(['playing', ['waves', 'dive']]);
        click();
        expect([api.timeline.getState(), steps(api)]).toEqual(['off', ['waves', 'swim']]);
        click();
        expect([states(api), steps(api)]).toEqual([['playing', 'playing'], ['waves', 'swim']]);
    });

    it('a stop is back at the first steps, at once — whatever `whenStopped` says; a start plays from there', () => {
        const api = play(fish([on('flow.start', 'load')], { whenOutOfView: 'continue', whenStopped: 'animateToStart' }));
        run(100);
        api.flow.goTo('dive');
        run(500);
        api.flow.stop();
        expect([api.timeline.getState(), steps(api)]).toEqual(['off', ['waves', 'swim']]);
        run(500);
        expect(Array.from(document.querySelectorAll('rect'), r => Number(r.getAttribute('x')))).toEqual([0, 0]);
        api.flow.start();
        run(100);
        expect([states(api), steps(api)]).toEqual([['playing', 'playing'], ['waves', 'swim']]);
    });

    it('a start while it plays begins at the first steps again', () => {
        const api = play(fish([on('flow.start', 'load')], { whenOutOfView: 'continue' }));
        api.flow.goTo('dive');
        run(500);
        api.flow.start();
        expect(steps(api)).toEqual(['waves', 'swim']);
    });

    it('one stream paused by the page, by its timeline: the flow plays as long as another does', () => {
        const api = play(fish([on('flow.start', 'load')], { whenOutOfView: 'continue' }));
        run(100);
        api.getTimeline('waves')?.pause();
        expect(api.timeline.getState()).toBe('playing');
        api.getTimeline('swim')?.pause();
        expect(api.timeline.getState()).toBe('paused');
    });

    it('out of view, `stop`: every stream back at its first step; in view again the flow plays from there', () => {
        const api = play(fish([on('flow.start', 'load')], { whenOutOfView: 'stop' }));
        show(1);
        api.flow.goTo('dive');
        run(500);
        show(0);
        expect([api.timeline.getState(), steps(api)]).toEqual(['off', ['waves', 'swim']]);
        show(1);
        expect([api.timeline.getState(), steps(api)]).toEqual(['playing', ['waves', 'swim']]);
    });

    it('out of view, `pause`: all pause, all carry on; stopped by the page meanwhile, nothing starts by itself', () => {
        const api = play(fish([on('flow.start', 'load')]));
        show(1);
        show(0);
        expect(api.timeline.getState()).toBe('paused');
        show(1);
        expect(api.timeline.getState()).toBe('playing');
        show(0);
        api.flow.stop();
        show(1);
        expect(api.timeline.getState()).toBe('off');
    });

    it('a paused flow hears no connector; the event that carries it on is not one either — the next is', () => {
        const api = play(fish([on('flow.start', 'load'), goTo('dive', 'click')], { whenOutOfView: 'continue' }));
        run(100);
        api.flow.pause();
        click();
        expect(steps(api)).toEqual(['waves', 'swim']);
        api.flow.resume();
        click();
        expect(steps(api)).toEqual(['waves', 'dive']);
    });

    it('one click that pauses the flow and is a connector too: it pauses, and moves nothing', () => {
        const api = play(fish([on('flow.start', 'load'), on('flow.pause', 'click'), goTo('dive', 'click')], { whenOutOfView: 'continue' }));
        run(100);
        click();
        expect([api.timeline.getState(), steps(api)]).toEqual(['paused', ['waves', 'swim']]);
        // the click that carries on found it paused
        click();
        expect([api.timeline.getState(), steps(api)]).toEqual(['playing', ['waves', 'swim']]);
    });

    it('one click that starts the flow and is a connector too: it starts, and that stream goes on', () => {
        const api = play(fish([on('flow.start', 'click'), goTo('dive', 'click')], { whenOutOfView: 'continue' }));
        click();
        expect([states(api)[0], steps(api)]).toEqual(['playing', ['waves', 'dive']]);
    });

    it('a flow of one timeline: its stop plays back as `whenStopped` says, and a click after a finish that went back plays it again', () => {
        const one = (swim: Partial<PxTimeline>, flow: Partial<PxFlow>): PxDocument =>
            fish([on('flow.start', 'click'), on('flow.stop', 'click')], { whenOutOfView: 'continue', streams: [{ name: 'Fish', steps: [{ name: 'swim', timeline: 'swim' }] }], ...flow }, swim);
        const back = play(one({}, { whenStopped: 'animateToStart' }));
        click();
        run(100);
        click();
        expect(back.timeline.getState()).toBe('returning');
        document.body.innerHTML = '<div id="box"></div>';
        const again = play(one({ whenFinished: 'jumpToStart' }, {}));
        click();
        run(600);
        expect(again.timeline.getState()).toBe('finished');
        click();
        expect(again.timeline.getState()).toBe('playing');
    });

    it('a flow whose every stream went back to its start plays again on the click; one that holds a last frame stops', () => {
        const both = (whenFinished: 'jumpToStart' | 'hold'): PxDocument => {
            const d = fish([on('flow.start', 'click'), on('flow.stop', 'click')], { whenOutOfView: 'continue' }, { whenFinished: 'jumpToStart' });
            const waves = d.animator?.timelines?.[0];
            if (waves && waves.type !== 'scroll') { waves.iterations = 1; waves.whenFinished = whenFinished; }
            return d;
        };
        const again = play(both('jumpToStart'));
        click();
        run(1500);
        expect(again.timeline.getState()).toBe('finished');
        click();
        expect(again.timeline.getState()).toBe('playing');
        document.body.innerHTML = '<div id="box"></div>';
        const held = play(both('hold'));
        click();
        run(1500);
        click();
        expect(held.timeline.getState()).toBe('off');
    });

    // ── what waited for a moment when the flow was paused ───────────────────

    /** How far the fish has dived — 0: the dive has not begun. */
    const dived = (): number => Number(svg()?.querySelectorAll('rect')[1]?.getAttribute('y') ?? 0);
    /** The flow's variable `deep`. */
    const withDeep = (d: PxDocument): PxDocument => ({ ...d, animator: { ...d.animator, definitions: { variables: { deep: { type: 'boolean', defaultValue: false } } } } });

    it('a change waiting for the end of the pass waits through a pause', () => {
        const api = play(fish([on('flow.start', 'load')], { whenOutOfView: 'continue' }));
        run(100);
        api.flow.goTo('dive', { transition: { starts: 'whenPreviousStepEnds' } });
        api.flow.pause();
        run(1000);
        expect([api.timeline.getState(), dived()]).toEqual(['paused', 0]);
        api.flow.resume();
        run(100);
        expect(dived()).toBe(0);
        run(200);
        expect(dived()).toBeGreaterThan(0);
    });

    it("a condition's move waiting for the end of the pass waits through a pause, and is read at that end", () => {
        const doc = (): PxDocument => withDeep(fish([on('flow.start', 'load'), { name: 'flow.goTo', with: { flow: 'F', step: 'dive', transition: { starts: 'whenPreviousStepEnds' } }, when: { condition: '=deep', flowStep: { flow: 'F', step: 'swim' } } }],
            { whenOutOfView: 'continue' }));
        for (const deepAtTheEnd of [true, false]) {
            document.body.innerHTML = '<div id="box"></div>';
            const api = play(doc());
            run(100);
            api.variables.set('deep', true);
            run(50);
            api.flow.pause();
            run(1000);
            expect(steps(api)[1]).toBe('swim');
            api.variables.set('deep', deepAtTheEnd);
            api.flow.resume();
            run(400);
            expect(steps(api)[1]).toBe(deepAtTheEnd ? 'dive' : 'swim');
        }
    });

    it('a step that rests at its end: a condition that turns true while the flow is paused moves it as the flow carries on', () => {
        const api = play(withDeep(fish([on('flow.start', 'load'), { name: 'flow.goTo', with: { flow: 'F', step: 'dive' }, triggers: [{ event: 'flowStep.finished' }], when: { condition: '=deep', flowStep: { flow: 'F', step: 'swim' } } }],
            { whenOutOfView: 'continue' })));
        run(600);
        api.flow.pause();
        expect(states(api)).toEqual(['paused', 'finished']);
        api.variables.set('deep', true);
        run(200);
        expect([steps(api)[1], dived()]).toEqual(['swim', 0]);
        api.flow.resume();
        run(50);
        expect(steps(api)[1]).toBe('dive');
        expect(dived()).toBeGreaterThan(0);
    });

    it('a pause in the very frame a step ends: its way on waits for the flow to carry on', () => {
        const api = play(fish([on('flow.start', 'load'), { name: 'flow.goTo', with: { flow: 'F', step: 'dive' }, triggers: [{ event: 'flowStep.finished' }], when: { flowStep: { flow: 'F', step: 'swim' } } }],
            { whenOutOfView: 'continue' }));
        for (let i = 0; i < 60 && api.getTimeline('swim')?.getState() !== 'finished'; i++) run(8);
        api.flow.pause();
        run(300);
        expect([api.timeline.getState(), steps(api)[1]]).toEqual(['paused', 'swim']);
        api.flow.resume();
        run(50);
        expect(steps(api)[1]).toBe('dive');
    });

    it('a first step that moves another stream as it starts: that move stands, though the other stream starts after it', () => {
        const api = play(fish([on('flow.start', 'click'), { name: 'flow.goTo', with: { flow: 'F', step: 'dive' }, triggers: [{ event: 'flowStep.started' }], when: { flowStep: { flow: 'F', step: 'waves' } } }],
            { whenOutOfView: 'continue' }));
        click();
        expect(steps(api)).toEqual(['waves', 'dive']);
    });

    it('a start held off screen — by an event or a condition — is dropped once the page moved the flow', () => {
        for (const start of [on('flow.start', 'load'), { name: 'flow.start' as const, when: { condition: '=1 > 0' } }]) {
            const api = play(fish([start]));
            run(50);
            expect(api.timeline.getState()).toBe('off');
            api.flow.getStream('Fish')?.goTo('dive');
            run(50);
            show(1);
            expect(steps(api)[1], JSON.stringify(start)).toBe('dive');
            api.destroy();
        }
    });
});
