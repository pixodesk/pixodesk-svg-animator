// @px-area pipeline
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// ============================================================================
// THE PLAN (2026-11-22; units 2026-11-20; 1.54 — streams) — a file
// as a player plays it. ONE UNIT per stream of the flow that plays, or per timeline that plays by itself — they play side by side;
// within a unit one STEP is current, and a step plays with the ordinary playback, on its own timeline (kf
// app/docs/app-design/timelines-and-states.plan.md, P-1: no timelines glued together, no clock of our own).
//
// | piece | what it does |
// |---|---|
// | `planUnits` | the units; `undefined` when the file is its default timeline alone with no segment (today's one-timeline path) |
// | `stepDocumentOf` | one step's document: its timeline only (its part, its own settings; a finish that blends holds — the switch blends it), its tracks promoted to the plain keyframes — on the nodes and in the shared animations (`definitions.animations`, the pre-rendered path) — and only the attributes its unit owns |
// | `unitConfigOf` | what a unit's triggers are wired from: its actions, its steps, its flow's settings |
// | `isOneTimelineFlow` | whether a unit is its flow's one step — then `whenStopped` says how a stop looks |
// | `attributeOwnersOf` | which unit moves each attribute (the clash rule) |
//
// ENTRY (1.55): a stream some move leads out of (`when.entry`) has a step of its own for it, the LAST — it holds still, showing the picture
// as drawn, or — its flow's `whenIdle` is `firstFrame` — the first frame of the step it goes to: the one `initialStep` names, else (every
// way out has a condition or a trigger) the first the file's `actions` list.
//
// THE ELEMENT'S OWN VALUE of a pre-rendered file (`sharesOf`): the page may be drawn as its Entry shows it, so what an attribute is on a
// timeline that does not move it is the `value` its animation says beside the tracks — a step's document holds it. Accepted limit: a page
// that sets `whenIdle: 'static'` on such a file sees the picture as it is drawn, that first frame, while nothing plays.
//
// A STEP THAT PLAYS A FLOW (1.56) holds still too; that flow's streams are units `within` its unit, asleep until the step plays
// (`PxPlayedFlows`). Two units that never play at one time (`areNeverTogether`) may move one attribute, and use one timeline.
//
// What plays (1.35; 1.54 — one flow) — a play request says exactly what; whatever played before stops:
// | the request | plays |
// |---|---|
// | the file (the page says nothing) | the flow its `playByDefault` names, else its first with a step (`playedFlowOf`) — each of its streams a unit; a file that writes no flow: its first timeline, by itself |
// | the page's `flow` / `timelines`, `playFlow` / `playTimelines` | what they name |
//
// A STREAM THAT IS A TIMELINE (1.58, `{ "timeline": … }`) — one the scrolling or a variable moves — plays as a timeline by itself, with its
// flow (`inFlow`): no step of the file, nothing of the flow's playback or connectors reaches it. One a clock moves is not read there, nor is
// any in a flow that a step plays. Accepted limit: a step on such a timeline (the spelling until 1.58) plays as it did, whole and alone in its stream.
//
// A timeline that plays by itself is a unit of its OWN steps: the whole of it (first), then one per segment — so the
// page can play a segment (`playSegment`) on it. They are no flow's steps: nothing outside names them. It waits, stops and is
// gated as the flow that plays it says (`settingsForTimeline`).
//
// ONE stream with one step on the whole of the file's one timeline is that timeline alone (`undefined`, the one-timeline
// path) — unless something of the file needs the step (`needsItsStep`).
//
// The checks — the first wins: a step on a timeline the file lacks is not read; a step on a part of a scroll timeline is
// not read; a timeline that steps of two streams use stays with the first stream; an attribute that two playing
// units move stays with the first (a node's transform parts count as one attribute). `timelineIssues` reports them.
//
// The actions — what goes where (`routeActions`, by `actionOwnerOf`; 2026-12-21 — every action has an owner):
// | an action | goes to |
// |---|---|
// | `flow.start` … naming nothing | what plays — every unit a clock drives; the units of a flow answer as ONE playback (`PxFlowPlayback`) |
// | `flow.start` … naming a `flow` | that flow's one playback |
// | `flow.goTo` | the stream that holds the step |
// | `flow.next` · `flow.previous` · `…OrEntry` · `…OrLast` | the `stream` it names, or its flow's only one — a flow that does not play hears none |
// | `variable.set` · `timeline.playSegment` | the PLAYER — one handler for the whole picture, wired before the units (2026-12-21: given to the first unit until then, an entry at a later flow's step was never heard, and a scroll timeline first wired nothing) |
// | none of them (`unheard`) | with its reason — a flow or a timeline that does not play, a step limit it cannot hold |
//
// An action's step limit (`when.flowStep`, its `from`) is read from EVERY flow that plays, whoever hears it (2026-12-21).
// ============================================================================

import { isCompiledAnimation, PxEffectsSchema, PxJumpTransitionSchema, PxNodeBaseSchema, type PxJumpTransition, type PxActionObject, type PxFlatAction, type PxFlatCondition, type PxAnimationDefinition, type PxCompiledAnimation, type PxDefinitions, type PxDocument, type PxFlowStepView, type PxNode } from '../format/PxAnimatorTypes';
import { PX_DEFAULT_TIMELINE, PxActionOwner, PxFlowAction, PxPlaybackDirection, actionEntryOf, actionOwnerOf, actionTargetOf, trackKeyframesOf, conditionEntryOf, flowStepViewsOf, isFlowAction, isTimelineStream, lonePlayedTimelineOf, materialKey, ownFlowOf, playedFlowOf, flowSettingsOf, streamsOfFlow, writesFlow, PxStepEvent, PxStopPlaybackBehavior, PxTimelineAction, PxWhenFinished, PxWhenIdle, flowEntryKey, flowEntryKeyOfRef, isFlowPlayedAround, flowStepIndexAfter, flowStepMoveOf, getAnimatorConfig, resolveTimelineEngine } from '../format/PxAnimatorConstants';
import { atEndActionsOf } from './PxFlows';
import { showInTargetsOf } from './PxShowIn';
import type { PxFlowStepEnd, PxFlowSwitchStep } from './PxFlowSwitch';
import { timelinesOf, timelineWindowsOf, type PxTimelineInfo } from './PxTimelineWindows';
import { animatorOf } from '../format/PxDocStage';
import { schemaKeys } from '../schema/PxSchema';
import { timelineTrackOf } from '../animation/PxRuntimeChannel';
import { compileAnimationDefinition, compileStaticChannel, STEP_JUMP_MS, type PxCompileContext } from '../animation/PxDefinitions';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** What the page says plays (2026-11-22; a play request 1.35; one `flow` 1.54) — the `flow` and `timelines` options and props,
 *  `playFlow` / `playTimelines`. With none, the file says (see the top of the file); with any, exactly what they name. The public
 *  face is `PxRunListProps`. @internal */
export interface PxRunLists {
    /** The flow that plays, by name. */
    readonly flow?: string;
    /** The timelines that play, each whole and by itself, by name — `''` for the timeline with no name. */
    readonly timelines?: ReadonlyArray<string>;
}

/** True when the page named what runs. */
const hasRunLists = (run: PxRunLists | undefined): boolean => !!run && (run.flow !== undefined || run.timelines !== undefined);

