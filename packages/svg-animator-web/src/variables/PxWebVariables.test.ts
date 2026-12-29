/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// Variables on the web player (docs/library/variables.md): the first paint has the
// values; a change is written on the next frame, once, only where it is bound; an effect's setting builds the player
// again with its state and time kept.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PxDocument } from '@pixodesk/svg-animator-core';
import { PxDiagnosticCode } from '@pixodesk/svg-animator-core';
import { createSvgAnimationPlayer, createSvgAnimationPlayersFromPage } from '../animator/PxAnimator';

/** JSON as a file has it: a binding stands where the TS type says number. */
function doc(): PxDocument {
    const json: unknown = JSON.parse(JSON.stringify({
        type: 'svg', viewBox: '0 0 400 200',
        animator: {
            timelines: [{ engine: 'js', outTime: 1000, iterations: 'infinite' }], flows: [{ name: 'Flow1', whenOutOfView: 'continue', streams: [{ name: 'Stream1', steps: [{ name: 'Timeline1' }] }] }], actions: [{ name: 'flow.start', triggers: [{ event: 'load' }] }],
            definitions: {
                variables: {
                    bg: { type: 'color', defaultValue: '#2a7fff' },
                    size: { type: 'number', defaultValue: 40 },
                    x: { type: 'number', defaultValue: 100 },
                    count: { type: 'number', defaultValue: 2 },
                },
                variableVariants: { foggyDay: { bg: 'green' } },
            },
        },
        children: [
            { type: 'circle', id: 'ball', r: '=size', fill: '=bg', transform: { translate: ['=x + 5', 60] } },
            { type: 'rect', id: 'tile', width: 10, height: 10, effects: { repeater: { copies: '=count', translate: [20, 0] } } },
            { type: 'rect', id: 'spin', width: 5, height: 5, animate: { opacity: { keyframes: [{ time: 0, value: 0 }, { time: 1000, value: 1 }] } } },
        ],
    }));
    return json as PxDocument;
}

const stage = (): HTMLElement => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    return el;
};
const circle = (box: Element): Element | null => box.querySelector('circle');
const nextFrame = (): void => { vi.advanceTimersByTime(20); };

