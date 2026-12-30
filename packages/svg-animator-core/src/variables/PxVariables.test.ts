/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// Variables (schema 1.27; docs/library/variables.md): the binding grammar, where a document reads its
// variables, the document with their values written in, validation, and one player's runtime.

import { describe, expect, it, vi } from 'vitest';
import type { PxDocument, PxNode } from '../format/PxAnimatorTypes';
import { validateDocument } from '../format/PxAnimatorTypes';
import { PxDocStage } from '../format/PxDocStage';
import { prepareDocument } from '../pipeline/PxPrepareDocument';
import { createDiagnostics } from '../playback/PxDiagnostics';
import { PxDiagnosticCode } from '../playback/PxDiagnosticCode';
import { isBindingText, isVariableName, PxFormulaResultType, PxVariableBinding, renameInBinding, renameInFormula, type PxFormulaProblem, type PxVariableValue } from './PxFormula';
import { collectBindingSites, formulaResultTypeOf, isDirectWriteSite, isKeyframeSite, isTimelineSettingSite, nodeAtPath, PX_VARIABLE_NODE_MARK, PxPredefinedVariable, resolveVariableBindings, variableValueFits } from './PxVariableBindings';
import { PxVariablesRuntime } from './PxVariablesRuntime';
import { animatedVariableTimelines, animatedVariableValueAt, variableValueFromText, variableValueText } from './PxVariablePage';
import { PxVariableType } from '../format/PxAnimatorConstants';
import { untyped } from '../effects/effectTestKit';

const parse = (text: string) => {
    const result = PxVariableBinding.parse(text);
    if (!result.binding) throw new Error(result.error);
    return result.binding;
};

describe('the binding grammar — parsed into a tree, never eval', () => {

    it('a bare reference passes any value through', () => {
        const b = parse('=bg');
        expect(b.isFormula).toBe(false);
        expect(b.names).toEqual(['bg']);
        expect(b.evaluate(() => '#ff0')).toBe('#ff0');
        expect(b.evaluate(() => [1, 2])).toEqual([1, 2]);
    });

    it('calc: + - * /, brackets, a leading minus, precedence', () => {
        const values: Record<string, number> = { x: 10, y: 4 };
        const read = (n: string) => values[n];
        expect(parse('=x + 5').evaluate(read)).toBe(15);
        expect(parse('=x - y * 2').evaluate(read)).toBe(2);
        expect(parse('=(x - y) * 2').evaluate(read)).toBe(12);
        expect(parse('=-y / 2').evaluate(read)).toBe(-2);
        expect(parse('=1.5e1 + .5').evaluate(read)).toBe(15.5);
        expect(parse('=x / 0').evaluate(read)).toBeUndefined();
        expect(parse('=missing + 1').evaluate(read)).toBeUndefined();
    });

    it('a formula reads numbers only — a string variable gives no value', () => {
        expect(parse('=bg + 1').evaluate(() => '#fff')).toBeUndefined();
    });

    it('prints normalised and keeps the brackets the tree needs', () => {
        expect(parse('= x+5 ').print()).toBe('=x + 5');
        expect(parse('=(a + b) * 2').print()).toBe('=(a + b) * 2');
        expect(parse('=a - (b - 1)').print()).toBe('=a - (b - 1)');
        expect(parse('=a * b + 1').print()).toBe('=a * b + 1');
    });

    it('malformed text is an error with a position — no code is run', () => {
        expect(PxVariableBinding.parse('=x +').error).toMatch(/expected/);
        expect(PxVariableBinding.parse('=alert(1)').error).toMatch(/not one/);
        expect(PxVariableBinding.parse('=1x').error).toMatch(/unexpected/);
        expect(PxVariableBinding.parse('=x extra').error).toMatch(/unexpected/);
    });

    it('a formula starts with = and holds something (1.48); the old spellings say what to write', () => {
        expect(PxVariableBinding.parse('x').error).toMatch(/starts with "="/);
        expect(PxVariableBinding.parse(' =x').error).toMatch(/starts with "="/);
        expect(PxVariableBinding.parse('=').error).toMatch(/the formula is empty/);
        expect(PxVariableBinding.parse('=   ').error).toMatch(/the formula is empty/);
        expect(PxVariableBinding.parse('=calc(1)').error).toMatch(/without "calc\( \)"/);
        expect(PxVariableBinding.parse('=var(x)').error).toMatch(/without "var\( \)"/);
        expect(PxVariableBinding.parse('=min + 1').error).toMatch(/"min" is a function/);
        expect(PxVariableBinding.parseFormula('x + 1').binding?.print()).toBe('=x + 1');
        expect(PxVariableBinding.parseFormula('x +').problem?.span).toEqual({ start: 3, end: 3 });
    });

    it('names: a declared one has no dot; predefined ones start with player.', () => {
        expect(isVariableName('ballBg_2')).toBe(true);
        expect(isVariableName('player.pointer')).toBe(false);
        expect(parse('=player.pointer[0]').names).toEqual(['player.pointer']);
    });

    it('names (1.48): stricter than JS — English letters, digits, _; no JS keyword, formula word or function', () => {
        for (const ok of ['x', '_x', 'ballBg', 'a1_b2', 'X']) expect(isVariableName(ok), ok).toBe(true);
        for (const bad of ['ball-bg', 'a$', '$a', 'café', '1a', 'if', 'class', 'var', 'true', 'pi', 'and', 'not', 'min', 'random', 'player', 'undefined', ''])
            expect(isVariableName(bad), bad).toBe(false);
    });

    it('rename rewrites the names inside a formula and leaves other text alone', () => {
        expect(renameInBinding('=x + y', 'x', 'left')).toBe('=left + y');
        expect(renameInBinding('=x', 'y', 'z')).toBe('=x');
        expect(renameInBinding('#fff', 'x', 'y')).toBe('#fff');
        expect(renameInFormula('x+y *x', 'x', 'left')).toBe('left+y *left');          // only the names; the spacing stays
        expect(renameInFormula('player.x + x', 'x', 'y')).toBe('player.x + y');        // a dotted name is another name
        expect(isBindingText('=x')).toBe(true);
        expect(isBindingText(' =x')).toBe(false);                                       // = must be the first character
        expect(isBindingText('calc(1)')).toBe(false);
        expect(isBindingText('var(x)')).toBe(false);
        expect(isBindingText('red')).toBe(false);
    });
});

