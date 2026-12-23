// @px-area pipeline
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// ============================================================================
// THE CHECKS of timelines, segments, flows and flow steps (2026-11-20; flows 2026-11-22; 1.35 — steps inside their
// flows, segments inside their timelines; kf app/docs/app-design/timeline-first-flows.plan.md). Each is a finding; none
// stops a file from playing — the player keeps the first and goes on. The decisions are the plan's own (`planUnits`,
// `attributeOwnersOf`): what is reported here is what the player does.
//
// | kind | when |
// |---|---|
// | `idDuplicate` | two timelines (also two with no name), two flows, two stories, or two segments of one timeline share a name — the first wins |
// | `referenceNotFound` | a step's `timeline` / `segment` / transition segment, a flow's `initialStep`, an entry's `timeline` / `segment` / `flow` / step, a track's `timeline`, `playByDefault`, a story's flow or timeline names nothing |
// | `timelineShared` | steps of two flows are on one timeline — the first flow keeps it; a story's timeline one of its flows plays — the flow keeps it |
// | `partOfScrollTimeline` | a step plays a part of a scroll timeline (a segment, a transition) — not read; the whole of one is a step |
// | `attributeSplit` | an attribute (a node's transform parts in `animate` count as one; its `effects.transformBy` parts each its own, `transformBy.<part>` — 2026-12-21) is moved by two flows — the first wins |
// | `keyframesWithoutDefault` | plain keyframes in a file whose timelines all have a name — they are no timeline's: not played |
// | `unnamedAmongSeveral` | a timeline with no name in a file with several — it plays as the default one, nothing may name it |
// | `flowUnnamed` | a flow with no name — its steps are not read |
// | `storyUnnamed` | a story with no name — nothing can play it (1.47) |
// | `stepOnDrivenTimeline` | a step on a timeline its `currentTime` moves (1.53) — not read: the variable moves it, no step plays it |
// | `clockKeyNotRead` | a key of the clock (`playbackSpeed`, `delay`, `iterations`, …) on a timeline its `currentTime` moves (1.53) — not read |
//
// Duplicate step names in a flow and a `flow.goTo` naming no step have their own codes (PX1115, PX1114).
// ============================================================================

import { animatorOf } from '../format/PxDocStage';
import { PX_DEFAULT_TIMELINE, PxFlowAction, PxTimelineAction, describeFlowStepKey, flowStepKey, flowStepMoveOf } from '../format/PxAnimatorConstants';
import type { PxDocument } from '../format/PxAnimatorTypes';
import { attributeOwnersOf, planUnits } from './PxUnits';
import { timelinesOf } from './PxTimelineWindows';

/** What {@link timelineIssues} reports. @public @advanced */
export const PxTimelineIssueKind = {
    idDuplicate:             'idDuplicate',
    referenceNotFound:       'referenceNotFound',
    timelineShared:          'timelineShared',
    partOfScrollTimeline:    'partOfScrollTimeline',
    attributeSplit:          'attributeSplit',
    keyframesWithoutDefault: 'keyframesWithoutDefault',
    unnamedAmongSeveral:     'unnamedAmongSeveral',
    flowUnnamed:             'flowUnnamed',
    storyUnnamed:            'storyUnnamed',
    stepOnDrivenTimeline:    'stepOnDrivenTimeline',
    clockKeyNotRead:         'clockKeyNotRead',
} as const;
/** @public @advanced */
export type PxTimelineIssueKind = typeof PxTimelineIssueKind[keyof typeof PxTimelineIssueKind];

