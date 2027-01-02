// @px-area config
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// ============================================================================
// Wire CONSTANTS and schema-free helpers.
//
// Split out of `PxAnimatorTypes` so that code needing only an enum does not drag the
// SCHEMA ENGINE in with it. `PxAnimatorTypes` builds ~31 schema declarations at module
// scope through curried `implementsInterface<T>()(px.object(...))` calls, which no
// minifier can treat as side-effect-free — so a single value import from it pulls in
// `PxSchema` plus every declaration.
//
// That is exactly what happened: `PxDefinitions` imported `PxLoopExtend` (one small const)
// and the pre-rendered player builds ended up carrying 14 KB of validation code they never
// call.
//
// RULE: nothing in this file may import a VALUE from `PxAnimatorTypes`. Type-only imports
// are fine — they are erased at build time and cannot create a runtime edge.
// ============================================================================

import type { PxVariableValue } from '../variables/PxFormulaKinds';
import type { PxDocument, PxAnimatorConfig, PxAnimatorRuntimeConfig, PxBinding, PxDefinitions, PxNode, PxScrollLastMomentWire, PxTimeline, PxActions, PxFlatAction, PxFlatCondition, PxActionsInput, PxActionEntry, PxFlowStepView, PxFlow, PxStream, PxFlowSettings, PxStepTransition, PxJumpTransition, PxTimelineSegment, PxTriggerEventObject, PxTriggerEventFilter, _PxScrollTimeline, _PxTimeTimeline } from './PxAnimatorTypes';
// (TYPES only from PxAnimatorTypes: it reads this module's constants while it loads.)
import { animatorOf, prepOf, stageAtLeast, stampPrep, trustedView, PxDocStage, type PxDocPrep } from './PxDocStage';

// ── WIRE ENUMS (review §2.7) ────────────────────────────────────────────────
// ONE shape for every enumerated wire value: an exported `Px*` const namespace plus the
// string type derived from it, so a call site can write `PxFillMode.forwards` and the
// schema can reference the same members instead of repeating bare literals.
//
// NOT a TypeScript `enum`: these are WIRE values, and a document is authored as plain
// JSON — `{ fill: 'forwards' }`. A string `enum` is nominal, so that literal would not
// typecheck without importing the enum; the derived union accepts both spellings. It is
// also the only form that composes (`PxTimelineEngineSetting` spreads `PxTimelineEngine`)
// and that survives erasable-syntax / type-stripping builds.

/** WAAPI `fill` — which values apply outside the active period. @public */
export const PxFillMode = {
    forwards:  'forwards',
    backwards: 'backwards',
    both:      'both',
    none:      'none',
} as const;

export type PxFillMode = typeof PxFillMode[keyof typeof PxFillMode];

/** Which way each iteration runs — WAAPI `direction`, in the format's camelCase (review §25). @public */
export const PxPlaybackDirection = {
    normal:            'normal',
    reverse:           'reverse',
    alternate:         'alternate',
    alternateReverse:  'alternateReverse',
} as const;

export type PxPlaybackDirection = typeof PxPlaybackDirection[keyof typeof PxPlaybackDirection];

/** The browser's spelling of a direction — CSS `animation-direction` / WAAPI `direction`. @internal */
export type PxCssPlaybackDirection = 'normal' | 'reverse' | 'alternate' | 'alternate-reverse';

/** A direction as the browser takes it (`alternateReverse` → `'alternate-reverse'`). @internal */
export function cssPlaybackDirection(direction: PxPlaybackDirection): PxCssPlaybackDirection {
    switch (direction) {
        case PxPlaybackDirection.alternateReverse: return 'alternate-reverse';
        default: return direction;   // the one-word values are spelled the same
    }
}


/** @internal */
export const PX_DOCUMENT_ATTR_NAME = 'data-px-document';

/** @internal */
export const PX_ANIM_ATTR_NAME = '_px_animator';

/** An interaction the trigger listens for — an OPEN list: a new
 *  interaction is a new member, never a new key. `load` is the document being ready (the visibility gate
 *  still decides whether it may run). @public */
export const PxTriggerEvent = {
    /** The document being ready — NOT "when the page loads": with the default gate it still waits until enough of it is
     *  on screen (`inViewThreshold`, half by default) and pauses while scrolled away (`actions.outOfView`). WHY `load`,
     *  not `ready`: the gate is a condition on EVERY driver, so `load` is the event as it is; `ready` would read as the
     *  gate's answer. */
    load:     'load',
    hoverIn:  'hoverIn',
    hoverOut: 'hoverOut',
    click:    'click',
    /** A button or a finger goes down on it (2026-11-15) — pressed states. */
    pointerDown: 'pointerDown',
    /** …and is released. */
    pointerUp:   'pointerUp',
    /** A key goes down — on the page, while the picture is in view and no text field has the focus; which key is said
     *  in the event's `with` (`{ "event": "keyDown", "with": { "key": "Enter" } }`). */
    keyDown:     'keyDown',
    /** …and comes up. */
    keyUp:       'keyUp',
} as const;

export type PxTriggerEvent = typeof PxTriggerEvent[keyof typeof PxTriggerEvent];

/** What a STEP does that an entry of `actions` may wait for (schema 1.29, 2026-11-22) — not a page event, so not in
 *  {@link PxTriggerEvent}: nothing listens to the page for it; the step is the entry's `when.flowStep` (none: any step of
 *  any flow). Every action may name them (1.50). WHY an event: "at its end, go there" is a reaction like any other — one list
 *  says them all. WHY a dotted name (`finished` until 1.33): a bare word comes from outside, a dotted name is the
 *  animation's own — and it says WHAT happened.
 *
 *  | Event | The moment |
 *  |---|---|
 *  | `flowStep.started` (1.50) | the step begins to play: the hand-over into it begins (a cut: it plays) — whatever moved the flow there; its flow's first step: as the flow starts. A change replaced while it still waits: none |
 *  | `flowStep.finished` (1.29) | its playback reaches its natural end, after its repeats — none for a step that repeats for ever, or one left before its end. A flow action of its own flow there is the step's way on |
 *  @public */
export const PxStepEvent = {
    started:  'flowStep.started',
    finished: 'flowStep.finished',
} as const;
export type PxStepEvent = typeof PxStepEvent[keyof typeof PxStepEvent];

/** An entry's event: a page event, or a step's. @public */
export type PxActionEvent = PxTriggerEvent | PxStepEvent;

/** One entry of a trigger list: an event word (the whole picture), or an event object — the word plus where it is
 *  heard (`element` of the picture, `selector` of the page) and the event's own fields it must have (`with`). @public */
export type PxTriggerEventEntry = PxTriggerEvent | (PxTriggerEventObject & { event: PxTriggerEvent });

/** One entry, or several — the house style of `animate`'s references. @public */
export type PxTriggerEvents = PxTriggerEventEntry | Array<PxTriggerEventEntry>;


/** The flow actions (2026-11-20; the segment actions `timeline.segment.*` until then): go to a step (`flow.goTo` with a
 *  `flowStep`), to the next or the previous step of a flow. The `action` of an entry of `actions`; the same name is the
 *  page's call (`player.flow.goTo('hover')`, `player.flow.next()`).
 *
 *  | action | past the last step (the first, going back) |
 *  |---|---|
 *  | `flow.next` · `flow.previous` | nothing — it stays (1.30) |
 *  | `flow.nextOrEntry` | to the flow's Entry step — its `initialStep` (1.43; `flow.nextOrWrap`, to the first, until then) |
 *  | `flow.previousOrLast` | to the last step (1.43; `flow.previousOrWrap` until then) |
 *  @public */
export const PxFlowAction = {
    goTo:           'flow.goTo',
    next:           'flow.next',
    previous:       'flow.previous',
    nextOrEntry:     'flow.nextOrEntry',
    previousOrLast: 'flow.previousOrLast',
} as const;
export type PxFlowAction = typeof PxFlowAction[keyof typeof PxFlowAction];

/** Where a stepping move goes past an end of the flow (1.43): it stays · to the flow's Entry step · to the last step.
 *  @public @advanced */
export const PxFlowPastEnd = {
    stay:  'stay',
    entry: 'entry',
    last:  'last',
} as const;
export type PxFlowPastEnd = typeof PxFlowPastEnd[keyof typeof PxFlowPastEnd];

/** How a stepping flow action moves (1.30): `delta` 1 — on, -1 — back; `pastEnd` — where it goes past an end (1.43).
 *  @public @advanced */
export interface PxFlowStepMove {
    readonly delta: 1 | -1;
    readonly pastEnd: PxFlowPastEnd;
}

/** The move of `flow.next` / `flow.previous`, `flow.nextOrEntry` / `flow.previousOrLast` — none for `flow.goTo` and the
 *  playback actions. @public @advanced */
export function flowStepMoveOf(action: string): PxFlowStepMove | undefined {
    switch (action) {
        case PxFlowAction.next: return { delta: 1, pastEnd: PxFlowPastEnd.stay };
        case PxFlowAction.previous: return { delta: -1, pastEnd: PxFlowPastEnd.stay };
        case PxFlowAction.nextOrEntry: return { delta: 1, pastEnd: PxFlowPastEnd.entry };
        case PxFlowAction.previousOrLast: return { delta: -1, pastEnd: PxFlowPastEnd.last };
        default: return undefined;
    }
}

/** True for the five flow actions. @public @advanced */
export function isFlowAction(action: string): action is PxFlowAction {
    return action === PxFlowAction.goTo || flowStepMoveOf(action) !== undefined;
}

/** The action that sets a variable (1.49): `{ "name": "variable.set", "with": { "variable": "fish", "value": "right" } }` —
 *  the value plain, or a formula (`"=roll + 1"`, `"=random(1, 6, 1)"`) worked out each time it runs; the same as the page's
 *  `player.variables.set(name, value)`. @public */
export const PxVariableAction = {
    set: 'variable.set',
} as const;
export type PxVariableAction = typeof PxVariableAction[keyof typeof PxVariableAction];

/** The timeline actions that change WHAT plays (1.35): `timeline.playSegment` — one segment of a timeline, a play request
 *  (`player.getTimeline(t).playSegment(s)`). @public */
export const PxTimelineAction = {
    playSegment: 'timeline.playSegment',
} as const;
export type PxTimelineAction = typeof PxTimelineAction[keyof typeof PxTimelineAction];

// ── a step's KEY (1.35) ────────────────────────────────────────────────────────────────────────
// A step's `name` is unique only in its flow; inside the player a step is known by its KEY — the flow's name and the
// step's together, unique in the file. Never written to a file, never shown: the page and the file say `{ flow, step }`.

/** What no name a person types holds — the key's separator. A character XML allows: the player's script is also written
 *  inside SVG files, and a file with any other control character does not open. */
const KEY_SEPARATOR = '\n';

/** The key of step `step` of flow `flow`. @internal */
export function flowStepKey(flow: string, step: string): string {
    return flow + KEY_SEPARATOR + step;
}

/** Between a flow and a stream in the key of its Entry — no step's name begins so. */
const ENTRY_SEPARATOR = KEY_SEPARATOR + KEY_SEPARATOR + KEY_SEPARATOR;

/** The key of the Entry of stream `stream` of flow `flow` (1.55) — among the step keys, but no step's. @internal */
export function flowEntryKey(flow: string, stream: string): string {
    return flow + ENTRY_SEPARATOR + stream;
}

/** The flow and the stream an Entry's key says — none for any other key. @internal */
export function flowEntryOfKey(key: string): { readonly flow: string; readonly stream: string } | undefined {
    const at = key.indexOf(ENTRY_SEPARATOR);
    return at < 0 ? undefined : { flow: key.slice(0, at), stream: key.slice(at + ENTRY_SEPARATOR.length) };
}

/** The flow and the step a key says — none for a string that is no step's key (a timeline's own step, an Entry). @internal */
export function flowStepOfKey(key: string): { readonly flow: string; readonly step: string } | undefined {
    const at = key.indexOf(KEY_SEPARATOR);
    return at < 0 || flowEntryOfKey(key) ? undefined : { flow: key.slice(0, at), step: key.slice(at + KEY_SEPARATOR.length) };
}

/** A key as a person reads it — `flow › step`; anything else as it is. @internal */
export function describeFlowStepKey(key: string): string {
    const entry = flowEntryOfKey(key);
    if (entry) return entry.flow + ' › ' + (entry.stream ? entry.stream + ' › ' : '') + 'Entry';
    const ref = flowStepOfKey(key);
    return ref ? ref.flow + ' › ' + ref.step : key;
}

/** The key of what a material pointer names (1.35) — a timeline's segment, or the whole timeline (`segment` none). @internal */
export function materialKey(timeline: string, segment?: string): string {
    return timeline + KEY_SEPARATOR + KEY_SEPARATOR + (segment ?? '');
}

/** The keys of step pointers `{ flow, step }` — what is not one is left out. @internal */
export function flowStepKeysOf(refs: unknown): Array<string> {
    const out: Array<string> = [];
    for (const ref of Array.isArray(refs) ? refs : []) {
        const key = flowStepKeyOfRef(ref);
        if (key !== undefined) out.push(key);
    }
    return out;
}

/** One step pointer's key — undefined: not one (an entry's `when.flowStep`, 1.38). @internal */
export function flowStepKeyOfRef(ref: unknown): string | undefined {
    if (!ref || typeof ref !== 'object') return undefined;
    const { flow, step } = ref as { flow?: unknown; step?: unknown };
    return typeof flow === 'string' && typeof step === 'string' && flow !== '' && step !== '' ? flowStepKey(flow, step) : undefined;
}

/** An Entry pointer's key (an entry's `when.entry`, 1.55) — undefined: not one. No stream: the only one of its flow in `flows`. @internal */
export function flowEntryKeyOfRef(ref: unknown, flows?: ReadonlyArray<PxFlow>): string | undefined {
    if (!isRecordValue(ref) || typeof ref.flow !== 'string' || ref.flow === '') return undefined;
    if (typeof ref.stream === 'string' && ref.stream !== '') return flowEntryKey(ref.flow, ref.stream);
    const streams = streamsOfFlow((Array.isArray(flows) ? flows : []).find(f => isRecordValue(f) && f.name === ref.flow));
    return flowEntryKey(ref.flow, streams.length === 1 ? streams[0].name : '');
}

/** Where an entry holds, from its `when`: a step's key, an Entry's; none — any step. */
function fromKeyOf(when: PxActionEntry['when'], flows: ReadonlyArray<PxFlow> | undefined): string | undefined {
    return flowEntryKeyOfRef(when?.entry, flows) ?? flowStepKeyOfRef(when?.flowStep);
}

/** Step pointers again from their keys — a key of no step is left out. @internal */
export function flowStepRefsOf(keys: ReadonlyArray<string>): Array<{ flow: string; step: string }> {
    const out: Array<{ flow: string; step: string }> = [];
    for (const key of keys) { const ref = flowStepOfKey(key); if (ref) out.push({ flow: ref.flow, step: ref.step }); }
    return out;
}

/** The step a move lands on from step `from` of `count` — past an end: the Entry step `entry` (its index; the first when it
 *  is none of them), the last, or none when it stays (1.43). @public @advanced */
export function flowStepIndexAfter(from: number, count: number, move: PxFlowStepMove, entry: number): number | undefined {
    const to = from + move.delta;
    if (to >= 0 && to < count) return to;
    if (count <= 0) return undefined;
    switch (move.pastEnd) {
        case PxFlowPastEnd.entry: return entry >= 0 && entry < count ? entry : 0;
        case PxFlowPastEnd.last: return count - 1;
        default: return undefined;
    }
}

// THE WORDS OF A CONNECTOR'S `transition` (1.37, kf app/docs/app-design/flow-step-transitions.schema.2026-12-02.md) — how
// the previous step (the one left) hands over to the next step (the one entered). The first word of each is the default.

/** When the transition starts (`transition.starts`): `immediately` — when it is asked for, by an event or a condition;
 *  `whenPreviousStepEnds` — the previous step plays on to the end of its pass, the transition starts there;
 *  `durationBeforePreviousStepEnds` — one `duration` earlier, so both finish together (the default of an entry set off by
 *  `flowStep.finished`). @public */
export const PxTransitionStart = {
    immediately:                    'immediately',
    whenPreviousStepEnds:           'whenPreviousStepEnds',
    durationBeforePreviousStepEnds: 'durationBeforePreviousStepEnds',
} as const;
export type PxTransitionStart = typeof PxTransitionStart[keyof typeof PxTransitionStart];

/** An attribute both steps animate during the transition (`transition.sameAttribute`): `mixed` — from one value to the
 *  other; `nextStepWins` — the next step's value from the first frame; `previousStepWins` — the previous step's until the
 *  end. A value that cannot be mixed (a word, two paths of different shape) switches at the middle. @public */
export const PxSameAttribute = {
    mixed:            'mixed',
    nextStepWins:     'nextStepWins',
    previousStepWins: 'previousStepWins',
} as const;
export type PxSameAttribute = typeof PxSameAttribute[keyof typeof PxSameAttribute];

/** What a step does during the transition (`transition.previousStep` / `nextStep`): `playing`; `frozen` — the previous
 *  step where the transition found it, the next one on its starting frame (it plays when the transition is over). @public */
export const PxTransitionStepState = {
    playing: 'playing',
    frozen:  'frozen',
} as const;
export type PxTransitionStepState = typeof PxTransitionStepState[keyof typeof PxTransitionStepState];

/** Where the next step starts (`transition.nextStepStartsAt`): `beginning`; `previousStepProgress` — the same share of
 *  its pass as the previous step is through its own (60 % → 60 %); only with `starts: immediately`. @public */
export const PxNextStepStart = {
    beginning:            'beginning',
    previousStepProgress: 'previousStepProgress',
} as const;
export type PxNextStepStart = typeof PxNextStepStart[keyof typeof PxNextStepStart];

/** Another transition is asked for while this one runs (`transition.ifInterrupted`, read from the one that runs):
 *  `switchImmediately` — the new one starts at once, from the picture where it is; `finishFirst` — this one finishes,
 *  then everything asked for meanwhile runs, in the order asked. @public */
