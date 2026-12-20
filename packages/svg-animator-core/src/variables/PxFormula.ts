// @px-area variables
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

/**
 * FORMULAS — a static value written as a formula on variables (docs/library/variables.md; 1.48: `=` first, bare names).
 *
 * | Text                                  | Meaning                                    |
 * |---------------------------------------|--------------------------------------------|
 * | `=name`                               | the variable's value, any type             |
 * | `=x + 5`                              | a value computed from variables            |
 * | `=on ? 10 : 20`                       | one of two values, picked by a condition   |
 * | `=[player.pointer[0] + 10, 20]`       | a list of numbers, an item of one by index |
 *
 * A formula is a string whose FIRST character is `=`. The text is PARSED into a tree of operators once and the tree is
 * evaluated — never `eval`, no code is ever run from a file. The language is a SUBSET OF JS (2026-12-18): nothing JS
 * does not have, plus a small library of global functions (`PxFormulaFunctions.ts`, angles in degrees) and `pi`.
 *
 * GRAMMAR, loosest first:
 *
 * | Level        | Written                                              | Reads → gives                                  |
 * |--------------|------------------------------------------------------|------------------------------------------------|
 * | choice       | `a ? b : c`                                          | true-or-false, two values of one kind → that kind |
 * | or           | `a \|\| b`                                            | two true-or-false → true-or-false              |
 * | and          | `a && b`                                             | the same                                       |
 * | equality     | `a == b` · `a != b`                                  | two of one kind (not lists) → true-or-false    |
 * | comparison   | `a < b` · `<=` · `>` · `>=`                          | two numbers → true-or-false                    |
 * | sum          | `a + b` · `a - b`                                    | two numbers → a number                         |
 * | product      | `a * b` · `a / b` · `a % b` (JS: the sign of `a`)    | the same                                       |
 * | unary        | `-a` · `!a`                                          | a number → a number; true-or-false → the opposite |
 * | index        | `a[i]`                                               | a list, a whole number in range → its item     |
 * | a value      | `12.5` · `'text'` · `true` · `false` · `pi` · `name` · `player.pointer` · `[a, b]` · `( … )` |      |
 * | a call       | `min(a, b)` · `clamp(0, x, 1)` · `random()`          | what the function table says (`PxFormulaFunctions.ts`) |
 *
 * An operand of the wrong kind gives NO value (`undefined`) — as an unknown name, a division by zero and an index out
 * of range do. {@link PxFormulaNode.resultType} tells the kind, and what is wrong, without evaluating.
 *
 * | Also here | For |
 * |---|---|
 * | {@link formulaTokens} | the text cut into tokens that never fails — an editor's colours and hints |
 * | a node's `span`, a problem's `span` | where in the text a node stands, and a mistake |
 * | `evaluate(read, place)` | `random()` keeps one number per place |
 * | {@link renameInFormula} | a variable renamed in the text, every other character kept |
 */

import {
    applyFormulaFunction, formulaFunctionCountProblem, formulaFunctionOf, formulaFunctionParamAt, PX_RANDOM_BASE_VARIABLE,
    PxFormulaFunctionName, randomOfPlace, type PxFormulaFunction,
} from './PxFormulaFunctions';
import { formulaResultTypeOfValue, PxFormulaResultType, type PxFormulaTypeReader, type PxVariableReader, type PxVariableValue } from './PxFormulaKinds';

export { formulaResultTypeOfValue, PxFormulaResultType };
export type { PxFormulaTypeReader, PxVariableReader, PxVariableValue };

/** The operators of `=…` that stand between two operands. @public @advanced */
export const PxFormulaOperator = {
    add: '+',
    subtract: '-',
    multiply: '*',
    divide: '/',
    less: '<',
    lessOrEqual: '<=',
    greater: '>',
    greaterOrEqual: '>=',
    equal: '==',
    notEqual: '!=',
    and: '&&',
    or: '||',
    /** JS `%` — the remainder with the sign of the left side (`mod()` takes the divisor's, 1.45). */
    remainder: '%',
} as const;
export type PxFormulaOperator = typeof PxFormulaOperator[keyof typeof PxFormulaOperator];

/** A part of a binding's text — from `start` up to (not including) `end`, counted in the whole binding text
 *  (`calc(` included). @public @advanced */
export interface PxFormulaSpan {
    readonly start: number;
    readonly end: number;
}

/** Something wrong in a formula — its words, and where it is when that is known (1.45). @public @advanced */
export interface PxFormulaProblem {
    readonly message: string;
    readonly span?: PxFormulaSpan;
}

/** One node of a parsed formula. @public @advanced */
export abstract class PxFormulaNode {
    /** Where the parser found it in the binding text; `undefined` for a node made in code or by `rename`. */
    span: PxFormulaSpan | undefined = undefined;
    /** The value, or `undefined` when a name has no value, an operand is of the wrong kind or a division by zero
     *  happens. `place` names where the formula stands — `random()` gives one number per place. */
    abstract evaluate(read: PxVariableReader, place?: string): PxVariableValue | undefined;
    /** The kind of value it gives, told from the kinds of the variables without evaluating; `undefined` — it cannot
     *  be told (an unknown name). Every operand of a wrong kind adds a problem, with the operand's span. */
    abstract resultType(typeOf: PxFormulaTypeReader, problems?: Array<PxFormulaProblem>): PxFormulaResultType | undefined;
    /** The text the node is written as. */
    abstract print(): string;
    /** Every variable name the node reads. */
    abstract collectNames(into: Set<string>): void;
    /** The same node with variable `from` called `to`. */
    abstract rename(from: string, to: string): PxFormulaNode;
}

/** A number written in the formula. @public @advanced */
export class PxFormulaNumber extends PxFormulaNode {
    constructor(readonly value: number) { super(); }
    evaluate(): number { return this.value; }
    resultType(): PxFormulaResultType { return PxFormulaResultType.number; }
    print(): string { return String(this.value); }
    collectNames(): void { /* no names */ }
    rename(): PxFormulaNode { return this; }
}

/** `true` or `false` written in the formula. @public @advanced */
export class PxFormulaBoolean extends PxFormulaNode {
    constructor(readonly value: boolean) { super(); }
    evaluate(): boolean { return this.value; }
    resultType(): PxFormulaResultType { return PxFormulaResultType.boolean; }
    print(): string { return this.value ? TRUE_WORD : FALSE_WORD; }
    collectNames(): void { /* no names */ }
    rename(): PxFormulaNode { return this; }
}