describe('variables on the web player', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'] });
    });
    afterEach(() => {
        vi.useRealTimers();
        document.body.replaceChildren();
    });

    it('the first paint has the values — the defaults, a variant, the host\'s values', () => {
        const box = stage();
        const player = createSvgAnimationPlayer({ document: doc(), container: box, variant: 'foggyDay', variables: { size: 12 } });
        expect(circle(box)?.getAttribute('fill')).toBe('green');
        expect(circle(box)?.getAttribute('r')).toBe('12');
        expect(circle(box)?.getAttribute('transform')).toContain('translate(105');
        player.destroy();
    });

    it('a change is written on the next frame, not at once; many calls cost one write', () => {
        const box = stage();
        const player = createSvgAnimationPlayer({ document: doc(), container: box });
        const el = circle(box);
        if (!el) throw new Error('no circle');
        const setAttribute = vi.spyOn(el, 'setAttribute');
        player.variables.set('bg', 'red');
        player.variables.set('bg', 'blue');
        player.variables.setVariables({ bg: 'black', size: 30 });
        expect(el.getAttribute('fill')).toBe('#2a7fff');                // not at once
        nextFrame();
        expect(el.getAttribute('fill')).toBe('black');
        expect(el.getAttribute('r')).toBe('30');
        expect(setAttribute.mock.calls.filter(c => c[0] === 'fill')).toHaveLength(1);
        nextFrame();
        expect(setAttribute.mock.calls.filter(c => c[0] === 'fill')).toHaveLength(1);   // set once, written once
        player.destroy();
    });

    it('the same element stays — a direct write, no rebuild; the animation keeps playing', () => {
        const box = stage();
        const player = createSvgAnimationPlayer({ document: doc(), container: box });
        const before = circle(box);
        expect(player.timeline.isPlaying()).toBe(true);
        player.variables.set('x', 0);
        nextFrame();
        expect(circle(box)).toBe(before);
        expect(before?.getAttribute('transform')).toContain('translate(5');
        expect(player.timeline.isPlaying()).toBe(true);
        player.destroy();
    });

    it('an effect\'s setting builds the player again — the copies change, the playback state and time are kept', () => {
        const box = stage();
        const onPlaybackStart = vi.fn();
        const player = createSvgAnimationPlayer({ document: doc(), container: box, onPlaybackStart });
        vi.advanceTimersByTime(300);
        const time = player.timeline.getTotalTime() ?? 0;
        expect(box.querySelectorAll('rect').length).toBe(3);             // 2 copies + the animated rect
        player.variables.set('count', 4);
        nextFrame();
        expect(box.querySelectorAll('rect').length).toBe(5);
        expect(player.timeline.isPlaying()).toBe(true);
        expect(player.timeline.getTotalTime() ?? 0).toBeGreaterThanOrEqual(time);
        expect(onPlaybackStart).toHaveBeenCalledTimes(1);                // the rebuild's own start is not the caller's event
        player.destroy();
    });

    it('a variant from code; reset; getAll / getKeys / getDefinitions', () => {
        const box = stage();
        const player = createSvgAnimationPlayer({ document: doc(), container: box });
        player.variables.setVariant('foggyDay');
        nextFrame();
        expect(circle(box)?.getAttribute('fill')).toBe('green');
        player.variables.set('bg', '#fff');
        player.variables.reset('bg');
        nextFrame();
        expect(circle(box)?.getAttribute('fill')).toBe('green');
        expect(player.variables.getKeys()).toEqual(['bg', 'size', 'x', 'count']);
        expect(player.variables.getAll()).toMatchObject({ bg: 'green', size: 40 });
        expect(player.variables.getDefinitions()['size']).toEqual({ type: 'number', defaultValue: 40 });
        expect(player.variables.getVariantKeys()).toEqual(['foggyDay']);
        player.destroy();
    });

    it('cssVariables: the value from code is the fallback the page\'s CSS can override', () => {
        const box = stage();
        const player = createSvgAnimationPlayer({ document: doc(), container: box, cssVariables: { bg: 'brand-primary' } });
        const el = circle(box);
        expect(el?.getAttribute('fill')).toBeNull();
        expect(el?.getAttribute('style')).toContain('var(--brand-primary, #2a7fff)');
        player.variables.set('bg', 'green');
        nextFrame();
        expect(el?.getAttribute('style')).toContain('var(--brand-primary, green)');
        player.destroy();
    });

    it('calls made before the document loads land before the first paint', async () => {
        const box = stage();
        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ json: () => Promise.resolve(doc()) })));
        const player = createSvgAnimationPlayer({ document: '/card.json', container: box });
        player.variables.set('bg', 'pink');
        await vi.advanceTimersByTimeAsync(50);   // the fetch resolves; a looping animation never runs out of timers
        expect(circle(box)?.getAttribute('fill')).toBe('pink');
        player.destroy();
        vi.unstubAllGlobals();
    });

    it('a wrong type or an unknown name is ignored with its code', () => {
        const box = stage();
        const codes: Array<number> = [];
        const player = createSvgAnimationPlayer({ document: doc(), container: box, onWarning: d => codes.push(d.code) });
        player.variables.set('size', 'big');
        player.variables.set('nope', 1);
        expect(codes).toEqual([PxDiagnosticCode.variableTypeMismatch, PxDiagnosticCode.variableUnknown]);
        player.destroy();
    });

    // a bound part beside an animated one: the parts as wrappers (`effects.transformBy`) — a change is written to the bound
    // part's own wrapper, the moving one keeps playing
    it('a bound transformBy part is written to its own wrapper — no rebuild, the moving part keeps playing', () => {
        const box = stage();
        const json: unknown = JSON.parse(JSON.stringify({
            type: 'svg', viewBox: '0 0 400 200',
            animator: {
                timelines: [{ engine: 'js', outTime: 1000, iterations: 'infinite' }], flows: [{ name: 'Flow1', whenOutOfView: 'continue', streams: [{ name: 'Stream1', steps: [{ name: 'Timeline1' }] }] }], actions: [{ name: 'flow.start', triggers: [{ event: 'load' }] }],
                definitions: { variables: { angle: { type: 'number', defaultValue: 10 }, pivot: { type: 'vector', defaultValue: [5, 6] } } },
            },
            children: [{
                type: 'rect', id: 'card', width: 20, height: 20,
                effects: { transformBy: {
                    translate: { keyframes: [{ time: 0, value: [0, 0] }, { time: 1000, value: [100, 0] }] },
                    rotate: '=angle * 2',
                    origin: '=pivot',
                } },
            }],
        }));
        const player = createSvgAnimationPlayer({ document: json as PxDocument, container: box });
        const transforms = (): Array<string | null> => Array.from(box.querySelectorAll('g')).map(g => g.getAttribute('transform'));
        expect(transforms()).toContain('rotate(20)');
        expect(transforms()).toContain('translate(5,6)');
        expect(transforms()).toContain('translate(-5,-6)');
        const rect = box.querySelector('rect');
        player.variables.setVariables({ angle: 30, pivot: [1, 2] });
        nextFrame();
        expect(transforms()).toContain('rotate(60)');
        expect(transforms()).toContain('translate(1,2)');
        expect(transforms()).toContain('translate(-1,-2)');
        expect(box.querySelector('rect')).toBe(rect);                      // the same element — not built again
        expect(player.timeline.isPlaying()).toBe(true);
        player.destroy();
    });
});


