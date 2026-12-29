/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// States (2026-11-20; segments 2026-11-15) — named parts of a timeline, one current at a time, on the web player's frame loop.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSvgAnimationPlayer as createPlayer } from '../index';
import { PxDiagnosticCode, PxStepEvent, PxWhenIdle, type PxActionEntry, type PxActions, type PxDocument, type PxFlowStep, type PxTimelineSegment } from '@pixodesk/svg-animator-core';

/** Every player a test makes is destroyed after it — a live frame loop otherwise outlives its test's fake timers. */
const made: Array<ReturnType<typeof createPlayer>> = [];
const createSvgAnimationPlayer: typeof createPlayer = (options) => {
    const api = createPlayer(options);
    made.push(api);
    return api;
};

/** Opacity runs 0 → 1 over content 0…3000 ms, so the opacity says where the playhead is (content ms / 3000). */
/** The test's states by name, written as the steps of the flow `f` in that order — each with a window or settings plays
 *  a segment of the default timeline named after it, one with none the whole timeline. */
// 1.33: a step's "at its end, go there" is an entry of `actions` (`flowStep.finished`, `when.flowStep`); 1.35: its
// timing is a segment of its timeline — the helper takes both flat on the step, as the tests read it, and writes them as the file has them.
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
/** What a step does at its end, as the test writes it on the step: an entry of `actions` without its triggers and `when`. */
type AtEnd = DistributiveOmit<PxActionEntry, 'triggers' | 'when'>;
type TestStep = Partial<Omit<PxTimelineSegment, 'name'>> & { whenFinished?: AtEnd };
function doc(byName: Record<string, TestStep>, actions: PxActions = [{ name: 'flow.start', triggers: [{ event: 'load' }] }]): PxDocument {
    const atEnd: PxActions = [];
    const segments: Array<PxTimelineSegment> = [];
    const stepOf = (name: string, settings: Partial<Omit<PxTimelineSegment, 'name'>>): PxFlowStep => {
        if (!Object.keys(settings).length) return { name };
        segments.push({ name, inTime: 0, outTime: 3000, ...settings });
        return { name, segment: name };
    };
    const steps: Array<PxFlowStep> = Object.entries(byName).map(([name, { whenFinished, ...options }]) => {
        if (whenFinished === undefined) return stepOf(name, options);
        atEnd.push({ ...whenFinished, triggers: [{ event: PxStepEvent.finished }], when: { flowStep: { flow: 'f', step: name } } });
        return stepOf(name, options);
    });
    return {
        type: 'svg', viewBox: '0 0 10 10',
        animator: { timelines: [{ engine: 'js', outTime: 3000, segments }], 
            // no states: a file that writes no flow — its timeline plays (1.54: a flow with no step plays nothing)
            ...(steps.length ? { flows: [{ name: 'f', streams: [{ name: 'Stream1', steps }] }] } : {}), actions: [...actions, ...atEnd] },
        children: [
            { type: 'rect', id: 'r', width: 10, height: 10,
              animate: { opacity: { keyframes: [{ time: 0, value: 0 }, { time: 3000, value: 1 }] } } },
            { type: 'circle', id: 'btn', r: 2 },
        ],
    };
}

const THREE = {
    intro:   { inTime: 0,    outTime: 1000, whenFinished: { name: 'flow.next' as const, with: { flow: 'f' } } },
    loop:    { inTime: 1000, outTime: 2000, iterations: 'infinite' as const },
    success: { inTime: 2000, outTime: 3000 },
};

/** The content ms on screen. */
const contentMs = (): number => Number(document.querySelector('rect')?.getAttribute('opacity')) * 3000;