export const PxIfInterrupted = {
    switchImmediately: 'switchImmediately',
    finishFirst:       'finishFirst',
} as const;
export type PxIfInterrupted = typeof PxIfInterrupted[keyof typeof PxIfInterrupted];

/** THE PLAYBACK ACTIONS — the one place they are spelled (1.54: `flow.start` …, calls of a flow — every stream of it does it). Each is the `action` of an entry of `animator.actions` (its
 *  list): `"flow.start"` /
 *  `"flow.stop"` bracket a PLAYBACK, `"flow.pause"` / `"flow.resume"` a FREEZE inside it, and
 *  `"flow.play"` is start-or-carry-on (resumes a pause, turns a return around, starts otherwise);
 *  `player.getFlow().start()`, `player.getFlow(f).start()` … press them from code. A dot marks a built-in action, `<state variable>.<verb>`;
 *  a custom action name (layer 2) has none, so the two can
 *  never collide. `startRun` … in 1.24, `timeline.start` … until 1.54. Read and write the keys through these constants —
 *  `triggers[PxTriggerList.startPlayback]` — never a spelled-out string. @public @advanced */
export const PxTriggerList = {
    startPlayback:   'flow.start',
    playPlayback:    'flow.play',
    stopPlayback:    'flow.stop',
    pausePlayback:   'flow.pause',
    resumePlayback:  'flow.resume',
} as const;

export type PxTriggerList = typeof PxTriggerList[keyof typeof PxTriggerList];

/** Every action an entry of `actions` may name — the playback's five, `timeline.playSegment`, the five flow actions and
 *  `variable.set` (1.49). @public */
export type PxActionName = PxTriggerList | PxTimelineAction | PxFlowAction | PxVariableAction;

/** The action names, in their order — the schema's list. @public @advanced */
export const PX_ACTION_NAMES: ReadonlyArray<PxActionName> = [PxTriggerList.startPlayback, PxTriggerList.playPlayback,
    PxTriggerList.stopPlayback, PxTriggerList.pausePlayback, PxTriggerList.resumePlayback, PxTimelineAction.playSegment,
    PxFlowAction.goTo, PxFlowAction.next, PxFlowAction.previous, PxFlowAction.nextOrEntry, PxFlowAction.previousOrLast, PxVariableAction.set];

/** True for the five playback actions. @public @advanced */
export function isPlaybackAction(action: PxActionName): action is PxTriggerList {
    return action === PxTriggerList.startPlayback || action === PxTriggerList.playPlayback || action === PxTriggerList.stopPlayback
        || action === PxTriggerList.pausePlayback || action === PxTriggerList.resumePlayback;
}

/** Who hears an action (2026-12-21) — what the player wires an entry to. @internal */
export const PxActionOwner = {
    /** The flow it names, or the one that plays — its one playback: every stream of it a clock drives. */
    playback: 'playback',
    /** The stream it moves: a go-to — the one that holds its step; a move — the one it names, or its flow's only one. */
    move:     'move',
    /** The player — once, for the whole picture, whatever plays first: it changes the variables, or what plays. */
    player:   'player',
} as const;

export type PxActionOwner = typeof PxActionOwner[keyof typeof PxActionOwner];

/** Who hears `action` — every action has one (no default branch: a new action does not compile until it says). @internal */
export function actionOwnerOf(action: PxActionName): PxActionOwner {
    switch (action) {
        case PxTriggerList.startPlayback:
        case PxTriggerList.playPlayback:
        case PxTriggerList.stopPlayback:
        case PxTriggerList.pausePlayback:
        case PxTriggerList.resumePlayback: return PxActionOwner.playback;
        case PxFlowAction.goTo:
        case PxFlowAction.next:
        case PxFlowAction.previous:
        case PxFlowAction.nextOrEntry:
        case PxFlowAction.previousOrLast: return PxActionOwner.move;
        case PxTimelineAction.playSegment:
        case PxVariableAction.set: return PxActionOwner.player;
    }
}

/** An entry the player's own handler hears — `variable.set`, `timeline.playSegment` (`actionOwnerOf`). @internal */
export function isPlayersAction(action: Pick<PxFlatAction, 'name'>): boolean {
    return actionOwnerOf(action.name) === PxActionOwner.player;
}

// @px-area control
/** The events a list may name — the schema is built from it, and an event outside it is dropped and warned:
 *   - `flow.start` / `flow.play`: load · hoverIn · click (starting when the pointer LEAVES makes no sense)
 *   - `flow.stop`: hoverOut · click (stopping on load or when the pointer ARRIVES makes no sense)
 *   - `flow.pause` / `flow.resume`: hoverIn · hoverOut · click (a marquee pauses on hover in, a hover animation on hover out)
 *  @public @advanced */
export function allowedTriggerEvents(list: PxTriggerList): ReadonlyArray<PxTriggerEvent> {
    // the pointer and key events (2026-11-15) are aimed at something the reader acts on: every list may name them
    const pressed = [PxTriggerEvent.pointerDown, PxTriggerEvent.pointerUp, PxTriggerEvent.keyDown, PxTriggerEvent.keyUp];
    switch (list) {
        case PxTriggerList.startPlayback:
        case PxTriggerList.playPlayback: return [PxTriggerEvent.load, PxTriggerEvent.hoverIn, PxTriggerEvent.click, ...pressed];
        case PxTriggerList.stopPlayback: return [PxTriggerEvent.hoverOut, PxTriggerEvent.click, ...pressed];
        case PxTriggerList.pausePlayback:
        case PxTriggerList.resumePlayback: return [PxTriggerEvent.hoverIn, PxTriggerEvent.hoverOut, PxTriggerEvent.click, ...pressed];
    }
}

/** Every page event — what a flow action may name (2026-11-15). @public @advanced */
export const PX_ALL_TRIGGER_EVENTS: ReadonlyArray<PxTriggerEvent> = [PxTriggerEvent.load, PxTriggerEvent.hoverIn, PxTriggerEvent.hoverOut,
    PxTriggerEvent.click, PxTriggerEvent.pointerDown, PxTriggerEvent.pointerUp, PxTriggerEvent.keyDown, PxTriggerEvent.keyUp];

/** A step's moments — its start (1.50), its end (1.29): what the flow tells, not the page. @public @advanced */
export const PX_STEP_EVENTS: ReadonlyArray<PxStepEvent> = [PxStepEvent.started, PxStepEvent.finished];

/** Every event an entry may name — the page's and a step's. A flow action and `variable.set` take them all; a playback action
 *  its own page events and a step's ({@link allowedTriggerEvents}). @public @advanced */
export const PX_ACTION_EVENTS: ReadonlyArray<PxActionEvent> = [...PX_ALL_TRIGGER_EVENTS, ...PX_STEP_EVENTS];

/** True for a step's moment — the flow tells it, nothing listens to the page for it. @public @advanced */
export function isStepEvent(event: PxActionEvent): event is PxStepEvent {
    return event === PxStepEvent.started || event === PxStepEvent.finished;
}

/** True for a page event — the rest (a step's moments) are the flow's, nothing listens to the page for them. @public @advanced */
export function isPageEvent(event: PxActionEvent): event is PxTriggerEvent {
    return !isStepEvent(event);
}

// @px-area control
/** The event that undoes another — what resumes a pause: hoverIn ↔ hoverOut, click → click; `load` has none.
 *  @public @advanced */
export function counterpartTriggerEvent(event: PxTriggerEvent): PxTriggerEvent | undefined {
    switch (event) {
        case PxTriggerEvent.hoverIn: return PxTriggerEvent.hoverOut;
        case PxTriggerEvent.hoverOut: return PxTriggerEvent.hoverIn;
        case PxTriggerEvent.click: return PxTriggerEvent.click;
        case PxTriggerEvent.pointerDown: return PxTriggerEvent.pointerUp;
        case PxTriggerEvent.pointerUp: return PxTriggerEvent.pointerDown;
        case PxTriggerEvent.keyDown: return PxTriggerEvent.keyUp;
        case PxTriggerEvent.keyUp: return PxTriggerEvent.keyDown;
        case PxTriggerEvent.load: return undefined;
    }
}

/*
 * TWO KINDS OF WORDS (schema 1.26):
 *   - STATE words change the playback state: `start` · `play` · `stop` · `pause` · `resume` (and the gate's `stop`).
 *   - MOVE words change only the picture — WHERE it goes and HOW:
 *
 *   | word                  | means                                                                     |
 *   |-----------------------|---------------------------------------------------------------------------|
 *   | `jumpToStart`         | at once to the idle pose (`whenIdle`: the file's static look, or the first frame) |
 *   | `animateToStart`      | plays backwards to the idle pose                                          |
 *   | `jumpToEnd`           | at once to the end of the pass (a one-shot: the playback's end)           |
 *   | `animateToEnd`        | plays on to the end of the pass                                           |
 *   | `animateToEndAndBack` | plays on to the end of the pass, then backwards to the idle pose          |
 *   | `hold`                | stays where it is                                                         |
 *
 * WHY these words (`reset` / `rewind` / `restart` / `completeIteration` until 1.22): one destination word and one manner
 * word say what a reader had to look up — "reset to where?", "rewind how?", "complete what?".
 *
 * THE PLAYBACK (schema 1.25): one instance of the animation being in
 * effect — it begins with `flow.start` (always from the start) or `flow.play`, lasts while `playing` · `paused`
 * · `finished`, and is retired by `flow.stop`. `off` = no playback. Reaching the end makes it `finished` whatever
 * `whenFinished` then shows (1.26): the state and the picture are two different things.
 */

/** `actions["flow.stop"]` (`behavior`) — where the playback's stop takes the picture and how: back to the rest pose at
 *  once (`jumpToStart`, the default) or playing backwards (`animateToStart`, the `returning` state); on to the end of the
 *  pass at once (`jumpToEnd`) or playing there (`animateToEnd` — "stop after this pass"), both rest `finished` and then
 *  `whenFinished` applies; or playing on to the end of the pass and then backwards to the rest pose
 *  (`animateToEndAndBack`, 1.26 — `completeIteration: true` with `rewind` until 1.22). @public */
export const PxStopPlaybackBehavior = {
    jumpToStart:         'jumpToStart',
    animateToStart:      'animateToStart',
    jumpToEnd:           'jumpToEnd',
    animateToEnd:        'animateToEnd',
    animateToEndAndBack: 'animateToEndAndBack',
} as const;

export type PxStopPlaybackBehavior = typeof PxStopPlaybackBehavior[keyof typeof PxStopPlaybackBehavior];

/** `timeline.whenFinished` — what the picture shows once the playback is `finished` (the natural end, or a stop that went
 *  there): the last frame (`hold`, the default), the rest pose at once (`jumpToStart`) or playing backwards to it
 *  (`animateToStart`). Only the picture moves: the playback stays `finished` until the next start or stop. A sensor's
 *  rule beside `whenIdle`, not an action: nobody presses it, the clock does. WHY the name (`atEnd` until 1.25,
 *  `actions.finish` until 1.23): it pairs with `whenIdle` and names the state it governs. @public */
export const PxWhenFinished = {
    hold:           'hold',
    jumpToStart:    'jumpToStart',
    animateToStart: 'animateToStart',
} as const;

export type PxWhenFinished = typeof PxWhenFinished[keyof typeof PxWhenFinished];

/** `actions.outOfView` (`behavior`) — what happens once none of the graphic is on screen (the visibility gate's closing
 *  edge; coming back into view is its partner). The gate presses the real buttons, so the state and the callbacks follow:
 *  `pause` (default) pauses a playing playback and resumes it when seen again; `continue` keeps it playing; `stop` stops
 *  it at once — no animated return, no finishing of the pass — and starts it again when seen. The gate only undoes what
 *  it did itself: a playback the page paused stays paused. WHY `outOfView`: it names the condition in the words
 *  `inViewThreshold` / `inViewDebounce` already use. (`jumpToStart` until 1.25, which held the clock without a stop.) @public */
export const PxOutOfViewBehavior = {
    pause:    'pause',
    continue: 'continue',
    stop:     'stop',
} as const;

export type PxOutOfViewBehavior = typeof PxOutOfViewBehavior[keyof typeof PxOutOfViewBehavior];

/** `timeline.whenIdle` — what is shown while there is no playback (`off`, {@link PxPlaybackState}): before the first playback,
 *  after a stop that went back to the start. `static` (default) = the SVG as it is in
 *  the file, no animation applied; `firstFrame` = the first frame's values — of a flow, the first frame of the step it goes to
 *  first. It is CSS's `animation-fill-mode` split in two: `whenIdle:
 *  'firstFrame'` = `backwards`, `whenFinished: 'hold'` = `forwards`, both = `both` ({@link fillModeOf}). WHY `whenIdle`:
 *  `idle` is WAAPI's word for exactly this state — `beforeStart` (until 1.14) read as the first start only,
 *  `showWhenStopped` (until 1.18) as played-then-stopped; the playback state reads `off` since 1.24, the key keeps its
 *  word. A paused animation shows its paused frame, a finished one its held frame. @public */
export const PxWhenIdle = {
    static:     'static',
    firstFrame: 'firstFrame',
} as const;

export type PxWhenIdle = typeof PxWhenIdle[keyof typeof PxWhenIdle];


/** `timeline.follows` (`type: 'scroll'`) — what the playhead follows. The `…DomElement` words follow where an element
 *  is on the screen; the `…Scroll` words follow how far something is scrolled. @public */
export const PxScrollFollows = {
    /** The animation itself, on its way across the screen (the default). */
    thisDomElement:  'thisDomElement',
    /** The element around it — the nearest one that really moves (sticky and fixed ancestors are skipped). */
    parentDomElement: 'parentDomElement',
    /** An element of the page, named by `selector`. */
    pageDomElement:  'pageDomElement',
    /** How far the page is scrolled. */
    pageScroll:      'pageScroll',
    /** How far the scrolling box around it is scrolled — or the box `selector` names. */
    containerScroll: 'containerScroll',
} as const;

export type PxScrollFollows = typeof PxScrollFollows[keyof typeof PxScrollFollows];

/** True for the `…DomElement` words — the playhead follows where an element is on the screen. @public @advanced */
export function followsElement(follows: PxScrollFollows | undefined): boolean {
    return follows !== PxScrollFollows.pageScroll && follows !== PxScrollFollows.containerScroll;
}

/** The seven moments of an element crossing the screen, in the order they happen while scrolling on — the same
 *  order for an element that fits the screen and for one taller than it. `fullyIn` is "all of it is in, or it fills
 *  the screen"; `startsToLeave` is "its first pixel goes out, or it stops filling the screen". @public */
export const PxScrollMoment = {
    appears:       'appears',
    halfIn:        'halfIn',
    fullyIn:       'fullyIn',
    centered:      'centered',
    startsToLeave: 'startsToLeave',
    halfOut:       'halfOut',
    gone:          'gone',
} as const;

export type PxScrollMoment = typeof PxScrollMoment[keyof typeof PxScrollMoment];

/** The seven moments in scroll order. @public @advanced */
export const PX_SCROLL_MOMENT_ORDER: ReadonlyArray<PxScrollMoment> = [PxScrollMoment.appears, PxScrollMoment.halfIn, PxScrollMoment.fullyIn,
    PxScrollMoment.centered, PxScrollMoment.startsToLeave, PxScrollMoment.halfOut, PxScrollMoment.gone];

/** `timeline.axis` — which way the scrolling goes. Absent = the way the page scrolls (its writing mode). @public */
export const PxScrollAxis = {
    vertical:   'vertical',
    horizontal: 'horizontal',
} as const;

export type PxScrollAxis = typeof PxScrollAxis[keyof typeof PxScrollAxis];

/** A named line across the element or the screen, for an exact place (`{ element, screen }`). `left` / `right` are
 *  the same lines as `top` / `bottom` when the axis is horizontal. A number 0–1 is a share from the start edge. @public */
export const PxScrollLine = {
    top:    'top',
    center: 'center',
    bottom: 'bottom',
    left:   'left',
    right:  'right',
} as const;

export type PxScrollLine = typeof PxScrollLine[keyof typeof PxScrollLine];

/** A line's share from the start edge: `top` / `left` 0, `center` 0.5, `bottom` / `right` 1; a number as it is. @public @advanced */
export function scrollLineShare(line: PxScrollLine | number | undefined, fallback: number): number {
    switch (line) {
        case PxScrollLine.top: case PxScrollLine.left: return 0;
        case PxScrollLine.center: return 0.5;
        case PxScrollLine.bottom: case PxScrollLine.right: return 1;
        default: return typeof line === 'number' && Number.isFinite(line) ? line : fallback;
    }
}

/** `timeline.holdOnScreen.at` — where the held element stays on the screen. @public */
export const PxHoldAt = {
    top:    'top',
    center: 'center',
    bottom: 'bottom',
} as const;

export type PxHoldAt = typeof PxHoldAt[keyof typeof PxHoldAt];

/** A CSS view-timeline range name — the browser's spelling of a stretch of an element's journey. @internal */
export type PxCssRangeName = 'cover' | 'entry' | 'exit' | 'entry-crossing' | 'exit-crossing';

/** A moment as the browser's range takes it: `{ name, fraction }`, or `undefined` when the browser cannot say it
 *  (an exact place on a line other than the screen's top or bottom — the player then measures by itself). The seven
 *  words adapt to the size exactly as CSS's names do. @internal */
export function cssRangeOfMoment(moment: PxScrollMomentSettings | undefined, fallback: PxScrollMoment): { name: PxCssRangeName; fraction: number } | undefined {
    const word = moment?.moment ?? (moment?.domElement === undefined && moment?.screen === undefined ? fallback : undefined);
    switch (word) {
        case PxScrollMoment.appears: return { name: 'cover', fraction: 0 };
        case PxScrollMoment.halfIn: return { name: 'entry', fraction: 0.5 };
        case PxScrollMoment.fullyIn: return { name: 'entry', fraction: 1 };
        case PxScrollMoment.centered: return { name: 'cover', fraction: 0.5 };
        case PxScrollMoment.startsToLeave: return { name: 'exit', fraction: 0 };
        case PxScrollMoment.halfOut: return { name: 'exit', fraction: 0.5 };
        case PxScrollMoment.gone: return { name: 'cover', fraction: 1 };
    }
    const screen = scrollLineShare(moment?.screen, 1);
    const element = clampShare(scrollLineShare(moment?.domElement, 0));
    if (screen === 1) return { name: 'entry-crossing', fraction: element };
    if (screen === 0) return { name: 'exit-crossing', fraction: element };
    return undefined;
}

