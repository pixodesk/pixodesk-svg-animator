// @px-area control
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// ============================================================================
// THE FLOW SWITCH (2026-11-22; legs 2026-11-26; transitions 2026-12-02, kf
// app/docs/app-design/flow-step-transitions.schema.2026-12-02.md) — one flow: of its steps one is current. What plays is a
// LEG — one ORDINARY playback, built by the platform: a step's playback (`bind`, exactly as a one-timeline file's is) or a
// WINDOW (`bindWindow` — two pictures pre-mixed). Nothing is glued and no clock of ours moves a picture: the next leg is
// built when one ends, and the one that ends lets go of what it holds.
//
// | a change A → B — the connector's `transition` | |
// |---|---|
// | `starts` | `immediately` · at the end of A's pass (`whenPreviousStepEnds`) · `duration` before it (`durationBeforePreviousStepEnds`); A not playing, or less than `duration` left: at once |
// | `duration` 0, or no `transition` | a cut: B's playback from its start |
// | the window | `duration` ms: A from where it is (playing on, or `frozen`), B from its start (playing, or `frozen`), mixed by `sameAttribute` along `easing` |
// | after it | B's playback, from where the window left it |
// | `nextStepStartsAt: previousStepProgress` | B starts at the % of its pass A is through its own (`starts: immediately` only; 100 % reads as the beginning) |
// | an at-end connector (`flowStep.finished`) | `starts` defaults to `durationBeforePreviousStepEnds`; `immediately` reads as `whenPreviousStepEnds`; B from its beginning |
// | `previousStep: frozen` + `durationBeforePreviousStepEnds` | reads as `whenPreviousStepEnds` — a frozen step is never cut short |
//
// | rule | |
// |---|---|
// | the flow is in B from the request | `get()`, `onChange` — an event is then read as in B (D7) |
// | B STARTS as its change's hand-over begins (1.50) | `onStepStarted` — `flowStep.started`; a change replaced while it waits starts nothing; the flow's own start: its current step |
// | a change RUNS from its request until B's playback starts | its wait, then its window |
// | a request while one runs — by the RUNNING change's `ifInterrupted` | `switchImmediately`: during the wait the newest wins (back to A: it stays); during the window a new window from the picture where it is, at once. `finishFirst`: queued — every request runs, in order |
// | a go-to the step the flow is in (2026-12-05) | it plays again from its start — a change from it to itself, its transition from where it is; while a change runs, a request for the step it heads to is nothing |
// | a next / previous | counted from the step the flow is in — the one last asked for (1.30) |
// | back to Entry (`toEntry`, 1.54) — a flow's start and stop | the first step, played from its start, or at rest; a change at work, a wait and a jump's blend are dropped; a step a component holds stays |
// | start (a timeline by itself, a flow of one step) | the current step from its start; a change at work settles first |
// | a paused flow (1.54) — of any stream's pause | makes no move: a wait, a pending move and a step's end wait for it to carry on (`follow`) |
// | stop (the same) | the change settles in the current step's playback, stopped by its `whenStopped` (B2) |
// | a jump with a `jumpTransition` — `whenStopped` `jumpToStart` / `jumpToEnd`, `whenFinished` `jumpToStart` | a quiet window from the picture where it stands, still, to that frame; then the step rests there |
// | a button while a jump blends | the blend ends at once (the step rests where the jump takes it), then the button acts |
//
// ENTRY with ways out of its own (1.55, `PxFlowSwitchStep.isEntry`) — where the stream stands before its first step; never told to the page
// as a step. It is a step of the switch that stands LAST, holds still and has no end:
//
// | the stream | |
// |---|---|
// | starts (or a `flow.nextOrEntry` comes there) | its ways out with no trigger, in the file's order, the plain one last: the first that holds is taken — from another step straight, by that connector's transition |
// | none holds | it waits at Entry (it plays: a pause holds it) and reads them again whenever a variable changes |
// | a way out with a blend | from Entry's picture; the flow's `delay` is waited at Entry first |
// | a next / previous at Entry | the first step / nothing (`previousOrLast`: the last) |
//
// A STEP THAT PLAYS A FLOW (1.56, `playsFlow`) holds still and has no end of its own: `finishStep` ends it, as that flow has finished. It says
// when to start that flow (`onPlayedFlowStarts`): as the step begins — at the stream's own start once the flow's `delay` is over.
//
// WHEN a connector's condition is read (2026-12-20) — a step stops for good only when nothing leads out of it:
//
// | connector | its condition is read |
// |---|---|
// | on an event | at the event; the move is asked for at once and KEPT through its wait |
// | at the step's end (`ends`) | at the end — and again whenever a variable changes while the step rests there (`onConditionsChange`) |
// | …one that counts back | at its moment, `duration` before the end (as the step started, until 2026-12-20) |
// | set off by a condition, its transition waiting (`PxFlowPending`) | PENDING — the flow stays in A; at its moment (the end of the pass that plays, `duration` before it; A not playing: at once) it is read again: true — the change starts, false — dropped |
//
// | several at one moment | |
// |---|---|
// | pending moves | the first that holds, in the file's order |
// | a pending move and the step's own end | the pending one first; an at-end connector that counts back does not start while a pending one holds |
// | a request while one is pending (an event, the page, a condition that starts at once) | the request runs; the pending ones are dropped |
//
// | accepted limit | why |
// |---|---|
// | a pending move's condition true only for a moment inside a pass is missed | it is a state read at one moment — `starts: immediately` reads it as it turns |
// | a pending move that counts back, true only after its moment, waits for the next pass's | one moment a pass |
// | a stop keeps the pending moves: they are read at the next pass that plays | nothing starts by itself after a stop |
// ============================================================================

import type { PxEasingOrRef, PxJumpTransition, PxPlayExecutor, PxStepTransition, PxTimelineControls } from '../format/PxAnimatorTypes';
import {
    PxFlowAction, PxFlowPastEnd, PxIfInterrupted, PxPlaybackState, PxStopPlaybackBehavior, PxWhenFinished,
    flowStepIndexAfter, flowStepMoveOf, type PxFlowStepMove, type PxSameAttribute,
} from '../format/PxAnimatorConstants';
import { forwardPlaybackControls, PxPlaybackWrite } from './PxDeclarativePlayback';
import { flowBlendMsOf, flowChangeStartOf, flowEndStartMsOf, flowEnteringRateOf, flowLeavingRateOf, flowNextStartMsOf, type PxStepPlaybackNow } from './PxFlowChange';
import type { PxFlowPending, PxFlowRuntime, PxFlowSwitchControls } from './PxFlows';

