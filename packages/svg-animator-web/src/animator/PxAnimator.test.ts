/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSvgAnimationPlayer, createSvgAnimationPlayersFromPage, generateNewIds, getSvgAnimationPlayer } from './PxAnimator';
import { PX_ANIM_ATTR_NAME } from '@pixodesk/svg-animator-core/internal';
import { PxDiagnosticCode, type PxDocument } from '@pixodesk/svg-animator-core';
import type { PxAnimationPlayerApi } from '../shared/PxAnimatorWebTypes';
import { untyped } from '../../bundle-tests/testKit';


const DUR = 320; // multiple of the 16ms fake-timer rAF step

/** Minimal frames-mode document: one rect whose opacity animates 0 → 1 over DUR ms. */
function makeDoc(): PxDocument {
    return {
        type: 'svg',
        viewBox: '0 0 100 100',
        animator: { timelines: [{ engine: 'js', outTime: DUR }] },
        children: [
            {
                type: 'rect',
                id: 'r1',
                opacity: 0,
                animate: {
                    opacity: {
                        keyframes: [
                            { time: 0, value: 0 },
                            { time: DUR, value: 1 },
                        ],
                    },
                },
            },
        ],
    };
}

/** Drains the promise chain behind fetch().then(json).then(create). */
async function flushMicrotasks(turns = 10) {
    for (let i = 0; i < turns; i++) await Promise.resolve();
}

/** Stubs global fetch to resolve with the given JSON payload. */
function stubFetch(json: unknown) {
    const fetchMock = vi.fn(() => Promise.resolve({ json: () => Promise.resolve(json) }));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
}

/** A tag element with the player `createSvgAnimationPlayersFromPage` keeps on it (the source's `PxTagElement` is not exported). */
type PxTagElement = Element & { [PX_ANIM_ATTR_NAME]?: PxAnimationPlayerApi };

/** The fixture element `#id`, typed as a tag element. */
function tagElement(id: string): PxTagElement {
    const el = document.getElementById(id);
    if (!el) throw new Error('fixture element #' + id + ' is missing');
    return el;
}

function container(): Element {
    const el = document.querySelector('#svg-container');
    assert(el, 'fixture element #svg-container is missing');
    return el;
}