/** One step as the player plays it: a flow's, or one of a timeline's own steps (the whole of it, a segment). @internal */
export interface PxPlannedStep {
    /** Its KEY (`flowStepKey`) — a timeline's own step: the timeline's `stepId`, or the segment's `materialKey`. */
    readonly id: string;
    /** Its timeline — an index into the plan's `timelines`. */
    readonly timeline: number;
    /** As written, its `segment` laid flat; for a timeline's own step `{ id }` (and its `timeline`). */
    readonly step: PxFlowStepView;
    /** Where its stream starts — the stream's `initialStep` names it. */
    readonly initial: boolean;
    /** One of a timeline's own steps — the whole timeline, or one of its segments (`step.segment`). */
    readonly implied: boolean;
    /** The stream's Entry (1.55) — no step of the file; it stands last. */
    readonly isEntry?: boolean;
    /** Entry, its flow's `whenIdle` being `firstFrame`: the step whose first frame it shows. */
    readonly firstFrameOf?: string;
}

/** Where a stream that a step plays (1.56) belongs. @internal */
export interface PxPlayedWithin {
    /** The unit of the step — an index into the plan's `units`. */
    readonly unit: number;
    /** The steps of that unit that play it, by key. */
    readonly steps: ReadonlyArray<string>;
}

/** One unit: a stream of the flow that plays, or a timeline that plays by itself. @internal */
export interface PxUnit {
    /** The flow's name; absent: a timeline that plays by itself. */
    readonly flow?: string;
    /** The stream's name — with `flow`. */
    readonly stream?: string;
    /** A timeline that is a stream of a flow by itself (1.58): that flow — then no `flow` and no `stream`, its steps are none of the file's. */
    readonly inFlow?: string;
    /** When it plays and what shows while it does not — its flow's settings (`PX_FLOW_SETTING_KEYS`). */
    readonly settings: Readonly<Record<string, unknown>>;
    /** Its steps, in order — one is current at a time. */
    readonly steps: ReadonlyArray<PxPlannedStep>;
    /** The timelines its steps are on, each once, in step order. */
    readonly timelines: ReadonlyArray<number>;
    /** Every step is the whole of a scroll timeline: the scrolling moves it, no trigger is heard. */
    readonly scroll: boolean;
    /** A timeline its `currentTime` moves (1.53): no clock, no trigger is heard. */
    readonly driven: boolean;
    /** A stream of a flow that a step plays (1.56) — it plays only with that step; none: with the file, or the page's request. */
    readonly within?: PxPlayedWithin;
}

/** The units of a document, every timeline of it, and what the plan left out. @internal */
export interface PxUnitPlan {
    readonly units: ReadonlyArray<PxUnit>;
    readonly timelines: ReadonlyArray<PxTimelineInfo>;
    /** Steps of a later stream on a timeline an earlier one uses — not read: the first stream keeps the timeline. `inFlow`: no step, a
     *  timeline that is a stream of that flow by itself (1.58). */
    readonly droppedSteps: ReadonlyArray<{ readonly timeline: number; readonly flowStep: string; readonly inFlow?: string }>;
}

/** How long a step that holds still lasts when nothing ends it, ms (11 days) — a browser's own timers hold no more than 2³¹. */
const HOLD_MS = 1e9;

/** The timeline a step that holds still is on — Entry, a step that plays a flow. No name of the file reaches it, nothing rides it; its
 *  clock is the engine the file's first timeline asks for. */
function holdTimelineOf(timelines: ReadonlyArray<PxTimelineInfo>): PxTimelineInfo {
    const index = timelines.length;
    const { engine } = timelines[0].timeline;
    const name = '\n\nhold';
    return { index, id: name, name, stepId: name, isDefault: false, timeline: { outTime: HOLD_MS, ...(engine !== undefined ? { engine } : {}) }, scroll: false, driven: false, windowStart: 0, windowEnd: HOLD_MS };
}

/** Whether `a` and `b` never play at one time (1.56): one plays inside a step of the other — which holds still there — or each inside another
 *  step of one stream. `within`: the stream and its steps something plays in. */
function areNeverTogether<T>(a: T, b: T, within: (of: T) => { readonly of: T; readonly steps: ReadonlyArray<string> } | undefined): boolean {
    const placesOf = (of: T): Map<T, ReadonlyArray<string>> => {
        const out = new Map<T, ReadonlyArray<string>>();
        for (let at = within(of); at && !out.has(at.of); at = within(at.of)) out.set(at.of, at.steps);
        return out;
    };
    const placesA = placesOf(a), placesB = placesOf(b);
    if (placesA.has(b) || placesB.has(a)) return true;
    for (const [stream, steps] of placesA) {
        const others = placesB.get(stream);
        if (others && !others.some(step => steps.includes(step))) return true;
    }
    return false;
}

/** The unit a player is read from — `timeline`'s reads, the playback events: the first that is not a timeline no clock moves, standing in its
 *  flow by itself (1.58); none — the first. @internal */
export function leadUnitOf(plan: PxUnitPlan): number {
    return Math.max(0, plan.units.findIndex(u => u.inFlow === undefined));
}

/** Whether two units of `plan` never play at one time, by index. @internal */
export function areUnitsNeverTogether(plan: PxUnitPlan, a: number, b: number): boolean {
    return areNeverTogether(a, b, i => { const w = plan.units[i]?.within; return w && { of: w.unit, steps: w.steps }; });
}

/** The index of the timeline a step or an action names — none (or an empty name): the one with no name (1.36: no `default`
 *  word); -1 when the file lacks it. */
function indexOfTimeline(timelines: ReadonlyArray<PxTimelineInfo>, ref: unknown): number {
    if (ref === undefined || ref === PX_DEFAULT_TIMELINE) return timelines.findIndex(t => t.isDefault);
    return timelines.findIndex(t => t.id === ref);
}

/** A timeline's own steps (1.35): the whole of it, then one per segment (a time timeline only) — what a timeline that plays
 *  by itself is made of. */
function ownStepsOf(t: PxTimelineInfo): Array<PxPlannedStep> {
    const whole: PxPlannedStep = { id: t.stepId, timeline: t.index, step: { id: t.stepId, name: t.stepId, flow: '', stream: '', ...(t.isDefault ? {} : { timeline: t.id }) }, implied: true, initial: true };
    if (t.scroll || t.driven) return [whole];
    const out: Array<PxPlannedStep> = [whole];
    const seen = new Set<string>();
    for (const seg of Array.isArray(t.timeline.segments) ? t.timeline.segments : []) {
        if (!isRecord(seg) || typeof seg.name !== 'string' || typeof seg.inTime !== 'number' || typeof seg.outTime !== 'number' || seen.has(seg.name)) continue;
        seen.add(seg.name);
        const id = materialKey(t.name, seg.name);
        const view: PxFlowStepView = { id, name: seg.name, flow: '', stream: '', segment: seg.name, inTime: seg.inTime, outTime: seg.outTime, ...(t.isDefault ? {} : { timeline: t.id }) };
        if (typeof seg.iterations === 'number' || seg.iterations === 'infinite') view.iterations = seg.iterations;
        if (isDirection(seg.iterationDirection)) view.iterationDirection = seg.iterationDirection;
        out.push({ id, timeline: t.index, step: view, implied: true, initial: false });
    }
    return out;
}

const isDirection = (v: unknown): v is PxPlaybackDirection =>
    v === PxPlaybackDirection.normal || v === PxPlaybackDirection.reverse || v === PxPlaybackDirection.alternate || v === PxPlaybackDirection.alternateReverse;

/** A step on A POINT (1.46): a segment with `inTime` = `outTime` — it holds that frame and is left by an event only. @internal */
export function isPointStep(step: PxFlowStepView | undefined): boolean {
    return step?.segment !== undefined && typeof step.inTime === 'number' && typeof step.outTime === 'number' && step.outTime <= step.inTime;
}

/** A step is a PART of its timeline when it says where it begins or ends. */
const isPartOfTimeline = (step: PxFlowStepView): boolean => step.inTime !== undefined || step.outTime !== undefined;

