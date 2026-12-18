// @px-area variables
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// The functions of a formula, `pi`, `random()` per place, the tokens and the placed mistakes (1.45).

import { describe, expect, it } from 'vitest';
import { formulaTokens, PxFormulaResultType, PxFormulaTokenKind, PxVariableBinding, type PxFormulaProblem, type PxVariableValue } from './PxFormula';
import { formulaFunctionForms, formulaFunctionOf, PX_FORMULA_FUNCTIONS, PX_RANDOM_BASE_VARIABLE, PxFormulaFunctionName } from './PxFormulaFunctions';
import { isPredefinedVariableName } from './PxVariableBindings';

const values = new Map<string, PxVariableValue>([['x', 3], ['size', 40], ['at', [10, 20]], ['bg', '#000000'], ['on', true], [PX_RANDOM_BASE_VARIABLE, 0.25]]);
const read = (name: string): PxVariableValue | undefined => values.get(name);
const value = (text: string, place?: string): PxVariableValue | undefined => PxVariableBinding.parse('=' + text).binding?.evaluate(read, place);
const near = (text: string): number => { const v = value(text); if (typeof v !== 'number') throw new Error(text + ' gave ' + String(v)); return Math.round(v * 1e9) / 1e9; };

describe('formula functions (1.45)', () => {
    it('the table names each function once, and every name is in PxFormulaFunctionName', () => {
        const names = PX_FORMULA_FUNCTIONS.map(f => f.name);
        expect(new Set(names).size).toBe(names.length);
        expect([...names].sort()).toEqual([...Object.values(PxFormulaFunctionName)].sort());
        expect(names.length).toBe(24);
    });

    it('computes the plain number functions', () => {
        expect(near('min(5, x, 9)')).toBe(3);
        expect(near('max(5, x, 9)')).toBe(9);
        expect(near('clamp(0, x, 2)')).toBe(2);
        expect(near('clamp(0, -1, 2)')).toBe(0);
        expect(near('round(2.5)')).toBe(3);
        expect(near('round(size, 15)')).toBe(45);
        expect(near('floor(2.7) + ceil(2.1)')).toBe(5);
        expect(near('abs(-4) * sign(-2)')).toBe(-4);
        expect(near('mod(-1, 3)')).toBe(2);
        expect(near('sqrt(16) + pow(2, 3) + hypot(3, 4)')).toBe(17);
        expect(near('log(100, 10)')).toBe(2);
        expect(near('exp(0) + log(1)')).toBe(1);
        expect(near('map(30, 0, 60, 0.5, 2)')).toBe(1.25);
        expect(near('map(100, 0, 60, 0.5, 2)')).toBe(2);
    });

    it('reads and gives angles in degrees', () => {
        expect(near('sin(90)')).toBe(1);
        expect(near('cos(180)')).toBe(-1);
        expect(near('atan2(1, 1)')).toBe(45);
        expect(near('asin(1)')).toBe(90);
        expect(near('pi')).toBe(Math.round(Math.PI * 1e9) / 1e9);
    });

    it('gives no value for a wrong argument or no finite result', () => {
        expect(value('sqrt(-1)')).toBeUndefined();
        expect(value('log(0)')).toBeUndefined();
        expect(value('mod(1, 0)')).toBeUndefined();
        expect(value('round(1, 0)')).toBeUndefined();
        expect(value('max(bg, 1)')).toBeUndefined();
        expect(value('map(1, 2, 2, 0, 1)')).toBeUndefined();
    });

    it('mixes numbers, lists and colours', () => {
        expect(near('mix(0, 10, 0.25)')).toBe(2.5);
        expect(value('mix(at, at, 0.5)')).toEqual([10, 20]);
        expect(value("mix('#000000', '#ffffff', 0.5)")).toBe('rgb(128,128,128)');
        expect(value("mix('#000000', 'red', 0.5)")).toBeUndefined();
        expect(near('mix(0, 10, 2)')).toBe(10);
    });

    it('random(): one number per place, the same when read again, from player.random', () => {
        const a = value('random()', 'n1:r');
        expect(typeof a).toBe('number');
        expect(value('random()', 'n1:r')).toBe(a);
        expect(value('random()', 'n2:r')).not.toBe(a);
        // two calls in one formula: two numbers
        expect(value('random() - random()', 'n1:r')).not.toBe(0);
        // between min and max, in steps
        for (const place of ['a', 'b', 'c', 'd', 'e', 'f']) {
            const r = value('random(-15, 15)', place);
            expect(typeof r === 'number' && r >= -15 && r < 15).toBe(true);
            const die = value('random(1, 6, 1)', place);
            expect([1, 2, 3, 4, 5, 6]).toContain(die);
        }
        // another base: other numbers
        values.set(PX_RANDOM_BASE_VARIABLE, 0.75);
        expect(value('random()', 'n1:r')).not.toBe(a);
        values.set(PX_RANDOM_BASE_VARIABLE, 0.25);
        // it reads player.random — a predefined name
        expect(PxVariableBinding.parse('=random()').binding?.names).toEqual([PX_RANDOM_BASE_VARIABLE]);
        expect(isPredefinedVariableName(PX_RANDOM_BASE_VARIABLE)).toBe(true);
    });

    it('prints, renames and checks the kinds of calls', () => {
        const binding = PxVariableBinding.parse('= max( x ,2 )*pi ').binding;
        expect(binding?.print()).toBe('=max(x, 2) * pi');
        expect(binding?.rename('x', 'y').print()).toBe('=max(y, 2) * pi');
        const kinds = new Map<string, PxFormulaResultType>([['x', PxFormulaResultType.number], ['bg', PxFormulaResultType.string], ['on', PxFormulaResultType.boolean]]);
        const check = (text: string) => { const problems: Array<PxFormulaProblem> = []; const kind = PxVariableBinding.parse(text).binding?.resultType(n => kinds.get(n), problems); return { kind, problems: problems.map(p => p.message) }; };
        expect(check('=max(x, 1)')).toEqual({ kind: 'number', problems: [] });
        expect(check("=mix(bg, '#fff', 0.5)")).toEqual({ kind: 'string', problems: [] });
        expect(check('=max(bg, 1)').problems).toEqual(['bg is text — "max()" in a formula reads numbers']);
        expect(check('=mix(x, bg, 0.5)').problems).toEqual(['x is a number, bg is text — "mix()" in a formula mixes two of one kind']);
    });

    it('says what is wrong with a call, and where', () => {
        const wrong = (text: string) => PxVariableBinding.parse(text).problem;
        expect(wrong('=clamp(1, 2)')).toEqual({ message: 'clamp() takes 3 values — clamp(min, value, max)', span: { start: 1, end: 6 } });
        expect(wrong('=random(1)')?.message).toBe('random() takes 0, 2 or 3 values — random() · random(min, max) · random(min, max, step)');
        expect(wrong('=foo(1)')).toEqual({ message: 'a function expected — "foo" is not one', span: { start: 1, end: 4 } });
        expect(wrong('=x / * 2')).toEqual({ message: 'a number, a name, a function, a list, text in quotes, true or false expected', span: { start: 5, end: 6 } });
        // the message keeps its words, with the position and the text
        expect(PxVariableBinding.parse('=x +').error).toBe('a number, a name, a function, a list, text in quotes, true or false expected at 4 in "=x +"');
    });

    it('places the nodes it reads, so a kind problem points at its operand', () => {
        const problems: Array<PxFormulaProblem> = [];
        PxVariableBinding.parse('=bg * 2').binding?.resultType(n => n === 'bg' ? PxFormulaResultType.string : undefined, problems);
        expect(problems[0]?.span).toEqual({ start: 1, end: 3 });
    });

    it('forms list each way of writing a function', () => {
        const formsOf = (name: string): Array<string> => {
            const fn = formulaFunctionOf(name);
            if (!fn) throw new Error('no function ' + name);
            return formulaFunctionForms(fn);
        };
        expect(formsOf('min')).toEqual(['min(a, b, …)']);
        expect(formsOf('round')).toEqual(['round(value)', 'round(value, step)']);
    });
});

