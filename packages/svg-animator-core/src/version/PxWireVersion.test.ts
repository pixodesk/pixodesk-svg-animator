/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// The PLAYER's half of the version scheme: read the stamp, compare it, convert forward, and say
// something useful when the gap cannot be closed. The editor extends this — it never re-implements it.

import { assert, describe, expect, it } from 'vitest';
import { PX_WIRE_SCHEMA_VERSION } from './PxSchemaVersion';
import { PxSchemaChangeCode, schemaChangeRef } from './PxSchemaChangeCode';
import {
    applyWireSteps, flipShowOneChildCount, applyWireStepsDown, PX_WIRE_BASELINE_VERSION, downgradeWireDocument, compareWireVersion, convertWireDocument, formatWireVersion,
    parseWireVersion, PX_WIRE_STEPS, PX_WIRE_VERSION, readWireVersion, wireVersionAdvice,
    PxWireStepKind, PxWireVersionRelation, type PxWireVersionStep, upFlowWords, upActionsList, downActionsList, downFlowEnds, downShowIn,
    upActionsAndFlowsShape, upStepSegments, upFlowStreams, upTimelineFirstFlows, upTimelineLeftOut, downTimelineLeftOut, upLeavingAndStopping, downLocalValue,
    upOnlyTimeline, downOnlyTimeline, downStepEasing, downShowOneChildKeyframes,
} from './PxWireVersion';
import { isRecord, PxValidationFindingKind } from '../schema/PxSchema';
import { validateDocument } from '../format/PxAnimatorTypes';

const doc = (version?: string) => ({
    type: 'svg',
    animator: { timeline: { duration: 1000 }, ...(version === undefined ? {} : { version }) },
    children: [{ type: 'rect', width: 10, height: 10 }],
});

/** A document's raw `animator` record — throws when there is none (a failed expectation). */
function rawAnimator(doc: unknown): Record<string, unknown> {
    if (!isRecord(doc) || !isRecord(doc.animator)) throw new Error('no animator');
    return doc.animator;
}

/** A document's raw `animator.timeline` record — what the self-test steps rename keys in. */
function rawTimeline(doc: unknown): Record<string, unknown> {
    const animator = rawAnimator(doc);
    if (!isRecord(animator.timeline)) throw new Error('no animator.timeline');
    return animator.timeline;
}

/** The chain up to 1.53 — what these cases are about; 1.54 then drops what it has no word for (its own case, at the end). */
const to153 = (doc: unknown) => applyWireSteps(doc, { steps: PX_WIRE_STEPS.slice(0, PX_WIRE_STEPS.findIndex(s => s.to === '1.53') + 1), target: { a: 1, b: 53, c: 0 }, readerReadsEditorPart: false });

describe('wire version — parsing and comparison', () => {

    it('parses `a.b.c`, defaults a missing `c`, and refuses nonsense', () => {
        expect(parseWireVersion('1.1.1')).toEqual({ a: 1, b: 1, c: 1 });
        expect(parseWireVersion('1.2')).toEqual({ a: 1, b: 2, c: 0 });
        expect(parseWireVersion('2.10.3')).toEqual({ a: 2, b: 10, c: 3 });
        for (const bad of ['', 'x', '1', '1.1.1.1', 'v1.1', undefined, null, 3]) {
            expect(parseWireVersion(bad)).toBeUndefined();
        }
    });

    it('compares numerically, not lexically — 1.10 is NEWER than 1.9', () => {
        const nine = parseWireVersion('1.9');
        const ten = parseWireVersion('1.10');
        assert(nine && ten, 'both versions parse');
        expect(compareWireVersion(ten, nine, false)).toBe(PxWireVersionRelation.newer);
        expect(compareWireVersion(nine, ten, false)).toBe(PxWireVersionRelation.older);
    });

    it('the PLAYER is blind to `c`; the editor is not', () => {
        const mine = { a: 1, b: 1, c: 1 };
        const editorOnlyBump = { a: 1, b: 1, c: 7 };
        expect(compareWireVersion(editorOnlyBump, mine, false)).toBe(PxWireVersionRelation.same);
        expect(compareWireVersion(editorOnlyBump, mine, true)).toBe(PxWireVersionRelation.newer);
    });

    it('reads the stamp from either carrier address', () => {
        // JSON lifts `animator` to the top level; a pre-rendered SVG carries it under `meta`.
        const v = { a: 1, b: 4, c: 2 };
        expect(readWireVersion({ animator: { version: '1.4.2' } })).toEqual(v);
        expect(readWireVersion({ meta: { animator: { version: '1.4.2' } } })).toEqual(v);
        expect(readWireVersion({ animator: {} })).toBeUndefined();
        expect(readWireVersion({})).toBeUndefined();
    });

    it("the player's own version is its declared schema version", () => {
        expect(`${PX_WIRE_VERSION.a}.${PX_WIRE_VERSION.b}`).toBe(PX_WIRE_SCHEMA_VERSION);
    });
});


describe('convertWireDocument — the playerFixer half', () => {

    it('leaves an UNSTAMPED document exactly as it is — nothing is assumed', () => {
        const d = doc();
        const r = convertWireDocument(d);
        expect(r.relation).toBe(PxWireVersionRelation.unstamped);
        expect(r.applied).toEqual([]);
        expect(r.advice).toBeUndefined();
        expect(r.doc).toBe(d);
    });

    it('leaves a same-version document alone and says nothing', () => {
        const r = convertWireDocument(doc(`${PX_WIRE_SCHEMA_VERSION}.1`));
        expect(r.relation).toBe(PxWireVersionRelation.same);
        expect(r.applied).toEqual([]);
        expect(r.advice).toBeUndefined();
    });

    it('a NEWER file is still returned, with advice naming the remedy — never refused', () => {
        // one revision past whatever the source declares today
        const [a, b] = PX_WIRE_SCHEMA_VERSION.split('.').map(Number);
        const r = convertWireDocument(doc(a + '.' + (b + 1) + '.0'));
        expect(r.relation).toBe(PxWireVersionRelation.newer);
        expect(r.advice).toContain('Update the player');
        expect(r.doc).toBeDefined();          // the document survives; the player renders what it can
    });

    it('another GENERATION is returned too, naming both remedies', () => {
        const r = convertWireDocument(doc('2.0.0'));
        expect(r.relation).toBe(PxWireVersionRelation.otherGeneration);
        expect(r.advice).toContain('no conversion bridges');
        expect(r.doc).toBeDefined();
    });

    it('never throws on rubbish input', () => {
        for (const bad of [undefined, null, 42, 'x', [], {}]) {
            expect(() => convertWireDocument(bad)).not.toThrow();
        }
    });
});


describe('the step table', () => {

    it('runs unbroken from the baseline to this player version', () => {
        const chain = [PX_WIRE_BASELINE_VERSION, ...PX_WIRE_STEPS.map(s => s.to)];
        PX_WIRE_STEPS.forEach((step, i) => expect(step.from).toBe(chain[i]));
        expect(playerPart(chain[chain.length - 1])).toBe(PX_WIRE_SCHEMA_VERSION);
    });

    it('every step carries a converter or is DECLARED additive, and moves strictly forward', () => {
        for (const step of PX_WIRE_STEPS) {
            if (step.kind === PxWireStepKind.converted) expect(step.up).toBeTypeOf('function');
            else expect(step.up).toBeUndefined();
            const from = parseWireVersion(step.from);
            const to = parseWireVersion(step.to);
            assert(from && to, 'step ' + step.from + ' → ' + step.to + ' parses');
            expect(to.a).toBe(from.a);          // a `b` step never changes the generation
            expect(to.b).toBeGreaterThan(from.b);
        }
    });

    it('every step has its own schema change code, the codes only go forward, and every code is used', () => {
        // A NUMBER IS FOREVER (PxSchemaChangeCode.ts): a new step takes the next number, never an old one.
        const codes = PX_WIRE_STEPS.map(s => s.code);
        codes.forEach((code, i) => { if (i > 0) expect(code, 'step ' + PX_WIRE_STEPS[i].to).toBeGreaterThan(codes[i - 1]); });
        const members = Object.values(PxSchemaChangeCode).filter((v): v is number => typeof v === 'number');
        expect([...members].sort((a, b) => a - b)).toEqual(codes);
        expect(schemaChangeRef(PxSchemaChangeCode.triggerTwoAxes)).toBe('PXS1 https://github.com/pixodesk/pixodesk-svg-animator/blob/main/docs/schema-changes.md#pxs1');
    });

    it('MUTATION SELF-TEST: a real step converts, re-stamps, and leaves `meta.*` untouched', () => {
        // Runs the actual machinery on a fabricated 1.1 → 1.2 step, because an empty table proves
        // only that nothing is needed yet, not that conversion works when it is.
        const step: PxWireVersionStep = {
            from: '1.1', to: '1.2', kind: PxWireStepKind.converted,
            code: PxSchemaChangeCode.triggerTwoAxes,   // self-test only — renames animator.timeline.duration to durationMs
            up: (d) => {
                const timeline = (d.animator as Record<string, unknown>).timeline as Record<string, unknown>;
                timeline.durationMs = timeline.duration;
                delete timeline.duration;
            },
        };
        const d: Record<string, unknown> = {
            type: 'svg',
            animator: { timeline: { duration: 1000 }, version: '1.1.1' },
            meta: { editorOnly: 'must survive untouched' },
        };
        // Apply it the way `convertWireDocument` does, then assert all three obligations.
        assert(step.up, 'a converted step carries `up`');
        step.up(d);
        const timeline = (d.animator as Record<string, unknown>).timeline as Record<string, unknown>;
        expect(timeline.durationMs).toBe(1000);
        expect(timeline.duration).toBeUndefined();
        expect((d.meta as Record<string, unknown>).editorOnly).toBe('must survive untouched');
    });

    it('applies a real step to a COPY, re-stamps it, and leaves the caller\'s document untouched', () => {
        // The end-to-end path, driven through the exported entry point rather than by calling
        // `up` by hand — with a step temporarily spliced into the live table.
        const step: PxWireVersionStep = {
            from: '1.1', to: '1.2', kind: PxWireStepKind.converted,
            code: PxSchemaChangeCode.triggerTwoAxes,   // self-test only — renames timeline.duration to durationMs
            up: (d) => {
                const t = (d.animator as Record<string, unknown>).timeline as Record<string, unknown>;
                t.durationMs = t.duration;
                delete t.duration;
            },
        };
        const original = { ...doc('1.1.1'), meta: { editorOnly: 'must survive' } };
        const before = JSON.stringify(original);
        const r = applyWireSteps(original, {
            steps: [step], target: { a: 1, b: 2, c: 0 }, readerReadsEditorPart: false,
        });

        // the copy moved forward…
        const out = r.doc;
        expect(r.applied).toHaveLength(1);
        expect(rawTimeline(out).durationMs).toBe(1000);
        expect(rawTimeline(out).duration).toBeUndefined();
        expect(rawAnimator(out).version).toBe('1.2.1');            // `c` preserved, `a.b` moved
        expect(isRecord(out) && isRecord(out.meta) ? out.meta.editorOnly : undefined).toBe('must survive');   // player steps never touch meta.*
        // …and the caller's object did not.
        expect(JSON.stringify(original)).toBe(before);
        expect(r.doc).not.toBe(original);
    });

    it('a step that THROWS degrades to "not converted" — never to a failed open', () => {
        const boom: PxWireVersionStep = {
            from: '1.1', to: '1.2', kind: PxWireStepKind.converted,
            code: PxSchemaChangeCode.triggerTwoAxes,   // self-test only — always throws
            up: () => { throw new Error('deliberate'); },
        };
        const original = doc('1.1.1');
        const before = JSON.stringify(original);
        const r = applyWireSteps(original, {
            steps: [boom], target: { a: 1, b: 2, c: 0 }, readerReadsEditorPart: false,
        });
        expect(r.applied).toEqual([]);
        expect(r.doc).toBe(original);                 // the untouched input comes back
        expect(JSON.stringify(original)).toBe(before);
    });

    it('an older document with NO applicable step is returned unconverted, not mangled', () => {
        // The table is empty at 1.1, so a hypothetical 1.0 file has no path forward. It must come
        // back intact rather than half-converted.
        const d = doc('1.0.0');
        const before = JSON.stringify(d);
        convertWireDocument(d);
        expect(JSON.stringify(d)).toBe(before);
    });
});


