// @px-area variables
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

/**
 * FUNCTIONS of `calc(…)` (schema 1.45) — ONE table: the parser (names, argument counts), the kind check, the evaluation,
 * the editor's hints and the format page read it.
 *
 * | Rule | |
 * |---|---|
 * | names and argument order | as CSS where CSS has the function: `clamp(min, value, max)`, `round(value, step)`, `mod`, `random(min, max, step)` |
 * | angles | DEGREES, as `rotate` and `skew` in the file (CSS reads a bare number as radians — the one difference) |
 * | a wrong argument | no value, as a wrong operand of an operator; the kind check names it |
 * | no finite result | no value (`sqrt(-1)`, `log(0)`, `mod(1, 0)`) |
 * | `random()` | one number per PLACE (one value of one element) for the player's life — from `player.random` and the place |
 */

import { interpolateColor, parseColor, toRGBA } from '../util/PxAnimatorUtil';
import { PxFormulaResultType, type PxVariableValue } from './PxFormulaKinds';

/** The functions a formula may call (1.45). @public @advanced */
export const PxFormulaFunctionName = {
    min: 'min',
    max: 'max',
    clamp: 'clamp',
    round: 'round',
    floor: 'floor',
    ceil: 'ceil',
    abs: 'abs',
    sign: 'sign',
    mod: 'mod',
    sqrt: 'sqrt',
    pow: 'pow',
    exp: 'exp',
    log: 'log',
    hypot: 'hypot',
    sin: 'sin',
    cos: 'cos',
    tan: 'tan',
    asin: 'asin',
    acos: 'acos',
    atan: 'atan',
    atan2: 'atan2',
    mix: 'mix',
    map: 'map',
    random: 'random',
} as const;
export type PxFormulaFunctionName = typeof PxFormulaFunctionName[keyof typeof PxFormulaFunctionName];

/** The predefined variable every `random()` starts from — a number 0 – 1 the player picks once when it starts; a page
 *  that gives it a value makes every random value repeat (tests, screenshots). @public @advanced */
export const PX_RANDOM_BASE_VARIABLE = 'player.random' as const;

/** One argument of a function. @public @advanced */
export interface PxFormulaParam {
    readonly name: string;
    /** The kind it reads; `undefined` — a number, a list of numbers or a colour, of one kind with the other such
     *  arguments (`mix`). */
    readonly kind: PxFormulaResultType | undefined;
}

/** One function of the table. @public @advanced */
export interface PxFormulaFunction {
    readonly name: PxFormulaFunctionName;
    readonly params: ReadonlyArray<PxFormulaParam>;
    /** The numbers of arguments it takes; with `repeats`, the first count and any more. */
    readonly counts: ReadonlyArray<number>;
    /** The last argument may repeat (`min(a, b, …)`). */
    readonly repeats?: boolean;
    /** The kind it gives; `undefined` — the kind of its first argument (`mix`). */
    readonly result: PxFormulaResultType | undefined;
    /** What it gives, in a few words. */
    readonly help: string;
    /** A use of it, as written in a formula. */
    readonly example: string;
}

const NUMBER = PxFormulaResultType.number;
const param = (name: string, kind: PxFormulaResultType | undefined = NUMBER): PxFormulaParam => ({ name, kind });
const one = (name: string): ReadonlyArray<PxFormulaParam> => [param(name)];

