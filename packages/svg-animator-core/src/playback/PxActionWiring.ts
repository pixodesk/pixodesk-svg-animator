// @px-area control
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// ============================================================================
// THE ACTION RULE — which action an event sets off, on every platform. A platform brings a {@link PxActionHost}: how an entry's
// event is heard, how visibility is measured, its frames.
//
// | who hears it | what |
// |---|---|
// | `wirePlayerActions` | the player's own entries — `variable.set`, `timeline.playSegment` — once for the whole picture |
// | `wireTriggers` | the playback actions by the state rule, and the gate — once for a flow (`PxFlowPlayback`: one state, one answer), or a timeline |
// | `wireMoves` | one stream's connectors — wired AFTER its flow's playback, which answers an event first (`PxFlowEar`) |
// | all | an entry's `when` (its step, its condition), the step moments, the entries with no trigger |
// ============================================================================

import {
    PxFlowAction, PxStepEvent, PxTimelineAction, PxTriggerAction, PxTriggerIssueKind, PxTriggerList, PxVariableAction, fromStepOf, isFlowAction,
    isPlaybackAction, isPlayersAction, isStepEvent, resolveActions, resolveGate, resolveTriggers, triggerActionFor, triggerIssues, triggerKeys, type PxTriggerEventSpec, type PxWhenFinished,
} from '../format/PxAnimatorConstants';
import type { PxAnimatorRuntimeConfig, PxConditionSources, PxFlatAction, PxFlatCondition } from '../format/PxAnimatorTypes';
import { isConditionTrue, variableSetValueOf, type PxVariableValue } from '../variables/PxFormula';
import { PxDiagnosticCode } from './PxDiagnosticCode';
import { PxDiagnosticKind, type PxDiagnostics } from './PxDiagnostics';
import type { PxFlowEar, PxPlaybackPresser } from './PxFlowPlayback';
import type { PxFlowPending, PxFlowRuntime } from './PxFlows';
import { createVisibilityGate, type PxVisibilityMeter } from './PxVisibilityGate';

/** What the platform brings to the action rule. @internal */
export interface PxActionHost {
    /** Hears the event of one entry, where it says, and presses: `direct` — a person's own act (a click, a key), which never waits
     *  for the gate; not: `load`, the document being ready. `event`: what came, the same object for every entry that hears it.
     *  Returns the undo. One entry that cannot be heard is reported here and never stops the others. */
    listen(spec: PxTriggerEventSpec, press: (direct: boolean, event?: object) => void): () => void;
    /** How visibility is measured — none: the gate stays open. */
    readonly meter?: PxVisibilityMeter;
    readonly raf: (cb: () => void) => void;
}

/** What a `timeline.playSegment` action asks the player (1.35) — a play request: `timeline` none, the one with no name. @internal */
export type PxPlaySegmentRequest = (timeline: string | undefined, segment: string) => void;

/** Where the flows are (2026-12-21) — every flow that plays, read by whoever hears an action with a step limit (`when.flowStep`):
 *  an action of one flow (or the player's) may wait for a step of another. @internal */
export interface PxStepsView {
    /** The current step of every flow that plays (their KEYS), or a stream's Entry (`flowEntryKey`, 1.55) — as they were when the event `e` came: read ONCE per
     *  event, by the first listener, before any entry acts on it (2026-12-08: a toggle drawn as two go-tos on one click fired
     *  both — the first moved the flow, the second read the new step and moved it back). No event (`load`, a condition): now. */
    stepsWhen(e?: object): ReadonlyArray<string>;
    /** Told after any flow moves. */
    onStepChange?(listener: () => void): () => void;
    /** Told as any flow's step reaches its natural end (its key) — before its ways on are read. */
    onStepFinished?(listener: (flowStep: string) => void): () => void;
    /** Told as any flow's step begins to play (its key, 1.50) — its change's hand-over begins, or its flow starts. */
    onStepStarted?(listener: (flowStep: string) => void): () => void;
}

/** A step's moment, told for the step `flowStep`: the entries of `actions` set off by `event` there (their `when.flowStep`;
 *  none: any step), whose condition holds now — in the file's order. */
