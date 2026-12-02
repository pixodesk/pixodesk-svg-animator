// @px-area pipeline
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// ============================================================================
// THE PLAN (2026-11-22; units 2026-11-20; 1.35 — steps inside their flows, segments inside their timelines) — a file
// as a player plays it. ONE UNIT per flow that plays, or per timeline that plays by itself — they play side by side;
// within a unit one STEP is current, and a step plays with the ordinary playback, on its own timeline (kf
// app/docs/app-design/timelines-and-states.plan.md, P-1: no timelines glued together, no clock of our own).
//
// | piece | what it does |
// |---|---|
// | `planUnits` | the units; `undefined` when the file is its default timeline alone with no segment (today's one-timeline path) |
// | `stepDocumentOf` | one step's document: its timeline only (its part, its own settings), its tracks promoted to the plain keyframes — on the nodes and in the shared animations (`definitions.animations`, the pre-rendered path) — and only the attributes its unit owns |
// | `unitConfigOf` | what a unit's triggers are wired from: its rules, its steps, the gate of its first step's timeline |
// | `attributeOwnersOf` | which unit moves each attribute (the clash rule) |
//
// What plays (1.35) — a play request says exactly what; whatever played before stops:
// | the request | plays |
// |---|---|
// | the file (the page says nothing) | its flows that have steps and are not `parked` — with no such flows, its timelines not `parked` |
// | the page's `flows` / `timelines` lists, `playFlows` / `playTimelines` | what they name; `parked` is not read |
//
// A timeline that plays by itself is a unit of its OWN steps: the whole of it (first), then one per segment — so the
// page can play a segment (`playSegment`) on it. They are no flow's steps: nothing outside names them.
//
// The checks — the first wins: a step on a timeline the file lacks is not read; a step on a part of a scroll timeline is
// not read; a timeline that steps of two playing flows use stays with the first flow; an attribute that two playing
// units move stays with the first (a node's transform parts count as one attribute). `timelineIssues` reports them.
//
// The rules — what goes where:
// | a rule | goes to |
// |---|---|
// | `timeline.*` with no `timeline` | every unit a clock drives (the whole picture) |
// | `timeline.*` with a `timeline` | the unit that plays that timeline — a unit over several timelines (a flow) hears it only while its step plays that one (its `from`: the unit's steps on it, 2026-12-01) |
// | `timeline.playSegment` | the first unit — it hears it for the player, which changes what plays |
// | `flow.goTo` · `flow.next` · `flow.previous` | the unit of its `flow` — a flow that does not play hears none |
// ============================================================================

import { isCompiledAnimation, PxStepTransitionSchema, type PxStepTransition, type PxActionObject, type PxActionRule, type PxAnimationDefinition, type PxCompiledAnimation, type PxDefinitions, type PxDocument, type PxFlowStepView, type PxNode, type PxTransitionSegment } from '../format/PxAnimatorTypes';
import { PX_DEFAULT_TIMELINE, PxFlowAction, PxPlaybackDirection, actionEntryOf, conditionEntryOf, flowStepViewsOf, materialKey, unparkedFlowNamesOf, PxStopPlaybackBehavior, PxTriggerList, PxWhenFinished, PxWhenIdle, PxWhenLeaving, flowStepIndexAfter, flowStepMoveOf, fromStepsOf, getAnimatorConfig, isPlaybackAction, resolveTimelineEngine } from '../format/PxAnimatorConstants';
import { atEndActionOf } from './PxFlows';
import type { PxFlowSwitchStep } from './PxFlowSwitch';
import { timelinesOf, timelineWindowsOf, type PxTimelineInfo } from './PxTimelineWindows';
import { animatorOf } from '../format/PxDocStage';
import { timelineTrackOf } from '../animation/PxRuntimeChannel';
import { compileAnimationDefinition, type PxCompileContext } from '../animation/PxDefinitions';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** What the page says plays (2026-11-22; a play request 1.35) — the `flows` and `timelines` options and props,
 *  `playFlows` / `playTimelines`. With neither, the file says (see the top of the file); with either, exactly what they
 *  name. The public face is `PxRunListProps`. @internal */