/** The table (1.45) — see the module comment. @public @advanced */
export const PX_FORMULA_FUNCTIONS: ReadonlyArray<PxFormulaFunction> = [
    { name: PxFormulaFunctionName.min, params: [param('a'), param('b')], counts: [1], repeats: true, result: NUMBER,
        help: 'the smallest', example: 'min(var(size), 100)' },
    { name: PxFormulaFunctionName.max, params: [param('a'), param('b')], counts: [1], repeats: true, result: NUMBER,
        help: 'the largest', example: 'max(var(size), 10)' },
    { name: PxFormulaFunctionName.clamp, params: [param('min'), param('value'), param('max')], counts: [3], result: NUMBER,
        help: 'the value, kept between min and max', example: 'clamp(0, var(progress), 1)' },
    { name: PxFormulaFunctionName.round, params: [param('value'), param('step')], counts: [1, 2], result: NUMBER,
        help: 'the nearest whole number, or the nearest step', example: 'round(var(x), 10)' },
    { name: PxFormulaFunctionName.floor, params: one('value'), counts: [1], result: NUMBER,
        help: 'down to a whole number', example: 'floor(var(player.timeline.currentProgress))' },
    { name: PxFormulaFunctionName.ceil, params: one('value'), counts: [1], result: NUMBER,
        help: 'up to a whole number', example: 'ceil(var(count) / 2)' },
    { name: PxFormulaFunctionName.abs, params: one('value'), counts: [1], result: NUMBER,
        help: 'the value without its sign', example: 'abs(var(speed))' },
    { name: PxFormulaFunctionName.sign, params: one('value'), counts: [1], result: NUMBER,
        help: '−1, 0 or 1', example: 'sign(var(speed))' },
    { name: PxFormulaFunctionName.mod, params: [param('value'), param('divisor')], counts: [2], result: NUMBER,
        help: 'the remainder, with the sign of the divisor — a count that goes round', example: 'mod(var(step), 3)' },
    { name: PxFormulaFunctionName.sqrt, params: one('value'), counts: [1], result: NUMBER,
        help: 'the square root', example: 'sqrt(var(area))' },
    { name: PxFormulaFunctionName.pow, params: [param('base'), param('exponent')], counts: [2], result: NUMBER,
        help: 'the base to the power of the exponent', example: 'pow(var(scale), 2)' },
    { name: PxFormulaFunctionName.exp, params: one('value'), counts: [1], result: NUMBER,
        help: 'e to the power of the value', example: 'exp(var(x))' },
    { name: PxFormulaFunctionName.log, params: [param('value'), param('base')], counts: [1, 2], result: NUMBER,
        help: 'the logarithm — natural, or of a base', example: 'log(var(x), 10)' },
    { name: PxFormulaFunctionName.hypot, params: [param('a'), param('b')], counts: [1], repeats: true, result: NUMBER,
        help: 'the length of a vector: the square root of the sum of the squares', example: 'hypot(var(dx), var(dy))' },
    { name: PxFormulaFunctionName.sin, params: one('angle'), counts: [1], result: NUMBER,
        help: 'the sine of an angle in degrees', example: 'sin(var(player.timeline.iterationProgress) * 360) * 10' },
    { name: PxFormulaFunctionName.cos, params: one('angle'), counts: [1], result: NUMBER,
        help: 'the cosine of an angle in degrees', example: 'cos(var(angle)) * var(radius)' },
    { name: PxFormulaFunctionName.tan, params: one('angle'), counts: [1], result: NUMBER,
        help: 'the tangent of an angle in degrees', example: 'tan(var(angle))' },
    { name: PxFormulaFunctionName.asin, params: one('value'), counts: [1], result: NUMBER,
        help: 'the angle in degrees whose sine it is', example: 'asin(var(x))' },
    { name: PxFormulaFunctionName.acos, params: one('value'), counts: [1], result: NUMBER,
        help: 'the angle in degrees whose cosine it is', example: 'acos(var(x))' },
    { name: PxFormulaFunctionName.atan, params: one('value'), counts: [1], result: NUMBER,
        help: 'the angle in degrees whose tangent it is', example: 'atan(var(slope))' },
    { name: PxFormulaFunctionName.atan2, params: [param('y'), param('x')], counts: [2], result: NUMBER,
        help: 'the angle in degrees of a direction', example: 'atan2(var(player.pointer.y) - 100, var(player.pointer.x) - 100)' },
    { name: PxFormulaFunctionName.mix, params: [param('a', undefined), param('b', undefined), param('amount')], counts: [3], result: undefined,
        help: 'between a and b: 0 gives a, 1 gives b — numbers, lists or colours', example: 'mix(\'#2a7fff\', \'#ef4444\', var(load) / 100)' },
    { name: PxFormulaFunctionName.map, params: [param('value'), param('inMin'), param('inMax'), param('outMin'), param('outMax')], counts: [5], result: NUMBER,
        help: 'the value from one range to another, kept inside it', example: 'map(var(speed), 0, 60, 0.5, 2)' },
    { name: PxFormulaFunctionName.random, params: [param('min'), param('max'), param('step')], counts: [0, 2, 3], result: NUMBER,
        help: 'a number 0 – 1, between min and max, or in steps — one per place', example: 'random(-15, 15)' },
];

