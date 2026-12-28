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
import type { PxFlowHandle, PxFlowSwitchControls, PxStreamHandle } from './PxFlows';

/** One stream at work, as the page's handles reach it (1.54). @internal */
export interface PxStreamAtWork {
    readonly name: string;
    /** The playback of its current step. */
    readonly timeline: PxTimelineControls;
    /** Its buttons press something — not when the scrolling or a variable moves it. */
    readonly hasClock: boolean;
    /** Its moves — none: a stream of one step that plays as the file's one timeline. */
    readonly controls?: PxFlowSwitchControls;
}

/** What plays now, as the flows' handles reach it. @internal */
export interface PxFlowsAtWork {
    readonly timeline: PxTimelineControls;
    /** The flow that plays, by name — none: timelines by themselves. */
    readonly flow?: string;
    /** Its streams that play, in order. */
    readonly streams: ReadonlyArray<PxStreamAtWork>;
}

/** Makes the page's handle of a flow — no name: the flow that plays when it is called. @internal */
export function createFlowHandles(config: Pick<PxAnimatorRuntimeConfig, 'flows' | 'flowStepViews'> | undefined, now: () => PxFlowsAtWork,
    diag: PxDiagnostics): (name?: string) => PxFlowHandle {
    /** The steps of a flow, or of one of its streams, as the file has them — by name, in order. */
    const stepNames = (flow: string | undefined, stream?: string): Array<string> =>
        (config?.flowStepViews ?? []).filter(v => v.flow === flow && (stream === undefined || v.stream === stream)).map(v => v.name);
    /** One stream's page handle — names in and out. `find`: the stream as it plays now; none — `missing` says why. */
    const streamHandle = (find: () => PxStreamAtWork | undefined, missing: (call: string) => void, steps: (now: PxStreamAtWork | undefined) => Array<string>): PxStreamHandle => {
        const on = (call: string, run: (s: PxStreamAtWork) => void): void => { const s = find(); if (s) run(s); else missing(call); };
        const press = (call: 'start' | 'play' | 'stop' | 'pause' | 'resume') => (): void => on(call, s => { if (s.hasClock) s.timeline[call](); });
        // a stream of one step (no switch): a move past an end, or to the step it is at, plays it again — another does nothing
        const move = (call: string, run: (c: PxFlowSwitchControls) => void, again: boolean): void => on(call, s => { if (s.controls) run(s.controls); else if (again) s.timeline.start(); });
        return {
            "start": press('start'), "play": press('play'), "stop": press('stop'), "pause": press('pause'), "resume": press('resume'),
            "next": (o) => move('next', c => c.next(o?.transition), false),
            "previous": (o) => move('previous', c => c.previous(o?.transition), false),
            "nextOrEntry": (o) => move('nextOrEntry', c => c.nextOrEntry(o?.transition), true),
            "previousOrLast": (o) => move('previousOrLast', c => c.previousOrLast(o?.transition), true),
            "goTo": (step, o) => move('goTo', c => c.goTo(flowStepKey(now().flow ?? '', step), o?.transition), steps(find()).includes(step)),
            "get": () => {
                const s = find();
                if (!s) return undefined;
                const key = s.controls?.get()[0];
                return key !== undefined ? flowStepOfKey(key)?.step : steps(s)[0];
            },
            "getAll": () => steps(find()),
        };
    };
    /** One flow's page handle — no name: the flow that plays when it is called. */
    return (name?: string): PxFlowHandle => {
        const flowNow = (): string | undefined => name ?? now().flow;
        const isPlaying = (): boolean => now().flow !== undefined && flowNow() === now().flow;
        const notPlaying = (call: string): void => diag.warn(PxDiagnosticKind.usage, PxDiagnosticCode.flowNotPlaying, call, flowNow() ?? '');
        const only = streamHandle(() => isPlaying() && now().streams.length === 1 ? now().streams[0] : undefined,
            call => isPlaying() ? diag.warn(PxDiagnosticKind.usage, PxDiagnosticCode.streamNotNamed, call, flowNow() ?? '') : notPlaying(call), () => stepNames(flowNow()));
        const press = (call: 'start' | 'play' | 'stop' | 'pause' | 'resume') => (): void => {
            if (isPlaying()) { for (const s of now().streams) if (s.hasClock) s.timeline[call](); }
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
            return streamHandle(() => now().flow === flow ? now().streams.find(s => s.name === wanted) : undefined, notPlaying, () => stepNames(flow, wanted));
        };
        return {
            ...only,
            "start": press('start'), "play": press('play'), "stop": press('stop'), "pause": press('pause'), "resume": press('resume'),
            // a step's name is unique in its flow: the stream that holds it goes there
            "goTo": (step, o) => {
                if (!isPlaying()) { notPlaying('goTo'); return; }
                const holder = streamNames().find(stream => stepNames(flowNow(), stream).includes(step));
                if (holder !== undefined) getStream(holder)?.goTo(step, o);
            },
            "getStream": getStream,
            "getStreams": streamNames,
        };
    };
}
