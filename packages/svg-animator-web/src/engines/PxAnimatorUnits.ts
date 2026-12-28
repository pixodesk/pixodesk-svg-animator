// @px-area engine
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// ============================================================================
// FLOWS ON THE WEB (2026-11-22; units 2026-11-20) — the units of core's `planUnits`, side by side over the same rendered
// picture. Each unit is ONE flow switch (core `createFlowSwitch`): its current step is bound like a one-timeline file
// (`bindWithEngineChoice`, its own triggers off), and the flow wires the unit's triggers and gate ONCE over the switch.
//
// | the player's | does |
// |---|---|
// | `timeline` buttons and speed | every unit a clock drives |
// | `timeline` reads and seeks | the FIRST unit (in run order) — its current step's playback |
// | `getTimeline(name?)` | the unit that plays that timeline (no name: the timeline with no name — 1.36, no `default` word) |
// | `flow` · `getFlow(name?)` (1.54) | buttons — every stream of the flow; `goTo` — the stream that holds the step; `getStream(name)` — one stream; `next` … — its only one |
// | playback events | the first unit's only; every unit tells `onFlowStepChange` |
// | `effects.showIn` (1.31) | `PxShowInWeb`: applied at bind and on every change of step, in any unit |
// | the player's own entries (`variable.set`, `timeline.playSegment`) | `wirePlayerActions` — once per build, wired BEFORE the units' triggers (2026-12-21) |
// | a step limit (`when.flowStep`) | read from every flow that plays (`PxStepsView`), whoever hears the entry (2026-12-21) |
// | a step's moments — its start (1.50), its end | every listener hears every FLOW's (`PxStepsView`); a start while the units are wired is told once all listen |
// | a timeline its `currentTime` moves (1.53) | its own unit, always: no triggers, not in the buttons; it stands at `currentTime` from its bind; the page's buttons on it warn (PX1510), its seeks act |
// ============================================================================

import { PX_DEFAULT_TIMELINE, PxDiagnosticCode, PxDiagnosticKind, getAnimatorConfig, type PxDocument, type PxFlowHandle, type PxStreamHandle, type PxTimelineControls, type PxTimelineHandle } from '@pixodesk/svg-animator-core';
import {
    attributeOwnersOf, createFlowSwitch, stepsOfWindowSource, duplicateFlowStepIds, isConditionTrue, flowNameOfUnit, flowStepReferenceIssues, flowWindowDocumentOf, forwardPlaybackControls, planUnits, PxFlowLegKind, PxPlaybackWrite, shouldBlendFinish, showInTargetsOf, showNowOf, stepDocumentOf, switchStepsOf, unitConfigOf, unknownRunNames, type PxAttributeClaim, type PxFlowStepInfo, type PxFlowSwitch, type PxFlowSwitchControls, type PxFlowWindowRequest, type PxFlowWindowSource, type PxRunLists, type PxShowNow, type PxUnitPlan, type PxWindowSource,
} from '@pixodesk/svg-animator-core/engine';
import { describeFlowStepKey, drivenPlayheadMs, flowStepKey, flowStepOfKey, materialKey, playedFlowOf, streamsOfFlow, timelinesOf, type PxTimelineInfo } from '@pixodesk/svg-animator-core/internal';
import type { PxFlowHolder } from '@pixodesk/svg-animator-core/internal';
import { createDiagnostics } from '@pixodesk/svg-animator-core/internal';
import type { PxPlayerCallbacks } from '../shared/PxAnimatorCallbacks';
import type { PxBoundPlayerApi, PxPlayerEngineApi } from '../shared/PxAnimatorWebTypes';
import { reportTriggerProblems, stepsViewOf, wirePlayerActions, wireTriggers, type PxPlaySegmentRequest, type PxStepsView } from '../triggers/PxAnimatorTriggers';
import { webRaf } from '../shared/PxWebRaf';
import { createShowInWeb, type PxShowInWeb } from './PxShowInWeb';
import { createHider, type PxHider } from './PxHideWeb';
import { createShowOneOfWeb } from './PxShowOneOfWeb';
import type { PxVariableValue } from '@pixodesk/svg-animator-core';