function actionsAtMoment<R extends Pick<PxFlatAction, 'event' | 'from' | 'condition'>>(actions: ReadonlyArray<R>, event: PxStepEvent, flowStep: string,
    holds: (condition: string) => boolean): Array<R> {
    return actions.filter(r => {
        const from = fromStepOf(r);
        return r.event === event && (from === undefined || from === flowStep) && (r.condition === undefined || holds(r.condition));
    });
}

/** Tells `act` each entry of `rules` at a step's moments (1.50: its start; its end) — what `steps` tells. Returns the undos. */
function hearMoments<R extends Pick<PxFlatAction, 'event' | 'from' | 'condition'>>(actions: ReadonlyArray<R>, steps: PxStepsView,
    holds: (condition: string) => boolean, act: (action: R, flowStep: string) => void): Array<() => void> {
    const undo: Array<() => void> = [];
    const at = (event: PxStepEvent) => (flowStep: string): void => { for (const r of actionsAtMoment(actions, event, flowStep, holds)) act(r, flowStep); };
    if (steps.onStepStarted && actions.some(r => r.event === PxStepEvent.started)) undo.push(steps.onStepStarted(at(PxStepEvent.started)));
    if (steps.onStepFinished && actions.some(r => r.event === PxStepEvent.finished)) undo.push(steps.onStepFinished(at(PxStepEvent.finished)));
    return undo;
}

/** A {@link PxStepsView} over `now` — the steps of every flow that plays, as they are. @internal */
export function stepsViewOf(now: () => ReadonlyArray<string>, onStepChange?: PxStepsView['onStepChange'], onStepFinished?: PxStepsView['onStepFinished'],
    onStepStarted?: PxStepsView['onStepStarted']): PxStepsView {
    let seenEvent: object | undefined;
    let seen: ReadonlyArray<string> = [];
    return {
        stepsWhen: e => {
            if (e === undefined) return now();
            if (e !== seenEvent) { seenEvent = e; seen = [...now()]; }
            return seen;
        },
        ...(onStepChange ? { onStepChange } : {}),
        ...(onStepFinished ? { onStepFinished } : {}),
        ...(onStepStarted ? { onStepStarted } : {}),
    };
}

/** The diagnostic each kind of trigger problem is reported as. */
function triggerIssueCode(kind: PxTriggerIssueKind): PxDiagnosticCode {
    switch (kind) {
        case PxTriggerIssueKind.collision: return PxDiagnosticCode.triggerEventConflict;
        case PxTriggerIssueKind.eventNotAllowed: return PxDiagnosticCode.triggerEventNotAllowed;
        case PxTriggerIssueKind.resumeExtra:
        case PxTriggerIssueKind.resumeMissing: return PxDiagnosticCode.triggerResumeDiffers;
    }
}

/** What `triggerIssues` finds in the actions — a disallowed event, a named resume list that differs, a collision. @internal */
export function reportTriggerProblems(config: PxAnimatorRuntimeConfig, report: PxDiagnostics): void {
    for (const issue of triggerIssues(config.flatActions)) report.warn(PxDiagnosticKind.usage, triggerIssueCode(issue.kind), issue);
}

/** `variable.set` (1.49): the value worked out now (a `random()` rolls again each run), handed to the variables — a held one
 *  goes to the app instead (`setFromFile`). */
function variableSetter(sources: PxConditionSources | undefined): (variable: string | undefined, value: PxVariableValue | undefined) => void {
    const read = (name: string): ReturnType<PxConditionSources['read']> => sources?.read(name);
    let setSerial = 0;
    return (variable, value) => {
        if (variable === undefined || value === undefined || !sources?.setFromFile) return;
        const now = variableSetValueOf(value, read, 'variable.set#' + variable + '#' + setSerial++);
        if (now !== undefined) sources.setFromFile(variable, now);
    };
}

/**
 * THE PLAYER'S OWN ENTRIES (2026-12-21) — `variable.set` and `timeline.playSegment` (core's `actionOwnerOf`): no flow's,
 * heard ONCE for the whole picture, whatever plays first (a scroll timeline wires no triggers) and whatever the story's
 * order (given to the first unit until then, an entry at a later flow's step was never heard). Wired BEFORE the flows'
 * listeners — on one element and one event they run first, so the moves read the new values; its condition watcher is
 * told first too. A step limit is read from every flow (`steps`). Returns the disposer.
 * @internal
 */
