// @px-area engine
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// ============================================================================
// FLOWS ON THE WEB (2026-11-22; units 2026-11-20) — the units of core's `planUnits`, side by side over the same rendered
// picture. Each unit is ONE flow switch (core `createFlowSwitch`): its current step is bound like a one-timeline file
// (`bindWithEngineChoice`, its own triggers off). A flow's streams start, stop, pause and leave the screen as ONE playback (core
// `PxFlowPlayback`, 1.54), wired once; each stream's connectors over its own switch.
//
// | the player's | does |
// |---|---|
// | `timeline` buttons, state and speed | what plays — the flow's one playback |
// | `timeline` other reads and seeks | the FIRST unit (in run order; a flow's own timelines no clock moves after its steps, 1.58) — its current step's playback |
// | `getTimeline(name?)` | the unit that plays that timeline (no name: the timeline with no name — 1.36, no `default` word) |
// | `flow` · `getFlow(name?)` (1.54) | buttons — the flow's one playback; `goTo` — the stream that holds the step; `getStream(name)` — one stream's moves; `next` … — its only one |
// | a flow that a step plays (1.56) | its streams are units too, bound at once and asleep until the step plays (core `PxPlayedFlows`) |
// | playback events | the first unit's only (core `leadUnitOf`); every unit tells `onFlowStepChange` |
// | `effects.showIn` (1.31) | `PxShowInWeb`: applied at bind and on every change of step, in any unit |
// | the player's own entries (`variable.set`, `timeline.playSegment`) | `wirePlayerActions` — once per build, wired BEFORE the units' triggers (2026-12-21) |
// | a step limit (`when.flowStep`) | read from every flow that plays (`PxStepsView`), whoever hears the entry (2026-12-21) |
// | a step's moments — its start (1.50), its end | every listener hears every FLOW's (`PxStepsView`); a start while the units are wired is told once all listen |
// | a timeline that is a stream by itself (1.58, `{ timeline }`) | a unit with no step of the file, `inFlow` its flow: it plays with the flow, its start, stop and pause do not touch it |
// | a timeline its `currentTime` moves (1.53) | its own unit, always: no triggers, not in the buttons; it stands at `currentTime` from its bind; the page's buttons on it warn (PX1510), its seeks act |
// ============================================================================

import { PX_DEFAULT_TIMELINE, PxDiagnosticCode, PxDiagnosticKind, getAnimatorConfig, type PxDocument, type PxTimelineControls, type PxTimelineHandle } from '@pixodesk/svg-animator-core';
import {
    attributeOwnersOf, stepsOfWindowSource, duplicateFlowStepIds, flowStepReferenceIssues, flowWindowDocumentOf, forwardPlaybackControls, planUnits, PxFlowLegKind, PxPlaybackWrite, shouldBlendFinish, showInTargetsOf, showNowOf, stepDocumentOf, switchStepsOf, unknownRunNames, type PxAttributeClaim, type PxFlowSwitch, type PxFlowWindowRequest, type PxFlowWindowSource, type PxRunLists, type PxShowNow, type PxUnitPlan, type PxWindowSource,
} from '@pixodesk/svg-animator-core/engine';
import { createFlowHandles, createUnitSwitch, describeFlowStepKey, drivenPlayheadMs, flowPlaybacksOf, flowStepInfoOf, leadUnitOf, materialKey, playedFlowOf, timelinesOf, wireUnits, PxStreamPresence, type PxFlowsAtWork, type PxStreamAtWork, type PxPlaySegmentRequest, type PxTimelineInfo, type PxUnitAtWork } from '@pixodesk/svg-animator-core/internal';
import type { PxFlowHolder } from '@pixodesk/svg-animator-core/internal';
import { createDiagnostics } from '@pixodesk/svg-animator-core/internal';
import type { PxPlayerCallbacks } from '../shared/PxAnimatorCallbacks';
import type { PxBoundPlayerApi, PxPlayerEngineApi } from '../shared/PxAnimatorWebTypes';
import { pageActionHost } from '../triggers/PxAnimatorTriggers';
import { webRaf } from '../shared/PxWebRaf';
import { createShowInWeb, type PxShowInWeb } from './PxShowInWeb';
import { createHider, type PxHider } from './PxHideWeb';
import { createShowOneOfWeb } from './PxShowOneOfWeb';
import type { PxVariableValue } from '@pixodesk/svg-animator-core';

