/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// The `flowSteps` prop (1.35; `flowStep` until then) and `onFlowStepChange` (2026-11-20; `segment` 2026-11-15) — the page holds the state; the file's state rules rest.

import { act, cleanup, render } from '@testing-library/react';
import { createRef, StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PxAnimationPlayerHandle, PxDocument } from '@pixodesk/svg-animator-core';
import SvgAnimationPlayer from './SvgAnimator';

/** Opacity runs 0 → 1 over content 0…3000 ms; a click goes to the next state. */
const DOC: PxDocument = {
    type: 'svg', viewBox: '0 0 10 10',
    animator: {
        timelines: [{ engine: 'js', outTime: 3000, segments: [{ name: 'intro', inTime: 0, outTime: 1000 }, { name: 'loop', inTime: 1000, outTime: 2000, iterations: 'infinite' }, { name: 'success', inTime: 2000, outTime: 3000 }] }],
        flows: [{ name: 'f', streams: [{ name: 'Stream1', steps: [{ name: 'intro', segment: 'intro' }, { name: 'loop', segment: 'loop' }, { name: 'success', segment: 'success' }] }] }],
        // intro goes next at its end (a step's `whenFinished` object until 1.29)
        actions: [{ name: 'flow.start', triggers: [{ event: 'load' }] }, { name: 'flow.next', with: { flow: 'f' }, triggers: [{ event: 'click' }] }, { name: 'flow.next', with: { flow: 'f' }, triggers: [{ event: 'flowStep.finished' }], when: { flowSteps: [{ flow: 'f', step: 'intro' }] } }],
    },
    children: [
        { type: 'rect', id: 'r', width: 10, height: 10,
          animate: { opacity: { keyframes: [{ time: 0, value: 0 }, { time: 3000, value: 1 }] } } },
    ],
};

const click = (container: HTMLElement): void => {
    act(() => { container.querySelector('svg')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
};

describe('SvgAnimationPlayer — the `flowSteps` prop (React)', () => {
    beforeEach(() => {
        // 'performance' faked with requestAnimationFrame: jsdom's rAF stops firing from the second test otherwise
        vi.useFakeTimers({
            toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'],
        });
    });
    afterEach(() => {
        cleanup();
        vi.useRealTimers();
    });

    it('holds the named state from the first frame — one that ends is shown at its end', () => {
        const ref = createRef<PxAnimationPlayerHandle>();
        const { container } = render(<SvgAnimationPlayer document={DOC} flowSteps={[{ flow: 'f', step: 'success' }]} playerRef={ref} />);
        expect(ref.current?.flow.get()).toEqual('success');
        act(() => { vi.advanceTimersByTime(50); });
        expect(Number(container.querySelector('rect')?.getAttribute('opacity'))).toBeCloseTo(1, 2);
    });

    it('a new value goes there and tells `onFlowStepChange`; the file\'s state rules are not read while held', () => {
        const ref = createRef<PxAnimationPlayerHandle>();
        const onFlowStepChange = vi.fn();
        const { container, rerender } = render(<SvgAnimationPlayer document={DOC} flowSteps={[{ flow: 'f', step: 'success' }]} playerRef={ref} onFlowStepChange={onFlowStepChange} />);
        rerender(<SvgAnimationPlayer document={DOC} flowSteps={[{ flow: 'f', step: 'loop' }]} playerRef={ref} onFlowStepChange={onFlowStepChange} />);
        expect(ref.current?.flow.get()).toEqual('loop');
        expect(onFlowStepChange).toHaveBeenLastCalledWith('loop', 'success', 'f', 'Stream1');
        click(container);
        expect(ref.current?.flow.get()).toEqual('loop');   // held: the click's `flow.next` rests
    });

    it('without the prop the file\'s triggers move it, and `onFlowStepChange` tells the page', () => {
        const ref = createRef<PxAnimationPlayerHandle>();
        const onFlowStepChange = vi.fn();
        const { container } = render(<SvgAnimationPlayer document={DOC} playerRef={ref} onFlowStepChange={onFlowStepChange} />);
        expect(ref.current?.flow.get()).toEqual('intro');
        click(container);
        expect(ref.current?.flow.get()).toEqual('loop');
        expect(onFlowStepChange).toHaveBeenCalledWith('loop', 'intro', 'f', 'Stream1');
    });

    it('a changed `flow` prop plans again over the SAME picture — no remount; what stops running lets go (2026-11-22)', () => {
        // two flows: `ambient` on the default timeline (the shine) — the first, so it plays — and `pulse` on its own timeline
        const two: PxDocument = {
            type: 'svg', viewBox: '0 0 10 10',
            animator: {
                timelines: [{ engine: 'js', outTime: 1000, iterations: 'infinite' }, { name: 'p', engine: 'js', outTime: 1000, iterations: 'infinite' }],
                flows: [{ name: 'ambient', streams: [{ name: 'Stream1', steps: [{ name: 'shine' }] }] }, { name: 'pulse', streams: [{ name: 'Stream1', steps: [{ name: 'beat', timeline: 'p' }] }] }],
                actions: [{ name: 'flow.start', triggers: [{ event: 'load' }] }],
            },
            children: [
                { type: 'rect', id: 'a', width: 2, height: 2, opacity: 0.9, animate: { opacity: { keyframes: [{ time: 0, value: 0 }, { time: 1000, value: 1 }] } } },
                { type: 'rect', id: 'b', width: 2, height: 2, x: 5, animate: { x: { byTimeline: [{ timeline: 'p', keyframes: [{ time: 0, value: 0 }, { time: 1000, value: 8 }] }] } } },
            ],
        };
        const { container, rerender } = render(<SvgAnimationPlayer document={two} />);
        const root = container.querySelector('svg');
        act(() => { vi.advanceTimersByTime(300); });
        expect(Number(container.querySelectorAll('rect')[0]?.getAttribute('opacity'))).toBeLessThan(0.6);   // the shine plays
        rerender(<SvgAnimationPlayer document={two} flow='pulse' />);
        expect(container.querySelector('svg')).toBe(root);                                         // the same element
        expect(Number(container.querySelectorAll('rect')[0]?.getAttribute('opacity'))).toBeCloseTo(0.9, 2);   // let go: its own value
    });

    it('another `flow` is no destroy: `onDestroy` is told as the component goes', () => {
        const onDestroy = vi.fn();
        const twoFlows: PxDocument = { ...DOC, animator: { ...DOC.animator, flows: [...(DOC.animator?.flows ?? []), { name: 'g', streams: [{ name: 'Stream1', steps: [{ name: 'only', segment: 'loop' }] }] }] } };
        const { rerender, unmount } = render(<SvgAnimationPlayer document={twoFlows} flow='f' onDestroy={onDestroy} />);
        act(() => { vi.advanceTimersByTime(100); });
        rerender(<SvgAnimationPlayer document={twoFlows} flow='g' onDestroy={onDestroy} />);
        act(() => { vi.advanceTimersByTime(100); });
        expect(onDestroy).not.toHaveBeenCalled();
        unmount();
        expect(onDestroy).toHaveBeenCalledTimes(1);
    });

    it('`playback="on"` plays in strict mode too, which mounts the component twice', () => {
        const ref = createRef<PxAnimationPlayerHandle>();
        render(<StrictMode><SvgAnimationPlayer document={DOC} playback='on' playerRef={ref} /></StrictMode>);
        act(() => { vi.advanceTimersByTime(100); });
        expect(ref.current?.timeline.getState()).toBe('playing');
    });
});