export function wirePlayerActions(
    host: PxActionHost,
    config: PxAnimatorRuntimeConfig,
    sources: PxConditionSources | undefined,
    steps: PxStepsView,
    playSegment: PxPlaySegmentRequest | undefined,
): () => void {
    const cleanups: Array<() => void> = [];
    const dispose = (): void => { for (const undo of cleanups.splice(0)) undo(); };
    const actions = (config.flatActions ?? []).filter(isPlayersAction);
    const watched = (config.flatConditions ?? []).filter(isPlayersAction);
    const read = (name: string): ReturnType<PxConditionSources['read']> => sources?.read(name);
    const isAtStep = (from: string | undefined): boolean => from === undefined || steps.stepsWhen().includes(from);
    const setVariable = variableSetter(sources);
    const act = (action: Pick<PxFlatAction, 'name' | 'variable' | 'value' | 'timeline' | 'segment'>): void => {
        if (action.name === PxVariableAction.set) setVariable(action.variable, action.value);
        else if (action.name === PxTimelineAction.playSegment && action.segment !== undefined) playSegment?.(action.timeline, action.segment);
    };

    // on a page event: its sets, then its segments — while a flow is at its step (as when the event came), its condition true
    const trigger = resolveTriggers(actions);
    const fire = (key: string, e?: object): void => {
        const spec = trigger.specs.get(key);
        if (spec?.from !== undefined && !steps.stepsWhen(e).includes(spec.from)) return;
        if (spec?.condition !== undefined && !isConditionTrue(spec.condition, read)) return;
        for (const v of trigger.variables) if (v.key === key) setVariable(v.variable, v.value);
        if (playSegment) for (const s of trigger.segments) if (s.keys.includes(key)) playSegment(s.timeline, s.segment);
    };

    // a step's moments — its start (1.50), its end: its sets and segments, before the flows' reactions (told first); at its
    // end before its ways on are read (the flow tells us first)
    cleanups.push(...hearMoments(actions.filter(r => isStepEvent(r.event)), steps, condition => isConditionTrue(condition, read), r => act(r)));

    // the entries with no triggers: each acts at the moment its `when` becomes true
    const holdsNow = (action: PxFlatCondition): boolean => isAtStep(action.from) && isConditionTrue(action.condition, read);
    if (watched.length) cleanups.push(watchConditions(watched, { actOnStart: sources?.actOnStart !== false, act, holdsNow, sources, onStepChange: steps.onStepChange, raf: host.raf }));

    for (const key of triggerKeys(trigger)) {
        const spec = trigger.specs.get(key);
        if (spec) cleanups.push(host.listen(spec, (_direct, e) => fire(key, e)));
    }
    return dispose;
}

/** What a playback is wired with beside its config. @internal */
export interface PxTriggerWiringOptions {
    readonly sources?: PxConditionSources;
    /** Where every flow is — none: no step is current. */
    readonly steps?: PxStepsView;
    /** What a finished playback shows now — none: as the config's `whenFinished` says. */
    readonly whenFinished?: () => PxWhenFinished;
    /** The flow's connectors beside this playback: told of each event first, and of a pause or a stop. */
    readonly ear?: PxFlowEar;
}

/**
 * The listeners, the gate and the state rule over one playback — a flow's (`PxFlowPlayback`), or a single timeline's. Its connectors
 * are {@link wireMoves}'s, the player's own entries {@link wirePlayerActions}'s. Returns the disposer.
 * @internal
 */