export interface PxRunLists {
    /** The flows that play, by name. */
    readonly flows?: ReadonlyArray<string>;
    /** The timelines that play, each whole and by itself, by name — `default` for the timeline with no name. */
    readonly timelines?: ReadonlyArray<string>;
}

/** True when the page named what runs. */
const hasRunLists = (run: PxRunLists | undefined): boolean => !!run && (run.flows !== undefined || run.timelines !== undefined);

/** The three parts of a step (1.34) — what a step's playback is built from: its `segment`, and its transition segments. @internal */
export const PxStepPart = {
    main:          'main',
    inTransition:  'inTransition',
    outTransition: 'outTransition',
} as const;
export type PxStepPart = typeof PxStepPart[keyof typeof PxStepPart];

/** A step's transition segment as the player plays it: its timeline (an index into the plan's `timelines`) and the range. @internal */
export interface PxPlannedPart {
    readonly timeline: number;
    readonly segment: PxTransitionSegment;
}

/** One step as the player plays it: a flow's, or one of a timeline's own steps (the whole of it, a segment). @internal */
export interface PxPlannedStep {
    /** Its KEY (`flowStepKey`) — a timeline's own step: the timeline's `stepId`, or the segment's `materialKey`. */
    readonly id: string;
    /** Its timeline — an index into the plan's `timelines`. */
    readonly timeline: number;
    /** As written, its `segment` laid flat; for a timeline's own step `{ id }` (and its `timeline`). */
    readonly step: PxFlowStepView;
    /** Played once each time it is entered / left (1.34) — none when the step has none, or its timeline is not played
     *  (unknown, or a scroll timeline). */
    readonly inTransition?: PxPlannedPart;
    readonly outTransition?: PxPlannedPart;
    /** Where its flow starts — the flow's `initialStep` names it. */
    readonly initial: boolean;
    /** One of a timeline's own steps — the whole timeline, or one of its segments (`step.segment`). */
    readonly implied: boolean;
}

/** One unit: a flow that plays, or a timeline that plays by itself. @internal */
export interface PxUnit {
    /** The flow's name; absent: a timeline that plays by itself. */
    readonly flow?: string;
    /** Its steps, in order — one is current at a time. */
    readonly steps: ReadonlyArray<PxPlannedStep>;
    /** The timelines its steps are on, each once, in step order. */
    readonly timelines: ReadonlyArray<number>;
    /** Every step is the whole of a scroll timeline: the scrolling moves it, no trigger is heard. */
    readonly scroll: boolean;
}

/** The units of a document, every timeline of it, and what the plan left out. @internal */
export interface PxUnitPlan {
    readonly units: ReadonlyArray<PxUnit>;
    readonly timelines: ReadonlyArray<PxTimelineInfo>;
    /** Steps of a later running flow on a timeline an earlier flow uses — not read: the first flow keeps the timeline. */
    readonly droppedSteps: ReadonlyArray<{ readonly timeline: number; readonly flowStep: string }>;
}

/** The index of the timeline a step or a rule names — none (or an empty name): the one with no name (1.36: no `default`
 *  word); -1 when the file lacks it. */
function indexOfTimeline(timelines: ReadonlyArray<PxTimelineInfo>, ref: unknown): number {
    if (ref === undefined || ref === PX_DEFAULT_TIMELINE) return timelines.findIndex(t => t.isDefault);
    return timelines.findIndex(t => t.id === ref);
}

/** A timeline's own steps (1.35): the whole of it, then one per segment (a time timeline only) — what a timeline that plays
 *  by itself is made of. */