describe('the page and its variables (1.52)', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'] });
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        document.body.replaceChildren();
    });

    /** A one-second clock that plays at load, with two told variables: a number (at most ten times a second) and a switch
     *  at 500 ms (every frame). */
    function toldDoc(): PxDocument {
        const json: unknown = JSON.parse(JSON.stringify({
            type: 'svg', viewBox: '0 0 100 100',
            animator: {
                timelines: [{ engine: 'js', outTime: 1000 }], flows: [{ name: 'Flow1', whenOutOfView: 'continue', streams: [{ name: 'Stream1', steps: [{ name: 'Timeline1' }] }] }], actions: [{ name: 'flow.start', triggers: [{ event: 'load' }] }],
                definitions: { variables: {
                    level: { type: 'number', tellPage: true, defaultValue: { keyframes: [{ time: 0, value: 0 }, { time: 1000, value: 1 }] } },
                    lit: { type: 'boolean', tellPage: 'everyFrame', defaultValue: { keyframes: [{ time: 0, value: false }, { time: 499, value: false }, { time: 500, value: true }] } },
                    quiet: { type: 'number', defaultValue: { keyframes: [{ time: 0, value: 5 }, { time: 1000, value: 15 }] } },
                } },
            },
            children: [{ type: 'rect', width: 10, height: 10, animate: { opacity: { keyframes: [{ time: 0, value: 0 }, { time: 1000, value: 1 }] } } }],
        }));
        return json as PxDocument;
    }

    it('a told variable is written on the animation\'s element from the start, and follows the playhead', () => {
        const box = stage();
        createSvgAnimationPlayer({ document: toldDoc(), container: box });
        expect(box.getAttribute('data-px-var--level')).toBe('0');
        expect(box.getAttribute('data-px-var--lit')).toBe('false');
        expect(box.hasAttribute('data-px-var--quiet')).toBe(false);
        vi.advanceTimersByTime(600);
        expect(Number(box.getAttribute('data-px-var--level'))).toBeGreaterThan(0.4);
        expect(box.getAttribute('data-px-var--lit')).toBe('true');
    });

    it('onVariableChange hears an animated change — true: at most ten times a second, the last value always; everyFrame: each change', () => {
        const box = stage();
        const heard: Array<[string, unknown, unknown]> = [];
        createSvgAnimationPlayer({ document: toldDoc(), container: box, onVariableChange: (name, value, previous) => heard.push([name, value, previous]) });
        vi.advanceTimersByTime(1500);
        const level = heard.filter(h => h[0] === 'level');
        // about ten tellings over a second, not sixty — and the last one is the end
        expect(level.length).toBeGreaterThan(4);
        expect(level.length).toBeLessThan(14);
        expect(level[level.length - 1][1]).toBe(1);
        expect(heard.filter(h => h[0] === 'lit')).toEqual([['lit', true, false]]);
        expect(heard.some(h => h[0] === 'quiet')).toBe(false);
    });

    it('a told variable on a scroll timeline follows the scrolling', () => {
        // the player's own measuring (jsdom has no scroll timelines): the box's top moves, a scroll event comes
        let top = 1000;
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
            return this.tagName.toLowerCase() === 'svg' ? new DOMRect(0, top, 100, 100) : new DOMRect(0, 0, 0, 0);
        });
        Object.defineProperty(document.documentElement, 'clientHeight', { value: 900, configurable: true });
        const json: unknown = JSON.parse(JSON.stringify({
            type: 'svg', viewBox: '0 0 100 100',
            animator: { timelines: [{ type: 'scroll', engine: 'js', outTime: 1000 }], definitions: { variables: {
                reached: { type: 'boolean', tellPage: true, defaultValue: { keyframes: [{ time: 0, value: false }, { time: 499, value: false }, { time: 500, value: true }] } },
            } } },
            children: [{ type: 'rect', width: 10, height: 10, animate: { opacity: { keyframes: [{ time: 0, value: 0 }, { time: 1000, value: 1 }] } } }],
        }));
        const box = stage();
        createSvgAnimationPlayer({ document: json as PxDocument, container: box });
        nextFrame();
        expect(box.getAttribute('data-px-var--reached')).toBe('false');
        // appears (top 900) → gone (top −100): past the middle at top 300
        top = 300;
        window.dispatchEvent(new Event('scroll'));
        vi.advanceTimersByTime(200);
        expect(box.getAttribute('data-px-var--reached')).toBe('true');
        Reflect.deleteProperty(document.documentElement, 'clientHeight');
    });

    it('player.variables.get() of an animated default is its value at the playhead — told or not', () => {
        const box = stage();
        const player = createSvgAnimationPlayer({ document: toldDoc(), container: box });
        vi.advanceTimersByTime(500);
        const quiet = player.variables.get('quiet');
        expect(typeof quiet).toBe('number');
        expect(Number(quiet)).toBeGreaterThan(9);
        expect(Number(quiet)).toBeLessThan(11);
    });

    it('player.place: the box\'s centre on the page, written where it is bound', () => {
        const box = stage();
        const json: unknown = JSON.parse(JSON.stringify({
            type: 'svg', viewBox: '0 0 100 100',
            children: [{ type: 'rect', id: 'mark', width: 10, height: 10, x: '=player.place[0] / 10', y: '=player.place[1] / 10' }],
        }));
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
            return this.tagName.toLowerCase() === 'svg' ? new DOMRect(200, 300, 100, 60) : new DOMRect(0, 0, 0, 0);
        });
        createSvgAnimationPlayer({ document: json as PxDocument, container: box });
        nextFrame();
        // the centre: 250, 330 — the page is not scrolled
        expect(box.querySelector('rect')?.getAttribute('x')).toBe('25');
        expect(box.querySelector('rect')?.getAttribute('y')).toBe('33');
    });
});