/** A share kept inside 0–1 (the format's shares are 0–1; a value outside is a validation problem). @internal */
export function clampShare(share: number): number {
    return share < 0 ? 0 : share > 1 ? 1 : share;
}

/** One end of a scroll timeline's stretch in the RUNTIME VIEW — the settings form of the wire's word-or-object:
 *  `{ moment }` for a word, `{ domElement, screen }` for an exact place, `{ scrolled }` for a share of the scroll,
 *  `{ scrolledBy }` for a distance after the first frame (the last frame only, 1.52).
 *  @internal */
export interface PxScrollMomentSettings {
    moment?: PxScrollMoment;
    domElement?: PxScrollLine | number;
    screen?: PxScrollLine | number;
    scrolled?: number;
    scrolledBy?: number;
}

/** A scroll timeline's own settings in the RUNTIME VIEW (`animator.scroll` after `resolveAnimatorTimeline`): the
 *  wire's keys, with the two moments in their settings form and `holdOnScreen` spread into flat keys. @internal */
export interface PxScrollSettings {
    follows?: PxScrollFollows;
    selector?: string;
    axis?: PxScrollAxis;
    smoothing?: number;
    firstFrameWhen?: PxScrollMomentSettings;
    lastFrameWhen?: PxScrollMomentSettings;
    /** Held in place while it plays. */
    holdOnScreen?: boolean;
    holdAt?: PxHoldAt;
    holdForScreens?: number;
    holdOffset?: number;
}

/** `alongPathMode` — how a value is sampled along a motion path. @public */
export const PxAlongPathMode = {
    sampled:    'sampled',
    offsetPath: 'offsetPath',
} as const;

export type PxAlongPathMode = typeof PxAlongPathMode[keyof typeof PxAlongPathMode];

/** A compiled animation's `kind` — how its values are represented, blended and written. @public @advanced */
export const PxValueKind = {
    /** A number — opacity, r, stroke width, … (with an optional `unit`). */
    number: 'number',
    /** A 0..1 number written as a percentage — `offset-distance`. */
    percent: 'percent',
    /** RGBA 0..1 — fill, stroke, stop-color, … */
    color: 'color',
    /** Bezier paths — `d`. */
    path: 'path',
    /** A transform parts record — `transform` (a motion path keeps its tangents for the frame loop). */
    transform: 'transform',
    /** A number list — `stroke-dasharray`. */
    numberList: 'numberList',
    /** The per-part channels, written into `transform`. */
    translate: 'translate',
    scale: 'scale',
    rotate: 'rotate',
    skew: 'skew',
    /** Anything else (`url(#…)`, `none`, a string that is no number or colour): switches, never blends. */
    discrete: 'discrete',
} as const;

export type PxValueKind = typeof PxValueKind[keyof typeof PxValueKind];

/** WIRE `timeline.engine` — who runs the animation. `auto` (default) prefers the
 *  platform's animation API and falls back to JS when the document needs something it
 *  cannot express; `native` DEMANDS that API (WAAPI — and, for scroll/view timelines,
 *  the browser's ScrollTimeline) with no fallback; `js` pins the player's own frame loop
 *  and its own progress measurement. Const-namespace + matching string type so call
 *  sites use named members (`PxTimelineEngineSetting.js`), not bare literals.
 *
 *  NAMED `engine`, not `mode`: it selects HOW the animated attributes get updated, not
 *  WHAT you see — an implementation preference. (`native` is the one value that can also
 *  change the outcome: being a demand, an attribute WAAPI declines simply does not
 *  animate. See `isNativeForced`.) */
/** Timeline keys that BOTH union members carry, so they survive a change of `type`. */
export const PX_TIMELINE_SHARED_KEYS = ['inTime', 'outTime', 'iterations', 'engine'] as const;

/** Timeline keys that exist ONLY on the time-driven member — a scroll timeline is moved by the scrolling, so nothing
 *  starts it, nothing delays it, nothing remaps its pace, and no frame rate applies (a frame is drawn when it moves). */
export const PX_TIME_ONLY_TIMELINE_KEYS = ['jumpTransition', 'playbackSpeed', 'iterationDirection', 'frameRate', 'currentTime', 'smoothing'] as const;

/** WHEN a flow plays and what shows while it does not (1.54) — a flow's keys beside its name and its streams; the page's
 *  `timeline` option takes them too. @internal */
export const PX_FLOW_SETTING_KEYS = ['delay', 'whenIdle', 'whenStopped', 'whenOutOfView', 'inViewThreshold', 'inViewDebounce'] as const satisfies ReadonlyArray<keyof PxFlowSettings>;

/**
 * The flat RUNTIME-VIEW keys — `duration`, `trigger`, `scroll`, … at the animator ROOT.
 *
 * They are the internal view the engines consume, never a wire spelling: on the wire playback
 * lives inside `timeline`. `getAnimatorConfig` drops them from a document, so a stray one is an
 * unknown key the diagnostic reports rather than a second spelling that quietly plays.
 */
export const PX_FLAT_RUNTIME_VIEW_KEYS: ReadonlyArray<string> = [
    ...PX_TIMELINE_SHARED_KEYS, ...PX_TIME_ONLY_TIMELINE_KEYS, ...PX_FLOW_SETTING_KEYS,
    'duration', 'fill', 'resetOnFinish', 'direction', 'timelineSource', 'scroll', 'flatActions', 'flowStepViews',
];
// `whenFinished` is a TIMELINE key copied to the view as it is, so it is not listed here

/**
 * THE ENGINES — the two things that can actually update an animated attribute: hand it to the
 * platform's animation API (`native`), or write it from the player's own frame loop (`js`).
 *
 * This is the CORE set. Code that always knows which engine is running takes this (e.g.
 * `normalizeBindings`'s `engine` arg gates motion-along-path materialization).
 * @public
 */
export const PxTimelineEngine = {
    native: 'native',
    js:     'js',
} as const;

export type PxTimelineEngine = typeof PxTimelineEngine[keyof typeof PxTimelineEngine];

/**
 * What `timeline.engine` ACCEPTS on the wire: the engines above plus `auto` — "you pick", which
 * prefers `native` and falls back to `js` per document when the platform API declines an
 * attribute.
 *
 * Built by ADDING to the core set rather than subtracting from a wider one, so the two cannot
 * drift: every engine is automatically an accepted value, and `auto` is visibly the one extra.
 *
 * WHY `native`, not `waapi`: the word is platform-neutral — the browser's Web Animations API on the web, the
 * platform's own driver elsewhere; React Native accepts the key and ignores it (it always compiles for its driver).
 * @public
 */
export const PxTimelineEngineSetting = {
    ...PxTimelineEngine,
    auto: 'auto',
} as const;

export type PxTimelineEngineSetting = typeof PxTimelineEngineSetting[keyof typeof PxTimelineEngineSetting];

// @px-area engine
/** What a requested engine resolves to BEFORE the runtime probes support: `js` pins the frame
 *  loop, anything else starts at `native`. NOTE this is only the STARTING point — `auto` still
 *  falls back to `js` per document when the platform API declines an attribute, which happens at
 *  bind time (see `PxAnimatorBind`), not here. * @public @advanced
 */
export function resolveTimelineEngine(engine: PxTimelineEngineSetting | undefined): PxTimelineEngine {
    return engine === PxTimelineEngineSetting.js ? PxTimelineEngine.js : PxTimelineEngine.native;
}

// @px-area engine
/** `native` is a demand, not a preference: no JS fallback when the platform API declines an attribute. @public @advanced */
export function isNativeForced(engine: PxTimelineEngineSetting | undefined): boolean {
    return engine === PxTimelineEngineSetting.native;
}

// @px-area engine
/** May the browser's ScrollTimeline/ViewTimeline drive a scroll/view timeline?
 *  `auto` tries it first (falling back to the player's own measurement), `native`
 *  asks for it, `js` never uses it. * @public @advanced
 */
export function mayUseNativeScrollTimeline(engine: PxTimelineEngineSetting | undefined): boolean {
    return engine !== PxTimelineEngineSetting.js;
}

/**
 * THE PLAYBACK DEFAULTS (playback-layers.md, layers 0–1) — what absent `actions` settings mean. One table,
 * stated by the schemas and applied by {@link resolveTriggers} / {@link resolveActions} / {@link resolveGate},
 * which every player calls — so a file behaves the same everywhere. No `start` row: an absent `actions`
 * block, like an empty one, names NO event (schema 1.17) — a file that plays by itself says `start: 'load'`.
 *   - stopPlayback `jumpToStart` · whenFinished `hold` — the two moves' presets
 *   - outOfView `pause` — an animation nobody can see does not run
 *   - `whenIdle` 'static' — idle, it shows the SVG as it is in the file
 *   - `inViewThreshold` 0.5 / `inViewDebounce` 150 — half of it on screen, that long, before it counts as seen
 * @public @advanced
 */
export const PX_PLAYBACK_DEFAULTS = {
    // no `flow.start`: an absent `actions` list, like an empty one, names NO event — nothing plays until something
    // drives it; a file that plays by itself says `startPlayback: 'load'` (schema 1.17)
    stopPlaybackBehavior: 'jumpToStart',
    whenFinished: 'hold',
    outOfViewBehavior: 'pause',
    whenIdle: 'static',
    inViewThreshold: 0.5,
    inViewDebounce: 150,
} as const;

/** A file's `timeline.playbackSpeed` is usable when it is a positive finite number — 0 would stall the playback and a
 *  negative one reverse it (that is `iterationDirection`). The handle's `timeline.setSpeed()` accepts a negative value
 *  (play backwards); see `isValidPlaybackRate`. @public @advanced */
export function isWirePlaybackSpeed(speed: number): boolean {
    return Number.isFinite(speed) && speed > 0;
}

/**
 * What an absent content window means for the runtime view's `duration` — one pass of 1000 ms when the document has neither `outTime` nor keyframes, kept here as a constant for the runtime's arithmetic. @internal
 */
export const PX_DEFAULT_DURATION_MS = 1000;
/** What an absent `timeline.iterations` means — see `PX_DEFAULT_DURATION_MS`. @internal */
export const PX_DEFAULT_ITERATIONS = 1;
/** What an absent `unitsPerEm` of a glyph font means — see `PX_DEFAULT_DURATION_MS`. @internal */
export const PX_DEFAULT_UNITS_PER_EM = 1000;

/** The triggers with their lists normalised: every list an array of ALLOWED events, `flow.resume` DERIVED unless the
 *  file names it ({@link derivedResume}); an absent block and an empty one are the same thing — nothing starts it
 *  (the manual document); a file that plays by itself names `startPlayback: 'load'`. @public @advanced */
export interface PxResolvedTriggers {
    // each list holds the entries' KEYS ({@link triggerKeyOf}): a bare word is its own key, so a list of words reads
    // as it always did; an event object's key names it among the lists, and `specs` says what it is
    readonly startPlayback: ReadonlyArray<string>;
    readonly playPlayback: ReadonlyArray<string>;
    readonly stopPlayback: ReadonlyArray<string>;
    readonly pausePlayback: ReadonlyArray<string>;
    readonly resumePlayback: ReadonlyArray<string>;
    /** The flow actions' entries — `next`, `previous` and one `goTo` per step (2026-11-20). */
    readonly flows: ReadonlyArray<PxFlowTrigger>;
    /** The `timeline.playSegment` entries (1.35) — one per timeline and segment. */
    readonly segments: ReadonlyArray<PxSegmentTrigger>;
    /** The `variable.set` entries heard on a page event (1.49), in the file's order — a step's end ones: {@link stepEndSetsOf}. */
    readonly variables: ReadonlyArray<PxVariableSetTrigger>;
    /** Every key in the lists above → the entry in its settings form — what the wiring listens for. */
    readonly specs: ReadonlyMap<string, PxTriggerEventSpec>;
}

/** One entry of a trigger list in its settings form (2026-11-15) — what the wiring attaches a listener for. @public @advanced */
export interface PxTriggerEventSpec {
    /** Names the entry among the lists: the word alone for a bare word, else a stable spelling of all its fields. */
    readonly key: string;
    readonly event: PxTriggerEvent;
    /** One of this file's elements, `#id`. */
    readonly element?: string;
    /** An element of the page, a CSS selector. */
    readonly selector?: string;
    /** The event's own fields it must have. */
    readonly filter?: PxTriggerEventFilter;
    /** Only while a flow is at this step (the entry's `from`, 1.29; one since 1.38) — none: at any step. */
    readonly from?: string;
    /** A formula on variables that must be true when the event comes (the entry's `when.condition`, 1.33). */
    readonly condition?: string;
}

/** One `variable.set` entry (1.49): the variable, its value (plain, or a `=formula` worked out as it runs), the entry's key.
 *  @public @advanced */
export interface PxVariableSetTrigger {
    readonly variable: string;
    readonly value: PxVariableValue;
    readonly key: string;
}

/** One `variable.set` set off by a step's end (`flowStep.finished`, 1.49): only at `from` (a step's KEY; none — any step's
 *  end), while `condition` holds. @public @advanced */
export interface PxStepEndSet {
    readonly variable: string;
    readonly value: PxVariableValue;
    readonly from?: string;
    readonly condition?: string;
}

/** The `variable.set` entries a step's end sets off (1.49) — in the file's order. @public @advanced */
export function stepEndSetsOf(actions: ReadonlyArray<PxFlatAction> | undefined): Array<PxStepEndSet> {
    const out: Array<PxStepEndSet> = [];
    for (const action of actions ?? []) {
        if (action.name !== PxVariableAction.set || action.event !== PxStepEvent.finished || typeof action.variable !== 'string' || action.value === undefined) continue;
        out.push({ variable: action.variable, value: action.value, ...(action.from !== undefined ? { from: action.from } : {}), ...(action.condition !== undefined ? { condition: action.condition } : {}) });
    }
    return out;
}

/** One `timeline.playSegment` trigger (1.35): the timeline (none: the one with no name), the segment, and the entries'
 *  keys. @public @advanced */
export interface PxSegmentTrigger {
    readonly timeline?: string;
    readonly segment: string;
    readonly keys: ReadonlyArray<string>;
}

/** One flow action and the entries that press it (2026-11-20). @public @advanced */
export interface PxFlowTrigger {
    readonly name: PxFlowAction;
    /** The step `flow.goTo` goes to — its KEY (`flowStepKey`). */
    readonly flowStep?: string;
    /** The flow a stepping action (`flow.next` …, {@link flowStepMoveOf}) steps through, as the action names it. */
    readonly flow?: string;
    /** The stream it moves, as the action names it (1.54). */
    readonly stream?: string;
    /** How the two steps hand over (1.34) — the entry's `with.transition`. */
    readonly transition?: PxStepTransition;
    readonly keys: ReadonlyArray<string>;
}

/** The built-in actions' settings with every default applied — see {@link resolveActions}; `whenFinished` is the
 *  timeline's own rule (a sensor's, not a button's) and is resolved beside them from `timeline.whenFinished`. The start
 *  has no settings since 1.26: it always plays from the start. @public @advanced */
export interface PxResolvedActions {
    readonly stopPlayback:   { readonly behavior: PxStopPlaybackBehavior };
    readonly outOfView: { readonly behavior: PxOutOfViewBehavior };
    readonly whenFinished: PxWhenFinished;
}

// ── CONTROL MODE (API review §1 / §7; `autoplay` → `playUsingActionTriggers` → `playerActionTriggers` (1.26) →
//    no prop at all: the file drives (2026-11-13)) ──
// Which set of props drives playback. Every component picked its own order, so
// `autoplay` + `showAtProgress={0.5}` played on React and Vue but seeked on React Native, and
// React let a REF choose the mode — `<SvgAnimationPlayer autoplay playerRef={api} />` never
// started, because the imperative branch replaced the trigger with an empty one.
//
// One order, decided once, used by web / react / vue / rn. This module owns the LOGIC and the
// WARNING TEXT only; each surface keeps its own `console.warn` wiring.

/** Which props drive playback. `playerRef` is deliberately NOT a mode: the handle is filled in
 *  every mode, so passing it alone leaves the document's own triggers in charge. * @public
 */
export const PxControlMode = {
    /** `showAsStatic` — the picture as drawn: no triggers, no scroll, every playback call ignored with a warning (PX1506). */
    static:    'static',
    /** `showAtProgress` / `showAtTime` — the host holds the frame; the component seeks and stays paused. */
    fixedTime: 'fixedTime',
    /** `playback` — the host holds the playback's position: `off` · `on` · `paused`. */
    playback:   'playback',
    /** `disableActions` (or `actions: null`) — nothing fires by itself; code presses the buttons. */
    manual:    'manual',
    /** No control prop (the default) — the document's `actions` drive it, or the `actions` list given instead
     *  (`actionTriggers` until 1.29). */
    actions: 'actions',
} as const;

export type PxControlMode = typeof PxControlMode[keyof typeof PxControlMode];

/**
 * The control props EVERY surface takes — the web player's options and the pre-rendered builds' too. Left out, all
 * three: the file's own `actions` drive it, the way the editor saved it. One at a time; a mix warns (PX1501).
 * @public
 */
