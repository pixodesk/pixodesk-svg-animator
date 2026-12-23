/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import { PxDiagnosticCode, type PxAnimatorRuntimeConfig, type PxDiagnostics } from '@pixodesk/svg-animator-core';
import { actionRulesOf } from '@pixodesk/svg-animator-core/engine';
import { setupAnimationTriggers } from './PxAnimatorTriggers';
import type { PxEngineAnimationPlayerApi } from '../shared/PxAnimatorWebTypes';


/** Mock engine api backed by a real jsdom element as the root. STATEFUL by default: `play` / `pause` /
 *  `reset` move `isPlaying`, as the state rule reads it; an override replaces any member. */
function createMockApi(overrides: Partial<PxEngineAnimationPlayerApi> = {}) {
    const root = document.createElement('div');
    document.body.appendChild(root);
    let playing = false;
    const api: PxEngineAnimationPlayerApi = {
        isReady: vi.fn(() => true),
        getRootElement: vi.fn(() => root),
        isPlaying: vi.fn(() => playing),
        play: vi.fn(() => { playing = true; }),
        pause: vi.fn(() => { playing = false; }),
        jumpToStart: vi.fn(() => { playing = false; }),
        jumpToEnd: vi.fn(() => { playing = false; }),
        setPlaybackSpeed: vi.fn(),
        getPlaybackSpeed: vi.fn(() => 1),
        getTotalTime: vi.fn(() => 0),
        setTotalTime: vi.fn(),
        destroy: vi.fn(),
        ...overrides,
    };
    return { api, root };
}

/** The runtime view the engines pass: a one-second one-shot unless the case says otherwise; `actions` laid flat as
 *  `actionRules` (1.33), as the runtime view does. */
const setup = (api: PxEngineAnimationPlayerApi, config: PxAnimatorRuntimeConfig = {}, diag?: PxDiagnostics) =>
    setupAnimationTriggers(api, { duration: 1000, ...config, actionRules: actionRulesOf(config.actions) }, diag);

const CLICK_TOGGLE: PxAnimatorRuntimeConfig = { actions: [{ name: 'timeline.start', triggers: [{ event: 'click' }] }, { name: 'timeline.pause', triggers: [{ event: 'click' }] }] };
const HOVER_PAUSES: PxAnimatorRuntimeConfig = { actions: [{ name: 'timeline.start', triggers: [{ event: 'hoverIn' }] }, { name: 'timeline.pause', triggers: [{ event: 'hoverOut' }] }] };

// the entry fields the gate reads; the heights only matter for a target taller than the viewport
type IOEntry = { isIntersecting: boolean; intersectionRatio: number; boundingClientRect?: { height: number }; intersectionRect?: { height: number }; rootBounds?: { height: number } };

/** Stubs global IntersectionObserver; returns captured callback/options/observed. */
function stubIntersectionObserver() {
    const captured: {
        callback: ((entries: Array<IOEntry>) => void) | null;
        options: IntersectionObserverInit | undefined | null;
        observed: Element | null;
        disconnected: number;
    } = { callback: null, options: null, observed: null, disconnected: 0 };

    vi.stubGlobal('IntersectionObserver', class {
        constructor(cb: (entries: Array<IOEntry>) => void, options?: IntersectionObserverInit) {
            captured.callback = cb;
            captured.options = options;
        }
        observe(el: Element) { captured.observed = el; }
        unobserve() { /* noop */ }
        disconnect() { captured.disconnected++; }
    });
    return captured;
}