describe('createSvgAnimationPlayer', () => {
    beforeEach(() => {
        document.body.innerHTML = '<div id="svg-container"></div>';
        // 'performance' must be faked alongside requestAnimationFrame: with the
        // default toFake set, jsdom's rAF stops firing from the second test in
        // a file onwards (rAF scheduling is driven by performance.now()).
        vi.useFakeTimers({
            toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'],
        });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('throws when `document` is null — one name for the URL and the document since 1.26 (`src` / `doc` before)', () => {
        expect(() => createSvgAnimationPlayer(JSON.parse('{ "document": null, "container": "#svg-container" }'))).toThrow();
    });

    it('throws when `document` is missing (a JavaScript caller)', () => {
        expect(() => createSvgAnimationPlayer(JSON.parse('{}'))).toThrow();
    });

    it('doc path: returns a working API synchronously', () => {
        const api = createSvgAnimationPlayer({ document: makeDoc(), container: '#svg-container' });

        expect(api.isReady()).toBe(true);
        expect(container().querySelector('svg')).not.toBeNull();
        const rect = container().querySelector('rect');
        expect(rect).not.toBeNull();
        assert(rect, 'no <rect> was rendered');

        api.timeline.start();
        vi.advanceTimersByTime(DUR / 2);
        const opacity = rect.getAttribute('opacity');
        assert(opacity !== null, 'the rect has no opacity');
        expect(parseFloat(opacity)).toBeCloseTo(0.5, 5);
        expect(api.timeline.getCurrentTime()).toBe(DUR / 2);
    });

    it('playback is ONE object, the same on every read, and its methods work destructured (no `this`)', () => {
        const api = createSvgAnimationPlayer({ document: makeDoc(), container: '#svg-container' });
        expect(api.timeline).toBe(api.timeline);
        const { start, pause, getState, getCurrentTime } = api.timeline;
        start();
        vi.advanceTimersByTime(DUR / 4);
        pause();
        expect(getState()).toBe('paused');
        expect(getCurrentTime()).toBe(DUR / 4);
    });

    it('a load trigger on an ungated document reports onPlaybackStart — the listeners are attached before the engine presses the first button', () => {
        const onPlaybackStart = vi.fn();
        const doc = makeDoc();
        doc.animator = { timelines: [{ engine: 'js', outTime: DUR }], flows: [{ name: 'Flow1', whenOutOfView: 'continue', streams: [{ name: 'Stream1', steps: [{ name: 'Timeline1' }] }] }], actions: [{ name: 'flow.start', triggers: [{ event: 'load' }] }] };
        const api = createSvgAnimationPlayer({ document: doc, container: '#svg-container', onPlaybackStart });
        window.dispatchEvent(new Event('load'));     // a no-op when the document was already complete at creation

        expect(api.timeline.isPlaying()).toBe(true);
        expect(onPlaybackStart).toHaveBeenCalledTimes(1);
    });

    it('takes the callbacks INLINE; onPlaybackStop fires on the built-in stop only — a pause is onPlaybackPause, a resume onPlaybackResume, the end onPlaybackFinish', () => {
        const onPlaybackStart = vi.fn(), onPlaybackPause = vi.fn(), onPlaybackResume = vi.fn(), onPlaybackFinish = vi.fn(), onPlaybackStop = vi.fn();
        const doc = makeDoc();
        doc.animator = { timelines: [{ engine: 'js', outTime: DUR }], actions: [] };
        const api = createSvgAnimationPlayer({ document: doc, container: '#svg-container', onPlaybackStart, onPlaybackPause, onPlaybackResume, onPlaybackFinish, onPlaybackStop });

        api.timeline.start();
        expect(onPlaybackStart).toHaveBeenCalledTimes(1);
        expect(onPlaybackStop).not.toHaveBeenCalled();

        api.timeline.pause();
        expect(onPlaybackPause).toHaveBeenCalledTimes(1);
        expect(onPlaybackStop).not.toHaveBeenCalled();     // a pause is not a stop

        api.timeline.play();                                    // play on a pause: a resume
        expect(onPlaybackResume).toHaveBeenCalledTimes(1);
        expect(onPlaybackStart).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(DUR + 100);                       // plays to its end
        expect(onPlaybackFinish).toHaveBeenCalledTimes(1);
        expect(onPlaybackStop).not.toHaveBeenCalled();     // nor is the end

        api.timeline.stop();
        expect(onPlaybackStop).toHaveBeenCalledTimes(1);   // the configured stop — this one
        api.timeline.setCurrentProgress(0);
        expect(onPlaybackStop).toHaveBeenCalledTimes(1);   // a seek reports nothing
    });

    it('no control option: a document with no trigger block waits — absent ≡ {} ≡ manual (1.17)', () => {
        const api = createSvgAnimationPlayer({ document: makeDoc(), container: '#svg-container' });
        expect(api.timeline.isPlaying()).toBe(false);
    });

    // The no-driver rule (first-use review §1+2): nothing plays until a line names the driver.
    it('without the same document builds still, and the api drives it', () => {
        const api = createSvgAnimationPlayer({ document: makeDoc(), container: '#svg-container' });
        expect(api.timeline.isPlaying()).toBe(false);
        api.timeline.start();
        expect(api.timeline.isPlaying()).toBe(true);
    });

    it('an explicit programmatic trigger still waits for play()', () => {
        const doc = makeDoc();
        doc.animator = { timelines: [{ engine: 'js', outTime: DUR }], actions: [] };
        const api = createSvgAnimationPlayer({ document: doc, container: '#svg-container' });
        expect(api.timeline.isPlaying()).toBe(false);
    });

    it('URL path: queues control calls made before the fetch resolves and replays them', async () => {
        // Explicitly programmatic: since review §2.1 a document with no trigger autostarts on
        // load, which would fire `onPlay` a second time and hide this test's subject — that a
        // control call made before the fetch resolves is queued and replayed exactly once.
        const doc = makeDoc();
        doc.animator = { timelines: [{ engine: 'js', outTime: DUR }], actions: [] };
        const fetchMock = stubFetch(doc);
        const onPlay = vi.fn();

        const api = createSvgAnimationPlayer({ document: 'anim.json', onPlaybackStart: onPlay, container: '#svg-container' });

        // Not loaded yet: getters return their "not ready" values.
        expect(api.isReady()).toBe(false);
        expect(api.timeline.getCurrentTime()).toBeNull();
        expect(api.timeline.isPlaying()).toBe(false);
        expect(container().querySelector('svg')).toBeNull();

        // Queue calls before the document loads.
        api.timeline.start();
        api.timeline.setCurrentTime(160);
        expect(onPlay).not.toHaveBeenCalled();

        await flushMicrotasks();

        expect(fetchMock).toHaveBeenCalledWith('anim.json');
        expect(api.isReady()).toBe(true);
        expect(onPlay).toHaveBeenCalledTimes(1); // queued play() was replayed
        expect(api.timeline.getCurrentTime()).toBe(160);  // queued setCurrentTime() was replayed in order
        expect(container().querySelector('svg')).not.toBeNull();

        // The replayed play() left the animation running from t=160.
        vi.advanceTimersByTime(80);
        const rect = container().querySelector('rect');
        assert(rect, 'no <rect> was rendered');
        const opacity = rect.getAttribute('opacity');
        assert(opacity !== null, 'the rect has no opacity');
        expect(parseFloat(opacity)).toBeCloseTo(240 / DUR, 5);
    });

    it('URL path: destroy() before load prevents creation', async () => {
        stubFetch(makeDoc());

        const api = createSvgAnimationPlayer({ document: 'anim.json', container: '#svg-container' });
        api.timeline.start(); // queued — must be dropped by destroy()
        api.destroy();

        await flushMicrotasks();

        expect(api.isReady()).toBe(false);
        expect(container().innerHTML).toBe(''); // nothing was rendered
    });

    it('URL path: fetch rejection logs console.error and does not throw', async () => {
        vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('network down'))));
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => { /* silence */ });

        const api = createSvgAnimationPlayer({ document: 'broken.json', container: '#svg-container' });
        api.timeline.start(); // queued, then dropped on failure

        await flushMicrotasks();

        // The line carries the CODE and a link, not prose — the text is not in the bundle.
        expect(String(errorSpy.mock.calls[0][0])).toContain('PX' + PxDiagnosticCode.loadFailed);
        expect(String(errorSpy.mock.calls[0][0])).toContain('diagnostics.md');
        // The cause still has to be reported — it rides in the DATA now, printed after the code,
        // so this keeps what `expect.any(Error)` used to cover.
        expect(errorSpy.mock.calls[0].slice(1)).toContain('network down');
        expect(api.isReady()).toBe(false);
        expect(() => api.timeline.start()).not.toThrow(); // late calls are no-ops, not errors
    });

    it('URL path: invalid document format logs console.error and stays not ready', async () => {
        stubFetch({ hello: 'world' }); // not a px svg document
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => { /* silence */ });

        const api = createSvgAnimationPlayer({ document: 'weird.json', container: '#svg-container' });
        await flushMicrotasks();

        expect(String(errorSpy.mock.calls[0][0])).toContain('PX' + PxDiagnosticCode.invalidDocumentAtSrc);
        // Which file it was is DATA, where a sentence used to interpolate it.
        expect(errorSpy.mock.calls[0].slice(1)).toContain('weird.json');
        expect(api.isReady()).toBe(false);
        expect(container().querySelector('svg')).toBeNull();
    });

    // The rule (review §25.1): a player that cannot be built is an ERROR — reported once through
    // the channel, and the returned API stays inert. Never a throw at the caller.
    it('doc path: a player that cannot be built reports onError and stays inert — it never throws', () => {
        const onError = vi.fn();
        // A container whose `replaceChildren` throws stands in for anything breaking mid-construction.
        const broken = untyped<Element>({ replaceChildren: () => { throw new Error('boom'); } });   // an Element stub with one throwing method, on purpose

        const api = createSvgAnimationPlayer({ document: makeDoc(), container: broken, onError });

        expect(onError).toHaveBeenCalledTimes(1);
        const d = onError.mock.calls[0][0];
        expect(d.kind).toBe('internal');
        expect(d.code).toBe(PxDiagnosticCode.buildFailed);
        // The thrown Error is what carries 'boom' — the diagnostic itself carries a number.
        expect(d.error).toBeInstanceOf(Error);
        expect(d.error.message).toContain('boom');
        expect(api.isReady()).toBe(false);
        expect(() => api.timeline.start()).not.toThrow();   // inert, not broken
    });

    it('suppressErrors switches the console fallback off for such a failure', () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => { /* silence */ });
        const broken = untyped<Element>({ replaceChildren: () => { throw new Error('boom'); } });   // an Element stub with one throwing method, on purpose

        createSvgAnimationPlayer({ document: makeDoc(), container: broken });
        expect(errorSpy).toHaveBeenCalledTimes(1);             // the console is the fallback…

        createSvgAnimationPlayer({ document: makeDoc(), container: broken, suppressErrors: true });
        expect(errorSpy).toHaveBeenCalledTimes(1);             // …unless muted
    });

    it('an unknown key is a document diagnostic: it reaches onWarning (PX1112) and suppressWarnings silences the console — never a console line of its own', () => {
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => { /* silence */ });
        // a hand-written (or mangled) file: one key this build does not know
        const doc = untyped<PxDocument>({ ...makeDoc(), animator: { timelines: [{ engine: 'js', outTime: DUR, somethingAddedLater: 42 }] } });
        const onWarning = vi.fn();
        createSvgAnimationPlayer({ document: doc, container: document.createElement('div'), onWarning });
        expect(onWarning).toHaveBeenCalledWith(expect.objectContaining({ kind: 'document', code: PxDiagnosticCode.documentSchemaMismatch }));
        expect(warnSpy).not.toHaveBeenCalled();                 // a handler was given: the console stays out of it
        createSvgAnimationPlayer({ document: doc, container: document.createElement('div'), suppressWarnings: true });
        expect(warnSpy).not.toHaveBeenCalled();                 // …and so does the switch
        createSvgAnimationPlayer({ document: doc, container: document.createElement('div') });
        expect(warnSpy).toHaveBeenCalledTimes(1);               // nothing given: the console is the fallback, once
    });
});