export interface PxCommonControlProps {
    /**
     * The picture as drawn — nothing plays, whatever the file says: no triggers, no scroll, and every playback call
     * (`timeline.start()`, a seek, `timeline.setSpeed()`, …) is ignored with a warning (PX1506). The reads still answer.
     * Beats every other control prop.
     */
    showAsStatic?: boolean;
    /** Manual: the file's `actions` are switched off, so nothing starts it by itself — your code presses the buttons
     *  (`timeline.start()`, …). `actions: null` (or `[]`) says the same. (`disableActionTriggers` until 1.29.) */
    disableActions?: boolean;
    /**
     * The entries to use INSTEAD of the file's `actions` — a REPLACEMENT of the whole list, as in the file: entries
     * left out are not there, never the file's (they belong together: switching `hoverIn` → `click` wants other
     * pause / stop entries too). `null` or `[]`: none, the same as `disableActions`. Left out: the file's own.
     * (`actionTriggers` until 1.29.)
     */
    actions?: PxActionsInput | null;
}

/**
 * Every control prop, each optional and in any mix — what {@link resolveControlMode} reads, so a JavaScript caller's
 * conflicting set still gets its PX1501 warning. Components TYPE their props as {@link PxControlProps} (one family).
 * @public @advanced
 */
export interface PxAnyControlProps extends PxCommonControlProps {
    /**
     * SHOW one frame — nothing plays: the position counted in iterations, in the order they play — `0` the first frame,
     * `1` the end of the first iteration, `1.2` 20 % into the second (an `alternate` second pass runs backwards, so that
     * is the frame at 80 %). Clamped to `0 … iterations`; nothing wraps. The read twin is the handle's
     * `getCurrentProgress()`.
     */
    showAtProgress?: number;
    /** SHOW the frame at this time, ms into ONE iteration (0..duration). The read twin is `getCurrentTime()`. Ms like
     *  every time on this API (WAAPI's unit), so not `showAtMs`; `show…` because a driver is named by its verb — it
     *  shows a frame, it never plays. */
    showAtTime?: number;
    /** THE LEVER — the playback's position, held: `off` (no playback — a change to it presses `timeline.stop()`, a mount with it
     *  presses nothing), `on` (a playback: from `off` or `finished` `timeline.start()` — a one-shot plays to its end and rests
     *  there, the pose without motion is `showAtProgress={1}`; from `paused` `timeline.resume()`), `paused` (the playback frozen
     *  where it is: from `on` `timeline.pause()`; from `off` `timeline.start()` + `timeline.pause()` — the first frame, held). The two
     *  levers of the box (the playback on / off, the freeze on / off) folded into ONE word with no invalid pair: `paused`
     *  without a playback cannot be written. `play` because a driver prop starts with its verb (`play…` plays, `show…`
     *  shows a frame) — here the noun alone, since the noun is the media word (`playRun` in 1.24; `play` / `pause` /
     *  `playState` until 1.23). The readout is
     *  `timeline.getState()`: the request says `on`, the result says `playing` or `finished`. */
    playback?: PxPlayback;
    // TODO: `playUsingScrollTimeline?: PxScrollTimeline` — the scroll driver, a
    // full scroll-driven timeline config, when scroll-driven playback lands. A driver is named by its verb: `play…`
    // when it plays, `show…` when it only shows a frame.
}

/** One driver family's props, every other control prop typed `never` — so two families do not compile together. */
type PxOnlyControlProps<K extends keyof PxAnyControlProps> =
    Pick<PxAnyControlProps, K> & { [P in Exclude<keyof PxAnyControlProps, K>]?: never };

/**
 * The control props every framework component takes — ONE driver family at a time, checked by TypeScript:
 * `showAsStatic` · `showAtProgress` · `showAtTime` · `playback` · `disableActions` · `actions`. None of
 * them: the file's own triggers drive it. Two families at once do not compile; a JavaScript caller gets the precedence
 * of {@link resolveControlMode} and a PX1501 warning.
 * ONE definition (review §9) — React, Vue and React Native take it, so the hover text is what their users see.
 * @public
 */
export type PxControlProps =
    | PxOnlyControlProps<'showAsStatic'>
    | PxOnlyControlProps<'showAtProgress'>
    | PxOnlyControlProps<'showAtTime'>
    | PxOnlyControlProps<'playback'>
    | PxOnlyControlProps<'disableActions'>
    | PxOnlyControlProps<'actions'>;

/** The positions of the `playback` prop — what a host can ASK for: `off` (no playback), `on` (a playback), `paused` (the playback
 *  frozen). The player's own readout, {@link PxPlaybackState}, says what it IS (`playing` or `finished` for `on`, plus the
 *  states it reaches by itself). @public */
export const PxPlayback = {
    off:    'off',
    on:     'on',
    paused: 'paused',
} as const;
export type PxPlayback = typeof PxPlayback[keyof typeof PxPlayback];

/** The chosen mode plus any conflict warnings — ready-made sentences, so three components
 *  cannot word the same conflict three ways. * @public
 */
export interface PxResolvedControlMode {
    readonly mode: PxControlMode;
    readonly warnings: ReadonlyArray<string>;
}

/** One rung of the precedence ladder: the prop names a warning uses, whether they were given, the mode they pick. */
interface PxControlTier {
    readonly name: string;
    readonly given: boolean;
    readonly mode: PxControlMode;
}

/** An `actions` value that IS a list — `null` (none) and `undefined` (the file's own) are not. */
function isActionsList(value: PxActionsInput | null | undefined): value is PxActionsInput {
    return typeof value === 'object' && value !== null;
}

// @px-area control
/**
 * Picks the control mode from the props (or the web player's options) given.
 *
 * PRECEDENCE, most specific first:
 *   1. `showAsStatic` — the picture as drawn; nothing may move it
 *   2. `showAtProgress` / `showAtTime` — an explicit position is the most precise instruction there is
 *   3. `playback` — the playback's position, held by the host
 *   4. `disableActions` (or `actions: null`) — manual: code presses the buttons
 *   5. otherwise `actions` — the file's own, or the list given instead
 *
 * `playerRef` is absent on purpose. A ref is a handle, not an instruction: it is populated in
 * every mode, so a bare component + `playerRef` plays as the file says AND gives you the handle.
 *
 * A warning is produced only when props from two different tiers are set together — the
 * lower tier is then ignored, and silence about that is what made this hard to debug.
 * @public
 */
export function resolveControlMode(props: PxAnyControlProps): PxResolvedControlMode {
    const warnings: Array<string> = [];
    const named = (a: string, b: string, winner: string): string =>
        a + ' and ' + b + ' were both set — ' + winner + ' wins, ' + (winner === a ? b : a) + ' is ignored.';
    if (props.showAtProgress !== undefined && props.showAtTime !== undefined) warnings.push(named('showAtProgress', 'showAtTime', 'showAtProgress'));

    const tiers: ReadonlyArray<PxControlTier> = [
        { name: 'showAsStatic', given: !!props.showAsStatic, mode: PxControlMode.static },
        { name: 'showAtProgress/showAtTime', given: props.showAtProgress !== undefined || props.showAtTime !== undefined, mode: PxControlMode.fixedTime },
        { name: 'playback', given: props.playback !== undefined, mode: PxControlMode.playback },
        { name: props.disableActions ? 'disableActions' : 'actions', given: !!props.disableActions || props.actions === null, mode: PxControlMode.manual },
        { name: 'actions', given: isActionsList(props.actions), mode: PxControlMode.actions },
    ];
    const winner = tiers.find(t => t.given);
    if (!winner) return { mode: PxControlMode.actions, warnings };
    for (const tier of tiers) {
        if (tier !== winner && tier.given) warnings.push(named(winner.name, tier.name, winner.name));
    }
    return { mode: winner.mode, warnings };
}

// @px-area control
/**
 * True when the surface must take the document's triggers over — replaced by an EMPTY block
 * (`withoutTriggerDriver`), so nothing starts the animation by itself.
 *
 * Every mode except `actions` — the default, the one mode that says "let the entries decide" (the file's, or the list
 * given). `static` takes them over too, and more: see `withStaticPicture`.
 * @public
 */
export function controlModeTakesOverTrigger(mode: PxControlMode): boolean {
    return mode !== PxControlMode.actions;
}

// @px-area control
/** One entry or several, as an array. @public @advanced */
export function triggerEventList(events: PxTriggerEvents | undefined): ReadonlyArray<PxTriggerEventEntry> {
    return events === undefined ? [] : Array.isArray(events) ? events : [events];
}

/** The word of an entry. @public @advanced */
export function triggerEventOf(entry: PxTriggerEventEntry): PxTriggerEvent {
    return typeof entry === 'string' ? entry : entry.event;
}

/** The filter's fields in a fixed order, as one spelling — part of an entry's key. Each field read by its name. */
function filterKeyOf(filter: PxTriggerEventFilter | undefined): string {
    if (!filter) return '';
    const parts: Array<string> = [];
    const add = (name: string, value: string | number | boolean | undefined): void => { if (value !== undefined) parts.push(name + '=' + String(value)); };
    add('key', filter.key); add('code', filter.code); add('ctrlKey', filter.ctrlKey); add('shiftKey', filter.shiftKey);
    add('altKey', filter.altKey); add('metaKey', filter.metaKey); add('metaOrCtrlKey', filter.metaOrCtrlKey);
    return parts.join(';');
}

/** An entry's key — see {@link PxTriggerEventSpec.key}. @public @advanced */
export function triggerKeyOf(entry: PxTriggerEventEntry): string {
    return triggerSpecOf(entry).key;
}

/** An entry in its settings form. @public @advanced */
export function triggerSpecOf(entry: PxTriggerEventEntry): PxTriggerEventSpec {
    if (typeof entry === 'string') return { key: entry, event: entry };
    const filter = filterKeyOf(entry.with);
    const plain = entry.element === undefined && entry.selector === undefined && filter === '';
    const key = plain ? entry.event : [entry.event, entry.element ?? '', entry.selector ?? '', filter].join('|');
    const spec: { -readonly [K in keyof PxTriggerEventSpec]: PxTriggerEventSpec[K] } = { key, event: entry.event };
    if (entry.element !== undefined) spec.element = entry.element;
    if (entry.selector !== undefined) spec.selector = entry.selector;
    if (entry.with !== undefined && filter !== '') spec.filter = entry.with;
    return spec;
}

/** The spec with its word swapped for its counterpart (hoverIn ↔ hoverOut, pointerDown ↔ pointerUp, …), or undefined. */
function counterpartSpecOf(spec: PxTriggerEventSpec): PxTriggerEventSpec | undefined {
    const event = counterpartTriggerEvent(spec.event);
    if (event === undefined) return undefined;
    // the resume a pause implies holds where the pause does (its `from`)
    return scopedSpecOf(triggerSpecOf({ event, element: spec.element, selector: spec.selector, with: spec.filter }), spec.from, spec.condition);
}

/** A spec limited to a step, with a condition of its own — all part of its key, so it is its own entry. */
function scopedSpecOf(spec: PxTriggerEventSpec, from: string | undefined, condition: string | undefined): PxTriggerEventSpec {
    if (from === undefined && condition === undefined) return spec;
    const key = [spec.key, from !== undefined ? 'from:' + from : '', condition !== undefined ? 'if:' + condition : ''].filter(Boolean).join('|');
    const out: { -readonly [K in keyof PxTriggerEventSpec]: PxTriggerEventSpec[K] } = { ...spec, key };
    if (from !== undefined) out.from = from;
    if (condition !== undefined) out.condition = condition;
    return out;
}

/** The step an action is limited to (its entry's `when.flowStep`, 1.38) — its key; undefined: none named, it holds at any step.
 *  @public @advanced */
export function fromStepOf(action: Pick<PxFlatAction, 'from'>): string | undefined {
    return typeof action.from === 'string' && action.from !== '' ? action.from : undefined;
}

/** An entry whose event is a page event — the only kind a page listens for. @public @advanced */
export type PxPageEventAction = PxFlatAction & { event: PxTriggerEvent };

/** True when the entry waits for a page event, not for a step's end. @public @advanced */
export function isPageEventAction(action: PxFlatAction): action is PxPageEventAction {
    return isPageEvent(action.event);
}

/** An entry's spec — its event, where it is heard, its fields, its step and its condition. @public @advanced */
export function actionSpecOf(action: PxPageEventAction): PxTriggerEventSpec {
    return scopedSpecOf(triggerSpecOf(actionEventEntry(action)), fromStepOf(action), action.condition);
}

/** The keys of `actions` an action's list may name ({@link allowedTriggerEvents}), each entry's spec recorded in `specs`. */
function actionKeysOf(allowed: ReadonlyArray<PxTriggerEvent>, actions: ReadonlyArray<PxFlatAction>, specs: Map<string, PxTriggerEventSpec>): ReadonlyArray<string> {
    const keys: Array<string> = [];
    for (const action of actions) {
        if (!isPageEventAction(action) || !allowed.includes(action.event)) continue;
        const spec = actionSpecOf(action);
        specs.set(spec.key, spec);
        if (!keys.includes(spec.key)) keys.push(spec.key);
    }
    return keys;
}

/** A list's entries that the list may name ({@link allowedTriggerEvents}) — the others are dropped — as keys, each
 *  entry's spec recorded in `specs`. */
function allowedKeysOf(allowed: ReadonlyArray<PxTriggerEvent>, events: PxTriggerEvents | undefined,
    specs: Map<string, PxTriggerEventSpec>): ReadonlyArray<string> {
    const keys: Array<string> = [];
    for (const entry of triggerEventList(events)) {
        if (!allowed.includes(triggerEventOf(entry))) continue;
        const spec = triggerSpecOf(entry);
        specs.set(spec.key, spec);
        if (!keys.includes(spec.key)) keys.push(spec.key);
    }
    return keys;
}

/** `list` plus the keys of `more` it does not name yet. */
function unionKeys(list: ReadonlyArray<string>, more: ReadonlyArray<string>): ReadonlyArray<string> {
    return more.length === 0 ? list : [...list, ...more.filter(e => !list.includes(e))];
}

// @px-area control
/** What resumes a paused playback (`flow.resume`) — derived, never configured for the built-in events: the counterpart of
 *  each `flow.pause` entry (hoverIn ↔ hoverOut, click → click, pointerDown ↔ pointerUp, keyDown ↔ keyUp — at the same
 *  place, with the same fields), plus the `flow.start` entries that do not also STOP it. Keys in, keys out; `specs`
 *  (absent: bare words only) says what an entry is and receives the counterparts. @public @advanced */
export function derivedResume(startPlayback: ReadonlyArray<string>, stopPlayback: ReadonlyArray<string>,
    pausePlayback: ReadonlyArray<string>, specs?: Map<string, PxTriggerEventSpec>): ReadonlyArray<string> {
    const counterparts: Array<string> = [];
    for (const key of pausePlayback) {
        const spec = specs?.get(key) ?? (isTriggerEvent(key) ? triggerSpecOf(key) : undefined);
        const counterpart = spec ? counterpartSpecOf(spec) : undefined;
        if (counterpart === undefined) continue;
        specs?.set(counterpart.key, counterpart);
        if (!counterparts.includes(counterpart.key)) counterparts.push(counterpart.key);
    }
    return unionKeys(counterparts, startPlayback.filter(e => !stopPlayback.includes(e)));
}

/** One entry or several, checked. @public @advanced */
export function isTriggerEvents(value: unknown): value is PxTriggerEvents {
    const entry = (v: unknown): boolean => typeof v === 'string' ? isTriggerEvent(v)
        : typeof v === 'object' && v !== null && !Array.isArray(v) && 'event' in v && typeof v.event === 'string' && isTriggerEvent(v.event);
    return Array.isArray(value) ? value.every(entry) : entry(value);
}

/** A bare event word. */
function isTriggerEvent(value: string): value is PxTriggerEvent {
    return (PX_ALL_TRIGGER_EVENTS as ReadonlyArray<string>).includes(value);
}

/** An action's event as a list entry — the bare word when it says nothing more, else the event object. @public @advanced */
export function actionEventEntry(action: PxPageEventAction): PxTriggerEventEntry {
    if (action.element === undefined && action.selector === undefined && action.with === undefined) return action.event;
    const entry: PxTriggerEventObject & { event: PxTriggerEvent } = { event: action.event };
    if (action.element !== undefined) entry.element = action.element;
    if (action.selector !== undefined) entry.selector = action.selector;
    if (action.with !== undefined) entry.with = action.with;
    return entry;
}

/** The entries of the actions called `name`, in the list's order. @public @advanced */
export function actionEntriesOf(actions: ReadonlyArray<PxFlatAction> | undefined, name: PxActionName): Array<PxTriggerEventEntry> {
    return (Array.isArray(actions) ? actions : []).filter(r => r.name === name).filter(isPageEventAction).map(actionEventEntry);
}

/** The actions as an `actions` list again, one per entry — the inverse of {@link actionEntriesOf} for a playback
 *  action. @public @advanced */
export function actionsOfEntries(name: PxActionName, entries: PxTriggerEvents | undefined, refs?: { timeline?: string; flowStep?: string; flow?: string }): Array<PxFlatAction> {
    return triggerEventList(entries).map((entry): PxFlatAction => {
        const action: PxFlatAction = typeof entry === 'string' ? { name: name, event: entry } : { name: name, event: entry.event };
        if (refs?.timeline !== undefined) action.timeline = refs.timeline;
        if (refs?.flowStep !== undefined) action.flowStep = refs.flowStep;
        if (refs?.flow !== undefined) action.flow = refs.flow;
        if (typeof entry !== 'string') {
            if (entry.element !== undefined) action.element = entry.element;
            if (entry.selector !== undefined) action.selector = entry.selector;
            if (entry.with !== undefined) action.with = entry.with;
        }
        return action;
    });
}

// ── THE FLAT FORMS THE ENGINES READ (1.33) ──────────────────────────────────────────────────────
// The file says an entry of `actions` as `{ name, with, triggers, when }` and a step as `{ id, flow, timeline,
// timelineOptions }`; the engines read one action per trigger and a step with its options laid flat. Both are made here —
// `deriveRuntimeView` puts them in the runtime view (`flatActions`, `flowStepViews`) — and an action goes back to an entry
// through `actionEntryOf`.

