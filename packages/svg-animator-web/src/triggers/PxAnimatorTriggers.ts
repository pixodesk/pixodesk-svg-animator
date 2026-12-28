// @px-area control
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

import {
    PxDiagnosticCode,
    PxDiagnosticKind,
    PxTriggerAction,
    PxTriggerEvent,
    PxTriggerIssueKind,
    type PxAnimatorRuntimeConfig,
    type PxDiagnostics,
    type PxPlaybackListeners,
    type PxPlayExecutor,
    PxFlowAction,
    PxTimelineAction,
    PxTriggerList,
    PxVariableAction,
    PxStepEvent,
    type PxFlatAction,
    type PxFlatCondition,
    type PxVariableValue,
} from '@pixodesk/svg-animator-core';
import { duplicateFlowStepIds, ensurePlayExecutor, fromStepOf, isConditionTrue, isFlowAction, isPlayersAction, isStepEvent, resolveActions, resolveGate, resolveTriggers, flowStepReferenceIssues, variableSetValueOf, triggerActionFor, triggerIssues, triggerKeys, type PxConditionSources, type PxFlowPending, type PxFlowRuntime, type PxTriggerEventSpec } from '@pixodesk/svg-animator-core/engine';
import { describeFlowStepKey } from '@pixodesk/svg-animator-core/internal';
import { createDiagnostics } from '@pixodesk/svg-animator-core/internal';
import type { PxEngineAnimationPlayerApi } from '../shared/PxAnimatorWebTypes';
import { webRaf } from '../shared/PxWebRaf';
import { createVisibilityGate } from './PxVisibilityGate';

/** What a `timeline.playSegment` action asks the player (1.35) — a play request: `timeline` none, the one with no name. @internal */
export type PxPlaySegmentRequest = (timeline: string | undefined, segment: string) => void;

/** Where the flows are (2026-12-21) — every flow that plays, read by whoever hears an action with a step limit (`when.flowStep`):
 *  an action of one flow (or the player's) may wait for a step of another. @internal */
