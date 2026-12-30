// @px-area control
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// ============================================================================
// THE ONE PLAYBACK OF A FLOW (1.54) — a flow starts, stops, pauses and leaves the screen as a whole. Its streams keep their own
// playheads; what an event does is decided once, from one state, and every stream does it.
//
// | the flow is | when |
// |---|---|
// | `playing` | a stream plays |
// | `paused` | none plays, one is paused |
// | `returning` | none of those, one plays back to its start (a flow of one timeline) |
// | `finished` | none of those, one is at its end |
// | `off` | every stream waits at its first step |
//
// | the button | every stream |
// |---|---|
// | start | plays from its first step |
// | play | at rest, or finished: as start; paused: what is paused carries on, what never started starts, what finished stays |
// | stop | is back at its first step, at once |
// | pause · resume | what plays freezes · what is frozen carries on |
//
// ONE TIMELINE (`isOneTimelineFlow`; a timeline that plays by itself too) is that playback itself: its stop looks as `whenStopped` says.
//
// The flows its steps play (1.56, `PxPlayedFlows`) go with it: a pause, a resume, the screen and the speed reach them too.
//
// The connectors beside it (`PxFlowEar`): a flow the event finds paused, or that it pauses or stops, does not hear it — a paused flow
// moves no stream until it carries on; then the conditions are read again.
// ============================================================================

import type { PxPlayExecutor, PxTimelineControls } from '../format/PxAnimatorTypes';
import { PxOutOfViewBehavior, PxPlaybackState, PxStopPlaybackBehavior, PxWhenFinished } from '../format/PxAnimatorConstants';
import type { PxFlowGate, PxFlowSwitch } from './PxFlowSwitch';
import { followPlayedFlows, streamsPlayedBy } from './PxPlayedFlows';
import { PxStreamPresence, type PxUnitAtWork } from './PxUnitSwitch';
import { isOneTimelineFlow, type PxUnitPlan } from './PxUnits';

/** The buttons an event presses and the gate's two edges — an executor's, or a whole flow's. @internal */
export type PxPlaybackPresser = Pick<PxPlayExecutor,
    'state' | 'startPlayback' | 'playPlayback' | 'stopPlayback' | 'pausePlayback' | 'resumePlayback' | 'leaveView' | 'returnToView'>;

/** How a flow's connectors hear an event beside its playback — see the top of the file. @internal */
export interface PxFlowEar extends PxFlowGate {
    /** The event `e` came — the flow as it finds it is remembered, whoever hears it first. */
    note(e: object | undefined): void;
    /** The flow's playback answered `e` with a pause or a stop: its connectors do not hear it. */
    silence(e: object | undefined): void;
}

/** One flow's playback at work — or a timeline's that plays by itself. @internal */
export interface PxFlowPlayback extends PxFlowEar {
    /** The flow's name — none: a timeline by itself. */
    readonly flow?: string;
    readonly presser: PxPlaybackPresser;
    /** Its streams are being started, one after another — a step's start is told once all of them are at their first step. */
    isStarting(): boolean;
    /** Starts several streams as one — those of a flow that a step plays (1.56). */
    startTogether(start: () => void): void;
    /** What a finished flow shows: `hold` — a last frame; else every picture went back to its start. */
    whenFinished(): PxWhenFinished;
    /** The page's buttons, the state and the speed — over `reads`, the timeline the other reads and the seeks are of. */
    controls(reads: PxTimelineControls): PxTimelineControls;
}

type PxStreamSwitch = Pick<PxFlowSwitch, 'executor' | 'timeline' | 'toEntry' | 'whenFinished'>;

const STATE_ORDER: ReadonlyArray<PxPlaybackState> = [PxPlaybackState.playing, PxPlaybackState.paused, PxPlaybackState.returning, PxPlaybackState.finished];

/** The streams of the flows its steps play (1.56), as the playback reaches them. @internal */
export interface PxPlayedStreams {
    /** Those that show now. */
    now(): ReadonlyArray<PxStreamSwitch>;
    readonly all: ReadonlyArray<PxStreamSwitch>;
}

