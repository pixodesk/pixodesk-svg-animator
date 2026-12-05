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
// | a change RUNS from its request until B's playback starts | its wait, then its window |
// | a request while one runs — by the RUNNING change's `ifInterrupted` | `switchImmediately`: during the wait the newest wins (back to A: it stays); during the window a new window from the picture where it is, at once. `finishFirst`: queued — every request runs, in order |
// | a go-to the step the flow is in (2026-12-05) | it plays again from its start — a change from it to itself, its transition from where it is; while a change runs, a request for the step it heads to is nothing |
// | a next / previous | counted from the step the flow is in — the one last asked for (1.30) |
// | start | the current step from its start; a change at work settles first |
// | stop | the change settles in the current step's playback, stopped by its `whenStopped` (B2) |
// | a jump with a `jumpTransition` — `whenStopped` `jumpToStart` / `jumpToEnd`, `whenFinished` `jumpToStart` | a quiet window from the picture where it stands, still, to that frame; then the step rests there |
// | a button while a jump blends | the blend ends at once (the step rests where the jump takes it), then the button acts |
// ============================================================================

import type { PxEasingOrRef, PxJumpTransition, PxPlayExecutor, PxStepTransition, PxTimelineControls } from '../format/PxAnimatorTypes';
import {
    PxFlowAction, PxIfInterrupted, PxNextStepStart, PxPlaybackState, PxStopPlaybackBehavior, PxTransitionStart, PxTransitionStepState, PxWhenFinished,
    flowStepIndexAfter, flowStepMoveOf, type PxSameAttribute,
} from '../format/PxAnimatorConstants';
import { forwardPlaybackControls, PxPlaybackWrite } from './PxDeclarativePlayback';
import type { PxFlowRuntime, PxFlowSwitchControls } from './PxFlows';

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
    /** Where: the next step, the previous one (`wrap`: round past an end — the `…OrWrap` actions, 1.30), or the one named. */
    readonly then: { readonly step: 1 | -1; readonly wrap?: true } | { readonly flowStep: string };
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
    /** The flow's name. */
    readonly flow: string;
    readonly steps: ReadonlyArray<PxFlowSwitchStep>;
    /** Builds step `index`'s playback. */
    bind(index: number, events: PxFlowLegEvents): P;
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
}

/** Whether a step's finish blends to its start — `whenFinished: jumpToStart` with a `jumpTransition`: its playback holds
 *  its end (`stepDocumentOf`'s `finishHolds`), the switch makes the jump. @internal */
export function shouldBlendFinish(step: PxFlowSwitchStep): boolean {
    return step.whenFinished === PxWhenFinished.jumpToStart && (step.jumpTransition?.duration ?? 0) > 0;
}

/** When a change asked for by an event or the page starts — a frozen previous step is never cut short. */
function startsOf(tr: PxStepTransition | undefined): PxTransitionStart {
    const starts = tr?.starts ?? PxTransitionStart.immediately;
    return starts === PxTransitionStart.durationBeforePreviousStepEnds && tr?.previousStep === PxTransitionStepState.frozen
        ? PxTransitionStart.whenPreviousStepEnds : starts;
}

/** When an at-end connector's change starts — its default counts back; `immediately` is the step's end. */
function endStartsOf(tr: PxStepTransition | undefined): PxTransitionStart {
    const starts = tr?.starts ?? PxTransitionStart.durationBeforePreviousStepEnds;
    if (starts === PxTransitionStart.immediately) return PxTransitionStart.whenPreviousStepEnds;
    return starts === PxTransitionStart.durationBeforePreviousStepEnds && tr?.previousStep === PxTransitionStepState.frozen
        ? PxTransitionStart.whenPreviousStepEnds : starts;
}

/** The next step starts at the previous one's progress — only a change that starts at once, asked for. */
const shouldStartFromProgress = (tr: PxStepTransition | undefined, atEnd: boolean): boolean =>
    !atEnd && tr?.nextStepStartsAt === PxNextStepStart.previousStepProgress && startsOf(tr) === PxTransitionStart.immediately;

/** Requests while it runs wait their turn. */
const shouldFinishFirst = (tr: PxStepTransition | undefined): boolean => tr?.ifInterrupted === PxIfInterrupted.finishFirst;

/** The part of its pass `ms` is through, 0 – 1 — a full pass reads as 0 (the beginning). */
function progressOf(ms: number, passMs: number | undefined): number {
    if (!passMs || passMs <= 0 || !Number.isFinite(ms)) return 0;
    const p = (ms % passMs) / passMs;
    return p >= 1 ? 0 : Math.max(0, p);
}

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