describe('formula tokens (1.45)', () => {
    const kinds = (text: string) => formulaTokens(text).filter(t => t.kind !== PxFormulaTokenKind.space).map(t => t.kind + ':' + text.slice(t.start, t.end));

    it('cuts a formula into tokens that cover the text', () => {
        const text = "clamp(0, sideGap * 2, 10) >= 5 && !on ? 'a' : pi";
        const tokens = formulaTokens(text);
        expect(tokens.map(t => text.slice(t.start, t.end)).join('')).toBe(text);
        expect(kinds(text)).toEqual(['function:clamp', 'bracket:(', 'number:0', 'comma:,', 'variable:sideGap',
            'operator:*', 'number:2', 'comma:,', 'number:10', 'bracket:)', 'operator:>=', 'number:5', 'operator:&&', 'operator:!',
            'variable:on', 'operator:?', "quoted:'a'", 'operator::', 'keyword:pi']);
    });

    it('a file\'s value: the leading =, a list, an index, % (1.48)', () => {
        expect(kinds('=[player.pointer[0] + 10, 2] % 3')).toEqual(['operator:=', 'bracket:[', 'variable:player.pointer', 'bracket:[',
            'number:0', 'bracket:]', 'operator:+', 'number:10', 'comma:,', 'number:2', 'bracket:]', 'operator:%', 'number:3']);
    });

    it('never fails on text that does not parse', () => {
        expect(kinds('si')).toEqual(['variable:si']);
        expect(kinds('player.')).toEqual(['variable:player.']);
        expect(kinds("ma & 'open")).toEqual(['variable:ma', 'unknown:&', "quoted:'open"]);
        expect(kinds('foo(1)')).toEqual(['word:foo', 'bracket:(', 'number:1', 'bracket:)']);
        expect(kinds('a and if')).toEqual(['variable:a', 'word:and', 'word:if']);
    });
});
