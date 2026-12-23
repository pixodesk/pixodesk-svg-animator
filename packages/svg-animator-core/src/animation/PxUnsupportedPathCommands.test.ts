/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/
// The player's path reader supports only absolute M, L, C and Z. A path it READS — a morph, a stroke trim, a moving path —
// that says anything else is named on load as PX1117 (a Q mouth vanished while it changed; an H strike stayed hidden
// under its trim — both 2026-12-22). A static path is the browser's to draw and is not checked.
import { describe, expect, it } from 'vitest';
import type { PxNode } from '../index';
import { unsupportedPathCommandsOf, validatePathCommands } from '../internal';

const morph = (a: unknown, b: unknown) => ({ keyframes: [{ time: 0, value: a }, { time: 500, value: b }] });

describe('the commands the path reader supports', () => {
    it('names every other command once — curves, lines by one axis, arcs, relative ones', () => {
        expect(unsupportedPathCommandsOf('M100 92 Q120 92 140 92 Q1 2 3 4')).toEqual(['Q']);
        expect(unsupportedPathCommandsOf('M76 74H160V80')).toEqual(['H', 'V']);
        expect(unsupportedPathCommandsOf('m0 0 l10 0 a5 5 0 0 1 10 0')).toEqual(['m', 'l', 'a']);
    });

    it('takes M, L, C, Z and z, with exponents in its numbers', () => {
        expect(unsupportedPathCommandsOf('M0,0 L1e-5,2.5E+3 C1 2 3 4 5 6 Z M1 1 L2 2 z')).toEqual([]);
    });
});

describe('PX1117 — a path the player reads with a command it does not support', () => {
    it('an animated d (a morph): each timeline\'s track too, the element and the commands named', () => {
        const doc = {
            type: 'svg',
            children: [
                { type: 'path', id: 'mouth', d: 'M100 92 C113 92 127 92 140 92', animate: { d: morph({ pathData: 'M98 100 Q120 84 142 100' }, { pathData: 'M100 96 C1 2 3 4 140 96' }) } },
                { type: 'path', id: 'brow', d: 'M0 0 L1 1', animate: { d: { byTimeline: [{ timeline: 'frown', keyframes: [{ time: 0, value: 'M0 0 H10' }] }] } } },
            ],
        } as PxNode;
        const warnings = validatePathCommands(doc);
        expect(warnings).toHaveLength(2);
        expect(warnings[0]).toContain('Q');
        expect(warnings[0]).toContain('animate.d');
        expect(warnings[0]).toContain('#mouth');
        expect(warnings[0]).toContain('M, L, C and Z');
        expect(warnings[1]).toContain('H');
        expect(warnings[1]).toContain('#brow');
    });

    it('every path under a stroke trim — the trim measures them', () => {
        const doc: PxNode = {
            type: 'svg',
            children: [{
                type: 'g', id: 'todo', effects: { strokeTrim: { range: [0, 100] } },
                children: [{ type: 'path', id: 'strike', d: 'M76 74H160' }, { type: 'path', id: 'box', d: 'M0 0 L10 0 L10 10 Z' }],
            }],
        };
        const warnings = validatePathCommands(doc);
        expect(warnings).toHaveLength(1);
        expect(warnings[0]).toContain('#strike');
        expect(warnings[0]).toContain('stroke trim');
    });

    it('a keyframed pathData of an effect (a text path that moves)', () => {
        const doc = {
            type: 'svg',
            children: [{ type: 'text', id: 'wave', effects: { textPath: { pathData: morph({ pathData: 'M0 0 L10 0' }, { pathData: 'M0 0 l10 5' }) } } }],
        } as PxNode;
        const warnings = validatePathCommands(doc);
        expect(warnings).toHaveLength(1);
        expect(warnings[0]).toContain('l');
        expect(warnings[0]).toContain('effects.textPath.pathData');
    });

    it('quiet for what the browser draws: a static path, a static text path, a font\'s glyph outlines, parsed beziers', () => {
        const doc: PxNode = {
            type: 'svg',
            definitions: { fonts: [{ family: 'Demo', glyphs: { H: { width: 722, pathData: 'M100 0V722H190V400H532V722H622V0H532V320H190V0Z' } } }] },
            children: [
                { type: 'path', id: 'leaf', d: 'M0 0 Q5 5 10 0 A5 5 0 0 1 20 0' },
                { type: 'text', id: 'curve', effects: { textPath: { pathData: 'M0 0 Q50 50 100 0' } } },
                { type: 'path', id: 'ok', d: 'M0 0 L1 1', animate: { d: morph('M0 0 L1 1', 'path(M0 0 C1 1 2 2 3 3 Z)') } },
            ],
        } as PxNode;
        expect(validatePathCommands(doc)).toEqual([]);
    });
});
