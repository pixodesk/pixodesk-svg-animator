/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// `variable.set` (1.49) — the file sets its own variables: on an event (before the moves of that event), as an entry with no
// triggers, at a step's end (before its ways on are read); a `=formula` worked out as it acts; `onVariableChange` told.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSvgAnimationPlayer as createPlayer } from '../index';
import { PxVariablesRuntime } from '@pixodesk/svg-animator-core/engine';
import type { PxActions, PxDocument } from '@pixodesk/svg-animator-core';

type Entry = PxActions[number];

/** `stay` repeats for ever, `right` plays once (1 s); a text, a number and a boolean variable. */
function doc(actions: PxActions): PxDocument {
    return {
        type: 'svg', viewBox: '0 0 10 10',
        animator: {
            timelines: [{ engine: 'js', outTime: 2000, segments: [
                { name: 'stay', inTime: 0, outTime: 1000, iterations: 'infinite' },
                { name: 'right', inTime: 1000, outTime: 2000 },
            ] }],
            definitions: { variables: {
                fish: { type: 'string', defaultValue: 'stay' },
                roll: { type: 'number', defaultValue: 1 },
                open: { type: 'boolean', defaultValue: false },
            } },
            flows: [{ name: 'f', streams: [{ name: 'Stream1', steps: [{ name: 'stay', segment: 'stay' }, { name: 'right', segment: 'right' }] }] }],
            actions: [{ name: 'flow.start', triggers: [{ event: 'load' }] }, ...actions],
        },
        children: [{ type: 'rect', id: 'r', width: 10, height: 10 }, { type: 'circle', id: 'b', cx: 8, cy: 8, r: 2 }],
    };
}

const at = (step: string) => ({ flow: 'f', step });
const set = (variable: string, value: string | number | boolean, rest: Partial<Entry> = {}): Entry =>
    ({ name: 'variable.set', with: { variable, value }, triggers: [{ event: 'click' }], ...rest } as Entry);
const click = (selector = 'svg'): void => { document.querySelector(selector)?.dispatchEvent(new MouseEvent('click', { bubbles: true })); };

describe('variable.set (1.49)', () => {
    const made: Array<{ destroy(): void }> = [];
    const play = (actions: PxActions, extra: { onVariableChange?: (name: string, value: unknown, previous: unknown) => void; onWarning?: (w: unknown) => void } = {}): ReturnType<typeof createPlayer> => {
        const api = createPlayer({ container: '#box', document: doc(actions), ...extra });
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

    it('a click sets a plain value; a connector set off by the condition moves on it', () => {
        const api = play([
            set('fish', 'right', { triggers: [{ event: 'click', element: '#b' }] }),
            { name: 'flow.goTo', with: { flow: 'f', step: 'right' }, when: { flowStep: at('stay'), condition: "=fish == 'right'" } },
        ]);
        frames();
        expect(api.variables.get('fish')).toBe('stay');
        // the element's id is a fresh one in the page: found by its tag
        click('circle');
        frames();
        expect(api.variables.get('fish')).toBe('right');
        expect(api.flow.get()).toBe('right');
    });

    it('a formula is worked out each time it acts', () => {
        const api = play([set('roll', '=mod(roll, 6) + 1')]);
        frames();
        click(); frames();
        click(); frames();
        expect(api.variables.get('roll')).toBe(3);
        const toggle = play([set('open', '=!open')]);
        frames();
        click(); frames();
        expect(toggle.variables.get('open')).toBe(true);
    });

    it('random() rolls again each time it acts', () => {
        const api = play([set('roll', '=random(1, 6, 1)')]);
        frames();
        const seen = new Set<unknown>();
        for (let i = 0; i < 20; i++) { click(); frames(); seen.add(api.variables.get('roll')); }
        expect(seen.size).toBeGreaterThan(1);
        for (const v of seen) expect([1, 2, 3, 4, 5, 6]).toContain(v);
    });

    it('on one event the set runs before the move — its condition sees the new value', () => {
        const api = play([
            set('open', true),
            { name: 'flow.goTo', with: { flow: 'f', step: 'right' }, triggers: [{ event: 'click' }], when: { flowStep: at('stay'), condition: '=open' } },
        ]);
        frames();
        click();
        frames();
        expect(api.flow.get()).toBe('right');
    });

    it('a step\'s end sets its variable before its ways on are read — the move does not repeat', () => {
        const api = play([
            { name: 'flow.goTo', with: { flow: 'f', step: 'right' }, when: { flowStep: at('stay'), condition: "=fish == 'right'" } },
            set('fish', 'stay', { triggers: [{ event: 'flowStep.finished' }], when: { flowStep: at('right') } }),
            { name: 'flow.goTo', with: { flow: 'f', step: 'stay' }, triggers: [{ event: 'flowStep.finished' }], when: { flowStep: at('right') } },
        ]);
        frames();
        api.variables.set('fish', 'right');
        frames();
        expect(api.flow.get()).toBe('right');
        vi.advanceTimersByTime(1200);
        expect(api.variables.get('fish')).toBe('stay');
        expect(api.flow.get()).toBe('stay');
        vi.advanceTimersByTime(1500);
        expect(api.flow.get()).toBe('stay');
    });

    it('a value of the wrong type is not set — a warning', () => {
        const warnings: Array<unknown> = [];
        const api = play([set('roll', 'six')], { onWarning: w => warnings.push(w) });
        frames();
        click(); frames();
        expect(api.variables.get('roll')).toBe(1);
        expect(warnings.length).toBeGreaterThan(0);
    });

    it('onVariableChange hears the file\'s own sets — not the page\'s', () => {
        const heard: Array<[string, unknown, unknown]> = [];
        const api = play([set('fish', 'right')], { onVariableChange: (name, value, previous) => heard.push([name, value, previous]) });
        frames();
        api.variables.set('roll', 4);
        click(); frames();
        expect(heard).toEqual([['fish', 'right', 'stay']]);
    });
});

describe('a variable a component\'s prop holds (1.49)', () => {
    const runtimeOf = (onVariableChange?: (name: string, value: unknown, previous: unknown) => void): PxVariablesRuntime => new PxVariablesRuntime(doc([]),
        { variables: { fish: 'stay' }, ...(onVariableChange ? { onVariableChange } : {}) }, undefined);

    it('the file\'s set is not applied — the app is asked', () => {
        const heard: Array<[string, unknown, unknown]> = [];
        const runtime = runtimeOf((name, value, previous) => heard.push([name, value, previous]));
        runtime.holdNames(['fish']);
        runtime.setFromFile('fish', 'right');
        expect(runtime.valueOf('fish')).toBe('stay');
        expect(heard).toEqual([['fish', 'right', 'stay']]);
    });

    it('one it does not hold is set, and the app told', () => {
        const heard: Array<[string, unknown, unknown]> = [];
        const runtime = runtimeOf((name, value, previous) => heard.push([name, value, previous]));
        runtime.holdNames([]);
        runtime.setFromFile('fish', 'right');
        expect(runtime.valueOf('fish')).toBe('right');
        expect(heard).toEqual([['fish', 'right', 'stay']]);
    });
});
