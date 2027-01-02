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
// | `idDuplicate` | two timelines (also two with no name), two flows, two streams of one flow, or two segments of one timeline share a name — the first wins |
// | `referenceNotFound` | a step's `timeline` / `segment` / `flow`, a stream's `initialStep` (a step of its own), an entry's `timeline` / `segment` / `flow` / `stream` / step / Entry, a track's `timeline`, `playByDefault` names nothing |
// | `timelineShared` | two streams are on one timeline, by a step or whole (1.58) — the first stream keeps it |
// | `partOfScrollTimeline` | a step plays a part of a scroll timeline (a segment, a transition) — not read |
// | `attributeSplit` | an attribute (a node's transform parts in `animate` count as one; its `effects.transformBy` parts each its own, `transformBy.<part>` — 2026-12-21) is moved by two streams — the first wins |
// | `keyframesWithoutDefault` | plain keyframes in a file whose timelines all have a name — they are no timeline's: not played |
// | `unnamedAmongSeveral` | a timeline with no name in a file with several — it plays as the default one, nothing may name it |
// | `flowUnnamed` | a flow with no name — its steps are not read |
// | `flowWithoutStream` | a flow with no stream — it plays nothing (1.54) |
// | `streamUnnamed` | a stream of steps with no name — it is not read (1.54) |
// | `streamNotNamed` | a `flow.next` / `flow.previous` … that names no stream of a flow with several — it moves nothing (1.54) |
// | `stepOnDrivenTimeline` | a step on a timeline that the scrolling or its `currentTime` moves (1.58): nothing starts or ends it, so it is no step — it is a stream by itself, `{ "timeline": … }`. The whole of one, alone in its stream, plays as it did (the spelling until 1.58) |
// | `streamOnClockTimeline` | a stream that is a timeline (1.58), on one a clock moves — not played: that is a step's |
// | `streamPlaysTwoThings` | a stream with a `timeline` and steps (1.58) — it is the timeline, the steps are not read |
// | `holdsScreenTwice` | a second timeline of one flow with `holdOnScreen` (1.58) — the picture is held once for each, one inside the other |
// | `clockKeyNotRead` | a key of the clock (`playbackSpeed`, `iterations`, …) on a timeline its `currentTime` moves (1.53) — not read |
// | `flowPlaysItself` | a step plays the flow it is in, straight or through other flows (1.56) — the step is not read |
// | `flowPlayedTwice` | steps of two streams that can be on at one time play one flow (1.56) — the first stream's do, the others are not read |
// | `stepPlaysTwoThings` | a step names a flow and a timeline or a segment (1.56) — it plays the flow |
// | `streamCannotBePlayed` | a stream on a scroll timeline, or one a variable moves — by a step (1.56) or whole (1.58) — in a flow that a step plays — it does not play there |
// | `iterationsNotWhole` | a timeline's or a segment's `iterations` that end inside a pass (1.5) — rounded up |
//
// Duplicate step names in a flow and a `flow.goTo` naming no step have their own codes (PX1115, PX1114).
// ============================================================================

import { animatorOf } from '../format/PxDocStage';
import { PX_DEFAULT_TIMELINE, PxFlowAction, PxTimelineAction, describeFlowStepKey, flowEntryKey, flowStepKey, isFlowPlayedAround, flowStepMoveOf, isPartOfPass, isTimelineStream } from '../format/PxAnimatorConstants';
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
    flowWithoutStream:       'flowWithoutStream',
    streamUnnamed:           'streamUnnamed',
    streamNotNamed:          'streamNotNamed',
    stepOnDrivenTimeline:    'stepOnDrivenTimeline',
    clockKeyNotRead:         'clockKeyNotRead',
    iterationsNotWhole:      'iterationsNotWhole',
    flowPlaysItself:         'flowPlaysItself',
    flowPlayedTwice:         'flowPlayedTwice',
    stepPlaysTwoThings:      'stepPlaysTwoThings',
    streamCannotBePlayed:    'streamCannotBePlayed',
    streamOnClockTimeline:   'streamOnClockTimeline',
    streamPlaysTwoThings:    'streamPlaysTwoThings',
    holdsScreenTwice:        'holdsScreenTwice',
} as const;
/** @public @advanced */
export type PxTimelineIssueKind = typeof PxTimelineIssueKind[keyof typeof PxTimelineIssueKind];