export interface PxStepsView {
    /** The current step of every flow that plays (their KEYS) — as they were when the DOM event `e` came: read ONCE per
     *  event, by the first listener, before any entry acts on it (2026-12-08: a toggle drawn as two go-tos on one click fired
     *  both — the first moved the flow, the second read the new step and moved it back). No event (`load`, a condition): now. */
    stepsWhen(e?: Event): ReadonlyArray<string>;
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
    let seenEvent: Event | undefined;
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

/**
 * Wires a document's triggers to its root element.
 *
 * The triggers say only WHEN: event lists — the five buttons `timeline.start`, `timeline.play`, `timeline.stop`,
 * `timeline.pause` and `timeline.resume` (derived unless the file names it) — over the events `load`, `hoverIn`,
 * `hoverOut`, `click`, each list naming only the events it can use. Which list an event is read from is the STATE RULE,
 * core's `triggerActionFor`. Every problem `triggerIssues` finds is reported — a disallowed event (ignored), a named
 * `timeline.resume` list that differs from the derivation (honoured), two lists reacting to one event in the same state.
 * An absent triggers block, like an EMPTY one, lists nothing — only the api drives it.
 *
 * HOW is the timeline's `actions` block, performed by the player's one executor, shared with the api's
 * `timeline.start()` / `timeline.stop()`, so a click and a `player.timeline.start()` do exactly the same thing. The visibility gate
 * (`actions.outOfView`, `inViewThreshold`, `inViewDebounce`) decides whether it may RUN, whatever
 * started it; only `load` waits for it — a hover or a click is aimed at something the reader sees. Leaving the screen
 * presses the executor's real buttons (1.26): the state and the callbacks follow.
 *
 * @param api The engine api to wire; the executor is attached to it as `playExecutor`.
 * @param config The document's runtime view (`getAnimatorConfig(doc)`): the action triggers, the actions and the gate numbers.
 * @returns A disposer that detaches every listener, observer and timer this call attached
 *   (review §14). `createSvgAnimationPlayer` ties it to `destroy()`. Call it yourself before re-arming an
 *   element you wired by hand — otherwise the old listeners stay live next to the new ones.
 * @public
 */
export function setupAnimationTriggers(
    api: PxEngineAnimationPlayerApi,
    config: PxAnimatorRuntimeConfig,
    diag?: PxDiagnostics,
    playbackListeners?: PxPlaybackListeners
): () => void {
    return setupEngineTriggers(api, config, diag, playbackListeners, undefined);
}

/** {@link setupAnimationTriggers} with what the conditions read (1.33, `when.condition`) — what the engines call with their
 *  callbacks' `conditionSources`. @internal */
export function setupEngineTriggers(
    api: PxEngineAnimationPlayerApi,
    config: PxAnimatorRuntimeConfig,
    diag: PxDiagnostics | undefined,
    playbackListeners: PxPlaybackListeners | undefined,
    sources: PxConditionSources | undefined,
): () => void {
    // Public export, so the channel is optional and falls back to the console (review §5).
    const report = diag ?? createDiagnostics(undefined, '[PxAnimator]');
    reportTriggerProblems(config, report);
    for (const issue of flowStepReferenceIssues(config)) report.warn(PxDiagnosticKind.document, PxDiagnosticCode.flowStepNotFound, issue);
    for (const key of duplicateFlowStepIds(config.flows)) report.warn(PxDiagnosticKind.document, PxDiagnosticCode.flowStepIdDuplicate, describeFlowStepKey(key));

    const root = api.getRootElement();
    if (!root) {
        report.warn(PxDiagnosticKind.host, PxDiagnosticCode.triggersNoRoot);
        return () => {};
    }
    const executor = ensurePlayExecutor(api, config, webRaf);
    // attached BEFORE anything below can press a button: a `load` trigger fires right here when the document is complete
    if (playbackListeners) executor.setListeners(playbackListeners);
    const steps = stepsViewOf(() => api.flowRuntime?.controls.get() ?? []);
    // the player's own entries first — on one element and one event their listeners come first (the moves read the new values)
    const detachPlayers = wirePlayerActions(root, config, report, sources, steps, undefined);
    const detachOwn = wireTriggers(root, executor, api.flowRuntime, config, report, sources, steps);
    return () => { detachOwn(); detachPlayers(); };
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

/** One listener for the entry `key` — `load`: the document being ready; any other: its event, where it says. One entry
 *  that cannot be wired never stops the others (2026-12-08: `"element": "#"` stopped the whole player). */
function listenForKey(spec: PxTriggerEventSpec, root: Element, report: PxDiagnostics, cleanups: Array<() => void>,
    fire: (direct: boolean, e?: Event) => void): void {
    if (spec.event === PxTriggerEvent.load) {
        // The only event the gate may hold: nobody interacted, so there is nothing to honour at once — the gate plays when
        // enough is on screen (after the debounce).
        const onLoad = (): void => fire(false);
        if (document.readyState === 'complete') {
            onLoad();
        } else {
            window.addEventListener('load', onLoad, { once: true });
            cleanups.push(() => window.removeEventListener('load', onLoad));
        }
        return;
    }
    try {
        cleanups.push(listenFor(spec, root, root.ownerDocument, report, e => fire(true, e)));
    } catch {
        report.warn(PxDiagnosticKind.document, PxDiagnosticCode.triggerElementNotFound, spec.element ?? spec.selector ?? spec.event);
    }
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
    root: Element,
    config: PxAnimatorRuntimeConfig,
    report: PxDiagnostics,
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
    const fire = (key: string, e?: Event): void => {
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
    if (watched.length) cleanups.push(watchConditions(watched, sources?.actOnStart !== false, action => act(action), holdsNow, sources, steps.onStepChange));

    for (const key of triggerKeys(trigger)) {
        const spec = trigger.specs.get(key);
        if (spec) listenForKey(spec, root, report, cleanups, (_direct, e) => fire(key, e));
    }
    return dispose;
}

/**
 * The listeners, the gate and the state rule over one executor (2026-11-22) — what {@link setupAnimationTriggers} wires
 * for one engine, and a flow wires once over its switch (the current step's playback). `flows`: the flow the
 * `flow.*` actions move — none for a player of one timeline. `steps`: where every flow is (none: `flows` alone). The player's
 * own entries are not heard here — {@link wirePlayerActions}. Returns the disposer.
 * @internal
 */
export function wireTriggers(
    root: Element,
    executor: PxPlayExecutor,
    flows: PxFlowRuntime | undefined,
    config: PxAnimatorRuntimeConfig,
    report: PxDiagnostics,
    sources?: PxConditionSources,
    steps: PxStepsView = stepsViewOf(() => flows?.controls.get() ?? []),
): () => void {
    // Everything attached below registers its own undo here, so one call detaches it all.
    const cleanups: Array<() => void> = [];
    const dispose = (): void => { for (const undo of cleanups.splice(0)) undo(); };
    // the player's own entries are the player's (`wirePlayerActions`)
    const ownActions = (config.flatActions ?? []).filter(r => !isPlayersAction(r));
    const trigger = resolveTriggers(ownActions, (config.flowStepViews ?? []).map(s => s.id));

    // Permission to run, for every document and whatever starts it. Leaving and returning are the executor's buttons.
    const gateAction = resolveGate(config);
    const gate = createVisibilityGate(root, gateAction, {
        leaveView: () => executor.leaveView(gateAction.outOfView),
        returnToView: () => executor.returnToView(),
    });
    cleanups.push(() => gate.dispose());

    const whenFinished = resolveActions(config).whenFinished;
    /** A variable's value now — none without the player's variables (only a formula of constants is true then). */
    const read = (name: string): ReturnType<PxConditionSources['read']> => sources?.read(name);
    /** A flow is at the step `from` (its key) — any flow that plays (2026-12-21); none named: any step. */
    const isAtStep = (from: string | undefined): boolean => from === undefined || steps.stepsWhen().includes(from);
    /** The steps an entry already moved a flow from during `movedEvent` — a step takes ONE move per event, the first entry from
     *  it that holds, in the file's order (2026-12-09: Shift + key up matched both entries from `charge`; both moved it). */
    let movedEvent: Event | undefined;
    let movedFrom = new Set<string>();
    /** The flows' steps when the DOM event `e` arrived (`PxStepsView.stepsWhen`). */
    const stepsWhen = (e: Event | undefined): ReadonlyArray<string> => {
        if (e !== undefined && e !== movedEvent) { movedEvent = e; movedFrom = new Set(); }
        return steps.stepsWhen(e);
    };
    /** A watched entry's `when` now: a flow at its step (none named: any), and its condition true. */
    const holdsNow = (action: PxFlatCondition): boolean => isAtStep(action.from) && isConditionTrue(action.condition, read);

    /** An entry's action — what an event would do; a component holding the step keeps the flow where it is. `pending`: a move
     *  set off by a condition (2026-12-20) — while its transition waits, the switch reads `when` again at its moment. */
    const perform = (action: Pick<PxFlatAction, 'name' | 'flowStep' | 'transition' | 'behavior' | 'jumpTransition'>, pending: PxFlowPending | undefined): void => {
        const moves = flows && !flows.isHeld() ? flows : undefined;
        switch (action.name) {
            case PxFlowAction.goTo: if (action.flowStep !== undefined) moves?.controls.goTo(action.flowStep, action.transition, pending); break;
            case PxFlowAction.next: moves?.controls.next(action.transition, pending); break;
            case PxFlowAction.previous: moves?.controls.previous(action.transition, pending); break;
            case PxFlowAction.nextOrEntry: moves?.controls.nextOrEntry(action.transition, pending); break;
            case PxFlowAction.previousOrLast: moves?.controls.previousOrLast(action.transition, pending); break;
            case PxTriggerList.startPlayback: gate.requestStart(false, () => executor.startPlayback()); break;
            case PxTriggerList.playPlayback: gate.requestStart(false, () => executor.playPlayback()); break;
            case PxTriggerList.resumePlayback: executor.resumePlayback(); break;
            case PxTriggerList.pausePlayback: executor.pausePlayback(); break;
            case PxTriggerList.stopPlayback: executor.stopPlayback(action.behavior, action.jumpTransition); break;
            // the player's own (`wirePlayerActions`) never come here
            case PxTimelineAction.playSegment:
            case PxVariableAction.set: break;
        }
    };
    /** A watched entry's action — a move handed over as pending. */
    const act = (action: PxFlatCondition, order: number): void => perform(action, { order, holds: () => holdsNow(action) });

    /** The state rule (core's `triggerActionFor`): the player's state picks the lists an event is read
     *  from — off · playing · paused · finished · returning. `direct` is a pointer interaction — it never waits out
     *  the gate; a resume never does either (a paused playback was seen). `domEvent` — the DOM event that set it off: a
     *  step limit is read as the flow was when that event arrived (`stepsWhen`). */
    const fire = (event: string, direct: boolean, domEvent?: Event): void => {
        const spec = trigger.specs.get(event);
        // an entry limited to a step (`when.flowStep`, 1.38) holds only while a flow is at it — as it was when the event came
        const steps = stepsWhen(domEvent);
        if (spec?.from !== undefined && (!steps.includes(spec.from) || movedFrom.has(spec.from))) return;
        // and only while its `when.condition` is true (1.33)
        if (spec?.condition !== undefined && !isConditionTrue(spec.condition, read)) return;
        // it moves a flow from its step: no other entry from that step moves it on this event
        if (domEvent && spec?.from !== undefined && trigger.flows.some(s => s.keys.includes(event))) movedFrom.add(spec.from);
        // the flow actions first — unless a component holds the step (its `flowStep` prop)
        if (flows && !flows.isHeld()) {
            for (const s of trigger.flows) {
                if (!s.keys.includes(event)) continue;
                // the connector's hand-over travels with it
                const transition = s.transition;
                if (s.name === PxFlowAction.next) flows.controls.next(transition);
                else if (s.name === PxFlowAction.previous) flows.controls.previous(transition);
                else if (s.name === PxFlowAction.nextOrEntry) flows.controls.nextOrEntry(transition);
                else if (s.name === PxFlowAction.previousOrLast) flows.controls.previousOrLast(transition);
                else if (s.flowStep !== undefined) flows.controls.goTo(s.flowStep, transition);
            }
        }
        // a start the gate held presses its button only if the playback is still as the event found it — page code may have
        // started it meanwhile (2026-12-22: a play request started its timeline at once and again as the new plan's gate opened)
        const firedIn = executor.state();
        const startWhenLetThrough = (press: () => void): void => gate.requestStart(direct, () => { if (executor.state() === firedIn) press(); });
        switch (triggerActionFor(trigger, firedIn, event, whenFinished)) {
            case PxTriggerAction.startPlayback: startWhenLetThrough(() => executor.startPlayback()); break;
            case PxTriggerAction.playPlayback: startWhenLetThrough(() => executor.playPlayback()); break;
            case PxTriggerAction.resumePlayback: executor.resumePlayback(); break;
            case PxTriggerAction.pausePlayback: executor.pausePlayback(); break;
            // an entry's own manner and jump (`behavior`, `jumpTransition`)
            case PxTriggerAction.stopPlayback: executor.stopPlayback(spec?.behavior, spec?.jumpTransition); break;
        }
    };

    // the entries with no triggers (1.33, D5): each acts at the moment its `when` becomes true
    const watched = (config.flatConditions ?? []).filter(r => !isPlayersAction(r));
    if (watched.length) cleanups.push(watchConditions(watched, sources?.actOnStart !== false, (action, order) => act(action, order), holdsNow, sources, steps.onStepChange));

    // a step's moments (1.50) — its start, its end, of any flow: a playback or a flow action, as a page event would do it. A flow
    // action at the end of one of its OWN flow's steps (or of any, none named) is that step's way on — the flow switch's
    const ownSteps = (config.flowStepViews ?? []).map(v => v.id);
    const isWayOn = (r: PxFlatAction): boolean => {
        const from = fromStepOf(r);
        return r.event === PxStepEvent.finished && isFlowAction(r.name) && (from === undefined || ownSteps.includes(from));
    };
    const momentActions = ownActions.filter(r => isStepEvent(r.event) && !isWayOn(r));
    cleanups.push(...hearMoments(momentActions, steps, condition => isConditionTrue(condition, read), (r, flowStep) => {
        // a go-to the step that just started would start it again, and again
        if (r.event === PxStepEvent.started && r.name === PxFlowAction.goTo && r.flowStep === flowStep) return;
        perform(r, undefined);
    }));

    // one listener per entry — a bare word on the whole picture as before, an event object where it says (2026-11-15)
    for (const key of triggerKeys(trigger)) {
        const spec = trigger.specs.get(key);
        if (spec) listenForKey(spec, root, report, cleanups, (direct, e) => fire(key, direct, e));
    }

    return dispose;
}

/**
 * The entries with no triggers (1.33, D5): each acts at the moment its `when` becomes true — the condition turns true, or the
 * flow arrives at one of its steps with the condition already true. Checked on the next frame after a variable or the step
 * changes — so two entries that are always true cannot spin: at most one act per frame, the others wait for the next.
 * `actOnStart`: an entry already true when wired acts (not in a rebuild). `act` gets the entry's place in `actions` — the
 * order of its pending move (2026-12-20). Returns the undo.
 */
function watchConditions(
    actions: ReadonlyArray<PxFlatCondition>,
    actOnStart: boolean,
    act: (action: PxFlatCondition, order: number) => void,
    holdsNow: (action: PxFlatCondition) => boolean,
    sources: PxConditionSources | undefined,
    onStepChange: ((listener: () => void) => () => void) | undefined,
): () => void {
    const holding = actions.map(() => false);
    let first = true;
    let scheduled = false;
    let disposed = false;
    const check = (): void => {
        scheduled = false;
        if (disposed) return;
        for (let i = 0; i < actions.length; i++) {
            const now = holdsNow(actions[i]);
            const acts = now && !holding[i] && (actOnStart || !first);
            holding[i] = now;
            if (acts) {
                act(actions[i], i);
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
        webRaf(check);
    };
    const undo = [sources?.onChange(schedule), onStepChange?.(schedule)];
    schedule();
    return () => {
        disposed = true;
        for (const u of undo) u?.();
    };
}

/** The DOM event an entry listens to; hover is `pointerover` / `pointerout` on a part, `mouseenter` / `mouseleave` on
 *  the whole picture. */
function domEventOf(event: PxTriggerEvent): string | undefined {
    switch (event) {
        case PxTriggerEvent.click: return 'click';
        case PxTriggerEvent.pointerDown: return 'pointerdown';
        case PxTriggerEvent.pointerUp: return 'pointerup';
        case PxTriggerEvent.keyDown: return 'keydown';
        case PxTriggerEvent.keyUp: return 'keyup';
        case PxTriggerEvent.hoverIn: return 'pointerover';
        case PxTriggerEvent.hoverOut: return 'pointerout';
        case PxTriggerEvent.load: return undefined;
    }
}

const isHover = (event: PxTriggerEvent): boolean => event === PxTriggerEvent.hoverIn || event === PxTriggerEvent.hoverOut;
const isKey = (event: PxTriggerEvent): boolean => event === PxTriggerEvent.keyDown || event === PxTriggerEvent.keyUp;

/** The entry's `with`: every field it names must be the event's (`metaOrCtrlKey`: ⌘ or Ctrl, whichever is down). Each
 *  field read by its name — a listed set (2026-11-15). */
function matchesFilter(spec: PxTriggerEventSpec, e: Event): boolean {
    const f = spec.filter;
    if (!f) return true;
    const keyed = e instanceof KeyboardEvent ? e : undefined;
    const mouse = e instanceof MouseEvent ? e : undefined;
    const ctrl = keyed?.ctrlKey ?? mouse?.ctrlKey ?? false;
    const shift = keyed?.shiftKey ?? mouse?.shiftKey ?? false;
    const alt = keyed?.altKey ?? mouse?.altKey ?? false;
    const meta = keyed?.metaKey ?? mouse?.metaKey ?? false;
    if (f.key !== undefined && keyed?.key !== f.key) return false;
    if (f.code !== undefined && keyed?.code !== f.code) return false;
    if (f.ctrlKey !== undefined && ctrl !== f.ctrlKey) return false;
    if (f.shiftKey !== undefined && shift !== f.shiftKey) return false;
    if (f.altKey !== undefined && alt !== f.altKey) return false;
    if (f.metaKey !== undefined && meta !== f.metaKey) return false;
    if (f.metaOrCtrlKey !== undefined && (meta || ctrl) !== f.metaOrCtrlKey) return false;
    return true;
}

/** A key event counts while the picture is in view and no text field has the focus. */
function keyCounts(root: Element, e: Event): boolean {
    const target = e.target;
    if (target instanceof HTMLElement && (target.isContentEditable || target instanceof HTMLInputElement
        || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement)) return false;
    const r = root.getBoundingClientRect();
    const view = root.ownerDocument.defaultView;
    const w = view?.innerWidth ?? 0, h = view?.innerHeight ?? 0;
    return r.bottom > 0 && r.right > 0 && r.top < h && r.left < w;
}

/** The bare id of an `element` reference (`#id`-spelled). */
const bareId = (ref: string): string => ref.startsWith('#') ? ref.slice(1) : ref;

/** An `element` with no id (`#`, '') or an empty `selector` — an unfinished trigger: it names nothing. */
function namesNothing(spec: PxTriggerEventSpec): boolean {
    return (spec.element !== undefined && !bareId(spec.element).trim()) || (spec.selector !== undefined && !spec.selector.trim());
}

/** The element `spec` is heard on that contains `node` — by the page selector, or the picture's element id — or null. */
function placeOf(spec: PxTriggerEventSpec, root: Element, node: EventTarget | null): Element | null {
    if (!(node instanceof Element)) return null;
    if (spec.selector !== undefined) {
        try { return node.closest(spec.selector); } catch { return null; }
    }
    if (spec.element !== undefined) {
        const id = bareId(spec.element);
        // no id: no element (every element with no id would match)
        if (!id) return null;
        for (let el: Element | null = node; el && el !== root.parentElement; el = el.parentElement) if (el.id === id) return el;
    }
    return null;
}

/** The entry's filter names a modifier key — ⌘, Ctrl, Shift, Alt. */
function namesModifierKeys(spec: PxTriggerEventSpec): boolean {
    const f = spec.filter;
    return !!f && (f.ctrlKey !== undefined || f.shiftKey !== undefined || f.altKey !== undefined || f.metaKey !== undefined || f.metaOrCtrlKey !== undefined);
}

/** A hover in WITH modifier keys (2026-12-07): it fires once the pointer is in AND the keys are held — whichever comes second —
 *  once each time they come to hold together. The keys are read from the page's key events and from the pointer's moves inside
 *  (they carry the keys too — a picture in a frame without the keyboard focus). */
interface HoverInWithKeys {
    enter(e: Event): void;
    leave(): void;
    /** A key or a pointer move while inside. */
    recheck(e: Event): void;
}

function hoverInWithKeys(spec: PxTriggerEventSpec, press: (e: Event) => void): HoverInWithKeys {
    let inside = false;
    let holds = false;
    const update = (e: Event): void => {
        const now = inside && matchesFilter(spec, e);
        if (now && !holds) press(e);
        holds = now;
    };
    return {
        enter: e => { inside = true; update(e); },
        leave: () => { inside = false; holds = false; },
        recheck: e => { if (inside) update(e); },
    };
}

/** Attaches the listener for one entry and returns its undo. The whole picture: the root's own events (hover as
 *  enter / leave, an out only after an in, as before); a key: the page; an element of the picture or of the page:
 *  delegated, found with `closest`. */
function listenFor(spec: PxTriggerEventSpec, root: Element, page: Document, report: PxDiagnostics, press: (e: Event) => void): () => void {
    const type = domEventOf(spec.event);
    if (!type) return () => {};
    // an element with no id, an empty selector (2026-12-08): not found — heard nowhere, never the whole picture
    if (namesNothing(spec)) {
        report.warn(PxDiagnosticKind.document, PxDiagnosticCode.triggerElementNotFound, spec.element ?? spec.selector ?? '');
        return () => {};
    }
    if (isKey(spec.event)) {
        const onKey = (e: Event): void => { if (keyCounts(root, e) && matchesFilter(spec, e)) press(e); };
        page.addEventListener(type, onKey);
        return () => page.removeEventListener(type, onKey);
    }
    const withKeys = spec.event === PxTriggerEvent.hoverIn && namesModifierKeys(spec) ? hoverInWithKeys(spec, press) : undefined;
    if (spec.element === undefined && spec.selector === undefined) {
        if (withKeys) {
            const onEnter = (e: Event): void => withKeys.enter(e);
            const onLeave = (): void => withKeys.leave();
            const onRecheck = (e: Event): void => withKeys.recheck(e);
            root.addEventListener('mouseenter', onEnter);
            root.addEventListener('mouseleave', onLeave);
            root.addEventListener('pointermove', onRecheck);
            page.addEventListener('keydown', onRecheck);
            page.addEventListener('keyup', onRecheck);
            return () => {
                root.removeEventListener('mouseenter', onEnter);
                root.removeEventListener('mouseleave', onLeave);
                root.removeEventListener('pointermove', onRecheck);
                page.removeEventListener('keydown', onRecheck);
                page.removeEventListener('keyup', onRecheck);
            };
        }
        if (isHover(spec.event)) {
            // An OUT may only follow an IN. A `mouseleave` with no preceding `mouseenter` happens when the pointer is
            // already over the element at load and then moves away — and a stop on `hoverOut` with a rewinding stop
            // would start the animation running backwards.
            let entered = false;
            const onEnter = (e: Event): void => { entered = true; if (spec.event === PxTriggerEvent.hoverIn && matchesFilter(spec, e)) press(e); };
            const onLeave = (e: Event): void => { if (entered && spec.event === PxTriggerEvent.hoverOut && matchesFilter(spec, e)) press(e); };
            root.addEventListener('mouseenter', onEnter);
            root.addEventListener('mouseleave', onLeave);
            return () => { root.removeEventListener('mouseenter', onEnter); root.removeEventListener('mouseleave', onLeave); };
        }
        const onEvent = (e: Event): void => { if (matchesFilter(spec, e)) press(e); };
        root.addEventListener(type, onEvent);
        return () => root.removeEventListener(type, onEvent);
    }
    if (spec.element !== undefined && !root.querySelector('#' + cssEscape(bareId(spec.element)))) {
        report.warn(PxDiagnosticKind.document, PxDiagnosticCode.triggerElementNotFound, spec.element);
    }
    // an element of the picture (inside the root) or of the page (anywhere): one delegated listener
    const host: EventTarget = spec.selector !== undefined ? page : root;
    if (withKeys) {
        // in and out of the place (moving inside it is neither), the keys and the moves while in
        const crossing = (e: Event): Element | null => {
            const place = placeOf(spec, root, e.target);
            const related = e instanceof MouseEvent ? e.relatedTarget : null;
            return place && !(related instanceof Node && place.contains(related)) ? place : null;
        };
        const onOver = (e: Event): void => { if (crossing(e)) withKeys.enter(e); };
        const onOut = (e: Event): void => { if (crossing(e)) withKeys.leave(); };
        const onRecheck = (e: Event): void => withKeys.recheck(e);
        host.addEventListener('pointerover', onOver);
        host.addEventListener('pointerout', onOut);
        host.addEventListener('pointermove', onRecheck);
        page.addEventListener('keydown', onRecheck);
        page.addEventListener('keyup', onRecheck);
        return () => {
            host.removeEventListener('pointerover', onOver);
            host.removeEventListener('pointerout', onOut);
            host.removeEventListener('pointermove', onRecheck);
            page.removeEventListener('keydown', onRecheck);
            page.removeEventListener('keyup', onRecheck);
        };
    }
    const onEvent = (e: Event): void => {
        const place = placeOf(spec, root, e.target);
        if (!place) return;
        if (isHover(spec.event)) {
            const related = e instanceof MouseEvent ? e.relatedTarget : null;
            if (related instanceof Node && place.contains(related)) return;   // moving inside it is no hover in or out
        }
        if (matchesFilter(spec, e)) press(e);
    };
    host.addEventListener(type, onEvent);
    return () => host.removeEventListener(type, onEvent);
}

function cssEscape(id: string): string {
    return typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(id) : id;
}
