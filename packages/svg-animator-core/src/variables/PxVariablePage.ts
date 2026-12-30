// @px-area variables
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

/**
 * A variable and the PAGE (1.52, docs/library/variables.md "The page and its variables"):
 *
 * | What | Here |
 * |---|---|
 * | an animated default's value at the playhead — what `tellPage` tells and `player.variables.get()` answers | {@link animatedVariableValueAt} |
 * | the text of the attribute `data-px-var--<name>`, both ways — the page gives a value, the player tells one | {@link variableValueFromText} · {@link variableValueText} |
 *
 * Pure functions, no DOM: the web player reads the playhead and the attributes, and calls in here.
 */

import { cubicBezier, parseColor } from '../util/PxAnimatorUtil';
import { expandStepEasings, resolveEasing } from '../animation/PxDefinitions';
import { PxVariableType } from '../format/PxAnimatorConstants';
import type { PxDefinitions, PxKeyframe } from '../format/PxAnimatorTypes';
import type { PxVariableValue } from './PxFormulaKinds';

/** The attribute a variable travels in on the animation's element (1.52): `data-px-var--<name>`, the name in lower case
 *  (HTML attribute names have no case). The page writes it to give a value; the player writes it for a `tellPage`
 *  variable. @public */
export const PX_VARIABLE_ATTR_PREFIX = 'data-px-var--';

/** Decimals of a number told in the attribute. */
const TOLD_DECIMALS = 3;

/**
 * An animated default's value at a content time (ms) — its keyframes on `timeline` (a `byTimeline` track; none: the plain
 * keyframes), the easing of each segment applied, a step easing held. Numbers, vectors and number lists blend; a colour
 * blends in RGB; true-or-false and text switch halfway, as the engines switch a value that cannot be blended. Before the
 * first keyframe: its value; after the last: the last one. `loop` is not read. `undefined` without keyframes.
 * @internal
 */
export function animatedVariableValueAt(
    type: PxVariableType,
    animated: Readonly<Record<string, unknown>>,
    timeline: string | undefined,
    contentMs: number,
    defs: PxDefinitions | undefined,
): PxVariableValue | undefined {
    const keyframes = keyframesOn(animated, timeline);
    if (!keyframes.length) return undefined;
    const sorted = expandStepEasings(keyframes, defs);
    const first = sorted[0], last = sorted[sorted.length - 1];
    if (contentMs <= (first.time ?? 0)) return asValue(type, first.value);
    if (contentMs >= (last.time ?? 0)) return asValue(type, last.value);
    for (let i = 0; i < sorted.length - 1; i++) {
        const a = sorted[i], b = sorted[i + 1];
        const at = a.time ?? 0, bt = b.time ?? 0;
        if (contentMs < at || contentMs > bt) continue;
        let p = bt > at ? (contentMs - at) / (bt - at) : 1;
        const easing = resolveEasing(a.easing, defs);
        if (easing) p = cubicBezier(easing)(p);
        return blend(type, a.value, b.value, p);
    }
    return asValue(type, last.value);
}

/** The timelines an animated default moves on: its plain keyframes ride the default timeline (`undefined`), each
 *  `byTimeline` track its own. @internal */
export function animatedVariableTimelines(animated: Readonly<Record<string, unknown>>): Array<string | undefined> {
    const out: Array<string | undefined> = [];
    if (Array.isArray(animated['keyframes']) && animated['keyframes'].length) out.push(undefined);
    const tracks = animated['byTimeline'];
    if (Array.isArray(tracks)) {
        for (const track of tracks) {
            if (isRecord(track) && typeof track['timeline'] === 'string' && Array.isArray(track['keyframes'])) out.push(track['timeline']);
        }
    }
    return out;
}

/**
 * A variable's value from the text of its attribute (`data-px-var--<name>`, 1.52), read by its declared type:
 *
 * | Type | Text |
 * |---|---|
 * | number | a number — `"12.5"` |
 * | boolean | `"true"` or `"false"` |
 * | vector · numberList | numbers, by spaces or commas — `"12 40"` |
 * | color · string · image · path | the text as it is |
 * | enum | one of its values, the spaces round it dropped (1.57) |
 *
 * `undefined` when the text does not fit the type.
 * @public @advanced
 */
export function variableValueFromText(type: PxVariableType, text: string): PxVariableValue | undefined {
    const trimmed = text.trim();
    switch (type) {
        case PxVariableType.number: {
            const n = trimmed === '' ? NaN : Number(trimmed);
            return Number.isFinite(n) ? n : undefined;
        }
        case PxVariableType.boolean:
            return trimmed === 'true' ? true : trimmed === 'false' ? false : undefined;
        case PxVariableType.vector:
        case PxVariableType.numberList: {
            const items = trimmed === '' ? [] : trimmed.split(/[\s,]+/).map(Number);
            if (!items.every(Number.isFinite)) return undefined;
            if (type === PxVariableType.vector && items.length !== 2 && items.length !== 3) return undefined;
            return items;
        }
        case PxVariableType.color:
        case PxVariableType.string:
        case PxVariableType.image:
        case PxVariableType.path:
            return text;
        case PxVariableType.enum:
            return trimmed;
    }
}