describe('generateNewIds', () => {

    function makeRefDoc(): PxDocument {
        return {
            type: 'svg',
            id: 'root1',
            animator: {
                definitions: { animations: { fade: {
                    opacity: { keyframes: [{ time: 0, value: 0 }, { time: 100, value: 1 }] },
                } } },
                bindings: [{ element: '#rect1', animateWith: ['fade'] }],
                timelines: [{
                    outTime: 100,
                }],
            },
            children: [
                {
                    type: 'defs',
                    children: [{ type: 'linearGradient', id: 'grad1', children: [] }],
                },
                { type: 'rect', id: 'rect1', fill: 'url(#grad1)' },
                { type: 'use', href: '#rect1' },
            ],
        };
    }

    it('regenerates all ids and does not mutate the original document', () => {
        const doc = makeRefDoc();
        const out = generateNewIds(doc);

        expect(out).not.toBe(doc);
        // Original untouched.
        expect(doc.id).toBe('root1');
        assert(doc.children, 'the fixture has children');
        assert(doc.animator?.bindings, 'the fixture has bindings');
        expect(doc.children[1].id).toBe('rect1');
        expect(doc.animator.bindings[0].element).toBe('#rect1');

        // All ids regenerated with the _px_ prefix.
        assert(out.children, 'the copy has children');
        const defs = out.children[0];
        assert(defs.children, 'the copy keeps the defs children');
        const newRectId = out.children[1].id as string;
        const newGradId = defs.children[0].id as string;
        expect(out.id).not.toBe('root1');
        expect(newRectId).not.toBe('rect1');
        expect(newRectId).toMatch(/^_px_/);
        expect(newGradId).not.toBe('grad1');
        expect(newGradId).toMatch(/^_px_/);
        // Repeated calls produce different ids.
        const again = generateNewIds(doc).children;
        assert(again, 'the second copy has children');
        expect(again[1].id).not.toBe(newRectId);
    });

    it('updates href="#id" and url(#id) references to the new ids', () => {
        const out = generateNewIds(makeRefDoc());
        assert(out.children, 'the copy has children');
        const defs = out.children[0];
        assert(defs.children, 'the copy keeps the defs children');

        const newRectId = out.children[1].id as string;
        const newGradId = defs.children[0].id as string;

        expect(out.children[2].href).toBe('#' + newRectId);
        expect(out.children[1].fill).toBe('url(#' + newGradId + ')');
    });

    it('re-points animator.bindings targets at the new ids', () => {
        const out = generateNewIds(makeRefDoc());
        assert(out.children, 'the copy has children');
        assert(out.animator, 'the copy has an animator');

        const newRectId = out.children[1].id as string;
        expect(out.animator.bindings).toEqual([{ element: '#' + newRectId, animateWith: ['fade'] }]);
        // the named animation itself is untouched
        expect(out.animator.definitions?.animations?.fade).toEqual({
            opacity: { keyframes: [{ time: 0, value: 0 }, { time: 100, value: 1 }] },
        });
    });
});