function ownStepsOf(t: PxTimelineInfo): Array<PxPlannedStep> {
    const whole: PxPlannedStep = { id: t.stepId, timeline: t.index, step: { id: t.stepId, name: t.stepId, flow: '', ...(t.isDefault ? {} : { timeline: t.id }) }, implied: true, initial: true };
    if (t.scroll) return [whole];
    const out: Array<PxPlannedStep> = [whole];
    const seen = new Set<string>();
    for (const seg of Array.isArray(t.timeline.segments) ? t.timeline.segments : []) {
        if (!isRecord(seg) || typeof seg.name !== 'string' || typeof seg.inTime !== 'number' || typeof seg.outTime !== 'number' || seen.has(seg.name)) continue;
        seen.add(seg.name);
        const id = materialKey(t.name, seg.name);
        const view: PxFlowStepView = { id, name: seg.name, flow: '', segment: seg.name, inTime: seg.inTime, outTime: seg.outTime, ...(t.isDefault ? {} : { timeline: t.id }) };
        if (typeof seg.playbackSpeed === 'number') view.playbackSpeed = seg.playbackSpeed;
        if (typeof seg.delay === 'number') view.delay = seg.delay;
        if (typeof seg.iterations === 'number' || seg.iterations === 'infinite') view.iterations = seg.iterations;
        if (isDirection(seg.iterationDirection)) view.iterationDirection = seg.iterationDirection;
        if (isPictureWord(seg.whenFinished)) view.whenFinished = seg.whenFinished;
        if (isLeaving(seg.whenLeaving)) view.whenLeaving = seg.whenLeaving;
        if (isStopping(seg.whenStopped)) view.whenStopped = seg.whenStopped;
        if (isTransition(seg.stopTransition)) view.stopTransition = seg.stopTransition;
        out.push({ id, timeline: t.index, step: view, implied: true, initial: false });
    }
    return out;
}

const isDirection = (v: unknown): v is PxPlaybackDirection =>
    v === PxPlaybackDirection.normal || v === PxPlaybackDirection.reverse || v === PxPlaybackDirection.alternate || v === PxPlaybackDirection.alternateReverse;

/** A step's transition part as planned: on the step's own timeline when it is a clock timeline; else none (the checks
 *  report it). */
function plannedPartOf(segment: PxTransitionSegment | undefined, own: number, timelines: ReadonlyArray<PxTimelineInfo>): PxPlannedPart | undefined {
    if (!segment || typeof segment !== 'object') return undefined;
    if (own < 0 || timelines[own].scroll) return undefined;
    return { timeline: own, segment };
}

/** A step is a PART of its timeline when it says where it begins or ends. */
const isPartOfTimeline = (step: PxFlowStepView): boolean => step.inTime !== undefined || step.outTime !== undefined;