// @px-importance important
/** A flow's switch — see the top of the file. The initial step's playback is built now, at rest. @internal */
export function createFlowSwitch<P extends PxFlowStepPlayer>(o: PxFlowSwitchOptions<P>): PxFlowSwitch<P> {
    const n = o.steps.length;
    let index = Math.max(0, o.steps.findIndex(s => s.initial));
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
    let token = 0;

    const indexOf = (id: string): number => o.steps.findIndex(s => s.id === id);
    const infoOf = (i: number): PxFlowStepInfo | undefined => o.stepInfo?.(i);
    const speedOf = (info: PxFlowStepInfo | undefined): number => Math.abs(pageSpeed ?? info?.speed ?? 1) || 1;
    /** A blend's real ms — 0 when no window can be built. */
    const blendMsOf = (t: { readonly duration?: number } | undefined): number => (o.bindWindow && o.stepInfo ? Math.max(0, t?.duration ?? 0) : 0);
    const timeOf = (p: P): number => Math.max(p.getTotalTime() ?? 0, 0);

    // ── the leg that plays ──────────────────────────────────────────────────
    type Leg =
        | { readonly kind: typeof PxFlowLegKind.step; readonly index: number; readonly player: P; readonly token: number }
        | { readonly kind: typeof PxFlowLegKind.window; readonly request: PxFlowWindowRequest; readonly player: P; readonly token: number };
    let leg: Leg;
    const eventsOf = (my: number): PxFlowLegEvents => ({ onPlaybackFinish: () => legFinished(my), onPlaybackStop: () => legStopped(my) });
    const buildStep = (i: number): P => {
        const my = ++token;
        const player = o.bind(i, eventsOf(my));
        leg = { kind: PxFlowLegKind.step, index: i, player, token: my };
        if (pageSpeed !== undefined) player.timeline.setSpeed(pageSpeed);
        return player;
    };
    /** The current step's own playback is the leg. */
    const ownLeg = (): boolean => leg.kind === PxFlowLegKind.step && leg.index === index;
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
        const player = o.bindWindow ? o.bindWindow(request, eventsOf(my)) : o.bind(index, eventsOf(my));
        leg = { kind: PxFlowLegKind.window, request, player, token: my };
        player.playExecutor.startPlayback();
        o.onPlayingChange?.();
    };
    const moveTo = (to: number): void => {
        const previous = index;
        index = to;
        if (previous !== to) o.onChange?.(o.steps[to].id, o.steps[previous].id, o.flow);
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
        if (disposed || my !== leg.token) return;
        o.onPlaybackStop?.();
        if (ownLeg()) jumpAtFinish(my);
    };

    /** The way step `i` goes on at its end now — the first of its ends whose condition holds (2026-12-04); none: it stays (no
     *  connector, none holds; the one taken a next / previous past an end of the flow with no `…OrWrap`, 1.30). */
    const endOf = (i: number): { to: number; tr: PxStepTransition | undefined } | undefined => {
        const end = o.steps[i].ends.find(e => e.condition === undefined || (o.conditionHolds?.(e.condition) ?? false));
        if (!end) return undefined;
        const then = end.then;
        const to = 'flowStep' in then ? indexOf(then.flowStep) : flowStepIndexAfter(i, n, { delta: then.step, wrap: then.wrap === true });
        return to === undefined ? undefined : { to, tr: end.transition };
    };

    /** Step `i`'s playback reached its natural end. */
    const finished = (i: number): void => {
        if (disposed || i !== index) return;
        const end = endOf(i);
        if (end === undefined) { o.onPlaybackFinish?.(); jumpAtFinish(leg.token); return; }
        // the guard: the end frame is drawn before the hop — no ring of empty steps can spin within one frame
        const { to, tr } = end;
        o.raf(() => { if (!disposed && index === i && !change && to >= 0) request(to, tr, true); });
    };

    /** An at-end connector that counts back: its change starts `duration` before the step's playback ends — A's last ms
     *  play under B's start. Armed whenever the current step's playback may play; a change replaces it. */
    const armEnd = (): void => {
        if (disposed || change || jumping || !ownLeg()) return;
        const i = index;
        // accepted limit (2026-12-04): a hand-over that counts back reads its condition as it arms — `duration` before the end
        const end = endOf(i);
        if (end === undefined) return;
        const { to, tr } = end;
        if (to < 0 || endStartsOf(tr) !== PxTransitionStart.durationBeforePreviousStepEnds) return;
        const info = infoOf(i);
        const back = blendMsOf(tr) * speedOf(info);
        if (back <= 0 || !info || !Number.isFinite(info.totalMs)) return;
        const player = leg.player;
        const at = Math.max(0, info.totalMs - back);
        const state = (): PxPlaybackState => player.playExecutor.state();
        // ends with the playback too — a stop, its natural end; the next button arms it again
        watch(() => (state() !== PxPlaybackState.playing && state() !== PxPlaybackState.paused) || (state() === PxPlaybackState.playing && timeOf(player) >= at - EPS),
            () => { if (state() === PxPlaybackState.playing && index === i && !change) request(to, tr, true); });
    };

    // ── a change ────────────────────────────────────────────────────────────

    /** The side a window leaves: what plays now — a step's playback (at `passEndMs` at the latest), or the window itself. */
    const leavingOf = (tr: PxStepTransition | undefined, passEndMs?: number): PxFlowWindowSource => {
        const still = tr?.previousStep === PxTransitionStepState.frozen || leg.player.playExecutor.state() !== PxPlaybackState.playing;
        const atMs = passEndMs !== undefined ? Math.min(timeOf(leg.player), passEndMs) : timeOf(leg.player);
        return leg.kind === PxFlowLegKind.window
            ? { kind: PxFlowLegKind.window, request: leg.request, atMs, rate: still ? 0 : 1 }
            : { kind: PxFlowLegKind.step, index: leg.index, atMs, rate: still ? 0 : speedOf(infoOf(leg.index)) };
    };

    /** B's playback from `atMs` — the change is over; the next request waiting its turn runs. */
    const arrive = (to: number, atMs: number): void => {
        stopWatching();
        leg.player.destroy();
        const player = buildStep(to);
        change = null;
        player.playExecutor.startPlayback();
        if (atMs > EPS) player.playExecutor.seek(atMs);
        o.onPlayingChange?.();
        const next = queue.shift();
        if (next) { begin(to, next.to, next.tr, false, false); return; }
        armEnd();
    };

    /** The change `c` starts now, B from `nextAtMs`: a cut, or its window. */
    const play = (c: Change, nextAtMs: number): void => {
        const ms = blendMsOf(c.tr);
        if (ms <= 0) { arrive(c.to, nextAtMs); return; }
        const nextRate = c.tr?.nextStep === PxTransitionStepState.frozen ? 0 : speedOf(infoOf(c.to));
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
        const nextAtMs = shouldStartFromProgress(c.tr, c.atEnd) ? progressOf(timeOf(leg.player), infoOf(leg.index)?.passMs) * (infoOf(c.to)?.passMs ?? 0) : 0;
        play(c, nextAtMs);
    };

    /** A change from `from` (its playback plays) to `to`: it starts by its `starts` — at the previous step's end it waits
     *  (an at-end connector's moment is its caller's). `announce`: the flow moves to `to` now (a queued one moved at its
     *  request). */
    const begin = (from: number, to: number, tr: PxStepTransition | undefined, atEnd: boolean, announce: boolean): void => {
        if (announce) moveTo(to);
        change = { from, to, tr, atEnd };
        const player = leg.player;
        const passMs = player.timeline.getDuration() ?? 0;
        if (atEnd || startsOf(tr) === PxTransitionStart.immediately || player.playExecutor.state() !== PxPlaybackState.playing || passMs <= 0) { go(); return; }
        // at the end of the pass that plays now — `duration` before it when it counts back (at once with less left)
        const at = timeOf(player);
        const total = player.timeline.getTotalDuration();
        const passEnd = Math.min(total ?? Infinity, Math.max(1, Math.ceil((at - EPS) / passMs)) * passMs);
        const back = startsOf(tr) === PxTransitionStart.durationBeforePreviousStepEnds ? blendMsOf(tr) * speedOf(infoOf(from)) : 0;
        const handAt = Math.max(at, passEnd - back);
        change = { from, to, tr, atEnd, passEndMs: passEnd };
        watch(() => timeOf(player) >= handAt - EPS || player.playExecutor.state() !== PxPlaybackState.playing, go);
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
        const nextAtMs = shouldStartFromProgress(tr, false) ? progressOf(previousAtMs, infoOf(running.to)?.passMs) * (infoOf(to)?.passMs ?? 0) : 0;
        play(c, nextAtMs);
    };

    /** A request to go to `target`, handed over by `transition` (the connector's); `atEnd`: set off by the current step's
     *  end, its moment already come. */
    const request = (target: number, transition?: PxStepTransition, atEnd = false): void => {
        if (target < 0 || target >= n || disposed) return;
        endJump();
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
    const step = (action: PxFlowAction, transition?: PxStepTransition): void => {
        const move = flowStepMoveOf(action);
        const to = move ? flowStepIndexAfter(index, n, move) : undefined;
        if (to !== undefined) request(to, transition);
    };

    /** No change any more: the current step's playback, built if it does not play — what a start or a stop acts on. */
    const settle = (): void => {
        endJump();
        stopWatching();
        change = null;
        queue = [];
        if (!ownLeg()) {
            leg.player.destroy();
            buildStep(index);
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
        j.arrive(buildStep(index));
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

    /** A stop — `behavior`, else the step's `whenStopped`; its jump blended by `jumpTransition`, else the step's. A blend
     *  needs a window, a jump, and a playback on screen; else the step's own stop. A change at work settles first (B2). */
    const stopPlayback = (behavior?: PxStopPlaybackBehavior, jumpTransition?: PxJumpTransition): void => {
        endJump();
        if (change || !ownLeg()) settle();
        stopWatching();
        const how = behavior ?? o.steps[index].whenStopped ?? PxStopPlaybackBehavior.jumpToStart;
        const jump = jumpTransition ?? o.steps[index].jumpTransition;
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
        leg = { kind: PxFlowLegKind.step, index, player: o.bind(index, eventsOf(my)), token: my };
    }

    const controls: PxFlowSwitchControls = {
        next: transition => step(PxFlowAction.next, transition),
        previous: transition => step(PxFlowAction.previous, transition),
        nextOrWrap: transition => step(PxFlowAction.nextOrWrap, transition),
        previousOrWrap: transition => step(PxFlowAction.previousOrWrap, transition),
        goTo: (key, transition) => request(indexOf(key), transition),
        get: () => [o.steps[index].id],
        getAll: () => o.steps.map(s => s.id),
    };

    /** The state the playback is in — a jump's blend, a finish that jumped, else the leg's. */
    const stateNow = (): PxPlaybackState => (jumping ? jumping.state : restingFinished ? PxPlaybackState.finished : leg.player.playExecutor.state());

    // while a jump blends the playback is already where it goes: the page reads the state it left (no target)
    const forwarded = forwardPlaybackControls(() => (jumping ? undefined : leg.player.timeline), (call, run) => {
        // the page's buttons go by the switch's rules too: a stop settles (B2) and may blend, a start settles; any write
        // ends a jump's blend first
        if (call === PxPlaybackWrite.stop) { stopPlayback(); return; }
        endJump();
        if (call === PxPlaybackWrite.start && (change || !ownLeg())) settle();
        run(leg.player.timeline);
        if (call === PxPlaybackWrite.setSpeed || call === PxPlaybackWrite.setDurationAtSpeed) pageSpeed = leg.player.timeline.getSpeed();
        armEnd();
    }, () => (disposed ? PxPlaybackState.destroyed : jumping ? jumping.state : PxPlaybackState.off));
    const timeline: PxTimelineControls = { ...forwarded, "getState": () => (disposed ? PxPlaybackState.destroyed : jumping || restingFinished ? stateNow() : forwarded.getState()) };

    const executor: PxPlayExecutor = {
        state: stateNow,
        startPlayback: () => {
            endJump();
            if (change || !ownLeg()) settle();
            leg.player.playExecutor.startPlayback();
            armEnd();
        },
        playPlayback: () => { endJump(); leg.player.playExecutor.playPlayback(); armEnd(); },
        stopPlayback: (behavior, jumpTransition) => stopPlayback(behavior, jumpTransition),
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

    /** The steps a window source shows — a window's both sides. */
    const stepsOfSource = (s: PxFlowWindowSource, out: Array<string>): void => {
        if (s.kind === PxFlowLegKind.window) { stepsOfSource(s.request.leaving, out); stepsOfSource(s.request.entering, out); return; }
        const id = o.steps[s.index].id;
        if (!out.includes(id)) out.push(id);
    };

    return {
        timeline,
        executor,
        controls,
        currentIndex: () => index,
        currentPlayer: () => leg.player,
        playing: () => {
            if (leg.kind === PxFlowLegKind.step) return [o.steps[leg.index].id];
            const out: Array<string> = [];
            stepsOfSource(leg.request.leaving, out);
            stepsOfSource(leg.request.entering, out);
            return out;
        },
        hold: (id: string, mount: boolean) => {
            const target = indexOf(id);
            if (target < 0) return;
            endJump();
            held = true;
            if (!mount) { request(target); return; }
            // at mount: the step at rest — no way in to play
            const wasOwn = leg.kind === PxFlowLegKind.step && leg.index === target;
            index = target;
            if (!wasOwn || change) {
                change = null;
                queue = [];
                stopWatching();
                leg.player.destroy();
                buildStep(target);
                o.onPlayingChange?.();
            }
            if (o.steps[target].endless) leg.player.playExecutor.startPlayback();
            else leg.player.playExecutor.seek(leg.player.timeline.getTotalDuration() ?? 0);   // a step that ends shows its end, not playing
        },
        isHeld: () => held,
        release: () => { held = false; },
        dispose: () => { disposed = true; change = null; queue = []; jumping = null; stopWatching(); leg.player.destroy(); },
    };
}