export function wireTriggers(host: PxActionHost, executor: PxPlaybackPresser, config: PxAnimatorRuntimeConfig, o: PxTriggerWiringOptions = {}): () => void {
    const { sources, ear, steps = stepsViewOf(() => []) } = o;
    // Everything attached below registers its own undo here, so one call detaches it all.
    const cleanups: Array<() => void> = [];
    const dispose = (): void => { for (const undo of cleanups.splice(0)) undo(); };
    const ownActions = (config.flatActions ?? []).filter(r => isPlaybackAction(r.name));
    const trigger = resolveTriggers(ownActions);

    // Permission to run, for every document and whatever starts it. Leaving and returning are the executor's buttons.
    const gateAction = resolveGate(config);
    const gate = createVisibilityGate(gateAction, {
        leaveView: () => executor.leaveView(gateAction.outOfView),
        returnToView: () => executor.returnToView(),
    }, host.meter);
    cleanups.push(() => gate.dispose());

    const configured = resolveActions(config).whenFinished;
    const whenFinished = o.whenFinished ?? ((): PxWhenFinished => configured);
    /** A variable's value now — none without the player's variables (only a formula of constants is true then). */
    const read = (name: string): ReturnType<PxConditionSources['read']> => sources?.read(name);
    /** A flow is at the step `from` (its key) — any flow that plays (2026-12-21); none named: any step. */
    const isAtStep = (from: string | undefined): boolean => from === undefined || steps.stepsWhen().includes(from);
    /** A watched entry's `when` now: a flow at its step (none named: any), and its condition true. */
    const holdsNow = (action: PxFlatCondition): boolean => isAtStep(action.from) && isConditionTrue(action.condition, read);

    /** A start the gate may hold: it presses its button only if the playback is still as it was asked for — page code may have started
     *  it meanwhile (2026-12-22: a play request started its timeline at once and again as the new plan's gate opened), or moved it. */
    const startWhenLetThrough = (direct: boolean, press: () => void): void => {
        const askedIn = executor.state();
        gate.requestStart(direct, () => { if (executor.state() === askedIn) press(); });
    };

    /** An entry's action — what an event would do. */
    const perform = (action: Pick<PxFlatAction, 'name'>): void => {
        switch (action.name) {
            case PxTriggerList.startPlayback: startWhenLetThrough(false, () => executor.startPlayback()); break;
            case PxTriggerList.playPlayback: startWhenLetThrough(false, () => executor.playPlayback()); break;
            case PxTriggerList.resumePlayback: executor.resumePlayback(); break;
            case PxTriggerList.pausePlayback: executor.pausePlayback(); break;
            case PxTriggerList.stopPlayback: executor.stopPlayback(); break;
        }
    };

    /** The state rule (core's `triggerActionFor`): the player's state picks the lists an event is read
     *  from — off · playing · paused · finished · returning. `direct` is a pointer interaction — it never waits out
     *  the gate; a resume never does either (a paused playback was seen). `cause` — the event that set it off: a
     *  step limit is read as the flow was when that event arrived (`stepsWhen`). */
    const fire = (event: string, direct: boolean, cause?: object): void => {
        const spec = trigger.specs.get(event);
        ear?.note(cause);
        // an entry limited to a step (`when.flowStep`, 1.38) holds only while a flow is at it — as it was when the event came
        const at = steps.stepsWhen(cause);
        if (spec?.from !== undefined && !at.includes(spec.from)) return;
        // and only while its `when.condition` is true (1.33)
        if (spec?.condition !== undefined && !isConditionTrue(spec.condition, read)) return;
        switch (triggerActionFor(trigger, executor.state(), event, whenFinished())) {
            case PxTriggerAction.startPlayback: startWhenLetThrough(direct, () => executor.startPlayback()); break;
            case PxTriggerAction.playPlayback: startWhenLetThrough(direct, () => executor.playPlayback()); break;
            case PxTriggerAction.resumePlayback: executor.resumePlayback(); break;
            case PxTriggerAction.pausePlayback: executor.pausePlayback(); ear?.silence(cause); break;
            case PxTriggerAction.stopPlayback: executor.stopPlayback(); ear?.silence(cause); break;
        }
    };

    // the entries with no triggers (1.33, D5): each acts at the moment its `when` becomes true
    const watched = (config.flatConditions ?? []).filter(r => isPlaybackAction(r.name));
    if (watched.length) cleanups.push(watchConditions(watched, { actOnStart: sources?.actOnStart !== false, act: perform, holdsNow, sources, onStepChange: steps.onStepChange, raf: host.raf }));

    // a step's moments (1.50) — its start, its end, of any flow: as a page event would do it. At its end the step's playback is still
    // telling: a button pressed now would find it neither playing nor finished — it is pressed on the next frame
    let disposed = false;
    cleanups.push(() => { disposed = true; });
    cleanups.push(...hearMoments(ownActions.filter(r => isStepEvent(r.event)), steps, condition => isConditionTrue(condition, read), r => {
        if (r.event === PxStepEvent.finished) host.raf(() => { if (!disposed) perform(r); });
        else perform(r);
    }));

    // one listener per entry — a bare word on the whole picture as before, an event object where it says (2026-11-15)
    for (const key of triggerKeys(trigger)) {
        const spec = trigger.specs.get(key);
        if (spec) cleanups.push(host.listen(spec, (direct, e) => fire(key, direct, e)));
    }

    return dispose;
}