/** Binds one document — a step's, or a whole one-timeline file — to an engine: the full player's choice of engine, or
 *  a pre-rendered build's own. `followed`: what a scroll timeline follows; `triggersByFlow`: a flow wires its triggers. */
export type PxStepBinder = (doc: PxDocument, callbacks: PxPlayerCallbacks | undefined, followed: Element | undefined, triggersByFlow: boolean) => PxBoundPlayerApi;

/** One stream at work, as the page's handles reach it (1.54). */
interface PxStreamAtWork {
    readonly name: string;
    /** The playback of its current step. */
    readonly timeline: PxTimelineControls;
    /** Its buttons press something — not when the scrolling or a variable moves it. */
    readonly hasClock: boolean;
    /** Its moves — none: a stream of one step that plays as the file's one timeline. */
    readonly controls?: PxFlowSwitchControls;
}

/** What one build over the picture is (1.35) — every play request makes a new one; the outer player forwards to it. */
interface PxBuild {
    readonly timeline: PxTimelineControls;
    /** The flow that plays, by name — none: timelines by themselves. */
    readonly flow?: string;
    /** Its streams that play, in order. */
    readonly streams: ReadonlyArray<PxStreamAtWork>;
    /** The controls of the unit playing timeline `name` — none when no unit plays it. */
    timelineControls(name: string): PxTimelineControls | undefined;
    /** The switch of the unit where timeline `name` plays BY ITSELF — none when it does not. */
    ownSwitch(name: string): PxFlowSwitch<PxBoundPlayerApi> | undefined;
    readonly flowHolder?: PxFlowHolder;
    isReady(): boolean;
    getRootElement(): Element | null;
    destroy(): void;
}

// @px-importance important
/** The player of a document as the page plays it (2026-11-22; play requests 1.35): the document as it is when it is its
 *  default timeline alone, else its units side by side (`planUnits`). A PLAY REQUEST (`playFlow`, `playTimelines`, a
 *  `playSegment` on a timeline that does not play by itself) builds the units again over the same picture — whatever
 *  played before stops. The full player and the pre-rendered builds both bind here. */