/** The function of a name, or `undefined`. @public @advanced */
export function formulaFunctionOf(name: string): PxFormulaFunction | undefined {
    return PX_FORMULA_FUNCTIONS.find(f => f.name === name);
}

/** True when the function takes `count` arguments. @public @advanced */
export function formulaFunctionTakes(fn: PxFormulaFunction, count: number): boolean {
    return fn.repeats ? count >= fn.counts[0] : fn.counts.includes(count);
}

/** The ways it is written: `clamp(min, value, max)` · `round(value)`, `round(value, step)` · `min(a, b, …)`.
 *  @public @advanced */
export function formulaFunctionForms(fn: PxFormulaFunction): Array<string> {
    const names = fn.params.map(p => p.name);
    if (fn.repeats) return [fn.name + '(' + names.join(', ') + ', …)'];
    return fn.counts.map(count => fn.name + '(' + names.slice(0, count).join(', ') + ')');
}

/** The argument at `index` — the last one for an argument that repeats; `undefined` past the end. @public @advanced */
export function formulaFunctionParamAt(fn: PxFormulaFunction, index: number): PxFormulaParam | undefined {
    if (index < fn.params.length) return fn.params[index];
    return fn.repeats ? fn.params[fn.params.length - 1] : undefined;
}

/** What is wrong with the number of arguments, in words; `undefined` — nothing. @internal */
export function formulaFunctionCountProblem(fn: PxFormulaFunction, count: number): string | undefined {
    if (formulaFunctionTakes(fn, count)) return undefined;
    const takes = fn.repeats
        ? fn.counts[0] + ' or more values'
        : fn.counts.length === 1 ? countWords(fn.counts[0])
            : fn.counts.slice(0, -1).join(', ') + ' or ' + fn.counts[fn.counts.length - 1] + ' values';
    return fn.name + '() takes ' + takes + ' — ' + formulaFunctionForms(fn).join(' · ');
}

function countWords(count: number): string {
    return count === 1 ? '1 value' : count + ' values';
}

// ── EVALUATION ─────────────────────────────────────────────────────────────

const DEG = Math.PI / 180;

const isNumber = (v: PxVariableValue | undefined): v is number => typeof v === 'number' && Number.isFinite(v);
const isNumberList = (v: PxVariableValue | undefined): v is Array<number> => Array.isArray(v);

/** A finite number, or `undefined`. */
const finite = (v: number): number | undefined => Number.isFinite(v) ? v : undefined;

/**
 * The value of a call — `undefined` when an argument is of the wrong kind or the result is not a finite number. `random01`
 * gives the call's own random number 0 – 1 (read only by `random`). @internal
 */