/** What an action acts on and how — read off an entry's `with`, by its `name`. @internal */
export interface PxActionTarget {
    timeline?: string;
    /** `timeline.playSegment`'s segment (1.35). */
    segment?: string;
    /** `flow.goTo`'s step — its KEY. */
    flowStep?: string;
    flow?: string;
    /** A move's stream of `flow` (1.54). */
    stream?: string;
    /** `variable.set`'s variable and value (1.49) — the value plain, or a `=formula`. */
    variable?: string;
    value?: PxVariableValue;
    /** A flow action's hand-over — its `with.transition` (the flow's machine). */
    transition?: PxStepTransition;
}

/** An entry's arguments read by its `name` — what {@link flatActionsOf} puts on each of its actions; an entry with no
 *  triggers has them too. @internal */
export function actionTargetOf(entry: PxActionEntry): PxActionTarget {
    switch (entry.name) {
        case PxFlowAction.goTo: {
            const flow = entry.with?.flow, step = entry.with?.step;
            const ok = typeof flow === 'string' && typeof step === 'string';
            return { flowStep: ok ? flowStepKey(flow, step) : undefined, flow: ok ? flow : undefined, transition: entry.with?.transition };
        }
        case PxTimelineAction.playSegment: return { timeline: entry.with?.timeline, segment: entry.with?.segment };
        case PxFlowAction.next:
        case PxFlowAction.previous:
        case PxFlowAction.nextOrEntry:
        case PxFlowAction.previousOrLast: return { flow: entry.with?.flow, stream: entry.with?.stream, transition: entry.with?.transition };
        case PxVariableAction.set: return { variable: entry.with?.variable, value: entry.with?.value };
        default: return { flow: entry.with?.flow };
    }
}

/** `actions` laid flat — one action per trigger of each entry, in order (1.33). An entry with no triggers gives none. What
 *  the engines read: the runtime view's `flatActions`. @public @advanced */
export function flatActionsOf(entries: PxActionsInput | undefined, flows?: ReadonlyArray<PxFlow>): Array<PxFlatAction> {
    const out: Array<PxFlatAction> = [];
    for (const entry of Array.isArray(entries) ? entries : []) {
        if (!entry || typeof entry !== 'object' || typeof entry.name !== 'string') continue;
        const target = actionTargetOf(entry);
        const from = fromKeyOf(entry.when, flows);
        const condition = entry.when?.condition;
        for (const trigger of Array.isArray(entry.triggers) ? entry.triggers : []) {
            if (!trigger || typeof trigger !== 'object' || typeof trigger.event !== 'string') continue;
            const action: PxFlatAction = { name: entry.name, event: trigger.event };
            if (target.timeline !== undefined) action.timeline = target.timeline;
            if (target.segment !== undefined) action.segment = target.segment;
            if (target.flowStep !== undefined) action.flowStep = target.flowStep;
            if (target.flow !== undefined) action.flow = target.flow;
            if (target.stream !== undefined) action.stream = target.stream;
            if (trigger.element !== undefined) action.element = trigger.element;
            if (trigger.selector !== undefined) action.selector = trigger.selector;
            if (trigger.with !== undefined) action.with = trigger.with;
            if (from !== undefined) action.from = from;
            if (target.transition !== undefined) action.transition = target.transition;
            if (target.variable !== undefined) action.variable = target.variable;
            if (target.value !== undefined) action.value = target.value;
            if (condition !== undefined) action.condition = condition;
            out.push(action);
        }
    }
    return out;
}

/** The entries that act when their `when` becomes true — no triggers, a `when.condition` (1.33, D5); in order. What the
 *  engines watch: the runtime view's `flatConditions`. @public @advanced */
export function flatConditionsOf(entries: PxActionsInput | undefined, flows?: ReadonlyArray<PxFlow>): Array<PxFlatCondition> {
    const out: Array<PxFlatCondition> = [];
    for (const entry of Array.isArray(entries) ? entries : []) {
        if (!entry || typeof entry !== 'object' || typeof entry.name !== 'string') continue;
        if (Array.isArray(entry.triggers) && entry.triggers.length) continue;
        const condition = entry.when?.condition;
        if (typeof condition !== 'string' || condition.trim() === '') continue;
        const target = actionTargetOf(entry);
        const action: PxFlatCondition = { name: entry.name, condition };
        if (target.timeline !== undefined) action.timeline = target.timeline;
        if (target.segment !== undefined) action.segment = target.segment;
        if (target.flowStep !== undefined) action.flowStep = target.flowStep;
        if (target.flow !== undefined) action.flow = target.flow;
        if (target.stream !== undefined) action.stream = target.stream;
        const from = fromKeyOf(entry.when, flows);
        if (from !== undefined) action.from = from;
        if (target.transition !== undefined) action.transition = target.transition;
        if (target.variable !== undefined) action.variable = target.variable;
        if (target.value !== undefined) action.value = target.value;
        out.push(action);
    }
    return out;
}

/** A condition action as an entry of `actions` again — no triggers (the inverse of {@link flatConditionsOf}). @public @advanced */
export function conditionEntryOf(action: PxFlatCondition): PxActionEntry {
    return { ...actionEntryOf({ ...action, event: PxTriggerEvent.load }), triggers: [] };
}

/** A flat action as an entry of `actions` again — one trigger (the inverse of {@link flatActionsOf} for one action).
 *  @public @advanced */
export function actionEntryOf(action: PxFlatAction): PxActionEntry {
    const trigger: PxTriggerEventObject = { event: action.event };
    if (action.element !== undefined) trigger.element = action.element;
    if (action.selector !== undefined) trigger.selector = action.selector;
    if (action.with !== undefined) trigger.with = action.with;
    const when: { flowStep?: { flow: string; step: string }; entry?: { flow: string; stream?: string }; condition?: string } = {};
    const from = fromStepOf(action);
    const fromRef = from !== undefined ? flowStepOfKey(from) : undefined;
    if (fromRef) when.flowStep = { flow: fromRef.flow, step: fromRef.step };
    const entryRef = from !== undefined ? flowEntryOfKey(from) : undefined;
    if (entryRef) when.entry = { flow: entryRef.flow, ...(entryRef.stream ? { stream: entryRef.stream } : {}) };
    if (action.condition !== undefined) when.condition = action.condition;
    const rest = { triggers: [trigger], ...(Object.keys(when).length ? { when } : {}) };
    switch (action.name) {
        case PxFlowAction.goTo: {
            const ref = action.flowStep !== undefined ? flowStepOfKey(action.flowStep) : undefined;
            return { name: action.name, with: { flow: ref?.flow ?? action.flow ?? '', step: ref?.step ?? '',
                ...(action.transition !== undefined ? { transition: action.transition } : {}) }, ...rest };
        }
        case PxFlowAction.next:
        case PxFlowAction.previous:
        case PxFlowAction.nextOrEntry:
        case PxFlowAction.previousOrLast:
            return { name: action.name, with: { flow: action.flow ?? '', ...(action.stream !== undefined ? { stream: action.stream } : {}), ...(action.transition !== undefined ? { transition: action.transition } : {}) }, ...rest };
        case PxTimelineAction.playSegment:
            return { name: action.name, with: { segment: action.segment ?? '', ...(action.timeline !== undefined ? { timeline: action.timeline } : {}) }, ...rest };
        case PxVariableAction.set:
            return { name: action.name, with: { variable: action.variable ?? '', value: action.value ?? '' }, ...rest };
        default:
            return { name: action.name, ...(action.flow !== undefined ? { with: { flow: action.flow } } : {}), ...rest };
    }
}

const isRecordValue = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A `byTimeline` entry's LOCAL value (1.39) as it plays: one keyframe at time 0 — a track that holds it over the whole
 *  timeline. @internal */
export function localValueKeyframe<V>(value: V): { time: number; value: V } {
    return { time: 0, value };
}

/** A `byTimeline` entry as it plays: its keyframes; none — its local `value` (`localValueKeyframe`); neither —
 *  `undefined`, the entry says nothing about its timeline. @internal */
export function trackKeyframesOf(track: unknown): ReadonlyArray<unknown> | undefined {
    if (!isRecordValue(track)) return undefined;
    if (Array.isArray(track.keyframes) && track.keyframes.length) return track.keyframes;
    return track.value !== undefined ? [localValueKeyframe(track.value)] : undefined;
}

/** The timeline `name` names in `timelines` (1.35) — the first with it; none (or an empty name) is the timeline with no name
 *  (1.36 — the alias `default` until then), or the file's only one (1.40). None when the file lacks it. @internal */
export function timelineByName(timelines: ReadonlyArray<unknown> | undefined, name: string | undefined): Record<string, unknown> | undefined {
    const list = Array.isArray(timelines) ? timelines.filter(isRecordValue) : [];
    if (name === undefined || name === PX_DEFAULT_TIMELINE) {
        // the one with no name — or the file's only one, named or not (1.40)
        const unnamed = list.find(t => typeof t.name !== 'string') ?? (list.length === 1 ? list[0] : undefined);
        if (unnamed || name === undefined) return unnamed;
    }
    return list.find(t => t.name === name);
}

/** The segment `name` of `timeline` — the first with it; none when it has none. @internal */
export function segmentByName(timeline: Record<string, unknown> | undefined, name: string): PxTimelineSegment | undefined {
    const list = timeline && Array.isArray(timeline.segments) ? timeline.segments : [];
    for (const seg of list) {
        if (!isRecordValue(seg) || seg.name !== name || typeof seg.inTime !== 'number' || typeof seg.outTime !== 'number') continue;
        const out: PxTimelineSegment = { name, inTime: seg.inTime, outTime: seg.outTime };
        if (typeof seg.iterations === 'number' || seg.iterations === 'infinite') out.iterations = seg.iterations;
        if (seg.iterationDirection === PxPlaybackDirection.normal || seg.iterationDirection === PxPlaybackDirection.reverse
            || seg.iterationDirection === PxPlaybackDirection.alternate || seg.iterationDirection === PxPlaybackDirection.alternateReverse) out.iterationDirection = seg.iterationDirection;
        return out;
    }
    return undefined;
}

/** The steps of every flow as the engines read them (1.35) — each with its material resolved: its segment's range,
 *  repeats and direction laid flat on it (a step of the whole timeline: none — its timeline's own), `initial` on the step its
 *  stream's `initialStep` names; `id` its KEY ({@link flowStepKey}), `name` its own.
 *  Not read (the checks say why): a step of a flow or a stream with no name, a name used before in its flow (in any stream), a step naming a timeline or a
 *  segment the file lacks. A step that leaves its timeline out plays the timeline with no name (1.36). @public @advanced */
export function flowStepViewsOf(flows: ReadonlyArray<PxFlow> | undefined, timelines: ReadonlyArray<unknown> | undefined): Array<PxFlowStepView> {
    const out: Array<PxFlowStepView> = [];
    const seen = new Set<string>();
    for (const flow of Array.isArray(flows) ? flows : []) {
        if (!isRecordValue(flow) || typeof flow.name !== 'string' || flow.name === '') continue;
        for (const { stream, step } of streamStepsOf(flow)) {
            if (!isRecordValue(step) || typeof step.name !== 'string' || (step.timeline !== undefined && typeof step.timeline !== 'string')) continue;
            const key = flowStepKey(flow.name, step.name);
            if (seen.has(key)) continue;
            // it plays a flow (1.56): no timeline of its own
            if (typeof step.flow === 'string' && step.flow !== '') {
                seen.add(key);
                out.push({ id: key, name: step.name, flow: flow.name, stream: stream.name, plays: step.flow, ...(stream.initialStep === step.name ? { initial: true } : {}) });
                continue;
            }
            // left out: the timeline with no name — its name is none (PX_DEFAULT_TIMELINE) to the engines
            const timelineName = typeof step.timeline === 'string' ? step.timeline : PX_DEFAULT_TIMELINE;
            const timeline = timelineByName(timelines, timelineName);
            const seg = typeof step.segment === 'string' ? segmentByName(timeline, step.segment) : undefined;
            if (typeof step.segment === 'string' && !seg) continue;
            seen.add(key);
            const view: PxFlowStepView = { id: key, name: step.name, flow: flow.name, stream: stream.name, timeline: timelineName };
            if (seg) {
                view.segment = seg.name;
                view.inTime = seg.inTime;
                view.outTime = seg.outTime;
                if (seg.iterations !== undefined) view.iterations = seg.iterations;
                if (seg.iterationDirection !== undefined) view.iterationDirection = seg.iterationDirection;
            }
            if (stream.initialStep === step.name) view.initial = true;
            out.push(view);
        }
    }
    return out;
}

/** A stream that is one whole timeline (1.58) — whatever else is written on it is not read. @internal */
export const isTimelineStream = (v: unknown): v is PxStream & { timeline: string } => isRecordValue(v) && typeof v.timeline === 'string';

/** A stream of steps, as it is read. @internal */
export type PxStepStream = PxStream & { name: string };

const isNamedStream = (v: unknown): v is PxStepStream => isRecordValue(v) && !isTimelineStream(v) && typeof v.name === 'string' && v.name !== '';

/** The timelines that are streams of a flow by themselves (1.58), each name once, in the file's order. @internal */
export function timelineStreamsOf(flow: unknown): Array<string> {
    const streams: Array<unknown> = isRecordValue(flow) && Array.isArray(flow.streams) ? flow.streams : [];
    return [...new Set(streams.filter(isTimelineStream).map(s => s.timeline))];
}

/** A flow's streams of steps that are read: named, each name once. @internal */
export function streamsOfFlow(flow: unknown): Array<PxStepStream> {
    const out: Array<PxStepStream> = [];
    for (const stream of isRecordValue(flow) && Array.isArray(flow.streams) ? flow.streams : []) {
        if (isNamedStream(stream) && !out.some(o => o.name === stream.name)) out.push(stream);
    }
    return out;
}

/** The steps of a flow, stream by stream, each with its stream. */
function streamStepsOf(flow: unknown): Array<{ stream: PxStepStream; step: unknown }> {
    return streamsOfFlow(flow).flatMap(stream => (Array.isArray(stream.steps) ? stream.steps : []).map((step: unknown) => ({ stream, step })));
}

/** A stream's KEY — the flow's name and the stream's together, unique in the file. @internal */
export function streamKey(flow: string, stream: string): string {
    return flow + KEY_SEPARATOR + stream;
}

/** Where each stream starts, as the file says it (`streams[].initialStep`) — by the stream's key ({@link streamKey}), the
 *  step's KEY. @public @advanced */
export function initialFlowStepsOf(flows: ReadonlyArray<PxFlow> | undefined): ReadonlyMap<string, string> {
    const out = new Map<string, string>();
    for (const flow of Array.isArray(flows) ? flows : []) {
        if (!isRecordValue(flow) || typeof flow.name !== 'string') continue;
        for (const stream of streamsOfFlow(flow)) {
            const key = streamKey(flow.name, stream.name);
            if (typeof stream.initialStep === 'string' && !out.has(key)) out.set(key, flowStepKey(flow.name, stream.initialStep));
        }
    }
    return out;
}

const recordsOf = (v: unknown): Array<Record<string, unknown>> => Array.isArray(v) ? v.filter(isRecordValue) : [];
const nameIn = (v: Record<string, unknown>): string | undefined => typeof v.name === 'string' && v.name !== '' ? v.name : undefined;

/** Whether the file writes a flow — then only its flows play; with none, its first timeline does ({@link lonePlayedTimelineOf}).
 *  @internal */
export function writesFlow(animator: unknown): boolean {
    return isRecordValue(animator) && recordsOf(animator.flows).some(f => nameIn(f) !== undefined);
}

// @px-importance important
/**
 * WHICH FLOW THE FILE PLAYS when the page says nothing (1.54) — the one rule, for the player and for an editor showing it:
 *
 * | the file | plays |
 * |---|---|
 * | `playByDefault` names a flow it has | that one — with nothing in it, nothing |
 * | it names no flow of the file, or is not written | the first flow that has a step, or a timeline of its own (1.58) — before those a step of another flow plays (1.56) |
 * | no flow has any | nothing (`undefined`) |
 * | it writes no flow | `undefined` — its first timeline plays ({@link lonePlayedTimelineOf}) |
 * @internal
 */
export function playedFlowOf(animator: unknown): string | undefined {
    if (!isRecordValue(animator)) return undefined;
    const flows = recordsOf(animator.flows).filter(f => nameIn(f) !== undefined);
    const pick = animator.playByDefault;
    if (typeof pick === 'string' && flows.some(f => nameIn(f) === pick)) return pick;
    const filled = flows.filter(f => streamStepsOf(f).length > 0 || timelineStreamsOf(f).length > 0);
    const played = new Set(flows.flatMap(f => flowsPlayedIn(f)));
    const first = filled.find(f => !played.has(nameIn(f) ?? '')) ?? filled[0];
    return first ? nameIn(first) : undefined;
}

/** The names of the flows the steps of `flow` play (1.56) — not its own. @internal */
export function flowsPlayedIn(flow: unknown): Array<string> {
    const own = isRecordValue(flow) ? nameIn(flow) : undefined;
    return streamStepsOf(flow).flatMap(({ step }) => isRecordValue(step) && typeof step.flow === 'string' && step.flow !== '' && step.flow !== own ? [step.flow] : []);
}

/** Whether flow `flow` is `other`, or plays it by a step — straight or through flows its steps play (1.56): a step of `other` cannot play
 *  `flow` then. @internal */
export function isFlowPlayedAround(flows: unknown, flow: string, other: string, seen: ReadonlyArray<string> = []): boolean {
    if (flow === other) return true;
    if (seen.includes(flow)) return false;
    return flowsPlayedIn(recordsOf(flows).find(f => nameIn(f) === flow)).some(next => isFlowPlayedAround(flows, next, other, [...seen, flow]));
}

/** The timeline a file with NO flow plays, by name — `''` (`PX_DEFAULT_TIMELINE`): the one with no name (also a file that writes
 *  no `timelines`: one clock timeline). A timeline its `currentTime` moves runs anyway (1.53) — the first one a clock moves, when
 *  there is one. @internal */
export function lonePlayedTimelineOf(animator: unknown): string {
    const timelines = isRecordValue(animator) ? recordsOf(animator.timelines) : [];
    const clock = timelines.find(t => t.type === 'scroll' || t.currentTime === undefined) ?? timelines[0];
    return clock ? nameIn(clock) ?? PX_DEFAULT_TIMELINE : PX_DEFAULT_TIMELINE;
}