/** A unit of `flow` (or of a timeline that plays by itself) over `steps`. */
function unitOf(flow: string | undefined, steps: ReadonlyArray<PxPlannedStep>, timelines: ReadonlyArray<PxTimelineInfo>): PxUnit {
    const used: Array<number> = [];
    // a step's transition segments play on their timelines too (1.34) — the unit moves what is animated there
    for (const s of steps) for (const t of [s.timeline, s.inTransition?.timeline, s.outTransition?.timeline]) if (t !== undefined && !used.includes(t)) used.push(t);
    const own = steps.map(s => s.timeline);
    return { flow, steps, timelines: used, scroll: own.length > 0 && own.every(i => timelines[i].scroll) };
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
    const written: Array<PxPlannedStep & { flow: string }> = [];
    for (const step of views) {
        const at = indexOfTimeline(timelines, step.timeline);
        if (at < 0 || (timelines[at].scroll && isPartOfTimeline(step))) continue;
        const inTransition = plannedPartOf(step.inTransitionSegment, at, timelines);
        const outTransition = plannedPartOf(step.outTransitionSegment, at, timelines);
        written.push({ id: step.id, timeline: at, step, implied: false, initial: step.initial === true, flow: step.flow,
            ...(inTransition ? { inTransition } : {}), ...(outTransition ? { outTransition } : {}) });
    }
    const stepsOf = (flow: string): Array<PxPlannedStep> => written.filter(s => s.flow === flow);
    // the flows with steps, in the file's order
    const flowNames: Array<string> = [];
    for (const s of written) if (!flowNames.includes(s.flow)) flowNames.push(s.flow);

    // what plays, in order
    const running: Array<{ flow?: string; steps: Array<PxPlannedStep> }> = [];
    const addTimeline = (t: PxTimelineInfo): void => {
        if (!running.some(u => u.flow === undefined && u.steps[0]?.timeline === t.index)) running.push({ steps: ownStepsOf(t) });
    };
    if (hasRunLists(run)) {
        for (const flow of run?.flows ?? []) if (flowNames.includes(flow) && !running.some(u => u.flow === flow)) running.push({ flow, steps: stepsOf(flow) });
        for (const name of run?.timelines ?? []) {
            // names only (1.36) — the one with no name is the player's own request (`getTimeline().start()`)
            const t = timelines.find(x => x.name === name);
            if (t) addTimeline(t);
        }
    } else if (flowNames.length) {
        // a file plays its flows — not one it parks
        const unparked = unparkedFlowNamesOf(rawFlows);
        for (const flow of flowNames) if (unparked.includes(flow)) running.push({ flow, steps: stepsOf(flow) });
    } else {
        // a file with no flows plays its timelines — not one it parks
        for (const t of timelines) if (t.timeline.parked !== true) addTimeline(t);
    }

    // a timeline is the first playing flow's: a later flow's steps on it are not read
    const owner = new Map<number, number>();
    const dropped: Array<{ timeline: number; flowStep: string }> = [];
    const units: Array<PxUnit> = [];
    running.forEach((u, i) => {
        const kept = u.flow === undefined ? u.steps : u.steps.filter(s => {
            const o = owner.get(s.timeline);
            if (o === undefined || o === i) { owner.set(s.timeline, i); return true; }
            dropped.push({ timeline: s.timeline, flowStep: s.id });
            return false;
        });
        if (kept.length) units.push(unitOf(u.flow, kept, timelines));
    });

    const only = units.length === 1 ? units[0] : undefined;
    // the one timeline alone plays as a single playback — unless a stop blends (1.37): that needs the switch's window
    if (!hasRunLists(run) && only && only.flow === undefined && only.steps.length === 1
        && timelines[only.steps[0].timeline].isDefault && timelines.length === 1 && !hasStopBlend(timelines, animator)) return undefined;
    return { units, timelines, droppedSteps: dropped };
}

/** Whether a stop of the file blends to its rest frame (1.37) — a timeline's `stopTransition`, or a `timeline.stop` entry's
 *  `with.transition`. */
