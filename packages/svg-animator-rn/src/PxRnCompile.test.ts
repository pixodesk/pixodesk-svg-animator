/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// What React Native plays of a flow that has a timeline no clock moves beside its steps (1.58, `{ "timeline": "reveal" }`): the steps —
// wherever the timeline stands — and the page is told the name of what is left out.

import { describe, expect, it } from 'vitest';
import { PxDiagnosticCode, type PxDocument, type PxStream } from '@pixodesk/svg-animator-core';
import { PxControlMode } from '@pixodesk/svg-animator-core/engine';
import { compileDocument, contentOf } from './PxRnCompile';

const track = (timeline: string, to: number) => ({ byTimeline: [{ timeline, keyframes: [{ time: 0, value: 0 }, { time: 100, value: to }] }] });
const ball: PxStream = { name: 'Ball', steps: [{ name: 'up', timeline: 'bounce' }] };

function compiled(streams: Array<PxStream>) {
    const doc: PxDocument = {
        type: 'svg', viewBox: '0 0 100 100',
        animator: { timelines: [{ name: 'bounce', outTime: 100 }, { name: 'reveal', type: 'scroll', outTime: 100 }], flows: [{ name: 'Page', streams }], actions: [{ name: 'flow.start', triggers: [{ event: 'load' }] }] },
        children: [{ type: 'circle', id: 'ball', cx: 0, cy: 0, r: 5, animate: { cy: track('bounce', 50) } }, { type: 'rect', id: 'picture', x: 0, width: 5, height: 5, animate: { x: track('reveal', 80) } }],
    };
    const warned: Array<unknown> = [];
    const result = compileDocument(doc, { overrides: {}, mode: PxControlMode.actions, run: {}, native: true,
        diag: { warn: (_kind, code, data) => warned.push([code, data]), error: (_kind, code, data) => warned.push([code, data]) } });
    return { result, warned, moved: contentOf(result, 0, true).tracks.elements.map(e => e.id) };
}

describe('a timeline no clock moves beside the steps', () => {
    it.each([['after', [ball, { timeline: 'reveal' }]], ['before', [{ timeline: 'reveal' }, ball]]])('written %s them: the steps play, the timeline is named', (_where, streams) => {
        const { result, warned, moved } = compiled(streams);
        expect(result.plan?.units[0].steps.map(s => s.step.name)).toEqual(['up']);
        expect(moved).toHaveLength(1);
        expect(warned).toEqual([[PxDiagnosticCode.rnPlaysOneFlow, ['reveal']]]);
    });
});