/** A unit of a stream (or of a timeline that plays by itself) over `steps`. */
function unitOf(of: { readonly flow?: string; readonly stream?: string; readonly inFlow?: string; readonly settings: Readonly<Record<string, unknown>> }, steps: ReadonlyArray<PxPlannedStep>, timelines: ReadonlyArray<PxTimelineInfo>): PxUnit {
    const used: Array<number> = [];
    for (const s of steps) if (!used.includes(s.timeline)) used.push(s.timeline);
    const own = steps.map(s => s.timeline);
    return { ...of, steps, timelines: used, scroll: own.length > 0 && own.every(i => timelines[i].scroll),
        driven: own.length > 0 && own.every(i => timelines[i].driven) };
}

/** The settings a timeline played by itself goes by (1.54): those of the flow with a step on it — the playing one before the
 *  others — else none. */
function settingsForTimeline(timeline: PxTimelineInfo, animator: unknown, views: ReadonlyArray<PxFlowStepView>, timelines: ReadonlyArray<PxTimelineInfo>): Record<string, unknown> {
    const plays = playedFlowOf(animator);
    const on = views.filter(v => indexOfTimeline(timelines, v.timeline) === timeline.index);
    const view = on.find(v => v.flow === plays) ?? on[0];
    return view ? flowSettingsOf(flowOf(animator, view.flow)) : {};
}

/** A flow of the file, as written. */
function flowOf(animator: unknown, flow: string): Record<string, unknown> | undefined {
    const written: unknown = isRecord(animator) && Array.isArray(animator.flows) ? animator.flows.find(f => isRecord(f) && f.name === flow) : undefined;
    return isRecord(written) ? written : undefined;
}

/** Whether `unit` is ALL its flow's playback drives — one stream with one step, beside which only timelines no clock moves may be (1.58) — or a
 *  timeline by itself (1.54): then a stop looks as `whenStopped` says. A flow of more goes back to its first steps at once. @internal */
export function isOneTimelineFlow(plan: PxUnitPlan, unit: PxUnit): boolean {
    return unit.flow === undefined || (unit.steps.length === 1 && unit.steps[0].step.plays === undefined && plan.units.every(u => u === unit || u.flow !== unit.flow));
}

/** Whether something of the file needs the one step of its one stream — an entry that moves a flow, plays a segment, is limited to a
 *  step or set off by one, names another flow; an element shown in a step. Then it is no timeline alone. */
function needsItsStep(doc: PxDocument, animator: unknown, flow: string): boolean {
    for (const entry of isRecord(animator) && Array.isArray(animator.actions) ? animator.actions : []) {
        if (!isRecord(entry) || typeof entry.name !== 'string') continue;
        if (isFlowAction(entry.name) || entry.name === PxTimelineAction.playSegment) return true;
        const args = isRecord(entry.with) ? entry.with : {};
        if (args.flow !== undefined && args.flow !== flow) return true;
        if (isRecord(entry.when) && (entry.when.flowStep !== undefined || entry.when.entry !== undefined)) return true;
        if (Array.isArray(entry.triggers) && entry.triggers.some(t => isRecord(t) && (t.event === PxStepEvent.started || t.event === PxStepEvent.finished))) return true;
    }
    return showInTargetsOf(doc).length > 0;
}

// @px-importance important
/**
 * The units of `doc` — `undefined` when the file is its default timeline alone, with no segment, no flow and no list
 * from the page (the one-timeline path: the document plays as it is). See the top of the file. @internal
 */
export function planUnits(doc: PxDocument, run?: PxRunLists): PxUnitPlan | undefined {
    const timelines = timelinesOf(doc);
    if (timelines.length === 0) return undefined;
    const animator = animatorOf(doc);
    const rawFlows = isRecord(animator) && Array.isArray(animator.flows) ? animator.flows : [];
    // the steps as the engines read them (1.35): their material resolved, `initial` from their flow's `initialStep`
    const views = isRecord(animator) ? flowStepViewsOf(rawFlows, Array.isArray(animator.timelines) ? animator.timelines : []) : [];

    // the flows' steps — a timeline the file lacks, or a part of a scroll timeline: not read
    const written: Array<PxPlannedStep & { flow: string; stream: string }> = [];
    const hold = holdTimelineOf(timelines);
    for (const step of views) {
        if (step.plays !== undefined) {
            if (isFlowPlayedAround(rawFlows, step.plays, step.flow)) continue;
            written.push({ id: step.id, timeline: hold.index, step, implied: false, initial: step.initial === true, flow: step.flow, stream: step.stream });
            continue;
        }
        const at = indexOfTimeline(timelines, step.timeline);
        if (at < 0 || (timelines[at].scroll && isPartOfTimeline(step))) continue;
        // a timeline its `currentTime` moves (1.53): only the whole of it, as its stream's one step (1.54) — nothing starts or ends it
        if (timelines[at].driven && (step.segment !== undefined || views.some(v => v !== step && v.flow === step.flow && v.stream === step.stream))) continue;
        written.push({ id: step.id, timeline: at, step, implied: false, initial: step.initial === true, flow: step.flow, stream: step.stream });
    }

    // what plays, in order
    const running: Array<PxRunning> = [];
    const addTimeline = (t: PxTimelineInfo): void => {
        if (!running.some(u => u.flow === undefined && u.steps[0]?.timeline === t.index)) running.push({ steps: ownStepsOf(t) });
    };
    // a flow: each of its streams that has steps, or is a timeline no clock moves (1.58), side by side, in the file's order
    const addFlow = (flow: string, within?: PxRunning['within']): void => {
        const streams: Array<unknown> = rawFlows.flatMap(f => isRecord(f) && f.name === flow && Array.isArray(f.streams) ? f.streams : []);
        for (const stream of streams) {
            if (isTimelineStream(stream)) {
                const at = indexOfTimeline(timelines, stream.timeline);
                const t = at < 0 || within ? undefined : timelines[at];
                if (t && (t.scroll || t.driven)) running.push({ inFlow: flow, steps: ownStepsOf(t) });
                continue;
            }
            const name = isRecord(stream) ? stream.name : undefined;
            const steps = written.filter(s => s.flow === flow && s.stream === name);
            if (!steps.length || running.some(u => u.flow === flow && u.stream === steps[0].stream)) continue;
            // a flow a step plays: the scrolling and the variables start and stop with nobody's step
            if (within && steps.some(s => timelines[s.timeline]?.scroll || timelines[s.timeline]?.driven)) continue;
            running.push({ flow, stream: steps[0].stream, steps, ...(within ? { within } : {}) });
        }
    };
    // names only (1.36) — the one with no name is the player's own request (`getTimeline().start()`), or the file's choice
    const addTimelineNamed = (name: string): void => { const t = timelines.find(x => x.name === name); if (t) addTimeline(t); };
    if (hasRunLists(run)) {
        if (run?.flow !== undefined) addFlow(run.flow);
        for (const name of run?.timelines ?? []) addTimelineNamed(name);
    } else if (writesFlow(animator)) {
        const flow = playedFlowOf(animator);
        if (flow !== undefined) addFlow(flow);
    } else {
        const at = indexOfTimeline(timelines, lonePlayedTimelineOf(animator));
        if (at >= 0) addTimeline(timelines[at]);
    }

    // no flow written: a timeline its `currentTime` moves (1.53) always runs — whatever else plays
    if (!writesFlow(animator)) for (const t of timelines) if (t.driven) addTimeline(t);

    // the flows their steps play (1.56), and those the steps of these play — the step is not read when that flow has no steps, or is
    // played by another stream already
    for (const u of running) {
        u.steps = u.steps.filter(({ id, step }) => {
            const flow = step.plays;
            if (flow === undefined) return true;
            if (!written.some(s => s.flow === flow)) return false;
            const known = running.find(r => r.flow === flow);
            if (!known) { addFlow(flow, { of: u, steps: [id] }); return true; }
            if (known.within?.of !== u) return false;
            if (!known.within.steps.includes(id)) known.within.steps.push(id);
            return true;
        });
    }

    // a timeline is the first stream's: a later one's steps on it are not read
    // — unless the two never play at one time (1.56)
    const owners = new Map<number, Array<PxRunning>>();
    const dropped: Array<{ timeline: number; flowStep: string; inFlow?: string }> = [];
    const units: Array<PxUnit> = [];
    const unitIndexes = new Map<PxRunning, number>();
    const known: ReadonlyArray<PxTimelineInfo> = [...timelines, hold];
    const mayUse = (u: PxRunning, timeline: number): boolean => {
        if (timeline === hold.index) return true;
        const others = owners.get(timeline) ?? [];
        if (!others.every(o => o === u || areNeverTogether(o, u, r => r.within))) return false;
        if (!others.includes(u)) owners.set(timeline, [...others, u]);
        return true;
    };
    for (const u of running) {
        const kept = u.steps.filter((s, i) => {
            // a timeline by itself that a stream before it already plays: that stream keeps it — its segments with it
            if (u.flow === undefined ? i > 0 || mayUse(u, s.timeline) : mayUse(u, s.timeline)) return true;
            dropped.push({ timeline: s.timeline, flowStep: s.id, ...(u.inFlow !== undefined ? { inFlow: u.inFlow } : {}) });
            return false;
        });
        // the step it plays in is gone: so is it
        const parent = u.within && unitIndexes.get(u.within.of);
        if (!kept.length || (u.flow === undefined && kept.length < u.steps.length) || (u.within && parent === undefined)) continue;
        unitIndexes.set(u, units.length);
        const unit = u.flow !== undefined && u.stream !== undefined
            // the flow that plays it starts and stops it: its own settings are not read (1.56)
            ? unitOf({ flow: u.flow, stream: u.stream, settings: u.within ? {} : flowSettingsOf(flowOf(animator, u.flow)) }, kept, known)
            : u.inFlow !== undefined ? unitOf({ inFlow: u.inFlow, settings: flowSettingsOf(flowOf(animator, u.inFlow)) }, kept, known)
                : unitOf({ settings: settingsForTimeline(timelines[kept[0].timeline], animator, views, timelines) }, kept, known);
        units.push({ ...withEntryStep(unit, doc, known, hold), ...(u.within && parent !== undefined ? { within: { unit: parent, steps: u.within.steps } } : {}) });
    }

    const isHoldUsed = units.some(u => u.timelines.includes(hold.index));
    const only = units.length === 1 && !isHoldUsed ? units[0] : undefined;
    // the one timeline alone plays as a single playback — unless a jump blends: that needs the switch's window; a NAMED
    // only timeline (1.40) plays through its unit, where `getTimeline(name)` finds it
    if (!hasRunLists(run) && only && only.steps.length === 1 && only.steps[0].step.segment === undefined && timelines[only.steps[0].timeline].isDefault
        && !timelines[only.steps[0].timeline].driven
        && timelines[only.steps[0].timeline].id === undefined && timelines.length === 1 && !hasJumpTransition(timelines)
        && (only.flow === undefined || only.stream === undefined || (rawFlows.length === 1 && views.length === 1 && !needsItsStep(doc, animator, only.flow)))) return undefined;
    return { units, timelines: isHoldUsed ? known : timelines, droppedSteps: dropped };
}

