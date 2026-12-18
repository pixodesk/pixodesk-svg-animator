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
import { createSvgAnimationPlayer } from '../animator/PxAnimator';

/** JSON as a file has it: a binding stands where the TS type says number. */
function doc(): PxDocument {
    const json: unknown = JSON.parse(JSON.stringify({
        type: 'svg', viewBox: '0 0 400 200',
        animator: {
            timelines: [{ engine: 'js', outTime: 1000, iterations: 'infinite', whenOutOfView: 'continue' }], actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }],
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
                timelines: [{ engine: 'js', outTime: 1000, iterations: 'infinite', whenOutOfView: 'continue' }], actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }],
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
        const transforms = (): Array<string | null> => [...box.querySelectorAll('g')].map(g => g.getAttribute('transform'));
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

