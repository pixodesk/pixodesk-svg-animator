// @px-area engine
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// THE PLAYER of React Native — made once per document, outside the drawing: a component that renders again finds it as it was. What
// it plays by is core's, shared with the web: the flow switch, the action rule, the visibility gate, the page's flow handles. Its own:
//
//   - a step is DRAWN by React: a change of step hands out a new content and begins once it is on screen (`drawn`)
//   - of the streams that run it plays the first
//   - a variable's change draws the document again — the playback goes on
//
// | the component | calls |
// |---|---|
// | renders | `getContent()`, told by `subscribe` |
// | its content is on screen | `drawn(content)` — before `attach()` |
// | mounted | `attach()` → its undo |

import {
    getAnimatorConfig, PxDiagnosticCode, PxDiagnosticKind, PxTriggerEvent, type PxAnimationPlayerCallbacks, type PxDiagnostics, type PxFlowHandle,
    type PxFlowStepRef, type PxPlayExecutor, type PxTimelineControls, type PxTriggerEventFilter,
} from '@pixodesk/svg-animator-core';
import {
    actionSpecOf, forwardFlowControls, forwardPlaybackControls, isPageEventAction, resolveGate, type PxBindingSite, type PxConditionSources, type PxPlaybackWorld,
    type PxRunLists, type PxTriggerEventSpec, type PxVariablesRuntime,
} from '@pixodesk/svg-animator-core/engine';
import {
    createDrivenPlayheads, createFlowHandles, createFlowLever, createUnitSwitch, drivenPlayheadMs, flowPlaybacksOf, flowStepInfoOf, flowStepKey, isGated, isTimelineCurrentTimeSite,
    playedFlowOf, reportTriggerProblems, stepsViewOf, wirePlayerActions, wireTriggers, wireUnits, type PxActionHost, type PxFlowHolder, type PxFlowsAtWork,
    type PxVisibilityMeter,
} from '@pixodesk/svg-animator-core/internal';
import { contentOf, type PxRnCompiled, type PxRnContent } from './PxRnCompile';
import { createLeg, type PxRnLeg, type PxRnMotion } from './PxRnLeg';
import { REST_MS } from './PxRnTracks';

/** The touches an entry can be heard on. @internal */
export type PxTouchEvent = typeof PxTriggerEvent.click | typeof PxTriggerEvent.pointerDown | typeof PxTriggerEvent.pointerUp;

/** What a player is made from. @internal */
export interface PxRnPlayerOptions {
    readonly runtime: PxVariablesRuntime;
    /** The document as the variables say it now, flattened and planned. */
    compile(run: PxRunLists): PxRnCompiled;
    readonly run: PxRunLists;
    /** The `flowSteps` prop as the component mounts. */
    readonly flowSteps: Array<PxFlowStepRef> | undefined;
    /** `showAsStatic`: nothing plays, nothing is heard. */
    readonly isStatic: boolean;
    readonly native: boolean;
    readonly motion: PxRnMotion;
    /** How the component measures how much of it is on screen. */
    readonly meter: PxVisibilityMeter;
    /** The component's callbacks, the latest. */
    callbacks(): PxAnimationPlayerCallbacks;
    diag(): PxDiagnostics;
    readonly raf: (cb: () => void) => void;
}

/** @internal */
export interface PxRnPlayer {
    /** What to draw now — the same object until something to draw changes. */
    getContent(): PxRnContent;
    subscribe(listener: () => void): () => void;
    /** `content` is on screen: what plays in it begins. */
    drawn(content: PxRnContent): void;
    /** Starts it all — the triggers, the gate, the variables. Returns the undo; it may be attached again. */
    attach(): () => void;
    /** What the `playback` prop drives. */
    readonly world: PxPlaybackWorld;
    /** The timing of the file's one timeline, the current step's. */
    readonly timeline: PxTimelineControls;
    readonly flow: PxFlowHandle;
    /** A flow of the file by name — none: the flow that plays. */
    getFlow(name?: string): PxFlowHandle | undefined;
    /** The `flowSteps` prop changed. */
    holdSteps(steps: Array<PxFlowStepRef> | undefined): void;
    /** The `flow` / `timelines` props changed: what runs is planned again. */
    setRun(run: PxRunLists): void;
    /** An entry of the file is heard on a touch: the component lets it be touched. */
    readonly hearsTouch: boolean;
    touch(event: PxTouchEvent): void;
    /** The gate is on: the component's view is measured. */
    readonly isMeasured: boolean;
}