describe('=… — comparisons, and · or · not, a choice, text and true / false (2026-11-24)', () => {
    const values = new Map<string, PxVariableValue>([['x', 10], ['y', 4], ['on', true], ['off', false], ['mode', 'dark'], ['bg', '#fff'], ['at', [1, 2]]]);
    const read = (name: string) => values.get(name);
    const value = (text: string) => parse(text).evaluate(read);

    it('comparisons read two numbers and give true or false', () => {
        expect(value('=x > y')).toBe(true);
        expect(value('=x < y')).toBe(false);
        expect(value('=x >= 10')).toBe(true);
        expect(value('=x <= 9.5')).toBe(false);
        expect(value('=mode > 1')).toBeUndefined();
    });

    it('== and != compare two of one kind — numbers, text, true-or-false; never lists, never two kinds', () => {
        expect(value('=x == 10')).toBe(true);
        expect(value('=x != 10')).toBe(false);
        expect(value("=mode == 'dark'")).toBe(true);
        expect(value("=mode != 'dark'")).toBe(false);
        expect(value('=on == true')).toBe(true);
        expect(value("=x == '10'")).toBeUndefined();
        expect(value('=at == at')).toBeUndefined();
    });

    it('and · or · not read true-or-false; the right side is read only when the left one does not decide', () => {
        expect(value('=on && off')).toBe(false);
        expect(value('=on || off')).toBe(true);
        expect(value('=!on')).toBe(false);
        expect(value('=off && missing')).toBe(false);
        expect(value('=on || missing')).toBe(true);
        expect(value('=on && missing')).toBeUndefined();
        expect(value('=x && on')).toBeUndefined();
        expect(value('=!x')).toBeUndefined();
    });

    it('the levels: product, sum, comparison, equality, not, and, or, the choice', () => {
        expect(value('=1 + 2 * 3 > 6 || false')).toBe(true);
        expect(value('=!(x > 5) && on')).toBe(false);          // not (x > 5), then and
        expect(value('=x > 5 == on')).toBe(true);                // (x > 5) == on
        expect(value('=off || on && off')).toBe(false);    // or is the loosest
        expect(value('=x > 5 ? x - 5 : 0')).toBe(5);
    });

    it('a choice gives one of two values of any kind, and reads only the one it picks', () => {
        expect(value('=on ? 10 : 20')).toBe(10);
        expect(value('=off ? 10 : 20')).toBe(20);
        expect(value('=off ? 1 : x > 5 ? 2 : 3')).toBe(2);
        expect(value("=mode == 'dark' ? '#000' : bg")).toBe('#000');
        expect(value("=mode == 'light' ? '#000' : bg")).toBe('#fff');
        expect(value('=on ? at : at')).toEqual([1, 2]);
        expect(value('=on ? 1 : missing + 1')).toBe(1);
        expect(value('=x ? 1 : 2')).toBeUndefined();                  // a number is not true-or-false
    });

    it('text stands in single quotes; a quote or a backslash inside follows a backslash', () => {
        expect(value("='it\\'s'")).toBe("it's");
        expect(parse("='a\\\\b' == 'a\\\\b'").evaluate(read)).toBe(true);
        expect(parse("= 'it\\'s'=='x' ").print()).toBe("='it\\'s' == 'x'");
    });

    it('prints normalised and keeps exactly the brackets the tree needs', () => {
        const same = (text: string) => expect(parse(text).print()).toBe(text);
        expect(parse('= x>1?2:3 ').print()).toBe('=x > 1 ? 2 : 3');
        same('=(a || b) && c');
        same('=a || b && c');
        same('=!(a && b)');
        same('=!(a > 1)');
        same('=!a == b');                                                // as JS: ! holds tighter than ==
        same('=-(a + 1)');
        same('=-a * 2');
        same('=(a ? 1 : 2) + 1');
        same('=a ? 1 : b ? 2 : 3');
        same('=(a ? b : c) ? 1 : 2');
        same('=a ? (b ? 1 : 2) : 3');
        same('=a < b == c < d');
        same('=a == (b == c)');
        expect(parse('=(a == b) == c').print()).toBe('=a == b == c');
        expect(parse('=!(!true)').print()).toBe('=!!true');
    });

    it('what is printed parses back to the same text', () => {
        for (const text of ["=a > 1 && !b || c == 'x'", '=-(a - -b) / (2 + c)',
            '=a ? b > 1 ? 1 : 2 : 3', '=(a < 1) == (b >= 2) != false']) {
            const once = parse(text).print();
            expect(parse(once).print()).toBe(once);
        }
    });

    it('another language\'s operator is an error that says what to write', () => {
        expect(PxVariableBinding.parse('=a and b').error).toMatch(/write "&&", not "and"/);
        expect(PxVariableBinding.parse('=a or b').error).toMatch(/write "\|\|", not "or"/);
        expect(PxVariableBinding.parse('=not a').error).toMatch(/write "!", not "not"/);
        expect(PxVariableBinding.parse('=a & b').error).toMatch(/write "&&"/);
        expect(PxVariableBinding.parse('=a | b').error).toMatch(/write "\|\|"/);
        expect(PxVariableBinding.parse('=a = 1').error).toMatch(/write "==" to compare/);
        expect(PxVariableBinding.parse('=a === 1').error).toMatch(/write "==", not "==="/);
        expect(PxVariableBinding.parse('=a !== 1').error).toMatch(/write "!=", not "!=="/);
        expect(PxVariableBinding.parse('=a == "x"').error).toMatch(/single quotes/);
        expect(PxVariableBinding.parse("=a == 'x").error).toMatch(/not closed/);
        expect(PxVariableBinding.parse('=a < b < c').error).toMatch(/expected/);
        expect(PxVariableBinding.parse('=a ? 1').error).toMatch(/":" expected/);
        expect(PxVariableBinding.parse('=nota').binding?.names).toEqual(['nota']);      // a name may start with a word
    });

    it('rename reaches every part of the new nodes', () => {
        expect(renameInBinding("=!(x > 1) ? x : y == 'x'", 'x', 'left')).toBe("=!(left > 1) ? left : y == 'x'");
        expect(parse('=a && b ? c : d').names).toEqual(['a', 'b', 'c', 'd']);
    });

    it('the kind of the result is told without evaluating — and what is wrong, operator by operator', () => {
        const kinds = new Map<string, PxFormulaResultType>([['x', PxFormulaResultType.number], ['on', PxFormulaResultType.boolean],
            ['bg', PxFormulaResultType.string], ['at', PxFormulaResultType.list]]);
        const check = (text: string) => { const problems: Array<PxFormulaProblem> = []; const kind = parse(text).resultType(n => kinds.get(n), problems); return { kind, problems: problems.map(p => p.message) }; };

        expect(check('=x + 1')).toEqual({ kind: 'number', problems: [] });
        expect(check('=x > 1')).toEqual({ kind: 'boolean', problems: [] });
        expect(check('=!on || x == 2')).toEqual({ kind: 'boolean', problems: [] });
        expect(check("=on ? bg : '#000'")).toEqual({ kind: 'string', problems: [] });
        expect(check('=on ? at : at')).toEqual({ kind: 'list', problems: [] });
        expect(check('=bg')).toEqual({ kind: 'string', problems: [] });
        // an unknown name: the kind cannot be told, and it is not this check's problem
        expect(check('=nope + 1')).toEqual({ kind: 'number', problems: [] });
        expect(check('=on ? nope : nope')).toEqual({ kind: undefined, problems: [] });

        expect(check('=bg + 1').problems).toEqual(['bg is text — "+" in a formula reads numbers']);
        expect(check('=x && on').problems).toEqual(['x is a number — "&&" in a formula reads true or false']);
        expect(check('=!x').problems).toEqual(['x is a number — "!" in a formula reads true or false']);
        expect(check('=-on').problems).toEqual(['on is true or false — "-" in a formula reads numbers']);
        expect(check('=x ? 1 : 2').problems).toEqual(['x is a number — "?" in a formula reads true or false']);
        expect(check("=on ? 1 : 'a'").problems).toEqual(["1 is a number, 'a' is text — \"? :\" in a formula gives two values of one kind"]);
        expect(check('=x == bg').problems).toEqual(['x is a number, bg is text — "==" in a formula compares two of one kind']);
        expect(check('=at != at').problems).toEqual(['"!=" in a formula does not compare lists']);
        expect(check('=(x > 1) + 1').problems).toEqual(['x > 1 is true or false — "+" in a formula reads numbers']);
    });

    it('a declared type gives a formula one of the four kinds', () => {
        expect(formulaResultTypeOf('number')).toBe('number');
        expect(formulaResultTypeOf('boolean')).toBe('boolean');
        expect(['color', 'string', 'image', 'path'].map(t => formulaResultTypeOf(t as 'color'))).toEqual(['string', 'string', 'string', 'string']);
        expect(formulaResultTypeOf('vector')).toBe('list');
        expect(formulaResultTypeOf('numberList')).toBe('list');
    });

    it('in a document: a choice writes a number or a colour in; validation checks the kinds', () => {
        const doc = card();
        const defs = doc.animator?.definitions;
        if (!defs?.variables) throw new Error('fixture');
        defs.variables['big'] = { type: 'boolean', defaultValue: true };
        defs.variables['mode'] = { type: 'string', defaultValue: 'dark' };
        doc.children = [untyped<PxNode>({ type: 'circle', r: '=big ? size * 2 : size', fill: "=mode == 'dark' ? '#000' : bg" })];
        expect(validateDocument(doc).findings).toEqual([]);

        const defaults = new Map<string, PxVariableValue>([['big', true], ['mode', 'dark'], ['size', 40], ['bg', '#2a7fff']]);
        const resolved = resolveVariableBindings(doc, collectBindingSites(doc), { read: name => defaults.get(name) });
        expect(resolved.children?.[0]).toMatchObject({ r: 80, fill: '#000' });
        defaults.set('big', false); defaults.set('mode', 'light');
        expect(resolveVariableBindings(doc, collectBindingSites(doc), { read: name => defaults.get(name) }).children?.[0]).toMatchObject({ r: 40, fill: '#2a7fff' });

        doc.children = [untyped<PxNode>({ type: 'circle', r: '=bg > 1 ? 1 : 2' })];
        expect(validateDocument(doc).findings.map(f => f.reason)).toEqual([expect.stringContaining('bg is text — ">" in a formula reads numbers')]);
    });
});