/** The names a flow, its stream and its step get when a setting of the flow has to be written into a file that writes no flow. */
const IMPLIED_NAMES = { flow: 'Flow1', stream: 'Stream1', step: 'Timeline1' } as const;

/** Which flows {@link flowsWithSettings} writes on. @internal */
export enum PxSettingsReach {
    /** the flow the file plays — the one a writer's flat view is read from ({@link playedFlowSettings}) */
    playedFlow,
    /** every flow — the page's `timelineOptions` hold for whatever it plays, also after `playFlow(name)` */
    everyFlow,
}

/** `animator`'s flows with `settings` on those `reach` says — the others keep their own. A file that writes no flow gets the one it
 *  reads as: a stream with one step on the timeline it plays, and the timelines no clock moves each by itself. @internal */
export function flowsWithSettings(animator: unknown, settings: Readonly<Record<string, unknown>>, reach = PxSettingsReach.playedFlow): Array<unknown> {
    const flows: Array<unknown> = isRecordValue(animator) && Array.isArray(animator.flows) ? animator.flows : [];
    if (writesFlow(animator)) {
        const plays = playedFlowOf(animator);
        return flows.map(f => isRecordValue(f) && (reach === PxSettingsReach.everyFlow || f.name === plays) ? flowWithSettings(f, settings) : f);
    }
    const lone = lonePlayedTimelineOf(animator);
    const timelines = isRecordValue(animator) ? recordsOf(animator.timelines) : [];
    const nameOf = (t: Record<string, unknown>): string => nameIn(t) ?? PX_DEFAULT_TIMELINE;
    const isLoneScroll = timelines.some(t => nameOf(t) === lone && t.type === 'scroll');
    const byVariable = timelines.filter(t => t.type !== 'scroll' && t.currentTime !== undefined).map(nameOf);
    const clocked = isLoneScroll || byVariable.includes(lone) ? []
        : [{ name: IMPLIED_NAMES.stream, steps: [{ name: lone === PX_DEFAULT_TIMELINE ? IMPLIED_NAMES.step : lone, ...(lone === PX_DEFAULT_TIMELINE ? {} : { timeline: lone }) }] }];
    return [{ name: IMPLIED_NAMES.flow, ...settings, streams: [...clocked, ...(isLoneScroll ? [lone] : []).concat(byVariable).map(timeline => ({ timeline }))] }];
}

/** A flow with `settings` laid on it — its streams stay last, as it is written. */
function flowWithSettings(flow: Readonly<Record<string, unknown>>, settings: Readonly<Record<string, unknown>>): Record<string, unknown> {
    const { streams, ...rest } = flow;
    return { ...rest, ...settings, ...(streams !== undefined ? { streams } : {}) };
}

/** The flow of a document the player makes for itself — one step's, a hand-over's: one stream with one step, saying `settings`.
 *  @internal */
export function ownFlowOf(settings: Readonly<Record<string, unknown>>, names?: { readonly flow?: string; readonly stream?: string; readonly steps?: ReadonlyArray<string> }): Array<unknown> {
    const steps = (names?.steps ?? [IMPLIED_NAMES.step]).map(name => ({ name }));
    return [{ name: names?.flow ?? IMPLIED_NAMES.flow, ...settings, streams: [{ name: names?.stream ?? IMPLIED_NAMES.stream, steps }] }];
}

/** The settings of a flow that say something — picked off a record that may hold more. @internal */
export function flowSettingsOf(from: Readonly<Record<string, unknown>> | undefined): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    if (from) for (const key of PX_FLOW_SETTING_KEYS) if (from[key] !== undefined) out[key] = from[key];
    return out;
}

// @px-area control
/** A document's triggers with the lists normalised — see {@link PxResolvedTriggers}. Entries a playback action may not
 *  name are dropped ({@link triggerIssues} says which). `flow.resume` is {@link derivedResume} unless an action names
 *  it — then the actions are used as written. `stepIds`: the steps this player plays — a `flow.goTo` naming another
 *  is not read (`validateDocument` warns). @public @advanced */
export function resolveTriggers(actions: ReadonlyArray<PxFlatAction> | undefined, stepIds: ReadonlyArray<string> = []): PxResolvedTriggers {
    const specs = new Map<string, PxTriggerEventSpec>();
    if (!Array.isArray(actions)) return { startPlayback: [], playPlayback: [], stopPlayback: [], pausePlayback: [], resumePlayback: [], flows: [], segments: [], variables: [], specs };
    const listOf = (list: PxTriggerList): ReadonlyArray<string> => actionKeysOf(allowedTriggerEvents(list), actions.filter(r => r.name === list), specs);
    const startPlayback = listOf(PxTriggerList.startPlayback);
    const playPlayback = listOf(PxTriggerList.playPlayback);
    const stopPlayback = listOf(PxTriggerList.stopPlayback);
    const pausePlayback = listOf(PxTriggerList.pausePlayback);
    const resumePlayback = actions.some(r => r.name === PxTriggerList.resumePlayback) ? listOf(PxTriggerList.resumePlayback)
        : derivedResume(startPlayback, stopPlayback, pausePlayback, specs);
    const flows: Array<{ name: PxFlowAction; flowStep?: string; flow?: string; stream?: string; transition?: PxStepTransition; keys: Array<string> }> = [];
    if (stepIds.length) {
        for (const action of actions) {
            if (!isFlowAction(action.name)) continue;
            if (action.name === PxFlowAction.goTo && (action.flowStep === undefined || !stepIds.includes(action.flowStep))) continue;
            // a step's end is the flow's own (`atEndActionOf`) — no page event to listen for
            if (!isPageEventAction(action)) continue;
            const spec = actionSpecOf(action);
            specs.set(spec.key, spec);
            // entries with the same target and the same hand-over share one trigger (1.34: a different `transition` is another)
            const handover = JSON.stringify(action.transition ?? null);
            const same = flows.find(t => t.name === action.name && t.flowStep === action.flowStep && t.flow === action.flow && t.stream === action.stream && JSON.stringify(t.transition ?? null) === handover);
            if (same) { if (!same.keys.includes(spec.key)) same.keys.push(spec.key); continue; }
            const trigger: { name: PxFlowAction; flowStep?: string; flow?: string; stream?: string; transition?: PxStepTransition; keys: Array<string> } = { name: action.name, keys: [spec.key] };
            if (action.flowStep !== undefined && action.name === PxFlowAction.goTo) trigger.flowStep = action.flowStep;
            if (action.flow !== undefined && action.name !== PxFlowAction.goTo) trigger.flow = action.flow;
            if (action.stream !== undefined && action.name !== PxFlowAction.goTo) trigger.stream = action.stream;
            if (action.transition !== undefined) trigger.transition = action.transition;
            flows.push(trigger);
        }
    }
    // `timeline.playSegment` (1.35): one trigger per timeline and segment
    const segments: Array<{ timeline?: string; segment: string; keys: Array<string> }> = [];
    for (const action of actions) {
        if (action.name !== PxTimelineAction.playSegment || typeof action.segment !== 'string' || !isPageEventAction(action)) continue;
        const spec = actionSpecOf(action);
        specs.set(spec.key, spec);
        const same = segments.find(t => t.timeline === action.timeline && t.segment === action.segment);
        if (same) { if (!same.keys.includes(spec.key)) same.keys.push(spec.key); continue; }
        segments.push({ ...(action.timeline !== undefined ? { timeline: action.timeline } : {}), segment: action.segment, keys: [spec.key] });
    }
    // `variable.set` (1.49): one per entry heard on a page event — run before the moves of the same key (`fire`)
    const variables: Array<PxVariableSetTrigger> = [];
    for (const action of actions) {
        if (action.name !== PxVariableAction.set || typeof action.variable !== 'string' || action.value === undefined || !isPageEventAction(action)) continue;
        const spec = actionSpecOf(action);
        specs.set(spec.key, spec);
        variables.push({ variable: action.variable, value: action.value, key: spec.key });
    }
    return { startPlayback, playPlayback, stopPlayback, pausePlayback, resumePlayback, flows, segments, variables, specs };
}

/** What {@link triggerIssues} reports. @public @advanced */
export const PxTriggerIssueKind = {
    /** The list may not name the event ({@link allowedTriggerEvents}) — it is dropped. */
    eventNotAllowed: 'eventNotAllowed',
    /** Two lists react to the event in the same state: `flow.stop` with `flow.pause` (playing — the pause wins),
     *  `flow.stop` with a pause's counterpart (paused — the resume wins), or `flow.start` with `flow.play`
     *  (off — the start wins). The file should name one. */
    collision:       'collision',
    /** The file's `flow.resume` list names an event the derivation would not (no `flow.pause` event's counterpart, no
     *  `flow.start` event that does not stop) — honoured as written, noted so a surprising resume is no mystery. */
    resumeExtra:     'resumeExtra',
    /** The file's `flow.resume` list leaves out an event the derivation would name — a `flow.pause` event whose
     *  counterpart no longer resumes it (that pause then waits for `flow.start` or `flow.stop`). Honoured as written. */
    resumeMissing:   'resumeMissing',
} as const;

export type PxTriggerIssueKind = typeof PxTriggerIssueKind[keyof typeof PxTriggerIssueKind];

/** One problem with a triggers block — structured, so a caller decides on `kind`, never on text. @public @advanced */
export interface PxTriggerIssue {
    readonly kind: PxTriggerIssueKind;
    /** The list that names the event (`flow.stop` for a collision). */
    readonly list: PxTriggerList;
    /** The entry's key ({@link triggerKeyOf}) — the bare word for a word. */
    readonly event: string;
    /** A collision's other list — `flow.pause`, `flow.resume` or `flow.play`. */
    readonly otherList?: PxTriggerList;
}

// @px-area control
/** Every problem with a triggers list, for the players to warn about and the Editor to show — see
 *  {@link PxTriggerIssueKind}. An empty array is a clean list. @public @advanced */
export function triggerIssues(actions: ReadonlyArray<PxFlatAction> | undefined): Array<PxTriggerIssue> {
    if (!Array.isArray(actions)) return [];
    const issues: Array<PxTriggerIssue> = [];
    const lists: ReadonlyArray<PxTriggerList> = [PxTriggerList.startPlayback, PxTriggerList.playPlayback, PxTriggerList.stopPlayback,
        PxTriggerList.pausePlayback, PxTriggerList.resumePlayback];
    for (const list of lists) {
        const allowed = allowedTriggerEvents(list);
        for (const entry of actionEntriesOf(actions, list)) {
            if (!allowed.includes(triggerEventOf(entry))) issues.push({ kind: PxTriggerIssueKind.eventNotAllowed, list, event: triggerKeyOf(entry) });
        }
    }
    const resolved = resolveTriggers(actions);
    if (actions.some(r => r.name === PxTriggerList.resumePlayback)) {
        // only the events a resume list may name count — `load` is derived (a start that does not stop) but never listable
        const resumable = allowedTriggerEvents(PxTriggerList.resumePlayback);
        const specs = new Map(resolved.specs);
        const derived = derivedResume(resolved.startPlayback, resolved.stopPlayback, resolved.pausePlayback, specs)
            .filter(e => { const spec = specs.get(e); return spec !== undefined && resumable.includes(spec.event); });
        for (const event of resolved.resumePlayback) {
            if (!derived.includes(event)) issues.push({ kind: PxTriggerIssueKind.resumeExtra, list: PxTriggerList.resumePlayback, event });
        }
        for (const event of derived) {
            if (!resolved.resumePlayback.includes(event)) issues.push({ kind: PxTriggerIssueKind.resumeMissing, list: PxTriggerList.resumePlayback, event });
        }
    }
    const counterparts = derivedResume([], [], resolved.pausePlayback, new Map(resolved.specs));
    for (const event of resolved.stopPlayback) {
        if (resolved.pausePlayback.includes(event)) issues.push({ kind: PxTriggerIssueKind.collision, list: PxTriggerList.stopPlayback, event, otherList: PxTriggerList.pausePlayback });
        if (counterparts.includes(event)) issues.push({ kind: PxTriggerIssueKind.collision, list: PxTriggerList.stopPlayback, event, otherList: PxTriggerList.resumePlayback });
    }
    for (const event of resolved.startPlayback) {
        if (resolved.playPlayback.includes(event)) issues.push({ kind: PxTriggerIssueKind.collision, list: PxTriggerList.startPlayback, event, otherList: PxTriggerList.playPlayback });
    }
    return issues;
}

// @px-area control
/** What a timeline does by itself — `whenStopped`, `whenOutOfView`, `whenFinished` — with every default applied (1.29;
 *  the `actions` block until then); `whenFinished` — the caller's, when it has a newer one (a step's). @public @advanced */
export function resolveActions(cfg: Pick<PxAnimatorRuntimeConfig, 'whenStopped' | 'whenOutOfView' | 'whenFinished'> | undefined, whenFinished?: PxWhenFinished): PxResolvedActions {
    return {
        stopPlayback:   { behavior: cfg?.whenStopped ?? PX_PLAYBACK_DEFAULTS.stopPlaybackBehavior },
        outOfView: { behavior: cfg?.whenOutOfView ?? PX_PLAYBACK_DEFAULTS.outOfViewBehavior },
        whenFinished: whenFinished ?? cfg?.whenFinished ?? PX_PLAYBACK_DEFAULTS.whenFinished,
    };
}

/** The visibility gate with its defaults applied: how `outOfView` reacts (`actions.outOfView`) and when
 *  the view sensor counts the graphic as seen (the two timeline numbers). Read from the runtime view by every
 *  player. @public @advanced */
export interface PxResolvedGate {
    readonly outOfView: PxOutOfViewBehavior;
    readonly inViewThreshold: number;
    readonly inViewDebounce: number;
}

// @px-area control
/** The gate of a runtime view, defaulted — see {@link PxResolvedGate}. @public @advanced */
export function resolveGate(cfg: Pick<PxAnimatorRuntimeConfig, 'whenOutOfView' | 'inViewThreshold' | 'inViewDebounce'> | undefined): PxResolvedGate {
    return {
        outOfView: cfg?.whenOutOfView ?? PX_PLAYBACK_DEFAULTS.outOfViewBehavior,
        inViewThreshold: cfg?.inViewThreshold ?? PX_PLAYBACK_DEFAULTS.inViewThreshold,
        inViewDebounce: cfg?.inViewDebounce ?? PX_PLAYBACK_DEFAULTS.inViewDebounce,
    };
}

/** The playback's state — the one readout (`timeline.getState()`): `off` = no playback (before the first, back at the rest pose
 *  after a stop; WAAPI's `idle`, `idle` here until 1.23); `playing` · `paused` · `finished` = a playback (`finished` reached
 *  its end — whatever `whenFinished` then shows, 1.26 — until the next start or stop; `paused` also after a seek that was
 *  not made while playing); `returning` = no playback, but the picture still plays back to the rest pose (a stop with
 *  `animateToStart` — SVGator's `rollback`); `scrubbing` = a scroll timeline, always: the scrolling moves the playhead, so
 *  it never starts, pauses or finishes; `destroyed` = after `destroy()`, every call a no-op. Which button an event
 *  presses in each state: {@link triggerActionFor}. @public @advanced */
export const PxPlaybackState = {
    off:       'off',
    playing:   'playing',
    paused:    'paused',
    finished:  'finished',
    returning: 'returning',
    scrubbing: 'scrubbing',
    destroyed: 'destroyed',
} as const;
export type PxPlaybackState = typeof PxPlaybackState[keyof typeof PxPlaybackState];

/** What the state rule asks for when an event arrives — one of the five buttons. @public @advanced */
export const PxTriggerAction = {
    startPlayback:  PxTriggerList.startPlayback,
    playPlayback:   PxTriggerList.playPlayback,
    stopPlayback:   PxTriggerList.stopPlayback,
    pausePlayback:  PxTriggerList.pausePlayback,
    resumePlayback: PxTriggerList.resumePlayback,
} as const;
export type PxTriggerAction = typeof PxTriggerAction[keyof typeof PxTriggerAction];

// @px-area control
/** Whether any of the five lists names the event — the wiring listens only for those. @public @advanced */
export function triggerListsEvent(triggers: PxResolvedTriggers, event: string): boolean {
    return triggers.startPlayback.includes(event) || triggers.playPlayback.includes(event) || triggers.stopPlayback.includes(event)
        || triggers.pausePlayback.includes(event) || triggers.resumePlayback.includes(event)
        || triggers.flows.some(s => s.keys.includes(event));
}

// @px-area control
/** Every key the lists and the state actions name — what the wiring listens for, each once. @public @advanced */
export function triggerKeys(triggers: PxResolvedTriggers): ReadonlyArray<string> {
    const keys: Array<string> = [];
    const add = (list: ReadonlyArray<string>): void => { for (const k of list) if (!keys.includes(k)) keys.push(k); };
    // the variables' keys first (1.49): on one element and one event their listeners come first — a set before the moves
    add(triggers.variables.map(v => v.key));
    add(triggers.startPlayback); add(triggers.playPlayback); add(triggers.stopPlayback); add(triggers.pausePlayback); add(triggers.resumePlayback);
    for (const s of triggers.flows) add(s.keys);
    for (const s of triggers.segments) add(s.keys);
    return keys;
}

// @px-area control
/** One resolved list, by the button it presses. */
function triggerListOf(triggers: PxResolvedTriggers, action: PxTriggerAction): ReadonlyArray<string> {
    switch (action) {
        case PxTriggerAction.startPlayback: return triggers.startPlayback;
        case PxTriggerAction.playPlayback: return triggers.playPlayback;
        case PxTriggerAction.stopPlayback: return triggers.stopPlayback;
        case PxTriggerAction.pausePlayback: return triggers.pausePlayback;
        case PxTriggerAction.resumePlayback: return triggers.resumePlayback;
    }
}

