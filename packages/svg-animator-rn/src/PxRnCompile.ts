// @px-area pipeline
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// From the file to what the component draws: the document flattened once (`compileDocument`), then one CONTENT per step of the
// stream that plays (`contentOf`) — its document, its sampled tracks, what `show` shows.

import {
    applyAnimatorConfig, getAnimatorConfig, prepareDocument, PxDiagnosticCode, PxDiagnosticKind, PxDocStage, PxPlaybackDirection, PxTimelineEngine,
    PxWhenFinished, PxWhenIdle, type PxDiagnostics, type PxDocument, type PxNode, type PxPlaybackOverrideInput,
} from '@pixodesk/svg-animator-core';
import {
    applyPlaybackOverride, attributeOwnersOf, controlModeTakesOverTrigger, duplicateFlowStepIds, flowNameOfUnit, flowStepReferenceIssues, planUnits,
    PxControlMode, PxPlaybackWorld, resolvePlaybackWorld, showNowOf, stepDocumentOf, timelineIssues, unknownRunNames, withoutTriggerDriver,
    type PxRunLists, type PxShowNow, type PxUnitPlan,
} from '@pixodesk/svg-animator-core/engine';
import {
    carryPrep, describeFlowStepKey, isScrollTimeline, leadUnitOf, reportDocumentDiagnostics, reportDocumentProblems, validateDeprecatedTransformChannels,
    validatePathCommands,
} from '@pixodesk/svg-animator-core/internal';
import { openClosedTextPathTargets } from './PxRnSafety';
import { compileTracks, type PxCompiledTracks } from './PxRnTracks';

/** A document ready to play. @internal */
export interface PxRnCompiled {
    /** Flattened, with ids of its own — null when compilation failed. */
    readonly doc: PxDocument | null;
    readonly error: Error | null;
    /** The streams of the document — React Native plays the first that runs; absent: the document's one timeline, as it is. */
    readonly plan?: PxUnitPlan;
    /** What the `playback` prop drives: one pass, or a loop. */
    readonly world: PxPlaybackWorld;
}

/** What is on screen: one step of the stream that plays. A new object only when something to draw changed. @internal */
export interface PxRnContent {
    readonly doc: PxDocument | null;
    readonly tracks: PxCompiledTracks;
    /** The steps and the material current now — what `show` reads; absent: a document with no plan. */
    readonly show?: PxShowNow;
    readonly error: Error | null;
}

/** Playable-but-empty tracks, so a failed compile still satisfies every hook
 *  below it — React forbids skipping hooks on an error path. */
const EMPTY_TRACKS: PxCompiledTracks = {
    duration: 1, iterations: 1, direction: PxPlaybackDirection.normal, delay: 0,
    fill: 'forwards', resetOnFinish: false, stepMs: 1, sampleCount: 2, elements: [],
};

/** What a compile depends on beside the document. @internal */
export interface PxRnCompileOptions {
    readonly overrides: PxPlaybackOverrideInput;
    readonly mode: PxControlMode;
    readonly run: PxRunLists;
    /** react-native-svg is backed by native views (not the DOM of react-native-web). */
    readonly native: boolean;
    readonly diag: PxDiagnostics;
}

// @px-importance important
/** Flattens and plans a document. A malformed one must not take the host screen down: it is reported once, as an error, and
 *  comes back with `error`. @internal */
export function compileDocument(doc: PxDocument, o: PxRnCompileOptions): PxRnCompiled {
    try {
        return compile(doc, o);
    } catch (e) {
        const error = e instanceof Error ? e : new Error(String(e));
        o.diag.error(PxDiagnosticKind.internal, PxDiagnosticCode.rnCompileFailed, error);
        return { doc: null, error, world: PxPlaybackWorld.oneShot };
    }
}