/** The playback of `streams` — a flow's streams a clock drives. `isOneTimeline`: they are one playback already. @internal */
export function createFlowPlayback(streams: ReadonlyArray<PxStreamSwitch>, isOneTimeline: boolean, flow?: string, played?: PxPlayedStreams): PxFlowPlayback {
    const listeners = new Set<() => void>();
    const carriedOn = (): void => { for (const listener of [...listeners]) listener(); };
    const each = (run: (s: PxStreamSwitch) => void): void => { for (const s of streams) run(s); };
    /** Every stream of it, and what their steps play now. */
    const eachShown = (run: (s: PxStreamSwitch) => void): void => { each(run); for (const s of played?.now() ?? []) run(s); };
    /** Out of view stopped it: it starts again on its return — unless a button was pressed meanwhile. */
    let owesStart = false;

    const state = (): PxPlaybackState => {
        const states = streams.map(s => s.executor.state());
        return STATE_ORDER.find(st => states.includes(st)) ?? PxPlaybackState.off;
    };
    let starting = 0;
    const startTogether = (run: () => void): void => {
        starting++;
        run();
        starting--;
        if (!starting) carriedOn();
    };
    const start = (): void => {
        owesStart = false;
        startTogether(() => each(s => { if (isOneTimeline) s.executor.startPlayback(); else s.toEntry(true); }));
    };
    const presser: PxPlaybackPresser = {
        state,
        startPlayback: start,
        playPlayback: () => {
            const was = state();
            if (was === PxPlaybackState.playing) return;
            if (!isOneTimeline && was !== PxPlaybackState.paused) { start(); return; }
            owesStart = false;
            each(s => { if (isOneTimeline || s.executor.state() !== PxPlaybackState.finished) s.executor.playPlayback(); });
            for (const s of played?.now() ?? []) s.executor.resumePlayback();
            carriedOn();
        },
        stopPlayback: (behavior?: PxStopPlaybackBehavior) => {
            owesStart = false;
            each(s => { if (isOneTimeline) s.executor.stopPlayback(behavior); else s.toEntry(false); });
        },
        pausePlayback: () => { owesStart = false; eachShown(s => s.executor.pausePlayback()); },
        resumePlayback: () => {
            owesStart = false;
            eachShown(s => s.executor.resumePlayback());
            carriedOn();
        },
        leaveView: (behavior) => {
            if (isOneTimeline || behavior !== PxOutOfViewBehavior.stop) { eachShown(s => s.executor.leaveView(behavior)); return; }
            const was = state();
            if (was !== PxPlaybackState.playing && was !== PxPlaybackState.finished) return;
            each(s => s.toEntry(false));
            owesStart = true;
        },
        returnToView: () => {
            if (owesStart) {
                owesStart = false;
                if (state() === PxPlaybackState.off) start();
                return;
            }
            eachShown(s => s.executor.returnToView());
            carriedOn();
        },
    };

    // the event being told, and whether the connectors hear it
    let seen: object | undefined;
    let isDeaf = false;
    const note = (e: object | undefined): void => {
        if (e === undefined || e === seen) return;
        seen = e;
        isDeaf = state() === PxPlaybackState.paused;
    };

    return {
        ...(flow !== undefined ? { flow } : {}),
        presser,
        isStarting: () => starting > 0,
        startTogether,
        whenFinished: () => streams.length > 0 && streams.every(s => s.whenFinished() !== PxWhenFinished.hold) ? PxWhenFinished.jumpToStart : PxWhenFinished.hold,
        note,
        silence: e => { note(e); if (e !== undefined) isDeaf = true; },
        hears: e => {
            if (e === undefined) return state() !== PxPlaybackState.paused;
            note(e);
            return !isDeaf;
        },
        onCarryOn: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
        controls: reads => {
            const now = (): PxPlaybackState => reads.getState() === PxPlaybackState.destroyed ? PxPlaybackState.destroyed : state();
            return {
                ...reads,
                "start": () => presser.startPlayback(),
                "play": () => presser.playPlayback(),
                "stop": () => presser.stopPlayback(),
                "pause": () => presser.pausePlayback(),
                "resume": () => presser.resumePlayback(),
                "setSpeed": speed => { each(s => s.timeline.setSpeed(speed)); for (const s of played?.all ?? []) s.timeline.setSpeed(speed); },
                "getState": now,
                "isPlaying": () => now() === PxPlaybackState.playing,
                "isActive": () => { const st = now(); return st === PxPlaybackState.playing || st === PxPlaybackState.paused || st === PxPlaybackState.finished; },
            };
        },
    };
}

/** A unit the scrolling or a variable moves has no clock: no button acts on it. @internal */
export const isClocked = (u: PxUnitAtWork): boolean => !u.unit.scroll && !u.unit.driven;

/** The playbacks of what plays: one for the flow — all its clocked streams, and those of the flows their steps play (1.56) — and one per
 *  timeline that plays by itself, in the plan's order; with the units each drives, its own first. @internal */
export function flowPlaybacksOf<U extends PxUnitAtWork>(units: ReadonlyArray<U>, plan: PxUnitPlan): Array<{ readonly playback: PxFlowPlayback; readonly units: ReadonlyArray<U> }> {
    const out: Array<{ playback: PxFlowPlayback; units: ReadonlyArray<U> }> = [];
    for (const u of units) {
        if (!isClocked(u) || u.unit.within || out.some(g => g.units.includes(u))) continue;
        const { flow } = u.unit;
        const own = flow === undefined ? [u] : units.filter(x => isClocked(x) && x.unit.flow === flow);
        const played = streamsPlayedBy(own, units, plan);
        const playback = createFlowPlayback(own.map(x => x.flowSwitch), isOneTimelineFlow(plan, u.unit), flow, {
            now: () => played.filter(x => x.presence() !== PxStreamPresence.asleep).map(x => x.flowSwitch), all: played.map(x => x.flowSwitch),
        });
        const all = [...own, ...played];
        for (const x of all) x.flowSwitch.follow(playback);
        for (const x of all) followPlayedFlows(x, units, plan, playback);
        out.push({ playback, units: all });
    }
    return out;
}
