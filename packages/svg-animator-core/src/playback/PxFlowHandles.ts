// @px-area control
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// The page's handles of the flows and their streams (1.54) — `player.flow`, `getFlow(name)`, `getStream(name)` — over what plays now.
// One rule for every platform.

import type { PxAnimatorRuntimeConfig, PxTimelineControls } from '../format/PxAnimatorTypes';
import { flowStepKey, flowStepOfKey, streamsOfFlow } from '../format/PxAnimatorConstants';
import { PxDiagnosticCode } from './PxDiagnosticCode';
import { PxDiagnosticKind, type PxDiagnostics } from './PxDiagnostics';
import type { PxFlowHandle, PxFlowSwitchControls, PxPlaybackButtons, PxStreamHandle } from './PxFlows';

/** One stream at work, as the page's handles reach it (1.54). @internal */
export interface PxStreamAtWork {
    readonly name: string;
    /** The playback of its current step. */
    readonly timeline: PxTimelineControls;
    /** Its moves — none: a stream of one step that plays as the file's one timeline. */
    readonly controls?: PxFlowSwitchControls;
}

/** What plays now, as the flows' handles reach it. @internal */
export interface PxFlowsAtWork {
    readonly timeline: PxTimelineControls;
    /** The buttons of the flow that plays — none: they are the timeline's. */
    readonly buttons?: PxPlaybackButtons;
    /** The flow that plays, by name — none: timelines by themselves. */
    readonly flow?: string;
    /** Its streams of steps that play, in order. */
    readonly streams: ReadonlyArray<PxStreamAtWork>;
    /** The streams of the flows its steps play now (1.56) — they move; the buttons are the outer flow's. */
    played?(): ReadonlyArray<{ readonly flow: string; readonly stream: PxStreamAtWork }>;
}

/** Makes the page's handle of a flow — no name: the flow that plays when it is called. @internal */
export function createFlowHandles(config: Pick<PxAnimatorRuntimeConfig, 'flows' | 'flowStepViews'> | undefined, now: () => PxFlowsAtWork,
    diag: PxDiagnostics): (name?: string) => PxFlowHandle {
    /** The steps of a flow, or of one of its streams, as the file has them — by name, in order. */
    const stepNames = (flow: string | undefined, stream?: string): Array<string> =>
        (config?.flowStepViews ?? []).filter(v => v.flow === flow && (stream === undefined || v.stream === stream)).map(v => v.name);
    /** One stream's page handle, of the flow `flowOf` says — names in and out. `find`: the stream as it plays now; none — `missing` says why. */
    const streamHandle = (flowOf: () => string | undefined, find: () => PxStreamAtWork | undefined, missing: (call: string) => void, steps: (now: PxStreamAtWork | undefined) => Array<string>): PxStreamHandle => {
        const on = (call: string, run: (s: PxStreamAtWork) => void): void => { const s = find(); if (s) run(s); else missing(call); };
        // a stream of one step (no switch): a move past an end, or to the step it is at, plays it again — another does nothing
        const move = (call: string, run: (c: PxFlowSwitchControls) => void, again: boolean): void => on(call, s => { if (s.controls) run(s.controls); else if (again) s.timeline.start(); });
        return {
            "next": (o) => move('next', c => c.next(o?.transition), false),
            "previous": (o) => move('previous', c => c.previous(o?.transition), false),
            "nextOrEntry": (o) => move('nextOrEntry', c => c.nextOrEntry(o?.transition), true),
            "previousOrLast": (o) => move('previousOrLast', c => c.previousOrLast(o?.transition), true),
            "goTo": (step, o) => move('goTo', c => c.goTo(flowStepKey(flowOf() ?? '', step), o?.transition), steps(find()).includes(step)),
            "get": () => {
                const s = find();
                if (!s) return undefined;
                const key = s.controls?.get()[0];
                return key !== undefined ? flowStepOfKey(key)?.step : steps(s)[0];
            },
            "getAll": () => steps(find()),
        };
    };
    /** The streams of `flow` at work now — of the flow that plays, or of one that a step of it plays; none: it is not on. */
    const streamsAtWork = (flow: string | undefined): ReadonlyArray<PxStreamAtWork> => {
        const at = now();
        if (flow === undefined) return [];
        return flow === at.flow ? at.streams : (at.played?.() ?? []).filter(p => p.flow === flow).map(p => p.stream);
    };
    /** One flow's page handle — no name: the flow that plays when it is called. */
    return (name?: string): PxFlowHandle => {
        const flowNow = (): string | undefined => name ?? now().flow;
        const isPlaying = (): boolean => now().flow !== undefined && flowNow() === now().flow;
        const notPlaying = (call: string): void => diag.warn(PxDiagnosticKind.usage, PxDiagnosticCode.flowNotPlaying, call, flowNow() ?? '');
        const only = streamHandle(flowNow, () => streamsAtWork(flowNow()).length === 1 ? streamsAtWork(flowNow())[0] : undefined,
            call => streamsAtWork(flowNow()).length ? diag.warn(PxDiagnosticKind.usage, PxDiagnosticCode.streamNotNamed, call, flowNow() ?? '') : notPlaying(call), () => stepNames(flowNow()));
        const press = (call: 'start' | 'play' | 'stop' | 'pause' | 'resume') => (): void => {
            if (isPlaying()) (now().buttons ?? now().timeline)[call]();
            // no flow plays and none is named: what plays — a file that writes no flow
            else if (name === undefined) now().timeline[call]();
            else notPlaying(call);
        };
        const streamNames = (): Array<string> => streamsOfFlow((config?.flows ?? []).find(f => f.name === flowNow())).map(s => s.name);
        const getStream = (stream?: string): PxStreamHandle | undefined => {
            const names = streamNames();
            const wanted = stream ?? (names.length === 1 ? names[0] : undefined);
            if (wanted === undefined || !names.includes(wanted)) return undefined;
            const flow = flowNow();
            return streamHandle(() => flow, () => streamsAtWork(flow).find(s => s.name === wanted), notPlaying, () => stepNames(flow, wanted));
        };
        return {
            ...only,
            "start": press('start'), "play": press('play'), "stop": press('stop'), "pause": press('pause'), "resume": press('resume'),
            // a step's name is unique in its flow: the stream that holds it goes there
            "goTo": (step, o) => {
                if (!streamsAtWork(flowNow()).length) { notPlaying('goTo'); return; }
                const holder = streamNames().find(stream => stepNames(flowNow(), stream).includes(step));
                if (holder !== undefined) getStream(holder)?.goTo(step, o);
            },
            "getStream": getStream,
            "getStreams": streamNames,
        };
    };
}