function card(): PxDocument {
    // untyped: a binding stands where the TS type says number (`copies`) — the wire allows it, the type does not
    return untyped<PxDocument>({
        type: 'svg', viewBox: '0 0 400 200',
        animator: {
            timelines: [{ outTime: 1000 }],
            definitions: {
                variables: {
                    bg: { type: 'color', defaultValue: '#2a7fff', description: 'Card background' },
                    size: { type: 'number', defaultValue: 40 },
                    x: { type: 'number', defaultValue: 100 },
                    spot: { type: 'vector', defaultValue: [40, 40], defaultSource: 'player.pointer' },
                    count: { type: 'number', defaultValue: 3 },
                },
                variableVariants: { foggyDay: { bg: 'green' }, big: { size: 80 } },
            },
        },
        children: [
            { type: 'circle', id: 'c', r: '=size', fill: '=bg', transform: { translate: ['=x + 5', 60] } },
            { type: 'rect', width: 10, height: 10, effects: { repeater: { copies: '=count', translate: [20, 0] } } },
            { type: 'circle', r: 5, style: { fill: '=bg' } },
        ],
    });
}

describe('where a document reads its variables', () => {

    it('attributes, items of a pair, style declarations, effect settings — in tree order', () => {
        const sites = collectBindingSites(card());
        expect(sites.map(s => [s.nodePath.join('/'), s.keyPath.join('.')])).toEqual([
            ['0', 'r'], ['0', 'fill'], ['0', 'transform.translate.0'],
            ['1', 'effects.repeater.copies'],
            ['2', 'style.fill'],
        ]);
    });

    // 1.51 (2026-12-23): a keyframe's VALUE may be a formula — the rest of `animate` stays closed (was: "never inside animate")
    it('inside animate only a keyframe\'s value — never its easing, never in meta or structural keys', () => {
        const doc: PxDocument = {
            type: 'svg', id: '=x',
            children: [{ type: 'circle', meta: { label: '=x' }, animate: { fill: { keyframes: [{ time: 0, value: '=x', easing: '=x' }] } } }],
        };
        expect(collectBindingSites(doc).map(s => s.keyPath.join('.'))).toEqual(['animate.fill.keyframes.0.value']);
    });
});