describe('the tag (1.52) — data-px-var--<name>, one request per address', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        document.body.replaceChildren();
    });

    it('each tag\'s values by the declared types; one request for two tags of one file', async () => {
        const file = { type: 'svg', viewBox: '0 0 10 10', animator: { definitions: { variables: {
            accent: { type: 'color', defaultValue: '#000000' }, size: { type: 'number', defaultValue: 1 },
        } } }, children: [{ type: 'rect', width: '=size', height: 1, fill: '=accent' }] };
        const fetched: Array<string> = [];
        vi.stubGlobal('fetch', (url: string) => { fetched.push(url); return Promise.resolve({ json: () => Promise.resolve(JSON.parse(JSON.stringify(file))) }); });
        document.body.innerHTML = '<div data-px-document="/sea.json" data-px-var--accent="#6ee7b7" data-px-var--size="4"></div>'
            + '<div data-px-document="/sea.json"></div>';
        const players = createSvgAnimationPlayersFromPage();
        await vi.waitFor(() => expect(players.every(p => p.isReady())).toBe(true));
        expect(fetched).toEqual(['/sea.json']);
        const [a, b] = Array.from(document.querySelectorAll('rect'));
        expect(a.getAttribute('fill')).toBe('#6ee7b7');
        expect(a.getAttribute('width')).toBe('4');
        expect(b.getAttribute('fill')).toBe('#000000');
        expect(players[0].variables.get('size')).toBe(4);
    });
});