describe('wireVersionAdvice', () => {

    it('says nothing for same or unstamped — a gap alone is never a story', () => {
        const mine = { a: 1, b: 1, c: 1 };
        expect(wireVersionAdvice(PxWireVersionRelation.same, mine, mine, true)).toBeUndefined();
        expect(wireVersionAdvice(PxWireVersionRelation.unstamped, undefined, mine, true)).toBeUndefined();
    });

    it('names the right target for each reader', () => {
        const mine = { a: 1, b: 1, c: 1 };
        const newer = { a: 1, b: 9, c: 0 };
        expect(wireVersionAdvice(PxWireVersionRelation.newer, newer, mine, true)).toContain('Update the player');
        expect(wireVersionAdvice(PxWireVersionRelation.newer, newer, mine, false)).toContain('Update the editor');
    });

    it('formats back to the spelling it parsed', () => {
        expect(formatWireVersion({ a: 1, b: 1, c: 1 })).toBe('1.1.1');
        const parsed = parseWireVersion('1.2');
        assert(parsed, '1.2 parses');
        expect(formatWireVersion(parsed)).toBe('1.2.0');
    });
});

/** `a.b` of a version string. */
function playerPart(v: string): string {
    return v.split('.').slice(0, 2).join('.');
}


describe('down-conversion (task 6.7) — all or nothing', () => {

    const undoable = (from: string, to: string): PxWireVersionStep => ({
        from, to, kind: PxWireStepKind.converted,
        code: PxSchemaChangeCode.triggerTwoAxes,   // spec only — renames timeline.duration ⇄ durationMs
        up: (d) => { const t = rawTimeline(d); t.durationMs = t.duration; delete t.duration; },
        down: (d) => { const t = rawTimeline(d); t.duration = t.durationMs; delete t.durationMs; },
    });
    const oneWay = (from: string, to: string): PxWireVersionStep => ({
        from, to, kind: PxWireStepKind.converted, code: PxSchemaChangeCode.triggerTwoAxes,   // spec only — the shape rework: no way back
        up: () => { /* forward only */ },
    });
    const at12 = () => ({ type: 'svg', animator: { timeline: { durationMs: 1000 }, version: '1.2.0' } });

    it('undoes every step back to the target, on a COPY, and re-stamps it', () => {
        const original = at12();
        const before = JSON.stringify(original);
        const r = applyWireStepsDown(original, {
            steps: [undoable('1.1', '1.2')], target: { a: 1, b: 1, c: 0 }, readerReadsEditorPart: false,
        });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        const out = r.doc;
        expect(rawTimeline(out).duration).toBe(1000);
        expect(rawTimeline(out).durationMs).toBeUndefined();
        expect(rawAnimator(out).version).toBe('1.1.0');
        expect(JSON.stringify(original)).toBe(before);       // caller's document untouched
    });

    it('REFUSES when any step on the way back has no `down`, and names it', () => {
        const r = applyWireStepsDown(at12(), {
            steps: [oneWay('1.1', '1.2')], target: { a: 1, b: 1, c: 0 }, readerReadsEditorPart: false,
        });
        expect(r.ok).toBe(false);
        if (r.ok) return;
        expect(r.blocking).toHaveLength(1);
        expect(r.reason).toContain('1.1 → 1.2 (PXS1 https://');   // the blocking step, by its code and the page
        expect(r.reason).toContain('cannot be undone');
    });

    it('refuses the WHOLE request even when only one of several steps is one-way', () => {
        const d = { type: 'svg', animator: { timeline: { durationMs: 1 }, version: '1.3.0' } };
        const r = applyWireStepsDown(d, {
            steps: [oneWay('1.1', '1.2'), undoable('1.2', '1.3')],
            target: { a: 1, b: 1, c: 0 }, readerReadsEditorPart: false,
        });
        expect(r.ok).toBe(false);          // never a partial downgrade to 1.2
    });

    it('additive steps need no `down` — an older reader ignores what they added', () => {
        const additive: PxWireVersionStep = { from: '1.1', to: '1.2', kind: PxWireStepKind.additive, code: PxSchemaChangeCode.triggerTwoAxes };   // spec only — a new optional field
        const r = applyWireStepsDown(at12(), { steps: [additive], target: { a: 1, b: 1, c: 0 }, readerReadsEditorPart: false });
        expect(r.ok).toBe(true);
    });

    it('is a no-op when the document is already at or below the target', () => {
        const d = doc('1.1.0');
        const r = applyWireStepsDown(d, { steps: [oneWay('1.1', '1.2')], target: { a: 1, b: 2, c: 0 }, readerReadsEditorPart: false });
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.doc).toBe(d);
    });

    it('refuses across generations and for an unstamped document', () => {
        const other = applyWireStepsDown(doc('2.0.0'), { steps: [], target: { a: 1, b: 1, c: 0 }, readerReadsEditorPart: false });
        expect(other.ok).toBe(false);
        const unstamped = applyWireStepsDown(doc(), { steps: [], target: { a: 1, b: 1, c: 0 }, readerReadsEditorPart: false });
        expect(unstamped.ok).toBe(false);
    });

    it('the live player table can always go down to where it is — nothing to undo at 1.1', () => {
        const r = downgradeWireDocument(doc(PX_WIRE_SCHEMA_VERSION + '.0'), PX_WIRE_VERSION);
        expect(r.ok).toBe(true);
    });
});


describe('T3 — conversion is idempotent', () => {

    it('converting twice is converting once: the stamp stops a second pass', () => {
        const step: PxWireVersionStep = {
            from: '1.1', to: '1.2', kind: PxWireStepKind.converted,
            code: PxSchemaChangeCode.triggerTwoAxes,   // spec only — renames timeline.duration to durationMs
            up: (d) => { const t = rawTimeline(d); t.durationMs = t.duration; delete t.duration; },
        };
        const cfg = { steps: [step], target: { a: 1, b: 2, c: 0 }, readerReadsEditorPart: false };
        const once = applyWireSteps(doc('1.1.0'), cfg);
        const twice = applyWireSteps(once.doc, cfg);
        expect(once.applied).toHaveLength(1);
        expect(twice.applied).toEqual([]);                       // nothing left to do
        expect(twice.doc).toBe(once.doc);                        // not even a copy
        expect(JSON.stringify(twice.doc)).toBe(JSON.stringify(once.doc));
    });
});

describe('1.28 amended a third time (2026-11-22) — the flow words', () => {
    /** A 1.27 file with segments, a goTo key and a segment that goes on to the next. */
    const old = (): Record<string, unknown> => ({
        type: 'svg',
        animator: {
            version: '1.27.0',
            timeline: {
                outTime: 3000,
                segments: [
                    { name: 'intro', inTime: 0, outTime: 1000, whenFinished: 'timeline.segment.next' },
                    { name: 'loop', inTime: 1000, outTime: 3000 },
                ],
            },
            actionTriggers: { 'timeline.segment.goTo(loop)': 'click', 'timeline.start': 'load' },
        },
    });

    it('a 1.27 file with segments arrives as flow steps and flow actions', () => {
        const r = to153(old());
        const animator = isRecord(r.doc) && isRecord(r.doc.animator) ? r.doc.animator : {};
        expect(animator.states).toBeUndefined();
        // 1.29: the list is `actions`, and "at its end, the next" is an entry of it; 1.30: a next of before wrapped, so it
        // arrives as `flow.nextOrWrap` (1.43: `flow.nextOrEntry`); 1.33: a step's part in `timelineOptions`, an entry `{ name, with, triggers, when }`;
        // 1.34: the part in its `segment`; 1.35: the parts are segments of the timeline, the steps in their flow
        expect(animator.flowSteps).toBeUndefined();
        expect(animator.timelines).toEqual([{ outTime: 3000, segments: [
            { name: 'intro', inTime: 0, outTime: 1000 }, { name: 'loop', inTime: 1000, outTime: 3000 }] }]);
        expect(animator.flows).toEqual([{ name: 'default', steps: [
            { name: 'intro', segment: 'intro' }, { name: 'loop', segment: 'loop' }] }]);   // 1.36: the timeline with no name is left out
        expect(animator.actions).toEqual([
            { name: 'flow.goTo', with: { flow: 'default', step: 'loop' }, triggers: [{ event: 'click' }] },
            { name: 'timeline.start', triggers: [{ event: 'load' }] },
            // 1.38: one step, `when.flowStep`
            { name: 'flow.nextOrEntry', with: { flow: 'default' }, triggers: [{ event: 'flowStep.finished' }], when: { flowStep: { flow: 'default', step: 'intro' } } },
        ]);
    });

    it('upFlowWords brings a file of the 11-20 words over; twice is the same as once', () => {
        const d: Record<string, unknown> = { type: 'svg', animator: {
            timelines: [{ outTime: 1000 }],
            states: [{ id: 'a', stateMachine: 'm', whenFinished: { action: 'state.goTo', state: 'b' } }, { id: 'b', stateMachine: 'm' }],
            stateMachines: [{ id: 'm' }],
            actionTriggers: [{ action: 'state.next', stateMachine: 'm', event: 'click' }],
        } };
        upFlowWords(d);
        const once = JSON.stringify(d);
        expect(d.animator).toEqual({
            timelines: [{ outTime: 1000 }],
            flowSteps: [{ id: 'a', flow: 'm', whenFinished: { action: 'flow.goTo', flowStep: 'b' } }, { id: 'b', flow: 'm' }],
            flows: [{ id: 'm' }],
            actionTriggers: [{ action: 'flow.next', flow: 'm', event: 'click' }],
        });
        upFlowWords(d);
        expect(JSON.stringify(d)).toBe(once);
    });
});