/**
 * One stream's connectors over its switch (2026-11-22; apart from the playback, which is its flow's, 1.54). `ear`: the flow's playback
 * — an event it paused or stopped by, or that found it paused, moves nothing (none: always heard). Returns the disposer.
 *
 * | the stream stands at | what moves it |
 * |---|---|
 * | a step | the connectors from it, and from any step |
 * | its Entry (1.55) | those from its Entry only — with no trigger: the switch reads them as the stream starts |
 * | nowhere: the step that plays it is not on (1.56) | nothing |
 * @internal
 */
export function wireMoves(host: PxActionHost, flows: PxFlowRuntime, config: PxAnimatorRuntimeConfig, steps: PxStepsView, sources?: PxConditionSources, ear?: PxFlowEar): () => void {
    const cleanups: Array<() => void> = [];
    const dispose = (): void => { for (const undo of cleanups.splice(0)) undo(); };
    const ownActions = (config.flatActions ?? []).filter(r => isFlowAction(r.name));
    const trigger = resolveTriggers(ownActions, (config.flowStepViews ?? []).map(s => s.id));
    const read = (name: string): ReturnType<PxConditionSources['read']> => sources?.read(name);
    const ownKeys = flows.controls.getAll();
    /** Whether a connector from `from` (none: any step) leads on from where the streams stand, `at`. */
    const isFrom = (from: string | undefined, at: ReadonlyArray<string>): boolean => {
        if (from !== undefined && !at.includes(from)) return false;
        return (flows.entryKey !== undefined && from === flows.entryKey) || ownKeys.some(key => at.includes(key));
    };
    /** The steps an entry already moved a flow from during `movedEvent` — a step takes ONE move per event, the first entry from
     *  it that holds, in the file's order (2026-12-09: Shift + key up matched both entries from `charge`; both moved it). */
    let movedEvent: object | undefined;
    let movedFrom = new Set<string>();
    const stepsWhen = (e: object | undefined): ReadonlyArray<string> => {
        if (e !== undefined && e !== movedEvent) { movedEvent = e; movedFrom = new Set(); }
        return steps.stepsWhen(e);
    };
    const holdsNow = (action: PxFlatCondition): boolean => isFrom(action.from, steps.stepsWhen()) && isConditionTrue(action.condition, read);

    /** An entry's move — a component holding the step keeps the flow where it is. `pending`: a move set off by a condition
     *  (2026-12-20) — while its transition waits, the switch reads `when` again at its moment. */
    const perform = (action: Pick<PxFlatAction, 'name' | 'flowStep' | 'transition'>, pending: PxFlowPending | undefined): void => {
        if (flows.isHeld()) return;
        const { controls } = flows;
        switch (action.name) {
            case PxFlowAction.goTo: if (action.flowStep !== undefined) controls.goTo(action.flowStep, action.transition, pending); break;
            case PxFlowAction.next: controls.next(action.transition, pending); break;
            case PxFlowAction.previous: controls.previous(action.transition, pending); break;
            case PxFlowAction.nextOrEntry: controls.nextOrEntry(action.transition, pending); break;
            case PxFlowAction.previousOrLast: controls.previousOrLast(action.transition, pending); break;
        }
    };

    const fire = (event: string, cause?: object): void => {
        // the steps as the event found them, read before anything it does — and whether the flow hears it
        const at = stepsWhen(cause);
        if (ear && !ear.hears(cause)) return;
        const spec = trigger.specs.get(event);
        if (!isFrom(spec?.from, at) || (spec?.from !== undefined && movedFrom.has(spec.from))) return;
        if (spec?.condition !== undefined && !isConditionTrue(spec.condition, read)) return;
        // it moves a flow from its step: no other entry from that step moves it on this event
        if (cause && spec?.from !== undefined) movedFrom.add(spec.from);
        for (const s of trigger.flows) if (s.keys.includes(event)) perform(s, undefined);
    };

    // the entries with no triggers (1.33, D5) — on a paused flow read again as it carries on; the ways out of Entry are the switch's
    const watched = (config.flatConditions ?? []).filter(r => isFlowAction(r.name) && (flows.entryKey === undefined || r.from !== flows.entryKey));
    if (watched.length) cleanups.push(watchConditions(watched, {
        actOnStart: sources?.actOnStart !== false, act: (action, order) => perform(action, { order, holds: () => holdsNow(action) }), holdsNow, sources,
        onStepChange: steps.onStepChange, raf: host.raf,
        ...(ear ? { isWaiting: () => !ear.hears(), onCarryOn: listener => ear.onCarryOn(listener) } : {}),
    }));

    // a step's moments (1.50) — its start, its end, of any flow. A move at the end of one of its OWN flow's steps (or of any, none
    // named) is that step's way on — the flow switch's
    const ownSteps = (config.flowStepViews ?? []).map(v => v.id);
    const isWayOn = (r: PxFlatAction): boolean => {
        const from = fromStepOf(r);
        return r.event === PxStepEvent.finished && (from === undefined || ownSteps.includes(from));
    };
    cleanups.push(...hearMoments(ownActions.filter(r => isStepEvent(r.event) && !isWayOn(r)), steps, condition => isConditionTrue(condition, read), (r, flowStep) => {
        // a go-to the step that just started would start it again, and again
        if (r.event === PxStepEvent.started && r.name === PxFlowAction.goTo && r.flowStep === flowStep) return;
        if (isFrom(undefined, steps.stepsWhen())) perform(r, undefined);
    }));

    for (const key of triggerKeys(trigger)) {
        const spec = trigger.specs.get(key);
        if (spec) cleanups.push(host.listen(spec, (_direct, e) => fire(key, e)));
    }
    return dispose;
}