/** What plays, while the plan is made. */
interface PxRunning {
    readonly flow?: string;
    readonly stream?: string;
    /** The flow a timeline is a stream of by itself (1.58). */
    readonly inFlow?: string;
    steps: Array<PxPlannedStep>;
    /** The stream whose steps play it (1.56). */
    readonly within?: { readonly of: PxRunning; readonly steps: Array<string> };
}

/** A move leads out of the Entry with this key — an entry of `actions` with a trigger, or one that waits for its condition. */
function hasWayOut(doc: PxDocument, key: string): boolean {
    const config = getAnimatorConfig(doc);
    return [...config?.flatActions ?? [], ...config?.flatConditions ?? []].some(a => isFlowAction(a.name) && a.from === key);
}

/** The step a stream goes to from its Entry — the plain way (`initialStep`), else the first that `actions` lists. */
function firstStepFromEntry(unit: PxUnit, doc: PxDocument, entryKey: string): PxPlannedStep | undefined {
    const plain = unit.steps.find(s => s.initial);
    if (plain) return plain;
    const config = getAnimatorConfig(doc);
    // the entries as they are listed: the flat forms part the ones with a trigger from the ones with a condition
    for (const way of Array.isArray(config?.actions) ? config.actions : []) {
        if (!isRecord(way) || !isFlowAction(way.name) || flowEntryKeyOfRef(way.when?.entry, config?.flows) !== entryKey) continue;
        const to = unit.steps.find(s => s.id === actionTargetOf(way).flowStep);
        if (to) return to;
    }
    return undefined;
}

/** `unit` with its stream's Entry as its last step (1.55) — when something leads out of it; a stream the scrolling or a variable moves has
 *  none. */
function withEntryStep(unit: PxUnit, doc: PxDocument, timelines: ReadonlyArray<PxTimelineInfo>, hold: PxTimelineInfo): PxUnit {
    if (unit.flow === undefined || unit.stream === undefined || unit.scroll || unit.driven) return unit;
    const id = flowEntryKey(unit.flow, unit.stream);
    if (!hasWayOut(doc, id)) return unit;
    const view = { id, name: '', flow: unit.flow, stream: unit.stream };
    const first = unit.settings.whenIdle === PxWhenIdle.firstFrame ? firstStepFromEntry(unit, doc, id) : undefined;
    // one that plays a flow has no frame of its own: the picture as drawn
    const entry: PxPlannedStep = first && first.step.plays === undefined
        ? { id, timeline: first.timeline, step: firstFrameStepOf(first, timelines[first.timeline], view), implied: false, initial: false, isEntry: true, firstFrameOf: first.id }
        : { id, timeline: hold.index, step: view, implied: false, initial: false, isEntry: true };
    return { ...unit, steps: [...unit.steps, entry], timelines: unit.timelines.includes(entry.timeline) ? unit.timelines : [...unit.timelines, entry.timeline] };
}

/** The first frame `planned` shows — the last one when it plays backwards — held for ever. */
function firstFrameStepOf(planned: PxPlannedStep, t: PxTimelineInfo, view: PxFlowStepView): PxFlowStepView {
    const { step } = planned;
    const start = step.inTime ?? t.windowStart, end = step.outTime ?? t.windowEnd;
    const direction = stepDirectionOf(t.timeline, step);
    const isBackwards = direction === PxPlaybackDirection.reverse || direction === PxPlaybackDirection.alternateReverse;
    const at = isBackwards ? Math.max(start, end - HELD_FRAME_MS) : start;
    return { ...view, ...(step.timeline !== undefined ? { timeline: step.timeline } : {}), segment: step.segment ?? '', inTime: at, outTime: at, iterations: 'infinite' };
}

/** How many steps of the file a unit has — its Entry is none. */
const stepCountOf = (unit: PxUnit): number => unit.steps.filter(s => !s.isEntry).length;

/** Whether a jump of the file may blend — a timeline's `jumpTransition`. */
function hasJumpTransition(timelines: ReadonlyArray<PxTimelineInfo>): boolean {
    return timelines.some(t => isRecord(t.timeline.jumpTransition));
}

// ── the clash rule ─────────────────────────────────────────────────────────────────────────

/** A node's transform parts — one attribute while playing. */
const TRANSFORM_PARTS: ReadonlyArray<string> = ['transform', 'translate', 'rotate', 'scale', 'skew', 'transformOrigin'];

/** The attribute a node's `animate` key counts as: a transform part → `transform`. @internal */
export const attributeGroupOf = (key: string): string => TRANSFORM_PARTS.includes(key) ? 'transform' : key;

