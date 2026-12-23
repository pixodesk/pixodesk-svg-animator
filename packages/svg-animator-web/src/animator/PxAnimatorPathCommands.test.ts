/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// The player supports only M, L, C and Z in a path it reads: a morph whose path says anything else is named on load as PX1117
// (2026-12-22: an emoji's `Q` mouth vanished while it changed, nothing said why).
import { describe, expect, it } from 'vitest';
import { createSvgAnimationPlayer } from './PxAnimator';
import { PxDiagnosticCode, type PxDiagnostic, type PxDocument } from '@pixodesk/svg-animator-core';

/** A face whose mouth morphs from a straight line to `smile`. */
function face(smile: string): PxDocument {
    return {
        type: 'svg',
        viewBox: '0 0 240 200',
        animator: { timelines: [{ engine: 'js', outTime: 500 }], actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }] },
        children: [{
            type: 'path', id: 'mouth', d: 'M100 92 L140 92', stroke: '#334155',
            animate: { d: { keyframes: [{ time: 0, value: { pathData: 'M100 92 C113 92 127 92 140 92' } }, { time: 500, value: { pathData: smile } }] } },
        }],
    };
}

const stage = () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    return el;
};

/** The codes a player reports while it is built from `doc`. */
function codesOnLoad(doc: PxDocument): Array<number> {
    const warnings: Array<PxDiagnostic> = [];
    const api = createSvgAnimationPlayer({ document: doc, container: stage(), onWarning: d => warnings.push(d) });
    api.destroy();
    return warnings.map(w => w.code);
}

describe('PX1117 — a path the player reads with a command it does not support', () => {
    it('a morph whose smile is a Q curve: warned on load, once', () => {
        const codes = codesOnLoad(face('M98 100 Q120 84 142 100'));
        expect(codes.filter(c => c === PxDiagnosticCode.unsupportedPathCommands)).toHaveLength(1);
    });

    it('the same smile written with C: no PX1117', () => {
        expect(codesOnLoad(face('M98 100 C112.67 89.33 127.33 89.33 142 100'))).not.toContain(PxDiagnosticCode.unsupportedPathCommands);
    });
});