describe('1.29 (2026-11-22) — one actions list, whenStopped / whenOutOfView, a step\'s end as an entry', () => {
    /** A 1.28 file: the list under its old name, the timeline's block, a step that goes on at its end. */
    const at128 = (): Record<string, unknown> => ({
        type: 'svg',
        animator: {
            version: '1.28.0',
            timelines: [{ outTime: 2000, actions: { 'timeline.stop': { behavior: 'animateToStart' }, outOfView: 'pause' } }],
            flowSteps: [{ id: 'intro', inTime: 0, outTime: 1000, whenFinished: { action: 'flow.goTo', flowStep: 'loop' } }, { id: 'loop', inTime: 1000, outTime: 2000 }],
            actionTriggers: [{ action: 'timeline.start', event: 'load' }],
        },
    });

    it('upActionsList: the list renamed, the block flattened, the step\'s end appended as a finished entry', () => {
        const d = at128();
        upActionsList(d);
        expect(rawAnimator(d)).toEqual({
            version: '1.28.0',
            timelines: [{ outTime: 2000, whenStopped: 'animateToStart', whenOutOfView: 'pause' }],
            flowSteps: [{ id: 'intro', inTime: 0, outTime: 1000 }, { id: 'loop', inTime: 1000, outTime: 2000 }],
            actions: [
                { action: 'timeline.start', event: 'load' },
                { action: 'flow.goTo', flowStep: 'loop', event: 'finished', from: 'intro' },
            ],
        });
    });

    it('upActionsList twice is the same as once', () => {
        const d = at128();
        upActionsList(d);
        const once = JSON.stringify(d);
        upActionsList(d);
        expect(JSON.stringify(d)).toBe(once);
    });

    it('a step\'s `hold` end goes without an entry — holding is what no entry means', () => {
        const d: Record<string, unknown> = { type: 'svg', animator: { flowSteps: [{ id: 'a', whenFinished: 'hold' }] } };
        upActionsList(d);
        expect(rawAnimator(d)).toEqual({ flowSteps: [{ id: 'a', whenFinished: 'hold' }] });
    });

    it('down to 1.28 and up again gives the same file', () => {
        const up = at128();
        upActionsList(up);
        const back = JSON.parse(JSON.stringify(up)) as Record<string, unknown>;
        downActionsList(back);
        expect(rawAnimator(back)).toEqual({
            version: '1.28.0',
            timelines: [{ outTime: 2000, actions: { 'timeline.stop': 'animateToStart', outOfView: 'pause' } }],
            flowSteps: [{ id: 'intro', inTime: 0, outTime: 1000, whenFinished: { action: 'flow.goTo', flowStep: 'loop' } }, { id: 'loop', inTime: 1000, outTime: 2000 }],
            actionTriggers: [{ action: 'timeline.start', event: 'load' }],
        });
        upActionsList(back);
        expect(back).toEqual(up);
    });

    /** A 1.29 file with one entry 1.28 cannot say. */
    const at129With = (entry: Record<string, unknown>) => ({
        type: 'svg', animator: { version: '1.29.0', timelines: [{ outTime: 1000 }], flowSteps: [{ id: 'a' }, { id: 'b' }], actions: [entry] },
    });
    const to128 = { a: 1, b: 28, c: 0 };

    it.each([
        ['an entry\'s own behavior', { action: 'timeline.stop', event: 'click', behavior: 'animateToStart' }],
        ['a `from` on a page event', { action: 'flow.next', event: 'click', from: 'a' }],
        ['a step\'s end naming several steps', { action: 'flow.next', event: 'finished', from: ['a', 'b'] }],
        ['a step\'s end naming no step', { action: 'flow.next', event: 'finished' }],
    ])('down to 1.28 is REFUSED for %s, and names the step', (_what, entry) => {
        const r = downgradeWireDocument(at129With(entry), to128);
        expect(r.ok).toBe(false);
        if (r.ok) return;
        expect(r.blocking.map(s => s.code)).toEqual([PxSchemaChangeCode.actionsList]);
    });

    it('down to 1.28 through the live table, for a file 1.28 can say', () => {
        const r = downgradeWireDocument(at129With({ action: 'flow.goTo', flowStep: 'b', event: 'finished', from: 'a' }), to128);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(rawAnimator(r.doc).actionTriggers).toEqual([]);
        expect(rawAnimator(r.doc).flowSteps).toEqual([{ id: 'a', whenFinished: { action: 'flow.goTo', flowStep: 'b' } }, { id: 'b' }]);
        expect(rawAnimator(r.doc).version).toBe('1.28.0');
    });
});

describe('1.30 (2026-11-23) — next and previous stop at the ends; the `…OrWrap` actions wrap', () => {
    /** A 1.29 file: every stepping action, a go-to and a playback action. */
    const at129 = (): Record<string, unknown> => ({
        type: 'svg',
        animator: {
            version: '1.29.0',
            timelines: [{ outTime: 2000 }],
            flowSteps: [{ id: 'a', inTime: 0, outTime: 1000 }, { id: 'b', inTime: 1000, outTime: 2000 }],
            actions: [
                { action: 'timeline.start', event: 'load' },
                { action: 'flow.next', event: 'click', selector: '.next' },
                { action: 'flow.previous', event: 'click', selector: '.back' },
                { action: 'flow.next', event: 'finished', from: 'a' },
                { action: 'flow.goTo', flowStep: 'a', event: 'keyDown' },
            ],
        },
    });
    const to129 = { a: 1, b: 29, c: 0 };
    // 1.33 has no way back: the round trip stops at 1.30
    const STEPS_TO_1_30 = PX_WIRE_STEPS.slice(0, PX_WIRE_STEPS.findIndex(s => s.to === '1.30') + 1);
    const upTo130 = (d: unknown) => applyWireSteps(d, { steps: STEPS_TO_1_30, target: { a: 1, b: 30, c: 0 }, readerReadsEditorPart: false });

    it('a 1.29 file keeps its meaning: its next and previous wrapped, so they arrive as `…OrWrap`', () => {
        const r = to153(at129());
        expect(r.applied.map(s => s.to)).toEqual(['1.30', '1.33', '1.34', '1.35', '1.36', '1.37', '1.38', '1.40', '1.43', '1.44', '1.46', '1.47', '1.48']);
        // 1.33: an entry `{ name, with, triggers, when }`; 1.35: every flow action names its flow, a step is `{ flow, step }`
        expect(rawAnimator(r.doc).actions).toEqual([
            { name: 'timeline.start', triggers: [{ event: 'load' }] },
            { name: 'flow.nextOrEntry', with: { flow: 'default' }, triggers: [{ event: 'click', selector: '.next' }] },
            { name: 'flow.previousOrLast', with: { flow: 'default' }, triggers: [{ event: 'click', selector: '.back' }] },
            { name: 'flow.nextOrEntry', with: { flow: 'default' }, triggers: [{ event: 'flowStep.finished' }], when: { flowStep: { flow: 'default', step: 'a' } } },
            { name: 'flow.goTo', with: { flow: 'default', step: 'a' }, triggers: [{ event: 'keyDown' }] },
        ]);
    });

    it('down to 1.29 and up again gives the same file', () => {
        const up = upTo130(at129());
        expect(up.applied.map(s => s.to)).toEqual(['1.30']);
        const back = downgradeWireDocument(up.doc, to129);
        expect(back.ok).toBe(true);
        if (!back.ok) return;
        expect(rawAnimator(back.doc).actions).toEqual(rawAnimator(at129()).actions);
        expect(upTo130(back.doc).doc).toEqual(up.doc);
    });

    it.each([['flow.next'], ['flow.previous']])('down to 1.29 is REFUSED for a %s that stops at the ends', (action) => {
        const doc = { type: 'svg', animator: { version: '1.30.0', flowSteps: [{ id: 'a' }, { id: 'b' }], actions: [{ action, event: 'click' }] } };
        expect(() => downFlowEnds(JSON.parse(JSON.stringify(doc)) as Record<string, unknown>)).toThrow();
        const r = downgradeWireDocument(doc, to129);
        expect(r.ok).toBe(false);
        if (r.ok) return;
        expect(r.blocking.map(s => s.code)).toEqual([PxSchemaChangeCode.flowEnds]);
    });
});

describe('1.31 (2026-11-23) — an element shown only in some flow steps', () => {
    const to130 = { a: 1, b: 30, c: 0 };
    const withShowIn = { type: 'svg', animator: { version: '1.31.0', flowSteps: [{ id: 'a' }] },
        children: [{ type: 'g', children: [{ type: 'rect', effects: { showIn: { flowSteps: ['a'] } } }] }] };
    const onBinding = { type: 'svg', animator: { version: '1.31.0', bindings: [{ element: '#x', animateWith: [], showIn: { flowSteps: ['a'] } }] } };

    it('down to 1.30 is REFUSED for a node\'s showIn and for a binding\'s', () => {
        for (const doc of [withShowIn, onBinding]) {
            expect(() => downShowIn(JSON.parse(JSON.stringify(doc)) as Record<string, unknown>)).toThrow();
            const r = downgradeWireDocument(doc, to130);
            expect(r.ok).toBe(false);
            if (r.ok) return;
            expect(r.blocking.map(s => s.code)).toEqual([PxSchemaChangeCode.showIn]);
        }
    });

    it('down to 1.30 for a file without it changes nothing but the version', () => {
        const r = downgradeWireDocument({ type: 'svg', animator: { version: '1.31.0', flowSteps: [{ id: 'a' }] } }, to130);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(rawAnimator(r.doc)).toEqual({ version: '1.30.0', flowSteps: [{ id: 'a' }] });
    });
});

describe('1.32 (2026-11-24) — a group shows one of its children', () => {
    it('down to 1.31 is REFUSED for a group\'s showOneOf; a file without it goes down', () => {
        const to131 = { a: 1, b: 31, c: 0 };
        const withIt = { type: 'svg', animator: { version: '1.32.0' }, children: [{ type: 'g', effects: { showOneOf: { which: 1 } }, children: [] }] };
        const r = downgradeWireDocument(withIt, to131);
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.blocking.map(s => s.code)).toEqual([PxSchemaChangeCode.showOneOf]);
        expect(downgradeWireDocument({ type: 'svg', animator: { version: '1.32.0' } }, to131).ok).toBe(true);
    });
});