describe('createSvgAnimationPlayersFromPage', () => {
    beforeEach(() => {
        vi.useFakeTimers({
            toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'],
        });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('creates an animator for elements with data-px-document and stores it on the element', async () => {
        document.body.innerHTML = '<div id="host" data-px-document="anim.json"></div><div id="plain"></div>';
        const fetchMock = stubFetch(makeDoc());

        createSvgAnimationPlayersFromPage();

        const host = tagElement('host');
        const plain = tagElement('plain');
        const instance = host[PX_ANIM_ATTR_NAME];
        expect(instance).toBeDefined();
        expect(typeof instance?.timeline.start).toBe('function');
        expect(plain[PX_ANIM_ATTR_NAME]).toBeUndefined();
        expect(fetchMock).toHaveBeenCalledWith('anim.json');

        // A second scan must not replace the existing animator.
        createSvgAnimationPlayersFromPage();
        expect(host[PX_ANIM_ATTR_NAME]).toBe(instance);
        expect(fetchMock).toHaveBeenCalledTimes(1);

        // Once the document loads, the svg is rendered into the tag element.
        await flushMicrotasks();
        expect(instance?.isReady()).toBe(true);
        expect(host.querySelector('svg')).not.toBeNull();
    });

    it('passes the same options createSvgAnimationPlayer takes to EVERY player it creates (review §15)', async () => {
        document.body.innerHTML =
            '<div data-px-document="a.json"></div><div data-px-document="b.json"></div>';
        stubFetch(makeDoc());   // a document that would on load
        const onPlay = vi.fn();

        // One trigger block for every player — start on click, not on load — plus an inline callback: both must
        // reach both players. The zero-config path (no argument at all) is unchanged.
        createSvgAnimationPlayersFromPage({ actions: [{ name: 'flow.start', triggers: [{ event: 'click' }] }], onPlaybackStart: onPlay });
        await flushMicrotasks();

        const instances = Array.from(document.querySelectorAll('[data-px-document]'))
            .map((el: PxTagElement) => el[PX_ANIM_ATTR_NAME]);
        expect(instances).toHaveLength(2);
        for (const instance of instances) {
            expect(instance?.isReady()).toBe(true);
            expect(instance?.timeline.isPlaying()).toBe(false);   // the override reached it
        }

        instances[0]?.timeline.start();
        expect(onPlay).toHaveBeenCalledTimes(1);        // the callback reached it
    });

    it('returns the players THIS call created; getSvgAnimationPlayer finds each one (review §20)', () => {
        document.body.innerHTML = '<div id="a" data-px-document="a.json"></div><div id="plain"></div>';
        stubFetch(makeDoc());

        const first = createSvgAnimationPlayersFromPage();
        expect(first).toHaveLength(1);
        expect(getSvgAnimationPlayer(tagElement('a'))).toBe(first[0]);
        expect(getSvgAnimationPlayer(tagElement('plain'))).toBeUndefined();

        // A later scan returns only the new element's player, not the one already there.
        document.body.insertAdjacentHTML('beforeend', '<div id="b" data-px-document="b.json"></div>');
        const second = createSvgAnimationPlayersFromPage();
        expect(second).toHaveLength(1);
        expect(getSvgAnimationPlayer(tagElement('b'))).toBe(second[0]);
        expect(second[0]).not.toBe(first[0]);
        expect(createSvgAnimationPlayersFromPage()).toEqual([]);
    });
});

describe('destroy() and the rendered SVG', () => {
    beforeEach(() => {
        document.body.innerHTML = '<div id="svg-container"></div>';
    });

    it('removes the SVG it rendered into the container', () => {
        const api = createSvgAnimationPlayer({ document: makeDoc(), container: '#svg-container' });
        expect(container().querySelector('svg')).not.toBeNull();

        api.destroy();

        // Documented contract: "stop, remove the SVG from the container, release everything".
        expect(container().querySelector('svg')).toBeNull();
    });

    it('leaves a root it did NOT render alone', () => {
        // No container: the caller owns whatever DOM exists (this is the React / Vue
        // adapter path). destroy() must not reach into it.
        container().innerHTML = '<svg id="mine"></svg>';
        const api = createSvgAnimationPlayer({ document: makeDoc() });

        api.destroy();

        expect(document.querySelector('#mine')).not.toBeNull();
    });
});