describe('the document with the values written in', () => {

    it('a copy — the original is untouched, untouched subtrees are shared', () => {
        const doc = card();
        const sites = collectBindingSites(doc);
        const values = new Map<string, string | number>([['bg', 'red'], ['size', 50], ['x', 10], ['count', 4]]);
        const out = resolveVariableBindings(doc, sites, { read: n => values.get(n) });
        expect(nodeAtPath(out, [0])).toMatchObject({ r: 50, fill: 'red', transform: { translate: [15, 60] } });
        expect(nodeAtPath(out, [1])?.effects).toEqual({ repeater: { copies: 4, translate: [20, 0] } });
        expect(nodeAtPath(doc, [0])?.['r']).toBe('=size');
        expect(out.animator).toBe(doc.animator);
    });

    it('a value that cannot be computed leaves its place absent', () => {
        const doc = card();
        const out = resolveVariableBindings(doc, collectBindingSites(doc), { read: () => undefined });
        expect(nodeAtPath(out, [0])).not.toHaveProperty('fill');
        expect(nodeAtPath(out, [0])).not.toHaveProperty('transform');   // an item could not be computed: the attribute goes
    });

    it('CSS delivery: var(--name, fallback) in the style, the attribute dropped', () => {
        const doc = card();
        const out = resolveVariableBindings(doc, collectBindingSites(doc), {
            read: n => (n === 'bg' ? 'green' : 1), cssPropertyOf: n => (n === 'bg' ? '--brand' : undefined),
        });
        expect(nodeAtPath(out, [0])).not.toHaveProperty('fill');
        expect(nodeAtPath(out, [0])?.style).toEqual({ fill: 'var(--brand, green)' });
        expect(nodeAtPath(out, [2])?.style).toEqual({ fill: 'var(--brand, green)' });
    });

    it('an animated default becomes the attribute animation', () => {
        const doc = card();
        const pulse = { keyframes: [{ time: 0, value: '#000' }, { time: 1000, value: '#fff' }] };
        const out = resolveVariableBindings(doc, collectBindingSites(doc), {
            read: () => 1, animatedValueOf: n => (n === 'bg' ? pulse : undefined),
        });
        const circle = nodeAtPath(out, [0]);
        expect(circle?.['fill']).toBe('#000');
        expect(circle?.animate).toEqual({ fill: pulse });
    });

    it('marks the nodes whose values the player writes straight to the element — and the mark survives the pipeline', () => {
        const doc = card();
        const out = resolveVariableBindings(doc, collectBindingSites(doc), { read: () => 1, markDirectWriteNodes: true });
        expect(nodeAtPath(out, [0])?.meta).toEqual({ [PX_VARIABLE_NODE_MARK]: '0' });
        expect(nodeAtPath(out, [1])?.meta).toBeUndefined();          // effects: rebuilt, not written
        expect(nodeAtPath(out, [2])?.['id']).toBe('pxv-2');           // an id to find it by
        const plain = prepareDocument(out, { freshIds: true });
        const marked: Array<string> = [];
        const walk = (n: PxNode) => {
            const meta: unknown = n.meta;
            if (meta && typeof meta === 'object' && PX_VARIABLE_NODE_MARK in meta) marked.push(String(n.id));
            n.children?.forEach(walk);
        };
        walk(plain);
        expect(marked).toHaveLength(2);
    });
});

describe('validation — a document with bindings validates; the bindings are checked on their own', () => {

    it('a well-formed document with bindings in typed places is valid', () => {
        const result = validateDocument(card());
        expect(result.errors).toEqual([]);
    });

    it('names no declared variable, does not parse, a formula over a colour, bound and animated, a bad default, a bad variant entry', () => {
        const doc = card();
        const defs = doc.animator?.definitions;
        if (!defs?.variables || !defs.variableVariants) throw new Error('fixture');
        defs.variables['bad'] = { type: 'number', defaultValue: 'x' };
        defs.variableVariants['foggyDay'] = { bg: 7, nope: 1 };
        doc.children = [
            { type: 'circle', r: '=nope', cx: '=size +', cy: '=bg + 1',
                fill: '=bg', animate: { fill: { keyframes: [{ time: 0, value: '#000' }] } } },
        ];
        const reasons = validateDocument(doc).findings.map(f => f.reason);
        expect(reasons).toEqual(expect.arrayContaining([
            expect.stringContaining('"nope" names no entry'),
            expect.stringContaining('does not parse'),
            expect.stringContaining('a formula reads numbers'),
            expect.stringContaining('both animated and bound'),
            expect.stringContaining('does not fit the type "number"'),
            expect.stringContaining('does not fit the type "color"'),
        ]));
    });
});