/** Binds one document — a step's, or a whole one-timeline file — to an engine: the full player's choice of engine, or
 *  a pre-rendered build's own. `followed`: what a scroll timeline follows; `triggersByFlow`: a flow wires its triggers. */
export type PxStepBinder = (doc: PxDocument, callbacks: PxPlayerCallbacks | undefined, followed: Element | undefined, triggersByFlow: boolean) => PxBoundPlayerApi;

/** What one build over the picture is (1.35) — every play request makes a new one; the outer player forwards to it. */
interface PxBuild extends PxFlowsAtWork {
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
export function bindPlanned(doc: PxDocument, binder: PxStepBinder, pageCallbacks: PxPlayerCallbacks | undefined, followed: Element | undefined, run?: PxRunLists,
    variables?: PxPrerenderedVariables): PxPlayerEngineApi {
    // `onDestroy` is the PLAYER's to tell, once (2026-12-28): a change of step or a play request throws an engine away, not the player
    const callbacks: PxPlayerCallbacks | undefined = pageCallbacks && { ...pageCallbacks, onDestroy: undefined };
    let destroyed = false;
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
                timeline: api.timeline, flow, streams: stream !== undefined ? [{ name: stream, timeline: api.timeline }] : [],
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

    const flowHandle = createFlowHandles(config, () => current, diag);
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
        "destroy": () => {
            current.destroy();
            if (!destroyed) pageCallbacks?.onDestroy?.();
            destroyed = true;
        },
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

/** One unit at work on the page: its steps' playbacks and windows bound to an engine. */
function bindUnit(
    doc: PxDocument,
    plan: PxUnitPlan,
    unitIndex: number,
    claims: ReadonlyArray<PxAttributeClaim>,
    binder: PxStepBinder,
    callbacks: PxPlayerCallbacks | undefined,
    followed: Element | undefined,
    onShownChange: () => void,
    /** What holds while this unit shows `steps` and the others play on — a window side's `show` (its fade, 2026-12-08). */
    showWith: (steps: ReadonlyArray<string>) => PxShowNow,
): PxUnitAtWork<PxBoundPlayerApi> {
    const unit = plan.units[unitIndex];
    // the finish, the stop and the change of step are the unit's to tell — a leg tells its own to the switch
    const { onPlaybackFinish: _finish, onFlowStepChange: _change, conditionSources, ...stepCallbacks } = callbacks ?? {};
    const config = getAnimatorConfig(doc);
    const steps = switchStepsOf(unit, plan, config?.flatActions ?? [], config?.flatConditions ?? []);
    // a step's document — pure, so built once each; a finish that blends holds its end (the switch makes the jump)
    const stepDocs = new Map<number, PxDocument>();
    const restDocs = new Map<number, PxDocument>();
    /** `fromRest`: it waits the flow's `delay` (1.54) — a flow that says none has one document per step. */
    const stepDoc = (stepIndex: number, fromRest = false): PxDocument => {
        const waits = fromRest && unit.settings.delay !== undefined;
        const docs = waits ? restDocs : stepDocs;
        let d = docs.get(stepIndex);
        if (!d) { d = stepDocumentOf(doc, plan, unitIndex, stepIndex, claims, shouldBlendFinish(steps[stepIndex]), waits); docs.set(stepIndex, d); }
        return d;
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
    return createUnitSwitch<PxBoundPlayerApi>({
        doc, plan, unitIndex, callbacks, sources: conditionSources, raf: webRaf, onShownChange,
        bind: (stepIndex, events, fromRest) => {
            const info = plan.timelines[unit.steps[stepIndex].timeline];
            const bound = binder(stepDoc(stepIndex, fromRest), { ...stepCallbacks, onPlaybackFinish: events.onPlaybackFinish, onPlaybackStop: events.onPlaybackStop },
                info.scroll ? followed : undefined, true);
            // a timeline its `currentTime` moves (1.53) stands there from the start — the variables move it on
            const at = info.driven ? drivenPlayheadMs(info) : undefined;
            if (at !== undefined) bound.timeline.setCurrentTime(at);
            return bound;
        },
        stepInfo: stepIndex => flowStepInfoOf(getAnimatorConfig(stepDoc(stepIndex))),
        // the window of a change: both pictures pre-mixed into one plain document; a jump's blend: the picture where it
        // stands and the frame it jumps to — quiet, the playback is already where it goes
        bindWindow: (request, events) => binder(windowDoc(request), request.quiet
            ? { onPlaybackFinish: events.onPlaybackFinish }
            : { ...stepCallbacks, onPlaybackFinish: events.onPlaybackFinish, onPlaybackStop: events.onPlaybackStop }, undefined, true),
    });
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
    const lead = leadUnitOf(plan);
    let showIn: PxShowInWeb | undefined;
    // what holds while unit `i` shows `steps` and the others play what they play now — read when a window is built
    let units: Array<PxUnitAtWork<PxBoundPlayerApi>> = [];
    const showWith = (i: number) => (steps: ReadonlyArray<string>): PxShowNow =>
        showNowOf(plan, plan.units.map((_, j) => j === i ? steps : units[j]?.shownSteps() ?? []));
    units = plan.units.map((_, i) => bindUnit(doc, plan, i, claims, binder, i === lead ? callbacks : secondaryCallbacks(callbacks), followed,
        () => showIn?.update(), showWith(i)));
    const first = units[lead];
    const report = createDiagnostics(callbacks, '[PxAnimator]');
    const playbacks = flowPlaybacksOf(units, plan);
    const detach = wireUnits(units, {
        doc, plan, playbacks, report, sources: callbacks?.conditionSources, playSegment,
        hostOf: u => { const root = u.flowSwitch.currentPlayer().getRootElement(); return root ? pageActionHost(root, report) : undefined; },
    });
    // `show` (1.31; pointers 1.35): shown while a pointer holds — the steps on screen, the material they play
    showIn = createShowInWeb(doc, () => first?.flowSwitch.currentPlayer().getRootElement() ?? lastRoot(),
        () => showNowOf(plan, units.map(u => u.shownSteps())), hider);
    const reads = first?.flowSwitch.timeline ?? forwardPlaybackControls(() => undefined, () => {});
    const all = playbacks.map(p => p.playback.controls(reads));
    const each = (run: (t: PxTimelineControls) => void) => (): void => { for (const t of all) run(t); };
    const flowControls = all[playbacks.findIndex(p => p.playback.flow !== undefined)];

    const timeline: PxTimelineControls = {
        ...(all[0] ?? reads),
        "start": each(t => t.start()),
        "play": each(t => t.play()),
        "stop": each(t => t.stop()),
        "pause": each(t => t.pause()),
        "resume": each(t => t.resume()),
        "setSpeed": (speed) => { for (const t of all) t.setSpeed(speed); },
    };

    const flowUnits = plan.units.map((unit, i) => ({ unit, bound: units[i] })).filter(x => x.unit.flow !== undefined);
    // the flow that plays; apart: those its steps play (1.56)
    const streams = flowUnits.filter(x => !x.unit.within), played = flowUnits.filter(x => x.unit.within);
    const atWork = ({ unit, bound }: typeof flowUnits[number]): PxStreamAtWork => ({ name: unit.stream ?? '', timeline: bound.flowSwitch.timeline, controls: bound.flowSwitch.controls });
    const indexOf = (name: string): number => plan.timelines.findIndex(t => t.name === name);
    const unitPlaying = (name: string): PxUnitAtWork<PxBoundPlayerApi> | undefined => {
        const at = indexOf(name);
        const index = at < 0 ? -1 : plan.units.findIndex(u => u.timelines.includes(at));
        return index < 0 ? undefined : units[index];
    };

    return {
        timeline,
        ...(flowControls ? { buttons: flowControls } : {}),
        flow: streams[0]?.unit.flow ?? plan.units.find(u => u.inFlow !== undefined)?.inFlow,
        streams: streams.map(atWork),
        played: () => played.filter(x => x.bound.presence() !== PxStreamPresence.asleep).map(x => ({ flow: x.unit.flow ?? '', stream: atWork(x) })),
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
        destroy: () => { detach(); for (const u of units) u.flowSwitch.dispose(); },
    };
}
