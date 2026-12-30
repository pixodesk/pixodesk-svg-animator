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

import type { PxActionObject, PxFlatAction, PxAnimatorRuntimeConfig, PxFlow, PxFlowStepRef, PxStepTransition } from '../format/PxAnimatorTypes';
import type { PxRunLists } from './PxUnits';
import { PxFlowAction, PxStepEvent, flowEntryOfKey, flowStepKey, fromStepOf, isFlowAction, streamsOfFlow } from '../format/PxAnimatorConstants';

/** How a move hands over — the connector's `transition` of the file's actions; none: a cut. @public */
export interface PxFlowMoveOptions {
    transition?: PxStepTransition;
}

/** How one stream goes from step to step — a part of {@link PxStreamHandle}. The calls are the file's actions: `flow.goTo` ↔
 *  `goTo(step)`, `flow.next` ↔ `next()`. They steer a flow that plays — on one that does not, nothing (with a warning):
 *  `player.playFlow` plays it. @public */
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

/** The five buttons of a flow (1.54) — its one playback: every stream of it does it. @public */
export interface PxPlaybackButtons {
    /** Plays from the start — every stream from its first step; the flow's `delay` is waited again. */
    start(): void;
    /** Starts, or carries on after a pause — nothing while it plays. */
    play(): void;
    /** Ends the playback: every stream is back at its first step, at once — a flow of one timeline as its `whenStopped` says. */
    stop(): void;
    /** Freezes the picture — until it carries on, no connector moves a stream; the page's own `goTo` still does. */
    pause(): void;
    /** Carries on from there. */
    resume(): void;
}

/** One stream of a flow — `player.getFlow(f).getStream(name)` (1.54): its moves. It has no buttons: a flow starts, stops and pauses
 *  as a whole ({@link PxFlowHandle}). @public */
export interface PxStreamHandle extends PxFlowControls {}

/** One flow — `player.getFlow(name)`; `player.flow` and `getFlow()`: the flow that plays (1.54).
 *
 *  | call | does |
 *  |---|---|
 *  | `start()` · `play()` · `stop()` · `pause()` · `resume()` | the flow's one playback — every stream of it does it |
 *  | `goTo(step)` | the stream that holds the step goes to it — a step's name is unique in its flow |
 *  | `getStream(name)` | one stream |
 *  | `next()` · `previous()` · `nextOrEntry()` · `previousOrLast()` · `get()` | its only stream's; a flow with several has no step of its own to go on from — nothing, with a warning |
 *  | `getAll()` | every step's name, stream by stream |
 *  @public */
export interface PxFlowHandle extends PxPlaybackButtons, PxFlowControls {
    /** One of its streams by its `name` — no name: its only one; `undefined` for a name it does not have. */
    getStream(name?: string): PxStreamHandle | undefined;
    /** Its streams' names, in order. */
    getStreams(): Array<string>;
}