describe('1.33 (2026-11-24) — an entry `{ name, with, triggers, when }`, a step\'s `timelineOptions`, a flow\'s `initialFlowStep`', () => {
    /** A 1.32 file with every old spelling the step converts. */
    const at132 = (): Record<string, unknown> => ({
        type: 'svg', viewBox: '0 0 100 100',
        animator: {
            version: '1.32.0',
            timelines: [{ name: 'Main', outTime: 3000 }, { id: 'lamp', name: 'Lamp', outTime: 1000 }],
            flows: [{ id: 'pages', name: 'Pages' }],
            flowSteps: [
                { id: 'intro', name: 'Intro', inTime: 0, outTime: 1000, iterations: 2, whenFinished: 'hold' },
                { id: 'loop', name: 'Loop', inTime: 1000, outTime: 3000, iterationDirection: 'alternate', playbackSpeed: 2, whenLeaving: 'animateToEnd', initial: true },
                { id: 'off', flow: 'pages', timeline: 'lamp', inTime: 0, outTime: 500, initial: false },
                { id: 'on', flow: 'pages', timeline: 'lamp', inTime: 500, outTime: 1000, initial: true },
            ],
            actions: [
                { action: 'timeline.start', event: 'load' },
                { action: 'timeline.pause', timeline: 'lamp', event: 'click', element: '#bulb' },
                { action: 'flow.nextOrWrap', flow: 'pages', event: 'keyDown', selector: '.deck', with: { key: 'ArrowRight', metaOrCtrlKey: true } },
                { action: 'flow.next', event: 'click' },
                { action: 'timeline.stop', event: 'hoverOut', behavior: 'animateToStart' },
                { action: 'flow.goTo', flowStep: 'loop', event: 'finished', from: 'intro' },
                { action: 'flow.goTo', flowStep: 'intro', event: 'click', selector: '.restart', from: ['loop'], behavior: 'animateToStart' },
                { action: 'flow.previous', flow: 'pages', event: 'click', from: ['on', 'off'] },
            ],
            bindings: [
                { element: '#pre', animateWith: [], showIn: { flowSteps: ['on'] } },
                { element: '#face', animateWith: [], showOneOf: { which: 1, options: [{ element: '#f0' }, { element: '#f1' }] } },
            ],
        },
        children: [
            { type: 'g', id: 'face', effects: { showOneOf: { which: 1 } }, children: [{ type: 'rect', id: 'f0' }, { type: 'rect', id: 'f1' }] },
            { type: 'rect', id: 'bulb', effects: { showIn: { flowSteps: ['on', 'loop'] } } },
            { type: 'rect', id: 'pre' },
        ],
    });

    it('twice is the same as once — an entry already in the 1.33 shape is left as it is', () => {
        const once = at132();
        upActionsAndFlowsShape(once);
        const twice = JSON.parse(JSON.stringify(once));
        upActionsAndFlowsShape(twice);
        expect(twice).toEqual(once);
    });

    it('a 1.32 file arrives in the 1.33 shape (then 1.34\'s segments, 1.35\'s nesting), exactly, and validates (the keys 1.37 and 1.46 removed read as unknown)', () => {
        const r = to153(at132());
        expect(r.applied.map(s => s.to)).toEqual(['1.33', '1.34', '1.35', '1.36', '1.37', '1.38', '1.40', '1.43', '1.44', '1.46', '1.47', '1.48']);
        const pages = (step: string) => ({ flow: 'pages', step }), dflt = (step: string) => ({ flow: 'default', step });
        expect(r.doc).toEqual({
            type: 'svg', viewBox: '0 0 100 100',
            animator: {
                version: '1.53.0',
                // 1.33: every `name` of a timeline, a flow and a step is dropped; 1.35: the id is the `name`, a step's part
                // a segment of its timeline (named after the step)
                timelines: [
                    { outTime: 3000, segments: [
                        { name: 'intro', inTime: 0, outTime: 1000, iterations: 2, whenFinished: 'hold' },
                        { name: 'loop', inTime: 1000, outTime: 3000, iterationDirection: 'alternate', playbackSpeed: 2, whenLeaving: 'animateToEnd' }] },
                    { name: 'lamp', outTime: 1000, segments: [{ name: 'off', inTime: 0, outTime: 500 }, { name: 'on', inTime: 500, outTime: 1000 }] },
                ],
                // 1.33: a step's `initial` → its flow's start; a step of no flow → the flow `default`. 1.35: the steps in it
                flows: [
                    { name: 'pages', initialStep: 'on', steps: [{ name: 'off', timeline: 'lamp', segment: 'off' }, { name: 'on', timeline: 'lamp', segment: 'on' }] },
                    { name: 'default', initialStep: 'loop', steps: [{ name: 'intro', segment: 'intro' }, { name: 'loop', segment: 'loop' }] },
                ],
                actions: [
                    { name: 'timeline.start', triggers: [{ event: 'load' }] },
                    { name: 'timeline.pause', with: { timeline: 'lamp' }, triggers: [{ event: 'click', element: '#bulb' }] },
                    { name: 'flow.nextOrEntry', with: { flow: 'pages' }, triggers: [{ event: 'keyDown', selector: '.deck', with: { key: 'ArrowRight', metaOrCtrlKey: true } }] },
                    { name: 'flow.next', with: { flow: 'default' }, triggers: [{ event: 'click' }] },
                    // `behavior` → the stop's `whenStopped`, the go-to's `whenLeaving`; `finished` → `flowStep.finished`
                    { name: 'timeline.stop', with: { whenStopped: 'animateToStart' }, triggers: [{ event: 'hoverOut' }] },
                    // 1.38: one step per entry — an entry from two steps is two entries, in place
                    { name: 'flow.goTo', with: { flow: 'default', step: 'loop' }, triggers: [{ event: 'flowStep.finished' }], when: { flowStep: dflt('intro') } },
                    { name: 'flow.goTo', with: { whenLeaving: 'animateToStart', flow: 'default', step: 'intro' }, triggers: [{ event: 'click', selector: '.restart' }], when: { flowStep: dflt('loop') } },
                    { name: 'flow.previous', with: { flow: 'pages' }, triggers: [{ event: 'click' }], when: { flowStep: pages('on') } },
                    { name: 'flow.previous', with: { flow: 'pages' }, triggers: [{ event: 'click' }], when: { flowStep: pages('off') } },
                ],
                bindings: [
                    { element: '#pre', animateWith: [], show: { when: { flowSteps: [pages('on')] } } },
                    // 1.44: counted from the top — of two children, index 1 (the second) is position 1
                    { element: '#face', animateWith: [], showOneChild: { when: { position: 1 }, options: [{ element: '#f0' }, { element: '#f1' }] } },
                ],
            },
            children: [
                { type: 'g', id: 'face', effects: { showOneChild: { when: { position: 1 } } }, children: [{ type: 'rect', id: 'f0' }, { type: 'rect', id: 'f1' }] },
                { type: 'rect', id: 'bulb', effects: { show: { when: { flowSteps: [pages('on'), dflt('loop')] } } } },
                { type: 'rect', id: 'pre' },
            ],
        });
        // 1.37 removed `whenLeaving` with no converter (nothing was published) — the file keeps it, read as an unknown key;
        // 1.46 the same for a segment's `whenFinished` and `playbackSpeed` (its five settings but Loop and Direction)
        const checked = validateDocument(convertWireDocument(r.doc).doc);
        expect(checked.findings.map(f => [f.kind, f.path.join('.')])).toEqual([
            [PxValidationFindingKind.unknownKey, 'root.animator.timelines.[0].segments.[0].whenFinished'],
            [PxValidationFindingKind.unknownKey, 'root.animator.timelines.[0].segments.[1].playbackSpeed'],
            [PxValidationFindingKind.unknownKey, 'root.animator.timelines.[0].segments.[1].whenLeaving'],
            [PxValidationFindingKind.unknownKey, 'root.animator.actions.[3].with.whenLeaving'],
        ]);
    });

    it('a flow already listed keeps its own `initialFlowStep`; the first step marked `initial` wins', () => {
        const d: Record<string, unknown> = { type: 'svg', animator: {
            flows: [{ id: 'm', initialFlowStep: 'b' }],
            flowSteps: [{ id: 'a', flow: 'm', initial: true }, { id: 'b', flow: 'm' }, { id: 'c', initial: true }, { id: 'd', initial: true }],
        } };
        upActionsAndFlowsShape(d);
        expect(rawAnimator(d)).toEqual({
            flows: [{ id: 'm', initialFlowStep: 'b' }, { id: 'default', initialFlowStep: 'c' }],
            flowSteps: [{ id: 'a', flow: 'm' }, { id: 'b', flow: 'm' }, { id: 'c' }, { id: 'd' }],
        });
    });

    it('down to 1.32 is REFUSED — 1.33 has no way back', () => {
        const r = downgradeWireDocument(to153(at132()).doc, { a: 1, b: 32, c: 0 });
        expect(r.ok).toBe(false);
        if (r.ok) return;
        // 1.34 and 1.35 have no way back either — the steps back are refused, the newest first (1.43 goes back: its flow starts first)
        expect(r.blocking.map(s => s.code)).toEqual([PxSchemaChangeCode.oneFromStep, PxSchemaChangeCode.leavingAndStopping, PxSchemaChangeCode.timelineFirstFlows, PxSchemaChangeCode.flowStepTransitions, PxSchemaChangeCode.actionsAndFlowsShape]);
    });
});

describe('1.34 (2026-11-26) — a step\'s `segment`, its transition segments, and how two steps hand over', () => {
    it('a 1.33 step\'s `timeline` and `timelineOptions` arrive as its `segment`; twice is the same as once', () => {
        const d: Record<string, unknown> = { type: 'svg', animator: {
            timelines: [{ outTime: 1000 }, { id: 'lamp', outTime: 500 }],
            flowSteps: [{ id: 'a', timelineOptions: { inTime: 0, outTime: 500 } }, { id: 'b', flow: 'f', timeline: 'lamp' },
                { id: 'c', timeline: 'lamp', timelineOptions: { iterations: 'infinite', whenLeaving: 'animateToEnd' } }, { id: 'd' }],
        } };
        upStepSegments(d);
        const once = JSON.stringify(d);
        expect(rawAnimator(d).flowSteps).toEqual([
            { id: 'a', segment: { inTime: 0, outTime: 500 } },
            { id: 'b', flow: 'f', segment: { timeline: 'lamp' } },
            { id: 'c', segment: { timeline: 'lamp', iterations: 'infinite', whenLeaving: 'animateToEnd' } },
            { id: 'd' },
        ]);
        upStepSegments(d);
        expect(JSON.stringify(d)).toBe(once);
    });

    it('a 1.33 file converts by the 1.34 step (then 1.35\'s)', () => {
        const r = to153({ type: 'svg', animator: { version: '1.33.0', timelines: [{ outTime: 1000 }], flowSteps: [{ id: 'a', timelineOptions: { outTime: 500 } }] } });
        expect(r.applied.map(s => s.to)).toEqual(['1.34', '1.35', '1.36', '1.37', '1.38', '1.40', '1.43', '1.44', '1.46', '1.47', '1.48']);
        expect(rawAnimator(r.doc).timelines).toEqual([{ outTime: 1000, segments: [{ name: 'a', inTime: 0, outTime: 500 }] }]);
        expect(rawAnimator(r.doc).flows).toEqual([{ name: 'default', steps: [{ name: 'a', segment: 'a' }] }]);
    });
});