describe('states — named parts of a timeline (2026-11-20; segments 2026-11-15)', () => {
    beforeEach(() => {
        document.body.innerHTML = '<div id="box"></div><button class="next">Next</button>';
        // 'performance' faked with requestAnimationFrame: jsdom's rAF stops firing from the second test otherwise
        vi.useFakeTimers({
            toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'],
        });
    });
    afterEach(() => {
        made.splice(0).forEach(api => api.destroy());
        vi.useRealTimers();
    });

    it('starts in the first state and plays only its part', () => {
        const api = createSvgAnimationPlayer({ document: doc(THREE), container: '#box' });
        expect(api.flow.get()).toEqual('intro');
        expect(api.flow.getAll()).toEqual(['intro', 'loop', 'success']);
        vi.advanceTimersByTime(500);
        expect(contentMs()).toBeGreaterThan(400);
        expect(contentMs()).toBeLessThan(600);
        expect(api.timeline.getDuration()).toBe(1000);   // the state's pass, not the timeline's
    });

    it('a `flowStep.finished` entry: `flow.next` goes on by itself; an endless state repeats inside its part', () => {
        const changes: Array<[string, string]> = [];
        const api = createSvgAnimationPlayer({ document: doc(THREE), container: '#box', onFlowStepChange: (s, p) => changes.push([s, p]) });
        vi.advanceTimersByTime(1200);
        expect(api.flow.get()).toEqual('loop');
        expect(changes).toEqual([['loop', 'intro']]);
        vi.advanceTimersByTime(1500);
        expect(api.flow.get()).toEqual('loop');
        expect(contentMs()).toBeGreaterThanOrEqual(1000);
        expect(contentMs()).toBeLessThanOrEqual(2000);
        expect(api.timeline.getState()).toBe('playing');
    });

    it('goTo from code changes and plays; a state that ends holds its last frame, finished', () => {
        const api = createSvgAnimationPlayer({ document: doc(THREE), container: '#box' });
        vi.advanceTimersByTime(100);
        api.flow.goTo('success');
        expect(api.flow.get()).toEqual('success');
        vi.advanceTimersByTime(1200);
        expect(contentMs()).toBeCloseTo(3000, 0);
        expect(api.timeline.getState()).toBe('finished');
    });

    // going to the current state did nothing until 2026-12-05 — it plays it again now (the test after this one)
    it('an id the file does not have is ignored — the state plays on', () => {
        const api = createSvgAnimationPlayer({ document: doc(THREE), container: '#box' });
        vi.advanceTimersByTime(300);
        api.flow.goTo('nope');
        vi.advanceTimersByTime(100);
        expect(api.flow.get()).toEqual('intro');
        expect(contentMs()).toBeGreaterThan(300);   // not restarted
    });

    // 2026-12-05: a go-to the current step plays it again — a change from the step to itself
    it('going to the current step plays it again from its start; no step change is told', () => {
        const changes: Array<string> = [];
        const api = createSvgAnimationPlayer({ document: doc(THREE), container: '#box', onFlowStepChange: s => changes.push(s) });
        vi.advanceTimersByTime(300);
        api.flow.goTo('intro');
        vi.advanceTimersByTime(100);
        expect(api.flow.get()).toEqual('intro');
        expect(contentMs()).toBeLessThan(200);   // restarted
        expect(changes).toEqual([]);
    });

    it('a step whose own end goes to itself plays again — it never rests finished', () => {
        const api = createSvgAnimationPlayer({
            document: doc({
                again: { inTime: 0, outTime: 1000, whenFinished: { name: 'flow.goTo', with: { flow: 'f', step: 'again' } } },
                other: { inTime: 1000, outTime: 2000 },
            }),
            container: '#box',
        });
        vi.advanceTimersByTime(1500);
        expect(api.flow.get()).toEqual('again');
        expect(api.timeline.getState()).toBe('playing');
        expect(contentMs()).toBeGreaterThan(300);   // in its second pass, not held at its end
        expect(contentMs()).toBeLessThan(800);
    });

    // 1.43: past the last, the flow's Entry step — the first only while the flow starts there (`…OrWrap` went to the first)
    it('nextOrEntry after the last goes to the Entry step — where the flow starts, not its first step', () => {
        const d = doc(THREE, []);
        const flows = d.animator?.flows;
        if (!d.animator || !flows) throw new Error('no flows');
        d.animator = { ...d.animator, flows: [{ name: flows[0].name, streams: [{ ...(flows[0].streams?.[0] ?? { name: 's' }), initialStep: 'loop' }] }] };
        const api = createSvgAnimationPlayer({ document: d, container: '#box' });
        expect(api.flow.get()).toEqual('loop');
        api.flow.goTo('success');
        api.flow.nextOrEntry();
        expect(api.flow.get()).toEqual('loop');
    });

    // 1.30: going round is the `…OrEntry` / `…OrLast` calls' (it was `next` / `previous`'s until then)
    it('nextOrEntry after the last goes to the first; previousOrLast before the first, to the last', () => {
        const api = createSvgAnimationPlayer({ document: doc(THREE, []), container: '#box' });
        api.flow.previousOrLast();
        expect(api.flow.get()).toEqual('success');
        api.flow.nextOrEntry();
        expect(api.flow.get()).toEqual('intro');
    });

    it('1.30: next on the last step and previous on the first do nothing', () => {
        const api = createSvgAnimationPlayer({ document: doc(THREE, []), container: '#box' });
        api.flow.previous();
        expect(api.flow.get()).toEqual('intro');
        api.flow.goTo('success');
        api.flow.next();
        expect(api.flow.get()).toEqual('success');
    });

    it('an entry names a flowStep: `flow.goTo` success on a click', () => {
        const api = createSvgAnimationPlayer({ document: doc(THREE, [{ name: 'flow.start', triggers: [{ event: 'load' }] }, { name: 'flow.goTo', with: { flow: 'f', step: 'success' }, triggers: [{ event: 'click' }] }]), container: '#box' });
        vi.advanceTimersByTime(100);
        document.querySelector('svg')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(api.flow.get()).toEqual('success');
    });

    // 2026-12-08: one click fired both arrows of a toggle drawn as two go-tos — the first moved the flow, the second read the new step
    describe('a toggle drawn as two go-tos on one click (A → B at A, B → A at B) — one step per click, read as the flow was when it came', () => {
        const TWO = { a: { inTime: 0, outTime: 1000 }, b: { inTime: 1000, outTime: 2000 } };
        const toB: PxActionEntry = { name: 'flow.goTo', with: { flow: 'f', step: 'b' }, triggers: [{ event: 'click' }], when: { flowStep: { flow: 'f', step: 'a' } } };
        const toA: PxActionEntry = { name: 'flow.goTo', with: { flow: 'f', step: 'a' }, triggers: [{ event: 'click' }], when: { flowStep: { flow: 'f', step: 'b' } } };
        const click = (): void => { document.querySelector('svg')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); };
        for (const [order, entries] of [['A → B first', [toB, toA]], ['B → A first', [toA, toB]]] as const) {
            it(order, () => {
                const changes: Array<string | undefined> = [];
                const api = createSvgAnimationPlayer({ document: doc(TWO, [{ name: 'flow.start', triggers: [{ event: 'load' }] }, ...entries]), container: '#box', onFlowStepChange: s => changes.push(s) });
                vi.advanceTimersByTime(100);
                changes.length = 0;
                click();
                expect([api.flow.get(), changes]).toEqual(['b', ['b']]);
                click();
                expect([api.flow.get(), changes]).toEqual(['a', ['b', 'a']]);
                click();
                expect(api.flow.get()).toEqual('b');
            });
        }
    });

    // 2026-12-09: Shift + click matched both entries from A (the one with `shiftKey` first) — both moved the flow, the last won
    it('two entries from one step heard on one event — the first that holds moves the flow, once (a step takes one move per event)', () => {
        const THREE = { a: { inTime: 0, outTime: 1000 }, b: { inTime: 1000, outTime: 2000 }, c: { inTime: 2000, outTime: 3000 } };
        const toC: PxActionEntry = { name: 'flow.goTo', with: { flow: 'f', step: 'c' }, triggers: [{ event: 'click', with: { shiftKey: true } }], when: { flowStep: { flow: 'f', step: 'a' } } };
        const toB: PxActionEntry = { name: 'flow.goTo', with: { flow: 'f', step: 'b' }, triggers: [{ event: 'click' }], when: { flowStep: { flow: 'f', step: 'a' } } };
        const toA: PxActionEntry = { name: 'flow.goTo', with: { flow: 'f', step: 'a' }, triggers: [{ event: 'click' }], when: { flowStep: { flow: 'f', step: 'c' } } };
        const click = (shiftKey: boolean): void => { document.querySelector('svg')?.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey })); };
        const changes: Array<string | undefined> = [];
        const api = createSvgAnimationPlayer({ document: doc(THREE, [{ name: 'flow.start', triggers: [{ event: 'load' }] }, toC, toB, toA]), container: '#box', onFlowStepChange: s => changes.push(s) });
        vi.advanceTimersByTime(100);
        changes.length = 0;
        click(true);
        expect([api.flow.get(), changes]).toEqual(['c', ['c']]);
        click(false);   // from c back to a — the entries from a wait for the next click
        expect([api.flow.get(), changes]).toEqual(['a', ['c', 'a']]);
        click(false);
        expect([api.flow.get(), changes]).toEqual(['b', ['c', 'a', 'b']]);
    });

    // 2026-12-09: segments touching a sprite's step keys (0–100, 100–200 …) rested on the NEXT key — one face too far
    it('a segment that ends where the next step key starts rests on its own value — the one just before its out', () => {
        const faces: PxDocument = {
            type: 'svg', viewBox: '0 0 10 10',
            animator: {
                timelines: [{ engine: 'js', outTime: 600, segments: [1, 2, 3, 4, 5, 6].map(n => ({ name: 'f' + n, inTime: (n - 1) * 100, outTime: n * 100 })) }],
                flows: [{ name: 'dice', streams: [{ name: 'Stream1', steps: [1, 2, 3, 4, 5, 6].map(n => ({ name: 'f' + n, segment: 'f' + n })) }] }],
                actions: [{ name: 'flow.nextOrEntry', with: { flow: 'dice' }, triggers: [{ event: 'click' }] }],
            },
            children: [{ type: 'rect', id: 'face', width: 1, height: 1,
                animate: { x: { keyframes: [1, 2, 3, 4, 5, 6].map(n => ({ time: (n - 1) * 100, value: n, easing: { type: 'step' as const } })) } } }],
        };
        createSvgAnimationPlayer({ document: faces, container: '#box' });
        vi.advanceTimersByTime(300);
        const face = (): number => Number(document.querySelector('rect')?.getAttribute('x'));
        const shown: Array<number> = [];
        for (let i = 0; i < 6; i++) {
            document.querySelector('svg')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            vi.advanceTimersByTime(300);   // each step 100 ms — finished and resting
            shown.push(face());
        }
        expect(shown).toEqual([2, 3, 4, 5, 6, 1]);
    });

    it('an event on one element of the picture, and one on an element of the page', () => {
        const api = createSvgAnimationPlayer({
            // 1.30: `flow.nextOrEntry`, so the page button is seen to move the flow from the last step
            document: doc(THREE, [{ name: 'flow.goTo', with: { flow: 'f', step: 'success' }, triggers: [{ event: 'click', element: '#btn' }] }, { name: 'flow.nextOrEntry', with: { flow: 'f' }, triggers: [{ event: 'click', selector: '.next' }] }]),
            container: '#box',
        });
        document.querySelector('rect')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(api.flow.get()).toEqual('intro');           // not that element
        document.querySelector('circle')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));   // its fresh id is followed
        expect(api.flow.get()).toEqual('success');
        document.querySelector('button.next')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(api.flow.get()).toEqual('intro');           // after the last, the first
    });

    it('a key, narrowed by `with` — heard while the picture is in view and no field has the focus', () => {
        const api = createSvgAnimationPlayer({
            document: doc(THREE, [{ name: 'flow.next', with: { flow: 'f' }, triggers: [{ event: 'keyDown', with: { key: 'Enter', metaOrCtrlKey: true } }] }]),
            container: '#box',
        });
        const svg = document.querySelector('svg');
        if (!svg) throw new Error('no svg');
        vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 100));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        expect(api.flow.get()).toEqual('intro');           // without ⌘ / Ctrl
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }));
        expect(api.flow.get()).toEqual('loop');
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true }));
        expect(api.flow.get()).toEqual('success');
    });

    it('`starts: whenPreviousStepEnds` finishes the pass before the next state plays', () => {
        const api = createSvgAnimationPlayer({ document: doc(THREE), container: '#box' });
        vi.advanceTimersByTime(1300);                    // intro done, 300 ms into the loop
        expect(api.flow.get()).toEqual('loop');
        api.flow.goTo('success', { transition: { starts: 'whenPreviousStepEnds' } });
        // 1.34 (D7): the flow is in the step it goes to from the request — the loop still finishes its pass on screen
        expect(api.flow.get()).toEqual('success');
        vi.advanceTimersByTime(100);
        expect(contentMs()).toBeGreaterThanOrEqual(1000);
        expect(contentMs()).toBeLessThan(2000);
        vi.advanceTimersByTime(800);
        expect(api.flow.get()).toEqual('success');
        expect(contentMs()).toBeGreaterThanOrEqual(2000);
    });

    it('the newest request wins while a change waits for its start (`switchImmediately`)', () => {
        const api = createSvgAnimationPlayer({ document: doc(THREE), container: '#box' });
        vi.advanceTimersByTime(1300);
        api.flow.goTo('success', { transition: { starts: 'whenPreviousStepEnds' } });
        api.flow.goTo('intro');
        vi.advanceTimersByTime(900);
        expect(api.flow.get()).toEqual('intro');
    });

    it('an automatic ring of empty states cannot spin within one frame', () => {
        const api = createSvgAnimationPlayer({
            document: doc({
                a: { inTime: 0, outTime: 0, whenFinished: { name: 'flow.goTo' as const, with: { flow: 'f', step: 'b' } } },
                b: { inTime: 0, outTime: 0, whenFinished: { name: 'flow.goTo' as const, with: { flow: 'f', step: 'a' } } },
            }),
            container: '#box',
        });
        vi.advanceTimersByTime(200);                     // returns: each hop waits for a frame
        expect(['a', 'b']).toContain(api.flow.get());
        api.destroy();
    });

    it('a goTo naming a state the file lacks is reported (1114) — on a click and at a step\'s end (`flowStep.finished`)', () => {
        const warnings: Array<PxDiagnosticCode> = [];
        createSvgAnimationPlayer({
            document: doc({ ...THREE, intro: { ...THREE.intro, whenFinished: { name: 'flow.goTo' as const, with: { flow: 'f', step: 'lop' } } } },
                [{ name: 'flow.start', triggers: [{ event: 'load' }] }, { name: 'flow.goTo', with: { flow: 'f', step: 'sucess' }, triggers: [{ event: 'click' }] }]),
            container: '#box',
            onWarning: (w) => warnings.push(w.code),
        });
        expect(warnings.filter(c => c === PxDiagnosticCode.flowStepNotFound)).toHaveLength(2);
    });

    it('`next` follows the LIST, not the timeline: a later part listed first plays first', () => {
        const api = createSvgAnimationPlayer({ document: doc({ success: THREE.success, intro: THREE.intro }, []), container: '#box' });
        expect(api.flow.getAll()).toEqual(['success', 'intro']);
        expect(api.flow.get()).toEqual('success');
        api.flow.next();
        expect(api.flow.get()).toEqual('intro');
    });

    it('an id used twice: the first is played, the later ignored and reported (1115)', () => {
        const warnings: Array<PxDiagnosticCode> = [];
        const twice: PxDocument = doc(THREE);
        const states = twice.animator?.flows?.[0]?.streams?.[0]?.steps;
        if (!states) throw new Error('no states');
        states.push({ name: 'intro', segment: 'success' });
        const api = createSvgAnimationPlayer({ document: twice, container: '#box', onWarning: (w) => warnings.push(w.code) });
        expect(api.flow.getAll()).toEqual(['intro', 'loop', 'success']);
        expect(warnings).toContain(PxDiagnosticCode.flowStepIdDuplicate);
    });

    const click = (): void => { document.querySelector('svg')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); };

    it('`when.flowStep` (1.29 `from`): an entry holds only while the flow is at one of its steps', () => {
        const api = createSvgAnimationPlayer({
            document: doc(THREE, [{ name: 'flow.start', triggers: [{ event: 'load' }] }, { name: 'flow.goTo', with: { flow: 'f', step: 'success' }, triggers: [{ event: 'click' }], when: { flowStep: { flow: 'f', step: 'loop' } } }]),
            container: '#box',
        });
        vi.advanceTimersByTime(100);
        click();
        expect(api.flow.get()).toEqual('intro');           // not from intro
        vi.advanceTimersByTime(1100);                         // intro ends → loop
        click();
        expect(api.flow.get()).toEqual('success');
    });

    it('a `flowStep.finished` entry with no `when.flowStep` is every step\'s end', () => {
        const api = createSvgAnimationPlayer({
            document: doc({ a: { inTime: 0, outTime: 500 }, b: { inTime: 500, outTime: 1000 }, c: { inTime: 1000, outTime: 3000 } },
                [{ name: 'flow.start', triggers: [{ event: 'load' }] }, { name: 'flow.next', with: { flow: 'f' }, triggers: [{ event: PxStepEvent.finished }] }]),
            container: '#box',
        });
        vi.advanceTimersByTime(600);
        expect(api.flow.get()).toEqual('b');
        vi.advanceTimersByTime(600);
        expect(api.flow.get()).toEqual('c');
    });

    it('1.30: a `flowStep.finished` next at the last step\'s end — it stays there, finished; `flow.nextOrEntry` goes round', () => {
        const steps = { a: { inTime: 0, outTime: 500 }, b: { inTime: 500, outTime: 1000 } };
        const stays = createSvgAnimationPlayer({
            document: doc(steps, [{ name: 'flow.start', triggers: [{ event: 'load' }] }, { name: 'flow.next', with: { flow: 'f' }, triggers: [{ event: PxStepEvent.finished }] }]),
            container: '#box',
        });
        vi.advanceTimersByTime(1200);
        expect(stays.flow.get()).toEqual('b');
        expect(stays.timeline.getState()).toBe('finished');
        stays.destroy();
        const wraps = createSvgAnimationPlayer({
            document: doc(steps, [{ name: 'flow.start', triggers: [{ event: 'load' }] }, { name: 'flow.nextOrEntry', with: { flow: 'f' }, triggers: [{ event: PxStepEvent.finished }] }]),
            container: '#box',
        });
        vi.advanceTimersByTime(1200);
        expect(wraps.flow.get()).toEqual('a');
    });

    it('1.30: next pressed twice while a step finishes its pass — counted from where it is heading, two steps on', () => {
        const api = createSvgAnimationPlayer({
            document: doc({
                a: { inTime: 0, outTime: 1000, iterations: 'infinite' },
                b: { inTime: 1000, outTime: 2000 },
                c: { inTime: 2000, outTime: 3000 },
            }),
            container: '#box',
        });
        vi.advanceTimersByTime(300);
        api.flow.next({ transition: { starts: 'whenPreviousStepEnds' } });
        api.flow.next({ transition: { starts: 'whenPreviousStepEnds' } });
        // 1.34 (D7): the flow is in the step it goes to from the request — `a` still finishes its pass on screen
        expect(api.flow.get()).toEqual('c');
        vi.advanceTimersByTime(100);
        expect(contentMs()).toBeLessThan(1000);
        vi.advanceTimersByTime(700);
        expect(api.flow.get()).toEqual('c');
        expect(contentMs()).toBeGreaterThanOrEqual(2000);
        api.flow.next();                                     // the last: nothing
        expect(api.flow.get()).toEqual('c');
    });

    it('a go-to\'s own `with.transition.starts` — the step finishes its pass first', () => {
        const api = createSvgAnimationPlayer({
            document: doc(THREE, [{ name: 'flow.start', triggers: [{ event: 'load' }] }, { name: 'flow.goTo', with: { flow: 'f', step: 'success', transition: { starts: 'whenPreviousStepEnds' } }, triggers: [{ event: 'click' }] }]),
            container: '#box',
        });
        vi.advanceTimersByTime(1300);                        // 300 ms into the loop (it leaves at once by itself)
        click();
        // 1.34 (D7): the flow is in the step it goes to from the click — the loop finishes its pass first on screen
        expect(api.flow.get()).toEqual('success');
        vi.advanceTimersByTime(100);
        expect(contentMs()).toBeGreaterThanOrEqual(1000);
        expect(contentMs()).toBeLessThan(2000);
        vi.advanceTimersByTime(800);
        expect(contentMs()).toBeGreaterThanOrEqual(2000);
    });

    it('a flow of one timeline is stopped as its `whenStopped` says (1.54; a stop entry\'s own until then) — the picture travels back instead of jumping', () => {
        const d = doc({ only: {} }, [{ name: 'flow.start', triggers: [{ event: 'load' }] }, { name: 'flow.stop', triggers: [{ event: 'click' }] }]);
        const flow = d.animator?.flows?.[0];
        if (flow) flow.whenStopped = 'animateToStart';
        const api = createSvgAnimationPlayer({ document: d, container: '#box' });
        vi.advanceTimersByTime(1000);
        click();
        vi.advanceTimersByTime(32);
        expect(contentMs()).toBeGreaterThan(500);            // no snap to the start
        expect(api.timeline.getState()).toBe('returning');
        vi.advanceTimersByTime(3000);
        expect(contentMs()).toBe(0);
        expect(api.timeline.getState()).toBe('off');
    });

    it('`whenIdle`, what shows while off: the first frame of the first step — a stop goes back there (1.54) — or the drawing', () => {
        const drawn = 0.9;
        const make = (whenIdle: PxWhenIdle) => {
            const d = doc({ first: { inTime: 0, outTime: 1000 }, second: { inTime: 1500, outTime: 3000 } }, []);
            const flow = d.animator?.flows?.[0];
            if (flow) flow.whenIdle = whenIdle;
            const rect = d.children?.[0];
            if (rect) rect.opacity = drawn;
            return createSvgAnimationPlayer({ document: d, container: '#box' });
        };
        for (const [whenIdle, atRest] of [[PxWhenIdle.firstFrame, 0], [PxWhenIdle.static, drawn * 3000]] as const) {
            const api = make(whenIdle);
            expect(contentMs()).toBeCloseTo(atRest, 0);
            api.flow.goTo('second');
            vi.advanceTimersByTime(300);
            expect(contentMs()).toBeGreaterThan(1500);
            expect(contentMs()).toBeLessThan(2000);
            api.timeline.stop();
            expect(contentMs()).toBeCloseTo(atRest, 0);
            expect(api.flow.get()).toBe('first');
            api.destroy();
        }
    });

    it('a file with no states: get() is empty and the controls do nothing', () => {
        const api = createSvgAnimationPlayer({
            document: { type: 'svg', animator: { timelines: [{ engine: 'js', outTime: 1000 }] }, children: [] },
            container: '#box',
        });
        expect(api.flow.get()).toBeUndefined();
        api.flow.next();
        expect(api.flow.getAll()).toEqual([]);
    });
});