function compile(doc: PxDocument, { overrides, mode, run, native, diag }: PxRnCompileOptions): PxRnCompiled {
    // Migrate + check ONCE — the same `checked` stage and reporting as the web player's entry.
    const onProblems = (problems: Parameters<typeof reportDocumentProblems>[0]) => reportDocumentProblems(problems, diag);
    doc = prepareDocument(doc, { stage: PxDocStage.checked, onProblems });
    // §6: per-key transform channels still play (old migrated files), but are named as deprecated
    for (const w of validateDeprecatedTransformChannels(doc)) diag.warn(PxDiagnosticKind.document, PxDiagnosticCode.deprecatedTransformChannel, w);
    for (const w of validatePathCommands(doc)) diag.warn(PxDiagnosticKind.document, PxDiagnosticCode.unsupportedPathCommands, w);
    // The whole-document boundary diagnostic — see the note in the web player's entry; through the channel.
    reportDocumentDiagnostics(doc, '[SvgAnimationPlayer]', diag);
    for (const issue of timelineIssues(doc)) diag.warn(PxDiagnosticKind.document, PxDiagnosticCode.timelineIssue, issue);

    // The per-instance override, applied to the WIRE document BEFORE anything reads the
    // config — `materializeAllInTree` samples motion paths against `duration`, so a later
    // patch would be read by none of the pipeline. Same call, same rules, on every surface.
    const overridden = applyPlaybackOverride(doc, overrides);
    for (const w of overridden.warnings) diag.warn(PxDiagnosticKind.usage, PxDiagnosticCode.timelineOverrideIgnored, w);
    doc = overridden.doc;
    // a control prop drives: the file's own entries are not heard — the EMPTY list goes on AFTER the caller's override
    if (controlModeTakesOverTrigger(mode)) doc = withoutTriggerDriver(doc);

    // §10 / D5: in the play tier's ONE-SHOT world the pose contract beats the file's rest poses — pin
    // both sides (the first frame before, the last frame after), so the held poses are the same on
    // every file (a `whenFinished: jumpToStart` document would otherwise revert to its static attrs).
    const world = resolvePlaybackWorld((getAnimatorConfig(doc) || {}).iterations);
    if (mode === PxControlMode.playback && world === PxPlaybackWorld.oneShot) {
        doc = applyAnimatorConfig(doc, { timeline: { whenIdle: PxWhenIdle.firstFrame, whenFinished: PxWhenFinished.hold } }).doc;
    }

    // `native` = the FULLY-FLATTENED materialization: effects + loops +
    // sampled motion paths + animated `<use>` inlined into real `<g>`
    // clones + orphaned defs pruned. That last part is why RN must not use
    // the `js` flavor: the frame loop keeps `<use href="#animatedTarget">`
    // live references, which only work because the DOM propagates
    // attribute writes through `<use>` shadow trees. react-native-svg has
    // no such live propagation, so an animated `<use>` would render frozen.
    // Through the shared staged pipeline: version-migrated → resolved → plain.
    let prepared: PxDocument = prepareDocument(doc, { engine: PxTimelineEngine.native, onProblems });   // only the override's own values can still need repair

    // Sidestep a react-native-svg NATIVE crash (see PxRnSafety). Guarded on
    // the platform because the DOM renders this case correctly and the web
    // document must stay exactly as the core pipeline produced it.
    // It edits textPath targets only — the animator config is untouched, so the stamp carries over.
    if (native) {
        prepared = carryPrep(prepared, openClosedTextPathTargets(prepared as PxNode) as PxDocument);
    }

    prepared = prepareDocument(prepared, { engine: PxTimelineEngine.native, freshIds: true });

    // the step checks, once for the whole file — as the web player's
    const config = getAnimatorConfig(prepared);
    for (const key of duplicateFlowStepIds(config?.flows)) diag.warn(PxDiagnosticKind.document, PxDiagnosticCode.flowStepIdDuplicate, describeFlowStepKey(key));
    if (config) for (const issue of flowStepReferenceIssues(config)) diag.warn(PxDiagnosticKind.document, PxDiagnosticCode.flowStepNotFound,
        { ...issue, target: describeFlowStepKey(issue.target), ids: issue.ids.map(describeFlowStepKey) });

    // streams (1.54): React Native plays ONE — the first that runs; the others are named once
    for (const unknown of unknownRunNames(prepared, run)) diag.warn(PxDiagnosticKind.usage, PxDiagnosticCode.runListNameUnknown, unknown.list, unknown.name);
    const all = planUnits(prepared, run);
    if (all && all.units.length > 1) diag.warn(PxDiagnosticKind.host, PxDiagnosticCode.rnPlaysOneFlow, all.units.filter((_, i) => i !== leadUnitOf(all)).map(u => u.stream ?? flowNameOfUnit(all, u)));
    const plan = all && withLeadFirst(all);
    // the scrolling is not followed here: started, such a timeline plays by the clock
    if (plan?.units.length ? plan.units[0].scroll : config && isScrollTimeline(config)) diag.warn(PxDiagnosticKind.host, PxDiagnosticCode.rnNotPossible, { timeline: 'scroll' });
    return { doc: prepared, error: null, world, ...(plan?.units.length ? { plan } : {}) };
}

/** The plan with the unit that plays here first — a flow's timeline that no clock moves, standing before its steps (1.58), gives way. */
function withLeadFirst(plan: PxUnitPlan): PxUnitPlan {
    const lead = leadUnitOf(plan);
    return lead === 0 ? plan : { ...plan, units: [plan.units[lead]] };
}

/** What step `stepIndex` of the stream that plays draws (none planned: the document). @internal */
export function contentOf(compiled: PxRnCompiled, stepIndex: number, native: boolean): PxRnContent {
    const { doc, plan, error } = compiled;
    if (!doc) return { doc: null, tracks: EMPTY_TRACKS, error };
    if (!plan) return { doc, tracks: compileTracks(doc, { native }), error: null };
    const stepDoc = stepDocumentOf(doc, plan, 0, stepIndex, attributeOwnersOf(doc, plan));
    return { doc: stepDoc, tracks: compileTracks(stepDoc, { native }), show: showNowOf(plan, [[plan.units[0].steps[stepIndex].id]]), error: null };
}