/** One step's playback as the switch drives it — what the platform builds for a leg. @internal */
export interface PxFlowStepPlayer {
    readonly timeline: PxTimelineControls;
    readonly playExecutor: PxPlayExecutor;
    play(): void;
    getPlaybackSpeed(): number;
    setPlaybackSpeed(speed: number): void;
    getTotalTime(): number | null;
    /** Stops it and lets go of everything it holds. */
    destroy(): void;
}

/** One way a step goes on at its end — a `flowStep.finished` entry heard at it (1.29). @internal */
export interface PxFlowStepEnd {
    /** Where: the next step or the previous one (its move — past an end: stays, the Entry step, the last; 1.43), or the one named. */
    readonly then: { readonly move: PxFlowStepMove } | { readonly flowStep: string };
    /** The hand-over — its entry's `with.transition`. */
    readonly transition?: PxStepTransition;
    /** Its entry's `when.condition` — it goes on only while true (2026-12-04: branches at a step's end); none — always. */
    readonly condition?: string;
}

/** One step as the switch reads it. @internal */
export interface PxFlowSwitchStep {
    readonly id: string;
    /** Its ways on at its end, in the file's order — the first whose condition holds is taken (2026-12-04); none taken — it stays. */
    readonly ends: ReadonlyArray<PxFlowStepEnd>;
    /** How it is stopped, what its finish shows, how its jumps are made — its own, else its timeline's. */
    readonly whenStopped?: PxStopPlaybackBehavior;
    readonly whenFinished?: PxWhenFinished;
    readonly jumpTransition?: PxJumpTransition;
    readonly initial: boolean;
    /** It repeats for ever — held at mount it plays; one that ends is shown at its end. */
    readonly endless: boolean;
    /** The stream's Entry (1.55) — the LAST of the steps; its `ends` are its ways out with no trigger. */
    readonly isEntry?: boolean;
    /** It plays a flow (1.56): `finishStep` ends it. */
    readonly playsFlow?: boolean;
}

/** A step's playback as its document says — what a change is laid out by. @internal */
export interface PxFlowStepInfo {
    /** Its playback, ms of its timeline — iterations included; `Infinity` when it repeats for ever. */
    readonly totalMs: number;
    /** One pass, ms of its timeline. */
    readonly passMs: number;
    /** Its timeline ms per real ms. */
    readonly speed: number;
}

/** What a leg plays — a step's playback, or a window. @internal */
export const PxFlowLegKind = {
    step:   'step',
    window: 'window',
} as const;
export type PxFlowLegKind = typeof PxFlowLegKind[keyof typeof PxFlowLegKind];

/** One side of a window — a step's playback, or (a change asked for while a window plays) that window: from `atMs` of
 *  its playback, `rate` of its ms per window ms (0: held). @internal */
export type PxFlowWindowSource =
    | { readonly kind: typeof PxFlowLegKind.step; readonly index: number; readonly atMs: number; readonly rate: number }
    | { readonly kind: typeof PxFlowLegKind.window; readonly request: PxFlowWindowRequest; readonly atMs: number; readonly rate: number };

/** A window, as the switch asks the platform to build it. @internal */
export interface PxFlowWindowRequest {
    readonly durationMs: number;
    readonly leaving: PxFlowWindowSource;
    readonly entering: PxFlowWindowSource;
    /** An attribute both sides animate — a change's `sameAttribute`; none for a jump. */
    readonly sameAttribute?: PxSameAttribute;
    readonly easing?: PxEasingOrRef;
    /** A jump's blend: the playback already stopped or finished — the window tells the page nothing. */
    readonly quiet?: boolean;
}

/** A leg's playback events — the switch reads them first. @internal */
export interface PxFlowLegEvents {
    onPlaybackFinish(): void;
    onPlaybackStop(): void;
}

/** What a switch is built from. @internal */
export interface PxFlowSwitchOptions<P extends PxFlowStepPlayer = PxFlowStepPlayer> {
    /** The flow's name — a timeline that plays by itself: the timeline's. */
    readonly flow: string;
    readonly steps: ReadonlyArray<PxFlowSwitchStep>;
    /** Builds step `index`'s playback. `fromRest`: it is built to be started — it waits the stream's `delay`; not: the stream goes
     *  to it from another step, at once (1.54). */
    bind(index: number, events: PxFlowLegEvents, fromRest: boolean): P;
    /** Whether the stream waits before it starts (`delay`) — a start then needs a playback built `fromRest`. */
    readonly waits?: boolean;
    /** A step's length and speed — none: no window can be laid out (every change a cut, every jump at once). */
    stepInfo?(index: number): PxFlowStepInfo | undefined;
    /** Builds a window — none: every change a cut, every jump at once. */
    bindWindow?(request: PxFlowWindowRequest, events: PxFlowLegEvents): P;
    readonly raf: (cb: () => void) => void;
    /** Told on every change of step — at its request (D7). */
    readonly onChange?: (flowStep: string, previous: string, flow: string) => void;
    /** Told when the steps on screen change — what `show` reads (R2). */
    readonly onPlayingChange?: () => void;
    /** The page's `onPlaybackFinish` — told when a step's playback finishes and the flow does not go on. */
    readonly onPlaybackFinish?: () => void;
    /** The page's `onPlaybackStop` — a step's stop, and a stop whose jump blends (its window is quiet). */
    readonly onPlaybackStop?: () => void;
    /** Whether a condition (`when.condition`, a formula on variables) holds now — read as a step ends (2026-12-04); none — a
     *  condition never holds (nothing reads variables). */
    readonly conditionHolds?: (condition: string) => boolean;
    /** Tells `listener` whenever what the conditions read changed (a variable), and returns the undo — a step resting at its
     *  end asks its at-end connectors again (2026-12-20); none — they are read at the end only. */
    readonly onConditionsChange?: (listener: () => void) => () => void;
    /** Told as a step's playback reaches its natural end (its key), BEFORE its ways on are read — the `variable.set` entries
     *  of its end run there, so a condition read at the end sees them (1.49). */
    readonly onStepFinished?: (flowStep: string) => void;
    /** Told as a step BEGINS to play (its key, 1.50 `flowStep.started`): a change's hand-over into it begins (a cut: it plays) —
     *  not at the request (a change still waiting may be replaced); the flow's start: the current step. */
    readonly onStepStarted?: (flowStep: string) => void;
    /** Told when the flow that a step plays starts (its key, 1.56): with the step — as the stream starts there, after the flow's `delay`. */
    readonly onPlayedFlowStarts?: (flowStep: string) => void;
    /** Told just before a step is built to stand alone (its key) — what the steps before it play besides lets go first (1.56). */
    readonly onStepAlone?: (flowStep: string) => void;
}

