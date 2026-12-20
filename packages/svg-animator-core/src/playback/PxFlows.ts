// @px-area control
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// ============================================================================
// FLOWS (2026-11-22; "states" 11-20, "segments" of one timeline 11-15) — of the steps of one flow exactly one is
// current; the current step plays with the ORDINARY playback on its own timeline (ready · playing · paused · finished).
// Nothing here moves a picture: `PxFlowSwitch` keeps one step's playback live at a time.
//
// | piece | what it does |
// |---|---|
// | `PxFlowControls` | `player.flow` — `goTo` · `next` · `previous` · `nextOrEntry` · `previousOrLast` · `get` · `getAll` |
// | the lever | a component's `flowStep` prop between the component and its player |
// | the checks | a step id used twice (PX1115), a `flow.goTo` naming no step (PX1114) |
//
// Guards (segments design §5.5): an id that does not exist is not read (PX1114); an id used twice — the first wins
// (PX1115); an automatic hop always shows a frame first (no ring of empty steps can spin); a request while a change runs
// goes by that change's `ifInterrupted`, and a next / previous counts from the step last asked for (1.30).
// ============================================================================

import type { PxActionObject, PxActionRule, PxAnimatorRuntimeConfig, PxFlow, PxFlowStepRef, PxStepTransition } from '../format/PxAnimatorTypes';
import type { PxRunLists } from './PxUnits';
import { PxFlowAction, PxStepEvent, flowStepKey, fromStepOf, isFlowAction } from '../format/PxAnimatorConstants';

/** How a move hands over — the connector's `transition` of the file's actions; none: a cut. @public */
export interface PxFlowMoveOptions {
    transition?: PxStepTransition;
}

/** One flow's handle — `player.getFlow(name)`; `player.flow` is the first playing flow's (1.35; `player.flow` steered
 *  every flow until then). The calls are the file's actions on this flow: `flow.goTo` ↔ `goTo(step)`, `flow.next` ↔
 *  `next()`. They steer a flow that plays — on one that does not, nothing (with a warning): `player.playFlows` plays it.
 *  @public */
export interface PxFlowControls {
    /** Goes to the next step — on the last, nothing (1.30). Changes and plays. While a change runs, it counts from the
     *  step the flow is heading to. */
    next(options?: PxFlowMoveOptions): void;
    /** Goes to the previous step — on the first, nothing. */
    previous(options?: PxFlowMoveOptions): void;
    /** As {@link next}, and after the last step the first (1.30). */
    nextOrEntry(options?: PxFlowMoveOptions): void;
    /** As {@link previous}, and before the first step the last (1.30). */
    previousOrLast(options?: PxFlowMoveOptions): void;
    /** Goes to the step `step` (its name); a name the flow does not have is ignored. Going to the current one plays it
     *  again from its start. */
    goTo(step: string, options?: PxFlowMoveOptions): void;
    /** The current step's name — none while the flow does not play. */
    get(): string | undefined;
    /** Its steps' names, in order. */
    getAll(): Array<string>;
}

/** The controls of a flow that does not play — nothing to go to. @internal */
export const NO_FLOW_CONTROLS: PxFlowControls = {
    next: () => {}, previous: () => {}, nextOrEntry: () => {}, previousOrLast: () => {}, goTo: () => {}, get: () => undefined, getAll: () => [],
};

/**
 * A move asked for by a CONDITION — an entry with no triggers — not by an event (2026-12-20). While its transition waits for
 * a moment of the step that plays (`starts`), the move is PENDING: the flow stays where it is, and at that moment `holds` is
 * read again — true: the change starts; false: it is dropped (its entry asks again when its `when` next becomes true). An
 * event's move is never pending: an event cannot be read again, so it is kept. @internal
 */
export interface PxFlowPending {
    /** Its entry's place among the condition entries — of several pending at one moment the first that holds goes. */
    readonly order: number;
    /** Its entry's `when` now: the flow at its step, its condition true. */
    holds(): boolean;
}

/** One flow as its switch is moved (1.35) — the page's handle and the rules speak to it; steps by KEY ({@link flowStepKey}).
 *  `pending`: the move is a condition's ({@link PxFlowPending}) — none: asked for now. @internal */
