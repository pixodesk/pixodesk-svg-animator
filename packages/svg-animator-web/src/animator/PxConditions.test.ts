/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// `when.condition` (1.33, D5) — an entry heard only while its condition is true; an entry with no triggers acts at the
// moment its `when` becomes true.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSvgAnimationPlayer as createPlayer } from '../index';
import { createPrerenderedAnimator } from '../engines/PxAnimatorBind';
import type { PxActions, PxDocument, PxDocumentJson } from '@pixodesk/svg-animator-core';

/** Every player a test makes is destroyed after it — a live frame loop otherwise outlives its test's fake timers. */
const made: Array<{ destroy(): void }> = [];
const createSvgAnimationPlayer: typeof createPlayer = (options) => {
    const api = createPlayer(options);
    made.push(api);
    return api;
};

/** Three steps on one timeline (`idle` · `loading` · `done`) and two variables. */
function doc(actions: PxActions): PxDocument {
    return {
        type: 'svg', viewBox: '0 0 10 10',
        animator: {
            timelines: [{ engine: 'js', outTime: 3000, segments: [
                { name: 'idle', inTime: 0, outTime: 1000 },
                { name: 'loading', inTime: 1000, outTime: 2000, iterations: 'infinite' },
                { name: 'done', inTime: 2000, outTime: 3000 },
            ] }],
            definitions: { variables: { unlocked: { type: 'boolean', defaultValue: false }, progress: { type: 'number', defaultValue: 0 } } },
            flows: [{ name: 'f', streams: [{ name: 'Stream1', steps: [
                { name: 'idle', segment: 'idle' },
                { name: 'loading', segment: 'loading' },
                { name: 'done', segment: 'done' },
            ] }] }],
            actions,
        },
        children: [{ type: 'rect', id: 'r', width: 10, height: 10 }],
    };
}

const click = (): void => { document.querySelector('svg')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); };
/** A few frames — a variable's change and a condition's check each wait for one. */
const frames = (): void => { vi.advanceTimersByTime(100); };