// @px-area control
/** THE STATE RULE, decided once for every wiring — the web triggers, the CSS components, React Native (1.26): the
 *  player's state picks the lists an event is read from, in order, and the first list that names it wins.
 *
 *  | state       | lists, first match wins                                                   |
 *  |-------------|---------------------------------------------------------------------------|
 *  | `playing`   | pause · stop · start (a play has nothing to do)                           |
 *  | `paused`    | resume · play · stop · start                                              |
 *  | `off`       | start · play                                                              |
 *  | `returning` | start (from the start) · play (turns around)                              |
 *  | `finished`  | last frame held: stop · start · play; otherwise start · play · stop       |
 *
 *  `flow.start` restarts in every state it is read in. A finished playback that still shows its last frame is undone
 *  by an event in both `start` and `stop` (a click toggle); one whose picture went back (`whenFinished`) plays again.
 *  The collisions a file can make are reported by {@link triggerIssues}. @public @advanced */
export function triggerActionFor(triggers: PxResolvedTriggers, state: PxPlaybackState, event: string, whenFinished: PxWhenFinished): PxTriggerAction | undefined {
    const first = (...actions: Array<PxTriggerAction>): PxTriggerAction | undefined => actions.find(a => triggerListOf(triggers, a).includes(event));
    const { startPlayback: start, playPlayback: play, stopPlayback: stop, pausePlayback: pause, resumePlayback: resume } = PxTriggerAction;
    switch (state) {
        case PxPlaybackState.playing: return first(pause, stop, start);
        case PxPlaybackState.paused: return first(resume, play, stop, start);
        case PxPlaybackState.off:
        case PxPlaybackState.returning: return first(start, play);
        case PxPlaybackState.finished: return whenFinished === PxWhenFinished.hold ? first(stop, start, play) : first(start, play, stop);
        case PxPlaybackState.destroyed: return undefined;
    }
}

// V3 — every closed value list is a NAMED const + a strict `px.enum` slot, so a
// typo is a schema ERROR instead of silently shipping. Plain `px.string()` stays
// ONLY where SVG itself is open-ended (`gradientTransform`, `viewBox`, `path` d,
// ids/refs).

/** WIRE an easing object's `type` (1.41) — an easing is a cubic bezier `[x1, y1, x2, y2]` or one of these objects (or the
 *  name of one in `definitions.easings`). A new kind is a new `type`, with its own settings beside it.
 *
 *  | `type` | The value between this keyframe and the next |
 *  |---|---|
 *  | `step` | holds this keyframe's value, then jumps to the next one's at its time — Lottie's hold, CSS `steps(1, end)` |
 *  @public */
export const PxEasingType = {
    step: 'step',
} as const;
/** @public */
export type PxEasingType = typeof PxEasingType[keyof typeof PxEasingType];

/** `loop.repeatAt` — WHICH END of the keyframe sequence the repeated segment is taken
 *  from, and therefore which side of the timeline the repetition fills. A named
 *  two-way selector (not a boolean) so a third value stays possible. * @public
 */
export const PxLoopRepeatAt = {
    /** Segment from the START; the repetition runs BEFORE the first keyframe
     *  (intro loops that play until the main timeline begins). */
    start: 'start',
    /** DEFAULT — segment from the END; the repetition runs AFTER the last keyframe
     *  (idle/outro loops that continue once the main timeline has finished). */
    end: 'end',
} as const;

export type PxLoopRepeatAt = typeof PxLoopRepeatAt[keyof typeof PxLoopRepeatAt];

/** `loop.direction` — how successive repetitions play, spelled like the timeline's
 *  own `direction` so the two read as one idea. * @public
 */
export const PxLoopDirection = {
    /** DEFAULT — cycle: every repetition replays the segment the same way round. */
    normal: 'normal',
    /** Ping-pong: repetitions alternate forward / backward. */
    alternate: 'alternate',
} as const;

export type PxLoopDirection = typeof PxLoopDirection[keyof typeof PxLoopDirection];

/** SVG `mask-type` — how the mask source's pixels become alpha. @public */
export const PxMaskType = {
    luminance: 'luminance',
    alpha:     'alpha',
} as const;

export type PxMaskType = typeof PxMaskType[keyof typeof PxMaskType];

/** SVG coordinate system for `maskUnits` / `maskContentUnits` (and the gradient twin below). @public */
export const PxUnits = {
    userSpaceOnUse:    'userSpaceOnUse',
    objectBoundingBox: 'objectBoundingBox',
} as const;

export type PxUnits = typeof PxUnits[keyof typeof PxUnits];

/** `clone.omit` — which part of the SOURCE'S OWN transform a `<use>` clone leaves out. Absent = the whole element, as
 *  SVG `<use>` (a direct link, moves with the source); `translate` = the source's placement is dropped, so the clone
 *  stays where the `<use>` put it but still rotates/scales with the source. A future value `transform` may drop the
 *  whole transform (content only) — not implemented yet. The wire is subtractive because the mechanism is a ladder —
 *  the `<use>` can only point at one wrapper layer of the source (was `clone.type: 'content'` once). WHY `omit`
 *  (`without` until 1.19): TypeScript's `Omit<T, K>` and lodash's `_.omit` mean exactly this — a copy of something
 *  without these keys — and it grows into a list if the ladder ever needs two rungs at once. @public */
export const PxCloneOmit = {
    translate: 'translate',
    // transform: 'transform',   // future: drop rotate/scale too (content only)
} as const;

export type PxCloneOmit = typeof PxCloneOmit[keyof typeof PxCloneOmit];

/** `textPath.pathOverflow` — glyphs past the path end: hide them, or keep laying
 *  them along the tangent extension. * @public
 */
export const PxPathOverflow = {
    clip:   'clip',
    extend: 'extend',
} as const;

export type PxPathOverflow = typeof PxPathOverflow[keyof typeof PxPathOverflow];

/** SVG `lengthAdjust` — what `textLength` stretches. @public */
export const PxLengthAdjust = {
    spacing:          'spacing',
    spacingAndGlyphs: 'spacingAndGlyphs',
} as const;

export type PxLengthAdjust = typeof PxLengthAdjust[keyof typeof PxLengthAdjust];

/** SVG `<textPath method>` — how glyphs follow curvature. @public */
export const PxTextPathMethod = {
    align:   'align',
    stretch: 'stretch',
} as const;

export type PxTextPathMethod = typeof PxTextPathMethod[keyof typeof PxTextPathMethod];

/** SVG `<textPath spacing>` — whether the renderer may adjust spacing. @public */
export const PxTextPathSpacing = {
    auto:  'auto',
    exact: 'exact',
} as const;

export type PxTextPathSpacing = typeof PxTextPathSpacing[keyof typeof PxTextPathSpacing];

/** `strokeTrim.subPaths` — what the 0..1 `range`/`offset` window is measured over.
 *  `separate` (default): each sub-path against its OWN length, all trimmed alike.
 *  `combined`: every descendant sub-path chained end-to-end into one virtual path,
 *  so the window slides across siblings (AE "Trim All As One"). * @public
 */
export const PxStrokeTrimSubPaths = {
    separate: 'separate',
    combined: 'combined',
} as const;

export type PxStrokeTrimSubPaths = typeof PxStrokeTrimSubPaths[keyof typeof PxStrokeTrimSubPaths];


// S8: `textContent` is the ONE text-content key (the DOM property name). `text` is not a wire
// key: it was triply overloaded (the `text` tag, the `effects.text` group, and a content alias)
// and no reader accepts it.
/** @internal */
export const PX_TEXT_CONTENT_ATTR = 'textContent';

/** The DOM `class` attribute. A name we EMIT but do not own, so it is written through this
 *  constant rather than as an identifier — every other emitted attribute name reaches the
 *  DOM as a string, and `class` was the one exception, which is why the minifier renamed it
 *  to `ct` in the shipped bundles. */
export const CLASS_ATTR = 'class';

/** The DOM `transform` attribute, and the key the animation record uses for it. Both are
 *  DATA names — a dictionary key, not a field of one of our typed structures — so they are
 *  written as constants rather than as identifiers. */
export const TRANSFORM_ATTR = 'transform';

/** `animate.offsetDistance` — the CSS Motion Path channel the offset-path materializer writes. */
export const OFFSET_DISTANCE_ATTR = 'offsetDistance';

// Wire keys that are NEVER DOM attributes (internal use only).
//
// `effects` is here for safety rather than necessity: `materializeNodeEffects` deletes it at
// load, so today nothing reaches the renderer with it still attached. That is a property
// of the pipeline, though, not of the contract — an effect path that returns early, or a
// document carrying an effect key the pipeline does not recognize, would otherwise leave
// the object behind and the renderer would write `effects="[object Object]"` with no error
// anywhere. Listing it makes the invariant structural (J4).
/**
 * WIRE `definitions.variables.<name>.type` — what kind of value a variable holds (docs/library/variables.md). The value grammars the format already has, under the same spellings:
 * `number` 40 · `vector` [200, 60] · `color` "#2a7fff" · `string` "Hello" · `boolean` true · `image` a URL or data URL ·
 * `numberList` [16, 16] · `path` "M0 0L…" · `enum` "rain" — a text, one of the definition's `values` (1.57). @public
 */
export const PxVariableType = {
    number:     'number',
    vector:     'vector',
    color:      'color',
    string:     'string',
    boolean:    'boolean',
    image:      'image',
    numberList: 'numberList',
    path:       'path',
    enum:       'enum',
} as const;
export type PxVariableType = typeof PxVariableType[keyof typeof PxVariableType];

/** @internal */
export const INTERNAL_ATTRS = new Set([
    'type', 'children', 'animator', 'meta', 'animate', 'effects', PX_TEXT_CONTENT_ATTR
]);

// ============================================================================
// TRANSFORM
// ============================================================================

/**
 * Names of the transform parts that can appear inside a transform value record.
 * The unified `transform` slot replaces the earlier per-part top-level keys
 * (`translate`, `rotate`, `scale`, `origin`) — those names now live as keys
 * inside a `PxTransformParts` record.
 */
/** The transform-part names, as a named record — they are keys of a DATA record (the
 *  transform value), so code reaches them through this rather than as bare literals. */
export const TRANSFORM_PART = {
    translate: 'translate',
    rotate: 'rotate',
    scale: 'scale',
    origin: 'origin',
} as const;

/** @public */
export const PX_TRANSFORM_PART_KEYS = [
    TRANSFORM_PART.translate, TRANSFORM_PART.rotate, TRANSFORM_PART.scale, TRANSFORM_PART.origin,
] as const;

/** One of the transform-part key strings. @public */
export type PxTransformPartKey = typeof PX_TRANSFORM_PART_KEYS[number];

// ─────────────────────────────────────────────────────────────────────────────
// Gradient paint effect — `fillGradient` / `strokeGradient`.
//
// Materializer pattern mirrors `maskedByEffect`: at apply time the gradient
// effect generates a `<linearGradient>` / `<radialGradient>` def into `ctx.defs`,
// then sets the host element's `fill` / `stroke` to `url(#auto-id)`. The wire
// gradient is geometry parts (`p1`/`p2` linear, `c`/`r`/`fp` radial — standard
// animatable slots) + a stop sequence that is either static (bare array) or
// animated (a single `{keyframes}` block whose each kf's `value` is the FULL
// `Array<{offset, color}>` snapshot at that time). Per-stop independent
// timelines are intentionally NOT modelled — the source is a single
// stop-color keyframe group. Animated geometry is frames-engine only
// (CSS/WAAPI cannot animate gradient endpoints; `mode: 'auto'` handles it).
//
// Stop count is constant across kfs. `gradientTransform` is captured as static
// only (animated transform is vanishingly rare).
// ─────────────────────────────────────────────────────────────────────────────

/** Loose enums for `spreadMethod` / gradient `type` — kept on the wire as
 *  plain strings (matches the rest of the schema's loose-enum stance) but
 *  collected here so call sites use named constants instead of bare literals.
 *
 *  `gradientUnits` has NO enum of its own: it takes the same two values as every other
 *  units slot, so it reuses {@link PxUnits} (review §2.7 — one name per value set). * @public
 */
export const PxGradientSpreadMethod = {
    pad:     'pad',
    reflect: 'reflect',
    repeat:  'repeat',
} as const;

export type PxGradientSpreadMethod = typeof PxGradientSpreadMethod[keyof typeof PxGradientSpreadMethod];

/** @public */
export const PxGradientType = {
    linear: 'linear',
    radial: 'radial',
} as const;

export type PxGradientType = typeof PxGradientType[keyof typeof PxGradientType];

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

// @px-area validation
/** The cheap shallow gate — "is this a Pixodesk document at all?". With `validateDocument`,
 *  the whole public checking surface (review §15). @public */
export function isPxDocument(doc: unknown): doc is PxDocument {
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return false;

    // `type` is the root tag, and the ONLY discriminator: `svg`, or an HTML element that wraps
    // SVG content (`div`, …). A `tagName` alternative was accepted here until 2026-08; nothing
    // ever wrote it. Lottie JSON has no `type`, so it never passes.
    return 'type' in doc && typeof doc.type === 'string' && doc.type.length > 0;
}

/**
 * The animator config, at either of its TWO canonical addresses (S4).
 *
 * `animator` is the only name. It has two addresses because the SVG form has no other
 * slot: a `.svga`/JSON document carries it at the top level, while a pre-rendered
 * `.svg` carries it inside the root element's `data-px-meta` blob — i.e. under `meta`.
 * The editor lifts/un-lifts between the two on write/read.
 *
 * The `animation` / `meta.animation` spellings were removed 2026-08: nothing wrote
 * them and they were never in the schema.
 * @public @advanced
 */
export function getAnimatorConfig(doc: PxDocument): PxAnimatorRuntimeConfig | undefined {
    // A PREPARED document (stage ≥ resolved) carries its runtime view in the stamp — a plain
    // property read, same object every time, while the doc still holds the config object the view
    // came from. Anything else derives FRESH on every call: no module state, no caches;
    // hot paths prepare first.
    const trusted = trustedView(doc, prepOf(doc));
    return trusted ? trusted.view : deriveRuntimeView(doc);
}

// @px-area pipeline
/** `prep` re-pointed at `doc`: its view is reused while `doc` holds the same animator config object, else re-derived. @internal */
export function prepFor(doc: PxDocument, prep: PxDocPrep): PxDocPrep {
    if (!stageAtLeast(prep.stage, PxDocStage.resolved)) return prep;
    const cfg = animatorOf(doc);
    return cfg === prep.viewOf ? prep : { ...prep, view: deriveRuntimeView(doc), viewOf: cfg };
}

// @px-area pipeline
/** Stamps `to` (a doc the caller derived from `from`, e.g. by id regeneration) with `from`'s stage —
 *  the view re-derived when `to`'s animator config is a new object. Returns `to`. @internal */
export function carryPrep<T extends PxDocument>(from: PxDocument, to: T): T {
    const prep = prepOf(from);
    if (prep && to !== (from as PxDocument)) stampPrep(to, prepFor(to, prep));
    return to;
}

/** `iterations` that end inside a pass (1.5): no engine can end there — rounded up, and reported (`timelineIssues`). @internal */
export const isPartOfPass = (iterations: unknown): iterations is number =>
    typeof iterations === 'number' && Number.isFinite(iterations) && iterations > 0 && !Number.isInteger(iterations);

// @px-importance important
/** The runtime view derived from the wire form — what `prepareDocument` attaches at `resolved`. @internal */
export function deriveRuntimeView(doc: PxDocument): PxAnimatorRuntimeConfig | undefined {
    const cfg = animatorOf(doc);
    if (!cfg) return undefined;

    // A document states playback ONLY inside `timeline`. A flat key at the animator root is not a
    // second spelling to honor — it is an unknown key (`validateDocument` and the entry diagnostic
    // both report it), so it is dropped here and never reaches an engine.
    const wire = cfg as Record<string, unknown>;
    const stray = PX_FLAT_RUNTIME_VIEW_KEYS.filter(k => wire[k] !== undefined);
    const source = stray.length ? { ...wire } : cfg;
    for (const k of stray) delete (source as Record<string, unknown>)[k];

    // Every internal consumer sees the FLAT view — the nested `timeline` spelling is
    // folded down here, so the engines/effects/drivers never branch on it; the entries of `actions` and the steps are
    // laid flat beside it (1.33) — `flatActions`, `flowStepViews`.
    let view = resolveAnimatorTimeline(source as PxAnimatorRuntimeConfig);
    view = { ...view, flatActions: flatActionsOf(view.actions, view.flows), flatConditions: flatConditionsOf(view.actions, view.flows), flowStepViews: flowStepViewsOf(view.flows, (cfg as PxAnimatorConfig).timelines) };
    // Resolve the window (first-use review §4) — the ONE place, so every engine just reads
    // `duration`: an absent `outTime` means the max raw keyframe time, else the old default;
    // a `playbackSpeed` that is not a positive finite number is ignored (it would stall or reverse the playback); a `delay`
    // that is no number — a formula the variables did not work out (1.52) — is no delay; the passes are whole ones.
    if (isPartOfPass(view.iterations)) view = { ...view, iterations: Math.ceil(view.iterations) };
    const strayDelay = view.delay !== undefined && typeof view.delay !== 'number';
    if (view.duration === undefined || (view.playbackSpeed !== undefined && !isWirePlaybackSpeed(view.playbackSpeed)) || strayDelay) {
        view = { ...view };
        if (view.duration === undefined) view.duration = (maxKeyframeTimeOf(doc) ?? PX_DEFAULT_DURATION_MS) - (view.inTime ?? 0);
        if (view.playbackSpeed !== undefined && !isWirePlaybackSpeed(view.playbackSpeed)) delete view.playbackSpeed;
        if (strayDelay) delete view.delay;
    }
    return view;
}


// ============================================================================
// TIMELINE SPELLING (review §2.1)
//
// The wire spelling is `animator.timelines: [{ type?: 'time'|'scroll', … }, …]` (absent = 'time'; the first is the default);
// the flat form (`timelineSource` + `scroll` + loose clock knobs) is the INTERNAL
// runtime view only — not a wire format. These two functions convert between them:
//   • resolveAnimatorTimeline — wire → runtime view; applied by `getAnimatorConfig`,
//     so ALL runtime code keeps consuming the flat form it always has.
//   • nestAnimatorTimeline — runtime view → wire; applied by writers (the editor) so
//     files carry only the nested spelling and its mode-dead keys are structurally absent.
// ============================================================================