describe('=… — lists, an item by index, % (1.48: a subset of JS)', () => {
    const values = new Map<string, PxVariableValue>([['dragging', true], ['still', false], ['player.pointer', [30, 40]], ['i', 1], ['bg', '#fff']]);
    const read = (name: string) => values.get(name);
    const value = (text: string) => parse(text).evaluate(read);
    const kinds = new Map<string, PxFormulaResultType>([['dragging', PxFormulaResultType.boolean], ['player.pointer', PxFormulaResultType.list],
        ['i', PxFormulaResultType.number], ['bg', PxFormulaResultType.string]]);
    const problems = (text: string) => { const out: Array<PxFormulaProblem> = []; parse(text).resultType(n => kinds.get(n), out); return out.map(p => p.message); };

    it('the four owner examples', () => {
        expect(value('=[10, 10]')).toEqual([10, 10]);
        expect(value('=player.pointer')).toEqual([30, 40]);
        expect(value('=[player.pointer[0] + 10, player.pointer[1] + 10]')).toEqual([40, 50]);
        expect(value('=dragging ? player.pointer : [0, 0]')).toEqual([30, 40]);
        expect(value('=still ? player.pointer : [0, 0]')).toEqual([0, 0]);
    });

    it('an index reads as JS: a whole number in range, else no value', () => {
        expect(value('=player.pointer[i]')).toBe(40);
        expect(value('=[5, 6, 7][2]')).toBe(7);
        expect(value('=player.pointer[2]')).toBeUndefined();
        expect(value('=player.pointer[-1]')).toBeUndefined();
        expect(value('=player.pointer[0.5]')).toBeUndefined();
        expect(value('=i[0]')).toBeUndefined();
        expect(value('=[]')).toEqual([]);
    });

    it('a list holds numbers; the kinds are told without evaluating', () => {
        expect(problems('=[1, bg]')).toEqual(['bg is text — "[]" in a formula reads numbers']);
        expect(problems('=i[0]')).toEqual(['i is a number — "[]" in a formula reads lists of numbers']);
        expect(problems('=player.pointer[dragging]')).toEqual(['dragging is true or false — "[]" in a formula reads numbers']);
        expect(parse('=[1, 2][0] + player.pointer[1]').resultType(n => kinds.get(n))).toBe(PxFormulaResultType.number);
        expect(value('=[1, bg]')).toBeUndefined();
    });

    it('% is JS: the remainder with the sign of the left side; mod() keeps the divisor\'s', () => {
        expect(value('=7 % 3')).toBe(1);
        expect(value('=-1 % 3')).toBe(-1);
        expect(value('=mod(-1, 3)')).toBe(2);
        expect(value('=1 % 0')).toBeUndefined();
        expect(value('=2 + 7 % 3 * 2')).toBe(4);                  // % holds as tightly as * and /
    });

    it('prints lists and indexes, and parses them back', () => {
        for (const text of ['=[a + 1, b[0]]', '=(a ? b : c)[1]', '=[1, 2][i % 2]', '=-a[0]', '=!b[0]']) expect(parse(text).print()).toBe(text);
        expect(renameInFormula('[x[0], x]', 'x', 'p')).toBe('[p[0], p]');
    });
});

describe('one player\'s runtime', () => {

    const runtime = (options?: ConstructorParameters<typeof PxVariablesRuntime>[1]) =>
        new PxVariablesRuntime(card(), options, createDiagnostics({ suppressWarnings: true }, '[test]'));

    it('who wins: the host → the default source → the variant → defaultValue', () => {
        const rt = runtime({ variant: 'foggyDay' });
        expect(rt.api.get('bg')).toBe('green');                   // the variant
        rt.api.set('bg', '#ff0');
        expect(rt.api.get('bg')).toBe('#ff0');                    // the host
        rt.api.reset('bg');
        expect(rt.api.get('bg')).toBe('green');
        expect(rt.api.get('spot')).toEqual([40, 40]);             // before the pointer first moves: the default
        expect(rt.api.get(PxPredefinedVariable.pointer)).toEqual([200, 100]);   // a predefined default: the viewBox centre
        rt.setPredefined(PxPredefinedVariable.pointer, [7, 8]);
        expect(rt.api.get('spot')).toEqual([7, 8]);               // its default source
    });

    it('setVariables sets the named ones in one change; getAll / getKeys list the declared ones', () => {
        const rt = runtime();
        const flush = vi.fn();
        rt.attach(flush);
        rt.api.setVariables({ size: 60, x: 1 });
        expect(flush).toHaveBeenCalled();
        expect(rt.takeChanges().names).toEqual(new Set(['size', 'x']));
        expect(rt.api.getKeys()).toEqual(['bg', 'size', 'x', 'spot', 'count']);
        expect(rt.api.getAll()).toMatchObject({ bg: '#2a7fff', size: 60, x: 1 });
        expect(rt.api.getVariantKeys()).toEqual(['foggyDay', 'big']);
    });

    it('an equal value marks nothing; a variant marks only what it changes', () => {
        const rt = runtime();
        rt.api.set('size', 40);
        expect(rt.takeChanges().names.size).toBe(0);
        rt.api.reset('size');                                     // the host's value would win over the variant
        expect(rt.takeChanges().names.size).toBe(0);
        rt.api.setVariant('big');
        expect(rt.takeChanges().names).toEqual(new Set(['size']));
    });

    it('the pointer moving marks the variables that follow it', () => {
        const rt = runtime();
        rt.setPredefined(PxPredefinedVariable.pointer, [1, 2]);
        expect(rt.takeChanges().names).toEqual(new Set([PxPredefinedVariable.pointer, 'spot']));
    });

    it('a wrong type, an unknown name or variant is ignored with its code', () => {
        const warnings: Array<number> = [];
        const rt = new PxVariablesRuntime(card(), undefined, createDiagnostics({ onWarning: d => warnings.push(d.code) }, '[test]'));
        rt.api.set('size', 'big');
        rt.api.set('nope', 1);
        rt.api.setVariant('winter');
        expect(rt.api.get('size')).toBe(40);
        expect(warnings).toEqual([PxDiagnosticCode.variableTypeMismatch, PxDiagnosticCode.variableUnknown, PxDiagnosticCode.variantUnknown]);
    });

    it('an animated default switching on or off is a structural change', () => {
        const doc = card();
        const vars = doc.animator?.definitions?.variables;
        if (!vars) throw new Error('fixture');
        vars['bg'] = { type: 'color', defaultValue: { keyframes: [{ time: 0, value: '#000' }, { time: 1000, value: '#fff' }] } };
        const rt = new PxVariablesRuntime(doc, undefined, undefined);
        expect(rt.api.get('bg')).toBe('#000');
        rt.api.set('bg', 'red');
        expect(rt.takeChanges().structural).toBe(true);
    });

    it('CSS names: true = the same names; a map with "*"; a leading -- is dropped', () => {
        expect(runtime({ cssVariables: true }).cssPropertyOf('bg')).toBe('--bg');
        const rt = runtime({ cssVariables: { '*': 'card-*', bg: '--brand-primary' } });
        expect(rt.cssPropertyOf('bg')).toBe('--brand-primary');
        expect(rt.cssPropertyOf('size')).toBe('--card-size');
        expect(runtime({ cssVariables: { bg: 'brand' } }).cssPropertyOf('size')).toBeUndefined();
    });

    it('the resolved document is version-migrated and has every value written in', () => {
        const rt = runtime({ variables: { size: 12 } });
        const doc = rt.resolvedDocument(false);
        expect(nodeAtPath(doc, [0])?.['r']).toBe(12);
        expect(prepareDocument(doc, { stage: PxDocStage.checked })).toBeTruthy();
    });

    it('a vector fits 2 (or 3) numbers; a colour is a string', () => {
        expect(variableValueFits('vector', [1, 2])).toBe(true);
        expect(variableValueFits('vector', [1])).toBe(false);
        expect(variableValueFits('color', '#fff')).toBe(true);
        expect(variableValueFits('number', Number.NaN)).toBe(false);
    });
});