describe('when.condition (1.33)', () => {
    beforeEach(() => {
        document.body.innerHTML = '<div id="box"></div>';
        vi.useFakeTimers({
            toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'],
        });
    });
    afterEach(() => {
        made.splice(0).forEach(api => api.destroy());
        vi.useRealTimers();
    });

    // 2026-12-04: a step may go on at its end in several ways — branches; the first whose condition holds is taken
    it('branches at a step\'s end: the first `flowStep.finished` entry whose condition holds is taken; none holds — it stays', () => {
        const atIdleEnd = (to: string, condition?: string): PxActions[number] => ({
            name: 'flow.goTo', with: { flow: 'f', step: to }, triggers: [{ event: 'flowStep.finished' }],
            when: { flowStep: { flow: 'f', step: 'idle' }, ...(condition !== undefined ? { condition } : {}) },
        });
        // unlocked → done; progress at 1 → loading; neither — idle stays, finished. The file starts on load: its first step plays
        const start: PxActions[number] = { name: 'flow.start', triggers: [{ event: 'load' }] };
        const branches = [start, atIdleEnd('done', '=unlocked'), atIdleEnd('loading', '=progress >= 1')];
        const neither = createSvgAnimationPlayer({ document: doc(branches), container: '#box' });
        vi.advanceTimersByTime(1300);
        expect(neither.flow.get()).toBe('idle');
        neither.destroy();

        const second = createSvgAnimationPlayer({ document: doc(branches), container: '#box' });
        second.variables.set('progress', 1);
        vi.advanceTimersByTime(1300);
        expect(second.flow.get()).toBe('loading');
        second.destroy();

        // both hold: the first in the list wins
        const both = createSvgAnimationPlayer({ document: doc(branches), container: '#box' });
        both.variables.set('progress', 1);
        both.variables.set('unlocked', true);
        vi.advanceTimersByTime(1300);
        expect(both.flow.get()).toBe('done');
        both.destroy();

        // a last entry with no condition is the way when no branch holds
        const fallback = createSvgAnimationPlayer({ document: doc([...branches, atIdleEnd('loading')]), container: '#box' });
        vi.advanceTimersByTime(1300);
        expect(fallback.flow.get()).toBe('loading');
    });

    it('a trigger is heard only while its condition is true', () => {
        const api = createSvgAnimationPlayer({ container: '#box', document: doc([
            { name: 'flow.start', triggers: [{ event: 'load' }] },
            { name: 'flow.goTo', with: { flow: 'f', step: 'done' }, triggers: [{ event: 'click' }], when: { condition: '=unlocked' } },
        ]) });
        frames();
        click();
        frames();
        expect(api.flow.get()).toEqual('idle');
        api.variables.set('unlocked', true);
        frames();
        click();
        frames();
        expect(api.flow.get()).toEqual('done');
    });

    it('an entry with no triggers acts when its condition turns true — only at its steps', () => {
        const api = createSvgAnimationPlayer({ container: '#box', document: doc([
            { name: 'flow.start', triggers: [{ event: 'load' }] },
            { name: 'flow.goTo', with: { flow: 'f', step: 'loading' }, triggers: [{ event: 'click' }] },
            { name: 'flow.goTo', with: { flow: 'f', step: 'done' }, when: { flowStep: { flow: 'f', step: 'loading' }, condition: '=progress >= 1' } },
        ]) });
        frames();
        // true while the flow is elsewhere — nothing yet
        api.variables.set('progress', 1);
        frames();
        expect(api.flow.get()).toEqual('idle');
        // arriving at `loading` with it true already: it acts
        click();
        frames();
        expect(api.flow.get()).toEqual('done');
    });

    it('turning true while the flow is at its step', () => {
        const api = createSvgAnimationPlayer({ container: '#box', document: doc([
            { name: 'flow.start', triggers: [{ event: 'load' }] },
            { name: 'flow.goTo', with: { flow: 'f', step: 'loading' }, triggers: [{ event: 'click' }] },
            { name: 'flow.goTo', with: { flow: 'f', step: 'done' }, when: { flowStep: { flow: 'f', step: 'loading' }, condition: '=progress >= 1' } },
        ]) });
        frames();
        click();
        frames();
        api.variables.set('progress', 0.5);
        frames();
        expect(api.flow.get()).toEqual('loading');
        api.variables.set('progress', 1);
        frames();
        expect(api.flow.get()).toEqual('done');
    });

    it('true when the player starts: it acts once', () => {
        const api = createSvgAnimationPlayer({ container: '#box', document: doc([
            { name: 'flow.start', triggers: [{ event: 'load' }] },
            { name: 'flow.goTo', with: { flow: 'f', step: 'done' }, when: { condition: '=1 > 0' } },
        ]) });
        frames();
        expect(api.flow.get()).toEqual('done');
    });

    it('two entries always true cannot spin — one move per frame', () => {
        const changes: Array<string> = [];
        const api = createSvgAnimationPlayer({ container: '#box', onFlowStepChange: step => changes.push(step), document: doc([
            { name: 'flow.goTo', with: { flow: 'f', step: 'done' }, when: { flowStep: { flow: 'f', step: 'idle' }, condition: '=1 > 0' } },
            { name: 'flow.goTo', with: { flow: 'f', step: 'idle' }, when: { flowStep: { flow: 'f', step: 'done' }, condition: '=1 > 0' } },
        ]) });
        vi.advanceTimersByTime(160);   // about ten frames
        expect(changes.length).toBeGreaterThan(1);
        expect(changes.length).toBeLessThanOrEqual(11);
        expect(['idle', 'done']).toContain(api.flow.get());
    });

    it('pre-rendered: a trigger reads the player\'s variables too', () => {
        document.body.innerHTML = '<svg id="pic" viewBox="0 0 10 10"><rect id="r"/></svg>';
        const pre: PxDocumentJson = {
            id: 'pic', type: 'svg',
            animator: {
                timelines: [{ engine: 'js', outTime: 2000, segments: [{ name: 'idle', inTime: 0, outTime: 1000 }, { name: 'done', inTime: 1000, outTime: 2000 }] }],
                definitions: { variables: { unlocked: { type: 'boolean', defaultValue: false } } },
                flows: [{ name: 'f', streams: [{ name: 'Stream1', steps: [{ name: 'idle', segment: 'idle' }, { name: 'done', segment: 'done' }] }] }],
                actions: [{ name: 'flow.goTo', with: { flow: 'f', step: 'done' }, triggers: [{ event: 'click' }], when: { condition: '=unlocked' } }],
            },
        };
        const api = createPrerenderedAnimator({ document: pre });
        made.push(api);
        frames();
        click();
        frames();
        expect(api.flow.get()).toEqual('idle');
        api.variables.set('unlocked', true);
        frames();
        click();
        frames();
        expect(api.flow.get()).toEqual('done');
    });

    // transform-parts-mix S4.1: the editor writes a lone `=name` on a CSS property as `var(--name, value)` — the pre-rendered
    // player sets `--name` on the root when the variable changes; nothing at the start (the file holds those values)
    it('pre-rendered: a variable\'s change is set on the root as --name', () => {
        document.body.innerHTML = '<svg id="pic" viewBox="0 0 10 10"><rect id="r" style="fill: var(--bg, #2a7fff)"/></svg>';
        const pre: PxDocumentJson = {
            id: 'pic', type: 'svg',
            animator: {
                timelines: [{ engine: 'js', outTime: 1000 }],
                definitions: { variables: { bg: { type: 'color', defaultValue: '#2a7fff' }, size: { type: 'number', defaultValue: 3 } } },
            },
        };
        const api = createPrerenderedAnimator({ document: pre });
        made.push(api);
        const root = document.getElementById('pic');
        if (!(root instanceof SVGElement)) throw new Error('no root');
        frames();
        expect(root.style.getPropertyValue('--bg')).toBe('');
        api.variables.set('bg', 'red');
        frames();
        expect(root.style.getPropertyValue('--bg')).toBe('red');
        expect(root.style.getPropertyValue('--size')).toBe('');         // not changed — not written
    });
});

