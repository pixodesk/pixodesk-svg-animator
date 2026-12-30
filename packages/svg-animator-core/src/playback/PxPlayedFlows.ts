// @px-area control
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// ============================================================================
// A STEP THAT PLAYS A FLOW (1.56, `step.flow`) — a slide show's slide, a screen of an app. Its own timeline holds still; the streams of the
// flow it plays are units of the same plan (`PxUnit.within`) and follow it here:
//
// | the step | the flow it plays |
// |---|---|
// | starts — the flow of the step starts there (its `delay` waited first), or a change's hand-over into it begins; again, when it plays again | every stream leaves its Entry, together |
// | plays | plays; its connectors hear |
// | is being left, a change's window still on | plays on (held still by a `frozen` step); its connectors hear nothing any more |
// | is gone, or its flow stopped | every stream is back at its Entry, nothing of it shows |
// | is paused, off screen, at another speed | so is it — the one playback is the outer flow's (`PxFlowPlayback`) |
// | | once every stream has finished, the step has: its ways on are read. An endless stream, one that waits at Entry: never |
//
// | accepted limit | why |
// |---|---|
// | a change into or out of the step does not mix the values the played flow moves — they switch as the window starts, or ends | its streams are playbacks of their own, not one picture of the window; an element shown in steps still fades |
// | a flow with nothing that plays here (React Native plays one stream) finishes at once | the outer flow goes on |
// ============================================================================

import { PxPlaybackState } from '../format/PxAnimatorConstants';
import type { PxFlowPlayback } from './PxFlowPlayback';
import type { PxUnitPlan } from './PxUnits';
import { PxStreamPresence, type PxUnitAtWork } from './PxUnitSwitch';

/** The units at work that play within a step of `unit` — not those within them. */
function streamsWithin<U extends PxUnitAtWork>(unit: U, units: ReadonlyArray<U>, plan: PxUnitPlan): Array<U> {
    return units.filter(x => x.unit.within !== undefined && plan.units[x.unit.within.unit] === unit.unit);
}

/** The units that play within the steps of `own`, at any depth. @internal */
export function streamsPlayedBy<U extends PxUnitAtWork>(own: ReadonlyArray<U>, units: ReadonlyArray<U>, plan: PxUnitPlan): Array<U> {
    const out: Array<U> = [];
    for (let level = [...own]; level.length;) {
        level = level.flatMap(u => streamsWithin(u, units, plan)).filter(u => !out.includes(u));
        out.push(...level);
    }
    return out;
}

// @px-importance important
/** Makes the flows that the steps of `outer` play follow them — see the top of the file. @internal */
export function followPlayedFlows<U extends PxUnitAtWork>(outer: U, units: ReadonlyArray<U>, plan: PxUnitPlan, playback: PxFlowPlayback): void {
    const flowOfStep = new Map(outer.unit.steps.flatMap(s => s.step.plays !== undefined ? [[s.id, s.step.plays] as const] : []));
    if (!flowOfStep.size) return;
    const inner = streamsWithin(outer, units, plan);
    const streamsOf = (flowStep: string): Array<U> => inner.filter(x => x.unit.flow === flowOfStep.get(flowStep));

    /** Every stream back at its Entry, at once — nothing of it shows, the page hears nothing. */
    const sleep = (streams: ReadonlyArray<U>): void => {
        for (const s of streams) {
            if (s.presence() === PxStreamPresence.asleep) continue;
            s.setPresence(PxStreamPresence.asleep);
            s.flowSwitch.toEntry(false);
        }
    };
    const hasFinished = (s: U): boolean => s.flowSwitch.executor.state() === PxPlaybackState.finished && !(s.flowSwitch.executor.hasPendingMove?.() ?? false);
    const endWithThem = (flowStep: string): void => {
        if (outer.presence() !== PxStreamPresence.asleep && outer.flowSwitch.playing().includes(flowStep) && streamsOf(flowStep).every(hasFinished)) outer.flowSwitch.finishStep();
    };
    /** Nothing of it plays here: the step has finished — on the next frame, as any end. */
    const checkEnd = (flowStep: string): void => { if (streamsOf(flowStep).length) endWithThem(flowStep); else outer.raf(() => endWithThem(flowStep)); };
    const start = (flowStep: string): void => {
        const streams = streamsOf(flowStep);
        playback.startTogether(() => {
            for (const s of streams) s.setPresence(PxStreamPresence.awake);
            for (const s of streams) s.flowSwitch.toEntry(true);
        });
        if (!streams.length) checkEnd(flowStep);
    };

    outer.onPlayedFlowStarts(flowStep => { if (flowOfStep.has(flowStep)) start(flowStep); });
    // the step stands alone: what the others played lets go before it is drawn
    outer.onStepAlone(flowStep => sleep(inner.filter(s => s.unit.flow !== flowOfStep.get(flowStep))));
    const follow = (): void => {
        const { flowSwitch } = outer;
        const isOff = outer.presence() === PxStreamPresence.asleep || flowSwitch.executor.state() === PxPlaybackState.off;
        if (isOff) { sleep(inner); return; }
        const shown = flowSwitch.playing(), still = flowSwitch.still(), at = flowSwitch.controls.get()[0];
        // a change between two steps that play one flow: the flow is the step's that is gone to
        const steps = shown.filter(step => flowOfStep.has(step) && (step === at || flowOfStep.get(step) !== flowOfStep.get(at)));
        for (const flowStep of steps) {
            const streams = streamsOf(flowStep);
            // a step a component holds plays without a start
            if (at === flowStep && streams.some(s => s.presence() === PxStreamPresence.asleep) && flowSwitch.isHeld()) { start(flowStep); continue; }
            for (const s of streams) {
                if (s.presence() === PxStreamPresence.asleep) continue;
                s.setPresence(at === flowStep ? PxStreamPresence.awake : PxStreamPresence.leaving);
                if (playback.presser.state() === PxPlaybackState.paused) continue;
                if (still.includes(flowStep)) s.flowSwitch.executor.pausePlayback(); else s.flowSwitch.executor.resumePlayback();
            }
        }
    };
    outer.onShownChange(follow);
    for (const s of inner) s.onRested(() => { for (const flowStep of outer.flowSwitch.playing()) if (s.unit.flow === flowOfStep.get(flowStep)) endWithThem(flowStep); });
    // it finished as the flow was paused: read as it carries on
    playback.onCarryOn(() => { if (outer.presence() !== PxStreamPresence.asleep) for (const flowStep of outer.flowSwitch.playing()) if (flowOfStep.has(flowStep)) checkEnd(flowStep); });
}
