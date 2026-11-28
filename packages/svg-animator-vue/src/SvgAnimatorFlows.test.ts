/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// The `flowSteps` prop (1.35; `flowStep` until then) and the `flowStepChange` event (2026-11-20; `segment` 2026-11-15) — the page holds the state; the file's state rulest
// triggers rest.

import { cleanup, render } from '@testing-library/vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, ref, type PropType } from 'vue';
import type { PxAnimationPlayerHandle, PxDocument, PxFlowStepRef } from '@pixodesk/svg-animator-core';
import SvgAnimationPlayer from './SvgAnimator';

/** Opacity runs 0 → 1 over content 0…3000 ms; a click goes to the next state. */
const DOC: PxDocument = {
    type: 'svg', viewBox: '0 0 10 10',
    animator: {
        timelines: [{ engine: 'js', outTime: 3000, segments: [{ name: 'intro', inTime: 0, outTime: 1000 }, { name: 'loop', inTime: 1000, outTime: 2000, iterations: 'infinite' }, { name: 'success', inTime: 2000, outTime: 3000 }] }],
        flows: [{ name: 'f', steps: [{ name: 'intro', timeline: 'default', segment: 'intro' }, { name: 'loop', timeline: 'default', segment: 'loop' }, { name: 'success', timeline: 'default', segment: 'success' }] }],
        // intro goes next at its end (a step's `whenFinished` object until 1.29)
        actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }, { name: 'flow.next', with: { flow: 'f' }, triggers: [{ event: 'click' }] }, { name: 'flow.next', with: { flow: 'f' }, triggers: [{ event: 'flowStep.finished' }], when: { flowSteps: [{ flow: 'f', step: 'intro' }] } }],
    },
    children: [
        { type: 'rect', id: 'r', width: 10, height: 10,
          animate: { opacity: { keyframes: [{ time: 0, value: 0 }, { time: 3000, value: 1 }] } } },
    ],
};

/** The steps the host holds — a step of the flow `f`. */
const held = (step: string | undefined): Array<PxFlowStepRef> | undefined => step === undefined ? undefined : [{ flow: 'f', step }];

/** The player in a host that forwards `flowSteps`, with the handle and every `flowStepChange` caught. */
function renderHost(state: string | undefined) {
    const api = ref<PxAnimationPlayerHandle | null>(null);
    const changes: Array<[string, string]> = [];
    const utils = render(defineComponent({
        props: { flowSteps: { type: Array as PropType<Array<PxFlowStepRef>>, default: undefined } },
        setup(props) {
            return () => h(SvgAnimationPlayer, {
                document: DOC, flowSteps: props.flowSteps, ref: api,
                onFlowStepChange: (s: string, p: string) => changes.push([s, p]),
            });
        },
    }), { props: { flowSteps: held(state) } });
    return { api, changes, ...utils };
}

const click = (container: Element): void => {
    container.querySelector('svg')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
};

describe('SvgAnimationPlayer — the `flowSteps` prop (Vue)', () => {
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
        const { api, container } = renderHost('success');
        expect(api.value?.flow.get()).toEqual('success');
        vi.advanceTimersByTime(50);
        expect(Number(container.querySelector('rect')?.getAttribute('opacity'))).toBeCloseTo(1, 2);
    });

    it('a new value goes there and emits `flowStepChange`; the file\'s state rules are not read while held', async () => {
        const { api, changes, container, rerender } = renderHost('success');
        await rerender({ flowSteps: held('loop') });
        await nextTick();
        expect(api.value?.flow.get()).toEqual('loop');
        expect(changes.at(-1)).toEqual(['loop', 'success']);
        click(container);
        expect(api.value?.flow.get()).toEqual('loop');
    });

    it('without the prop the file\'s triggers move it, and `flowStepChange` tells the page', () => {
        const { api, changes, container } = renderHost(undefined);
        expect(api.value?.flow.get()).toEqual('intro');
        click(container);
        expect(api.value?.flow.get()).toEqual('loop');
        expect(changes).toEqual([['loop', 'intro']]);
    });
});