/** One finding — structured, so a caller decides on `kind`, never on text. @public @advanced */
export interface PxTimelineIssue {
    readonly kind: PxTimelineIssueKind;
    /** The list the name is in (`timelines`, `flows`, `stories`, `segments`), or the reference's field (`timeline`, `segment`, `step`, `flow`, `story`). */
    readonly key?: string;
    /** The name: the repeated one, the one named, the shared timeline (`PX_DEFAULT_TIMELINE`, '', for the timeline with no name). */
    readonly id?: string;
    /** Where: a step (`flow › step`), a rule's action, an element's id, a timeline, a story, `playByDefault`. */
    readonly at?: string;
    /** The attribute (`attributeSplit`, `keyframesWithoutDefault`). */
    readonly attribute?: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Where a finding of the file's choice is (`PxTimelineIssue.at`) — the key's own name. */
const PLAY_BY_DEFAULT = 'playByDefault';
const listOf = (v: unknown): Array<Record<string, unknown>> => Array.isArray(v) ? v.filter(isRecord) : [];
const nameOf = (v: Record<string, unknown>): string | undefined => typeof v.name === 'string' ? v.name : undefined;
/** The keys of a time timeline only its clock reads — none is read once its `currentTime` moves it (1.53). */
const CLOCK_KEYS: ReadonlyArray<string> = ['playbackSpeed', 'delay', 'iterations', 'iterationDirection', 'whenStopped', 'jumpTransition',
    'whenOutOfView', 'whenFinished', 'inViewThreshold', 'inViewDebounce', 'segments'];

// @px-importance important
/** Every finding in a document (its authored form, a version-current one). An empty list is a clean file.
 *  @public @advanced */
export function timelineIssues(doc: PxDocument): Array<PxTimelineIssue> {
    const animator = animatorOf(doc);
    if (!isRecord(animator)) return [];
    const issues: Array<PxTimelineIssue> = [];
    const rawTimelines = listOf(animator.timelines);
    const flows = listOf(animator.flows);

    // repeated names — timelines (two with no name are two default ones), flows, a timeline's segments; a repeated step
    // name in a flow is PX1115. Several timelines: every one is named (2026-11-26) — one with no name still plays
    if (rawTimelines.length > 1 && rawTimelines.some(t => nameOf(t) === undefined)) {
        issues.push({ kind: PxTimelineIssueKind.unnamedAmongSeveral, key: 'timelines', id: PX_DEFAULT_TIMELINE });
    }
    const seenTimelines = new Set<string>();
    for (const t of rawTimelines) {
        const name = nameOf(t) ?? PX_DEFAULT_TIMELINE;
        if (seenTimelines.has(name)) issues.push({ kind: PxTimelineIssueKind.idDuplicate, key: 'timelines', id: name });
        seenTimelines.add(name);
        const seenSegments = new Set<string>();
        for (const seg of listOf(t.segments)) {
            const s = nameOf(seg);
            if (s === undefined) continue;
            if (seenSegments.has(s)) issues.push({ kind: PxTimelineIssueKind.idDuplicate, key: 'segments', id: s, at: name });
            seenSegments.add(s);
        }
    }
    const seenFlows = new Set<string>();
    for (const f of flows) {
        const name = nameOf(f);
        if (name === undefined || name === '') { issues.push({ kind: PxTimelineIssueKind.flowUnnamed, key: 'flows' }); continue; }
        if (seenFlows.has(name)) issues.push({ kind: PxTimelineIssueKind.idDuplicate, key: 'flows', id: name });
        seenFlows.add(name);
    }
    const stories = listOf(animator.stories);
    const seenStories = new Set<string>();
    for (const s of stories) {
        const name = nameOf(s);
        if (name === undefined || name === '') { issues.push({ kind: PxTimelineIssueKind.storyUnnamed, key: 'stories' }); continue; }
        if (seenStories.has(name)) issues.push({ kind: PxTimelineIssueKind.idDuplicate, key: 'stories', id: name });
        seenStories.add(name);
    }

    const timelines = timelinesOf(doc);
    // a timeline its `currentTime` moves (1.53): the clock's keys are not read
    for (const t of timelines) {
        if (!t.driven) continue;
        for (const key of CLOCK_KEYS) {
            const value = t.timeline[key];
            if (value !== undefined && !(Array.isArray(value) && value.length === 0)) issues.push({ kind: PxTimelineIssueKind.clockKeyNotRead, key, id: t.name });
        }
    }
    const hasDefault = timelines.some(t => t.isDefault);
    const timelineNames = new Set(timelines.map(t => t.name));
    // none (or an empty name): the timeline with no name — 1.36, no `default` word
    const timelineOf = (ref: unknown) => ref === undefined || ref === PX_DEFAULT_TIMELINE ? timelines.find(x => x.isDefault)
        : typeof ref === 'string' ? timelines.find(x => x.name === ref) : undefined;
    const hasSegment = (timeline: { timeline: Record<string, unknown> } | undefined, name: string): boolean =>
        !!timeline && listOf(timeline.timeline.segments).some(seg => nameOf(seg) === name);
    const stepKeys = new Set<string>();
    for (const f of flows) for (const st of listOf(f.steps)) { const fn = nameOf(f), sn = nameOf(st); if (fn && sn) stepKeys.add(flowStepKey(fn, sn)); }
    const notFound = (key: string, id: string, at?: string): void => { issues.push({ kind: PxTimelineIssueKind.referenceNotFound, key, id, at }); };

    // the steps: their material and the scroll rule — the segment (on the step's timeline; a part of a scroll timeline is
    // not played)
    for (const f of flows) {
        const flow = nameOf(f);
        if (flow === undefined) continue;
        for (const step of listOf(f.steps)) {
            const at = describeFlowStepKey(flowStepKey(flow, nameOf(step) ?? ''));
            const own = typeof step.timeline === 'string' ? step.timeline : undefined;
            const t = timelineOf(own);
            if (!t) { notFound('timeline', own ?? PX_DEFAULT_TIMELINE, at); continue; }
            if (t.driven) { issues.push({ kind: PxTimelineIssueKind.stepOnDrivenTimeline, id: t.name, at }); continue; }
            const ref = step.segment;
            if (typeof ref === 'string') {
                if (!hasSegment(t, ref)) notFound('segment', ref, at);
                else if (t.scroll) issues.push({ kind: PxTimelineIssueKind.partOfScrollTimeline, id: t.name, at });
            }
        }
        // where it starts: one of its steps
        const start = typeof f.initialStep === 'string' ? f.initialStep : undefined;
        if (start !== undefined && !stepKeys.has(flowStepKey(flow, start))) notFound('initialStep', start, flow);
    }

    // the entries' references (1.35: a step is `{ flow, step }`, a segment `{ timeline, segment }`)
    for (const entry of listOf(animator.actions)) {
        const action = typeof entry.name === 'string' ? entry.name : undefined;
        const args = isRecord(entry.with) ? entry.with : {};
        const when = isRecord(entry.when) ? entry.when : {};
        const ref = isRecord(when.flowStep) ? when.flowStep : undefined;
        if (ref) {
            const fn = typeof ref.flow === 'string' ? ref.flow : '', sn = typeof ref.step === 'string' ? ref.step : '';
            if (!stepKeys.has(flowStepKey(fn, sn))) notFound('flowStep', describeFlowStepKey(flowStepKey(fn, sn)), action);
        }
        if (typeof args.timeline === 'string' && !timelineNames.has(args.timeline)) notFound('timeline', args.timeline, action);
        if (action === PxTimelineAction.playSegment && typeof args.segment === 'string') {
            const t = typeof args.timeline === 'string' ? timelineOf(args.timeline) : timelines[0];
            if (t && !hasSegment(t, args.segment)) notFound('segment', args.segment, action);
        }
        if (action !== undefined && (action === PxFlowAction.goTo || flowStepMoveOf(action))) {
            if (typeof args.flow !== 'string' || !seenFlows.has(args.flow)) notFound('flow', typeof args.flow === 'string' ? args.flow : '', action);
        }
    }

    // what plays (1.47): the stories' members and the one choice name what the file has
    for (const s of stories) {
        const at = nameOf(s);
        for (const f of Array.isArray(s.flows) ? s.flows : []) if (typeof f === 'string' && !seenFlows.has(f)) notFound('flow', f, at);
        for (const t of Array.isArray(s.timelines) ? s.timelines : []) if (typeof t === 'string' && !timelineNames.has(t)) notFound('timeline', t, at);
    }
    const pick = isRecord(animator.playByDefault) ? animator.playByDefault : undefined;
    if (pick) {
        if (typeof pick.story === 'string' && !seenStories.has(pick.story)) notFound('story', pick.story, PLAY_BY_DEFAULT);
        if (typeof pick.flow === 'string' && !seenFlows.has(pick.flow)) notFound('flow', pick.flow, PLAY_BY_DEFAULT);
        if (typeof pick.timeline === 'string' && !timelineNames.has(pick.timeline)) notFound('timeline', pick.timeline, PLAY_BY_DEFAULT);
    }

    // the tracks' references, and plain keyframes with no default timeline to be on
    const visit = (node: unknown): void => {
        if (!isRecord(node)) return;
        const element = typeof node.id === 'string' ? node.id : undefined;
        if (isRecord(node.animate)) {
            for (const [attribute, entry] of Object.entries(node.animate)) {
                if (!isRecord(entry)) continue;
                if (!hasDefault && entry.kind === undefined && Array.isArray(entry.keyframes) && entry.keyframes.length > 0) {
                    issues.push({ kind: PxTimelineIssueKind.keyframesWithoutDefault, at: element, attribute });
                }
                for (const track of listOf(entry.byTimeline)) {
                    if (typeof track.timeline === 'string' && (track.timeline === PX_DEFAULT_TIMELINE || !timelineNames.has(track.timeline))) notFound('timeline', track.timeline, element);
                }
            }
        }
        if (Array.isArray(node.children)) node.children.forEach(visit);
    };
    visit(doc);

    // what the plan keeps first — a timeline two flows use, an attribute two flows move
    const plan = planUnits(doc);
    if (plan) {
        for (const d of plan.droppedSteps) issues.push({ kind: PxTimelineIssueKind.timelineShared, id: plan.timelines[d.timeline].name, at: describeFlowStepKey(d.flowStep) });
        for (const claim of attributeOwnersOf(doc, plan)) {
            if (claim.units.length < 2) continue;
            const at = typeof claim.node?.id === 'string' ? claim.node.id : claim.element;
            issues.push({ kind: PxTimelineIssueKind.attributeSplit, at, attribute: claim.attribute });
        }
    }
    return issues;
}