/** One finding — structured, so a caller decides on `kind`, never on text. @public @advanced */
export interface PxTimelineIssue {
    readonly kind: PxTimelineIssueKind;
    /** The list the name is in (`timelines`, `flows`, `streams`, `segments`), or the reference's field (`timeline`, `segment`, `step`, `flow`, `stream`, `entry`). */
    readonly key?: string;
    /** The name: the repeated one, the one named, the shared timeline (`PX_DEFAULT_TIMELINE`, '', for the timeline with no name). */
    readonly id?: string;
    /** Where: a step (`flow › step`), an action's action, an element's id, a timeline, a flow, `playByDefault`. */
    readonly at?: string;
    /** The attribute (`attributeSplit`, `keyframesWithoutDefault`). */
    readonly attribute?: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Where a finding of the file's choice is (`PxTimelineIssue.at`) — the key's own name. */
const PLAY_BY_DEFAULT = 'playByDefault';
const listOf = (v: unknown): Array<Record<string, unknown>> => Array.isArray(v) ? v.filter(isRecord) : [];
const nameOf = (v: Record<string, unknown>): string | undefined => typeof v.name === 'string' ? v.name : undefined;
/** Whether a scroll timeline holds the picture in place while the page scrolls on. */
const holdsScreen = (timeline: Readonly<Record<string, unknown>>): boolean => timeline.holdOnScreen !== undefined && timeline.holdOnScreen !== false;
/** The keys of a time timeline only its clock reads — none is read once its `currentTime` moves it (1.53). */
const CLOCK_KEYS: ReadonlyArray<string> = ['playbackSpeed', 'iterations', 'iterationDirection', 'jumpTransition', 'whenFinished', 'segments'];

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
        if (isPartOfPass(t.iterations)) issues.push({ kind: PxTimelineIssueKind.iterationsNotWhole, key: 'iterations', id: name });
        const seenSegments = new Set<string>();
        for (const seg of listOf(t.segments)) {
            const s = nameOf(seg);
            if (s === undefined) continue;
            if (isPartOfPass(seg.iterations)) issues.push({ kind: PxTimelineIssueKind.iterationsNotWhole, key: 'iterations', id: s, at: name });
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
    // the streams (1.54): each named, once in its flow — a flow with none plays nothing; those that are a timeline by themselves apart (1.58)
    const streams: Array<{ readonly flow: string; readonly stream: Record<string, unknown> }> = [];
    const timelineStreams: Array<{ readonly flow: string; readonly timeline: string }> = [];
    for (const f of flows) {
        const flow = nameOf(f);
        if (flow === undefined || flow === '') continue;
        const own = listOf(f.streams);
        if (!own.length) issues.push({ kind: PxTimelineIssueKind.flowWithoutStream, key: 'streams', id: flow });
        const seen = new Set<string>();
        for (const stream of own) {
            if (isTimelineStream(stream)) {
                timelineStreams.push({ flow, timeline: stream.timeline });
                if (listOf(stream.steps).length) issues.push({ kind: PxTimelineIssueKind.streamPlaysTwoThings, id: stream.timeline, at: flow });
                continue;
            }
            const name = nameOf(stream);
            if (name === undefined || name === '') { issues.push({ kind: PxTimelineIssueKind.streamUnnamed, key: 'streams', at: flow }); continue; }
            if (seen.has(name)) { issues.push({ kind: PxTimelineIssueKind.idDuplicate, key: 'streams', id: name, at: flow }); continue; }
            seen.add(name);
            streams.push({ flow, stream });
        }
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
    for (const { flow, stream } of streams) for (const st of listOf(stream.steps)) { const sn = nameOf(st); if (sn) stepKeys.add(flowStepKey(flow, sn)); }
    const notFound = (key: string, id: string, at?: string): void => { issues.push({ kind: PxTimelineIssueKind.referenceNotFound, key, id, at }); };

    /** The streams whose steps play a flow (1.56), in the file's order. */
    const playedBy = new Map<string, Array<{ readonly flow: string; readonly stream: Record<string, unknown> }>>();
    /** Two flows that can be on at one time: one flow of the file plays both, or is one of them. */
    const areEverTogether = (a: string, b: string): boolean => [...seenFlows].some(root => isFlowPlayedAround(flows, root, a) && isFlowPlayedAround(flows, root, b));

    // the steps: their material and the scroll rule — the segment (on the step's timeline; a part of a scroll timeline is
    // not played)
    for (const { flow, stream } of streams) {
        const steps = listOf(stream.steps);
        for (const step of steps) {
            const at = describeFlowStepKey(flowStepKey(flow, nameOf(step) ?? ''));
            // it plays a flow (1.56): one of the file, not around itself, and no other stream's
            if (typeof step.flow === 'string' && step.flow !== '') {
                const plays = step.flow;
                if (step.timeline !== undefined || step.segment !== undefined) issues.push({ kind: PxTimelineIssueKind.stepPlaysTwoThings, id: plays, at });
                const players = playedBy.get(plays) ?? [];
                if (!seenFlows.has(plays)) notFound('flow', plays, at);
                else if (isFlowPlayedAround(flows, plays, flow)) issues.push({ kind: PxTimelineIssueKind.flowPlaysItself, id: plays, at });
                else if (players.some(p => p.stream !== stream && areEverTogether(p.flow, flow))) issues.push({ kind: PxTimelineIssueKind.flowPlayedTwice, id: plays, at });
                else playedBy.set(plays, [...players, { flow, stream }]);
                continue;
            }
            const own = typeof step.timeline === 'string' ? step.timeline : undefined;
            const t = timelineOf(own);
            if (!t) { notFound('timeline', own ?? PX_DEFAULT_TIMELINE, at); continue; }
            const ref = step.segment;
            if (t.driven || (t.scroll && typeof ref !== 'string')) { issues.push({ kind: PxTimelineIssueKind.stepOnDrivenTimeline, id: t.name, at }); continue; }
            if (typeof ref === 'string') {
                if (!hasSegment(t, ref)) notFound('segment', ref, at);
                else if (t.scroll) issues.push({ kind: PxTimelineIssueKind.partOfScrollTimeline, id: t.name, at });
            }
        }
        // where it starts: one of its steps
        const start = typeof stream.initialStep === 'string' ? stream.initialStep : undefined;
        if (start !== undefined && !steps.some(st => nameOf(st) === start)) notFound('initialStep', start, flow + ' › ' + String(nameOf(stream)));
    }

    // the timelines that are streams by themselves (1.58): one no clock moves, in a flow that no step plays
    for (const { flow, timeline } of timelineStreams) {
        const t = timelineOf(timeline);
        if (!t) notFound('timeline', timeline, flow);
        else if (!t.scroll && !t.driven) issues.push({ kind: PxTimelineIssueKind.streamOnClockTimeline, id: t.name, at: flow });
        else if (playedBy.has(flow)) issues.push({ kind: PxTimelineIssueKind.streamCannotBePlayed, id: t.name, at: flow });
    }
    // the picture is held on screen by one timeline of a flow (1.58)
    for (const flow of seenFlows) {
        const inOrder = [...streams.filter(s => s.flow === flow).flatMap(s => listOf(s.stream.steps).filter(step => step.flow === undefined).map(step => timelineOf(step.timeline))),
            ...timelineStreams.filter(s => s.flow === flow).map(s => timelineOf(s.timeline))];
        const holding = [...new Set(inOrder.filter(t => t?.scroll && holdsScreen(t.timeline)).map(t => t?.name ?? ''))];
        for (const id of holding.slice(1)) issues.push({ kind: PxTimelineIssueKind.holdsScreenTwice, id, at: flow });
    }

    // a flow a step plays (1.56): the scrolling and the variables follow no step
    for (const { flow, stream } of streams) {
        if (!playedBy.has(flow)) continue;
        for (const step of listOf(stream.steps)) {
            const t = typeof step.flow === 'string' ? undefined : timelineOf(typeof step.timeline === 'string' ? step.timeline : undefined);
            if (t?.scroll || t?.driven) { issues.push({ kind: PxTimelineIssueKind.streamCannotBePlayed, id: String(nameOf(stream)), at: flow }); break; }
        }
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
        // a stream's Entry (1.55): a flow of the file and a stream of it — left out: its only one
        const entryRef = isRecord(when.entry) ? when.entry : undefined;
        if (entryRef) {
            const own = streams.filter(s => s.flow === entryRef.flow);
            if (typeof entryRef.stream === 'string' ? !own.some(s => nameOf(s.stream) === entryRef.stream) : own.length !== 1) {
                notFound('entry', describeFlowStepKey(flowEntryKey(String(entryRef.flow ?? ''), typeof entryRef.stream === 'string' ? entryRef.stream : '')), action);
            }
        }
        if (typeof args.timeline === 'string' && !timelineNames.has(args.timeline)) notFound('timeline', args.timeline, action);
        if (action === PxTimelineAction.playSegment && typeof args.segment === 'string') {
            const t = typeof args.timeline === 'string' ? timelineOf(args.timeline) : timelines[0];
            if (t && !hasSegment(t, args.segment)) notFound('segment', args.segment, action);
        }
        if (action !== undefined && (action === PxFlowAction.goTo || flowStepMoveOf(action))) {
            if (typeof args.flow !== 'string' || !seenFlows.has(args.flow)) notFound('flow', typeof args.flow === 'string' ? args.flow : '', action);
            // a move names its stream when the flow has several (1.54) — else it moves nothing
            else if (action !== PxFlowAction.goTo && args.stream === undefined && streams.filter(s => s.flow === args.flow).length > 1) {
                issues.push({ kind: PxTimelineIssueKind.streamNotNamed, key: 'stream', id: args.flow, at: action });
            }
        } else if (typeof args.flow === 'string' && !seenFlows.has(args.flow)) notFound('flow', args.flow, action);
        if (typeof args.stream === 'string' && !streams.some(s => nameOf(s.stream) === args.stream && (typeof args.flow !== 'string' || s.flow === args.flow))) notFound('stream', args.stream, action);
    }

    // what plays: a flow of the file
    if (typeof animator.playByDefault === 'string' && !seenFlows.has(animator.playByDefault)) notFound('flow', animator.playByDefault, PLAY_BY_DEFAULT);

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

    // what the plan keeps first — a timeline two streams use, an attribute two streams move
    const plan = planUnits(doc);
    if (plan) {
        for (const d of plan.droppedSteps) issues.push({ kind: PxTimelineIssueKind.timelineShared, id: plan.timelines[d.timeline].name, at: d.inFlow ?? describeFlowStepKey(d.flowStep) });
        for (const claim of attributeOwnersOf(doc, plan)) {
            // two that never play at one time each move it (1.56)
            if (claim.units.length === claim.owners.length) continue;
            const at = typeof claim.node?.id === 'string' ? claim.node.id : claim.element;
            issues.push({ kind: PxTimelineIssueKind.attributeSplit, at, attribute: claim.attribute });
        }
    }
    return issues;
}