/** What a stream asks its flow before it moves by itself (1.54). @internal */
export interface PxFlowGate {
    /** Whether the event `e` is heard — none given: whether the flow may move now, it is not paused. */
    hears(e?: object): boolean;
    /** Told when the flow may move again — after a start, a play, a resume, its return on screen. */
    onCarryOn(listener: () => void): () => void;
}

/** A flow at work: the runtime the triggers and the lever hold, the playback the page sees. @internal */
export interface PxFlowSwitch<P extends PxFlowStepPlayer = PxFlowStepPlayer> extends PxFlowRuntime {
    readonly timeline: PxTimelineControls;
    readonly executor: PxPlayExecutor;
    /** The current step's index, and the playback of the leg that plays. */
    currentIndex(): number;
    currentPlayer(): P;
    /** The steps on screen now — two (or more) in a window (R2): what `show` reads. */
    playing(): Array<string>;
    /** Of those, the ones a window holds still (`frozen`). */
    still(): Array<string>;
    /** Back to Entry — the first step (1.54), or where its own ways out lead from (1.55) — `start`: played from there; else at rest. A
     *  step a component holds is kept. */
    toEntry(start: boolean): void;
    /** It stands at an Entry with ways out of its own (1.55) — at no step. */
    isAtEntry(): boolean;
    /** The flow its current step plays has finished (1.56): so has the step. */
    finishStep(): void;
    /** What the current step shows once it finished. */
    whenFinished(): PxWhenFinished;
    /** The flow the stream is of: while it is paused the stream makes no move by itself. */
    follow(flow: PxFlowGate): void;
}

/** The steps a window source shows — a step's own, or a window's both sides (`steps` — the switch's steps, by index): what
 *  `show` reads while it plays (R2), and what a window's side shows (its fade, 2026-12-08). @internal */
export function stepsOfWindowSource(source: PxFlowWindowSource, steps: ReadonlyArray<{ readonly id: string }>, out: Array<string> = []): Array<string> {
    if (source.kind === PxFlowLegKind.window) {
        stepsOfWindowSource(source.request.leaving, steps, out);
        stepsOfWindowSource(source.request.entering, steps, out);
        return out;
    }
    const id = steps[source.index]?.id;
    if (id !== undefined && !out.includes(id)) out.push(id);
    return out;
}

/** The steps a window source holds still — its `rate` 0. */
function stillStepsOf(source: PxFlowWindowSource, steps: ReadonlyArray<{ readonly id: string }>): Array<string> {
    if (source.rate === 0) return stepsOfWindowSource(source, steps);
    return source.kind === PxFlowLegKind.window ? [...stillStepsOf(source.request.leaving, steps), ...stillStepsOf(source.request.entering, steps)] : [];
}

/** A step that holds still has no length of its own — a change is laid out as from (or to) a frame. */
const HELD_STEP_INFO: PxFlowStepInfo = { totalMs: Infinity, passMs: 0, speed: 1 };

/** Whether a step's finish blends to its start — `whenFinished: jumpToStart` with a `jumpTransition`: its playback holds
 *  its end (`stepDocumentOf`'s `finishHolds`), the switch makes the jump. @internal */
export function shouldBlendFinish(step: PxFlowSwitchStep): boolean {
    return step.whenFinished === PxWhenFinished.jumpToStart && (step.jumpTransition?.duration ?? 0) > 0;
}

/** Requests while it runs wait their turn. */
const shouldFinishFirst = (tr: PxStepTransition | undefined): boolean => tr?.ifInterrupted === PxIfInterrupted.finishFirst;

const EPS = 0.5;

/** A change at work: from its request until B's playback starts. */
interface Change {
    /** The step whose playback (or the window) plays at its start. */
    readonly from: number;
    readonly to: number;
    readonly tr: PxStepTransition | undefined;
    /** Set off by the previous step's end (a `flowStep.finished` connector). */
    readonly atEnd: boolean;
    /** The end of the pass it waits for — the previous step is taken from there at the latest (a frame late is no next pass). */
    readonly passEndMs?: number;
    /** Its window, once it plays — where B stands in it, its rate. */
    window?: { readonly request: PxFlowWindowRequest; readonly nextAtMs: number; readonly nextRate: number };
}

/** A condition's move that waits for its moment — the flow has not left ({@link PxFlowPending}). */
interface PendingMove {
    readonly order: number;
    readonly holds: () => boolean;
    /** Where it goes, counted from the step the flow is in as its moment comes; none — nowhere (past an end of the flow). */
    readonly target: () => number | undefined;
    readonly tr: PxStepTransition | undefined;
}