describe('the spelling: var(…) (2026-11-24; variable(…) until then)', () => {
    it('name and =… are bindings; CSS\'s own var(--x) is not — it passes through as text', () => {
        expect(isBindingText('=size')).toBe(true);
        expect(isBindingText('=size * 2')).toBe(true);
        expect(isBindingText('var(--brand)')).toBe(false);
        expect(isBindingText(' var( --brand, red)')).toBe(false);
        expect(PxVariableBinding.parse('=x + 1').binding?.print()).toBe('=x + 1');
        // the old spelling is plain text now (no conversion — nothing was published with it)
        expect(isBindingText('variable(size)')).toBe(false);
    });
});

describe('1.48 — text stays text, names unique ignoring case, a formula with no value told once', () => {

    it('textContent is never a formula — a text that starts with = is text', () => {
        const doc = card();
        doc.children = [untyped<PxNode>({ type: 'text', textContent: '=size', fill: '=bg' })];
        expect(collectBindingSites(doc).map(s => s.keyPath.join('.'))).toEqual(['fill']);
    });

    it('two variables whose names differ only in letter case are a finding', () => {
        const doc = card();
        const variables = doc.animator?.definitions?.variables;
        if (!variables) throw new Error('fixture');
        variables['BG'] = { type: 'color', defaultValue: '#000' };
        expect(validateDocument(doc).findings.map(f => f.reason)).toContain('"BG" differs from "bg" only in letter case');
    });

    it('a name that is not a variable name is a finding — a JS keyword, a hyphen', () => {
        const doc = card();
        const variables = doc.animator?.definitions?.variables;
        if (!variables) throw new Error('fixture');
        variables['if'] = { type: 'number', defaultValue: 1 };
        variables['side-gap'] = { type: 'number', defaultValue: 1 };
        expect(validateDocument(doc).findings.filter(f => /is not a variable name/.test(f.reason)).length).toBe(2);
    });

    it('a formula that gives no value while the player runs is told ONCE per place, never per frame', () => {
        const doc = card();
        doc.children = [untyped<PxNode>({ type: 'circle', r: '=size / (count - 3)', cx: '=size / (count - 3)' })];
        const codes: Array<number> = [];
        const rt = new PxVariablesRuntime(doc, undefined, createDiagnostics({ onWarning: d => codes.push(d.code) }, '[test]'));
        for (let frame = 0; frame < 5; frame++) rt.resolvedDocument(false);
        expect(codes.filter(c => c === PxDiagnosticCode.variableNoValue)).toEqual([PxDiagnosticCode.variableNoValue, PxDiagnosticCode.variableNoValue]);
        rt.api.set('count', 4);
        rt.api.set('count', 3);
        rt.resolvedDocument(false);
        expect(codes.filter(c => c === PxDiagnosticCode.variableNoValue).length).toBe(2);   // once for the player's life
    });
});

describe('a keyframe\'s value may be a formula (1.51) — an animated colour follows the palette', () => {
    /** A square whose fill goes from the swatch `brand` to red, on the default timeline and on `press`. */
    const square = (): PxDocument => untyped<PxDocument>({
        type: 'svg', viewBox: '0 0 10 10',
        animator: {
            timelines: [{ outTime: 1000 }, { name: 'press', outTime: 500 }],
            definitions: { variables: { brand: { type: 'color', defaultValue: '#2a7fff' } }, variableVariants: { dark: { brand: '#60a5fa' } } },
        },
        children: [{
            type: 'rect', width: 10, height: 10, fill: '#000000',
            animate: { fill: {
                keyframes: [{ time: 0, value: '=brand' }, { time: 1000, value: '#ff0000' }],
                byTimeline: [{ timeline: 'press', keyframes: [{ time: 0, value: '#ff0000' }, { time: 500, value: '=brand' }] }],
            } },
        }],
    });

    it('found in a keyframe\'s value — on the default timeline and on a track', () => {
        const sites = collectBindingSites(square());
        expect(sites.map(s => s.keyPath.join('.'))).toEqual([
            'animate.fill.keyframes.0.value', 'animate.fill.byTimeline.0.keyframes.1.value',
        ]);
        expect(sites.every(isKeyframeSite)).toBe(true);
    });

    it('written in a copy with the variant\'s colour; the file\'s own keyframe untouched; validates clean', () => {
        const doc = square();
        const rt = new PxVariablesRuntime(doc, { variant: 'dark' }, undefined);
        const resolved = untyped<{ children: Array<{ animate: { fill: { keyframes: Array<{ value: unknown }>; byTimeline: Array<{ keyframes: Array<{ value: unknown }> }> } } }> }>(rt.resolvedDocument(false));
        expect(resolved.children[0].animate.fill.keyframes[0].value).toBe('#60a5fa');
        expect(resolved.children[0].animate.fill.byTimeline[0].keyframes[1].value).toBe('#60a5fa');
        expect(untyped<{ children: Array<{ animate: { fill: { keyframes: Array<{ value: unknown }> } } }> }>(doc).children[0].animate.fill.keyframes[0].value).toBe('=brand');
        expect(validateDocument(doc).errors).toEqual([]);
    });

    it('a change of what it reads is never written straight to the element — the player rebuilds', () => {
        const doc = square();
        const [site] = collectBindingSites(doc);
        const node = nodeAtPath(doc, site.nodePath);
        expect(node && isDirectWriteSite(site, node)).toBe(false);
    });

    it('a keyframe\'s formula may not read what changes on every frame', () => {
        const doc = untyped<PxDocument>({
            type: 'svg', viewBox: '0 0 10 10', animator: { timelines: [{ outTime: 1000 }] },
            children: [{ type: 'rect', width: 10, height: 10, animate: { x: { keyframes: [
                { time: 0, value: '=player.pointer[0]' }, { time: 500, value: '=player.timeline.currentTime' }, { time: 1000, value: '=player.random * 10' },
            ] } } }],
        });
        const errors = validateDocument(doc).errors;
        expect(errors.filter(e => e.includes('changes on every frame'))).toHaveLength(2);
    });
});