describe('1.35 (2026-11-28) — segments inside their timeline, steps inside their flow, pointers that say both', () => {
    /** A 1.34 file: two flows, a step's transition segments, a step shared window, `show`, every kind of pointer. */
    const at134 = (): Record<string, unknown> => ({
        type: 'svg',
        animator: {
            version: '1.34.0',
            timelines: [{ id: 'card', outTime: 3000 }, { id: 'bell', outTime: 1000 }],
            flows: [{ id: 'notice', initialFlowStep: 'ring', transition: { overlap: 200 } }],
            flowSteps: [
                { id: 'enter', segment: { timeline: 'card', inTime: 0, outTime: 2000, iterations: 'infinite' },
                    inTransitionSegment: { timeline: 'card', inTime: 0, outTime: 500 }, outTransitionSegment: { timeline: 'card', inTime: 2000, outTime: 3000, iterationDirection: 'reverse' } },
                { id: 'ring', flow: 'notice', segment: { timeline: 'bell' } },
                { id: 'quiet', flow: 'notice', segment: { timeline: 'bell', inTime: 0, outTime: 0 } },
            ],
            actions: [
                { name: 'flow.goTo', with: { flowStep: 'quiet', whenLeaving: 'animateToEnd' }, triggers: [{ event: 'click' }], when: { flowSteps: ['ring'] } },
                { name: 'flow.next', triggers: [{ event: 'keyDown' }] },
            ],
        },
        children: [{ type: 'rect', id: 'dot', effects: { show: { when: { flowSteps: ['enter', 'ring'] } } } }],
    });

    it('a 1.34 file arrives exactly in the 1.35 shape and validates (the keys 1.37 removed read as unknown)', () => {
        const r = to153(at134());
        expect(r.applied.map(s => s.to)).toEqual(['1.35', '1.36', '1.37', '1.38', '1.40', '1.43', '1.44', '1.46', '1.47', '1.48']);
        expect(r.doc).toEqual({
            type: 'svg',
            animator: {
                version: '1.53.0',
                timelines: [
                    { name: 'card', outTime: 3000, segments: [
                        { name: 'enter', inTime: 0, outTime: 2000, iterations: 'infinite' },
                        { name: 'enter-in', inTime: 0, outTime: 500 },
                        { name: 'enter-out', inTime: 2000, outTime: 3000, iterationDirection: 'reverse' }] },
                    // a step of the whole timeline names no segment; one of no length holds its frame
                    { name: 'bell', outTime: 1000, segments: [{ name: 'quiet', inTime: 0, outTime: 0 }] },
                ],
                flows: [
                    { name: 'notice', initialStep: 'ring', transition: { overlap: 200 }, steps: [
                        { name: 'ring', timeline: 'bell' }, { name: 'quiet', timeline: 'bell', segment: 'quiet' }] },
                    { name: 'default', steps: [
                        { name: 'enter', timeline: 'card', segment: 'enter', inTransitionSegment: 'enter-in', outTransitionSegment: 'enter-out' }] },
                ],
                actions: [
                    { name: 'flow.goTo', with: { whenLeaving: 'animateToEnd', flow: 'notice', step: 'quiet' }, triggers: [{ event: 'click' }], when: { flowStep: { flow: 'notice', step: 'ring' } } },
                    { name: 'flow.next', with: { flow: 'default' }, triggers: [{ event: 'keyDown' }] },
                ],
            },
            children: [{ type: 'rect', id: 'dot', effects: { show: { when: { flowSteps: [{ flow: 'default', step: 'enter' }, { flow: 'notice', step: 'ring' }] } } } }],
        });
        // 1.37 removed these keys with no converter (nothing was published) — the file keeps them, read as unknown keys
        const checked = validateDocument(convertWireDocument(r.doc).doc);
        expect(checked.findings.map(f => [f.kind, f.path.join('.')])).toEqual([
            [PxValidationFindingKind.unknownKey, 'root.animator.flows.[0].transition'],
            [PxValidationFindingKind.unknownKey, 'root.animator.flows.[1].streams.[0].steps.[0].inTransitionSegment'],
            [PxValidationFindingKind.unknownKey, 'root.animator.flows.[1].streams.[0].steps.[0].outTransitionSegment'],
            [PxValidationFindingKind.unknownKey, 'root.animator.actions.[0].with.whenLeaving'],
        ]);
    });

    it('twice is the same as once — a file in the 1.35 shape is left as it is', () => {
        const once = at134();
        upTimelineFirstFlows(once);
        const twice = JSON.parse(JSON.stringify(once));
        upTimelineFirstFlows(twice);
        expect(twice).toEqual(once);
    });

    it('two steps with the same window on one timeline share one segment', () => {
        const d: Record<string, unknown> = { type: 'svg', animator: {
            timelines: [{ id: 't', outTime: 1000 }],
            flowSteps: [{ id: 'a', flow: 'f', segment: { timeline: 't', inTime: 0, outTime: 500 } }, { id: 'b', flow: 'g', segment: { timeline: 't', inTime: 0, outTime: 500 } }],
        } };
        upTimelineFirstFlows(d);
        expect(rawAnimator(d).timelines).toEqual([{ name: 't', outTime: 1000, segments: [{ name: 'a', inTime: 0, outTime: 500 }] }]);
        expect(rawAnimator(d).flows).toEqual([{ name: 'f', steps: [{ name: 'a', timeline: 't', segment: 'a' }] }, { name: 'g', steps: [{ name: 'b', timeline: 't', segment: 'a' }] }]);
    });

    it('a step name no step has stays a pointer into `default` — reported, never dropped quietly', () => {
        const d: Record<string, unknown> = { type: 'svg', animator: {
            timelines: [{ outTime: 1000 }],
            flowSteps: [{ id: 'a', segment: { inTime: 0, outTime: 500 } }],
            actions: [
                { name: 'flow.goTo', with: { flowStep: 'gone' }, triggers: [{ event: 'click' }] },
                { name: 'flow.next', triggers: [{ event: 'click' }], when: { flowSteps: ['gone'] } },
            ],
        } };
        upTimelineFirstFlows(d);
        expect(rawAnimator(d).actions).toEqual([
            { name: 'flow.goTo', with: { flow: 'default', step: 'gone' }, triggers: [{ event: 'click' }] },
            // an empty `when.flowSteps` would mean every step — the name stays
            { name: 'flow.next', with: { flow: 'default' }, triggers: [{ event: 'click' }], when: { flowSteps: [{ flow: 'default', step: 'gone' }] } },
        ]);
    });

    it('a part of a scroll timeline (not read in 1.34) names a segment that is not written — not read, with a warning, as before', () => {
        const d: Record<string, unknown> = { type: 'svg', animator: {
            timelines: [{ outTime: 1000 }, { id: 'scrolly', type: 'scroll', outTime: 1000 }],
            flowSteps: [{ id: 'a', segment: { inTime: 0, outTime: 500 } }, { id: 'part', segment: { timeline: 'scrolly', inTime: 0, outTime: 500 } }],
        } };
        upTimelineFirstFlows(d);
        expect(rawAnimator(d).timelines).toEqual([{ outTime: 1000, segments: [{ name: 'a', inTime: 0, outTime: 500 }] }, { name: 'scrolly', type: 'scroll', outTime: 1000 }]);
        expect(rawAnimator(d).flows).toEqual([{ name: 'default', steps: [{ name: 'a', timeline: 'default', segment: 'a' }, { name: 'part', timeline: 'scrolly', segment: 'part' }] }]);
        upFlowStreams(d);
        expect(validateDocument(d).errors).toEqual([]);
    });

    it('a timeline no step played (a step of `default` of its own in 1.34) becomes a step of `default`, in timeline order', () => {
        const d: Record<string, unknown> = { type: 'svg', animator: {
            timelines: [{ outTime: 1000 }, { id: 'sun', outTime: 1000 }, { id: 'rain', outTime: 500 }, { id: 'moon', type: 'scroll', outTime: 800 }],
            flowSteps: [{ id: 'drop', segment: { timeline: 'rain', inTime: 0, outTime: 500 } }, { id: 'x', flow: 'other', segment: { timeline: 'rain' } }],
            actions: [{ name: 'flow.goTo', with: { flowStep: 'sun' }, triggers: [{ event: 'click' }] }],
        } };
        upTimelineFirstFlows(d);
        expect(rawAnimator(d).flows).toEqual([
            { name: 'default', steps: [
                { name: 'default', timeline: 'default' }, { name: 'sun', timeline: 'sun' },
                { name: 'drop', timeline: 'rain', segment: 'drop' }, { name: 'moon', timeline: 'moon' },
            ] },
            { name: 'other', steps: [{ name: 'x', timeline: 'rain' }] },
        ]);
        // the go-to to the timeline's own step keeps its step
        expect(rawAnimator(d).actions).toEqual([{ name: 'flow.goTo', with: { flow: 'default', step: 'sun' }, triggers: [{ event: 'click' }] }]);
        upFlowStreams(d);
        const checked = validateDocument(d);
        expect(checked.findings).toEqual([]);
    });
});

describe('1.36 (2026-12-01) — no word for the timeline with no name: a step or a pointer leaves its timeline out', () => {
    it('`"timeline": "default"` (and `""`) is dropped from steps and `timelineSegments` pointers; a named one stays', () => {
        const d: Record<string, unknown> = { type: 'svg', animator: {
            timelines: [{ outTime: 1000, segments: [{ name: 'in', inTime: 0, outTime: 500 }] }, { name: 'sun', outTime: 800 }],
            flows: [{ name: 'f', steps: [{ name: 'a', timeline: 'default', segment: 'in' }, { name: 'b', timeline: '' }, { name: 'c', timeline: 'sun' }] }],
            actions: [{ name: 'timeline.start', with: { timeline: 'default' }, triggers: [{ event: 'click' }] }],
        }, children: [{ type: 'rect', id: 'r', width: 1, height: 1, effects: { show: { when: { timelineSegments: [{ timeline: 'default', segment: 'in' }, { timeline: 'sun' }] } } } }] };
        upTimelineLeftOut(d);
        expect(rawAnimator(d).flows).toEqual([{ name: 'f', steps: [{ name: 'a', segment: 'in' }, { name: 'b' }, { name: 'c', timeline: 'sun' }] }]);
        const children = d['children'];
        expect(Array.isArray(children) && children[0]).toMatchObject({ effects: { show: { when: { timelineSegments: [{ segment: 'in' }, { timeline: 'sun' }] } } } });
        // an action naming none is on every timeline — with two, `default` (the unnamed one only) stays as it was
        expect(rawAnimator(d).actions).toEqual([{ name: 'timeline.start', with: { timeline: 'default' }, triggers: [{ event: 'click' }] }]);
    });

    it('one timeline: an action\'s `default` is dropped too (every timeline is that one); a timeline really called `default` keeps it all', () => {
        const one: Record<string, unknown> = { type: 'svg', animator: {
            timelines: [{ outTime: 1000 }],
            actions: [{ name: 'timeline.pause', with: { timeline: 'default' }, triggers: [{ event: 'click' }] }],
        } };
        upTimelineLeftOut(one);
        expect(rawAnimator(one).actions).toEqual([{ name: 'timeline.pause', with: {}, triggers: [{ event: 'click' }] }]);

        const named: Record<string, unknown> = { type: 'svg', animator: {
            timelines: [{ name: 'default', outTime: 1000 }, { name: 'sun', outTime: 800 }],
            flows: [{ name: 'f', steps: [{ name: 'a', timeline: 'default' }] }],
        } };
        upTimelineLeftOut(named);
        expect(rawAnimator(named).flows).toEqual([{ name: 'f', steps: [{ name: 'a', timeline: 'default' }] }]);
    });

    it('down: a step that leaves its timeline out names `default` again (1.35 required it)', () => {
        const d: Record<string, unknown> = { type: 'svg', animator: { timelines: [{ outTime: 1000 }], flows: [{ name: 'f', steps: [{ name: 'a' }] }] } };
        downTimelineLeftOut(d);
        expect(rawAnimator(d).flows).toEqual([{ name: 'f', steps: [{ name: 'a', timeline: 'default' }] }]);
    });
});