/** The handle of a flow that does not play — nothing to press, nothing to go to. @internal */
export const NO_FLOW_CONTROLS: PxFlowHandle = {
    start: () => {}, play: () => {}, stop: () => {}, pause: () => {}, resume: () => {},
    next: () => {}, previous: () => {}, nextOrEntry: () => {}, previousOrLast: () => {}, goTo: () => {}, get: () => undefined, getAll: () => [],
    getStream: () => undefined, getStreams: () => [],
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

/** One stream as its switch is moved (1.35) — the page's handle and the actions speak to it; steps by KEY ({@link flowStepKey}).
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

/** An action whose action is a flow action. */
function isFlatFlowAction(action: PxFlatAction): action is PxFlatAction & { name: PxFlowAction } {
    return isFlowAction(action.name);
}

/** Every way the step `stepId` may go on at its end (1.29; 2026-12-04 — branches): the actions with the event `flowStep.finished`, a
 *  flow action and its entry's `when.flowStep` naming it — or none (left out: any step), in the list's order, each with its
 *  `when.condition`. At the step's end the first whose condition holds is taken; none — it holds. @internal */
export function atEndActionsOf(stepId: string, actions: ReadonlyArray<PxFlatAction> | undefined): Array<PxActionObject> {
    const out: Array<PxActionObject> = [];
    for (const action of actions ?? []) {
        if (action.event !== PxStepEvent.finished || !isFlatFlowAction(action)) continue;
        const from = fromStepOf(action);
        if (from !== undefined && from !== stepId) continue;
        const end: PxActionObject = { name: action.name };
        if (action.flowStep !== undefined) end.flowStep = action.flowStep;
        if (action.flow !== undefined) end.flow = action.flow;
        if (action.transition !== undefined) end.transition = action.transition;
        if (action.condition !== undefined) end.condition = action.condition;
        out.push(end);
    }
    return out;
}

/** The first way the step `stepId` goes on at its end, whatever its condition ({@link atEndActionsOf}) — undefined: no
 *  `flowStep.finished` entry is heard there. @public @advanced */
export function atEndActionOf(stepId: string, actions: ReadonlyArray<PxFlatAction> | undefined): PxActionObject | undefined {
    return atEndActionsOf(stepId, actions)[0];
}

/** The steps a flow uses a name for twice — each once, as `flow › step` keys; the player plays the first (PX1115). @public @advanced */
export function duplicateFlowStepIds(flows: ReadonlyArray<PxFlow> | undefined): Array<string> {
    const twice: Array<string> = [];
    for (const flow of Array.isArray(flows) ? flows : []) {
        if (!isRecord(flow) || typeof flow.name !== 'string') continue;
        const seen = new Set<string>();
        // a step's name is unique in the whole flow, whatever stream it is in (1.54)
        for (const st of streamsOfFlow(flow).flatMap(stream => Array.isArray(stream.steps) ? stream.steps : [])) {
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

/** Every `flow.goTo` of the actions (the runtime view's `flatActions`) — and every `when.flowStep`, `showInSteps` — that names
 *  no step of the file (the runtime view's `flowStepViews`). @public @advanced */
export function flowStepReferenceIssues(cfg: Pick<PxAnimatorRuntimeConfig, 'flowStepViews' | 'flatActions'>, showInSteps: ReadonlyArray<string> = []): Array<PxFlowStepReferenceIssue> {
    const ids = (cfg.flowStepViews ?? []).map(st => st.id);
    // a stream's Entry (1.55) is no step: `timelineIssues` checks what it names
    const unknown = (target: string | undefined): target is string => target !== undefined && !flowEntryOfKey(target) && !ids.includes(target);
    const issues: Array<PxFlowStepReferenceIssue> = [];
    for (const action of cfg.flatActions ?? []) {
        // a `when.flowStep` naming no step: the action waits there for nothing (1.29)
        const at = fromStepOf(action);
        if (unknown(at)) issues.push({ target: at, ids });
        if (action.name !== PxFlowAction.goTo || !unknown(action.flowStep)) continue;
        // a step's end names the step it goes on from — `from`
        const from = action.event === PxStepEvent.finished ? fromStepOf(action) : undefined;
        issues.push(from !== undefined ? { target: action.flowStep, flowStep: from, ids } : { target: action.flowStep, ids });
    }
    // an element's `show.when.flowSteps` naming no step: never current, so never shown for it (1.31)
    for (const id of showInSteps) if (unknown(id) && !issues.some(i => i.target === id)) issues.push({ target: id, ids });
    return issues;
}

/** What a flow gives the composed api and the triggers: the controls, and the page's lever. @internal */
export interface PxFlowRuntime {
    readonly controls: PxFlowSwitchControls;
    /** A component's `flowSteps` prop: holds the step (its KEY) — the file's actions for this flow are no longer read.
     *  `mount`: the first position — a step that ends is shown at its end without playing, one that repeats plays. */
    hold(key: string, mount: boolean): void;
    /** True while a component holds the step. */
    isHeld(): boolean;
    /** The component let go (its prop gone): the file's actions are read again; nothing moves. */
    release(): void;
    dispose(): void;
    /** The key of the stream's Entry (1.55) — none: it has no ways out of its own, and starts at its first step. */
    readonly entryKey?: string;
}

/** The runtime a lever holds — one flow, or a picture of several (each step goes to its own). Steps by KEY. @internal */
export interface PxFlowHolder {
    hold(key: string, mount: boolean): void;
    release(): void;
}

/** A component's `flowSteps` prop between the component and its player (React, Vue; 1.35): the steps it holds, one per
 *  stream — as KEYS — applied to the player built now and to every rebuild. @internal */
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

/** The components' `flow` / `timelines` props between the component and its player (2026-11-22): the lists now, and a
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
    const key = (l: PxRunLists): string => JSON.stringify([l.flow ?? null, l.timelines ?? null]);
    return {
        get: () => lists,
        set: (next) => { if (key(next) === key(lists)) return; lists = next; rerun?.(lists); },
        attach: (next) => { rerun = next; },
    };
}