export function applyFormulaFunction(name: PxFormulaFunctionName, args: ReadonlyArray<PxVariableValue | undefined>,
    random01: () => number): PxVariableValue | undefined {
    if (name === PxFormulaFunctionName.mix) return mixValues(args[0], args[1], args[2]);
    if (!args.every(isNumber)) return undefined;
    const n: ReadonlyArray<number> = args.filter(isNumber);
    const [a, b, c] = [n[0], n[1], n[2]];
    switch (name) {
        case PxFormulaFunctionName.min: return Math.min(...n);
        case PxFormulaFunctionName.max: return Math.max(...n);
        case PxFormulaFunctionName.clamp: return Math.min(Math.max(b, a), c);
        case PxFormulaFunctionName.round: return n.length === 1 ? Math.round(a) : b > 0 ? finite(Math.round(a / b) * b) : undefined;
        case PxFormulaFunctionName.floor: return Math.floor(a);
        case PxFormulaFunctionName.ceil: return Math.ceil(a);
        case PxFormulaFunctionName.abs: return Math.abs(a);
        case PxFormulaFunctionName.sign: return Math.sign(a);
        case PxFormulaFunctionName.mod: return b === 0 ? undefined : finite(((a % b) + b) % b);
        case PxFormulaFunctionName.sqrt: return finite(Math.sqrt(a));
        case PxFormulaFunctionName.pow: return finite(Math.pow(a, b));
        case PxFormulaFunctionName.exp: return finite(Math.exp(a));
        case PxFormulaFunctionName.log: {
            if (n.length === 1) return finite(Math.log(a));
            return b > 0 && b !== 1 ? finite(Math.log(a) / Math.log(b)) : undefined;
        }
        case PxFormulaFunctionName.hypot: return finite(Math.hypot(...n));
        case PxFormulaFunctionName.sin: return Math.sin(a * DEG);
        case PxFormulaFunctionName.cos: return Math.cos(a * DEG);
        case PxFormulaFunctionName.tan: return finite(Math.tan(a * DEG));
        case PxFormulaFunctionName.asin: return finite(Math.asin(a) / DEG);
        case PxFormulaFunctionName.acos: return finite(Math.acos(a) / DEG);
        case PxFormulaFunctionName.atan: return Math.atan(a) / DEG;
        case PxFormulaFunctionName.atan2: return Math.atan2(a, b) / DEG;
        case PxFormulaFunctionName.map: {
            const [value, inMin, inMax, outMin, outMax] = n;
            if (inMax === inMin) return undefined;
            const t = Math.min(1, Math.max(0, (value - inMin) / (inMax - inMin)));
            return outMin + t * (outMax - outMin);
        }
        case PxFormulaFunctionName.random: {
            const r = random01();
            if (n.length === 0) return r;
            if (b < a) return a;
            if (n.length === 2) return a + r * (b - a);
            if (!(c > 0)) return undefined;
            // min, min + step, … up to max, each as likely
            return a + Math.min(Math.floor(r * (Math.floor((b - a) / c) + 1)), Math.floor((b - a) / c)) * c;
        }
    }
    return undefined;
}

/** `mix(a, b, amount)` — two numbers, two lists of one length, or two colours (`#hex`, `rgb()`, `rgba()`); `amount`
 *  kept between 0 and 1. */
function mixValues(a: PxVariableValue | undefined, b: PxVariableValue | undefined, amount: PxVariableValue | undefined): PxVariableValue | undefined {
    if (!isNumber(amount)) return undefined;
    const t = Math.min(1, Math.max(0, amount));
    if (isNumber(a) && isNumber(b)) return a + (b - a) * t;
    if (isNumberList(a) && isNumberList(b)) {
        if (a.length !== b.length) return undefined;
        return a.map((v, i) => v + (b[i] - v) * t);
    }
    if (typeof a === 'string' && typeof b === 'string') {
        const ca = colorOf(a);
        const cb = colorOf(b);
        if (!ca || !cb) return undefined;
        const mixed = interpolateColor(ca, cb, t);
        return toRGBA(mixed[3] === 1 ? mixed.slice(0, 3) : mixed);
    }
    return undefined;
}

/** A colour as `[r, g, b, a]` (0 – 1); `undefined` for anything but `#hex`, `rgb()`, `rgba()`. */
function colorOf(text: string): Array<number> | undefined {
    const s = text.trim();
    if (!/^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(s) && !/^rgba?\(/.test(s)) return undefined;
    try {
        const c = parseColor(s);
        if (!c || c.some(v => !Number.isFinite(v))) return undefined;
        return c.length === 3 ? [...c, 1] : c;
    } catch {
        return undefined;
    }
}

/**
 * The random number 0 – 1 of one `random()` — the same for the same base, place and call, so a formula read again gives
 * it again. `base` is `player.random`; `place` names the value (an element's attribute); `serial` counts the calls of one
 * formula. @internal
 */
export function randomOfPlace(base: PxVariableValue | undefined, place: string, serial: number): number {
    // FNV-1a over the place and the call, then the base mixed in, then one round of mulberry32
    let h = 2166136261;
    const key = place + '#' + serial;
    for (let i = 0; i < key.length; i++) {
        h ^= key.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    const seed = typeof base === 'number' && Number.isFinite(base) ? Math.floor((base - Math.floor(base)) * 4294967296) : 0;
    let t = (h ^ seed) + 0x6D2B79F5 >>> 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