describe('1.37 (2026-12-02) — a change between flow steps is said by its connector\'s `transition`; a jump can blend', () => {
    it('up: an entry\'s `transition.overlap` becomes `duration`; removed keys are left as they are', () => {
        const d: Record<string, unknown> = { type: 'svg', animator: {
            timelines: [{ outTime: 1000, whenLeaving: 'animateToStart', segments: [{ name: 's', inTime: 0, outTime: 500, whenLeaving: 'animateToStart' }] }],
            flows: [{ name: 'f', transition: { overlap: 300, mix: 'nextOnTop' }, steps: [{ name: 'a' }, { name: 'b', segment: 's' }] }],
            actions: [
                { name: 'flow.goTo', with: { flow: 'f', step: 'b', whenLeaving: 'animateToStart', transition: { overlap: 200 } }, triggers: [{ event: 'click' }] },
                { name: 'flow.next', with: { flow: 'f', transition: { overlap: 100, leavingStep: 'holds' } }, triggers: [{ event: 'hoverIn' }] },
                { name: 'flow.goTo', with: { flow: 'f', step: 'a', whenLeaving: 'animateToEnd' }, triggers: [{ event: 'hoverOut' }] },
            ],
        } };
        upLeavingAndStopping(d);
        const a = rawAnimator(d);
        expect(a.timelines).toEqual([{ outTime: 1000, whenLeaving: 'animateToStart', segments: [{ name: 's', inTime: 0, outTime: 500, whenLeaving: 'animateToStart' }] }]);
        expect(a.flows).toEqual([{ name: 'f', transition: { overlap: 300, mix: 'nextOnTop' }, steps: [{ name: 'a' }, { name: 'b', segment: 's' }] }]);
        expect(a.actions).toEqual([
            { name: 'flow.goTo', with: { flow: 'f', step: 'b', whenLeaving: 'animateToStart', transition: { duration: 200 } }, triggers: [{ event: 'click' }] },
            { name: 'flow.next', with: { flow: 'f', transition: { leavingStep: 'holds', duration: 100 } }, triggers: [{ event: 'hoverIn' }] },
            { name: 'flow.goTo', with: { flow: 'f', step: 'a', whenLeaving: 'animateToEnd' }, triggers: [{ event: 'hoverOut' }] },
        ]);
    });

    it('a 1.36 file arrives as 1.37 and validates with no finding; there is no way back (1.36 cannot say when a transition starts)', () => {
        const d = { type: 'svg', animator: { version: '1.36.0', timelines: [{ outTime: 1000 }], flows: [{ name: 'f', steps: [{ name: 'a' }, { name: 'b' }] }],
            actions: [{ name: 'flow.next', with: { flow: 'f', transition: { overlap: 300 } }, triggers: [{ event: 'click' }] }] } };
        const r = to153(d);
        expect(r.applied.map(s => s.to)).toEqual(['1.37', '1.38', '1.40', '1.43', '1.44', '1.46', '1.47', '1.48']);
        expect(rawAnimator(r.doc).actions).toEqual([{ name: 'flow.next', with: { flow: 'f', transition: { duration: 300 } }, triggers: [{ event: 'click' }] }]);
        expect(validateDocument(convertWireDocument(r.doc).doc).findings).toEqual([]);
        const back = downgradeWireDocument(r.doc, { a: 1, b: 36, c: 0 });
        expect(back.ok).toBe(false);
        if (back.ok) return;
        expect(back.blocking.map(s => s.code)).toEqual([PxSchemaChangeCode.oneFromStep, PxSchemaChangeCode.leavingAndStopping]);   // 1.43 goes back: no next or entry here
    });
});

describe('1.39 (2026-12-06) — a local value: `value` on a `byTimeline` entry', () => {
    const at139 = (): Record<string, unknown> => ({
        type: 'svg', animator: { version: '1.39.0', timelines: [{ name: 't1' }, { name: 't2' }] },
        children: [{ type: 'rect', id: 'r', fill: 'blue', animate: { fill: { byTimeline: [
            { timeline: 't2', value: 'red' },
            { timeline: 't1', value: 'green', keyframes: [{ time: 0, value: 'gold' }, { time: 500, value: 'white' }] },
        ] } } }],
    });

    it('it is in the schema — a file with one reads with no finding', () => {
        expect(validateDocument(at139()).errors).toEqual([]);
    });

    it('down to 1.38: a local value becomes one keyframe at time 0; an entry with keyframes keeps them, its value goes', () => {
        const doc = at139();
        downLocalValue(doc);
        const children = doc['children'];
        const rect = Array.isArray(children) && isRecord(children[0]) ? children[0] : {};
        expect(rect['animate']).toEqual({ fill: { byTimeline: [
            { timeline: 't2', keyframes: [{ time: 0, value: 'red' }] },
            { timeline: 't1', keyframes: [{ time: 0, value: 'gold' }, { time: 500, value: 'white' }] },
        ] } });
    });
});

describe('1.40 (2026-12-08) — a file with one timeline needs no names to point at it, named or not', () => {
    const at139 = (): Record<string, unknown> => ({
        type: 'svg', animator: { version: '1.39.0',
            timelines: [{ name: 'intro', outTime: 1000, segments: [{ name: 'in', inTime: 0, outTime: 500 }] }],
            flows: [{ name: 'Flow1', steps: [{ name: 'a', timeline: 'intro', segment: 'in' }] }],
            actions: [{ name: 'timeline.start', with: { timeline: 'intro' }, triggers: [{ event: 'click' }] }],
        },
        children: [{ type: 'rect', id: 'r', fill: 'blue', animate: {
            x: { byTimeline: [{ timeline: 'intro', keyframes: [{ time: 0, value: 0 }, { time: 1000, value: 10 }] }] },
            fill: { byTimeline: [{ timeline: 'intro', value: 'red' }] },
        }, effects: { show: { when: { timelineSegments: [{ timeline: 'intro', segment: 'in' }] } } } }],
    });
    const rectOf = (doc: Record<string, unknown>): Record<string, unknown> => {
        const children = doc['children'];
        return Array.isArray(children) && isRecord(children[0]) ? children[0] : {};
    };

    it('up: its tracks become plain keyframes (a local value — one keyframe at time 0); steps, pointers and actions leave it out', () => {
        const d = at139();
        upOnlyTimeline(d);
        expect(rectOf(d)['animate']).toEqual({
            x: { keyframes: [{ time: 0, value: 0 }, { time: 1000, value: 10 }] },
            fill: { keyframes: [{ time: 0, value: 'red' }] },
        });
        expect(rectOf(d)['effects']).toEqual({ show: { when: { timelineSegments: [{ segment: 'in' }] } } });
        expect(rawAnimator(d).flows).toEqual([{ name: 'Flow1', steps: [{ name: 'a', segment: 'in' }] }]);
        expect(rawAnimator(d).actions).toEqual([{ name: 'timeline.start', with: {}, triggers: [{ event: 'click' }] }]);
    });

    it('up: two timelines, or one with no name — nothing changes', () => {
        const two = at139();
        rawAnimator(two).timelines = [{ name: 'intro', outTime: 1000 }, { name: 'press', outTime: 400 }];
        const before = JSON.stringify(two);
        upOnlyTimeline(two);
        expect(JSON.stringify(two)).toBe(before);
    });

    it('a 1.39 file arrives as 1.40 with no finding; down to 1.39 its plain keyframes are its track again and its steps name it', () => {
        const r = to153(at139());
        expect(r.applied.map(s => s.to)).toEqual(['1.40', '1.43', '1.44', '1.46', '1.47', '1.48']);
        expect(validateDocument(convertWireDocument(r.doc).doc).findings).toEqual([]);
        const back = downgradeWireDocument(r.doc, { a: 1, b: 39, c: 0 });
        assert(back.ok);
        const doc = back.doc;
        assert(isRecord(doc));
        expect(rectOf(doc)['animate']).toEqual({
            x: { byTimeline: [{ timeline: 'intro', keyframes: [{ time: 0, value: 0 }, { time: 1000, value: 10 }] }] },
            fill: { byTimeline: [{ timeline: 'intro', keyframes: [{ time: 0, value: 'red' }] }] },
        });
        expect(rawAnimator(doc).flows).toEqual([{ name: 'Flow1', steps: [{ name: 'a', segment: 'in', timeline: 'intro' }] }]);
    });

    it('down: a file of one timeline with no name, or of several — nothing changes', () => {
        const d: Record<string, unknown> = { type: 'svg', animator: { timelines: [{ outTime: 1000 }], flows: [{ name: 'f', steps: [{ name: 'a' }] }] },
            children: [{ type: 'rect', id: 'r', animate: { x: { keyframes: [{ time: 0, value: 0 }] } } }] };
        const before = JSON.stringify(d);
        downOnlyTimeline(d);
        expect(JSON.stringify(d)).toBe(before);
    });
});

describe('1.41 (2026-12-09) — the step easing `{ "type": "step" }`', () => {
    const at141 = (): Record<string, unknown> => ({
        type: 'svg', animator: { version: '1.41.0', timelines: [{ outTime: 1000 }], definitions: { easings: { snap: { type: 'step' }, soft: [0.4, 0, 0.6, 1] } } },
        children: [{ type: 'rect', id: 'r', animate: {
            x: { keyframes: [{ time: 0, value: 0, easing: { type: 'step' } }, { time: 500, value: 10, easing: 'snap' }, { time: 1000, value: 20 }] },
            y: { keyframes: [{ time: 0, value: 0, easing: 'soft' }, { time: 1000, value: 5 }] },
        } }],
    });
    const animateOf = (doc: Record<string, unknown>): unknown => {
        const children = doc['children'];
        return Array.isArray(children) && isRecord(children[0]) ? children[0]['animate'] : undefined;
    };

    it('it is in the schema — inline and as a named entry, with no finding', () => {
        expect(validateDocument(at141()).errors).toEqual([]);
    });

    it('down to 1.40: a step keyframe holds its value to a hair before the next; the step entries go, curves stay', () => {
        const doc = at141();
        downStepEasing(doc);
        expect(animateOf(doc)).toEqual({
            x: { keyframes: [{ time: 0, value: 0 }, { time: 499.999, value: 0 }, { time: 500, value: 10 }, { time: 999.999, value: 10 }, { time: 1000, value: 20 }] },
            y: { keyframes: [{ time: 0, value: 0, easing: 'soft' }, { time: 1000, value: 5 }] },
        });
        expect(rawAnimator(doc).definitions).toEqual({ easings: { soft: [0.4, 0, 0.6, 1] } });
    });
});

describe('1.42 (2026-12-09) — a keyframed `showOneChild` index', () => {
    const at142 = (index: unknown): Record<string, unknown> => ({
        type: 'svg', animator: { version: '1.42.0', timelines: [{ outTime: 1000 }] },
        children: [{ type: 'g', effects: { showOneChild: { when: { index } } }, children: [{ type: 'rect' }, { type: 'rect' }] }],
    });
    const whenOf = (doc: Record<string, unknown>): unknown => {
        const children = doc['children'];
        const g = Array.isArray(children) && isRecord(children[0]) ? children[0] : {};
        const effects = g['effects'];
        const oneChild = isRecord(effects) ? effects['showOneChild'] : undefined;
        return isRecord(oneChild) ? oneChild['when'] : undefined;
    };

    it('it is in the schema — keyframes as any attribute, with no finding', () => {
        // read as today's file (1.44: `position`)
        expect(validateDocument(convertWireDocument(at142({ keyframes: [{ time: 0, value: 0 }, { time: 500, value: 1, easing: { type: 'step' } }] })).doc).errors).toEqual([]);
    });

    it('down to 1.41: a keyframed index becomes its first value; none — left out; a plain number stays', () => {
        const keyed = at142({ keyframes: [{ time: 0, value: 1 }, { time: 500, value: 0 }] });
        downShowOneChildKeyframes(keyed);
        expect(whenOf(keyed)).toEqual({ index: 1 });
        const empty = at142({ keyframes: [] });
        downShowOneChildKeyframes(empty);
        expect(whenOf(empty)).toEqual({});
        const plain = at142(1);
        downShowOneChildKeyframes(plain);
        expect(whenOf(plain)).toEqual({ index: 1 });
    });
});