/** The timelines (indexes) an `animate` entry moves the attribute on — authored or compiled: its plain keyframes on the
 *  default timeline, each track on its own. */
function timelinesOfEntry(entry: unknown, timelines: ReadonlyArray<PxTimelineInfo>): Array<number> {
    if (!isRecord(entry)) return [];
    const out: Array<number> = [];
    const def = timelines.findIndex(t => t.isDefault);
    if (def >= 0 && Array.isArray(entry.keyframes) && entry.keyframes.length > 0) out.push(def);
    if (Array.isArray(entry.byTimeline)) {
        for (const track of entry.byTimeline) {
            // keyframes, or a local value (1.39) — both move the attribute there
            if (!isRecord(track) || typeof track.timeline !== 'string' || !trackKeyframesOf(track)) continue;
            const at = timelines.findIndex(t => t.id === track.timeline);
            if (at >= 0 && !out.includes(at)) out.push(at);
        }
    }
    return out;
}

/** Who moves one attribute: the units that do, in run order — the first owns it. @internal */
export interface PxAttributeClaim {
    /** The element of the tree — or, a pre-rendered file's binding (no tree), its element's id (`element`). */
    readonly node?: PxNode;
    readonly element?: string;
    readonly attribute: string;
    /** Indexes into the plan's `units`, in run order. */
    readonly units: ReadonlyArray<number>;
    /** Of those, the ones that do move it: the first, and each after it that never plays at one time with one before it (1.56). */
    readonly owners: ReadonlyArray<number>;
}

/** `effects.transformBy` — its parts are written apart, and play apart: each its own wrapper (2026-12-21). */
const EFFECTS_KEY = schemaKeys(PxNodeBaseSchema).effects;
const TRANSFORM_BY_KEY = schemaKeys(PxEffectsSchema).transformBy;

/** The units that move an `animate` entry or an animatable part, in run order — added to `units`. */
function addUnitsOf(entry: unknown, plan: PxUnitPlan, units: Array<number>): void {
    for (const t of timelinesOfEntry(entry, plan.timelines)) {
        plan.units.forEach((u, i) => { if (u.timelines.includes(t) && !units.includes(i)) units.push(i); });
    }
}

// @px-importance important
/** Every animated attribute of the tree (a node's transform parts in `animate` as one; its `effects.transformBy` parts each
 *  its own — they play apart, one wrapper each — named `transformBy.<part>`) with the units that move it. The first unit
 *  owns it; the others' keyframes for it are not played. A plain document has no `effects` left: its wrappers carry the
 *  parts' `animate`, so nothing is counted twice. @internal */