/** What {@link watchConditions} watches with. */
interface PxConditionWatch {
    /** An entry already true when wired acts (not in a rebuild). */
    readonly actOnStart: boolean;
    /** Gets the entry's place in `actions` — the order of its pending move (2026-12-20). */
    act(action: PxFlatCondition, order: number): void;
    holdsNow(action: PxFlatCondition): boolean;
    readonly sources: PxConditionSources | undefined;
    readonly onStepChange: ((listener: () => void) => () => void) | undefined;
    readonly raf: (cb: () => void) => void;
    /** Nothing is read while true (a paused flow) — read again as `onCarryOn` tells. */
    isWaiting?(): boolean;
    onCarryOn?(listener: () => void): () => void;
}

/**
 * The entries with no triggers (1.33, D5): each acts at the moment its `when` becomes true — the condition turns true, or the
 * flow arrives at one of its steps with the condition already true. Checked on the next frame after a variable or the step
 * changes — so two entries that are always true cannot spin: at most one act per frame, the others wait for the next.
 * Returns the undo.
 */
function watchConditions(actions: ReadonlyArray<PxFlatCondition>, w: PxConditionWatch): () => void {
    const holding = actions.map(() => false);
    let first = true;
    let scheduled = false;
    let disposed = false;
    const check = (): void => {
        scheduled = false;
        if (disposed || w.isWaiting?.()) return;
        for (let i = 0; i < actions.length; i++) {
            const now = w.holdsNow(actions[i]);
            const acts = now && !holding[i] && (w.actOnStart || !first);
            holding[i] = now;
            if (acts) {
                w.act(actions[i], i);
                // one act per frame: what it changed is read on the next
                schedule();
                break;
            }
        }
        first = false;
    };
    const schedule = (): void => {
        if (scheduled || disposed) return;
        scheduled = true;
        w.raf(check);
    };
    const undo = [w.sources?.onChange(schedule), w.onStepChange?.(schedule), w.onCarryOn?.(schedule)];
    schedule();
    return () => {
        disposed = true;
        for (const u of undo) u?.();
    };
}