export function bindPlanned(doc: PxDocument, binder: PxStepBinder, callbacks: PxPlayerCallbacks | undefined, followed: Element | undefined, run?: PxRunLists,
    variables?: PxPrerenderedVariables): PxPlayerEngineApi {
    const diag = createDiagnostics(callbacks, '[PxAnimator]');
    const hider = createHider();
    const timelines = timelinesOf(doc);
    const flowNames = (): Array<string> => {
        const animator = getAnimatorConfig(doc);
        return (animator?.flows ?? []).map(f => f.name).filter((n): n is string => typeof n === 'string');
    };
    let lastRoot: Element | null = null;
    // the step checks, once for the whole file — a unit wires only its own steps and actions
    const config = getAnimatorConfig(doc);
    for (const key of duplicateFlowStepIds(config?.flows)) diag.warn(PxDiagnosticKind.document, PxDiagnosticCode.flowStepIdDuplicate, describeFlowStepKey(key));
    const showInSteps = showInTargetsOf(doc).flatMap(t => t.flowSteps);
    if (config) for (const issue of flowStepReferenceIssues(config, showInSteps)) diag.warn(PxDiagnosticKind.document, PxDiagnosticCode.flowStepNotFound,
        { ...issue, target: describeFlowStepKey(issue.target), ids: issue.ids.map(describeFlowStepKey) });

    /** One build for `lists` (none: the file says). */
    const build = (lists: PxRunLists | undefined): PxBuild => {
        for (const unknown of unknownRunNames(doc, lists)) diag.warn(PxDiagnosticKind.usage, PxDiagnosticCode.runListNameUnknown, unknown.list, unknown.name);
        const plan = planUnits(doc, lists);
        if (!plan) {
            const api = binder(doc, callbacks, followed, false);
            createShowInWeb(doc, () => api.getRootElement(), () => ({ steps: new Set<string>(), materials: new Set<string>() }), hider);
            // the file's one timeline alone — the one stream of its flow, when it writes one (1.54)
            const animator = getAnimatorConfig(doc);
            const flow = playedFlowOf(animator);
            const stream = flow !== undefined ? animator?.flowStepViews?.find(v => v.flow === flow)?.stream : undefined;
            return {
                timeline: api.timeline, flow, streams: stream !== undefined ? [{ name: stream, timeline: api.timeline, hasClock: true }] : [],
                timelineControls: (name) => api.getTimeline(name), ownSwitch: () => undefined,
                flowHolder: api.flowHolder, isReady: () => api.isReady(), getRootElement: () => api.getRootElement(), destroy: () => api.destroy(),
            };
        }
        return bindUnits(doc, plan, binder, callbacks, followed, hider, (t, s) => requestSegment(t, s), () => lastRoot);
    };

    let current = build(run);
    lastRoot = current.getRootElement() ?? lastRoot;
    // the full player's variables come as the conditions' sources: a bound index read live, switched on a change (1.42)
    const sources = callbacks?.conditionSources;
    const live: PxPrerenderedVariables | undefined = variables ?? (sources ? { read: name => sources.read(name), onChange: listener => sources.onChange(listener) } : undefined);
    const showOneOf = watchShowOneOf(doc, () => current.getRootElement() ?? lastRoot, hider, live);
    // a pre-rendered SVG: its `var(--name, value)` follow the variables (transform-parts-mix S4.1)
    if (variables) watchCssCustomProperties(doc, () => current.getRootElement() ?? lastRoot, variables);

    /** A play request: what `lists` name plays — whatever played before stops. */
    const replace = (lists: PxRunLists): void => {
        lastRoot = current.getRootElement() ?? lastRoot;
        current.destroy();
        current = build(lists);
        lastRoot = current.getRootElement() ?? lastRoot;
        showOneOf?.update();
    };
    // no name (or an empty one): the timeline with no name — 1.36, no `default` word — or the file's only one (1.40)
    const timelineByPageName = (name: string | undefined): PxTimelineInfo | undefined =>
        name === undefined || name === PX_DEFAULT_TIMELINE ? timelines.find(t => t.isDefault) : timelines.find(t => t.name === name);
    // none: the timeline with no name
    /** `playSegment` (the call and the action): steers a timeline that plays by itself, else a play request. */
    const requestSegment = (timeline: string | undefined, segment: string): void => {
        const name = timeline ?? PX_DEFAULT_TIMELINE;
        const t = timelineByPageName(timeline);
        if (!t || !Array.isArray(t.timeline.segments) || !t.timeline.segments.some(seg => isRecord(seg) && seg.name === segment)) {
            diag.warn(PxDiagnosticKind.usage, PxDiagnosticCode.segmentNotFound, name, segment);
            return;
        }
        // a play request by its name — the one with no name by its empty one (the plan matches it; not a page word)
        if (!current.ownSwitch(t.name)) replace({ timelines: [t.name] });
        const own = current.ownSwitch(t.name);
        if (!own) return;
        const key = materialKey(t.name, segment);
        if (own.controls.get()[0] === key) own.timeline.start();
        else own.controls.goTo(key);
    };
    /** A timeline's `start()` (1.35): its whole step when it plays by itself, else a play request. */
    const requestTimeline = (t: PxTimelineInfo): void => {
        if (!current.ownSwitch(t.name)) replace({ timelines: [t.name] });
        const own = current.ownSwitch(t.name);
        if (!own) { current.timelineControls(t.name)?.start(); return; }
        if (own.controls.get()[0] === t.stepId) own.timeline.start();
        else own.controls.goTo(t.stepId);
    };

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
            "goTo": (step, o) => move('goTo', c => c.goTo(flowStepKey(current.flow ?? '', step), o?.transition), steps(find()).includes(step)),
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
    const flowHandle = (name?: string): PxFlowHandle => {
        const flowNow = (): string | undefined => name ?? current.flow;
        const isPlaying = (): boolean => current.flow !== undefined && flowNow() === current.flow;
        const notPlaying = (call: string): void => diag.warn(PxDiagnosticKind.usage, PxDiagnosticCode.flowNotPlaying, call, flowNow() ?? '');
        const only = streamHandle(() => isPlaying() && current.streams.length === 1 ? current.streams[0] : undefined,
            call => isPlaying() ? diag.warn(PxDiagnosticKind.usage, PxDiagnosticCode.streamNotNamed, call, flowNow() ?? '') : notPlaying(call), () => stepNames(flowNow()));
        const press = (call: 'start' | 'play' | 'stop' | 'pause' | 'resume') => (): void => {
            if (isPlaying()) { for (const s of current.streams) if (s.hasClock) s.timeline[call](); }
            // no flow plays and none is named: what plays — a file that writes no flow
            else if (name === undefined) current.timeline[call]();
            else notPlaying(call);
        };
        const streamNames = (): Array<string> => streamsOfFlow((config?.flows ?? []).find(f => f.name === flowNow())).map(s => s.name);
        const getStream = (stream?: string): PxStreamHandle | undefined => {
            const names = streamNames();
            const wanted = stream ?? (names.length === 1 ? names[0] : undefined);
            if (wanted === undefined || !names.includes(wanted)) return undefined;
            const flow = flowNow();
            return streamHandle(() => current.flow === flow ? current.streams.find(s => s.name === wanted) : undefined, notPlaying, () => stepNames(flow, wanted));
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
    /** One timeline's page handle: steering calls act on the unit that plays it; `start()` and `playSegment()` request. */
    const timelineHandle = (t: PxTimelineInfo): PxTimelineHandle => {
        const controls = forwardPlaybackControls(() => current.timelineControls(t.name), (call, run) => {
            // a timeline its `currentTime` moves (1.53): the seeks act, the buttons and the speed say so
            if (t.driven && !isSeek(call)) { diag.warn(PxDiagnosticKind.usage, PxDiagnosticCode.variableOwnsPlayhead, call, t.name); return; }
            if (call === PxPlaybackWrite.start) { requestTimeline(t); return; }
            const c = current.timelineControls(t.name);
            if (c) run(c); else if (call === PxPlaybackWrite.play) requestTimeline(t);
        });
        return { ...controls, "playSegment": (segment) => t.driven
            ? diag.warn(PxDiagnosticKind.usage, PxDiagnosticCode.variableOwnsPlayhead, 'playSegment', t.name)
            : requestSegment(t.name, segment) };
    };

    return {
        "timeline": forwardPlaybackControls(() => current.timeline, (_call, run) => run(current.timeline)),
        "flow": flowHandle(),
        "getFlow": (name) => name === undefined || flowNames().includes(name) ? flowHandle(name) : undefined,
        "getTimeline": (name) => { const t = timelineByPageName(name); return t ? timelineHandle(t) : undefined; },
        "playFlow": (name) => { replace({ flow: name }); current.timeline.start(); },
        "playTimelines": (names) => { replace({ timelines: [...names] }); current.timeline.start(); },
        "flowHolder": {
            hold: (key, mount) => current.flowHolder?.hold(key, mount),
            release: () => current.flowHolder?.release(),
        },
        "isReady": () => current.isReady(),
        "getRootElement": () => current.getRootElement() ?? lastRoot,
        "destroy": () => current.destroy(),
    };
}

/** A pre-rendered player's variables — `showOneOf` reads a bound `which` from them, again on every change; the
 *  conditions of `actions` read them too (1.33). */
export interface PxPrerenderedVariables {
    read(name: string): PxVariableValue | undefined;
    /** Told (on the next frame) when a value changes; returns the undo. */
    onChange(listener: () => void): () => void;
    /** The file's own `variable.set` (1.49). */
    setFromFile?(name: string, value: PxVariableValue): void;
}

/** `showOneOf` (1.32): applied now, and again whenever a pre-rendered player's variable changes. */
function watchShowOneOf(doc: PxDocument, root: () => Element | null, hider: PxHider, variables: PxPrerenderedVariables | undefined): { update(): void } | undefined {
    const oneOf = createShowOneOfWeb(doc, root, hider, variables ? name => variables.read(name) : undefined);
    if (oneOf && variables) variables.onChange(() => oneOf.update());
    return oneOf;
}

/**
 * A pre-rendered SVG writes a lone `=name` on a CSS property as `fill: var(--name, value)` (the file's value the fallback): a
 * declared variable's value is set on the root as `--name` when it changes — one write, the browser does the rest. Nothing
 * at the start: the file holds those values. The page's own CSS can set `--name` too.
 */
function watchCssCustomProperties(doc: PxDocument, root: () => Element | null, variables: PxPrerenderedVariables): void {
    const declared = getAnimatorConfig(doc)?.definitions?.variables;
    const names = declared ? Object.keys(declared) : [];
    if (!names.length) return;
    const written = new Map<string, string | undefined>(names.map(name => [name, cssCustomPropertyText(variables.read(name))]));
    variables.onChange(() => {
        const el = root();
        if (!(el instanceof SVGElement || el instanceof HTMLElement)) return;
        for (const name of names) {
            const text = cssCustomPropertyText(variables.read(name));
            if (written.get(name) === text) continue;
            written.set(name, text);
            if (text === undefined) el.style.removeProperty(CSS_CUSTOM_PROPERTY_PREFIX + name);
            else el.style.setProperty(CSS_CUSTOM_PROPERTY_PREFIX + name, text);
        }
    });
}

/** `--name`: the custom property the editor delivers a variable to. */
const CSS_CUSTOM_PROPERTY_PREFIX = '--';

/** A variable's value as a CSS custom property holds it — a list space-separated, as the editor writes the fallback. */
function cssCustomPropertyText(value: PxVariableValue | undefined): string | undefined {
    if (value === undefined) return undefined;
    return Array.isArray(value) ? value.join(' ') : String(value);
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A seek — what a timeline its `currentTime` moves still takes from the page (1.53). */
const isSeek = (call: PxPlaybackWrite): boolean =>
    call === PxPlaybackWrite.setCurrentTime || call === PxPlaybackWrite.setCurrentProgress || call === PxPlaybackWrite.setTotalTime;

/** How many window documents a unit keeps — the one that plays and the ones it mixes from. */
const WINDOW_DOCS_KEPT = 4;

/** The callbacks a unit other than the first gets: its diagnostics and its changes of step, no playback events. */
function secondaryCallbacks(callbacks: PxPlayerCallbacks | undefined): PxPlayerCallbacks | undefined {
    if (!callbacks) return undefined;
    const { onWarning, onError, suppressWarnings, suppressErrors, onFlowStepChange, conditionSources } = callbacks;
    return { onWarning, onError, suppressWarnings, suppressErrors, onFlowStepChange, conditionSources };
}

/** One unit at work: its switch, and what the flow wired. */
interface PxBoundUnit {
    readonly flowSwitch: PxFlowSwitch<PxBoundPlayerApi>;
    readonly scroll: boolean;
    /** A flow — not a timeline that plays by itself. */
    readonly isFlow: boolean;
    /** Told after its flow moves. */
    onStepChange(listener: () => void): () => void;
    /** Told as its step reaches its natural end (the step's key) — before its ways on are read. */
    onStepFinished(listener: (flowStep: string) => void): () => void;
    /** Told as its step begins to play (the step's key, 1.50). */
    onStepStarted(listener: (flowStep: string) => void): () => void;
    /** Wires its triggers and gate, once — after every unit is bound: `steps` reads every flow. */
    wire(steps: PxStepsView): void;
    destroy(): void;
}

/** One unit's switch — every step's playback bound on demand; its triggers wired once over it (`wire`). */
function bindUnit(
    doc: PxDocument,
    plan: PxUnitPlan,
    unitIndex: number,
    claims: ReadonlyArray<PxAttributeClaim>,
    binder: PxStepBinder,
    callbacks: PxPlayerCallbacks | undefined,
    followed: Element | undefined,
    onStepChanged: () => void,
    /** What holds while this unit shows `steps` and the others play on — a window side's `show` (its fade, 2026-12-08). */
    showWith: (steps: ReadonlyArray<string>) => PxShowNow,
): PxBoundUnit {
    const unit = plan.units[unitIndex];
    const { onPlaybackFinish, onFlowStepChange, conditionSources, ...stepCallbacks } = callbacks ?? {};
    // told after the flow moves — what a condition entry's `when.flowStep` reads (1.33)
    const stepListeners = new Set<() => void>();
    const onStepChange = (listener: () => void): (() => void) => { stepListeners.add(listener); return () => { stepListeners.delete(listener); }; };
    // told as a step reaches its end — what a step's end `variable.set` runs on (1.49)
    const finishListeners = new Set<(flowStep: string) => void>();
    const onStepFinished = (listener: (flowStep: string) => void): (() => void) => { finishListeners.add(listener); return () => { finishListeners.delete(listener); }; };
    // told as a step begins to play — what a step's start runs on (1.50)
    const startListeners = new Set<(flowStep: string) => void>();
    const onStepStarted = (listener: (flowStep: string) => void): (() => void) => { startListeners.add(listener); return () => { startListeners.delete(listener); }; };
    const steps = switchStepsOf(unit, plan, getAnimatorConfig(doc)?.flatActions ?? []);
    // a step's document — pure, so built once each; a finish that blends holds its end (the switch makes the jump)
    const stepDocs = new Map<number, PxDocument>();
    const restDocs = new Map<number, PxDocument>();
    /** `fromRest`: it waits the stream's `delay` (1.54) — a stream that says none has one document per step. */
    const stepDoc = (stepIndex: number, fromRest = false): PxDocument => {
        const waits = fromRest && unit.settings.delay !== undefined;
        const docs = waits ? restDocs : stepDocs;
        let d = docs.get(stepIndex);
        if (!d) { d = stepDocumentOf(doc, plan, unitIndex, stepIndex, claims, shouldBlendFinish(steps[stepIndex]), waits); docs.set(stepIndex, d); }
        return d;
    };
    /** A step's playback length and speed, as its document says — what a change is laid out by. */
    const stepInfo = (stepIndex: number): PxFlowStepInfo | undefined => {
        const cfg = getAnimatorConfig(stepDoc(stepIndex));
        if (!cfg) return undefined;
        const passMs = typeof cfg.duration === 'number' && cfg.duration > 0 ? cfg.duration : 0;
        const iterations = cfg.iterations === 'infinite' ? Infinity : typeof cfg.iterations === 'number' && cfg.iterations > 0 ? cfg.iterations : 1;
        const speed = typeof cfg.playbackSpeed === 'number' && cfg.playbackSpeed > 0 ? cfg.playbackSpeed : 1;
        return { totalMs: passMs * iterations, passMs, speed };
    };
    // the windows built lately — a change asked for while one plays mixes from it
    const windowDocs: Array<{ readonly request: PxFlowWindowRequest; readonly doc: PxDocument }> = [];
    const windowDoc = (request: PxFlowWindowRequest): PxDocument => {
        const known = windowDocs.find(w => w.request === request);
        if (known) return known.doc;
        const built = flowWindowDocumentOf(doc, {
            durationMs: request.durationMs,
            leaving: [sourceOf(request.leaving)],
            entering: [sourceOf(request.entering)],
            ...(request.sameAttribute !== undefined ? { sameAttribute: request.sameAttribute } : {}),
            ...(request.easing !== undefined ? { easing: request.easing } : {}),
        });
        windowDocs.push({ request, doc: built });
        if (windowDocs.length > WINDOW_DOCS_KEPT) windowDocs.shift();
        return built;
    };
    // each side says what it shows — an element shown on one side only fades (core `flowWindowDocumentOf`)
    const sourceOf = (s: PxFlowWindowSource): PxWindowSource =>
        ({ doc: s.kind === PxFlowLegKind.window ? windowDoc(s.request) : stepDoc(s.index), atMs: s.atMs, rate: s.rate, show: showWith(stepsOfWindowSource(s, steps)) });
    const flowSwitch = createFlowSwitch<PxBoundPlayerApi>({
        flow: flowNameOfUnit(plan, unit),
        waits: unit.settings.delay !== undefined,
        steps,
        raf: webRaf,
        onChange: (flowStep, previous, flow) => {
            onStepChanged();
            // the page hears a flow's steps by name — a timeline's own steps are no flow's
            const now = flowStepOfKey(flowStep), before = flowStepOfKey(previous);
            if (unit.flow !== undefined && now) onFlowStepChange?.(now.step, before?.step ?? previous, flow, unit.stream ?? '');
            for (const listener of [...stepListeners]) listener();
        },
        onPlayingChange: () => onStepChanged(),
        onPlaybackFinish: () => onPlaybackFinish?.(),
        // the page hears a stop from the switch — a jump's blend plays a quiet window
        onPlaybackStop: () => stepCallbacks.onPlaybackStop?.(),
        // a branch at a step's end (2026-12-04): its `when.condition`, read off the variables as the step ends
        conditionHolds: condition => isConditionTrue(condition, name => conditionSources?.read(name)),
        // …and again as a variable changes while the step rests at its end (2026-12-20)
        ...(conditionSources ? { onConditionsChange: (listener: () => void) => conditionSources.onChange(listener) } : {}),
        onStepFinished: flowStep => { for (const listener of [...finishListeners]) listener(flowStep); },
        onStepStarted: flowStep => { for (const listener of [...startListeners]) listener(flowStep); },
        bind: (stepIndex, events, fromRest) => {
            const info = plan.timelines[unit.steps[stepIndex].timeline];
            const bound = binder(stepDoc(stepIndex, fromRest), { ...stepCallbacks, onPlaybackFinish: events.onPlaybackFinish, onPlaybackStop: events.onPlaybackStop },
                info.scroll ? followed : undefined, true);
            // a timeline its `currentTime` moves (1.53) stands there from the start — the variables move it on
            const at = info.driven ? drivenPlayheadMs(info) : undefined;
            if (at !== undefined) bound.timeline.setCurrentTime(at);
            return bound;
        },
        stepInfo,
        // the window of a change: both pictures pre-mixed into one plain document; a jump's blend: the picture where it
        // stands and the frame it jumps to — quiet, the playback is already where it goes
        bindWindow: (request, events) => binder(windowDoc(request), request.quiet
            ? { onPlaybackFinish: events.onPlaybackFinish }
            : { ...stepCallbacks, onPlaybackFinish: events.onPlaybackFinish, onPlaybackStop: events.onPlaybackStop }, undefined, true),
    });
    let detach = (): void => {};
    return {
        flowSwitch,
        scroll: unit.scroll,
        isFlow: unit.flow !== undefined,
        onStepChange,
        onStepFinished,
        onStepStarted,
        // the unit's triggers and gate, once — over the switch's executor (the current step's playback)
        wire: steps => {
            const root = flowSwitch.currentPlayer().getRootElement();
            if (unit.scroll || unit.driven || !root) return;
            const config = getAnimatorConfig(unitConfigOf(doc, unit, plan)) ?? {};
            const report = createDiagnostics(callbacks, '[PxAnimator]');
            reportTriggerProblems(config, report);
            detach = wireTriggers(root, flowSwitch.executor, unit.flow !== undefined ? flowSwitch : undefined, config, report, conditionSources, steps);
        },
        destroy: () => { detach(); flowSwitch.dispose(); },
    };
}

/** One build over the units of `plan` — see the top of the file. `doc` is the plain document the picture was rendered from. */
function bindUnits(
    doc: PxDocument,
    plan: PxUnitPlan,
    binder: PxStepBinder,
    callbacks: PxPlayerCallbacks | undefined,
    followed: Element | undefined,
    hider: PxHider,
    playSegment: PxPlaySegmentRequest,
    lastRoot: () => Element | null,
): PxBuild {
    const claims = attributeOwnersOf(doc, plan);
    let showIn: PxShowInWeb | undefined;
    // what holds while unit `i` shows `steps` and the others play what they play now — read when a window is built
    let units: Array<PxBoundUnit> = [];
    const showWith = (i: number) => (steps: ReadonlyArray<string>): PxShowNow =>
        showNowOf(plan, plan.units.map((_, j) => j === i ? steps : units[j]?.flowSwitch.playing() ?? []));
    units = plan.units.map((_, i) => bindUnit(doc, plan, i, claims, binder, i === 0 ? callbacks : secondaryCallbacks(callbacks), followed,
        () => showIn?.update(), showWith(i)));
    const first = units[0];
    // where every flow is — what a step limit reads, whoever hears the entry (2026-12-21); a step's moments — a FLOW's steps only
    // (2026-12-22: a timeline playing by itself has steps no entry names; any of its moments was heard as "any step's" until then)
    const flowUnits = units.filter(u => u.isFlow);
    const everyUnit = (subscribe: (u: PxBoundUnit) => () => void): (() => void) => { const undo = units.map(subscribe); return () => undo.forEach(u => u()); };
    const everyFlow = (subscribe: (u: PxBoundUnit) => () => void): (() => void) => { const undo = flowUnits.map(subscribe); return () => undo.forEach(u => u()); };
    // a step's start while the units are wired (a `load` start fires as its unit is wired) is told once every unit listens
    const startListeners = new Set<(flowStep: string) => void>();
    let wiring = true;
    const startedWhileWiring: Array<string> = [];
    const tellStarted = (flowStep: string): void => {
        if (wiring) { startedWhileWiring.push(flowStep); return; }
        for (const listener of [...startListeners]) listener(flowStep);
    };
    const undoStarted = everyFlow(u => u.onStepStarted(tellStarted));
    const steps = stepsViewOf(() => flowUnits.flatMap(u => u.flowSwitch.controls.get()),
        listener => everyUnit(u => u.onStepChange(listener)), listener => everyFlow(u => u.onStepFinished(listener)),
        listener => { startListeners.add(listener); return () => { startListeners.delete(listener); }; });
    // the player's own entries first, once (2026-12-21) — then each unit's
    const root = first?.flowSwitch.currentPlayer().getRootElement();
    const config = getAnimatorConfig(doc);
    const detachPlayers = root && config ? wirePlayerActions(root, config, createDiagnostics(callbacks, '[PxAnimator]'), callbacks?.conditionSources, steps, playSegment) : () => {};
    for (const u of units) u.wire(steps);
    wiring = false;
    for (const flowStep of startedWhileWiring.splice(0)) tellStarted(flowStep);
    // `show` (1.31; pointers 1.35): shown while a pointer holds — the steps on screen, the material they play
    showIn = createShowInWeb(doc, () => first?.flowSwitch.currentPlayer().getRootElement() ?? lastRoot(),
        () => showNowOf(plan, units.map(u => u.flowSwitch.playing())), hider);
    const clocks = units.filter((u, i) => !u.scroll && !plan.units[i].driven);
    const each = (run: (t: PxTimelineControls) => void) => (): void => { for (const u of clocks) run(u.flowSwitch.timeline); };

    const timeline: PxTimelineControls = {
        ...(first?.flowSwitch.timeline ?? forwardPlaybackControls(() => undefined, () => {})),
        "start": each(t => t.start()),
        "play": each(t => t.play()),
        "stop": each(t => t.stop()),
        "pause": each(t => t.pause()),
        "resume": each(t => t.resume()),
        "setSpeed": (speed) => { for (const u of clocks) u.flowSwitch.timeline.setSpeed(speed); },
    };

    const streams = plan.units.map((unit, i) => ({ unit, bound: units[i] })).filter(x => x.unit.flow !== undefined);
    const indexOf = (name: string): number => plan.timelines.findIndex(t => t.name === name);
    const unitPlaying = (name: string): PxBoundUnit | undefined => {
        const at = indexOf(name);
        const index = at < 0 ? -1 : plan.units.findIndex(u => u.timelines.includes(at));
        return index < 0 ? undefined : units[index];
    };

    return {
        timeline,
        flow: streams[0]?.unit.flow,
        streams: streams.map(({ unit, bound }) => ({ name: unit.stream ?? '', timeline: bound.flowSwitch.timeline, hasClock: !unit.scroll && !unit.driven, controls: bound.flowSwitch.controls })),
        timelineControls: (name) => unitPlaying(name)?.flowSwitch.timeline,
        ownSwitch: (name) => {
            const at = indexOf(name);
            const index = at < 0 ? -1 : plan.units.findIndex(u => u.flow === undefined && u.steps[0]?.timeline === at);
            return index < 0 ? undefined : units[index].flowSwitch;
        },
        flowHolder: {
            hold: (key, mount) => streams.find(x => x.unit.steps.some(s => s.id === key))?.bound.flowSwitch.hold(key, mount),
            release: () => { for (const x of streams) x.bound.flowSwitch.release(); },
        },
        isReady: () => units.every(u => u.flowSwitch.currentPlayer().isReady()),
        getRootElement: () => first?.flowSwitch.currentPlayer().getRootElement() ?? null,
        destroy: () => { detachPlayers(); undoStarted(); for (const u of units) u.destroy(); },
    };
}