describe('setupAnimationTriggers', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    // ── what STARTS it: the event lists and the state rule ────────────────────────
    // jsdom has no IntersectionObserver, so unless a test stubs one the gate FAILS OPEN
    // and these behave exactly as they did before the gate existed.

    it("start 'load': plays immediately when document.readyState is complete", () => {
        expect(document.readyState).toBe('complete'); // jsdom precondition
        const { api } = createMockApi();

        setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }] });

        expect(api.play).toHaveBeenCalledTimes(1);
    });

    it('no trigger block: nothing starts it (1.17) — autoplay is always written, `startPlayback: load`', () => {
        const { api } = createMockApi();
        setup(api, {});
        expect(api.play).not.toHaveBeenCalled();

        const explicit = createMockApi();
        setup(explicit.api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }] });
        expect(explicit.api.play).toHaveBeenCalledTimes(1);
    });

    it('a second click always pauses — the click toggle lists click in start and pause', () => {
        const { api, root } = createMockApi({ isPlaying: vi.fn(() => true) });
        setup(api, CLICK_TOGGLE);

        root.dispatchEvent(new Event('click'));

        expect(api.pause).toHaveBeenCalledTimes(1);
        expect(api.jumpToStart).not.toHaveBeenCalled();
        expect(api.setPlaybackSpeed).not.toHaveBeenCalled();
    });

    it("start 'hoverIn': mouseenter plays", () => {
        const { api, root } = createMockApi();
        setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'hoverIn' }] }] });

        expect(api.play).not.toHaveBeenCalled();
        root.dispatchEvent(new Event('mouseenter'));
        expect(api.play).toHaveBeenCalledTimes(1);
    });

    it.each([
        { name: 'pause hoverOut (pause)', config: HOVER_PAUSES, expected: { pause: 1, jumpToStart: 0, setPlaybackSpeed: 0, play: 1 } },
        { name: 'stop hoverOut (jumpToStart)', config: { actions: [{ name: 'timeline.start', triggers: [{ event: 'hoverIn' }] }, { name: 'timeline.stop', triggers: [{ event: 'hoverOut' }] }] }, expected: { pause: 0, jumpToStart: 1, setPlaybackSpeed: 0, play: 1 } },
        { name: 'stop hoverOut + an animateToStart stop', config: { actions: [{ name: 'timeline.start', triggers: [{ event: 'hoverIn' }] }, { name: 'timeline.stop', triggers: [{ event: 'hoverOut' }] }], whenStopped: 'animateToStart' }, expected: { pause: 0, jumpToStart: 0, setPlaybackSpeed: 1, play: 2 } },
        { name: 'hoverOut not listed (continue)', config: { actions: [{ name: 'timeline.start', triggers: [{ event: 'hoverIn' }] }] }, expected: { pause: 0, jumpToStart: 0, setPlaybackSpeed: 0, play: 1 } },
    ] satisfies Array<{ name: string; config: PxAnimatorRuntimeConfig; expected: Record<string, number> }>)("hoverIn plays; mouseleave with $name", ({ config, expected }) => {
        const { api, root } = createMockApi();
        setup(api, config);

        root.dispatchEvent(new Event('mouseenter'));
        root.dispatchEvent(new Event('mouseleave'));

        expect(api.pause).toHaveBeenCalledTimes(expected.pause);
        expect(api.jumpToStart).toHaveBeenCalledTimes(expected.jumpToStart);
        expect(api.setPlaybackSpeed).toHaveBeenCalledTimes(expected.setPlaybackSpeed);
        expect(api.play).toHaveBeenCalledTimes(expected.play);
        if (config.whenStopped === 'animateToStart') {
            expect(api.setPlaybackSpeed).toHaveBeenCalledWith(-1);
        }
    });

    it('the click toggle: plays when stopped, pauses when playing', () => {
        const { api, root } = createMockApi();
        setup(api, CLICK_TOGGLE);

        root.dispatchEvent(new Event('click'));
        expect(api.play).toHaveBeenCalledTimes(1);
        expect(api.pause).not.toHaveBeenCalled();

        root.dispatchEvent(new Event('click'));
        expect(api.play).toHaveBeenCalledTimes(1);
        expect(api.pause).toHaveBeenCalledTimes(1);
    });

    it("the click toggle: a resume after the toggle's pause plays forward, never at a stale rate", () => {
        // `resume` is a copy of `start` when omitted: the third click RESUMES, and the rate is
        // never touched by any of the three.
        const order: Array<string> = [];
        let playing = false;
        const { api, root } = createMockApi({
            isPlaying: vi.fn(() => playing),
            play: vi.fn(() => { playing = true; order.push('play'); }),
            pause: vi.fn(() => { playing = false; order.push('pause'); }),
            setPlaybackSpeed: vi.fn((rate: number) => order.push('rate:' + rate)),
        });
        setup(api, CLICK_TOGGLE);

        root.dispatchEvent(new Event('click'));
        root.dispatchEvent(new Event('click'));
        root.dispatchEvent(new Event('click'));

        expect(order).toEqual(['play', 'pause', 'play']);
    });

    it('the EMPTY trigger: nothing auto-starts and no listeners react', () => {
        const { api, root } = createMockApi();
        setup(api, { actions: [] });

        root.dispatchEvent(new Event('click'));
        root.dispatchEvent(new Event('mouseenter'));

        expect(api.play).not.toHaveBeenCalled();
        expect(api.pause).not.toHaveBeenCalled();
        expect(api.jumpToStart).not.toHaveBeenCalled();
    });

    it('a list holds one event or several: a click and a hover both play; hover out pauses, either resumes', () => {
        const { api, root } = createMockApi();
        // the play list — start or carry on (1.26): a start list would restart on the hover while playing
        setup(api, { actions: [{ name: 'timeline.play', triggers: [{ event: 'click' }] }, { name: 'timeline.play', triggers: [{ event: 'hoverIn' }] }, { name: 'timeline.pause', triggers: [{ event: 'hoverOut' }] }] });

        root.dispatchEvent(new Event('click'));
        expect(api.play).toHaveBeenCalledTimes(1);
        root.dispatchEvent(new Event('mouseenter'));
        expect(api.play).toHaveBeenCalledTimes(1);          // already playing: a play has nothing to do
        root.dispatchEvent(new Event('mouseleave'));
        expect(api.pause).toHaveBeenCalledTimes(1);
        root.dispatchEvent(new Event('click'));             // paused: a play resumes
        expect(api.play).toHaveBeenCalledTimes(2);
    });

    it('the state rule: stop acts while PAUSED too; a hover out while STOPPED does nothing', () => {
        const { api, root } = createMockApi();
        setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'click' }] }, { name: 'timeline.pause', triggers: [{ event: 'click' }] }, { name: 'timeline.stop', triggers: [{ event: 'hoverOut' }] }] });

        root.dispatchEvent(new Event('mouseenter'));
        root.dispatchEvent(new Event('mouseleave'));        // stopped: not in start → nothing
        expect(api.jumpToStart).not.toHaveBeenCalled();

        root.dispatchEvent(new Event('click'));             // play
        root.dispatchEvent(new Event('click'));             // pause
        root.dispatchEvent(new Event('mouseleave'));        // paused: stop → the off
        expect(api.jumpToStart).toHaveBeenCalledTimes(1);
    });

    it('an event in both stop and pause is reported (PX1109), and pause wins', () => {
        const warn = vi.fn();
        const diag: PxDiagnostics = { warn, error: vi.fn() };
        const { api, root } = createMockApi();
        setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'hoverIn' }] }, { name: 'timeline.stop', triggers: [{ event: 'hoverOut' }] }, { name: 'timeline.pause', triggers: [{ event: 'hoverOut' }] }] }, diag);

        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0]).toContain(PxDiagnosticCode.triggerEventConflict);
        root.dispatchEvent(new Event('mouseenter'));
        root.dispatchEvent(new Event('mouseleave'));
        expect(api.pause).toHaveBeenCalledTimes(1);
        expect(api.jumpToStart).not.toHaveBeenCalled();
    });

    it('a disallowed event (PX1110) and a named resume that differs from the derivation (PX1111, once per difference) are reported; the disallowed event is not listened for', () => {
        const warn = vi.fn();
        const diag: PxDiagnostics = { warn, error: vi.fn() };
        const { api, root } = createMockApi();
        // a raw config (no document repair in between): `start` cannot use `hoverOut`; the named `resume` (hoverIn) is
        // honoured, and differs from the derivation (click) twice over — an extra event and a missing one
        setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'hoverOut' }] }, { name: 'timeline.pause', triggers: [{ event: 'click' }] }, { name: 'timeline.resume', triggers: [{ event: 'hoverIn' }] }] }, diag);

        expect(warn.mock.calls.map(c => c[1])).toEqual([PxDiagnosticCode.triggerEventNotAllowed, PxDiagnosticCode.triggerResumeDiffers, PxDiagnosticCode.triggerResumeDiffers]);
        root.dispatchEvent(new Event('mouseenter'));
        root.dispatchEvent(new Event('mouseleave'));
        expect(api.play).not.toHaveBeenCalled();
    });

    it('a start while playing begins a fresh playback — a start always restarts, since 1.26 (the `restart` start behavior before)', () => {
        const order: Array<string> = [];
        let playing = false;
        const { api, root } = createMockApi({
            isPlaying: vi.fn(() => playing),
            play: vi.fn(() => { playing = true; order.push('play'); }),
            jumpToStart: vi.fn(() => { playing = false; order.push('jumpToStart'); }),
        });
        setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'click' }] }] });

        root.dispatchEvent(new Event('click'));             // from rest: no jump needed
        root.dispatchEvent(new Event('click'));             // while playing: from the start again

        expect(order).toEqual(['play', 'jumpToStart', 'play']);
    });

    it('attaches the executor to the api, so the composed api and the triggers share ONE state', () => {
        const { api } = createMockApi();
        setup(api, { actions: [] });

        expect(api.playExecutor).toBeDefined();
        expect(api.playExecutor?.state()).toBe('off');
    });

    // ── whether it may RUN: the visibility gate ─────────────────────────────────────

    describe('the visibility gate', () => {

        it('observes the root; the DEFAULT threshold is 0.5 — a barely-visible element waits', () => {
            const io = stubIntersectionObserver();
            const { api, root } = createMockApi();
            setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }], inViewDebounce: 0 });
            assert(io.callback, 'the gate created no IntersectionObserver');

            expect(io.observed).toBe(root);
            // The observer registers a GRANULAR threshold list, not the author's raw value: a
            // target taller than the viewport can never reach a high ratio, so registering the raw
            // threshold would mean the callback never fires. The author's value is applied to a
            // NORMALIZED ratio inside the callback instead (asserted by the behavior tests below).
            expect(Array.isArray(io.options?.threshold)).toBe(true);
            expect(io.options?.threshold).toContain(0);
            expect(io.options?.threshold).toContain(1);

            // Keep in sync with the editor model's default (TSvgSvgAnimationAttr).
            io.callback([{ isIntersecting: true, intersectionRatio: 0.01 }]);
            expect(api.play).not.toHaveBeenCalled();

            io.callback([{ isIntersecting: true, intersectionRatio: 0.6 }]);
            expect(api.play).toHaveBeenCalledTimes(1);
        });

        it('leaving the viewport runs the outOfView action', () => {
            const io = stubIntersectionObserver();
            const { api } = createMockApi();
            setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }], whenOutOfView: 'pause', inViewDebounce: 0 });
            assert(io.callback, 'the gate created no IntersectionObserver');

            io.callback([{ isIntersecting: true, intersectionRatio: 1 }]);
            io.callback([{ isIntersecting: false, intersectionRatio: 0 }]);

            expect(api.play).toHaveBeenCalledTimes(1);
            expect(api.pause).toHaveBeenCalledTimes(1);
        });

        // 2026-12-22: `getTimeline('right').start()` replacing a story started the timeline at once and again as the new
        // plan's gate opened — the fish swam right, jumped back and swam again
        it('a load start the gate holds does not start again what page code started meanwhile', () => {
            const io = stubIntersectionObserver();
            const { api } = createMockApi();
            setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }], inViewDebounce: 0 });
            assert(io.callback, 'the gate created no IntersectionObserver');
            expect(api.play).not.toHaveBeenCalled();

            // page code, before the gate has measured
            api.playExecutor?.startPlayback();
            expect(api.play).toHaveBeenCalledTimes(1);

            io.callback([{ isIntersecting: true, intersectionRatio: 1 }]);
            expect(api.play).toHaveBeenCalledTimes(1);
            expect(api.jumpToStart).not.toHaveBeenCalled();
        });

        it('honors inViewThreshold: intersecting below the threshold does not play', () => {
            const io = stubIntersectionObserver();
            const { api } = createMockApi();
            setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }], inViewThreshold: 0.8, inViewDebounce: 0 });
            assert(io.callback, 'the gate created no IntersectionObserver');

            // See the note above: the registration is a granular list; the 0.8 gate is applied to
            // the normalized ratio in the callback, which the assertions below exercise.
            expect(Array.isArray(io.options?.threshold)).toBe(true);

            io.callback([{ isIntersecting: true, intersectionRatio: 0.6 }]);
            expect(api.play).not.toHaveBeenCalled();

            io.callback([{ isIntersecting: true, intersectionRatio: 0.9 }]);
            expect(api.play).toHaveBeenCalledTimes(1);
        });

        it('inViewThreshold 0 means ANY visible pixel — zero visibility still keeps it shut', () => {
            const io = stubIntersectionObserver();
            const { api } = createMockApi();
            setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }], inViewThreshold: 0, inViewDebounce: 0 });
            assert(io.callback, 'the gate created no IntersectionObserver');

            // Not intersecting at all: a threshold of 0 is "any pixel", not "no pixels".
            io.callback([{ isIntersecting: false, intersectionRatio: 0 }]);
            expect(api.play).not.toHaveBeenCalled();

            // The first visible pixel opens it.
            io.callback([{ isIntersecting: true, intersectionRatio: 0.01 }]);
            expect(api.play).toHaveBeenCalledTimes(1);
        });

        it('HYSTERESIS: once open it stays open until zero, so a graphic on the boundary cannot flap', () => {
            const io = stubIntersectionObserver();
            const { api } = createMockApi();
            setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }], inViewThreshold: 0.5, inViewDebounce: 0 });
            assert(io.callback, 'the gate created no IntersectionObserver');

            io.callback([{ isIntersecting: true, intersectionRatio: 0.6 }]);   // opens
            io.callback([{ isIntersecting: true, intersectionRatio: 0.4 }]);   // below → still open
            io.callback([{ isIntersecting: true, intersectionRatio: 0.6 }]);   // back up → no re-play

            expect(api.play).toHaveBeenCalledTimes(1);
            expect(api.pause).not.toHaveBeenCalled();

            io.callback([{ isIntersecting: false, intersectionRatio: 0 }]);    // gone → closes
            expect(api.pause).toHaveBeenCalledTimes(1);
        });

        it("outOfView 'stop' stops at once and replays from the start on the next entry (`jumpToStart` until 1.25)", () => {
            const io = stubIntersectionObserver();
            const { api } = createMockApi();
            setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }], whenOutOfView: 'stop', inViewDebounce: 0 });
            assert(io.callback, 'the gate created no IntersectionObserver');

            io.callback([{ isIntersecting: true, intersectionRatio: 1 }]);
            io.callback([{ isIntersecting: false, intersectionRatio: 0 }]);
            expect(api.jumpToStart).toHaveBeenCalledTimes(1);   // the hard stop
            expect(api.playExecutor?.state()).toBe('off');
            expect(api.pause).not.toHaveBeenCalled();

            io.callback([{ isIntersecting: true, intersectionRatio: 1 }]);
            expect(api.play).toHaveBeenCalledTimes(2);   // the replay
        });

        it("outOfView 'continue' observes nothing at all and starts unseen", () => {
            const io = stubIntersectionObserver();
            const { api } = createMockApi();
            setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }], whenOutOfView: 'continue' });

            // "Run wherever it is" also means "do not wait to be seen before starting".
            expect(io.observed).toBeNull();
            expect(api.play).toHaveBeenCalledTimes(1);
        });

        it('a target TALLER than the viewport is normalized, so a 0.5 threshold is reachable', () => {
            const io = stubIntersectionObserver();
            const { api } = createMockApi();
            setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }], inViewThreshold: 0.5, inViewDebounce: 0 });
            assert(io.callback, 'the gate created no IntersectionObserver');

            // 2000px graphic, 800px viewport: the raw ratio can never exceed 0.4, so an
            // un-normalized gate would never open. Normalized by what COULD be visible, 400px
            // showing is 0.5 and the gate opens.
            io.callback([{
                isIntersecting: true,
                intersectionRatio: 0.2,
                boundingClientRect: { height: 2000 },
                intersectionRect: { height: 400 },
                rootBounds: { height: 800 },
            }]);

            expect(api.play).toHaveBeenCalledTimes(1);
        });

        it('a hidden TAB counts as off screen', () => {
            const io = stubIntersectionObserver();
            const { api } = createMockApi();
            setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }], inViewDebounce: 0 });
            assert(io.callback, 'the gate created no IntersectionObserver');

            io.callback([{ isIntersecting: true, intersectionRatio: 1 }]);
            expect(api.play).toHaveBeenCalledTimes(1);

            const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
            document.dispatchEvent(new Event('visibilitychange'));
            expect(api.pause).toHaveBeenCalledTimes(1);

            hidden.mockReturnValue('visible');
            document.dispatchEvent(new Event('visibilitychange'));
            expect(api.play).toHaveBeenCalledTimes(2);
            hidden.mockRestore();
        });

        it('FAILS OPEN when there is no IntersectionObserver at all', () => {
            vi.stubGlobal('IntersectionObserver', undefined);
            const { api } = createMockApi();

            setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }] });

            // Never "silently never plays": a page that cannot measure animates.
            expect(api.play).toHaveBeenCalledTimes(1);
        });

        it('the EMPTY trigger is gated too, so an API-started animation pauses off screen', () => {
            const io = stubIntersectionObserver();
            const { api } = createMockApi({ isPlaying: vi.fn(() => true) });
            setup(api, { actions: [], inViewDebounce: 0 });
            assert(io.callback, 'the gate created no IntersectionObserver');

            // The gate is about permission to RUN, which applies however playback started —
            // including a bare `play()` from the host.
            expect(io.observed).not.toBeNull();
            io.callback([{ isIntersecting: false, intersectionRatio: 0 }]);
            expect(api.pause).toHaveBeenCalledTimes(1);
        });
    });

    // ── the debounce ────────────────────────────────────────────────────────────────

    describe('inViewDebounce', () => {

        beforeEach(() => { vi.useFakeTimers(); });
        afterEach(() => { vi.useRealTimers(); });

        it('a graphic scrolled straight past never plays a frame', () => {
            const io = stubIntersectionObserver();
            const { api } = createMockApi();
            setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }] });   // default 150ms
            assert(io.callback, 'the gate created no IntersectionObserver');

            io.callback([{ isIntersecting: true, intersectionRatio: 1 }]);
            vi.advanceTimersByTime(100);
            expect(api.play).not.toHaveBeenCalled();

            io.callback([{ isIntersecting: false, intersectionRatio: 0 }]);
            vi.advanceTimersByTime(1000);
            expect(api.play).not.toHaveBeenCalled();
        });

        it('one that stays plays when the dwell has elapsed, and not before', () => {
            const io = stubIntersectionObserver();
            const { api } = createMockApi();
            setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }] });
            assert(io.callback, 'the gate created no IntersectionObserver');

            io.callback([{ isIntersecting: true, intersectionRatio: 1 }]);
            vi.advanceTimersByTime(149);
            expect(api.play).not.toHaveBeenCalled();

            vi.advanceTimersByTime(1);
            expect(api.play).toHaveBeenCalledTimes(1);
        });

        it('falling back BELOW the threshold abandons a pending start', () => {
            const io = stubIntersectionObserver();
            const { api } = createMockApi();
            setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }], inViewThreshold: 0.5 });
            assert(io.callback, 'the gate created no IntersectionObserver');

            io.callback([{ isIntersecting: true, intersectionRatio: 0.9 }]);
            io.callback([{ isIntersecting: true, intersectionRatio: 0.2 }]);   // still visible, not enough
            vi.advanceTimersByTime(1000);

            expect(api.play).not.toHaveBeenCalled();
        });

        it('0 plays the moment the threshold is met', () => {
            const io = stubIntersectionObserver();
            const { api } = createMockApi();
            setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }], inViewDebounce: 0 });
            assert(io.callback, 'the gate created no IntersectionObserver');

            io.callback([{ isIntersecting: true, intersectionRatio: 1 }]);
            expect(api.play).toHaveBeenCalledTimes(1);
        });

        it('a click plays immediately rather than waiting out a timer nobody can see', () => {
            stubIntersectionObserver();
            const { api, root } = createMockApi();
            setup(api, CLICK_TOGGLE);

            root.dispatchEvent(new Event('click'));

            expect(api.play).toHaveBeenCalledTimes(1);
        });
    });

    // ── behaviors pinned by the app's `trigger-explorer.spec.ts` integration suite,
    //    mirrored here so the LIB's own suite (this file) also guards them ─────────────

    it('repeated clicks keep toggling, and the toggle always reads the live playing state', () => {
        let playing = false;
        const { api, root } = createMockApi({
            isPlaying: vi.fn(() => playing),
            play: vi.fn(() => { playing = true; }),
            pause: vi.fn(() => { playing = false; }),
        });
        setup(api, CLICK_TOGGLE);

        root.dispatchEvent(new Event('click'));   // stopped → play
        root.dispatchEvent(new Event('click'));   // playing → pause
        playing = true;                           // the host played it again through the api
        root.dispatchEvent(new Event('click'));   // reported playing → pause again

        expect(api.play).toHaveBeenCalledTimes(1);
        expect(api.pause).toHaveBeenCalledTimes(2);
        expect(api.setPlaybackSpeed).not.toHaveBeenCalled();
    });

    it('hover-out rewind: a hover-in during the rewind turns it around — FORWARD before play (the play list, 1.26)', () => {
        const order: Array<string> = [];
        let playing = false;
        const { api, root } = createMockApi({
            isPlaying: vi.fn(() => playing),
            play: vi.fn(() => { playing = true; order.push('play'); }),
            jumpToStart: vi.fn(() => { playing = false; order.push('jumpToStart'); }),
            setPlaybackSpeed: vi.fn((rate: number) => order.push('rate:' + rate)),
        });
        setup(api, { actions: [{ name: 'timeline.play', triggers: [{ event: 'hoverIn' }] }, { name: 'timeline.stop', triggers: [{ event: 'hoverOut' }] }], whenStopped: 'animateToStart' });

        root.dispatchEvent(new Event('mouseenter'));   // start (forward, no rate call)
        root.dispatchEvent(new Event('mouseleave'));   // rewind: rate -1, play
        root.dispatchEvent(new Event('mouseenter'));   // re-enter: rate 1 BEFORE play

        expect(order).toEqual(['play', 'rate:-1', 'play', 'rate:1', 'play']);
    });

    it('a plain (never-rewound) resume never touches the playback rate — custom API rates survive', () => {
        const { api, root } = createMockApi();
        setup(api, HOVER_PAUSES);

        root.dispatchEvent(new Event('mouseenter'));
        root.dispatchEvent(new Event('mouseleave'));
        root.dispatchEvent(new Event('mouseenter'));

        expect(api.setPlaybackSpeed).not.toHaveBeenCalled();
        expect(api.play).toHaveBeenCalledTimes(2);
    });

    it("outOfView 'pause' then returning resumes from where it paused", () => {
        const io = stubIntersectionObserver();
        const { api } = createMockApi();
        setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }], whenOutOfView: 'pause', inViewDebounce: 0 });
        assert(io.callback, 'the gate created no IntersectionObserver');

        io.callback([{ isIntersecting: true, intersectionRatio: 1 }]);
        io.callback([{ isIntersecting: false, intersectionRatio: 0 }]);
        io.callback([{ isIntersecting: true, intersectionRatio: 1 }]);

        expect(api.pause).toHaveBeenCalledTimes(1);
        expect(api.jumpToStart).not.toHaveBeenCalled();   // resume, never restart
        expect(api.play).toHaveBeenCalledTimes(2);
    });

    it("start 'load' before the document finishes loading: plays on the window 'load' event", () => {
        const readyStateSpy = vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
        const { api } = createMockApi();
        setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }] });

        expect(api.play).not.toHaveBeenCalled();
        window.dispatchEvent(new Event('load'));
        expect(api.play).toHaveBeenCalledTimes(1);
        readyStateSpy.mockRestore();
    });

    it('warns and returns a no-op disposer when there is no root element', () => {
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => { /* silence */ });
        const { api } = createMockApi({ getRootElement: vi.fn(() => null) });

        // Used to return the api "for chaining" (review §14). A disposer is what a caller can
        // actually use — and with nothing attached, it must simply be safe to call.
        const dispose = setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }] });

        expect(typeof dispose).toBe('function');
        expect(() => dispose()).not.toThrow();
        expect(api.play).not.toHaveBeenCalled();
        expect(warnSpy).toHaveBeenCalled();
        warnSpy.mockRestore();
    });

    it('the disposer detaches every listener it attached (review §14)', () => {
        const { api, root } = createMockApi();
        const dispose = setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'hoverIn' }] }] });

        root.dispatchEvent(new Event('mouseenter'));
        expect(api.play).toHaveBeenCalledTimes(1);

        dispose();
        root.dispatchEvent(new Event('mouseenter'));
        expect(api.play).toHaveBeenCalledTimes(1);   // still 1 — the listener is gone
    });

    it('the disposer also disconnects the visibility observer', () => {
        const io = stubIntersectionObserver();
        const { api } = createMockApi();
        const dispose = setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }] });

        dispose();
        expect(io.disconnected).toBe(1);
    });

    // ── an event object (2026-11-15): one element of the picture, an element of the page, pressed events, `with` ──
    describe('event objects — element, selector, pointerDown / Up, with', () => {
        /** The mock root with two parts: `#lens` (holding `#glass`) and `#frame`. */
        function withParts() {
            const made = createMockApi();
            made.root.innerHTML = '<g id="lens"><circle id="glass"></circle></g><rect id="frame"></rect>';
            const part = (id: string): Element => {
                const el = made.root.querySelector('#' + id);
                assert(el, id);
                return el;
            };
            return { ...made, part };
        }
        const pointer = (type: string, init: MouseEventInit = {}): MouseEvent => new MouseEvent(type, { bubbles: true, ...init });

        it('hoverIn / hoverOut on one element: heard on it alone, and moving inside it is no hover', () => {
            const { api, root, part } = withParts();
            setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'hoverIn', element: '#lens' }] }, { name: 'timeline.pause', triggers: [{ event: 'hoverOut', element: '#lens' }] }] });
            part('frame').dispatchEvent(pointer('pointerover', { relatedTarget: root }));
            expect(api.play).not.toHaveBeenCalled();                 // another part
            part('lens').dispatchEvent(pointer('pointerover', { relatedTarget: root }));
            expect(api.play).toHaveBeenCalledTimes(1);
            part('glass').dispatchEvent(pointer('pointerover', { relatedTarget: part('lens') }));
            part('lens').dispatchEvent(pointer('pointerout', { relatedTarget: part('glass') }));
            expect(api.play).toHaveBeenCalledTimes(1);               // inside it: nothing
            expect(api.pause).not.toHaveBeenCalled();
            part('glass').dispatchEvent(pointer('pointerout', { relatedTarget: root }));
            expect(api.pause).toHaveBeenCalledTimes(1);              // out of it
        });

        it('pointerDown counts any button — no `with` narrows it (2026-12-14: `button` / `pointerType` removed)', () => {
            const { api, root } = withParts();
            setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'pointerDown' }] }] });
            root.dispatchEvent(pointer('pointerdown', { button: 2 }));
            expect(api.play).toHaveBeenCalledTimes(1);
        });

        it('pointerDown starts, pointerUp pauses — press and hold', () => {
            const { api, root } = withParts();
            setup(api, { actions: [{ name: 'timeline.play', triggers: [{ event: 'pointerDown' }] }, { name: 'timeline.pause', triggers: [{ event: 'pointerUp' }] }] });
            root.dispatchEvent(pointer('pointerdown'));
            expect(api.play).toHaveBeenCalledTimes(1);
            root.dispatchEvent(pointer('pointerup'));
            expect(api.pause).toHaveBeenCalledTimes(1);
        });

        it('a page element by `selector` — heard outside the picture, not on it', () => {
            const { api, root } = withParts();
            document.body.insertAdjacentHTML('beforeend', '<button class="play"><span>Play</span></button>');
            setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'click', selector: 'button.play' }] }] });
            root.dispatchEvent(pointer('click'));
            expect(api.play).not.toHaveBeenCalled();
            document.querySelector('button.play span')?.dispatchEvent(pointer('click'));
            expect(api.play).toHaveBeenCalledTimes(1);
        });

        it('an `element` the picture does not have is reported (1113)', () => {
            const { api } = withParts();
            const warn = vi.fn();
            setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'click', element: '#lense' }] }] }, { warn, error: vi.fn() });
            expect(warn).toHaveBeenCalledWith(expect.anything(), PxDiagnosticCode.triggerElementNotFound, '#lense');
        });

        // 2026-12-08: `"element": "#"` (an element target with none picked) threw in `querySelector('#')` — the whole player was lost
        it('an `element` with no id (`#`, \'\') or an empty `selector`: reported (1113), heard nowhere — the other entries still work', () => {
            for (const target of [{ element: '#' }, { element: '' }, { selector: ' ' }]) {
                const { api, root } = withParts();
                const warn = vi.fn();
                expect(() => setup(api, { actions: [{ name: 'timeline.pause', triggers: [{ event: 'click', ...target }] }, { name: 'timeline.start', triggers: [{ event: 'click' }] }] }, { warn, error: vi.fn() })).not.toThrow();
                expect(warn).toHaveBeenCalledWith(expect.anything(), PxDiagnosticCode.triggerElementNotFound, target.element ?? target.selector);
                root.dispatchEvent(pointer('click'));
                expect([api.play, api.pause].map(f => vi.mocked(f).mock.calls.length)).toEqual([1, 0]);
            }
        });

        it('the disposer detaches the delegated and page listeners too', () => {
            const { api, part } = withParts();
            document.body.insertAdjacentHTML('beforeend', '<button class="play"></button>');
            const dispose = setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'click', element: '#lens' }] }, { name: 'timeline.play', triggers: [{ event: 'click', selector: 'button.play' }] }] });
            dispose();
            part('glass').dispatchEvent(pointer('click'));
            document.querySelector('button.play')?.dispatchEvent(pointer('click'));
            expect(api.play).not.toHaveBeenCalled();
        });
    });
});