describe('1.52 — the page and its variables', () => {

    it('a clock timeline\'s playback speed and a flow\'s delay (1.54) may be a formula: found, written into their places, never written to an element', () => {
        const doc: PxDocument = untyped({
            type: 'svg', viewBox: '0 0 10 10',
            animator: { timelines: [
                { outTime: 1000, playbackSpeed: '=speed' },
                { name: 'trip', type: 'scroll', outTime: 1000, playbackSpeed: '=nope' },
            ], flows: [{ name: 'F', delay: '=random(-1000, 0)', streams: [{ name: 'S', steps: [{ name: 'a' }] }] }], definitions: { variables: { speed: { type: 'number', defaultValue: 2 } } } },
            children: [{ type: 'rect', width: 10, height: 10 }],
        });
        const sites = collectBindingSites(doc).filter(isTimelineSettingSite);
        expect(sites.map(s => s.keyPath.join('.'))).toEqual(['animator.timelines.0.playbackSpeed', 'animator.flows.0.delay']);
        expect(sites.every(site => !isDirectWriteSite(site, doc))).toBe(true);
        const resolved = resolveVariableBindings(doc, sites, { read: name => (name === 'speed' ? 2 : name === PxPredefinedVariable.random ? 0.5 : undefined) });
        expect(resolved.animator?.timelines?.[0]).toMatchObject({ playbackSpeed: 2 });
        expect(typeof resolved.animator?.flows?.[0]?.delay).toBe('number');
        expect(doc.animator?.flows?.[0]?.delay).toBe('=random(-1000, 0)');
        // the clock's formulas validate as their values; a scroll timeline has no speed, formula or not
        expect(validateDocument(doc).errors).toEqual(['root.animator.timelines[1].playbackSpeed: unexpected extra key']);
    });

    it('a timeline\'s formula may not read what changes on every frame', () => {
        const doc = { type: 'svg', viewBox: '0 0 10 10', animator: { timelines: [{ outTime: 1000 }], flows: [{ name: 'Flow1', delay: '=player.pointer[0]', streams: [{ name: 'Stream1', steps: [{ name: 'Timeline1' }] }] }] }, children: [] };
        expect(validateDocument(doc).errors.join('\n')).toMatch(/cannot read "player\.pointer"/);
    });

    it('player.place: a vector, [0, 0] until the player measures', () => {
        expect(PxPredefinedVariable.place).toBe('player.place');
        const rt = new PxVariablesRuntime(untyped({ type: 'svg', viewBox: '0 0 10 10', children: [{ type: 'rect', x: '=player.place[0]', width: 1, height: 1 }] }), undefined, undefined);
        expect(rt.api.get(PxPredefinedVariable.place)).toEqual([0, 0]);
        expect(rt.uses(PxPredefinedVariable.place)).toBe(true);
    });

    it('tellPage: true or "everyFrame" — another word is no value', () => {
        const withTell = (tellPage: unknown) => ({ type: 'svg', viewBox: '0 0 10 10', animator: { definitions: { variables: { lit: { type: 'boolean', defaultValue: false, tellPage } } } }, children: [] });
        expect(validateDocument(withTell(true)).valid).toBe(true);
        expect(validateDocument(withTell('everyFrame')).valid).toBe(true);
        expect(validateDocument(withTell('often')).valid).toBe(false);
        const rt = new PxVariablesRuntime(untyped({ type: 'svg', viewBox: '0 0 10 10', animator: { definitions: { variables: {
            a: { type: 'boolean', defaultValue: false, tellPage: true }, b: { type: 'number', defaultValue: 0, tellPage: 'everyFrame' }, c: { type: 'number', defaultValue: 0 },
        } } }, children: [] }), undefined, undefined);
        expect(rt.toldVariables()).toEqual([{ name: 'a', everyFrame: false }, { name: 'b', everyFrame: true }]);
    });

    it('an animated default at a content time — numbers eased, true-or-false switched halfway, colours blended, on a named track too', () => {
        const linear = { keyframes: [{ time: 0, value: 0 }, { time: 1000, value: 10 }] };
        expect(animatedVariableValueAt(PxVariableType.number, linear, undefined, 250, undefined)).toBeCloseTo(2.5, 9);
        expect(animatedVariableValueAt(PxVariableType.number, linear, undefined, -5, undefined)).toBe(0);
        expect(animatedVariableValueAt(PxVariableType.number, linear, undefined, 5000, undefined)).toBe(10);
        const eased = { keyframes: [{ time: 0, value: 0, easing: [0.42, 0, 1, 1] }, { time: 1000, value: 10 }] };
        expect(animatedVariableValueAt(PxVariableType.number, eased, undefined, 500, undefined)).toBeLessThan(5);
        const flag = { keyframes: [{ time: 0, value: false }, { time: 269, value: false }, { time: 270, value: true }] };
        expect(animatedVariableValueAt(PxVariableType.boolean, flag, undefined, 269, undefined)).toBe(false);
        expect(animatedVariableValueAt(PxVariableType.boolean, flag, undefined, 270, undefined)).toBe(true);
        const colour = { keyframes: [{ time: 0, value: '#000000' }, { time: 100, value: '#ffffff' }] };
        expect(animatedVariableValueAt(PxVariableType.color, colour, undefined, 50, undefined)).toBe('#808080');
        const tracked = { byTimeline: [{ timeline: 'trip', keyframes: [{ time: 0, value: 1 }, { time: 10, value: 3 }] }] };
        expect(animatedVariableValueAt(PxVariableType.number, tracked, 'trip', 5, undefined)).toBe(2);
        expect(animatedVariableValueAt(PxVariableType.number, tracked, undefined, 5, undefined)).toBeUndefined();
        expect(animatedVariableTimelines(tracked)).toEqual(['trip']);
        expect(animatedVariableTimelines(linear)).toEqual([undefined]);
    });

    it('the attribute\'s text, both ways', () => {
        expect(variableValueFromText(PxVariableType.number, ' 12.5 ')).toBe(12.5);
        expect(variableValueFromText(PxVariableType.number, 'twelve')).toBeUndefined();
        expect(variableValueFromText(PxVariableType.boolean, 'true')).toBe(true);
        expect(variableValueFromText(PxVariableType.boolean, 'yes')).toBeUndefined();
        expect(variableValueFromText(PxVariableType.vector, '12, 40')).toEqual([12, 40]);
        expect(variableValueFromText(PxVariableType.vector, '12')).toBeUndefined();
        expect(variableValueFromText(PxVariableType.color, '#6ee7b7')).toBe('#6ee7b7');
        expect(variableValueText(PxVariableType.number, 0.123456)).toBe('0.123');
        expect(variableValueText(PxVariableType.boolean, false)).toBe('false');
        expect(variableValueText(PxVariableType.vector, [12, 40.25])).toBe('12 40.25');
        expect(variableValueText(PxVariableType.numberList, [1, 2, 3])).toBeUndefined();
    });

    it('the page\'s texts: any letter case, read by the declared type; an unknown name or a wrong text is told and skipped', () => {
        const codes: Array<PxDiagnosticCode> = [];
        const diag = createDiagnostics({ onWarning: d => codes.push(d.code) }, '[test]');
        const rt = new PxVariablesRuntime(untyped({ type: 'svg', viewBox: '0 0 10 10', animator: { definitions: { variables: {
            brandColor: { type: 'color', defaultValue: '#000000' }, size: { type: 'number', defaultValue: 1 },
        } } }, children: [] }), undefined, diag);
        rt.applyHostTexts({ brandcolor: '#ff0000', size: 'big', nope: '1' });
        expect(rt.api.get('brandColor')).toBe('#ff0000');
        expect(rt.api.get('size')).toBe(1);
        expect(codes).toEqual([PxDiagnosticCode.variableTypeMismatch, PxDiagnosticCode.variableUnknown]);
    });

    it('an animated default reads at the playhead once the platform reads it — before then its first keyframe', () => {
        const rt = new PxVariablesRuntime(untyped({ type: 'svg', viewBox: '0 0 10 10', animator: { definitions: { variables: {
            lit: { type: 'number', defaultValue: { keyframes: [{ time: 0, value: 0 }, { time: 100, value: 1 }] } },
        } } }, children: [] }), undefined, undefined);
        expect(rt.api.get('lit')).toBe(0);
        expect(rt.animatedTimelinesOf('lit')).toEqual([undefined]);
        rt.setAnimatedReader(name => rt.animatedValueAt(name, undefined, 50));
        expect(rt.api.get('lit')).toBeCloseTo(0.5, 9);
    });
});

