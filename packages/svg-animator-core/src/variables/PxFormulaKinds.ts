// @px-area variables
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

/**
 * The KINDS of value a formula works with — shared by the grammar (`PxFormula.ts`) and the function table
 * (`PxFormulaFunctions.ts`), so neither has to import the other at load. `PxFormula.ts` re-exports all of it.
 */

/** The kind of value a formula gives (2026-11-24) — the four kinds a variable's value has: a number, true-or-false,
 *  text (a colour, an image URL and path data are text too), a list of numbers (a vector, a number list).
 *  @public @advanced */
export const PxFormulaResultType = {
    number: 'number',
    boolean: 'boolean',
    string: 'string',
    list: 'list',
} as const;
export type PxFormulaResultType = typeof PxFormulaResultType[keyof typeof PxFormulaResultType];

/** A variable's value: a number, a string (colour, text, image URL, path data), a boolean, or a number list (vector,
 *  number list). @public */
export type PxVariableValue = number | string | boolean | Array<number>;

/** Reads a variable's current value by name; `undefined` when there is none. @public @advanced */
export type PxVariableReader = (name: string) => PxVariableValue | undefined;

/** Says the kind of a variable's value by name; `undefined` — the name is not known. @public @advanced */
export type PxFormulaTypeReader = (name: string) => PxFormulaResultType | undefined;

/** The kind of a value. @public @advanced */
export function formulaResultTypeOfValue(value: PxVariableValue): PxFormulaResultType {
    if (typeof value === 'number') return PxFormulaResultType.number;
    if (typeof value === 'boolean') return PxFormulaResultType.boolean;
    if (typeof value === 'string') return PxFormulaResultType.string;
    return PxFormulaResultType.list;
}
