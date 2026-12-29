// @px-area control
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// ============================================================================
// A UNIT AT WORK (from the web player, 2026-12-28) — what every platform does with a stream of `planUnits`: its flow switch, who is
// told of its steps, and the wiring of its actions. The platform builds a step's playback (`bind`) and hears events (`PxActionHost`).
// ============================================================================

import type { PxAnimationPlayerCallbacks, PxAnimatorRuntimeConfig, PxConditionSources, PxDocument } from '../format/PxAnimatorTypes';
import { flowStepOfKey, getAnimatorConfig } from '../format/PxAnimatorConstants';
import { isConditionTrue } from '../variables/PxFormula';
import { reportTriggerProblems, stepsViewOf, wireMoves, wirePlayerActions, wireTriggers, type PxActionHost, type PxPlaySegmentRequest } from './PxActionWiring';
import type { PxDiagnostics } from './PxDiagnostics';
import type { PxFlowPlayback } from './PxFlowPlayback';
import { createFlowSwitch, type PxFlowStepInfo, type PxFlowStepPlayer, type PxFlowSwitch, type PxFlowSwitchOptions } from './PxFlowSwitch';
import { flowNameOfUnit } from './PxShowIn';
import { switchStepsOf, unitConfigOf, type PxUnit, type PxUnitPlan } from './PxUnits';

/** One unit at work: its switch, and what others hear of it. @internal */
export interface PxUnitAtWork<P extends PxFlowStepPlayer = PxFlowStepPlayer> {
    readonly unit: PxUnit;
    readonly flowSwitch: PxFlowSwitch<P>;
    /** Told after its flow moves — what an entry's `when.flowStep` reads (1.33). */
    onStepChange(listener: () => void): () => void;
    /** Told as its step reaches its natural end (the step's key) — before its ways on are read (1.49). */
    onStepFinished(listener: (flowStep: string) => void): () => void;
    /** Told as its step begins to play (the step's key, 1.50). */
    onStepStarted(listener: (flowStep: string) => void): () => void;
}

/** What a unit's switch is built from: the platform's playbacks, and who hears it. @internal */
export interface PxUnitSwitchOptions<P extends PxFlowStepPlayer = PxFlowStepPlayer>
    extends Pick<PxFlowSwitchOptions<P>, 'bind' | 'stepInfo' | 'bindWindow' | 'raf'> {
    readonly doc: PxDocument;
    readonly plan: PxUnitPlan;
    readonly unitIndex: number;
    /** The page's callbacks this unit tells. */
    readonly callbacks: Pick<PxAnimationPlayerCallbacks, 'onFlowStepChange' | 'onPlaybackFinish' | 'onPlaybackStop'> | undefined;
    readonly sources: PxConditionSources | undefined;
    /** Told when the flow moves, and when the steps on screen change — what `show` reads. */
    onShownChange(): void;
}

/** A set of listeners and its `subscribe`. */
function tellAll<A extends Array<unknown>>(): { readonly tell: (...args: A) => void; readonly on: (listener: (...args: A) => void) => () => void } {
    const listeners = new Set<(...args: A) => void>();
    return {
        tell: (...args) => { for (const listener of [...listeners]) listener(...args); },
        on: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    };
}

/** A step's playback length and speed, as its document's runtime view says — what a change is laid out by. @internal */
export function flowStepInfoOf(config: PxAnimatorRuntimeConfig | undefined): PxFlowStepInfo | undefined {
    if (!config) return undefined;
    const passMs = typeof config.duration === 'number' && config.duration > 0 ? config.duration : 0;
    const iterations = config.iterations === 'infinite' ? Infinity : typeof config.iterations === 'number' && config.iterations > 0 ? config.iterations : 1;
    const speed = typeof config.playbackSpeed === 'number' && config.playbackSpeed > 0 ? config.playbackSpeed : 1;
    return { totalMs: passMs * iterations, passMs, speed };
}

/** One unit's switch — every step's playback bound on demand; its actions are wired once over it ({@link wireUnits}). @internal */
export function createUnitSwitch<P extends PxFlowStepPlayer>(o: PxUnitSwitchOptions<P>): PxUnitAtWork<P> {
    const { doc, plan, sources, callbacks } = o;
    const unit = plan.units[o.unitIndex];
    const moved = tellAll<[]>();
    const finished = tellAll<[string]>();
    const started = tellAll<[string]>();
    const flowSwitch = createFlowSwitch<P>({
        flow: flowNameOfUnit(plan, unit),
        waits: unit.settings.delay !== undefined,
        steps: switchStepsOf(unit, plan, getAnimatorConfig(doc)?.flatActions ?? []),
        raf: o.raf,
        onChange: (flowStep, previous, flow) => {
            o.onShownChange();
            // the page hears a flow's steps by name — a timeline's own steps are no flow's
            const now = flowStepOfKey(flowStep), before = flowStepOfKey(previous);
            if (unit.flow !== undefined && now) callbacks?.onFlowStepChange?.(now.step, before?.step ?? previous, flow, unit.stream ?? '');
            moved.tell();
        },
        onPlayingChange: () => o.onShownChange(),
        onPlaybackFinish: () => callbacks?.onPlaybackFinish?.(),
        // the page hears a stop from the switch — a jump's blend plays a quiet window
        onPlaybackStop: () => callbacks?.onPlaybackStop?.(),
        // a branch at a step's end (2026-12-04): its `when.condition`, read off the variables as the step ends
        conditionHolds: condition => isConditionTrue(condition, name => sources?.read(name)),
        // …and again as a variable changes while the step rests at its end (2026-12-20)
        ...(sources ? { onConditionsChange: (listener: () => void) => sources.onChange(listener) } : {}),
        onStepFinished: finished.tell,
        onStepStarted: started.tell,
        bind: o.bind,
        ...(o.stepInfo ? { stepInfo: o.stepInfo } : {}),
        ...(o.bindWindow ? { bindWindow: o.bindWindow } : {}),
    });
    return { unit, flowSwitch, onStepChange: moved.on, onStepFinished: finished.on, onStepStarted: started.on };
}