/** Text written in the formula, in single quotes — `'dark'`, `'#fff'`. @public @advanced */
export class PxFormulaText extends PxFormulaNode {
    constructor(readonly value: string) { super(); }
    evaluate(): string { return this.value; }
    resultType(): PxFormulaResultType { return PxFormulaResultType.string; }
    print(): string { return QUOTE + this.value.replace(/[\\']/g, ch => ESCAPE + ch) + QUOTE; }
    collectNames(): void { /* no names */ }
    rename(): PxFormulaNode { return this; }
}

/** A variable's name inside a formula — `size`, `player.pointer`. @public @advanced */
export class PxFormulaVariable extends PxFormulaNode {
    constructor(readonly name: string) { super(); }
    evaluate(read: PxVariableReader): PxVariableValue | undefined {
        const value = read(this.name);
        return typeof value === 'number' && !Number.isFinite(value) ? undefined : value;
    }
    resultType(typeOf: PxFormulaTypeReader): PxFormulaResultType | undefined { return typeOf(this.name); }
    print(): string { return this.name; }
    collectNames(into: Set<string>): void { into.add(this.name); }
    rename(from: string, to: string): PxFormulaNode { return this.name === from ? new PxFormulaVariable(to) : this; }
}

/** A leading minus. @public @advanced */
export class PxFormulaNegate extends PxFormulaNode {
    constructor(readonly operand: PxFormulaNode) { super(); }
    evaluate(read: PxVariableReader, place?: string): number | undefined {
        const value = this.operand.evaluate(read, place);
        return typeof value === 'number' ? -value : undefined;
    }
    resultType(typeOf: PxFormulaTypeReader, problems?: Array<PxFormulaProblem>): PxFormulaResultType {
        expectKind(this.operand, PxFormulaResultType.number, PxFormulaOperator.subtract, typeOf, problems);
        return PxFormulaResultType.number;
    }
    print(): string { return PxFormulaOperator.subtract + printWithin(this.operand, PxFormulaLevel.unary); }
    collectNames(into: Set<string>): void { this.operand.collectNames(into); }
    rename(from: string, to: string): PxFormulaNode { return new PxFormulaNegate(this.operand.rename(from, to)); }
}

/** `!a` — the opposite of a true-or-false. @public @advanced */
export class PxFormulaNot extends PxFormulaNode {
    constructor(readonly operand: PxFormulaNode) { super(); }
    evaluate(read: PxVariableReader, place?: string): boolean | undefined {
        const value = this.operand.evaluate(read, place);
        return typeof value === 'boolean' ? !value : undefined;
    }
    resultType(typeOf: PxFormulaTypeReader, problems?: Array<PxFormulaProblem>): PxFormulaResultType {
        expectKind(this.operand, PxFormulaResultType.boolean, NOT_MARK, typeOf, problems);
        return PxFormulaResultType.boolean;
    }
    print(): string { return NOT_MARK + printWithin(this.operand, PxFormulaLevel.unary); }
    collectNames(into: Set<string>): void { this.operand.collectNames(into); }
    rename(from: string, to: string): PxFormulaNode { return new PxFormulaNot(this.operand.rename(from, to)); }
}

/** Two operands and an operator. @public @advanced */
export class PxFormulaBinary extends PxFormulaNode {
    constructor(readonly operator: PxFormulaOperator, readonly left: PxFormulaNode, readonly right: PxFormulaNode) { super(); }
    evaluate(read: PxVariableReader, place?: string): number | boolean | undefined {
        const operator = this.operator;
        if (operator === PxFormulaOperator.and || operator === PxFormulaOperator.or) {
            // the right side is read only when the left one does not decide
            const a = this.left.evaluate(read, place);
            if (typeof a !== 'boolean') return undefined;
            if (a === (operator === PxFormulaOperator.or)) return a;
            const b = this.right.evaluate(read, place);
            return typeof b === 'boolean' ? b : undefined;
        }
        const a = this.left.evaluate(read, place);
        const b = this.right.evaluate(read, place);
        if (a === undefined || b === undefined) return undefined;
        if (operator === PxFormulaOperator.equal || operator === PxFormulaOperator.notEqual) {
            if (typeof a !== typeof b || typeof a === 'object') return undefined;
            return (a === b) === (operator === PxFormulaOperator.equal);
        }
        if (typeof a !== 'number' || typeof b !== 'number') return undefined;
        switch (operator) {
            case PxFormulaOperator.add: return a + b;
            case PxFormulaOperator.subtract: return a - b;
            case PxFormulaOperator.multiply: return a * b;
            case PxFormulaOperator.divide: return b === 0 ? undefined : a / b;
            case PxFormulaOperator.remainder: return b === 0 ? undefined : a % b;
            case PxFormulaOperator.less: return a < b;
            case PxFormulaOperator.lessOrEqual: return a <= b;
            case PxFormulaOperator.greater: return a > b;
            case PxFormulaOperator.greaterOrEqual: return a >= b;
        }
    }
    resultType(typeOf: PxFormulaTypeReader, problems?: Array<PxFormulaProblem>): PxFormulaResultType {
        switch (levelOfOperator(this.operator)) {
            case PxFormulaLevel.or:
            case PxFormulaLevel.and:
                expectKind(this.left, PxFormulaResultType.boolean, this.operator, typeOf, problems);
                expectKind(this.right, PxFormulaResultType.boolean, this.operator, typeOf, problems);
                return PxFormulaResultType.boolean;
            case PxFormulaLevel.equality: {
                const a = this.left.resultType(typeOf, problems);
                const b = this.right.resultType(typeOf, problems);
                if (a === PxFormulaResultType.list || b === PxFormulaResultType.list) {
                    problems?.push(problemAt('"' + this.operator + '" in a formula does not compare lists', this));
                } else if (a !== undefined && b !== undefined && a !== b) {
                    problems?.push(problemAt(this.left.print() + ' is ' + kindWords(a) + ', ' + this.right.print() + ' is ' + kindWords(b)
                        + ' — "' + this.operator + '" in a formula compares two of one kind', this));
                }
                return PxFormulaResultType.boolean;
            }
            case PxFormulaLevel.comparison:
                expectKind(this.left, PxFormulaResultType.number, this.operator, typeOf, problems);
                expectKind(this.right, PxFormulaResultType.number, this.operator, typeOf, problems);
                return PxFormulaResultType.boolean;
            default:
                expectKind(this.left, PxFormulaResultType.number, this.operator, typeOf, problems);
                expectKind(this.right, PxFormulaResultType.number, this.operator, typeOf, problems);
                return PxFormulaResultType.number;
        }
    }
    print(): string { return this.printOperand(this.left, false) + ' ' + this.operator + ' ' + this.printOperand(this.right, true); }
    collectNames(into: Set<string>): void { this.left.collectNames(into); this.right.collectNames(into); }
    rename(from: string, to: string): PxFormulaNode {
        return new PxFormulaBinary(this.operator, this.left.rename(from, to), this.right.rename(from, to));
    }
    /** Brackets only where the tree needs them: a looser level below; the same level on the right of an operator whose
     *  order matters (`-` `/` `==` `!=`); the same level on either side of a comparison (they do not chain). */
    private printOperand(node: PxFormulaNode, isRight: boolean): string {
        const mine = levelOfOperator(this.operator);
        const theirs = levelOf(node);
        const sameLevelNeeds = mine === PxFormulaLevel.comparison || (isRight && !isOrderFree(this.operator));
        return theirs < mine || (theirs === mine && sameLevelNeeds) ? '(' + node.print() + ')' : node.print();
    }
}

/** `test ? whenTrue : whenFalse` — one of two values (2026-11-24). Only the picked one is evaluated. @public @advanced */
export class PxFormulaChoice extends PxFormulaNode {
    constructor(readonly test: PxFormulaNode, readonly whenTrue: PxFormulaNode, readonly whenFalse: PxFormulaNode) { super(); }
    evaluate(read: PxVariableReader, place?: string): PxVariableValue | undefined {
        const test = this.test.evaluate(read, place);
        if (typeof test !== 'boolean') return undefined;
        return (test ? this.whenTrue : this.whenFalse).evaluate(read, place);
    }
    resultType(typeOf: PxFormulaTypeReader, problems?: Array<PxFormulaProblem>): PxFormulaResultType | undefined {
        expectKind(this.test, PxFormulaResultType.boolean, CHOICE_MARK, typeOf, problems);
        const a = this.whenTrue.resultType(typeOf, problems);
        const b = this.whenFalse.resultType(typeOf, problems);
        if (a !== undefined && b !== undefined && a !== b) {
            problems?.push(problemAt(this.whenTrue.print() + ' is ' + kindWords(a) + ', ' + this.whenFalse.print() + ' is ' + kindWords(b)
                + ' — "' + CHOICE_MARK + ' ' + CHOICE_ELSE_MARK + '" in a formula gives two values of one kind', this));
        }
        return a ?? b;
    }
    print(): string {
        // a choice as the test or as the first value is bracketed; as the last value it reads on by itself
        return printWithin(this.test, PxFormulaLevel.or) + ' ' + CHOICE_MARK + ' ' + printWithin(this.whenTrue, PxFormulaLevel.or)
            + ' ' + CHOICE_ELSE_MARK + ' ' + this.whenFalse.print();
    }
    collectNames(into: Set<string>): void { this.test.collectNames(into); this.whenTrue.collectNames(into); this.whenFalse.collectNames(into); }
    rename(from: string, to: string): PxFormulaNode {
        return new PxFormulaChoice(this.test.rename(from, to), this.whenTrue.rename(from, to), this.whenFalse.rename(from, to));
    }
}

/** A named constant — `pi` (1.45). @public @advanced */
export class PxFormulaConstant extends PxFormulaNode {
    constructor(readonly name: typeof PI_WORD) { super(); }
    evaluate(): number { return Math.PI; }
    resultType(): PxFormulaResultType { return PxFormulaResultType.number; }
    print(): string { return this.name; }
    collectNames(): void { /* no names */ }
    rename(): PxFormulaNode { return this; }
}

/** A list of numbers written in the formula — `[10, 10]`, `[player.pointer[0] + 10, y]` (1.48). @public @advanced */
export class PxFormulaList extends PxFormulaNode {
    constructor(readonly items: ReadonlyArray<PxFormulaNode>) { super(); }
    evaluate(read: PxVariableReader, place?: string): Array<number> | undefined {
        const out: Array<number> = [];
        for (const item of this.items) {
            const value = item.evaluate(read, place);
            if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
            out.push(value);
        }
        return out;
    }
    resultType(typeOf: PxFormulaTypeReader, problems?: Array<PxFormulaProblem>): PxFormulaResultType {
        for (const item of this.items) expectKind(item, PxFormulaResultType.number, LIST_OPEN + LIST_CLOSE, typeOf, problems);
        return PxFormulaResultType.list;
    }
    print(): string { return LIST_OPEN + this.items.map(item => item.print()).join(', ') + LIST_CLOSE; }
    collectNames(into: Set<string>): void { for (const item of this.items) item.collectNames(into); }
    rename(from: string, to: string): PxFormulaNode { return new PxFormulaList(this.items.map(item => item.rename(from, to))); }
}

/** `list[i]` — an item of a list, as JS reads it: a whole number in range, else no value (1.48). @public @advanced */
export class PxFormulaIndex extends PxFormulaNode {
    constructor(readonly target: PxFormulaNode, readonly index: PxFormulaNode) { super(); }
    evaluate(read: PxVariableReader, place?: string): number | undefined {
        const list = this.target.evaluate(read, place);
        const i = this.index.evaluate(read, place);
        if (!Array.isArray(list) || typeof i !== 'number' || !Number.isInteger(i) || i < 0 || i >= list.length) return undefined;
        return list[i];
    }
    resultType(typeOf: PxFormulaTypeReader, problems?: Array<PxFormulaProblem>): PxFormulaResultType {
        expectKind(this.target, PxFormulaResultType.list, LIST_OPEN + LIST_CLOSE, typeOf, problems);
        expectKind(this.index, PxFormulaResultType.number, LIST_OPEN + LIST_CLOSE, typeOf, problems);
        return PxFormulaResultType.number;
    }
    print(): string { return printWithin(this.target, PxFormulaLevel.index) + LIST_OPEN + this.index.print() + LIST_CLOSE; }
    collectNames(into: Set<string>): void { this.target.collectNames(into); this.index.collectNames(into); }
    rename(from: string, to: string): PxFormulaNode { return new PxFormulaIndex(this.target.rename(from, to), this.index.rename(from, to)); }
}

/** A function call — `min(a, b)`, `clamp(0, x, 1)`, `random()` (1.45; the table: `PxFormulaFunctions.ts`).
 *  @public @advanced */
export class PxFormulaCall extends PxFormulaNode {
    constructor(
        readonly fn: PxFormulaFunction,
        readonly args: ReadonlyArray<PxFormulaNode>,
        /** Which `random()` of its binding it is, counted from 0 — two in one formula give two numbers. */
        readonly serial: number = 0,
    ) { super(); }
    evaluate(read: PxVariableReader, place?: string): PxVariableValue | undefined {
        const values = this.args.map(arg => arg.evaluate(read, place));
        return applyFormulaFunction(this.fn.name, values, () => randomOfPlace(read(PX_RANDOM_BASE_VARIABLE), place ?? '', this.serial));
    }
    resultType(typeOf: PxFormulaTypeReader, problems?: Array<PxFormulaProblem>): PxFormulaResultType | undefined {
        const mark = this.fn.name + '()';
        if (this.fn.result === undefined) return this.mixedKind(typeOf, problems);
        this.args.forEach((arg, i) => expectKind(arg, formulaFunctionParamAt(this.fn, i)?.kind ?? PxFormulaResultType.number, mark, typeOf, problems));
        return this.fn.result;
    }
    print(): string { return this.fn.name + '(' + this.args.map(arg => arg.print()).join(', ') + ')'; }
    collectNames(into: Set<string>): void {
        for (const arg of this.args) arg.collectNames(into);
        // a random number starts from the player's base number
        if (this.fn.name === PxFormulaFunctionName.random) into.add(PX_RANDOM_BASE_VARIABLE);
    }
    rename(from: string, to: string): PxFormulaNode {
        return new PxFormulaCall(this.fn, this.args.map(arg => arg.rename(from, to)), this.serial);
    }
    /** `mix(a, b, amount)`: `a` and `b` of one kind — numbers, lists or colours (text); it gives that kind. */
    private mixedKind(typeOf: PxFormulaTypeReader, problems?: Array<PxFormulaProblem>): PxFormulaResultType | undefined {
        const mark = this.fn.name + '()';
        const [a, b, amount] = this.args;
        const ka = a?.resultType(typeOf, problems);
        const kb = b?.resultType(typeOf, problems);
        for (const [node, kind] of [[a, ka], [b, kb]] as const) {
            if (node && kind === PxFormulaResultType.boolean) {
                problems?.push(problemAt(node.print() + ' is ' + kindWords(kind) + ' — "' + mark + '" in a formula mixes numbers, lists or colours', node));
            }
        }
        if (ka !== undefined && kb !== undefined && ka !== kb) {
            problems?.push(problemAt(a.print() + ' is ' + kindWords(ka) + ', ' + b.print() + ' is ' + kindWords(kb)
                + ' — "' + mark + '" in a formula mixes two of one kind', this));
        }
        if (amount) expectKind(amount, PxFormulaResultType.number, mark, typeOf, problems);
        return ka ?? kb;
    }
}

// ── LEVELS, KINDS ────────────────────────────────────────────────────────────────────────────────

/** How tightly a node holds its operands — the looser, the smaller; the parser's levels, in its order. */
const PxFormulaLevel = {
    choice: 0,
    or: 1,
    and: 2,
    equality: 3,
    comparison: 4,
    sum: 5,
    product: 6,
    unary: 7,
    index: 8,
    value: 9,
} as const;
type PxFormulaLevel = typeof PxFormulaLevel[keyof typeof PxFormulaLevel];

function levelOfOperator(operator: PxFormulaOperator): PxFormulaLevel {
    switch (operator) {
        case PxFormulaOperator.or: return PxFormulaLevel.or;
        case PxFormulaOperator.and: return PxFormulaLevel.and;
        case PxFormulaOperator.equal:
        case PxFormulaOperator.notEqual: return PxFormulaLevel.equality;
        case PxFormulaOperator.less:
        case PxFormulaOperator.lessOrEqual:
        case PxFormulaOperator.greater:
        case PxFormulaOperator.greaterOrEqual: return PxFormulaLevel.comparison;
        case PxFormulaOperator.add:
        case PxFormulaOperator.subtract: return PxFormulaLevel.sum;
        case PxFormulaOperator.multiply:
        case PxFormulaOperator.divide:
        case PxFormulaOperator.remainder: return PxFormulaLevel.product;
    }
}

function levelOf(node: PxFormulaNode): PxFormulaLevel {
    if (node instanceof PxFormulaChoice) return PxFormulaLevel.choice;
    if (node instanceof PxFormulaBinary) return levelOfOperator(node.operator);
    if (node instanceof PxFormulaNot || node instanceof PxFormulaNegate) return PxFormulaLevel.unary;
    if (node instanceof PxFormulaIndex) return PxFormulaLevel.index;
    return PxFormulaLevel.value;
}

/** True when `a op (b op c)` is the same as `(a op b) op c` — no brackets needed on the right. */
function isOrderFree(operator: PxFormulaOperator): boolean {
    return operator === PxFormulaOperator.add || operator === PxFormulaOperator.multiply
        || operator === PxFormulaOperator.and || operator === PxFormulaOperator.or;
}

/** The node's text, in brackets when it holds looser than `level`. */
function printWithin(node: PxFormulaNode, level: PxFormulaLevel): string {
    return levelOf(node) < level ? '(' + node.print() + ')' : node.print();
}

/** A kind, in words for a message — "bg is text". */
function kindWords(kind: PxFormulaResultType): string {
    switch (kind) {
        case PxFormulaResultType.number: return 'a number';
        case PxFormulaResultType.boolean: return 'true or false';
        case PxFormulaResultType.string: return 'text';
        case PxFormulaResultType.list: return 'a list of numbers';
    }
}

/** What an operator reads, in words for a message — "reads numbers". */
function readsWords(kind: PxFormulaResultType): string {
    switch (kind) {
        case PxFormulaResultType.number: return 'numbers';
        case PxFormulaResultType.boolean: return 'true or false';
        case PxFormulaResultType.string: return 'text';
        case PxFormulaResultType.list: return 'lists of numbers';
    }
}

/** Notes a problem when `operand` is known to be of another kind than `kind` — the operator `mark` reads `kind`. */
function expectKind(operand: PxFormulaNode, kind: PxFormulaResultType, mark: string, typeOf: PxFormulaTypeReader, problems: Array<PxFormulaProblem> | undefined): void {
    const actual = operand.resultType(typeOf, problems);
    if (actual === undefined || actual === kind) return;
    problems?.push(problemAt(operand.print() + ' is ' + kindWords(actual) + ' — "' + mark + '" in a formula reads ' + readsWords(kind), operand));
}

/** A problem placed where `node` stands, when the parser placed it. */
function problemAt(message: string, node: PxFormulaNode): PxFormulaProblem {
    return node.span ? { message, span: node.span } : { message };
}

// ── PARSING ──────────────────────────────────────────────────────────────────────────────────────

/** The first character of every formula in a file (1.48). @public @advanced */
export const PX_FORMULA_MARK = '=';
const NOT_MARK = '!';
const TRUE_WORD = 'true';
const FALSE_WORD = 'false';
const PI_WORD = 'pi';
/** The words a formula has besides names — values (1.45: `pi`). */
const KEYWORDS: ReadonlySet<string> = new Set([TRUE_WORD, FALSE_WORD, PI_WORD]);
/** The other languages' words a formula refuses, with what to write instead (1.48: the language is a subset of JS). */
const FOREIGN_WORDS: ReadonlyMap<string, string> = new Map([
    ['and', PxFormulaOperator.and], ['or', PxFormulaOperator.or], ['not', NOT_MARK],
]);
/** Never a variable's name: the JS keywords and globals, the formula's own words, the player's prefix (1.48). */
const RESERVED_NAMES: ReadonlySet<string> = new Set([
    'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do', 'else', 'enum', 'export',
    'extends', 'finally', 'for', 'function', 'if', 'import', 'in', 'instanceof', 'new', 'null', 'return', 'super', 'switch',
    'this', 'throw', 'try', 'typeof', 'var', 'void', 'while', 'with', 'yield', 'let', 'static', 'implements', 'interface',
    'package', 'private', 'protected', 'public', 'await', 'async', 'of', 'arguments', 'eval', 'undefined', 'NaN', 'Infinity',
    'calc', 'player', ...KEYWORDS, ...FOREIGN_WORDS.keys(),
]);
const CHOICE_MARK = '?';
const CHOICE_ELSE_MARK = ':';
const LIST_OPEN = '[';
const LIST_CLOSE = ']';
const QUOTE = '\'';
const ESCAPE = '\\';
/** A name's word: an English letter or `_`, then letters, digits, `_` (1.48: stricter than JS — no `$`, no `-`). */
const WORD = '[A-Za-z_][A-Za-z0-9_]*';
/** Any name a formula may read: a word, or the player's words joined with dots (`player.pointer`). */
const NAME_PATTERN = new RegExp('^' + WORD + '(?:\\.' + WORD + ')*$');
const USER_NAME_PATTERN = new RegExp('^' + WORD + '$');
const NUMBER_PATTERN = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;
/** A name being read — dots join words; a dot at the end (a name being typed) belongs to it. */
const NAME_WORD = new RegExp('^' + WORD + '(?:\\.(?:' + WORD + ')?)*');
/** What a word must not be followed by — it would be a part of a longer word. */
const WORD_CHAR = /[A-Za-z0-9_]/;

/** True for a valid name of a declared variable: an English letter or `_`, then letters, digits, `_`; not a JS keyword,
 *  not a formula word or function (1.48). @public */
export function isVariableName(name: string): boolean {
    return USER_NAME_PATTERN.test(name) && !RESERVED_NAMES.has(name) && !formulaFunctionOf(name);
}

/** True for any name a formula may read: a declared one, or a predefined one (`player.pointer`). @public @advanced */
export function isVariableReadName(name: string): boolean {
    return name.includes('.') ? NAME_PATTERN.test(name) : isVariableName(name);
}

/** The key two names clash on — names are unique ignoring case (1.48: an SVG + CSS file lower-cases them). @public @advanced */
export function variableNameKey(name: string): string {
    return name.toLowerCase();
}

/** True when a raw value is written as a formula — a string whose first character is `=` (1.48). It may still fail to
 *  parse. @public */
export function isBindingText(raw: unknown): raw is string {
    return typeof raw === 'string' && raw.startsWith(PX_FORMULA_MARK);
}

/** A parsed formula — see the module comment. @public @advanced */
export class PxVariableBinding {
    private constructor(
        /** The parsed tree. */
        readonly root: PxFormulaNode,
        /** False for a formula that is one name (`=bg`): it passes the variable's value as it is, any type. */
        readonly isFormula: boolean,
        /** Every variable the formula reads. */
        readonly names: ReadonlyArray<string>,
    ) { }

    /** The file's text, normalised: `=x`, `=x + 5`. */
    print(): string {
        return PX_FORMULA_MARK + this.root.print();
    }

    /** The formula without its `=` — what an editor shows. */
    printFormula(): string {
        return this.root.print();
    }

    /** The current value: a lone name gives the variable's value as it is; a formula gives what it computes, or
     *  `undefined` when one of its names has no value, an operand is of the wrong kind, it divides by zero or an index
     *  is out of range. `place` names where the formula stands (an element's attribute) — `random()` gives one number
     *  per place (1.45). */
    evaluate(read: PxVariableReader, place?: string): PxVariableValue | undefined {
        if (!this.isFormula && this.root instanceof PxFormulaVariable) return read(this.root.name);
        return this.root.evaluate(read, place);
    }

    /** The kind of value it gives, told from the kinds of the variables — see {@link PxFormulaNode.resultType}. */
    resultType(typeOf: PxFormulaTypeReader, problems?: Array<PxFormulaProblem>): PxFormulaResultType | undefined {
        return this.root.resultType(typeOf, problems);
    }

    /** The same formula with variable `from` called `to`. */
    rename(from: string, to: string): PxVariableBinding {
        return PxVariableBinding.of(this.root.rename(from, to));
    }

    /** The formula a lone `name` is. */
    static reference(name: string): PxVariableBinding {
        return PxVariableBinding.of(new PxFormulaVariable(name));
    }

    /** Parses a file's text (`=` first); the result says what is wrong when it does not parse — in words (`error`) and
     *  placed in `text` (`problem`). */
    static parse(text: string): PxVariableBindingParseResult {
        return PxVariableBinding.parseFrom(text, true);
    }

    /** Parses a formula WITHOUT its `=` — an editor's text; spans are placed in `formula` (1.48). */
    static parseFormula(formula: string): PxVariableBindingParseResult {
        return PxVariableBinding.parseFrom(formula, false);
    }

    private static parseFrom(text: string, hasMark: boolean): PxVariableBindingParseResult {
        try {
            return { binding: PxVariableBinding.of(new FormulaParser(text).parseWhole(hasMark)) };
        } catch (e) {
            if (e instanceof FormulaParseError) return { error: e.message, problem: { message: e.reason, span: tokenSpanAt(text, e.position) } };
            return { error: e instanceof Error ? e.message : String(e) };
        }
    }

    private static of(root: PxFormulaNode): PxVariableBinding {
        const names = new Set<string>();
        root.collectNames(names);
        return new PxVariableBinding(root, !(root instanceof PxFormulaVariable), [...names]);
    }
}

/** Whether a condition holds now — a formula giving `true` (1.33, `when.condition`); anything else — false, an unknown
 *  name, a text that does not parse — is false. @public @advanced */
export function isConditionTrue(condition: string, read: PxVariableReader): boolean {
    return PxVariableBinding.parse(condition).binding?.evaluate(read) === true;
}

/** `variable.set`'s value as it acts (1.49): a `=formula` worked out with `read` — `place` names this run, so a `random()`
 *  rolls again for a new one — else the value as written; a formula that does not parse or gives nothing — none. @public @advanced */
export function variableSetValueOf(value: PxVariableValue, read: PxVariableReader, place: string): PxVariableValue | undefined {
    if (!isBindingText(value)) return value;
    return PxVariableBinding.parse(value).binding?.evaluate(read, place);
}

/** What {@link PxVariableBinding.parse} returns: the formula, or why the text is not one. @public @advanced */
export interface PxVariableBindingParseResult {
    readonly binding?: PxVariableBinding;
    /** Why it does not parse, with the position and the text (`… at 12 in "=…"`). */
    readonly error?: string;
    /** The same, as data: the reason alone, and the span of the token it stops at. */
    readonly problem?: PxFormulaProblem;
}

/** Renames variable `from` to `to` in a formula's text (with or without its `=`) — only the name's own tokens change,
 *  every other character stays as written (1.48). @public @advanced */
export function renameInFormula(text: string, from: string, to: string): string {
    let out = '';
    let at = 0;
    for (const token of formulaTokens(text)) {
        if (token.kind !== PxFormulaTokenKind.variable || text.slice(token.start, token.end) !== from) continue;
        out += text.slice(at, token.start) + to;
        at = token.end;
    }
    return out + text.slice(at);
}

/** Renames variable `from` to `to` inside a file's value; a value that is not a formula comes back unchanged.
 *  @public @advanced */
export function renameInBinding(text: string, from: string, to: string): string {
    return isBindingText(text) ? renameInFormula(text, from, to) : text;
}

/** A recursive-descent parser over the text — no regular expression decides the structure, so a malformed formula
 *  is a clear error at a position. One method per level of the grammar, loosest first. */
class FormulaParser {
    private pos = 0;
    /** The `random()` calls read so far — each gets its own number (`PxFormulaCall.serial`). */
    private randomCount = 0;

    constructor(private readonly text: string) { }

    /** `node`, placed from `start` to where the parser stands now. */
    private placed<T extends PxFormulaNode>(node: T, start: number): T {
        node.span = { start, end: this.pos };
        return node;
    }

    /** Where the next token starts. */
    private here(): number {
        this.skipSpaces();
        return this.pos;
    }

    /** All of it — `=` first when `hasMark` (a file's value), then one formula. */
    parseWhole(hasMark: boolean): PxFormulaNode {
        if (hasMark) {
            if (!this.text.startsWith(PX_FORMULA_MARK)) throw this.error('a formula starts with "' + PX_FORMULA_MARK + '"');
            this.pos = PX_FORMULA_MARK.length;
        }
        this.skipSpaces();
        if (this.pos >= this.text.length) throw this.error('the formula is empty');
        const root = this.parseChoice();
        this.expectEnd();
        return root;
    }

    /** `a ? b : c` — the last value may be a choice again (`a ? 1 : b ? 2 : 3`). */
    private parseChoice(): PxFormulaNode {
        const start = this.here();
        const test = this.parseOr();
        this.skipSpaces();
        if (this.peek() !== CHOICE_MARK) return test;
        this.pos++;
        const whenTrue = this.parseChoice();
        this.expect(CHOICE_ELSE_MARK);
        return this.placed(new PxFormulaChoice(test, whenTrue, this.parseChoice()), start);
    }

    private parseOr(): PxFormulaNode {
        const start = this.here();
        let node = this.parseAnd();
        while (this.readMark(PxFormulaOperator.or)) node = this.placed(new PxFormulaBinary(PxFormulaOperator.or, node, this.parseAnd()), start);
        return node;
    }

    private parseAnd(): PxFormulaNode {
        const start = this.here();
        let node = this.parseEquality();
        while (this.readMark(PxFormulaOperator.and)) node = this.placed(new PxFormulaBinary(PxFormulaOperator.and, node, this.parseEquality()), start);
        return node;
    }

    private parseEquality(): PxFormulaNode {
        const start = this.here();
        let node = this.parseComparison();
        for (;;) {
            if (this.startsWithTriple()) throw this.error(this.hint() ?? 'unexpected "="');
            const operator = this.readMark(PxFormulaOperator.equal) ?? this.readMark(PxFormulaOperator.notEqual);
            if (operator === undefined) return node;
            node = this.placed(new PxFormulaBinary(operator, node, this.parseComparison()), start);
        }
    }

    /** One comparison — they do not chain (`a < b < c` is not written). */
    private parseComparison(): PxFormulaNode {
        const start = this.here();
        const node = this.parseSum();
        // the two-letter marks first, so `<=` is not read as `<`
        const operator = this.readMark(PxFormulaOperator.lessOrEqual) ?? this.readMark(PxFormulaOperator.greaterOrEqual)
            ?? this.readMark(PxFormulaOperator.less) ?? this.readMark(PxFormulaOperator.greater);
        return operator === undefined ? node : this.placed(new PxFormulaBinary(operator, node, this.parseSum()), start);
    }

    private parseSum(): PxFormulaNode {
        const start = this.here();
        let node = this.parseProduct();
        for (;;) {
            const operator = this.readMark(PxFormulaOperator.add) ?? this.readMark(PxFormulaOperator.subtract);
            if (operator === undefined) return node;
            node = this.placed(new PxFormulaBinary(operator, node, this.parseProduct()), start);
        }
    }

    private parseProduct(): PxFormulaNode {
        const start = this.here();
        let node = this.parseUnary();
        for (;;) {
            const operator = this.readMark(PxFormulaOperator.multiply) ?? this.readMark(PxFormulaOperator.divide)
                ?? this.readMark(PxFormulaOperator.remainder);
            if (operator === undefined) return node;
            node = this.placed(new PxFormulaBinary(operator, node, this.parseUnary()), start);
        }
    }

    /** `-a`, `!a` — as JS, tighter than any operator between two operands (`!a == b` is `(!a) == b`). */
    private parseUnary(): PxFormulaNode {
        const start = this.here();
        if (this.peek() === PxFormulaOperator.subtract) {
            this.pos++;
            return this.placed(new PxFormulaNegate(this.parseUnary()), start);
        }
        if (this.peek() === NOT_MARK && this.text[this.pos + 1] !== '=') {
            this.pos++;
            return this.placed(new PxFormulaNot(this.parseUnary()), start);
        }
        return this.parseIndex();
    }

    /** A value, then any number of `[i]`. */
    private parseIndex(): PxFormulaNode {
        const start = this.here();
        let node = this.parseValue();
        for (;;) {
            this.skipSpaces();
            if (this.peek() !== LIST_OPEN) return node;
            this.pos++;
            const index = this.parseChoice();
            this.expect(LIST_CLOSE);
            node = this.placed(new PxFormulaIndex(node, index), start);
        }
    }

    private parseValue(): PxFormulaNode {
        const start = this.here();
        if (this.peek() === '(') {
            this.pos++;
            const node = this.parseChoice();
            this.expect(')');
            return node;
        }
        if (this.peek() === LIST_OPEN) return this.parseList(start);
        const number = NUMBER_PATTERN.exec(this.text.slice(this.pos));
        if (number) {
            this.pos += number[0].length;
            return this.placed(new PxFormulaNumber(Number(number[0])), start);
        }
        if (this.peek() === QUOTE) return this.placed(this.parseText(), start);
        if (this.readKeyword(TRUE_WORD)) return this.placed(new PxFormulaBoolean(true), start);
        if (this.readKeyword(FALSE_WORD)) return this.placed(new PxFormulaBoolean(false), start);
        if (this.readKeyword(PI_WORD)) return this.placed(new PxFormulaConstant(PI_WORD), start);
        const fn = this.readFunction();
        if (fn) return this.parseCall(fn, start);
        return this.placed(this.parseName(), start);
    }

    /** `[a, b, …]` — numbers, one level (1.48). */
    private parseList(start: number): PxFormulaList {
        this.pos++;
        const items: Array<PxFormulaNode> = [];
        this.skipSpaces();
        if (this.peek() !== LIST_CLOSE) {
            for (;;) {
                items.push(this.parseChoice());
                this.skipSpaces();
                if (this.peek() !== ',') break;
                this.pos++;
            }
        }
        this.expect(LIST_CLOSE);
        return this.placed(new PxFormulaList(items), start);
    }

    /** A function's name with its bracket after it — `undefined` for anything else; an unknown name before a bracket
     *  is a mistake. */
    private readFunction(): PxFormulaFunction | undefined {
        const word = new RegExp('^' + WORD).exec(this.text.slice(this.pos))?.[0];
        if (word === undefined) return undefined;
        const after = this.text.slice(this.pos + word.length).trimStart();
        if (!after.startsWith('(')) return undefined;
        const fn = formulaFunctionOf(word);
        if (!fn) {
            if (word === 'calc') throw this.error('write the formula without "calc( )" — "=" is enough');
            if (word === 'var') throw this.error('write the name without "var( )"');
            throw this.error('a function expected — "' + word + '" is not one');
        }
        this.pos += word.length;
        return fn;
    }

    /** `name(a, b, …)` — its arguments, as many as the function takes. */
    private parseCall(fn: PxFormulaFunction, start: number): PxFormulaCall {
        this.expect('(');
        const args: Array<PxFormulaNode> = [];
        this.skipSpaces();
        if (this.peek() !== ')') {
            for (;;) {
                args.push(this.parseChoice());
                this.skipSpaces();
                if (this.peek() !== ',') break;
                this.pos++;
            }
        }
        this.expect(')');
        const countProblem = formulaFunctionCountProblem(fn, args.length);
        if (countProblem) throw this.errorAt(start, countProblem);
        const serial = fn.name === PxFormulaFunctionName.random ? this.randomCount++ : 0;
        return this.placed(new PxFormulaCall(fn, args, serial), start);
    }

    /** `'text'` — a quote or a backslash inside is written after a backslash. */
    private parseText(): PxFormulaText {
        this.pos++;
        let value = '';
        for (;;) {
            const ch = this.peek();
            if (ch === undefined) throw this.error('"' + QUOTE + '" expected — the text is not closed');
            this.pos++;
            if (ch === QUOTE) return new PxFormulaText(value);
            if (ch === ESCAPE) {
                const next = this.peek();
                if (next === undefined) throw this.error('"' + QUOTE + '" expected — the text is not closed');
                this.pos++;
                value += next;
            } else value += ch;
        }
    }

    /** A variable's name — `size`, `player.pointer` (1.48: bare). */
    private parseName(): PxFormulaVariable {
        this.skipSpaces();
        const name = NAME_WORD.exec(this.text.slice(this.pos))?.[0];
        if (name === undefined) throw this.error(this.hint() ?? 'a number, a name, a function, a list, text in quotes, true or false expected');
        const foreign = FOREIGN_WORDS.get(name);
        if (foreign !== undefined) throw this.error('write "' + foreign + '", not "' + name + '"');
        if (formulaFunctionOf(name)) throw this.error('"' + name + '" is a function — write ' + name + '( )');
        if (!isVariableReadName(name)) throw this.error('"' + name + '" is not a variable name');
        this.pos += name.length;
        return new PxFormulaVariable(name);
    }

    /** A word value (`true`, `pi`) — a whole word, not the start of a longer one. */
    private readKeyword(word: string): boolean {
        this.skipSpaces();
        if (!this.text.startsWith(word, this.pos)) return false;
        const after = this.text[this.pos + word.length];
        if (after !== undefined && (WORD_CHAR.test(after) || after === '.')) return false;
        this.pos += word.length;
        return true;
    }

    /** An operator written with marks (`+`, `<=`, `==`, `&&`): itself when it stands here, else `undefined`. A `<` or
     *  `>` is not read where `<=` / `>=` stands. */
    private readMark<T extends PxFormulaOperator>(mark: T): T | undefined {
        this.skipSpaces();
        if (!this.text.startsWith(mark, this.pos)) return undefined;
        if (mark.length === 1 && (mark === PxFormulaOperator.less || mark === PxFormulaOperator.greater) && this.text[this.pos + 1] === '=') return undefined;
        this.pos += mark.length;
        return mark;
    }

    /** `===` or `!==` stands here — JS's habit, written `==` / `!=` in a formula. */
    private startsWithTriple(): boolean {
        this.skipSpaces();
        const rest = this.text.slice(this.pos);
        return rest.startsWith('===') || rest.startsWith('!==');
    }

    private expect(ch: string): void {
        this.skipSpaces();
        if (this.peek() !== ch) throw this.error(this.hint() ?? '"' + ch + '" expected');
        this.pos++;
    }

    private expectEnd(): void {
        this.skipSpaces();
        if (this.pos < this.text.length) throw this.error(this.hint() ?? 'unexpected "' + this.text.slice(this.pos) + '"');
    }

    /** What to write instead, when the text goes on with another language's habit. */
    private hint(): string | undefined {
        const rest = this.text.slice(this.pos);
        if (rest.startsWith('===')) return 'write "' + PxFormulaOperator.equal + '", not "==="';
        if (rest.startsWith('!==')) return 'write "' + PxFormulaOperator.notEqual + '", not "!=="';
        if (rest.startsWith('=') && !rest.startsWith(PxFormulaOperator.equal)) return 'write "' + PxFormulaOperator.equal + '" to compare, not "="';
        if (rest.startsWith('&') && !rest.startsWith(PxFormulaOperator.and)) return 'write "' + PxFormulaOperator.and + '", not "&"';
        if (rest.startsWith('|') && !rest.startsWith(PxFormulaOperator.or)) return 'write "' + PxFormulaOperator.or + '", not "|"';
        const word = new RegExp('^' + WORD).exec(rest)?.[0];
        const foreign = word !== undefined ? FOREIGN_WORDS.get(word) : undefined;
        if (foreign !== undefined) return 'write "' + foreign + '", not "' + word + '"';
        if (rest.startsWith('"')) return 'text is written in single quotes';
        return undefined;
    }

    private peek(): string | undefined {
        return this.text[this.pos];
    }

    private skipSpaces(): void {
        while (this.pos < this.text.length && /\s/.test(this.text[this.pos])) this.pos++;
    }

    private error(reason: string): FormulaParseError {
        return this.errorAt(this.pos, reason);
    }

    private errorAt(position: number, reason: string): FormulaParseError {
        return new FormulaParseError(reason, position, this.text);
    }
}

/** A formula that does not parse: the reason, and where. */
class FormulaParseError extends Error {
    constructor(readonly reason: string, readonly position: number, text: string) {
        super(reason + ' at ' + position + ' in "' + text + '"');
    }
}

// ── TOKENS ──────────────────────────────────────────────────────────────────

/** What a piece of formula text is — for an editor's colours and hints (1.45). @public @advanced */
export const PxFormulaTokenKind = {
    number: 'number',
    /** `'text in quotes'` — to its closing quote, or to the end when it is not closed. */
    quoted: 'quoted',
    /** `true` · `false` · `pi` */
    keyword: 'keyword',
    /** A known function's name before its bracket. */
    function: 'function',
    /** A variable's name — `size`, `player.pointer` (1.48: bare; a dot at the end while it is typed). */
    variable: 'variable',
    /** `= + - * / % == != < <= > >= && || ! ? :` */
    operator: 'operator',
    /** `(` `)` `[` `]` */
    bracket: 'bracket',
    comma: 'comma',
    space: 'space',
    /** A word that is no name — a reserved word (`if`, `and`), an unknown function. */
    word: 'word',
    /** A character no formula has (`&`, `"`, `$` …). */
    unknown: 'unknown',
} as const;
export type PxFormulaTokenKind = typeof PxFormulaTokenKind[keyof typeof PxFormulaTokenKind];

/** One token: its kind and where it stands — from `start` up to (not including) `end`. @public @advanced */
export interface PxFormulaToken {
    readonly kind: PxFormulaTokenKind;
    readonly start: number;
    readonly end: number;
}

/** The operators written with marks — the two-letter ones first. */
const MARKS: ReadonlyArray<string> = [
    PxFormulaOperator.equal, PxFormulaOperator.notEqual, PxFormulaOperator.lessOrEqual, PxFormulaOperator.greaterOrEqual,
    PxFormulaOperator.and, PxFormulaOperator.or,
    PxFormulaOperator.less, PxFormulaOperator.greater, PxFormulaOperator.add, PxFormulaOperator.subtract,
    PxFormulaOperator.multiply, PxFormulaOperator.divide, PxFormulaOperator.remainder, NOT_MARK, PX_FORMULA_MARK,
    CHOICE_MARK, CHOICE_ELSE_MARK,
];

/**
 * The text cut into tokens (1.45) — it never fails: a text that does not parse still gets every piece a kind, so an
 * editor can colour it and know what stands before the cursor. Spaces are tokens too; the tokens cover the whole text.
 * With or without the leading `=` (an operator token).
 * @public @advanced
 */
export function formulaTokens(text: string): Array<PxFormulaToken> {
    const out: Array<PxFormulaToken> = [];
    const push = (kind: PxFormulaTokenKind, start: number, end: number): void => { if (end > start) out.push({ kind, start, end }); };
    const spacesFrom = (i: number): number => { while (i < text.length && /\s/.test(text[i])) i++; return i; };
    let i = 0;
    while (i < text.length) {
        const ch = text[i];
        if (/\s/.test(ch)) {
            const end = spacesFrom(i);
            push(PxFormulaTokenKind.space, i, end);
            i = end;
            continue;
        }
        const number = /[0-9.]/.test(ch) ? NUMBER_PATTERN.exec(text.slice(i)) : null;
        if (number) {
            push(PxFormulaTokenKind.number, i, i + number[0].length);
            i += number[0].length;
            continue;
        }
        if (ch === QUOTE) {
            let j = i + 1;
            while (j < text.length && text[j] !== QUOTE) j += text[j] === ESCAPE ? 2 : 1;
            const end = Math.min(text.length, j + 1);
            push(PxFormulaTokenKind.quoted, i, end);
            i = end;
            continue;
        }
        const word = NAME_WORD.exec(text.slice(i))?.[0];
        if (word !== undefined) {
            const end = i + word.length;
            const isCall = text[spacesFrom(end)] === '(';
            push(tokenKindOfWord(word, isCall), i, end);
            i = end;
            continue;
        }
        const mark = MARKS.find(m => text.startsWith(m, i));
        if (mark !== undefined) {
            push(PxFormulaTokenKind.operator, i, i + mark.length);
            i += mark.length;
            continue;
        }
        const isBracket = ch === '(' || ch === ')' || ch === LIST_OPEN || ch === LIST_CLOSE;
        push(isBracket ? PxFormulaTokenKind.bracket : ch === ',' ? PxFormulaTokenKind.comma : PxFormulaTokenKind.unknown, i, i + 1);
        i++;
    }
    return out;
}

/** A word's token kind: a function before its bracket, a value word, a name — or a word no formula reads. */
function tokenKindOfWord(word: string, isCall: boolean): PxFormulaTokenKind {
    if (isCall) return formulaFunctionOf(word) ? PxFormulaTokenKind.function : PxFormulaTokenKind.word;
    if (KEYWORDS.has(word)) return PxFormulaTokenKind.keyword;
    if (RESERVED_NAMES.has(word) || formulaFunctionOf(word)) return PxFormulaTokenKind.word;
    return PxFormulaTokenKind.variable;
}

/** True when a file's value calls a function or reads `pi` (1.45) — what a 1.44 player cannot read. @internal */
export function bindingUsesFunctions(text: string): boolean {
    return formulaTokens(text).some(t => {
        const word = text.slice(t.start, t.end);
        return t.kind === PxFormulaTokenKind.function || (t.kind === PxFormulaTokenKind.keyword && word === PI_WORD);
    });
}

/** The span of the token at `position` (the next one when spaces stand there); an empty span at the end. */
function tokenSpanAt(text: string, position: number): PxFormulaSpan {
    const token = formulaTokens(text).find(t => t.kind !== PxFormulaTokenKind.space && t.end > position);
    return token ? { start: Math.max(position, token.start), end: token.end } : { start: text.length, end: text.length };
}