describe('1.43 (2026-12-09) — `flow.nextOrEntry` and `flow.previousOrLast`', () => {
    const at142 = (initialStep?: string): Record<string, unknown> => ({
        type: 'svg', animator: { version: '1.42.0', timelines: [{ outTime: 1000, segments: [{ name: 'a', inTime: 0, outTime: 500 }, { name: 'b', inTime: 500, outTime: 1000 }] }],
            flows: [{ name: 'f', ...(initialStep ? { initialStep } : {}), steps: [{ name: 'a', segment: 'a' }, { name: 'b', segment: 'b' }] }],
            actions: [{ name: 'flow.nextOrWrap', with: { flow: 'f' }, triggers: [{ event: 'click' }] }, { name: 'flow.previousOrWrap', with: { flow: 'f' }, triggers: [{ event: 'keyDown' }] }] },
    });

    const namesOf = (doc: unknown): Array<unknown> => {
        const entries = rawAnimator(doc).actions;
        return Array.isArray(entries) ? entries.map(e => isRecord(e) ? e.name : undefined) : [];
    };

    it('up: the words of 1.43 — and the file validates', () => {
        const r = convertWireDocument(at142());
        expect(r.applied.map(s => s.to)).toEqual(['1.43', '1.44', '1.46', '1.47', '1.48', '1.54']);
        expect(namesOf(r.doc)).toEqual(['flow.nextOrEntry', 'flow.previousOrLast']);
        expect(validateDocument(r.doc).findings).toEqual([]);
    });

    it('down: the words back while the flow starts at its first step; refused when it starts later', () => {
        const back = downgradeWireDocument(to153(at142()).doc, { a: 1, b: 42, c: 0 });
        assert(back.ok);
        expect(namesOf(back.doc)).toEqual(['flow.nextOrWrap', 'flow.previousOrWrap']);
        const later = downgradeWireDocument(to153(at142('b')).doc, { a: 1, b: 42, c: 0 });
        expect(later.ok).toBe(false);
    });
});

describe('1.44 (2026-12-09) — Show one child counts from the top: `when.position`', () => {
    const at143 = (): Record<string, unknown> => ({
        type: 'svg', animator: { version: '1.43.0', timelines: [{ outTime: 1000 }],
            definitions: { variables: { roll: { type: 'number', defaultValue: 0 } } },
            bindings: [{ element: '#pic', animateWith: [], showOneChild: { when: { index: 1 } } }] },
        children: [
            { type: 'g', id: 'n', effects: { showOneChild: { when: { index: 0 } } }, children: [{ type: 'rect' }, { type: 'rect' }, { type: 'rect' }] },
            { type: 'g', id: 'k', effects: { showOneChild: { when: { index: { keyframes: [{ time: 0, value: 0 }, { time: 500, value: 2 }] } } } }, children: [{ type: 'rect' }, { type: 'rect' }, { type: 'rect' }] },
            { type: 'g', id: 'v', effects: { showOneChild: { when: { index: '=roll' } } }, children: [{ type: 'rect' }, { type: 'rect' }] },
            { type: 'g', id: 'd', effects: { showOneChild: {} }, children: [{ type: 'rect' }, { type: 'rect' }, { type: 'rect' }, { type: 'rect' }] },
        ],
    });
    const whenOf = (doc: unknown, i: number): unknown => {
        const kids = isRecord(doc) ? doc['children'] : undefined;
        const g = Array.isArray(kids) ? kids[i] : undefined;
        const fx = isRecord(g) ? g['effects'] : undefined;
        const one = isRecord(fx) ? fx['showOneChild'] : undefined;
        return isRecord(one) ? one['when'] : undefined;
    };

    it('up: counted from the other end of its children — a number, keyframes, a binding, the default; a binding with no options loses its index', () => {
        const r = convertWireDocument(at143());
        expect(r.applied.map(s => s.to)).toEqual(['1.44', '1.46', '1.47', '1.48', '1.54']);
        expect([0, 1, 2, 3].map(i => whenOf(r.doc, i))).toEqual([
            { position: 3 },
            { position: { keyframes: [{ time: 0, value: 3 }, { time: 500, value: 1 }] } },
            { position: '=2 - roll' },
            { position: 4 },
        ]);
        expect(rawAnimator(r.doc).bindings).toEqual([{ element: '#pic', animateWith: [], showOneChild: { when: {} } }]);
    });

    it('down: the same count the other way — and a binding with no options is refused', () => {
        const doc = at143();
        flipShowOneChildCount(doc, 'index', 'position');
        flipShowOneChildCount(doc, 'position', 'index');
        expect([0, 1, 3].map(i => whenOf(doc, i))).toEqual([{ index: 0 }, { index: { keyframes: [{ time: 0, value: 0 }, { time: 500, value: 2 }] } }, { index: 0 }]);
        const bound = convertWireDocument(at143()).doc;
        const animator = rawAnimator(bound);
        animator.bindings = [{ element: '#pic', animateWith: [], showOneChild: { when: { position: 2 } } }];
        expect(downgradeWireDocument(bound, { a: 1, b: 43, c: 0 }).ok).toBe(false);
    });

    it('a text without `=` is no formula — left as written both ways, so the check reports it as text', () => {
        const group = (when: Record<string, unknown>): Record<string, unknown> =>
            ({ type: 'g', effects: { showOneChild: { when } }, children: [{ type: 'rect' }, { type: 'rect' }] });
        for (const text of ['var(roll)', 'roll', '2']) {
            const r = convertWireDocument({ type: 'svg', animator: { version: '1.43.0', timelines: [{ outTime: 1000 }],
                definitions: { variables: { roll: { type: 'number', defaultValue: 0 } } } }, children: [group({ index: text })] });
            expect(whenOf(r.doc, 0)).toEqual({ position: text });
            expect(validateDocument(r.doc).findings.map(f => f.kind)).toEqual([PxValidationFindingKind.unionMismatch]);
            const down = { children: [group({ position: text })] };
            flipShowOneChildCount(down, 'position', 'index');
            expect(whenOf(down, 0)).toEqual({ index: text });
        }
    });
});

describe('1.47 (2026-12-15) — one choice of what plays, `stories`; `parked` is gone', () => {
    const at146 = (): Record<string, unknown> => ({ type: 'svg', animator: { version: '1.46.0',
        timelines: [{ name: 'a', outTime: 100, parked: true }, { name: 'b', outTime: 100 }],
        flows: [{ name: 'f', parked: true, steps: [{ name: 's', timeline: 'a' }] }, { name: 'g', steps: [{ name: 't', timeline: 'b' }] }] } });

    it('up: `parked` is dropped from every timeline and flow, and the file validates', () => {
        const r = convertWireDocument(at146());
        expect(r.applied.map(s => s.to)).toEqual(['1.47', '1.48', '1.54']);
        const a = rawAnimator(r.doc);
        expect(a.timelines).toEqual([{ name: 'a', outTime: 100 }, { name: 'b', outTime: 100 }]);
        expect((a.flows as Array<Record<string, unknown>>).map(f => f.parked)).toEqual([undefined, undefined]);
        expect(validateDocument(r.doc).findings).toEqual([]);
    });

    it('down: what the choice plays is said with `parked`; a story of flows and timelines together is refused', () => {
        const flow = { type: 'svg', animator: { version: '1.48.0', playByDefault: { flow: 'g' },
            timelines: [{ name: 'a', outTime: 100 }, { name: 'b', outTime: 100 }],
            flows: [{ name: 'f', steps: [{ name: 's', timeline: 'a' }] }, { name: 'g', steps: [{ name: 't', timeline: 'b' }] }] } };
        const back = downgradeWireDocument(flow, { a: 1, b: 46, c: 0 });
        assert(back.ok);
        const a = rawAnimator(back.doc);
        expect(a.playByDefault).toBeUndefined();
        expect((a.flows as Array<Record<string, unknown>>).map(f => [f.name, f.parked])).toEqual([['f', true], ['g', undefined]]);
        const mixed = { type: 'svg', animator: { version: '1.48.0', playByDefault: { story: 'all' }, stories: [{ name: 'all', flows: ['f'], timelines: ['b'] }],
            timelines: [{ name: 'a', outTime: 100 }, { name: 'b', outTime: 100 }], flows: [{ name: 'f', steps: [{ name: 's', timeline: 'a' }] }] } };
        expect(downgradeWireDocument(mixed, { a: 1, b: 46, c: 0 }).ok).toBe(false);
    });
});


describe('1.50 (2026-12-22) — a step\'s start is an event; every action may be set off by a step\'s moments', () => {
    const to149 = { a: 1, b: 49, c: 0 };
    /** A 1.50 file of the fish whose one entry is `entry`. */
    const at150With = (entry: Record<string, unknown>): Record<string, unknown> => ({
        type: 'svg', viewBox: '0 0 10 10',
        animator: {
            version: '1.50.0',
            timelines: [{ name: 't', outTime: 1000, segments: [{ name: 'stay', inTime: 0, outTime: 500 }, { name: 'right', inTime: 500, outTime: 1000 }] }],
            flows: [{ name: 'fish', steps: [{ name: 'stay', timeline: 't', segment: 'stay' }, { name: 'right', timeline: 't', segment: 'right' }] }],
            actions: [entry],
        },
    });
    const when = { flowStep: { flow: 'fish', step: 'right' } };

    it.each([
        ['a set on a step\'s start', { name: 'variable.set', with: { variable: 'fish', value: 'stay' }, triggers: [{ event: 'flowStep.started' }], when }],
        ['a pause on a step\'s end', { name: 'timeline.pause', with: { timeline: 't' }, triggers: [{ event: 'flowStep.finished' }], when }],
        ['a played segment on a step\'s end', { name: 'timeline.playSegment', with: { timeline: 't', segment: 'stay' }, triggers: [{ event: 'flowStep.finished' }], when }],
    ])('down to 1.49 is REFUSED for %s', (_what, entry) => {
        const r = downgradeWireDocument(at150With(entry), to149);
        expect(r.ok).toBe(false);
        if (r.ok) return;
        expect(r.blocking.map(s => s.code)).toEqual([PxSchemaChangeCode.stepMoments]);
    });

    it('down to 1.49 for a file 1.49 can say — a move and a set on a step\'s end', () => {
        const r = downgradeWireDocument(at150With({ name: 'variable.set', with: { variable: 'fish', value: 'stay' }, triggers: [{ event: 'flowStep.finished' }], when }), to149);
        expect(r.ok).toBe(true);
    });
});