/** Wire window → flat view: `duration` = window length, `inTime` = the sampling shift.
 *  The pre-1.3 `timeline.duration` is NOT read: `convertWireDocument` renames it in stamped documents. */
function foldWindow(timeline: PxTimeline, flat: PxAnimatorRuntimeConfig): void {
    const inTime = typeof timeline.inTime === 'number' ? timeline.inTime : 0;
    const outTime = timeline.outTime;
    if (inTime !== 0) flat.inTime = inTime;
    if (outTime !== undefined) flat.duration = outTime - inTime;
}

/** The max RAW keyframe time (ms) in the document — `node.animate` across the tree plus the
 *  named `definitions.animations` — before loop expansion (loops fill TO the window). What an
 *  absent `outTime` means; `undefined` when there are no keyframe times to take it from.
 *  @internal */
export function maxKeyframeTimeOf(doc: PxDocument): number | undefined {
    let max: number | undefined;
    const scanAnimation = (animation: unknown): void => {
        if (!animation || typeof animation !== 'object') return;
        for (const prop of Object.values(animation as Record<string, unknown>)) {
            const keyframes = (prop as { keyframes?: Array<{ time?: number }> } | undefined)?.keyframes;
            if (!Array.isArray(keyframes)) continue;
            for (const kf of keyframes) {
                if (typeof kf?.time === 'number' && (max === undefined || kf.time > max)) max = kf.time;
            }
        }
    };
    const scanNode = (node: unknown): void => {
        if (!node || typeof node !== 'object') return;
        scanAnimation((node as { animate?: unknown }).animate);
        const children = (node as { children?: Array<unknown> }).children;
        if (Array.isArray(children)) children.forEach(scanNode);
    };
    scanNode(doc);
    // The definitions read RAW (not via `getDefinitions`, whose route through `getAnimatorConfig`
    // would re-enter this scan before the memo is set).
    const animator = animatorOf(doc) as { definitions?: { animations?: Record<string, unknown> } } | undefined;
    const animations = animator?.definitions?.animations;
    if (animations && typeof animations === 'object') Object.values(animations).forEach(scanAnimation);
    return max;
}

// @px-importance important
/**
 * Resolves the DEFAULT timeline of `cfg.timelines` (the one with no id — the wire spelling) into the runtime-view fields
 * the engines consume. Returns `cfg` unchanged when there is nothing to resolve (no timeline without an id). Pure: never mutates, never caches.
 * Public code reads the result through `getAnimatorConfig` / `prepareDocument` (review §17a).
 * @internal
 */
export function resolveAnimatorTimeline(cfg: PxAnimatorRuntimeConfig): PxAnimatorRuntimeConfig {
    const timeline = defaultTimelineOf(cfg);
    // no timeline written: the flow's settings alone, when it has any
    if (timeline === undefined) return Object.keys(playedFlowSettings(cfg)).length ? foldFlow({ ...cfg }) : cfg;

    const { timelines: _dropped, ...flat }: PxAnimatorRuntimeConfig = cfg;
    // the actions sit at the animator's root (an action may name any timeline or state); an EMPTY list means "nothing
    // starts it" — copied as it is
    // an unchecked document may carry anything there — what is not a list is no actions (the old map: nothing starts it)
    if (cfg.actions !== undefined) flat.actions = Array.isArray(cfg.actions) ? [...cfg.actions] : [];

    // `engine` is shared by every timeline type: how the attributes get updated.
    if (timeline.engine !== undefined) flat.engine = timeline.engine;

    if (timeline.type === 'scroll') {
        flat.timelineSource = 'scroll';
        foldWindow(timeline, flat);
        if (timeline.iterations !== undefined) flat.iterations = timeline.iterations;
        flat.scroll = scrollSettingsOf(timeline);
    } else { // 'time', absent, or unknown — the time-driven timeline is the default
        if (timeline.frameRate !== undefined) flat.frameRate = timeline.frameRate;
        foldWindow(timeline, flat);
        // a formula (1.52) travels as its text — an editor keeps it; `getAnimatorConfig` drops it before any engine reads it
        if (timeline.playbackSpeed !== undefined) flat.playbackSpeed = timeline.playbackSpeed;
        // where a variable holds the playhead (1.53) — a formula as its text too
        if (timeline.currentTime !== undefined) flat.currentTime = timeline.currentTime;
        if (timeline.smoothing !== undefined) flat.smoothing = timeline.smoothing;
        if (timeline.iterations !== undefined) flat.iterations = timeline.iterations;
        if (timeline.iterationDirection !== undefined) flat.direction = timeline.iterationDirection;
        // what it does by itself travels as it is; the engines' rest-pose view is derived from two of them: `fill` (CSS
        // animation-fill-mode) and `resetOnFinish`
        if (timeline.jumpTransition !== undefined) flat.jumpTransition = timeline.jumpTransition;
        if (timeline.whenFinished !== undefined) { flat.whenFinished = timeline.whenFinished; flat.resetOnFinish = timeline.whenFinished === PxWhenFinished.jumpToStart; }
        foldFlow(flat);
        if (flat.whenIdle !== undefined || timeline.whenFinished !== undefined) flat.fill = fillModeOf(flat.whenIdle, timeline.whenFinished);
    }

    return flat;
}

/** The when-settings of what plays (1.54): those of the flow the file plays. */
function playedFlowSettings(cfg: PxAnimatorRuntimeConfig): Record<string, unknown> {
    const plays = playedFlowOf(cfg);
    const flow: unknown = plays !== undefined ? (cfg.flows ?? []).find(f => isRecordValue(f) && f.name === plays) : undefined;
    return flowSettingsOf(isRecordValue(flow) ? flow : undefined);
}

/** …laid on the view. Returns `flat`. */
function foldFlow(flat: PxAnimatorRuntimeConfig): PxAnimatorRuntimeConfig {
    return Object.assign(flat, playedFlowSettings(flat));
}

/** The name of what needs none (2026-11-22): the flow of the steps that name no flow, and the step the timeline with no
 *  id is when no step names it — as the page and the actions call them. @public */
export const PX_DEFAULT_ID = 'default';

/** What the page, `getTimeline` and a step's or an action's `timeline` call the timeline with no id (2026-11-22): the
 *  empty name. `default` is an ordinary timeline id. @public */
export const PX_DEFAULT_TIMELINE = '';

/** The DEFAULT timeline of a config's `timelines` (2026-11-22) — the first entry with no `name`, wherever it stands, or the
 *  only entry, named or not (1.40); keyframes that name no timeline are its. `undefined` when several timelines all have a
 *  name, or there is none. A later entry with no name is not read (`timelineIssues` says so). @public @advanced */
export function defaultTimelineOf(cfg: Pick<PxAnimatorRuntimeConfig, 'timelines'> | undefined): PxTimeline | undefined {
    const list = (Array.isArray(cfg?.timelines) ? cfg.timelines : []).filter((t): t is PxTimeline => t !== null && typeof t === 'object');
    // the one with no name — or the only one, named or not (1.40)
    return list.find(t => typeof t.name !== 'string') ?? (list.length === 1 ? list[0] : undefined);
}

/** True when a step's segment (or a view of a step) is a part of the default timeline: it names no timeline, or
 *  {@link PX_DEFAULT_TIMELINE}. @public @advanced */
export function isOnDefaultTimeline(segment: { timeline?: string } | undefined): boolean {
    return segment?.timeline === undefined || segment.timeline === PX_DEFAULT_TIMELINE;
}

/** A wire moment (a word, `{ domElement, screen }` or `{ scrolled }`) in its settings form — `undefined` for anything else. */
function momentSettingsOf(moment: unknown): PxScrollMomentSettings | undefined {
    if (typeof moment === 'string') return (PX_SCROLL_MOMENT_ORDER as ReadonlyArray<string>).includes(moment) ? { moment: moment as PxScrollMoment } : undefined;
    if (!moment || typeof moment !== 'object' || Array.isArray(moment)) return undefined;
    const raw = moment as { domElement?: unknown; screen?: unknown; scrolled?: unknown; scrolledBy?: unknown };
    const line = (value: unknown): PxScrollLine | number | undefined =>
        typeof value === 'number' || (typeof value === 'string' && value in PxScrollLine) ? value as PxScrollLine | number : undefined;
    const settings: PxScrollMomentSettings = {};
    // a distance after the first frame (1.52): more than 0 px, or not read
    if (typeof raw.scrolledBy === 'number' && raw.scrolledBy > 0) return { scrolledBy: raw.scrolledBy };
    if (typeof raw.scrolled === 'number') settings.scrolled = raw.scrolled;
    const element = line(raw.domElement); if (element !== undefined) settings.domElement = element;
    const screen = line(raw.screen); if (screen !== undefined) settings.screen = screen;
    return Object.keys(settings).length ? settings : undefined;
}

/** The wire's shortest spelling of a moment: the word alone, or the object as it is. */
function wireMomentOf(settings: PxScrollMomentSettings): PxScrollLastMomentWire | undefined {
    if (settings.moment !== undefined) return settings.moment;
    if (settings.scrolledBy !== undefined) return { scrolledBy: settings.scrolledBy };
    if (settings.scrolled !== undefined) return { scrolled: settings.scrolled };
    if (settings.domElement !== undefined || settings.screen !== undefined) {
        return { domElement: settings.domElement ?? PxScrollLine.top, screen: settings.screen ?? PxScrollLine.bottom };
    }
    return undefined;
}

/** A scroll timeline's own keys in the runtime view's settings form ({@link PxScrollSettings}). */
function scrollSettingsOf(timeline: _PxScrollTimeline): PxScrollSettings {
    const scroll: PxScrollSettings = {};
    if (timeline.follows !== undefined) scroll.follows = timeline.follows;
    if (timeline.selector !== undefined) scroll.selector = timeline.selector;
    if (timeline.axis !== undefined) scroll.axis = timeline.axis;
    if (timeline.smoothing !== undefined) scroll.smoothing = timeline.smoothing;
    const first = momentSettingsOf(timeline.firstFrameWhen); if (first) scroll.firstFrameWhen = first;
    const last = momentSettingsOf(timeline.lastFrameWhen); if (last) scroll.lastFrameWhen = last;
    const hold = timeline.holdOnScreen;
    if (hold === true || (hold && typeof hold === 'object')) {
        scroll.holdOnScreen = true;
        if (typeof hold === 'object') {
            if (hold.at !== undefined) scroll.holdAt = hold.at;
            if (hold.forScreens !== undefined) scroll.holdForScreens = hold.forScreens;
            if (hold.offset !== undefined) scroll.holdOffset = hold.offset;
        }
    }
    return scroll;
}

/** The engines' CSS-style fill mode from the two settings that say it: the first frame before play
 *  (`whenIdle: firstFrame` → `backwards` / `both`) and the last frame after a natural end (`whenFinished: hold` →
 *  `forwards` / `both`). @public @advanced */
export function fillModeOf(whenIdle: PxWhenIdle | undefined, whenFinished: PxWhenFinished | undefined): PxFillMode {
    const before = (whenIdle ?? PX_PLAYBACK_DEFAULTS.whenIdle) === PxWhenIdle.firstFrame;
    const after = (whenFinished ?? PX_PLAYBACK_DEFAULTS.whenFinished) === PxWhenFinished.hold;
    return before ? (after ? PxFillMode.both : PxFillMode.backwards) : (after ? PxFillMode.forwards : PxFillMode.none);
}

/**
 * Converts a FLAT animator config into the written spelling: mode-specific keys fold into
 * one discriminated `timeline` object; the legacy flat keys are removed from the output.
 * Returns a new object (input untouched); a config already carrying `timeline` passes
 * through unchanged; a pure-shared config (duration/mode/… only) gets no `timeline` at all.
 * @public @advanced
 */
export function nestAnimatorTimeline(cfg: PxAnimatorRuntimeConfig): PxAnimatorConfig {
    if (!cfg || cfg.timelines !== undefined) return cfg;

    const { timelineSource, scroll, actions, flatActions: _actions, flatConditions: _conditions, flowStepViews: _views, whenStopped, jumpTransition, whenOutOfView, delay, iterations, direction, fill, resetOnFinish,
            whenFinished, whenIdle, inViewThreshold, inViewDebounce, flows, currentTime, smoothing,
            duration, inTime, playbackSpeed, engine, frameRate, ...shared } = cfg;
    // the flat view's when-settings are its playing flow's (1.54): written there — a file with no flow gets the one it reads as
    const settings = flowSettingsOf({ delay, whenStopped, whenOutOfView, inViewThreshold, inViewDebounce,
        whenIdle: whenIdle ?? (fill === PxFillMode.backwards || fill === PxFillMode.both ? PxWhenIdle.firstFrame : undefined) });
    // the flow steps and the flows sit at the animator's root, beside the timelines
    const withFlowSteps = (nested: PxAnimatorConfig): PxAnimatorConfig => {
        if (Object.keys(settings).length > 0) nested.flows = flowsWithSettings({ ...nested, flows }, settings) as Array<PxFlow>;
        else if (flows !== undefined && flows.length > 0) nested.flows = [...flows];
        return nested;
    };
    // flat `duration` is the WINDOW LENGTH; on the wire the window is written as its two points
    const writeWindow = (timeline: { inTime?: number; outTime?: number }) => {
        if (inTime !== undefined && inTime !== 0) timeline.inTime = inTime;
        if (duration !== undefined) timeline.outTime = (inTime ?? 0) + duration;
    };

    if (timelineSource === 'scroll') {
        const timeline: _PxScrollTimeline = { type: 'scroll' };
        if (engine !== undefined) timeline.engine = engine;
        writeWindow(timeline);
        // Finite iterations — or 'infinite' with a distance as the last frame (1.52): one pass per that many px, without end
        if (typeof iterations === 'number') timeline.iterations = iterations;
        else if (iterations === 'infinite' && scroll?.lastFrameWhen?.scrolledBy !== undefined) timeline.iterations = iterations;
        if (scroll) {
            if (scroll.follows !== undefined) timeline.follows = scroll.follows;
            if (scroll.selector !== undefined) timeline.selector = scroll.selector;
            // a distance is a last frame's form only (1.52)
            const first = scroll.firstFrameWhen && scroll.firstFrameWhen.scrolledBy === undefined ? wireMomentOf(scroll.firstFrameWhen) : undefined;
            if (first !== undefined && (typeof first !== 'object' || !('scrolledBy' in first))) timeline.firstFrameWhen = first;
            const last = scroll.lastFrameWhen && wireMomentOf(scroll.lastFrameWhen); if (last !== undefined) timeline.lastFrameWhen = last;
            if (scroll.holdOnScreen) {
                const hold: { at?: PxHoldAt; forScreens?: number; offset?: number } = {};
                if (scroll.holdAt !== undefined) hold.at = scroll.holdAt;
                if (scroll.holdForScreens !== undefined) hold.forScreens = scroll.holdForScreens;
                if (scroll.holdOffset !== undefined) hold.offset = scroll.holdOffset;
                timeline.holdOnScreen = Object.keys(hold).length ? hold : true;
            }
            if (scroll.axis !== undefined) timeline.axis = scroll.axis;
            if (scroll.smoothing !== undefined) timeline.smoothing = scroll.smoothing;
        }
        // a scroll timeline has no triggers — nothing starts it (D3): a playback entry is dead and goes, unless a flow plays another
        // timeline beside it (1.54); the others stay — they move the steps and the timelines of the rest (1.33, F6 — lost on save)
        const nestedScroll = withFlowSteps({ ...shared, timelines: [timeline] });
        const onTimelines = new Set((flows ?? []).flatMap(flow => streamStepsOf(flow)).map(({ step }) => isRecordValue(step) ? step.timeline : undefined));
        const live = (actions ?? []).filter(entry => !isPlaybackAction(entry.name) || onTimelines.size > 1);
        if (live.length) nestedScroll.actions = live;
        return nestedScroll;
    }

    // Time-driven: `type` is optional on the wire and 'time' is the default, so the
    // writer omits it — the common case declares nothing.
    const timeline: _PxTimeTimeline = {};
    if (engine !== undefined) timeline.engine = engine;
    if (frameRate !== undefined) timeline.frameRate = frameRate;
    writeWindow(timeline);
    if (playbackSpeed !== undefined) timeline.playbackSpeed = playbackSpeed;
    if (currentTime !== undefined) timeline.currentTime = currentTime;
    if (smoothing !== undefined) timeline.smoothing = smoothing;
    if (iterations !== undefined) timeline.iterations = iterations;
    if (direction !== undefined) timeline.iterationDirection = direction;
    // what it does by itself; the rest-pose view back to its two settings: `fill` / `resetOnFinish` → `whenFinished` and the rest pose
    if (jumpTransition !== undefined) timeline.jumpTransition = jumpTransition;
    if (whenFinished !== undefined) timeline.whenFinished = whenFinished;
    else if (resetOnFinish || fill === PxFillMode.none || fill === PxFillMode.backwards) timeline.whenFinished = PxWhenFinished.jumpToStart;

    // An empty time timeline says nothing — omit the list entirely. The states, then the actions, sit beside it, at the root
    // (the order a person reads them in: what plays, its parts, what moves them).
    const nested = withFlowSteps(Object.keys(timeline).length > 0 ? { ...shared, timelines: [timeline] } : { ...shared });
    if (actions !== undefined) nested.actions = [...actions];
    return nested;
}


/** @public @advanced */
export function getDefinitions(doc: PxDocument): PxDefinitions | undefined {
    if (!doc) return undefined;
    return getAnimatorConfig(doc)?.definitions;
}

/** The bind-by-id document's `animator.bindings`, as written — `target` keeps its `#`. @public @advanced */
export function getBindings(doc: PxDocument): PxBinding[] | undefined {
    if (!doc) return undefined;
    return getAnimatorConfig(doc)?.bindings;
}


/** @public @advanced */
export function getChildren(doc: PxDocument): PxNode[] | undefined {
    return doc?.children;
}
