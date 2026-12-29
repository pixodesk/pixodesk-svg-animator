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
// What plays (1.35; 1.54 — one flow) — a play request says exactly what; whatever played before stops:
// | the request | plays |
// |---|---|
// | the file (the page says nothing) | the flow its `playByDefault` names, else its first with a step (`playedFlowOf`) — each of its streams a unit; a file that writes no flow: its first timeline, by itself |
// | the page's `flow` / `timelines`, `playFlow` / `playTimelines` | what they name |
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

import { isCompiledAnimation, PxEffectsSchema, PxJumpTransitionSchema, PxNodeBaseSchema, type PxJumpTransition, type PxActionObject, type PxFlatAction, type PxAnimationDefinition, type PxCompiledAnimation, type PxDefinitions, type PxDocument, type PxFlowStepView, type PxNode } from '../format/PxAnimatorTypes';
import { PX_DEFAULT_TIMELINE, PxActionOwner, PxFlowAction, PxPlaybackDirection, actionEntryOf, actionOwnerOf, trackKeyframesOf, conditionEntryOf, flowStepViewsOf, isFlowAction, lonePlayedTimelineOf, materialKey, ownFlowOf, playedFlowOf, flowSettingsOf, streamsOfFlow, writesFlow, PxStepEvent, PxStopPlaybackBehavior, PxTimelineAction, PxWhenFinished, flowStepIndexAfter, flowStepMoveOf, getAnimatorConfig, resolveTimelineEngine } from '../format/PxAnimatorConstants';
import { atEndActionsOf } from './PxFlows';
import { showInTargetsOf } from './PxShowIn';
import type { PxFlowStepEnd, PxFlowSwitchStep } from './PxFlowSwitch';
import { timelinesOf, timelineWindowsOf, type PxTimelineInfo } from './PxTimelineWindows';
import { animatorOf } from '../format/PxDocStage';
import { schemaKeys } from '../schema/PxSchema';
import { timelineTrackOf } from '../animation/PxRuntimeChannel';
import { compileAnimationDefinition, STEP_JUMP_MS, type PxCompileContext } from '../animation/PxDefinitions';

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
}

/** One unit: a stream of the flow that plays, or a timeline that plays by itself. @internal */
export interface PxUnit {
    /** The flow's name; absent: a timeline that plays by itself. */
    readonly flow?: string;
    /** The stream's name — with `flow`. */
    readonly stream?: string;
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
}