export interface PxFlowSwitchControls {
    next(transition?: PxStepTransition, pending?: PxFlowPending): void;
    previous(transition?: PxStepTransition, pending?: PxFlowPending): void;
    nextOrEntry(transition?: PxStepTransition, pending?: PxFlowPending): void;
    previousOrLast(transition?: PxStepTransition, pending?: PxFlowPending): void;
    goTo(key: string, transition?: PxStepTransition, pending?: PxFlowPending): void;
    /** The current step's key, as a list of one. */
    get(): Array<string>;
    /** Every step's key, in order. */
    getAll(): Array<string>;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A rule whose action is a flow action. */
function isFlowRule(rule: PxActionRule): rule is PxActionRule & { action: PxFlowAction } {
    return isFlowAction(rule.action);
}

/** Every way the step `stepId` may go on at its end (1.29; 2026-12-04 — branches): the rules with the event `flowStep.finished`, a
 *  flow action and its entry's `when.flowStep` naming it — or none (left out: any step), in the list's order, each with its
 *  `when.condition`. At the step's end the first whose condition holds is taken; none — it holds. @internal */
export function atEndActionsOf(stepId: string, rules: ReadonlyArray<PxActionRule> | undefined): Array<PxActionObject> {
    const out: Array<PxActionObject> = [];
    for (const rule of rules ?? []) {
        if (rule.event !== PxStepEvent.finished || !isFlowRule(rule)) continue;
        const from = fromStepOf(rule);
        if (from !== undefined && from !== stepId) continue;
        const end: PxActionObject = { action: rule.action };
        if (rule.flowStep !== undefined) end.flowStep = rule.flowStep;
        if (rule.flow !== undefined) end.flow = rule.flow;
        if (rule.transition !== undefined) end.transition = rule.transition;
        if (rule.condition !== undefined) end.condition = rule.condition;
        out.push(end);
    }
    return out;
}

/** The first way the step `stepId` goes on at its end, whatever its condition ({@link atEndActionsOf}) — undefined: no
 *  `flowStep.finished` entry is heard there. @public @advanced */
export function atEndActionOf(stepId: string, rules: ReadonlyArray<PxActionRule> | undefined): PxActionObject | undefined {
    return atEndActionsOf(stepId, rules)[0];
}

/** The steps a flow uses a name for twice — each once, as `flow › step` keys; the player plays the first (PX1115). @public @advanced */
export function duplicateFlowStepIds(flows: ReadonlyArray<PxFlow> | undefined): Array<string> {
    const twice: Array<string> = [];
    for (const flow of Array.isArray(flows) ? flows : []) {
        if (!isRecord(flow) || typeof flow.name !== 'string') continue;
        const seen = new Set<string>();
        for (const st of Array.isArray(flow.steps) ? flow.steps : []) {
            if (!isRecord(st) || typeof st.name !== 'string') continue;
            const key = flowStepKey(flow.name, st.name);
            if (seen.has(st.name) && !twice.includes(key)) twice.push(key);
            seen.add(st.name);
        }
    }
    return twice;
}

/** A `flow.goTo` — or an entry's `when.flowStep` (1.33), an element's `show` — naming a step the file does not have; it is
 *  ignored (PX1114). Steps by KEY. @public @advanced */
export interface PxFlowStepReferenceIssue {
    /** The step it names. */
    readonly target: string;
    /** The step it goes on from at its end (`when.flowStep` of a `flowStep.finished` entry); absent — an event's entry. */
    readonly flowStep?: string;
    /** The steps the file has. */
    readonly ids: ReadonlyArray<string>;
}

/** Every `flow.goTo` of the rules (the runtime view's `actionRules`) — and every `when.flowStep`, `showInSteps` — that names
 *  no step of the file (the runtime view's `flowStepViews`). @public @advanced */
export function flowStepReferenceIssues(cfg: Pick<PxAnimatorRuntimeConfig, 'flowStepViews' | 'actionRules'>, showInSteps: ReadonlyArray<string> = []): Array<PxFlowStepReferenceIssue> {
    const ids = (cfg.flowStepViews ?? []).map(st => st.id);
    const unknown = (target: string | undefined): target is string => target !== undefined && !ids.includes(target);
    const issues: Array<PxFlowStepReferenceIssue> = [];
    for (const rule of cfg.actionRules ?? []) {
        // a `when.flowStep` naming no step: the rule waits there for nothing (1.29)
        const at = fromStepOf(rule);
        if (unknown(at)) issues.push({ target: at, ids });
        if (rule.action !== PxFlowAction.goTo || !unknown(rule.flowStep)) continue;
        // a step's end names the step it goes on from — `from`
        const from = rule.event === PxStepEvent.finished ? fromStepOf(rule) : undefined;
        issues.push(from !== undefined ? { target: rule.flowStep, flowStep: from, ids } : { target: rule.flowStep, ids });
    }
    // an element's `show.when.flowSteps` naming no step: never current, so never shown for it (1.31)
    for (const id of showInSteps) if (unknown(id) && !issues.some(i => i.target === id)) issues.push({ target: id, ids });
    return issues;
}

/** What a flow gives the composed api and the triggers: the controls, and the page's lever. @internal */
export interface PxFlowRuntime {
    readonly controls: PxFlowSwitchControls;
    /** A component's `flowSteps` prop: holds the step (its KEY) — the file's rules for this flow are no longer read.
     *  `mount`: the first position — a step that ends is shown at its end without playing, one that repeats plays. */
    hold(key: string, mount: boolean): void;
    /** True while a component holds the step. */
    isHeld(): boolean;
    /** The component let go (its prop gone): the file's rules are read again; nothing moves. */
    release(): void;
    dispose(): void;
}

/** The runtime a lever holds — one flow, or a picture of several (each step goes to its own). Steps by KEY. @internal */
export interface PxFlowHolder {
    hold(key: string, mount: boolean): void;
    release(): void;
}

/** A component's `flowSteps` prop between the component and its player (React, Vue; 1.35): the steps it holds, one per
 *  flow — as KEYS — applied to the player built now and to every rebuild. @internal */
export interface PxFlowLever {
    /** The prop's value — a change goes to the attached player as a request (a cut). */
    set(refs: ReadonlyArray<PxFlowStepRef> | undefined): void;
    /** The flow runtime of the player just built (none: destroyed, or no flow) — the held steps land as at mount. */
    attach(runtime: PxFlowHolder | undefined): void;
}

const keysOf = (refs: ReadonlyArray<PxFlowStepRef> | undefined): ReadonlyArray<string> =>
    (refs ?? []).filter(r => isRecord(r) && typeof r.flow === 'string' && typeof r.step === 'string').map(r => flowStepKey(r.flow, r.step));

/** A lever holding `initial` (the prop's first value) — nothing to hold yet when absent. @internal */
export function createFlowLever(initial?: ReadonlyArray<PxFlowStepRef>): PxFlowLever {
    let held = keysOf(initial);
    let runtime: PxFlowHolder | undefined;
    return {
        set: (next) => {
            const keys = keysOf(next);
            if (keys.length === held.length && keys.every((k, i) => k === held[i])) return;
            held = keys;
            if (!runtime) return;
            if (!held.length) runtime.release();
            else for (const key of held) runtime.hold(key, false);
        },
        attach: (next) => {
            runtime = next;
            if (runtime) for (const key of held) runtime.hold(key, true);
        },
    };
}

/** The components' `flows` / `timelines` props between the component and its player (2026-11-22): the lists now, and a
 *  change handed to the live player, which plans again what runs — the picture stays. @internal */
export interface PxRunLever {
    get(): PxRunLists;
    set(lists: PxRunLists): void;
    attach(rerun: ((lists: PxRunLists) => void) | undefined): void;
}

/** A lever holding `initial` (the props' first values) — a change of no consequence (the same names) is no change. @internal */
export function createRunLever(initial: PxRunLists): PxRunLever {
    let lists = initial;
    let rerun: ((lists: PxRunLists) => void) | undefined;
    const key = (l: PxRunLists): string => JSON.stringify([l.story ?? null, l.flows ?? null, l.timelines ?? null]);
    return {
        get: () => lists,
        set: (next) => { if (key(next) === key(lists)) return; lists = next; rerun?.(lists); },
        attach: (next) => { rerun = next; },
    };
}