/** What plays now: the executor's buttons, the page's handles. */
interface PxAtWork extends PxFlowsAtWork {
    readonly holder?: PxFlowHolder;
    /** The leg that plays now. */
    leg(): PxRnLeg;
    readonly stepIndex: () => number;
    destroy(): void;
}

const TOUCH_EVENTS: ReadonlyArray<string> = [PxTriggerEvent.click, PxTriggerEvent.pointerDown, PxTriggerEvent.pointerUp];
const isTouchEvent = (event: string): event is PxTouchEvent => TOUCH_EVENTS.includes(event);

/** A filter a touch can pass: it names no key, and no modifier key held. */
const canTouchPass = (f: PxTriggerEventFilter | undefined): boolean =>
    !f || (f.key === undefined && f.code === undefined && !f.ctrlKey && !f.shiftKey && !f.altKey && !f.metaKey && !f.metaOrCtrlKey);

/** An entry a touch of the whole picture sets off — react-native-svg hears no touch on one element here. */
const isHeardOnTouch = (spec: PxTriggerEventSpec): boolean =>
    isTouchEvent(spec.event) && spec.element === undefined && spec.selector === undefined && canTouchPass(spec.filter);

// @px-importance important
/** @internal */
export function createRnPlayer(o: PxRnPlayerOptions): PxRnPlayer {
    const { runtime, motion, raf } = o;
    let run = o.run;
    let held = o.flowSteps;
    let compiled = o.compile(run);
    const contents = new Map<number, PxRnContent>();
    const contentAt = (step: number): PxRnContent => {
        let content = contents.get(step);
        if (!content) { content = contentOf(compiled, step, o.native); contents.set(step, content); }
        return content;
    };

    // ── what is drawn ──
    /** The step a player begins at: the one the `flowSteps` prop holds, else the stream's Entry (1.55), else the step it starts at. */
    const firstStep = (): number => {
        const steps = compiled.plan?.units[0].steps ?? [];
        const keys = (held ?? []).map(ref => flowStepKey(ref.flow, ref.step));
        const at = steps.findIndex(s => keys.includes(s.id));
        const entry = steps.findIndex(s => s.isEntry === true);
        return at >= 0 ? at : entry >= 0 ? entry : Math.max(0, steps.findIndex(s => s.initial));
    };
    let content = contentAt(firstStep());
    let onScreen: PxRnContent | null = null;
    const contentListeners = new Set<() => void>();
    const draw = (next: PxRnContent): void => {
        if (next === content) return;
        content = next;
        for (const listener of [...contentListeners]) listener();
    };

    // ── the variables: what the conditions read, the file's own sets ──
    const variableListeners = new Set<() => void>();
    const sources: PxConditionSources = {
        read: name => runtime.valueOf(name),
        onChange: listener => { variableListeners.add(listener); return () => { variableListeners.delete(listener); }; },
        actOnStart: true,
        setFromFile: (name, value) => runtime.setFromFile(name, value),
    };

    // ── the events ──
    const touchListeners = new Map<PxTouchEvent, Set<(event: object) => void>>();
    const toldImpossible = new Set<string>();
    const host: PxActionHost = {
        listen: (spec, press) => {
            if (spec.event === PxTriggerEvent.load) { press(false); return () => {}; }
            if (!isTouchEvent(spec.event) || !isHeardOnTouch(spec)) {
                if (!toldImpossible.has(spec.key)) {
                    toldImpossible.add(spec.key);
                    const { event, element, selector, filter } = spec;
                    o.diag().warn(PxDiagnosticKind.host, PxDiagnosticCode.rnNotPossible, { event, ...(element !== undefined ? { element } : {}),
                        ...(selector !== undefined ? { selector } : {}), ...(filter ? { with: filter } : {}) });
                }
                return () => {};
            }
            const listeners = touchListeners.get(spec.event) ?? new Set();
            touchListeners.set(spec.event, listeners);
            const listener = (event: object): void => press(true, event);
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        meter: o.meter,
        raf,
    };
    const playSegment = (_timeline: string | undefined, segment: string): void => { o.diag().warn(PxDiagnosticKind.host, PxDiagnosticCode.rnPlaysOneFlow, [segment]); };

    // ── what plays ──
    let atWork: PxAtWork | undefined;
    let leg: PxRnLeg | undefined;
    const newLeg = (step: number, waits: boolean, listeners: PxAnimationPlayerCallbacks): PxRnLeg => {
        draw(contentAt(step));
        return leg = createLeg({ content: () => contentAt(step), waits, isDrawn: onScreen === content, motion, listeners, raf, diag: o.diag });
    };
    const pageListeners: PxAnimationPlayerCallbacks = {
        onPlaybackStart: () => o.callbacks().onPlaybackStart?.(),
        onPlaybackStop: () => o.callbacks().onPlaybackStop?.(),
        onPlaybackPause: () => o.callbacks().onPlaybackPause?.(),
        onPlaybackResume: () => o.callbacks().onPlaybackResume?.(),
        onPlaybackFinish: () => o.callbacks().onPlaybackFinish?.(),
        onFlowStepChange: (step, previous, flow, stream) => o.callbacks().onFlowStepChange?.(step, previous, flow, stream),
    };

    /** The stream that plays, its steps over core's flow switch. */
    const playStream = (doc: NonNullable<PxRnCompiled['doc']>, plan: NonNullable<PxRnCompiled['plan']>): PxAtWork => {
        const unit = createUnitSwitch<PxRnLeg>({
            doc, plan, unitIndex: 0, callbacks: pageListeners, sources, raf,
            onShownChange: () => {},
            stepInfo: step => { const d = contentAt(step).doc; return d ? flowStepInfoOf(getAnimatorConfig(d)) : undefined; },
            bind: (step, events, fromRest) => {
                const next = newLeg(step, fromRest, { ...pageListeners, onPlaybackFinish: events.onPlaybackFinish, onPlaybackStop: events.onPlaybackStop });
                const info = plan.timelines[plan.units[0].steps[step].timeline];
                const at = info.driven ? drivenPlayheadMs(info) : undefined;
                if (at !== undefined) next.timeline.setCurrentTime(at);
                return next;
            },
        });
        const { flowSwitch } = unit;
        const { stream, driven } = unit.unit;
        const flow = unit.unit.flow ?? unit.unit.inFlow;
        const playbacks = flowPlaybacksOf([unit], plan);
        // a timeline a variable moves has no buttons — its seeks act
        const nothing = (): void => {};
        const timeline: PxTimelineControls = driven
            ? { ...flowSwitch.timeline, "start": nothing, "play": nothing, "stop": nothing, "pause": nothing, "resume": nothing, "setSpeed": nothing }
            : playbacks[0]?.playback.controls(flowSwitch.timeline) ?? flowSwitch.timeline;
        const undo = o.isStatic ? () => {} : wireUnits([unit], { doc, plan, playbacks, hostOf: () => host, report: o.diag(), sources, playSegment });
        return {
            timeline, flow,
            streams: stream !== undefined ? [{ name: stream, timeline: flowSwitch.timeline, controls: flowSwitch.controls }] : [],
            holder: {
                hold: (key, mount) => { if (plan.units[0].steps.some(s => s.id === key)) flowSwitch.hold(key, mount); },
                release: () => flowSwitch.release(),
            },
            leg: () => flowSwitch.currentPlayer(), stepIndex: () => flowSwitch.currentIndex(),
            destroy: () => { undo(); flowSwitch.dispose(); },
        };
    };

    /** The file's one timeline alone — the one stream of its flow, when it writes one. */
    const playTimeline = (doc: NonNullable<PxRnCompiled['doc']>): PxAtWork => {
        const only = newLeg(0, true, pageListeners);
        const config = getAnimatorConfig(doc);
        const undo: Array<() => void> = [];
        if (config && !o.isStatic) {
            reportTriggerProblems(config, o.diag());
            const steps = stepsViewOf(() => []);
            const executor: PxPlayExecutor = only.playExecutor;
            undo.push(wirePlayerActions(host, config, sources, steps, playSegment), wireTriggers(host, executor, config, { sources, steps }));
        }
        const flow = playedFlowOf(config);
        const stream = flow !== undefined ? config?.flowStepViews?.find(v => v.flow === flow)?.stream : undefined;
        return {
            timeline: only.timeline, flow, streams: stream !== undefined ? [{ name: stream, timeline: only.timeline }] : [],
            leg: () => only, stepIndex: () => 0,
            destroy: () => { for (const u of undo) u(); only.destroy(); },
        };
    };

    const start = (): void => {
        const { doc, plan } = compiled;
        if (!doc) return;
        atWork = plan ? playStream(doc, plan) : playTimeline(doc);
        flowLever.attach(atWork.holder);
        driven.bind(doc);
    };
    const end = (): void => {
        flowLever.attach(undefined);
        atWork?.destroy();
        atWork = undefined;
        leg = undefined;
        motion.place(REST_MS);
    };

    const flowLever = createFlowLever(o.flowSteps);
    // a timeline its `currentTime` moves: the variables' change moves the playhead, the document is not drawn again
    const driven = createDrivenPlayheads(runtime, (name, ms) => {
        const unit = compiled.plan?.units[0];
        const info = unit?.driven ? compiled.plan?.timelines[unit.steps[0].timeline] : undefined;
        if (info && (info.isDefault ? undefined : info.name) === name) atWork?.leg().timeline.setCurrentTime(ms);
    }, raf);

    /** The document drawn again from the variables as they are now — the playback goes on, its timing is the file's. */
    const drawAgain = (): void => {
        const speedOf = (c: PxRnContent): number => (c.doc && flowStepInfoOf(getAnimatorConfig(c.doc))?.speed) || 1;
        const speedBefore = speedOf(content);
        compiled = o.compile(run);
        contents.clear();
        draw(contentAt(atWork?.stepIndex() ?? firstStep()));
        // the file's speed is a formula: the new one, unless the page has set its own
        const speed = speedOf(content);
        const playing = atWork?.leg();
        if (playing && speed !== speedBefore && playing.getPlaybackSpeed() === speedBefore) playing.setPlaybackSpeed(speed);
    };
    const flushVariables = (): void => {
        const changes = runtime.takeChanges();
        if (!changes.structural && !changes.names.size) return;
        const reading: ReadonlyArray<PxBindingSite> = runtime.sitesReading(changes.names);
        driven.follow(reading.filter(isTimelineCurrentTimeSite));
        if (changes.structural || reading.some(site => !isTimelineCurrentTimeSite(site))) drawAgain();
        for (const listener of [...variableListeners]) listener();
    };

    const config = compiled.doc ? getAnimatorConfig(compiled.doc) : undefined;
    const gateConfig = content.doc ? getAnimatorConfig(content.doc) : undefined;
    const handleOf = createFlowHandles(config, () => atWork ?? { timeline, streams: [] }, { warn: (...a) => o.diag().warn(...a), error: (...a) => o.diag().error(...a) });
    const flow = handleOf();
    const timeline = forwardPlaybackControls(() => atWork?.timeline, (_call, press) => { if (atWork) press(atWork.timeline); });

    return {
        getContent: () => content,
        subscribe: listener => { contentListeners.add(listener); return () => { contentListeners.delete(listener); }; },
        drawn: shown => {
            onScreen = shown;
            if (shown === content) leg?.drawn();
        },
        attach: () => {
            let isAttached = true;
            let isFlushing = false;
            const detachVariables = runtime.attach(() => {
                if (isFlushing) return;
                isFlushing = true;
                raf(() => { isFlushing = false; if (isAttached) flushVariables(); });
            });
            start();
            // the player exists and the picture is drawn — told once, asynchronously like the web player tells it
            if (!compiled.error) queueMicrotask(() => { if (isAttached) o.callbacks().onReady?.(); });
            return () => {
                isAttached = false;
                detachVariables();
                end();
                o.callbacks().onDestroy?.();
            };
        },
        world: compiled.world,
        timeline,
        flow: forwardFlowControls(() => atWork && flow, (_call, press) => { if (atWork) press(flow); }),
        getFlow: name => name === undefined || (config?.flows ?? []).some(f => f.name === name) ? handleOf(name) : undefined,
        holdSteps: steps => { held = steps; flowLever.set(steps); },
        setRun: lists => {
            run = lists;
            const wasAtWork = atWork !== undefined;
            end();
            compiled = o.compile(run);
            contents.clear();
            draw(contentAt(firstStep()));
            if (wasAtWork) start();
        },
        hearsTouch: !o.isStatic && (config?.flatActions ?? []).some(a => isPageEventAction(a) && isHeardOnTouch(actionSpecOf(a))),
        touch: event => {
            const token = {};
            for (const listener of [...touchListeners.get(event) ?? []]) listener(token);
        },
        isMeasured: !o.isStatic && isGated(resolveGate(gateConfig).outOfView),
    };
}