/** What the units of a player are wired with. @internal */
export interface PxUnitWiringOptions<P extends PxFlowStepPlayer = PxFlowStepPlayer> {
    readonly doc: PxDocument;
    readonly plan: PxUnitPlan;
    /** The playbacks over the units (`flowPlaybacksOf`) — a flow's is one for all its streams (1.54). */
    readonly playbacks: ReadonlyArray<{ readonly playback: PxFlowPlayback; readonly units: ReadonlyArray<PxUnitAtWork<P>> }>;
    /** Where a unit's events are heard — none: nothing drawn to hear them on. */
    hostOf(unit: PxUnitAtWork<P>): PxActionHost | undefined;
    readonly report: PxDiagnostics;
    readonly sources: PxConditionSources | undefined;
    readonly playSegment: PxPlaySegmentRequest;
}

/** Wires the actions, once: the player's own entries first (2026-12-21), then each playback's — a flow's is one — and after it the
 *  connectors of its streams, so an event that pauses or stops the flow moves none of them (1.54). A step limit is read from every flow that plays, whoever hears the entry. Returns the undo. @internal */
export function wireUnits<P extends PxFlowStepPlayer>(units: ReadonlyArray<PxUnitAtWork<P>>, o: PxUnitWiringOptions<P>): () => void {
    // where every flow is — what a step limit reads, whoever hears the entry (2026-12-21); a step's moments — a FLOW's steps only
    // (2026-12-22: a timeline playing by itself has steps no entry names; any of its moments was heard as "any step's" until then)
    const flowUnits = units.filter(u => u.unit.flow !== undefined);
    const every = (of: ReadonlyArray<PxUnitAtWork<P>>, subscribe: (u: PxUnitAtWork<P>) => () => void): (() => void) => { const undo = of.map(subscribe); return () => undo.forEach(u => u()); };
    // a step's start is told once every unit listens (a `load` start fires as its unit is wired), and once every stream of its flow has
    // started — what it does to another stream stands
    const started = tellAll<[string]>();
    let wiring = true;
    const startedMeanwhile: Array<string> = [];
    const tellStarted = (): void => {
        if (wiring || o.playbacks.some(({ playback }) => playback.isStarting())) return;
        for (const flowStep of startedMeanwhile.splice(0)) started.tell(flowStep);
    };
    const undo = [every(flowUnits, u => u.onStepStarted(flowStep => { startedMeanwhile.push(flowStep); tellStarted(); }))];
    for (const { playback } of o.playbacks) undo.push(playback.onCarryOn(tellStarted));
    const steps = stepsViewOf(() => flowUnits.flatMap(u => u.flowSwitch.controls.get()),
        listener => every(units, u => u.onStepChange(listener)), listener => every(flowUnits, u => u.onStepFinished(listener)), started.on);

    const first = units.length ? o.hostOf(units[0]) : undefined;
    const config = getAnimatorConfig(o.doc);
    if (first && config) undo.push(wirePlayerActions(first, config, o.sources, steps, o.playSegment));
    // the scrolling, or a variable, moves the units no playback drives: no trigger is heard there
    for (const { playback, units: driven } of o.playbacks) {
        const host = driven.length ? o.hostOf(driven[0]) : undefined;
        if (!host) continue;
        // the playback actions name a flow, never a stream: those of its first stream are the flow's
        const own = getAnimatorConfig(unitConfigOf(o.doc, driven[0].unit, o.plan)) ?? {};
        reportTriggerProblems(own, o.report);
        undo.push(wireTriggers(host, playback.presser, own, { sources: o.sources, steps, whenFinished: playback.whenFinished, ear: playback }));
        for (const u of driven) {
            if (u.unit.flow === undefined) continue;
            undo.push(wireMoves(host, u.flowSwitch, getAnimatorConfig(unitConfigOf(o.doc, u.unit, o.plan)) ?? {}, steps, o.sources, playback));
        }
    }
    wiring = false;
    tellStarted();
    return () => { for (const u of undo.splice(0)) u(); };
}