/** The text a told variable's attribute shows (1.52): a number with at most three decimals, `true` / `false`, a vector
 *  as `"12 40"`, a colour or a text as it is — `undefined` for the long ones (a number list, a path, an image), which only
 *  the callback and `get()` give. @public @advanced */
export function variableValueText(type: PxVariableType, value: PxVariableValue | undefined): string | undefined {
    if (value === undefined) return undefined;
    switch (type) {
        case PxVariableType.number:
            return typeof value === 'number' ? String(Number(value.toFixed(TOLD_DECIMALS))) : undefined;
        case PxVariableType.boolean:
            return typeof value === 'boolean' ? String(value) : undefined;
        case PxVariableType.vector:
            return Array.isArray(value) ? value.map(n => String(Number(n.toFixed(TOLD_DECIMALS)))).join(' ') : undefined;
        case PxVariableType.color:
        case PxVariableType.string:
        case PxVariableType.enum:
            return typeof value === 'string' ? value : undefined;
        case PxVariableType.numberList:
        case PxVariableType.image:
        case PxVariableType.path:
            return undefined;
    }
}

// ── internals ────────────────────────────────────────────────────────────────────────────────────

function keyframesOn(animated: Readonly<Record<string, unknown>>, timeline: string | undefined): Array<PxKeyframe> {
    let raw: unknown = animated['keyframes'];
    if (timeline !== undefined) {
        const tracks = animated['byTimeline'];
        const track = Array.isArray(tracks) ? tracks.find(t => isRecord(t) && t['timeline'] === timeline) : undefined;
        raw = isRecord(track) ? track['keyframes'] : undefined;
    }
    if (!Array.isArray(raw)) return [];
    return raw.filter((kf): kf is PxKeyframe => isRecord(kf) && typeof kf['time'] === 'number');
}

function blend(type: PxVariableType, a: unknown, b: unknown, p: number): PxVariableValue | undefined {
    switch (type) {
        case PxVariableType.number:
            return typeof a === 'number' && typeof b === 'number' ? a + (b - a) * p : asValue(type, p < 0.5 ? a : b);
        case PxVariableType.vector:
        case PxVariableType.numberList:
            if (isNumbers(a) && isNumbers(b) && a.length === b.length) return a.map((x, i) => x + (b[i] - x) * p);
            return asValue(type, p < 0.5 ? a : b);
        case PxVariableType.color: {
            const ca = parseColor(a), cb = parseColor(b);
            if (!ca || !cb) return asValue(type, p < 0.5 ? a : b);
            const at = (c: Array<number>, i: number): number => (i === 3 ? (c[3] ?? 1) : c[i]);
            return cssColor([0, 1, 2, 3].map(i => at(ca, i) + (at(cb, i) - at(ca, i)) * p));
        }
        case PxVariableType.boolean:
        case PxVariableType.string:
        case PxVariableType.image:
        case PxVariableType.path:
        case PxVariableType.enum:
            return asValue(type, p < 0.5 ? a : b);
    }
}

function asValue(type: PxVariableType, value: unknown): PxVariableValue | undefined {
    switch (type) {
        case PxVariableType.number: return typeof value === 'number' ? value : undefined;
        case PxVariableType.boolean: return typeof value === 'boolean' ? value : undefined;
        case PxVariableType.vector:
        case PxVariableType.numberList: return isNumbers(value) ? value : undefined;
        case PxVariableType.color:
        case PxVariableType.string:
        case PxVariableType.image:
        case PxVariableType.path:
        case PxVariableType.enum: return typeof value === 'string' ? value : undefined;
    }
}

/** `rgba(r, g, b, a)` from 0–1 channels; an opaque colour as `#rrggbb`. */
function cssColor(c: Array<number>): string {
    const byte = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 255);
    const alpha = Math.min(1, Math.max(0, c[3]));
    if (alpha >= 1) return '#' + [c[0], c[1], c[2]].map(v => byte(v).toString(16).padStart(2, '0')).join('');
    return 'rgba(' + byte(c[0]) + ', ' + byte(c[1]) + ', ' + byte(c[2]) + ', ' + Number(alpha.toFixed(TOLD_DECIMALS)) + ')';
}

function isNumbers(value: unknown): value is Array<number> {
    return Array.isArray(value) && value.every(n => typeof n === 'number' && Number.isFinite(n));
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