// 1.57 (2026-12-30): a text that is one of the definition's `values`
describe('an enum variable', () => {
    const doc = (weather: object, more: object = {}, text = "=weather == 'rain' ? 1 : 0") => untyped<PxDocument>({
        type: 'svg', viewBox: '0 0 10 10',
        animator: { version: '1.57.0', definitions: { variables: { weather: { type: 'enum', values: ['sun', 'rain', 'snow'], defaultValue: 'sun', ...weather } }, ...more } },
        children: [{ type: 'circle', r: 1, opacity: text }],
    });
    const runtime = (document: PxDocument, options?: object): { rt: PxVariablesRuntime; codes: Array<PxDiagnosticCode> } => {
        const codes: Array<PxDiagnosticCode> = [];
        const rt = new PxVariablesRuntime(document, options, createDiagnostics({ onWarning: d => codes.push(d.code) }, '[test]'));
        return { rt, codes };
    };
    const findings = (document: PxDocument): Array<string> => validateDocument(document).findings.map(f => f.path.slice(4).join('.') + ': ' + f.reason);

    it('takes one of its values — from the options, code, the page and the file; any other is told and left', () => {
        const { rt, codes } = runtime(doc({}), { variables: { weather: 'snow' } });
        expect(rt.api.get('weather')).toBe('snow');
        rt.api.set('weather', 'rain');
        expect(rt.api.get('weather')).toBe('rain');
        rt.applyHostTexts({ weather: ' sun ' });
        expect(rt.api.get('weather')).toBe('sun');
        expect(codes).toEqual([]);
        rt.api.set('weather', 'rian');
        rt.applyHostTexts({ weather: 'fog' });
        rt.setFromFile('weather', 'hail');
        rt.api.set('weather', 3);
        expect(rt.api.get('weather')).toBe('sun');
        expect(codes).toEqual([PxDiagnosticCode.variableValueUnknown, PxDiagnosticCode.variableValueUnknown, PxDiagnosticCode.variableValueUnknown, PxDiagnosticCode.variableTypeMismatch]);
    });

    it('a default it does not have reads as its first value; a variant\'s — as the default; both are found', () => {
        const wrongDefault = doc({ defaultValue: 'fog' });
        expect(runtime(wrongDefault).rt.api.get('weather')).toBe('sun');
        expect(findings(wrongDefault)).toEqual(['weather.defaultValue: does not fit the type "enum" — it is one of: sun, rain, snow']);
        const wrongVariant = doc({ defaultValue: 'rain' }, { variableVariants: { north: { weather: 'fog' }, alps: { weather: 'snow' } } });
        expect(runtime(wrongVariant, { variant: 'north' }).rt.api.get('weather')).toBe('rain');
        expect(runtime(wrongVariant, { variant: 'alps' }).rt.api.get('weather')).toBe('snow');
        expect(findings(wrongVariant)).toEqual(['north.weather: does not fit the type "enum" — it is one of: sun, rain, snow']);
    });

    it('its `values`: at least one, each once, and only an enum has them; with none it takes any text', () => {
        expect(findings(doc({}))).toEqual([]);
        expect(findings(doc({ values: undefined }))).toEqual(['weather.values: an enum lists its values — ["sun", "rain"]']);
        expect(findings(doc({ values: ['sun', 'rain', 'sun'] }))).toEqual(['weather.values: "sun" is there twice']);
        expect(findings(doc({ type: 'string' }))).toEqual(['weather.values: only a variable of the type "enum" has values']);
        const { rt, codes } = runtime(doc({ values: undefined }));
        rt.api.set('weather', 'fog');
        expect([rt.api.get('weather'), codes]).toEqual(['fog', []]);
    });

    it('in a formula it is a text; the page is told it as it is', () => {
        expect(formulaResultTypeOf(PxVariableType.enum)).toBe(PxFormulaResultType.string);
        expect(variableValueText(PxVariableType.enum, 'rain')).toBe('rain');
        expect(findings(doc({}, {}, '=weather + 1')).length).toBe(1);
    });
});