export function attributeOwnersOf(doc: PxDocument, plan: PxUnitPlan): Array<PxAttributeClaim> {
    const out: Array<PxAttributeClaim> = [];
    const claim = (of: Pick<PxAttributeClaim, 'node' | 'element' | 'attribute'>, movers: ReadonlyArray<number>): void => {
        const units = [...movers].sort((a, b) => a - b);
        const owners: Array<number> = [];
        for (const u of units) if (owners.every(o => areUnitsNeverTogether(plan, o, u))) owners.push(u);
        if (units.length) out.push({ ...of, units, owners });
    };
    const visit = (node: unknown): void => {
        if (!isRecord(node)) return;
        const effects = node[EFFECTS_KEY];
        const parts = isRecord(effects) ? effects[TRANSFORM_BY_KEY] : undefined;
        if (isRecord(parts)) {
            for (const [part, entry] of Object.entries(parts)) {
                const units: Array<number> = [];
                addUnitsOf(entry, plan, units);
                claim({ node: node as PxNode, attribute: TRANSFORM_BY_KEY + '.' + part }, units);
            }
        }
        if (isRecord(node.animate)) {
            const byGroup = new Map<string, Array<number>>();
            for (const [key, entry] of Object.entries(node.animate)) {
                const group = attributeGroupOf(key);
                const units = byGroup.get(group) ?? [];
                addUnitsOf(entry, plan, units);
                byGroup.set(group, units);
            }
            for (const [attribute, units] of byGroup) claim({ node: node as PxNode, attribute }, units);
        }
        if (Array.isArray(node.children)) node.children.forEach(visit);
    };
    visit(doc);
    // the shared animations a binding plays on an element (the pre-rendered path, F2) — by the element's id
    const animator = animatorOf(doc);
    const animations = isRecord(animator) && isRecord(animator.definitions) && isRecord(animator.definitions.animations) ? animator.definitions.animations : undefined;
    const bindings = isRecord(animator) && Array.isArray(animator.bindings) ? animator.bindings.filter(isRecord) : [];
    if (animations) for (const binding of bindings) {
        const element = typeof binding.element === 'string' ? binding.element.replace(/^#/, '') : '';
        if (!element || !Array.isArray(binding.animateWith)) continue;
        const byGroup = new Map<string, Array<number>>();
        for (const name of binding.animateWith) {
            const animation = typeof name === 'string' ? animations[name] : undefined;
            if (!isRecord(animation)) continue;
            for (const [key, entry] of Object.entries(animation)) {
                const group = attributeGroupOf(key);
                const units = byGroup.get(group) ?? [];
                for (const t of timelinesOfEntry(entry, plan.timelines)) {
                    plan.units.forEach((u, i) => { if (u.timelines.includes(t) && !units.includes(i)) units.push(i); });
                }
                byGroup.set(group, units);
            }
        }
        for (const [attribute, units] of byGroup) claim({ element, attribute }, units);
    }
    return out;
}

/** Whether unit `unit` may move `prop` of `node` (or, with no tree, of the element `element`) — no other unit before it
 *  does. */
function ownsOf(claims: ReadonlyArray<PxAttributeClaim>, unit: number): (node: PxNode | undefined, prop: string, element?: string) => boolean {
    const byNode = new Map<PxNode, Map<string, ReadonlyArray<number>>>();
    const byElement = new Map<string, Map<string, ReadonlyArray<number>>>();
    for (const c of claims) {
        if (c.node) byNode.set(c.node, (byNode.get(c.node) ?? new Map<string, ReadonlyArray<number>>()).set(c.attribute, c.owners));
        if (c.element !== undefined) byElement.set(c.element, (byElement.get(c.element) ?? new Map<string, ReadonlyArray<number>>()).set(c.attribute, c.owners));
    }
    return (node, prop, element) => {
        const group = attributeGroupOf(prop);
        const id = element ?? (typeof node?.id === 'string' ? node.id : undefined);
        const owners = (node ? byNode.get(node)?.get(group) : undefined) ?? (id !== undefined ? byElement.get(id)?.get(group) : undefined);
        return owners === undefined || owners.includes(unit);
    };
}

/** Whether unit `unit`, on its step `stepId`, is the one that shows an element's own value of `prop` where the step's timeline does not move
 *  it: the unit that moves it on another step — but not while a flow that step plays moves it; one nothing moves: the first unit. */
function sharesOf(claims: ReadonlyArray<PxAttributeClaim>, plan: PxUnitPlan, unit: number, stepId: string): (prop: string, element: string) => boolean {
    const isPlayedByStep = (other: number): boolean => {
        for (let within = plan.units[other].within; within; within = plan.units[within.unit].within) if (within.unit === unit) return within.steps.includes(stepId);
        return false;
    };
    return (prop, element) => {
        const claim = claims.find(c => c.element === element && c.attribute === attributeGroupOf(prop));
        return claim ? claim.owners.includes(unit) && !claim.owners.some(isPlayedByStep) : unit === 0;
    };
}

// ── what a unit hears ──────────────────────────────────────────────────────────────────────

/** Why no unit and not the player hears an entry (2026-12-21) — the plan does not play what it names. @internal */
export const PxUnheardReason = {
    /** A flow action whose flow does not play (or names none), or a go-to whose step its flow lacks. */
    flowNotPlaying:     'flowNotPlaying',
    /** A move that names no stream of a flow with several (1.54) — a flow has no steps of its own to go through. */
    streamNotNamed:     'streamNotNamed',
    /** A start, stop, pause or resume of a flow that a step plays (1.56) — the flow of that step has the playback. */
    playedByStep:       'playedByStep',
} as const;

export type PxUnheardReason = typeof PxUnheardReason[keyof typeof PxUnheardReason];

/** Where every entry goes (2026-12-21) — see the table at the top of the file. Every entry is somewhere: a unit (one or
 *  more), the player, or `unheard` with its reason. @internal */
export interface PxRoutedActions<R> {
    /** Each unit's, in the plan's order. */
    readonly byUnit: ReadonlyArray<ReadonlyArray<R>>;
    /** The player's own (`actionOwnerOf` → player): heard once, for the whole picture. */
    readonly player: ReadonlyArray<R>;
    readonly unheard: ReadonlyArray<{ readonly action: R; readonly reason: PxUnheardReason }>;
}

/** Where `actions` go in `plan` — by who owns each action (`actionOwnerOf`), see the table at the top of the file. A step limit
 *  (`from`) is read from EVERY stream by whoever hears it. @internal */
export function routeActions<R extends Pick<PxFlatAction, 'name' | 'flowStep' | 'flow' | 'stream' | 'from'>>(actions: ReadonlyArray<R>, plan: PxUnitPlan): PxRoutedActions<R> {
    const byUnit: Array<Array<R>> = plan.units.map(() => []);
    const player: Array<R> = [];
    const unheard: Array<{ readonly action: R; readonly reason: PxUnheardReason }> = [];
    /** The units `action` names: a flow's every stream, or the one stream. */
    const named = (action: R): Array<number> => plan.units.flatMap((u, i) => u.flow !== undefined
        && (action.flow === undefined || u.flow === action.flow) && (action.stream === undefined || u.stream === action.stream) ? [i] : []);
    for (const action of actions) {
        switch (actionOwnerOf(action.name)) {
            case PxActionOwner.player:
                player.push(action);
                break;
            case PxActionOwner.move: {
                const at = action.name === PxFlowAction.goTo
                    ? plan.units.findIndex(u => u.flow !== undefined && u.flow === action.flow && action.flowStep !== undefined && u.steps.some(s => s.id === action.flowStep))
                    : moverOf(action, named(action));
                if (at === undefined) unheard.push({ action, reason: PxUnheardReason.streamNotNamed });
                else if (at < 0) unheard.push({ action, reason: PxUnheardReason.flowNotPlaying });
                else byUnit[at].push(action);
                break;
            }
            case PxActionOwner.playback: {
                // naming nothing: every unit a clock drives — a timeline that plays by itself too
                const all = action.flow === undefined && action.stream === undefined ? plan.units.map((_, i) => i) : named(action);
                const to = all.filter(i => !plan.units[i].scroll && !plan.units[i].within);
                // a flow of timelines no clock moves alone (1.58): it plays, and there is nothing to start or stop
                if (!to.length && plan.units.some(u => u.inFlow !== undefined && (action.flow === undefined || u.inFlow === action.flow))) break;
                if (!to.length) unheard.push({ action, reason: all.some(i => plan.units[i].within) ? PxUnheardReason.playedByStep : PxUnheardReason.flowNotPlaying });
                for (const i of to) byUnit[i].push(action);
                break;
            }
        }
    }
    return { byUnit, player, unheard };
}

/** Which of `units` a next / previous moves: the one it names, or its flow's only one; -1 — its flow does not play; `undefined` —
 *  it names none of several. */
function moverOf(action: Pick<PxFlatAction, 'stream'>, units: ReadonlyArray<number>): number | undefined {
    if (!units.length) return -1;
    return units.length === 1 || action.stream !== undefined ? units[0] : undefined;
}

/** The moves of `actions` that move unit `index` — what goes on at its steps' ends (1.54: another stream's next is not its own). */
function movesOfUnit(index: number, plan: PxUnitPlan, actions: ReadonlyArray<PxFlatAction>): ReadonlyArray<PxFlatAction> {
    return routeActions(actions.filter(a => isFlowAction(a.name)), plan).byUnit[index] ?? [];
}

/** What a unit's triggers are wired from (2026-11-22): its actions, its steps, and its flow's settings — the gate, how it
 *  stops. A one-timeline document whose triggers wire the picture. @internal */
export function unitConfigOf(doc: PxDocument, unit: PxUnit, plan: PxUnitPlan): PxDocument {
    const config0 = getAnimatorConfig(doc);
    const index = plan.units.indexOf(unit);
    const actions = index < 0 ? [] : routeActions(config0?.flatActions ?? [], plan).byUnit[index];
    // the entries that act when their `when` becomes true (1.33) — split the same way
    const conditions = index < 0 ? [] : routeActions(config0?.flatConditions ?? [], plan).byUnit[index];
    // the steps, for the actions' go-tos (their keys are the plan's): the names alone are enough
    const config: Record<string, unknown> = { timelines: [{}],
        flows: ownFlowOf(unit.settings, { flow: unit.flow, stream: unit.stream, steps: unit.steps.filter(s => !s.isEntry).map(s => s.step.name) }) };
    if (actions.length || conditions.length) config.actions = [...actions.map(actionEntryOf), ...conditions.map(conditionEntryOf)];
    return { type: 'svg', animator: config } as PxDocument;
}

// ── a step's document ──────────────────────────────────────────────────────────────────────

/** A timeline record as a step's only timeline — its name, segments and mark go (nothing refers to them inside). */
function asOnlyTimeline(timeline: Record<string, unknown>): Record<string, unknown> {
    const { name: _name, segments: _segments, ...rest } = timeline;
    return rest;
}

/** A step of no length (`inTime` = `outTime`) holds the frame at its start — played as a part this long, ms. */
const HELD_FRAME_MS = 1;

const isPictureWord = (v: unknown): v is PxWhenFinished =>
    v === PxWhenFinished.hold || v === PxWhenFinished.jumpToStart || v === PxWhenFinished.animateToStart;

/** RULE 4 (2026-12-05): a step of a SEGMENT takes how its timeline plays (speed, when stopped, when finished, jump blend)
 *  but not how often — its repeats are its own, else once; a step of the whole timeline repeats as its timeline does.
 *  @internal */
export function stepIterationsOf(timeline: Readonly<Record<string, unknown>>, step: PxFlowStepView | undefined): unknown {
    if (step?.segment !== undefined) return step.iterations;
    return step?.iterations ?? timeline.iterations;
}

/** RULE 4: a step of a segment plays in its own direction, else forward; a step of the whole timeline — its timeline's.
 *  @internal */
export function stepDirectionOf(timeline: Readonly<Record<string, unknown>>, step: PxFlowStepView | undefined): unknown {
    if (step?.segment !== undefined) return step.iterationDirection;
    return step?.iterationDirection ?? timeline.iterationDirection;
}

/** A written step's timeline: its part, its timeline's speed and ends (an action at its end is the flow's, a finish that
 *  blends the switch's: the playback holds); its repeats and direction by rule 4 (`stepIterationsOf`, `stepDirectionOf`).
 */
function stepTimeline(timeline: Record<string, unknown>, step: PxFlowStepView, goesOn: boolean): Record<string, unknown> {
    const out = asOnlyTimeline(timeline);
    if (typeof step.inTime === 'number') out.inTime = step.inTime;
    if (typeof step.outTime === 'number') out.outTime = step.outTime;
    const iterations = stepIterationsOf(timeline, step);
    const direction = stepDirectionOf(timeline, step);
    delete out.iterations;
    delete out.iterationDirection;
    if (iterations !== undefined) out.iterations = iterations;
    if (direction !== undefined) out.iterationDirection = direction;
    const start = typeof out.inTime === 'number' ? out.inTime : 0;
    // a step of no length holds its first frame — once
    if (typeof out.outTime === 'number' && out.outTime <= start) { out.outTime = start + HELD_FRAME_MS; out.iterations = step.iterations ?? 1; }
    // it goes on at its end (a `finished` entry, 1.29): the flow's — the playback holds
    if (goesOn) out.whenFinished = PxWhenFinished.hold;
    return out;
}

/** The node tree with every compiled entry of every node's `animate` replaced by `project(entry, node, prop)` — an
 *  entry it drops is gone; a node left with none has no `animate`. Shares untouched subtrees. */
function projectTree(node: PxNode, project: (ch: PxCompiledAnimation, node: PxNode, prop: string) => PxCompiledAnimation | undefined): PxNode {
    let children: Array<PxNode> | undefined;
    if (Array.isArray(node.children)) {
        const mapped = node.children.map(child => projectTree(child, project));
        if (mapped.some((c, i) => c !== node.children?.[i])) children = mapped;
    }
    let animate: Record<string, PxCompiledAnimation> | undefined;
    let dropAnimate = false;
    if (isRecord(node.animate)) {
        animate = {};
        for (const [prop, entry] of Object.entries(node.animate)) {
            if (!isRecord(entry) || !isCompiledAnimation(entry as PxCompiledAnimation)) continue;
            const projected = project(entry as PxCompiledAnimation, node, prop);
            if (projected) animate[prop] = projected;
        }
        if (!Object.keys(animate).length) { animate = undefined; dropAnimate = true; }
    }
    if (!children && animate === undefined && !dropAnimate) return node;
    const out: PxNode = { ...node };
    if (children) out.children = children;
    if (animate) out.animate = animate;
    else if (dropAnimate) delete out.animate;
    return out;
}

/** Every node with an id, by its id. */
function nodesById(root: PxNode): Map<string, PxNode> {
    const out = new Map<string, PxNode>();
    const visit = (n: PxNode): void => {
        if (typeof n.id === 'string' && !out.has(n.id)) out.set(n.id, n);
        if (Array.isArray(n.children)) n.children.forEach(visit);
    };
    visit(root);
    return out;
}

/** The shared animations (`definitions.animations` — the pre-rendered path) with every compiled entry replaced by
 *  `project(entry, node, prop)`, `node` the element a binding plays it on, or none. An element with no node (a pre-rendered file) holds the
 *  entry's own `value` where `project` drops it and `shares` says so. `undefined` when there are none. */
function projectDefinitions(
    doc: PxDocument,
    animator: Record<string, unknown>,
    plan: PxUnitPlan,
    project: (ch: PxCompiledAnimation, node: PxNode | undefined, prop: string, element: string | undefined) => PxCompiledAnimation | undefined,
    shares: (prop: string, element: string) => boolean,
): Record<string, unknown> | undefined {
    const defs = isRecord(animator.definitions) ? animator.definitions : undefined;
    const animations = defs && isRecord(defs.animations) ? defs.animations : undefined;
    if (!defs || !animations) return undefined;
    const nodes = nodesById(doc as PxNode);
    const bindings = Array.isArray(animator.bindings) ? animator.bindings.filter(isRecord) : [];
    /** The id of the element a binding plays `name` on. */
    const elementOf = (name: string): string | undefined => {
        const binding = bindings.find(b => Array.isArray(b.animateWith) && b.animateWith.includes(name));
        const element = binding && typeof binding.element === 'string' ? binding.element : undefined;
        return element === undefined ? undefined : element.startsWith('#') ? element.slice(1) : element;
    };
    const nodeOf = (name: string): PxNode | undefined => { const id = elementOf(name); return id === undefined ? undefined : nodes.get(id); };
    // a plain document keeps its shared animations AUTHORED (`normalizeBindings` compiles them at bind time): they are
    // compiled here — every track against its own timeline's window, the engine as the player resolves it
    const def = plan.timelines.find(t => t.isDefault) ?? plan.timelines[0];
    const ctx: PxCompileContext = {
        windowStart: def?.windowStart ?? 0, windowEnd: def?.windowEnd ?? 0, defs: defs as PxDefinitions,
        engine: resolveTimelineEngine(getAnimatorConfig(doc)?.engine), timelineWindows: timelineWindowsOf(doc),
    };
    const out: Record<string, unknown> = {};
    for (const [name, animation] of Object.entries(animations)) {
        if (!isRecord(animation)) { out[name] = animation; continue; }
        const node = nodeOf(name), element = elementOf(name);
        const projected: Record<string, unknown> = {};
        const entries: Record<string, unknown> = {};
        for (const [prop, entry] of Object.entries(animation)) (isRecord(entry) ? entries : projected)[prop] = entry;
        // the whole definition at once, as a player without steps compiles it: an entry is read beside the others — a transform
        // along an `offsetPath` is left out when its `offsetDistance` moves the element
        for (const [key, ch] of Object.entries(compileAnimationDefinition(entries as PxAnimationDefinition, node?.transform, ctx))) {
            const kept = project(ch, node, key, element);
            if (kept) projected[key] = kept;
        }
        if (!node && element !== undefined) for (const [prop, entry] of Object.entries(entries)) {
            const own = projected[prop] === undefined && isRecord(entry) && entry.value !== undefined && shares(prop, element) ? compileStaticChannel(prop, entry.value) : undefined;
            if (own) projected[prop] = own;
        }
        out[name] = projected;
    }
    return { ...defs, animations: out };
}

// @px-importance important
/**
 * One step's document — see the top of the file. `doc` is the plain, rendered document; `claims` from
 * {@link attributeOwnersOf} on it (the clash rule). The step's timeline is its only one: a timeline's own step plays as
 * the timeline alone does; a written step plays its part with its own settings. Before it starts and after a stop it shows what
 * its flow says (`whenIdle`), and `fromRest` — it is built to be started, not gone to from another step — it waits its flow's
 * `delay`. No actions: the unit wires them (`unitConfigOf`). `finishHolds`: its `whenFinished: jumpToStart` blends — the switch makes that jump,
 * the playback holds its end (`shouldBlendFinish`). @internal
 */
export function stepDocumentOf(doc: PxDocument, plan: PxUnitPlan, unitIndex: number, stepIndex: number, claims: ReadonlyArray<PxAttributeClaim>,
    finishHolds = false, fromRest = true): PxDocument {
    const unit = plan.units[unitIndex];
    const planned = unit.steps[stepIndex];
    const t = plan.timelines[planned.timeline];
    const animator = animatorOf(doc);
    const base: Record<string, unknown> = isRecord(animator) ? { ...animator } : {};
    delete base.timelines; delete base.flows; delete base.actions;
    // it always goes on — an end with no condition that can move; a branch on a condition alone leaves its own `whenFinished`
    const goesOn = atEndActionsOf(planned.id, movesOfUnit(unitIndex, plan, getAnimatorConfig(doc)?.flatActions ?? []))
        .some(end => end.condition === undefined && goesOnAtEnd(end, stepIndex, stepCountOf(unit)));
    // a timeline's whole step plays as the timeline alone does; a segment of it, or a flow's step, by its own settings
    const whole = planned.implied && planned.step.segment === undefined;
    const timeline = whole ? asOnlyTimeline(t.timeline) : stepTimeline(t.timeline, planned.step, goesOn);
    if (finishHolds) timeline.whenFinished = PxWhenFinished.hold;
    base.timelines = [timeline];
    const { delay, ...settings } = unit.settings;
    base.flows = ownFlowOf(fromRest && delay !== undefined ? { ...settings, delay } : settings);
    const owns = ownsOf(claims, unitIndex);
    const trackId = t.isDefault ? undefined : t.id;
    // the file's only timeline with a name (1.40): its plain keyframes — or, in a file written by hand, a track naming it
    const ownTrackOf = (ch: PxCompiledAnimation): PxCompiledAnimation | undefined =>
        timelineTrackOf(ch, trackId) ?? (t.isDefault && t.id !== undefined ? timelineTrackOf(ch, t.id) : undefined);
    // a step key's jump exactly at a segment's out (1.41): where the step must end to rest on the value before it
    const segmentOut = planned.step.segment !== undefined && typeof timeline.outTime === 'number' ? timeline.outTime : undefined;
    let restAt: number | undefined;
    const promote = (ch: PxCompiledAnimation, node: PxNode | undefined, prop: string, element?: string): PxCompiledAnimation | undefined => {
        const kept = owns(node, prop, element) ? ownTrackOf(ch) : undefined;
        const hold = kept && segmentOut !== undefined ? stepHoldBefore(kept, segmentOut) : undefined;
        if (hold !== undefined) restAt = restAt === undefined ? hold : Math.min(restAt, hold);
        return kept;
    };
    const tree = projectTree(doc as PxNode, promote);
    const definitions = projectDefinitions(doc, base, plan, promote, sharesOf(claims, plan, unitIndex, planned.id));
    if (definitions) base.definitions = definitions;
    // a segment rests on its value just BEFORE its out (2026-12-09: segments touching a sprite's keys rested one face too far)
    if (restAt !== undefined) timeline.outTime = restAt;
    return { ...tree, animator: base } as PxDocument;
}

/** Where a step key's jump AT `out` starts — its hold point, `STEP_JUMP_MS` (or less) before it (`expandStepEasings`); none: no
 *  step jumps there. A segment ending at `out` ends there instead, so it rests on the value before the jump. */
function stepHoldBefore(ch: PxCompiledAnimation, out: number): number | undefined {
    const kfs = ch.keyframes;
    for (let i = 1; i < kfs.length; i++) {
        const at = kfs[i].time;
        const hold = kfs[i - 1].time;
        if (Math.abs(at - out) < STEP_TIME_EPS && hold < at && at - hold <= STEP_JUMP_MS + STEP_TIME_EPS) return hold;
    }
    return undefined;
}

/** How near two times (ms) count as one — a key AT a segment's out. */
const STEP_TIME_EPS = 1e-9;

/** A step goes on at its end by `then` — unless a `flow.next` / `flow.previous` would pass an end of the flow (1.30):
 *  then it stays, finished by its own `whenFinished`. */
function goesOnAtEnd(then: PxActionObject | undefined, stepIndex: number, count: number): boolean {
    if (then === undefined) return false;
    const move = flowStepMoveOf(then.name);
    // past an end only the Entry step's index is unknown here — any step will do: it goes on or it stays
    return !move || flowStepIndexAfter(stepIndex, count, move, 0) !== undefined;
}

const isStopping = (v: unknown): v is PxStopPlaybackBehavior => v === PxStopPlaybackBehavior.jumpToStart || v === PxStopPlaybackBehavior.animateToStart
    || v === PxStopPlaybackBehavior.jumpToEnd || v === PxStopPlaybackBehavior.animateToEnd || v === PxStopPlaybackBehavior.animateToEndAndBack;

/** A unit's steps as its flow switch reads them: its ways on at its end (the `flowStep.finished` actions, 1.29; each with its
 *  condition, 2026-12-04) and how (each entry's `transition`), how it is stopped (its flow's `whenStopped`, when the flow is this
 *  one step), what its finish shows and how its jumps
 *  are made (its timeline's — 1.46), where the stream starts (its `initialStep`), whether it repeats for ever (its own
 *  `iterations`, else its timeline's). A timeline's own steps, and a step on a point, go nowhere at their end. @internal */
export function switchStepsOf(unit: PxUnit, plan: PxUnitPlan, actions: ReadonlyArray<PxFlatAction> = [], conditions: ReadonlyArray<PxFlatCondition> = []): Array<PxFlowSwitchStep> {
    const ids = unit.steps.filter(s => !s.isEntry).map(s => s.id);
    const moves = movesOfUnit(plan.units.indexOf(unit), plan, actions);
    const endOf = (way: Pick<PxFlatAction, 'name' | 'flowStep' | 'transition' | 'condition'>): Array<PxFlowStepEnd> => {
        const move = flowStepMoveOf(way.name);
        const then: PxFlowStepEnd['then'] | undefined = move ? { move }
            : way.flowStep !== undefined && ids.includes(way.flowStep) ? { flowStep: way.flowStep } : undefined;
        if (then === undefined) return [];
        return [{ then, ...(way.transition !== undefined ? { transition: way.transition } : {}), ...(way.condition !== undefined ? { condition: way.condition } : {}) }];
    };
    const stopping = isOneTimelineFlow(plan, unit) && isStopping(unit.settings.whenStopped) ? unit.settings.whenStopped : undefined;
    return unit.steps.map((planned): PxFlowSwitchStep => {
        if (planned.isEntry) {
            // its ways out with no trigger, in the file's order; the plain one — the stream's `initialStep` — last
            const ways = routeActions(conditions.filter(c => isFlowAction(c.name) && c.from === planned.id), plan).byUnit[plan.units.indexOf(unit)] ?? [];
            const plain = unit.steps.find(s => s.initial);
            return { id: planned.id, isEntry: true, initial: false, endless: true, ends: [...ways.flatMap(endOf), ...(plain ? [{ then: { flowStep: plain.id } }] : [])] };
        }
        const step = planned.implied && planned.step.segment === undefined ? undefined : planned.step;
        // a point is left by an event only — its `finished` entries are not read (2026-12-13, D4)
        const ends = (planned.implied || isPointStep(planned.step) ? [] : atEndActionsOf(planned.id, moves)).flatMap(endOf);
        // it plays a flow (1.56): it ends as that flow does, and plays for as long as a component holds it
        if (planned.step.plays !== undefined) return { id: planned.id, ends, initial: planned.initial, endless: true, playsFlow: true };
        const timeline = plan.timelines[planned.timeline].timeline;
        const iterations = stepIterationsOf(timeline, step);
        const finishing = isPictureWord(timeline.whenFinished) ? timeline.whenFinished : undefined;
        const jumpTransition: PxJumpTransition | undefined = PxJumpTransitionSchema.castOrNull(timeline.jumpTransition) ?? undefined;
        return {
            id: planned.id,
            ends,
            ...(stopping !== undefined ? { whenStopped: stopping } : {}),
            ...(finishing !== undefined ? { whenFinished: finishing } : {}),
            ...(jumpTransition !== undefined ? { jumpTransition } : {}),
            initial: planned.initial,
            endless: iterations === 'infinite',
        };
    });
}

/** The names in the page's lists the file does not have (2026-11-22) — each ignored, with a warning. @internal */
export function unknownRunNames(doc: PxDocument, run: PxRunLists | undefined): Array<{ list: 'flow' | 'timelines'; name: string }> {
    if (!hasRunLists(run)) return [];
    const timelines = timelinesOf(doc);
    const animator = animatorOf(doc);
    const flows = new Set<string>();
    if (isRecord(animator)) for (const f of Array.isArray(animator.flows) ? animator.flows : []) if (isRecord(f) && typeof f.name === 'string') flows.add(f.name);
    const out: Array<{ list: 'flow' | 'timelines'; name: string }> = [];
    if (run?.flow !== undefined && !flows.has(run.flow)) out.push({ list: 'flow', name: run.flow });
    for (const name of run?.timelines ?? []) if (!timelines.some(t => t.name === name)) out.push({ list: 'timelines', name });
    return out;
}