describe('a timeline its currentTime moves (1.53)', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'] });
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        document.body.replaceChildren();
    });

    /** A made-up progress bar: its width keyframed 0 → 400 over 0–1200 ms, the playhead at `step * 400`; a load trigger that
     *  must not start it. */
    function barDoc(timeline: Record<string, unknown>, extra: Record<string, unknown> = {}): PxDocument {
        const json: unknown = JSON.parse(JSON.stringify({
            type: 'svg', viewBox: '0 0 400 40',
            animator: {
                timelines: [{ engine: 'js', outTime: 1200, ...timeline }],
                actions: [{ name: 'flow.start', triggers: [{ event: 'load' }] }],
                definitions: { variables: { step: { type: 'number', defaultValue: 1 } } },
                ...extra,
            },
            children: [{ type: 'rect', id: 'bar', height: 10, width: 0, animate: { width: { keyframes: [{ time: 0, value: 0 }, { time: 1200, value: 400 }] } } }],
        }));
        return json as PxDocument;
    }
    const width = (box: Element): number => Number(box.querySelector('rect')?.getAttribute('width'));

    it('stands at its currentTime from the start and never plays by the clock — a load trigger does not start it', () => {
        const box = stage();
        const player = createSvgAnimationPlayer({ document: barDoc({ currentTime: '=step * 400' }), container: box });
        vi.advanceTimersByTime(50);
        expect(width(box)).toBeCloseTo(400 / 3, 0);
        vi.advanceTimersByTime(1000);
        expect(width(box)).toBeCloseTo(400 / 3, 0);            // no clock moved it
        expect(player.timeline.isPlaying()).toBe(false);
        player.destroy();
    });

    it('follows its variable live — clamped to the window, no rebuild (the same element stays)', () => {
        const box = stage();
        const player = createSvgAnimationPlayer({ document: barDoc({ currentTime: '=step * 400' }), container: box });
        vi.advanceTimersByTime(50);
        const el = box.querySelector('rect');
        player.variables.set('step', 2);
        nextFrame();
        expect(width(box)).toBeCloseTo(800 / 3, 0);
        player.variables.set('step', 9);                         // 3600 ms: past the window's end
        nextFrame();
        expect(width(box)).toBeCloseTo(400, 0);
        expect(box.querySelector('rect')).toBe(el);
        player.destroy();
    });

    it('smoothing: the playhead catches up over time instead of jumping', () => {
        const box = stage();
        const player = createSvgAnimationPlayer({ document: barDoc({ currentTime: '=step * 400', smoothing: 300 }), container: box });
        vi.advanceTimersByTime(50);
        player.variables.set('step', 3);                         // 1200 ms → width 400
        vi.advanceTimersByTime(40);
        const early = width(box);
        expect(early).toBeGreaterThan(400 / 3 + 1);
        expect(early).toBeLessThan(399);
        vi.advanceTimersByTime(3000);
        expect(width(box)).toBeCloseTo(400, 0);
        player.destroy();
    });

    it('a plain number holds that frame; the page\'s buttons on it are ignored with PX1510, its seeks act', () => {
        const box = stage();
        const warned: Array<number | undefined> = [];
        const player = createSvgAnimationPlayer({ document: barDoc({ name: 'bar', currentTime: 600 }), container: box, onWarning: w => warned.push(w.code) });
        vi.advanceTimersByTime(50);
        expect(width(box)).toBeCloseTo(200, 0);
        player.getTimeline('bar')?.play();
        vi.advanceTimersByTime(500);
        expect(width(box)).toBeCloseTo(200, 0);
        expect(warned).toContain(PxDiagnosticCode.variableOwnsPlayhead);
        player.getTimeline('bar')?.setCurrentTime(900);
        vi.advanceTimersByTime(20);
        expect(width(box)).toBeCloseTo(300, 0);
        player.destroy();
    });

    it('runs beside what the file plays — a clock timeline still plays at load', () => {
        const box = stage();
        const json: unknown = JSON.parse(JSON.stringify({
            type: 'svg', viewBox: '0 0 400 40',
            animator: {
                timelines: [
                    { name: 'bar', engine: 'js', outTime: 1200, currentTime: '=step * 400' },
                    { name: 'spin', engine: 'js', outTime: 1000, whenOutOfView: 'continue' },
                ],
                actions: [{ name: 'flow.start', triggers: [{ event: 'load' }] }],
                definitions: { variables: { step: { type: 'number', defaultValue: 0 } } },
            },
            children: [
                { type: 'rect', id: 'bar', height: 10, width: 0, animate: { width: { byTimeline: [{ timeline: 'bar', keyframes: [{ time: 0, value: 0 }, { time: 1200, value: 400 }] }] } } },
                { type: 'rect', id: 'dot', height: 5, width: 5, opacity: 0, animate: { opacity: { byTimeline: [{ timeline: 'spin', keyframes: [{ time: 0, value: 0 }, { time: 1000, value: 1 }] }] } } },
            ],
        }));
        const player = createSvgAnimationPlayer({ document: json as PxDocument, container: box });
        vi.advanceTimersByTime(500);
        expect(Number(box.querySelector('#dot, [id$="dot"]')?.getAttribute('opacity') ?? box.querySelectorAll('rect')[1]?.getAttribute('opacity'))).toBeGreaterThan(0.2);
        player.variables.set('step', 3);
        nextFrame();
        expect(Number(box.querySelectorAll('rect')[0]?.getAttribute('width'))).toBeCloseTo(400, 0);
        player.destroy();
    });
});