function hasStopBlend(timelines: ReadonlyArray<PxTimelineInfo>, animator: unknown): boolean {
    if (timelines.some(t => isRecord(t.timeline.stopTransition))) return true;
    const entries = isRecord(animator) && Array.isArray(animator.actions) ? animator.actions : [];
    return entries.some(e => isRecord(e) && e.name === PxTriggerList.stopPlayback && isRecord(e.with) && isRecord(e.with.transition));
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
            if (!isRecord(track) || typeof track.timeline !== 'string' || !Array.isArray(track.keyframes) || !track.keyframes.length) continue;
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

// @px-importance important
/** Every animated attribute of the tree (a node's transform parts as one) with the units that move it. The first unit
 *  owns it; the others' keyframes for it are not played. @internal */
export function attributeOwnersOf(doc: PxDocument, plan: PxUnitPlan): Array<PxAttributeClaim> {
    const out: Array<PxAttributeClaim> = [];
    const visit = (node: unknown): void => {
        if (!isRecord(node)) return;
        if (isRecord(node.animate)) {
            const byGroup = new Map<string, Array<number>>();
            for (const [key, entry] of Object.entries(node.animate)) {
                const group = attributeGroupOf(key);
                const units = byGroup.get(group) ?? [];
                for (const t of timelinesOfEntry(entry, plan.timelines)) {
                    plan.units.forEach((u, i) => { if (u.timelines.includes(t) && !units.includes(i)) units.push(i); });
                }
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

/** The rules a unit hears — see the table at the top of the file; `timeline` is dropped (a step has one): a rule naming one
 *  timeline of a unit over several (a flow) is limited to the unit's steps on it — with the steps it names itself, the ones in
 *  both (owner, 2026-12-01: "click: pause" copied for each timeline acts on the step playing, once). */
function rulesForUnit<R extends Pick<PxActionRule, 'action' | 'timeline' | 'flowStep' | 'flow' | 'from'>>(rules: ReadonlyArray<R>, unit: PxUnit, plan: PxUnitPlan): Array<R> {
    const stepIds = new Set(unit.steps.map(s => s.id));
    const out: Array<R> = [];
    for (const rule of rules) {
        let mine: boolean;
        let from: ReadonlyArray<string> | undefined;
        if (isPlaybackAction(rule.action)) {
            if (rule.timeline === undefined) {
                mine = !unit.scroll;
            } else {
                const timeline = indexOfTimeline(plan.timelines, rule.timeline);
                mine = unit.timelines.includes(timeline);
                const onIt = unit.steps.filter(s => s.timeline === timeline).map(s => s.id);
                if (mine && onIt.length < unit.steps.length) {
                    const named = fromStepsOf(rule);
                    from = named ? named.filter(id => onIt.includes(id)) : onIt;
                    mine = from.length > 0;
                }
            }
        } else if (rule.action === PxFlowAction.goTo) {
            mine = unit.flow !== undefined && rule.flow === unit.flow && rule.flowStep !== undefined && stepIds.has(rule.flowStep);
        } else if (flowStepMoveOf(rule.action)) {
            mine = unit.flow !== undefined && rule.flow === unit.flow;
        } else {
            // `timeline.playSegment` (1.35): the player's — it changes what plays; heard once, through the first unit
            mine = plan.units[0] === unit;
        }
        if (!mine) continue;
        out.push(from ? { ...rule, timeline: undefined, from: [...from] } : { ...rule, timeline: undefined });
    }
    return out;
}

/** What a unit's triggers are wired from (2026-11-22): its rules, its steps, and the gate — the in-view numbers and
 *  `actions` of its first step's timeline. A one-timeline document whose triggers wire the picture. @internal */
export function unitConfigOf(doc: PxDocument, unit: PxUnit, plan: PxUnitPlan): PxDocument {
    const config0 = getAnimatorConfig(doc);
    const rules = rulesForUnit(config0?.actionRules ?? [], unit, plan);
    // the entries that act when their `when` becomes true (1.33) — split the same way
    const conditions = rulesForUnit(config0?.conditionRules ?? [], unit, plan);
    const first = plan.timelines[unit.steps[0]?.timeline ?? 0]?.timeline ?? {};
    const timeline: Record<string, unknown> = {};
    for (const key of ['whenStopped', 'whenOutOfView', 'inViewThreshold', 'inViewDebounce']) if (first[key] !== undefined) timeline[key] = first[key];
    const config: Record<string, unknown> = { timelines: [timeline] };
    // the flow's steps, for the rules' go-tos (their keys are the plan's): the names alone are enough
    if (unit.flow !== undefined) config.flows = [{ name: unit.flow, steps: unit.steps.map(s => ({ name: s.step.name, timeline: TIMELINE_NAME_UNUSED })) }];
    if (rules.length || conditions.length) config.actions = [...rules.map(actionEntryOf), ...conditions.map(conditionEntryOf)];
    return { type: 'svg', animator: config } as PxDocument;
}

// ── a step's document ──────────────────────────────────────────────────────────────────────

/** A unit's own config names its steps' timeline by nothing it reads. */
const TIMELINE_NAME_UNUSED = '';

/** A timeline record as a step's only timeline — its name, segments and mark go (nothing refers to them inside). */
function asOnlyTimeline(timeline: Record<string, unknown>): Record<string, unknown> {
    const { name: _name, segments: _segments, parked: _parked, ...rest } = timeline;
    return rest;
}

/** A step of no length (`inTime` = `outTime`) holds the frame at its start — played as a part this long, ms. */
const HELD_FRAME_MS = 1;

const isPictureWord = (v: unknown): v is PxWhenFinished =>
    v === PxWhenFinished.hold || v === PxWhenFinished.jumpToStart || v === PxWhenFinished.animateToStart;

/** A written step's timeline: its part, and what it says over the timeline (repeats, direction, speed, delay, how it is
 *  stopped, its end — an action at its end is the flow's: the playback holds). No delay of the timeline's — only its
 *  own; before anything plays, its first frame. */
function stepTimeline(timeline: Record<string, unknown>, step: PxFlowStepView, goesOn: boolean): Record<string, unknown> {
    const out = asOnlyTimeline(timeline);
    if (typeof step.inTime === 'number') out.inTime = step.inTime;
    if (typeof step.outTime === 'number') out.outTime = step.outTime;
    const start = typeof out.inTime === 'number' ? out.inTime : 0;
    if (typeof out.outTime === 'number' && out.outTime <= start) { out.outTime = start + HELD_FRAME_MS; out.iterations = 1; }
    if (step.iterations !== undefined) out.iterations = step.iterations;
    if (step.iterationDirection !== undefined) out.iterationDirection = step.iterationDirection;
    if (step.playbackSpeed !== undefined) out.playbackSpeed = step.playbackSpeed;
    if (step.whenStopped !== undefined) out.whenStopped = step.whenStopped;
    // it goes on at its end (a `finished` entry, 1.29): the flow's — the playback holds
    if (goesOn) out.whenFinished = PxWhenFinished.hold;
    else if (isPictureWord(step.whenFinished)) out.whenFinished = step.whenFinished;
    delete out.delay;
    if (typeof step.delay === 'number') out.delay = step.delay;
    out.whenIdle = PxWhenIdle.firstFrame;
    return out;
}

/** A transition segment's timeline (1.34): its range of the timeline (none — the whole of it), played ONCE, forwards or
 *  backwards, at its own speed; it holds its last frame — the flow goes on. No delay. */
function transitionTimeline(timeline: Record<string, unknown>, segment: PxTransitionSegment): Record<string, unknown> {
    const out = asOnlyTimeline(timeline);
    if (typeof segment.inTime === 'number') out.inTime = segment.inTime;
    if (typeof segment.outTime === 'number') out.outTime = segment.outTime;
    const start = typeof out.inTime === 'number' ? out.inTime : 0;
    if (typeof out.outTime === 'number' && out.outTime <= start) out.outTime = start + HELD_FRAME_MS;
    out.iterations = 1;
    out.iterationDirection = segment.iterationDirection === PxPlaybackDirection.reverse ? PxPlaybackDirection.reverse : PxPlaybackDirection.normal;
    if (typeof segment.playbackSpeed === 'number') out.playbackSpeed = segment.playbackSpeed; else delete out.playbackSpeed;
    out.whenFinished = PxWhenFinished.hold;
    delete out.delay;
    delete out.whenStopped;
    out.whenIdle = PxWhenIdle.firstFrame;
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
        for (const [prop, entry] of Object.entries(animation)) {
            if (!isRecord(entry)) { projected[prop] = entry; continue; }
            const compiled: Record<string, PxCompiledAnimation> = isCompiledAnimation(entry as PxCompiledAnimation)
                ? { [prop]: entry as PxCompiledAnimation }
                : compileAnimationDefinition({ [prop]: entry } as PxAnimationDefinition, node?.transform, ctx);
            for (const [key, ch] of Object.entries(compiled)) {
                const kept = project(ch, node, key, elementOf(name));
                if (kept) projected[key] = kept;
            }
        }
        out[name] = projected;
    }
    return { ...defs, animations: out };
}

// @px-importance important
/**
 * One step's document — see the top of the file. `doc` is the plain, rendered document; `claims` from
 * {@link attributeOwnersOf} on it (the clash rule). The step's timeline is its only one: a timeline's own step plays as
 * the timeline alone does (its delay, its rest pose); a written step plays its part with its own settings. No rules: the
 * flow wires them (`unitConfigOf`). @internal
 */
export function stepDocumentOf(doc: PxDocument, plan: PxUnitPlan, unitIndex: number, stepIndex: number, claims: ReadonlyArray<PxAttributeClaim>,
    part: PxStepPart = PxStepPart.main): PxDocument {
    const unit = plan.units[unitIndex];
    const planned = unit.steps[stepIndex];
    // a transition segment (1.34) plays on its own timeline — none: the step's — with its own record
    const transition = part === PxStepPart.inTransition ? planned.inTransition : part === PxStepPart.outTransition ? planned.outTransition : undefined;
    const t = plan.timelines[transition ? transition.timeline : planned.timeline];
    const animator = animatorOf(doc);
    const base: Record<string, unknown> = isRecord(animator) ? { ...animator } : {};
    delete base.timelines; delete base.flows; delete base.actions;
    const goesOn = goesOnAtEnd(atEndActionOf(planned.id, getAnimatorConfig(doc)?.actionRules), stepIndex, unit.steps.length);
    // a timeline's whole step plays as the timeline alone does; a segment of it, or a flow's step, by its own settings
    const whole = planned.implied && planned.step.segment === undefined;
    base.timelines = [transition ? transitionTimeline(t.timeline, transition.segment)
        : whole ? asOnlyTimeline(t.timeline) : stepTimeline(t.timeline, planned.step, goesOn)];
    const owns = ownsOf(claims, unitIndex);
    const trackId = t.isDefault ? undefined : t.id;
    const promote = (ch: PxCompiledAnimation, node: PxNode | undefined, prop: string, element?: string): PxCompiledAnimation | undefined =>
        owns(node, prop, element) ? timelineTrackOf(ch, trackId) : undefined;
    const tree = projectTree(doc as PxNode, promote);
    const definitions = projectDefinitions(doc, base, plan, promote);
    if (definitions) base.definitions = definitions;
    return { ...tree, animator: base } as PxDocument;
}

/** A step goes on at its end by `then` — unless a next / previous would pass an end of the flow (no `…OrWrap`, 1.30):
 *  then it stays, finished by its own `whenFinished`. */
function goesOnAtEnd(then: PxActionObject | undefined, stepIndex: number, count: number): boolean {
    if (then === undefined) return false;
    const move = flowStepMoveOf(then.action);
    return !move || flowStepIndexAfter(stepIndex, count, move) !== undefined;
}

const isLeaving = (v: unknown): v is PxWhenLeaving => v === PxWhenLeaving.jump || v === PxWhenLeaving.animateToEnd;
const isStopping = (v: unknown): v is PxStopPlaybackBehavior => v === PxStopPlaybackBehavior.jumpToStart || v === PxStopPlaybackBehavior.animateToStart
    || v === PxStopPlaybackBehavior.jumpToEnd || v === PxStopPlaybackBehavior.animateToEnd || v === PxStopPlaybackBehavior.animateToEndAndBack;
const isTransition = (v: unknown): v is PxStepTransition => isRecord(v);

/** A unit's steps as its flow switch reads them: where each goes at its end (the `flowStep.finished` rules, 1.29), how
 *  it is left (its own `whenLeaving`, else its timeline's), how it is stopped and blends to that frame (its own
 *  `whenStopped` / `stopTransition`, else its timeline's — 1.37), where the flow starts (its flow's `initialStep`), whether
 *  it repeats for ever (its own `iterations`, else its timeline's). A timeline's own steps go nowhere at their end. @internal */
export function switchStepsOf(unit: PxUnit, plan: PxUnitPlan, rules: ReadonlyArray<PxActionRule> = []): Array<PxFlowSwitchStep> {
    const ids = unit.steps.map(s => s.id);
    return unit.steps.map((planned): PxFlowSwitchStep => {
        const step = planned.implied && planned.step.segment === undefined ? undefined : planned.step;
        const wf = planned.implied ? undefined : atEndActionOf(planned.id, rules);
        const move = wf && flowStepMoveOf(wf.action);
        const then: PxFlowSwitchStep['then'] = wf === undefined ? undefined
            : move ? (move.wrap ? { step: move.delta, wrap: true } : { step: move.delta })
            : wf.flowStep !== undefined && ids.includes(wf.flowStep) ? { flowStep: wf.flowStep } : undefined;
        const timeline = plan.timelines[planned.timeline].timeline;
        const iterations = step?.iterations ?? timeline.iterations;
        // how it is left: its own, else its timeline's (1.33), else a cut
        const leaving = isLeaving(step?.whenLeaving) ? step.whenLeaving : isLeaving(timeline.whenLeaving) ? timeline.whenLeaving : PxWhenLeaving.jump;
        const ownStop = step?.whenStopped, ownBlend = step?.stopTransition;
        const stopping = isStopping(ownStop) ? ownStop : isStopping(timeline.whenStopped) ? timeline.whenStopped : undefined;
        const stopTransition = isTransition(ownBlend) ? ownBlend : isTransition(timeline.stopTransition) ? timeline.stopTransition : undefined;
        return {
            id: planned.id,
            then,
            ...(then !== undefined && wf?.transition !== undefined ? { thenTransition: wf.transition } : {}),
            whenLeaving: leaving,
            ...(stopping !== undefined ? { whenStopped: stopping } : {}),
            ...(stopTransition !== undefined ? { stopTransition } : {}),
            initial: planned.initial,
            endless: iterations === 'infinite',
            hasIn: planned.inTransition !== undefined,
            hasOut: planned.outTransition !== undefined,
        };
    });
}

/** The names in the page's lists the file does not have (2026-11-22) — each ignored, with a warning. @internal */
export function unknownRunNames(doc: PxDocument, run: PxRunLists | undefined): Array<{ list: 'flows' | 'timelines'; name: string }> {
    if (!hasRunLists(run)) return [];
    const timelines = timelinesOf(doc);
    const animator = animatorOf(doc);
    const flows = new Set<string>();
    if (isRecord(animator)) for (const f of Array.isArray(animator.flows) ? animator.flows : []) if (isRecord(f) && typeof f.name === 'string') flows.add(f.name);
    const out: Array<{ list: 'flows' | 'timelines'; name: string }> = [];
    for (const name of run?.flows ?? []) if (!flows.has(name)) out.push({ list: 'flows', name });
    for (const name of run?.timelines ?? []) if (!timelines.some(t => t.name === name)) out.push({ list: 'timelines', name });
    return out;
}

/** The `transition` of a running flow (1.34) — its entry's in `animator.flows`; none for the flow with no entry. @internal */
export function flowTransitionOf(doc: PxDocument, flow: string | undefined): PxStepTransition | undefined {
    if (flow === undefined) return undefined;
    const animator = animatorOf(doc);
    const flows = isRecord(animator) && Array.isArray(animator.flows) ? animator.flows : [];
    const entry = flows.find((f): f is Record<string, unknown> => isRecord(f) && f.name === flow);
    const transition = entry?.transition;
    return PxStepTransitionSchema.castOrNull(transition) ?? undefined;
}