// @px-importance important
/** A flow's switch — see the top of the file. The initial step's playback is built now, at rest. @internal */
export function createFlowSwitch<P extends PxFlowStepPlayer>(o: PxFlowSwitchOptions<P>): PxFlowSwitch<P> {
    /** Entry's own step (1.55), after the file's `n` — -1: none, the stream starts at its first step. */
    const entryStep = o.steps.findIndex(s => s.isEntry === true);
    const n = entryStep >= 0 ? entryStep : o.steps.length;
    let index = entryStep >= 0 ? entryStep : Math.max(0, o.steps.findIndex(s => s.initial));
    /** Where the stream starts, and a `flow.nextOrEntry` goes past the last (1.43). */
    const entry = index;
    let disposed = false;
    let held = false;
    /** A speed the page set — every later step plays at it too. */
    let pageSpeed: number | undefined;
    let change: Change | null = null;
    /** `finishFirst`: the requests waiting their turn, in order. */
    let queue: Array<{ readonly to: number; readonly tr?: PxStepTransition }> = [];
    /** A jump blending to its frame: the state the playback is already in, what the step does when the blend arrives. */
    let jumping: { readonly state: PxPlaybackState; readonly arrive: (player: P) => void } | null = null;
    /** After a finish's jump blended: the playback stays `finished`, the picture at rest — until the next button. */
    let restingFinished = false;
    /** A watch on the leg that plays (a wait, a count-back) — cancelled with the leg. */
    let watching: (() => void) | null = null;
    /** The conditions' moves that wait for their moment, in the file's order — the flow has not left; dropped by any change. */
    let pendings: Array<PendingMove> = [];
    /** The step whose playback reached its end with no way on that held — its at-end connectors stay open while it rests; or Entry, as
     *  the stream waits there. */
    let openEnd: number | null = null;
    /** A read of the open end is on its way (one a frame). */
    let rereading = false;
    let token = 0;
    let flowGate: PxFlowGate | undefined;
    /** A move at a step's end that found the flow paused — made as it carries on, if the step still rests there. */
    let heldMove: (() => void) | null = null;
    /** `finishStep` ends the leg's playback: no stop the page asked for. */
    let isEnding = false;

    const indexOf = (id: string): number => o.steps.findIndex(s => s.id === id);
    const isHoldingStill = (i: number): boolean => o.steps[i]?.isEntry === true || o.steps[i]?.playsFlow === true;
    const infoOf = (i: number): PxFlowStepInfo | undefined => (o.stepInfo && isHoldingStill(i) ? HELD_STEP_INFO : o.stepInfo?.(i));
    const speedOf = (info: PxFlowStepInfo | undefined): number => Math.abs(pageSpeed ?? info?.speed ?? 1) || 1;
    /** A blend's real ms — 0 when no window can be built. */
    const blendMsOf = (t: { readonly duration?: number } | undefined): number => (o.bindWindow && o.stepInfo ? flowBlendMsOf(t) : 0);
    const timeOf = (p: P): number => Math.max(p.getTotalTime() ?? 0, 0);
    /** Where step `i`'s playback `p` is — what a change's start is laid out by. */
    const playbackNow = (p: P, i: number): PxStepPlaybackNow => ({
        // Entry has no end to wait for: a change starts at once
        atMs: timeOf(p), passMs: i === entryStep ? 0 : p.timeline.getDuration() ?? 0, totalMs: p.timeline.getTotalDuration() ?? Infinity,
        speed: speedOf(infoOf(i)), playing: p.playExecutor.state() === PxPlaybackState.playing,
    });

    // ── the leg that plays ──────────────────────────────────────────────────
    type Leg =
        | { readonly kind: typeof PxFlowLegKind.step; readonly index: number; readonly player: P; readonly token: number; readonly fromRest: boolean }
        | { readonly kind: typeof PxFlowLegKind.window; readonly request: PxFlowWindowRequest; readonly player: P; readonly token: number };
    let leg: Leg;
    const eventsOf = (my: number): PxFlowLegEvents => ({ onPlaybackFinish: () => legFinished(my), onPlaybackStop: () => legStopped(my) });
    const buildStep = (i: number, fromRest: boolean): P => {
        o.onStepAlone?.(o.steps[i].id);
        const my = ++token;
        const player = o.bind(i, eventsOf(my), fromRest);
        leg = { kind: PxFlowLegKind.step, index: i, player, token: my, fromRest };
        if (pageSpeed !== undefined) player.timeline.setSpeed(pageSpeed);
        return player;
    };
    /** The current step's own playback is the leg. */
    const ownLeg = (): boolean => leg.kind === PxFlowLegKind.step && leg.index === index;
    /** The leg that plays is the current step's, but built as gone to — a start would not wait the stream's delay. */
    const needsRest = (): boolean => o.waits === true && leg.kind === PxFlowLegKind.step && !leg.fromRest;
    const stopWatching = (): void => { watching?.(); watching = null; };
    /** Watches each frame until `test` holds, then `then` — unless the leg changes first. */
    const watch = (test: () => boolean, then: () => void): void => {
        stopWatching();
        let cancelled = false;
        watching = () => { cancelled = true; };
        const my = leg.token;
        const tick = (): void => {
            if (cancelled || disposed || leg.token !== my) return;
            if (test()) { watching = null; then(); return; }
            o.raf(tick);
        };
        o.raf(tick);
    };
    /** Plays a window in place of the leg — a window plays in real ms, not at the page's speed. */
    const runWindow = (request: PxFlowWindowRequest): void => {
        stopWatching();
        leg.player.destroy();
        const my = ++token;
        const player = o.bindWindow ? o.bindWindow(request, eventsOf(my)) : o.bind(index, eventsOf(my), false);
        leg = { kind: PxFlowLegKind.window, request, player, token: my };
        player.playExecutor.startPlayback();
        o.onPlayingChange?.();
    };
    const moveTo = (to: number): void => {
        const previous = index;
        index = to;
        if (previous !== to) o.onChange?.(o.steps[to].id, o.steps[previous].id, o.flow);
    };

    const whenFlowMoves = (move: () => void): void => {
        if (!flowGate || flowGate.hears()) { move(); return; }
        heldMove = () => { if (stateNow() === PxPlaybackState.finished) move(); };
    };

    /** A leg's playback reached its natural end. */
    const legFinished = (my: number): void => {
        if (disposed || my !== leg.token) return;
        if (jumping) { jumpDone(); return; }
        if (leg.kind === PxFlowLegKind.window) { windowDone(); return; }
        if (change) return;          // the previous step ended while its change waits: the wait's watch goes on
        finished(leg.index);
    };

    /** A leg's playback was stopped — the page hears it; a stop that took the step to its end may jump on to its start. */
    const legStopped = (my: number): void => {
        if (disposed || my !== leg.token || isEnding) return;
        o.onPlaybackStop?.();
        if (ownLeg()) jumpAtFinish(my);
    };

    /** Where a move from step `i` goes; Entry counts as before the first step. */
    const stepAfter = (i: number, move: PxFlowStepMove): number | undefined => {
        const at = i !== entryStep ? i : move.delta > 0 ? -1 : 0;
        return move.pastEnd === PxFlowPastEnd.entry && at + move.delta >= n ? entry : flowStepIndexAfter(at, n, move, entry);
    };

    /** The way step `i` goes on at its end now — the first of its ends whose condition holds (2026-12-04); none: it stays (no
     *  connector, none holds; the one taken a next / previous that stays past an end of the flow, 1.30). */
    const endOf = (i: number): { to: number; tr: PxStepTransition | undefined } | undefined => {
        const end = o.steps[i].ends.find(e => e.condition === undefined || (o.conditionHolds?.(e.condition) ?? false));
        if (!end) return undefined;
        const then = end.then;
        const to = 'flowStep' in then ? indexOf(then.flowStep) : stepAfter(i, then.move);
        return to === undefined ? undefined : { to, tr: end.transition };
    };

    /** Where a move to `to` arrives (1.55): Entry is left at once by its first way out that holds — by the move's own transition, else the
     *  way's; none holds — Entry itself. */
    const through = (to: number, tr: PxStepTransition | undefined): { readonly to: number; readonly tr: PxStepTransition | undefined } => {
        const way = to === entryStep && to >= 0 ? endOf(to) : undefined;
        return way && way.to >= 0 ? { to: way.to, tr: tr ?? way.tr } : { to, tr };
    };

    /** The step a start goes to straight from Entry — its first way out that holds, a cut; none: it waits there, or blends from there. */
    const straightOut = (): number | undefined => {
        const way = entryStep >= 0 ? endOf(entryStep) : undefined;
        return way && way.to >= 0 && blendMsOf(way.tr) <= 0 ? way.to : undefined;
    };

    /** Of the pending moves `due` — each taken off the list — the first that holds and goes somewhere. */
    const takeDue = (due: ReadonlyArray<PendingMove>): { readonly move: PendingMove; readonly to: number } | undefined => {
        pendings = pendings.filter(p => !due.includes(p));
        for (const move of due) {
            if (!move.holds()) continue;
            const to = move.target();
            if (to !== undefined && to >= 0 && to < o.steps.length) return { move, to: through(to, move.tr).to };
        }
        return undefined;
    };

    /** A pending move's moment came and its condition holds: its change starts now — the previous step taken at `passEndMs`
     *  at the latest, as a change that waited for it. */
    const startPending = (move: PendingMove, to: number, passEndMs: number | undefined): void => {
        const from = index;
        pendings = [];
        openEnd = null;
        moveTo(to);
        change = { from, to, tr: move.tr, atEnd: false, ...(passEndMs !== undefined ? { passEndMs } : {}) };
        go();
    };

    /** Step `i`'s playback reached its natural end. */
    const finished = (i: number): void => {
        if (disposed || i !== index || i === entryStep) return;
        // the step's end sets its variables first (1.49) — its ways on read them
        o.onStepFinished?.(o.steps[i].id);
        if (disposed || i !== index) return;
        // the guard, for either way on: the end frame is drawn before the hop — no ring of empty steps can spin within one frame
        // a pending move first — the step's end is its moment at the latest
        const pending = takeDue(pendings);
        if (pending) {
            const passEndMs = timeOf(leg.player);
            o.raf(() => whenFlowMoves(() => { if (!disposed && index === i && !change) startPending(pending.move, pending.to, passEndMs); }));
            return;
        }
        const end = endOf(i);
        // no way on holds: the step rests — its at-end connectors stay open (`rereadOpenEnd`)
        if (end === undefined) { openEnd = i; o.onPlaybackFinish?.(); jumpAtFinish(leg.token); return; }
        const { to, tr } = end;
        o.raf(() => whenFlowMoves(() => { if (!disposed && index === i && !change && to >= 0) request(to, tr, true); }));
    };

    /** The ways on of a step resting at its end — or out of the Entry the stream waits at: the first that holds goes, from the frame
     *  it rests on. Not while a component holds the step, and not once it plays again. */
    const readOpenEnd = (): void => {
        // a paused flow: read as it carries on
        if (flowGate && !flowGate.hears()) return;
        const waiting = index === entryStep ? PxPlaybackState.playing : PxPlaybackState.finished;
        if (disposed || held || change || openEnd !== index || stateNow() !== waiting) return;
        const end = endOf(index);
        if (end === undefined || end.to < 0) return;
        request(end.to, end.tr, true);
    };

    /** What the conditions read changed: the open end is read again, on the next frame. */
    const rereadOpenEnd = (): void => {
        if (disposed || rereading || openEnd === null) return;
        rereading = true;
        o.raf(() => {
            rereading = false;
            readOpenEnd();
        });
    };

    /** The stream started and stands at Entry: its ways out are read — once the flow's `delay` is over. */
    const waitAtEntry = (): void => {
        const read = (): void => { openEnd = entryStep; readOpenEnd(); };
        if (!o.waits) { read(); return; }
        const player = leg.player;
        watch(() => player.playExecutor.state() === PxPlaybackState.playing && timeOf(player) > 0, read);
    };

    /** Of the waits below, the last one asked for — a start drops those before it. */
    let delayWait = 0;
    /** The stream started at a step that plays a flow: that flow starts once the `delay` is over — a pause holds the wait, a stop or a change of
     *  step drops it. */
    const startPlayedFlow = (): void => {
        const { id, playsFlow } = o.steps[index];
        if (!playsFlow) return;
        if (!o.waits) { o.onPlayedFlowStarts?.(id); return; }
        const { player, token: my } = leg;
        const wait = ++delayWait;
        const tick = (): void => {
            if (disposed || leg.token !== my || wait !== delayWait || player.playExecutor.state() === PxPlaybackState.off) return;
            if (player.playExecutor.state() === PxPlaybackState.playing && timeOf(player) > 0) { o.onPlayedFlowStarts?.(id); return; }
            o.raf(tick);
        };
        o.raf(tick);
    };

    /** The moments of the current step's playback something waits for: a pending move's (the end of the pass that plays,
     *  `duration` before it), an at-end connector's that counts back (`duration` before the step's end — A's last ms play
     *  under B's start). Each is read AS ITS MOMENT COMES. Armed whenever the step's playback may play; a change replaces it.
     *  `after`: the moment just read — the at-end connectors' later ones are next. */
    const armEnd = (after = -Infinity): void => {
        if (disposed || change || jumping || !ownLeg() || index === entryStep) return;
        const i = index;
        const player = leg.player;
        const info = infoOf(i);
        const whole = info ? { totalMs: info.totalMs, speed: speedOf(info) } : undefined;
        const countBackOf = (tr: PxStepTransition | undefined): number | undefined => (whole ? flowEndStartMsOf(tr, whole, blendMsOf(tr)) : undefined);
        // each pending move's moment in the pass that plays now
        const now = playbackNow(player, i);
        const waits = pendings.map(move => ({ move, ...flowChangeStartOf(move.tr, false, now, blendMsOf(move.tr)) }));
        let next: number | undefined;
        for (const end of o.steps[i].ends) {
            const at = countBackOf(end.transition);
            if (at !== undefined && at > after && (next === undefined || at < next)) next = at;
        }
        for (const wait of waits) if (next === undefined || wait.handAtMs < next) next = wait.handAtMs;
        if (next === undefined) return;
        const moment = next;
        const state = (): PxPlaybackState => player.playExecutor.state();
        // a pending move goes at once when the step no longer plays; a count-back ends with the playback (a stop, its natural
        // end — the next button arms it again); both wait through a pause
        watch(() => (state() === PxPlaybackState.playing ? timeOf(player) >= moment - EPS : state() !== PxPlaybackState.paused), () => {
            if (index !== i || change) return;
            const playing = state() === PxPlaybackState.playing;
            const at = timeOf(player);
            const due = waits.filter(wait => !playing || wait.handAtMs <= at + EPS);
            if (due.length) {
                const pending = takeDue(due.map(wait => wait.move));
                if (pending) { startPending(pending.move, pending.to, due.find(wait => wait.move === pending.move)?.passEndMs); return; }
            }
            if (!playing) return;
            // an at-end connector that counts back: the first that holds now, its own moment come — unless a pending move holds
            const end = endOf(i);
            const own = end ? countBackOf(end.tr) : undefined;
            if (end && end.to >= 0 && own !== undefined && own <= at + EPS && !pendings.some(p => p.holds())) { request(end.to, end.tr, true); return; }
            armEnd(moment);
        });
    };

    /** A condition's move ({@link PxFlowPending}): pending while its transition waits for a moment of the step that plays —
     *  else asked for now, as an event's is. Asked again, it takes its earlier one's place. */
    const ask = (target: () => number | undefined, transition: PxStepTransition | undefined, pending: PxFlowPending | undefined): void => {
        const waits = pending !== undefined && !disposed && !change && !jumping && ownLeg()
            && flowChangeStartOf(transition, false, playbackNow(leg.player, index), blendMsOf(transition)).passEndMs !== undefined;
        if (!pending || !waits) {
            const to = target();
            if (to !== undefined) request(to, transition);
            return;
        }
        const move: PendingMove = { order: pending.order, holds: () => pending.holds(), target, tr: transition };
        pendings = [...pendings.filter(p => p.order !== move.order), move].sort((a, b) => a.order - b.order);
        armEnd();
    };

    // ── a change ────────────────────────────────────────────────────────────

    /** The side a window leaves: what plays now — a step's playback (at `passEndMs` at the latest), or the window itself. */
    const leavingOf = (tr: PxStepTransition | undefined, passEndMs?: number): PxFlowWindowSource => {
        const playing = leg.player.playExecutor.state() === PxPlaybackState.playing;
        const atMs = passEndMs !== undefined ? Math.min(timeOf(leg.player), passEndMs) : timeOf(leg.player);
        return leg.kind === PxFlowLegKind.window
            ? { kind: PxFlowLegKind.window, request: leg.request, atMs, rate: flowLeavingRateOf(tr, playing, 1) }
            : { kind: PxFlowLegKind.step, index: leg.index, atMs, rate: flowLeavingRateOf(tr, playing, speedOf(infoOf(leg.index))) };
    };

    /** B's playback from `atMs` — the change is over; the next request waiting its turn runs. */
    const arrive = (to: number, atMs: number): void => {
        stopWatching();
        leg.player.destroy();
        const player = buildStep(to, false);
        change = null;
        player.playExecutor.startPlayback();
        if (atMs > EPS) player.playExecutor.seek(atMs);
        o.onPlayingChange?.();
        const next = queue.shift();
        if (next) { begin(to, next.to, next.tr, false, false); return; }
        // none of Entry's ways out held as it was asked for — again now, on the next frame
        if (to === entryStep) { openEnd = to; rereadOpenEnd(); return; }
        armEnd();
    };

    /** The change `c` starts now, B from `nextAtMs`: a cut, or its window — B has started (1.50). */
    const play = (c: Change, nextAtMs: number): void => {
        if (c.to !== entryStep) o.onStepStarted?.(o.steps[c.to].id);
        if (disposed || change !== c) return;
        if (o.steps[c.to].playsFlow) o.onPlayedFlowStarts?.(o.steps[c.to].id);
        const ms = blendMsOf(c.tr);
        if (ms <= 0) { arrive(c.to, nextAtMs); return; }
        const nextRate = flowEnteringRateOf(c.tr, speedOf(infoOf(c.to)));
        const request: PxFlowWindowRequest = {
            durationMs: ms,
            leaving: leavingOf(c.tr, c.passEndMs),
            entering: { kind: PxFlowLegKind.step, index: c.to, atMs: nextAtMs, rate: nextRate },
            ...(c.tr?.sameAttribute !== undefined ? { sameAttribute: c.tr.sameAttribute } : {}),
            ...(c.tr?.easing !== undefined ? { easing: c.tr.easing } : {}),
        };
        c.window = { request, nextAtMs, nextRate };
        runWindow(request);
    };

    /** The waiting change starts — from the step's playback. */
    const go = (): void => {
        const c = change;
        if (!c || c.window || leg.kind !== PxFlowLegKind.step) return;
        stopWatching();
        const nextAtMs = flowNextStartMsOf(c.tr, c.atEnd, timeOf(leg.player), infoOf(leg.index)?.passMs, infoOf(c.to)?.passMs ?? 0);
        play(c, nextAtMs);
    };

    /** A change from `from` (its playback plays) to `to`: it starts by its `starts` — at the previous step's end it waits
     *  (an at-end connector's moment is its caller's). `announce`: the flow moves to `to` now (a queued one moved at its
     *  request). */
    const begin = (from: number, to: number, tr: PxStepTransition | undefined, atEnd: boolean, announce: boolean): void => {
        // a change is asked for: the conditions' moves that waited are dropped, a resting step's end is closed
        pendings = [];
        openEnd = null;
        if (announce) moveTo(to);
        change = { from, to, tr, atEnd };
        const player = leg.player;
        // at once, or at the end of the pass that plays now — `duration` before it when it counts back (at once with less left)
        const { handAtMs: handAt, passEndMs: passEnd } = flowChangeStartOf(tr, atEnd, playbackNow(player, from), blendMsOf(tr));
        if (passEnd === undefined) { go(); return; }
        change = { from, to, tr, atEnd, passEndMs: passEnd };
        // a pause holds the change too: it goes on waiting as the step carries on
        watch(() => {
            const state = player.playExecutor.state();
            return state !== PxPlaybackState.paused && (state !== PxPlaybackState.playing || timeOf(player) >= handAt - EPS);
        }, go);
    };

    /** A request while the window of `running` plays (`switchImmediately`): a new window from the picture where it is, at
     *  once — back to the step it left is a change like any other (O4). */
    const interrupt = (running: Change, to: number, tr: PxStepTransition | undefined): void => {
        const w = running.window;
        if (!w) return;
        // where the running change's next step stands now — the previous step of this one
        const previousAtMs = w.nextAtMs + w.nextRate * timeOf(leg.player);
        moveTo(to);
        const c: Change = { from: running.to, to, tr, atEnd: false };
        change = c;
        stopWatching();
        const nextAtMs = flowNextStartMsOf(tr, false, previousAtMs, infoOf(running.to)?.passMs, infoOf(to)?.passMs ?? 0);
        play(c, nextAtMs);
    };

    /** A request to go to `target`, handed over by `transition` (the connector's); `atEnd`: set off by the current step's
     *  end, its moment already come. */
    const request = (asked: number, by?: PxStepTransition, atEnd = false): void => {
        if (asked < 0 || asked >= o.steps.length || disposed) return;
        endJump();
        const { to: target, tr: transition } = through(asked, by);
        const running = change;
        // the current step too (2026-12-05): a go-to it plays it again from its start — a change like any other
        if (!running) { begin(index, target, transition, atEnd, true); return; }
        // the step a running change heads to: it starts it from its start already
        if (target === index) return;
        if (shouldFinishFirst(running.tr)) {
            queue.push({ to: target, ...(transition !== undefined ? { tr: transition } : {}) });
            moveTo(target);
            return;
        }
        // `switchImmediately` — the newest request wins
        queue = [];
        if (running.window) { interrupt(running, target, transition); return; }
        // during the wait the previous step still plays: the wait ends — back to it, it simply stays
        stopWatching();
        change = null;
        if (target === running.from) { moveTo(target); armEnd(); return; }
        begin(running.from, target, transition, atEnd, true);
    };

    /** The window of the change ended: B plays on from where the window left it. */
    const windowDone = (): void => {
        const c = change;
        const w = c?.window;
        if (!c || !w) return;
        arrive(c.to, w.nextAtMs + w.nextRate * w.request.durationMs);
    };

    /** A next / previous: counted from the step the flow is in (1.30); past an end of the flow, nothing unless it wraps. */
    const step = (action: PxFlowAction, transition?: PxStepTransition, pending?: PxFlowPending): void => {
        const move = flowStepMoveOf(action);
        ask(() => (move ? stepAfter(index, move) : undefined), transition, pending);
    };

    /** No change any more: the current step's playback, built if it does not play — what a start or a stop acts on. `anew`: built
     *  again even so, to be started. */
    const settle = (anew = false): void => {
        endJump();
        stopWatching();
        change = null;
        queue = [];
        if (anew || !ownLeg()) {
            leg.player.destroy();
            buildStep(index, true);
            o.onPlayingChange?.();
        }
    };

    // ── a jump that blends ──────────────────────────────────────────────────

    /** The jump's blend arrived — or a button ends it: the step's playback, built anew at rest, then where the jump takes it. */
    function jumpDone(): void {
        const j = jumping;
        if (!j) return;
        jumping = null;
        stopWatching();
        leg.player.destroy();
        j.arrive(buildStep(index, true));
        o.onPlayingChange?.();
    }
    function endJump(): void { jumpDone(); restingFinished = false; }

    /** A quiet window from the picture where it stands, still, to the frame at `toMs`; `state`: the playback's meanwhile. */
    const startJump = (toMs: number, state: PxPlaybackState, jump: PxJumpTransition, arrive: (player: P) => void): void => {
        if (leg.kind !== PxFlowLegKind.step) return;
        const request: PxFlowWindowRequest = {
            durationMs: blendMsOf(jump), quiet: true, ...(jump.easing !== undefined ? { easing: jump.easing } : {}),
            leaving: { kind: PxFlowLegKind.step, index: leg.index, atMs: timeOf(leg.player), rate: 0 },
            entering: { kind: PxFlowLegKind.step, index: leg.index, atMs: toMs, rate: 0 },
        };
        jumping = { state, arrive };
        runWindow(request);
    };

    /** The finish's jump to the start blends — next frame, once the playback says `finished` (a natural end, a stop that
     *  took it to its end); a step whose end goes on does not. */
    const jumpAtFinish = (my: number): void => {
        const i = index;
        const jump = o.steps[i].jumpTransition;
        if (!jump || !shouldBlendFinish(o.steps[i]) || blendMsOf(jump) <= 0 || endOf(i) !== undefined) return;
        o.raf(() => {
            if (disposed || leg.token !== my || jumping || change || !ownLeg() || index !== i) return;
            if (leg.player.playExecutor.state() !== PxPlaybackState.finished) return;
            startJump(0, PxPlaybackState.finished, jump, () => { restingFinished = true; });
        });
    };

    /** A stop — `behavior`, else the step's `whenStopped`; its jump blended by the step's `jumpTransition`. A blend needs a
     *  window, a jump, and a playback on screen; else the step's own stop. A change at work settles first (B2). */
    const stopPlayback = (behavior?: PxStopPlaybackBehavior): void => {
        endJump();
        if (change || !ownLeg()) settle();
        stopWatching();
        const how = behavior ?? o.steps[index].whenStopped ?? PxStopPlaybackBehavior.jumpToStart;
        const jump = o.steps[index].jumpTransition;
        const player = leg.player;
        const was = player.playExecutor.state();
        const toStart = how === PxStopPlaybackBehavior.jumpToStart;
        const blends = blendMsOf(jump) > 0 && (toStart || how === PxStopPlaybackBehavior.jumpToEnd)
            && (was === PxPlaybackState.playing || was === PxPlaybackState.paused || (toStart && was === PxPlaybackState.finished));
        if (!blends || !jump) { player.playExecutor.stopPlayback(behavior); return; }
        const at = timeOf(player);
        const passMs = player.timeline.getDuration() ?? 0;
        const total = player.timeline.getTotalDuration();
        const endMs = passMs > 0 ? Math.min(total ?? Infinity, Math.max(1, Math.ceil((at - EPS) / passMs)) * passMs) : (total ?? at);
        // a stop to the end arrives as the playback's own stop there: the page hears it then, and `whenFinished` applies
        startJump(toStart ? 0 : endMs, toStart ? PxPlaybackState.off : PxPlaybackState.finished, jump, (arrived) => {
            if (toStart) return;
            arrived.playExecutor.seek(endMs);
            arrived.playExecutor.stopPlayback(PxStopPlaybackBehavior.jumpToEnd);
        });
        if (toStart) o.onPlaybackStop?.();
    };

    // the first leg, at rest: the initial step's playback
    {
        const my = ++token;
        leg = { kind: PxFlowLegKind.step, index, player: o.bind(index, eventsOf(my), true), token: my, fromRest: true };
    }
    const forgetConditions = o.onConditionsChange?.(() => rereadOpenEnd());

    const controls: PxFlowSwitchControls = {
        next: (transition, pending) => step(PxFlowAction.next, transition, pending),
        previous: (transition, pending) => step(PxFlowAction.previous, transition, pending),
        nextOrEntry: (transition, pending) => step(PxFlowAction.nextOrEntry, transition, pending),
        previousOrLast: (transition, pending) => step(PxFlowAction.previousOrLast, transition, pending),
        goTo: (key, transition, pending) => ask(() => indexOf(key), transition, pending),
        get: () => [o.steps[index].id],
        getAll: () => o.steps.slice(0, n).map(s => s.id),
    };

    /** The state the playback is in — a jump's blend, a finish that jumped, else the leg's. */
    const stateNow = (): PxPlaybackState => (jumping ? jumping.state : restingFinished ? PxPlaybackState.finished : leg.player.playExecutor.state());

    /** No playback, or one at its end — a play starts it anew. */
    const isAtRest = (): boolean => { const st = stateNow(); return st === PxPlaybackState.off || st === PxPlaybackState.finished; };

    // while a jump blends the playback is already where it goes: the page reads the state it left (no target)
    const forwarded = forwardPlaybackControls(() => (jumping ? undefined : leg.player.timeline), (call, run) => {
        // the page's buttons go by the switch's rules too: a stop settles (B2) and may blend, a start settles; any write
        // ends a jump's blend first
        if (call === PxPlaybackWrite.stop) { stopPlayback(); return; }
        endJump();
        if (index === entryStep && (call === PxPlaybackWrite.start || (call === PxPlaybackWrite.play && isAtRest()))) { executor.startPlayback(); return; }
        if (call === PxPlaybackWrite.start && (change || !ownLeg() || needsRest())) settle(true);
        if (call === PxPlaybackWrite.play && isAtRest() && needsRest()) settle(true);
        run(leg.player.timeline);
        if (call === PxPlaybackWrite.setSpeed || call === PxPlaybackWrite.setDurationAtSpeed) pageSpeed = leg.player.timeline.getSpeed();
        armEnd();
        // the page's start: the current step begins to play (1.50)
        if (call === PxPlaybackWrite.start) { o.onStepStarted?.(o.steps[index].id); startPlayedFlow(); }
    }, () => (disposed ? PxPlaybackState.destroyed : jumping ? jumping.state : PxPlaybackState.off));
    const timeline: PxTimelineControls = { ...forwarded, "getState": () => (disposed ? PxPlaybackState.destroyed : jumping || restingFinished ? stateNow() : forwarded.getState()) };

    const executor: PxPlayExecutor = {
        state: stateNow,
        startPlayback: () => {
            endJump();
            const to = index === entryStep ? straightOut() : undefined;
            if (to !== undefined) restAt(to);
            if (change || !ownLeg() || needsRest()) settle(true);
            leg.player.playExecutor.startPlayback();
            if (index === entryStep) { waitAtEntry(); return; }
            armEnd();
            // the flow starts: its current step begins to play (1.50)
            o.onStepStarted?.(o.steps[index].id);
            startPlayedFlow();
        },
        playPlayback: () => {
            endJump();
            if (index === entryStep && isAtRest()) { executor.startPlayback(); return; }
            if (isAtRest() && needsRest()) settle(true);
            leg.player.playExecutor.playPlayback();
            armEnd();
        },
        stopPlayback: (behavior) => stopPlayback(behavior),
        pausePlayback: () => { endJump(); leg.player.playExecutor.pausePlayback(); },
        resumePlayback: () => { endJump(); leg.player.playExecutor.resumePlayback(); armEnd(); },
        seek: (ms) => { endJump(); leg.player.playExecutor.seek(ms); armEnd(); },
        leaveView: (behavior) => { endJump(); leg.player.playExecutor.leaveView(behavior); },
        returnToView: () => { leg.player.playExecutor.returnToView(); armEnd(); },
        // the leg playbacks carry the page's listeners from their build (`bind`)
        setListeners: () => {},
        onNaturalFinish: () => leg.player.playExecutor.onNaturalFinish(),
        hasPendingMove: () => change !== null || queue.length > 0 || jumping !== null || (leg.player.playExecutor.hasPendingMove?.() ?? false),
        dispose: () => {},
    };

    /** The stream at rest at step `to`, whatever it did. */
    function restAt(to: number): void {
        stopWatching();
        change = null;
        queue = [];
        leg.player.destroy();
        moveTo(to);
        buildStep(to, true);
        o.onPlayingChange?.();
    }

    const toEntry = (start: boolean): void => {
        endJump();
        const was = stateNow();
        const to = held ? index : (start ? straightOut() : undefined) ?? entry;
        pendings = [];
        openEnd = null;
        const isThere = !change && ownLeg() && index === to;
        if (!isThere) restAt(to);
        if (start) executor.startPlayback();
        // in place: its own stop tells the page
        else if (isThere) { stopWatching(); leg.player.playExecutor.stopPlayback(PxStopPlaybackBehavior.jumpToStart); o.onPlayingChange?.(); }
        else if (was !== PxPlaybackState.off) o.onPlaybackStop?.();
    };

    return {
        timeline,
        executor,
        controls,
        ...(entryStep >= 0 ? { entryKey: o.steps[entryStep].id } : {}),
        toEntry,
        isAtEntry: () => index === entryStep,
        finishStep: () => {
            if (disposed || leg.kind !== PxFlowLegKind.step || o.steps[leg.index].playsFlow !== true || leg.player.playExecutor.state() !== PxPlaybackState.playing) return;
            const i = leg.index;
            isEnding = true;
            leg.player.playExecutor.stopPlayback(PxStopPlaybackBehavior.jumpToEnd);
            isEnding = false;
            // a change that waited for the step's end finds it: its watch goes on
            if (!change) finished(i);
        },
        whenFinished: () => o.steps[index].whenFinished ?? PxWhenFinished.hold,
        follow: (flow) => {
            flowGate = flow;
            flow.onCarryOn(() => {
                const move = heldMove;
                heldMove = null;
                move?.();
                rereadOpenEnd();
            });
        },
        currentIndex: () => index,
        currentPlayer: () => leg.player,
        playing: () => {
            if (leg.kind === PxFlowLegKind.step) return [o.steps[leg.index].id];
            const out: Array<string> = [];
            stepsOfWindowSource(leg.request.leaving, o.steps, out);
            stepsOfWindowSource(leg.request.entering, o.steps, out);
            return out;
        },
        still: () => (leg.kind === PxFlowLegKind.step ? [] : [...stillStepsOf(leg.request.leaving, o.steps), ...stillStepsOf(leg.request.entering, o.steps)]),
        hold: (id: string, mount: boolean) => {
            const target = indexOf(id);
            if (target < 0) return;
            endJump();
            held = true;
            if (!mount) { request(target); return; }
            // at mount: the step at rest — no way in to play
            const wasOwn = leg.kind === PxFlowLegKind.step && leg.index === target;
            index = target;
            pendings = [];
            openEnd = null;
            if (!wasOwn || change) {
                change = null;
                queue = [];
                stopWatching();
                leg.player.destroy();
                buildStep(target, false);
                o.onPlayingChange?.();
            }
            if (o.steps[target].endless) leg.player.playExecutor.startPlayback();
            else leg.player.playExecutor.seek(leg.player.timeline.getTotalDuration() ?? 0);   // a step that ends shows its end, not playing
            if (o.steps[target].playsFlow) o.onPlayingChange?.();
        },
        isHeld: () => held,
        release: () => { held = false; },
        dispose: () => { disposed = true; change = null; queue = []; pendings = []; jumping = null; stopWatching(); forgetConditions?.(); leg.player.destroy(); },
    };
}