describe('1.51 (2026-12-23) — a keyframe\'s value may be a formula', () => {
    const to150 = { a: 1, b: 50, c: 0 };
    /** A 1.51 file: a square whose fill goes from the swatch `brand` to red, on the default timeline and on `press`. */
    const at151 = (): Record<string, unknown> => ({
        type: 'svg', viewBox: '0 0 10 10',
        animator: {
            version: '1.51.0',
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

    it('down to 1.50: each keyframe\'s formula becomes its value with the defaults; nothing else changes', () => {
        const r = downgradeWireDocument(at151(), to150);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        const out = r.doc as { children: Array<{ animate: { fill: { keyframes: Array<{ value: unknown }>; byTimeline: Array<{ keyframes: Array<{ value: unknown }> }> } } }>; animator: { definitions: { variables: unknown } } };
        const fill = out.children[0].animate.fill;
        expect(fill.keyframes.map(k => k.value)).toEqual(['#2a7fff', '#ff0000']);
        expect(fill.byTimeline[0].keyframes.map(k => k.value)).toEqual(['#ff0000', '#2a7fff']);
        // the variables stay — 1.50 has them
        expect(out.animator.definitions.variables).toBeDefined();
    });
});

describe('1.52 (2026-12-23) — a distance as a scroll timeline\'s last frame, telling the page, a timeline\'s formulas, player.place', () => {
    const to151 = { a: 1, b: 51, c: 0 };
    /** A 1.52 file: a told variable, a clock timeline whose delay is a formula. */
    const at152 = (): Record<string, unknown> => ({
        type: 'svg', viewBox: '0 0 10 10',
        animator: {
            version: '1.52.0',
            timelines: [{ outTime: 1000, delay: '=wait * -1', playbackSpeed: 2 }],
            definitions: { variables: { wait: { type: 'number', defaultValue: 400 }, lit: { type: 'boolean', defaultValue: false, tellPage: true } } },
        },
        children: [{ type: 'rect', width: 10, height: 10 }],
    });

    it('down to 1.51: tellPage dropped, a timeline\'s formula written as its value with the defaults', () => {
        const r = downgradeWireDocument(at152(), to151);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        const animator = (r.doc as { animator: { timelines: Array<Record<string, unknown>>; definitions: { variables: Record<string, Record<string, unknown>> } } }).animator;
        expect(animator.timelines[0].delay).toBe(-400);
        expect(animator.timelines[0].playbackSpeed).toBe(2);
        expect(animator.definitions.variables['lit']).toEqual({ type: 'boolean', defaultValue: false });
    });

    it('down to 1.51: refused for a distance, endless scroll passes, player.place', () => {
        const withScroll = (timeline: Record<string, unknown>): Record<string, unknown> => ({ type: 'svg', viewBox: '0 0 10 10', animator: { version: '1.52.0', timelines: [timeline] }, children: [] });
        expect(downgradeWireDocument(withScroll({ type: 'scroll', outTime: 1000, lastFrameWhen: { scrolledBy: 1300 } }), to151).ok).toBe(false);
        expect(downgradeWireDocument(withScroll({ type: 'scroll', outTime: 1000, iterations: 'infinite' }), to151).ok).toBe(false);
        const placed = { type: 'svg', viewBox: '0 0 10 10', animator: { version: '1.52.0' }, children: [{ type: 'rect', x: '=player.place[0]', width: 1, height: 1 }] };
        expect(downgradeWireDocument(placed, to151).ok).toBe(false);
    });
});

describe('1.53 (2026-12-23) — a time timeline its currentTime moves', () => {
    const to152 = { a: 1, b: 52, c: 0 };
    const at153 = (timeline: Record<string, unknown>): Record<string, unknown> => ({
        type: 'svg', viewBox: '0 0 10 10',
        animator: {
            version: '1.53.0',
            timelines: [timeline],
            definitions: { variables: { step: { type: 'number', defaultValue: 0 } } },
        },
        children: [{ type: 'rect', width: 10, height: 10 }],
    });

    it('validates: a formula on the variables, smoothing in ms', () => {
        expect(validateDocument(at153({ outTime: 1200, currentTime: '=step * 400', smoothing: 300 })).findings).toEqual([]);
        expect(validateDocument(at153({ outTime: 1200, currentTime: '=stage * 400' })).findings.map(f => f.kind)).toEqual([PxValidationFindingKind.missingReference]);
    });

    it('down to 1.52: refused when a time timeline has a currentTime; a lone smoothing dropped', () => {
        expect(downgradeWireDocument(at153({ outTime: 1200, currentTime: '=step * 400' }), to152).ok).toBe(false);
        const r = downgradeWireDocument(at153({ outTime: 1200, smoothing: 300 }), to152);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect((r.doc as { animator: { timelines: Array<Record<string, unknown>> } }).animator.timelines[0]).toEqual({ outTime: 1200 });
    });
});

describe('1.54 (2026-12-28) — a flow holds streams; stories, a choice of a story or a timeline, `timeline.start` … are gone', () => {
    const at153 = () => ({
        type: 'svg', animator: {
            version: '1.53.0', playByDefault: { story: 'all' }, stories: [{ name: 'all', flows: ['fish', 'sea'] }],
            timelines: [{ name: 't', outTime: 1000, delay: 5, whenIdle: 'firstFrame', whenStopped: 'jumpToEnd', whenOutOfView: 'continue', inViewThreshold: 0, inViewDebounce: 0 }, { name: 'u' }],
            flows: [{ name: 'fish', initialStep: 'b', steps: [{ name: 'a', timeline: 't' }, { name: 'b', timeline: 't' }] }, { name: 'sea', steps: [{ name: 'w', timeline: 'u' }] }],
            actions: [{ name: 'timeline.start', triggers: [{ event: 'load' }] }, { name: 'flow.next', with: { flow: 'fish' }, triggers: [{ event: 'click' }] }],
        }, children: [],
    });

    it('up: what 1.54 has no word for is dropped, not converted; a flow\'s steps are its one stream — and the file validates', () => {
        const r = convertWireDocument(at153());
        expect(r.applied.map(st => st.to)).toEqual(['1.54']);
        expect(rawAnimator(r.doc)).toEqual({
            version: PX_WIRE_SCHEMA_VERSION + '.0', timelines: [{ name: 't', outTime: 1000 }, { name: 'u' }],
            flows: [{ name: 'fish', streams: [{ name: 'Stream1', initialStep: 'b', steps: [{ name: 'a', timeline: 't' }, { name: 'b', timeline: 't' }] }] },
                { name: 'sea', streams: [{ name: 'Stream1', steps: [{ name: 'w', timeline: 'u' }] }] }],
            actions: [{ name: 'flow.next', with: { flow: 'fish' }, triggers: [{ event: 'click' }] }],
        });
        expect(validateDocument(r.doc).findings).toEqual([]);
    });

    it('there is no way back', () => {
        const back = downgradeWireDocument(convertWireDocument(at153()).doc, { a: 1, b: 53, c: 0 });
        expect(back.ok).toBe(false);
        if (!back.ok) expect(back.blocking.map(st => st.code)).toEqual([PxSchemaChangeCode.flowStreams]);
    });
});

describe('1.55 and 1.56 (2026-12-29) — ways out of a stream\'s Entry; a step that plays a flow', () => {
    const at = (version: string, step: object, when: object) => ({
        type: 'svg', animator: {
            version, timelines: [{ name: 't', outTime: 1000 }],
            flows: [{ name: 'Show', streams: [{ name: 'Slides', steps: [{ name: 'a', ...step }, { name: 'b', timeline: 't' }] }] }, { name: 'Intro', streams: [{ name: 'S', steps: [{ name: 'c' }] }] }],
            actions: [{ name: 'flow.goTo', with: { flow: 'Show', step: 'b' }, when, triggers: [{ event: 'click' }] }],
        }, children: [],
    });

    it('up: nothing to convert; what each adds validates', () => {
        const old = at('1.54.0', { timeline: 't' }, { flowStep: { flow: 'Show', step: 'a' } });
        const r = convertWireDocument(old);
        expect(r.applied).toEqual([]);
        expect(rawAnimator(r.doc)).toMatchObject({ flows: old.animator.flows, actions: old.animator.actions });
        expect(validateDocument(at('1.56.0', { flow: 'Intro' }, { entry: { flow: 'Show', stream: 'Slides' } })).findings).toEqual([]);
    });

    it('down: a file that uses neither goes back as it is; one that does is refused at the step that added it', () => {
        const plain = at('1.56.0', { timeline: 't' }, { flowStep: { flow: 'Show', step: 'a' } });
        const back = downgradeWireDocument(plain, { a: 1, b: 54, c: 0 });
        expect(back.ok).toBe(true);
        expect(downgradeWireDocument(at('1.56.0', { timeline: 't' }, { entry: { flow: 'Show' } }), { a: 1, b: 55, c: 0 }).ok).toBe(true);
        expect(downgradeWireDocument(at('1.56.0', { timeline: 't' }, { entry: { flow: 'Show' } }), { a: 1, b: 54, c: 0 }).ok).toBe(false);
        expect(downgradeWireDocument(at('1.56.0', { flow: 'Intro' }, {}), { a: 1, b: 55, c: 0 }).ok).toBe(false);
    });
});

describe('1.57 (2026-12-30) — an enum variable', () => {
    const at = (version: string, weather: object) => ({ type: 'svg', animator: { version, definitions: { variables: { weather, size: { type: 'number', defaultValue: 1 } } } }, children: [] });
    const ENUM = { type: 'enum', values: ['sun', 'rain'], defaultValue: 'rain' };

    it('up: nothing to convert; it validates', () => {
        expect(convertWireDocument(at('1.56.0', { type: 'string', defaultValue: 'rain' })).applied).toEqual([]);
        expect(validateDocument(at('1.57.0', ENUM)).findings).toEqual([]);
    });

    it('down: a string with the same default, its values gone; other variables as they are', () => {
        const back = downgradeWireDocument(at('1.57.0', ENUM), { a: 1, b: 56, c: 0 });
        expect(back.ok).toBe(true);
        if (back.ok) expect(rawAnimator(back.doc)['definitions']).toEqual({ variables: { weather: { type: 'string', defaultValue: 'rain' }, size: { type: 'number', defaultValue: 1 } } });
    });
});

describe('1.58 (2027-01-01) — a stream that is a timeline no clock moves', () => {
    const at = (version: string, ...streams: Array<object>) => ({
        type: 'svg', animator: { version, timelines: [{ name: 'Ball', outTime: 100 }, { name: 'Reveal', type: 'scroll', outTime: 100 }], flows: [{ name: 'F', streams }] }, children: [],
    });
    const ball = { name: 'Reveal', steps: [{ name: 'Ball', timeline: 'Ball' }, { name: 'Reveal', timeline: 'Ball' }] };

    it('up: nothing to convert — a step on a scroll timeline stays a step; the new form validates', () => {
        const old = at('1.57.0', { name: 'Stream1', steps: [{ name: 'Reveal', timeline: 'Reveal' }] });
        const r = convertWireDocument(old);
        expect(r.applied).toEqual([]);
        expect(rawAnimator(r.doc)['flows']).toEqual(old.animator.flows);
        expect(validateDocument(at('1.58.0', ball, { timeline: 'Reveal' })).findings).toEqual([]);
    });

    it('down: a stream with one step on that timeline — its names free in its flow', () => {
        const back = downgradeWireDocument(at('1.58.0', ball, { timeline: 'Reveal' }), { a: 1, b: 57, c: 0 });
        expect(back.ok).toBe(true);
        if (back.ok) expect(rawAnimator(back.doc)['flows']).toEqual([{ name: 'F', streams: [ball, { name: 'Reveal2', steps: [{ name: 'Reveal2', timeline: 'Reveal' }] }] }]);
    });
});