describe('hover in with modifier keys (2026-12-07): it fires once the pointer is in AND the keys are held — whichever comes second', () => {
    const HOVER_META: PxAnimatorRuntimeConfig = { actions: [{ name: 'timeline.start', triggers: [{ event: 'hoverIn', with: { metaKey: true } }] }] };
    const key = (type: 'keydown' | 'keyup', metaKey: boolean): void => { document.dispatchEvent(new KeyboardEvent(type, { key: 'Meta', metaKey })); };

    it('⌘ held before the pointer comes in: it fires on the way in — once', () => {
        const { api, root } = createMockApi();
        setup(api, HOVER_META);
        root.dispatchEvent(new MouseEvent('mouseenter', { metaKey: true }));
        root.dispatchEvent(new MouseEvent('pointermove', { metaKey: true }));
        expect(api.play).toHaveBeenCalledTimes(1);
    });

    it('⌘ pressed while the pointer is in: it fires then; released and pressed again — again; after leaving — nothing', () => {
        const { api, root } = createMockApi();
        setup(api, HOVER_META);
        root.dispatchEvent(new MouseEvent('mouseenter', { metaKey: false }));
        expect(api.play).not.toHaveBeenCalled();
        key('keydown', true);
        key('keydown', true);
        expect(api.play).toHaveBeenCalledTimes(1);
        key('keyup', false);
        key('keydown', true);
        expect(api.play).toHaveBeenCalledTimes(2);
        root.dispatchEvent(new MouseEvent('mouseleave'));
        key('keyup', false);
        key('keydown', true);
        expect(api.play).toHaveBeenCalledTimes(2);
    });

    it('an element of the picture: the keys read from a move inside it too (a frame without the keyboard focus)', () => {
        const { api, root } = createMockApi();
        const part = document.createElement('div');
        part.id = 'lens';
        root.appendChild(part);
        setup(api, { actions: [{ name: 'timeline.start', triggers: [{ event: 'hoverIn', element: '#lens', with: { metaKey: true } }] }] });
        part.dispatchEvent(new MouseEvent('pointerover', { bubbles: true, metaKey: false }));
        expect(api.play).not.toHaveBeenCalled();
        part.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, metaKey: true }));
        expect(api.play).toHaveBeenCalledTimes(1);
    });
});