/** The units of a document, every timeline of it, and what the plan left out. @internal */
export interface PxUnitPlan {
    readonly units: ReadonlyArray<PxUnit>;
    readonly timelines: ReadonlyArray<PxTimelineInfo>;
    /** Steps of a later stream on a timeline an earlier one uses — not read: the first stream keeps the timeline. */
    readonly droppedSteps: ReadonlyArray<{ readonly timeline: number; readonly flowStep: string }>;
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
function unitOf(of: { readonly flow?: string; readonly stream?: string; readonly settings: Readonly<Record<string, unknown>> }, steps: ReadonlyArray<PxPlannedStep>, timelines: ReadonlyArray<PxTimelineInfo>): PxUnit {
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

/** Whether `unit` is ALL its flow plays — one stream with one step — or a timeline by itself (1.54): then a stop looks as
 *  `whenStopped` says. A flow of more goes back to its first steps at once. @internal */
export function isOneTimelineFlow(plan: PxUnitPlan, unit: PxUnit): boolean {
    return unit.flow === undefined || (unit.steps.length === 1 && plan.units.every(u => u === unit || u.flow !== unit.flow));
}

/** Whether something of the file needs the one step of its one stream — an entry that moves a flow, plays a segment, is limited to a
 *  step or set off by one, names another flow; an element shown in a step. Then it is no timeline alone. */
function needsItsStep(doc: PxDocument, animator: unknown, flow: string): boolean {
    for (const entry of isRecord(animator) && Array.isArray(animator.actions) ? animator.actions : []) {
        if (!isRecord(entry) || typeof entry.name !== 'string') continue;
        if (isFlowAction(entry.name) || entry.name === PxTimelineAction.playSegment) return true;
        const args = isRecord(entry.with) ? entry.with : {};
        if (args.flow !== undefined && args.flow !== flow) return true;
        if (isRecord(entry.when) && entry.when.flowStep !== undefined) return true;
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
    for (const step of views) {
        const at = indexOfTimeline(timelines, step.timeline);
        if (at < 0 || (timelines[at].scroll && isPartOfTimeline(step))) continue;
        // a timeline its `currentTime` moves (1.53): only the whole of it, as its stream's one step (1.54) — nothing starts or ends it
        if (timelines[at].driven && (step.segment !== undefined || views.some(v => v !== step && v.flow === step.flow && v.stream === step.stream))) continue;
        written.push({ id: step.id, timeline: at, step, implied: false, initial: step.initial === true, flow: step.flow, stream: step.stream });
    }

    // what plays, in order
    const running: Array<{ flow?: string; stream?: string; steps: Array<PxPlannedStep> }> = [];
    const addTimeline = (t: PxTimelineInfo): void => {
        if (!running.some(u => u.flow === undefined && u.steps[0]?.timeline === t.index)) running.push({ steps: ownStepsOf(t) });
    };
    // a flow: each of its streams that has steps, side by side, in the file's order
    const addFlow = (flow: string): void => {
        for (const step of written) {
            if (step.flow !== flow || running.some(u => u.flow === flow && u.stream === step.stream)) continue;
            running.push({ flow, stream: step.stream, steps: written.filter(s => s.flow === flow && s.stream === step.stream) });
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

    // a timeline is the first stream's: a later one's steps on it are not read
    const owner = new Map<number, number>();
    const dropped: Array<{ timeline: number; flowStep: string }> = [];
    const units: Array<PxUnit> = [];
    running.forEach((u, i) => {
        // a timeline by itself that a stream before it already plays: that stream keeps it
        if (u.flow === undefined) {
            const t = u.steps[0]?.timeline;
            if (t !== undefined && owner.has(t)) { dropped.push({ timeline: t, flowStep: u.steps[0].id }); return; }
            if (t !== undefined) owner.set(t, i);
        }
        const kept = u.flow === undefined ? u.steps : u.steps.filter(s => {
            const o = owner.get(s.timeline);
            if (o === undefined || o === i) { owner.set(s.timeline, i); return true; }
            dropped.push({ timeline: s.timeline, flowStep: s.id });
            return false;
        });
        if (!kept.length) return;
        units.push(u.flow !== undefined && u.stream !== undefined
            ? unitOf({ flow: u.flow, stream: u.stream, settings: flowSettingsOf(flowOf(animator, u.flow)) }, kept, timelines)
            : unitOf({ settings: settingsForTimeline(timelines[kept[0].timeline], animator, views, timelines) }, kept, timelines));
    });

    const only = units.length === 1 ? units[0] : undefined;
    // the one timeline alone plays as a single playback — unless a jump blends: that needs the switch's window; a NAMED
    // only timeline (1.40) plays through its unit, where `getTimeline(name)` finds it
    if (!hasRunLists(run) && only && only.steps.length === 1 && only.steps[0].step.segment === undefined && timelines[only.steps[0].timeline].isDefault
        && !timelines[only.steps[0].timeline].driven
        && timelines[only.steps[0].timeline].id === undefined && timelines.length === 1 && !hasJumpTransition(timelines)
        && (only.flow === undefined || only.stream === undefined || (rawFlows.length === 1 && views.length === 1 && !needsItsStep(doc, animator, only.flow)))) return undefined;
    return { units, timelines, droppedSteps: dropped };
}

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
    const visit = (node: unknown): void => {
        if (!isRecord(node)) return;
        const effects = node[EFFECTS_KEY];
        const parts = isRecord(effects) ? effects[TRANSFORM_BY_KEY] : undefined;
        if (isRecord(parts)) {
            for (const [part, entry] of Object.entries(parts)) {
                const units: Array<number> = [];
                addUnitsOf(entry, plan, units);
                if (units.length) out.push({ node: node as PxNode, attribute: TRANSFORM_BY_KEY + '.' + part, units: units.sort((a, b) => a - b) });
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
            for (const [attribute, units] of byGroup) if (units.length) out.push({ node: node as PxNode, attribute, units: [...units].sort((a, b) => a - b) });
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
        for (const [attribute, units] of byGroup) if (units.length) out.push({ element, attribute, units: [...units].sort((a, b) => a - b) });
    }
    return out;
}

/** Whether unit `unit` may move `prop` of `node` (or, with no tree, of the element `element`) — no other unit before it
 *  does. */
function ownsOf(claims: ReadonlyArray<PxAttributeClaim>, unit: number): (node: PxNode | undefined, prop: string, element?: string) => boolean {
    const byNode = new Map<PxNode, Map<string, number>>();
    const byElement = new Map<string, Map<string, number>>();
    for (const c of claims) {
        if (c.node) byNode.set(c.node, (byNode.get(c.node) ?? new Map<string, number>()).set(c.attribute, c.units[0]));
        if (c.element !== undefined) byElement.set(c.element, (byElement.get(c.element) ?? new Map<string, number>()).set(c.attribute, c.units[0]));
    }
    return (node, prop, element) => {
        const group = attributeGroupOf(prop);
        const id = element ?? (typeof node?.id === 'string' ? node.id : undefined);
        const first = (node ? byNode.get(node)?.get(group) : undefined) ?? (id !== undefined ? byElement.get(id)?.get(group) : undefined);
        return first === undefined || first === unit;
    };
}

// ── what a unit hears ──────────────────────────────────────────────────────────────────────

/** Why no unit and not the player hears an entry (2026-12-21) — the plan does not play what it names. @internal */
export const PxUnheardReason = {
    /** A flow action whose flow does not play (or names none), or a go-to whose step its flow lacks. */
    flowNotPlaying:     'flowNotPlaying',
    /** A move that names no stream of a flow with several (1.54) — a flow has no steps of its own to go through. */
    streamNotNamed:     'streamNotNamed',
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
                const to = (action.flow === undefined && action.stream === undefined ? plan.units.map((_, i) => i) : named(action))
                    .filter(i => !plan.units[i].scroll);
                if (!to.length) unheard.push({ action, reason: PxUnheardReason.flowNotPlaying });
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
        flows: ownFlowOf(unit.settings, { flow: unit.flow, stream: unit.stream, steps: unit.steps.map(s => s.step.name) }) };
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
 *  `project(entry, node, prop)`, `node` the element a binding plays it on, or none. `undefined` when there are none. */
function projectDefinitions(
    doc: PxDocument,
    animator: Record<string, unknown>,
    plan: PxUnitPlan,
    project: (ch: PxCompiledAnimation, node: PxNode | undefined, prop: string, element: string | undefined) => PxCompiledAnimation | undefined,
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
        const node = nodeOf(name);
        const projected: Record<string, unknown> = {};
        const entries: Record<string, unknown> = {};
        for (const [prop, entry] of Object.entries(animation)) (isRecord(entry) ? entries : projected)[prop] = entry;
        // the whole definition at once, as a player without steps compiles it: an entry is read beside the others — a transform
        // along an `offsetPath` is left out when its `offsetDistance` moves the element
        for (const [key, ch] of Object.entries(compileAnimationDefinition(entries as PxAnimationDefinition, node?.transform, ctx))) {
            const kept = project(ch, node, key, elementOf(name));
            if (kept) projected[key] = kept;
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
        .some(end => end.condition === undefined && goesOnAtEnd(end, stepIndex, unit.steps.length));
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
    const definitions = projectDefinitions(doc, base, plan, promote);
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
export function switchStepsOf(unit: PxUnit, plan: PxUnitPlan, actions: ReadonlyArray<PxFlatAction> = []): Array<PxFlowSwitchStep> {
    const ids = unit.steps.map(s => s.id);
    const moves = movesOfUnit(plan.units.indexOf(unit), plan, actions);
    const stopping = isOneTimelineFlow(plan, unit) && isStopping(unit.settings.whenStopped) ? unit.settings.whenStopped : undefined;
    return unit.steps.map((planned): PxFlowSwitchStep => {
        const step = planned.implied && planned.step.segment === undefined ? undefined : planned.step;
        // a point is left by an event only — its `finished` entries are not read (2026-12-13, D4)
        const ends = (planned.implied || isPointStep(planned.step) ? [] : atEndActionsOf(planned.id, moves)).flatMap((wf): Array<PxFlowStepEnd> => {
            const move = flowStepMoveOf(wf.name);
            const then: PxFlowStepEnd['then'] | undefined = move ? { move }
                : wf.flowStep !== undefined && ids.includes(wf.flowStep) ? { flowStep: wf.flowStep } : undefined;
            if (then === undefined) return [];
            return [{ then, ...(wf.transition !== undefined ? { transition: wf.transition } : {}), ...(wf.condition !== undefined ? { condition: wf.condition } : {}) }];
        });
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
