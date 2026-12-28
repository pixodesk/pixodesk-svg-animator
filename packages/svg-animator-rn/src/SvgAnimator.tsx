// @px-area entry
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

import type { PxFlowControls, PxFlowHandle, PxRunListProps, PxStreamHandle, PxTimelineHandle } from '@pixodesk/svg-animator-core';
import { toPxDocument, type PxDocumentJson, PxDiagnosticCode, PxDiagnosticKind, type PxAnimationPlayerHandle, type PxAnimationPlayerCallbacks, type PxPlaybackOverride, type PxDiagnostics, getAnimatorConfig, getDefinitions, prepareDocument, PxDocStage, PxFlowAction, PxPlaybackState, PxTimelineEngine, PxWhenFinished, PxWhenIdle, PxOutOfViewBehavior, PxTriggerAction, PxTriggerEvent, PxPlaybackDirection, type PxDocument, type PxNode, type PxPlayExecutor, applyAnimatorConfig, type PxPlaybackOverrideInput, type PxVariablesOptions } from '@pixodesk/svg-animator-core';
import { applyDeclarativeAction, clampSeekMs, composeApiExtras, resolveActions, forwardPlaybackControls, forwardFlowControls, type PxPlayTarget, showNowOf, type PxShowNow, createRunClock, isReversedIteration, isValidPlaybackRate, type PxDeclarativeProps, PxPlaybackWorld, resolveDeclarativePlayback, resolvePlaybackWorld, seekCeilingMs, type PxControlProps, resolveGate, resolveTriggers, triggerActionFor, triggerListsEvent, PxControlMode, resolveControlMode, applyPlaybackOverride, controlModeTakesOverTrigger, PxVariablesRuntime, applyVariablesProp, attributeOwnersOf, planUnits, stepDocumentOf, switchStepsOf, unitConfigOf, unknownRunNames, flowStepMoveOf, flowStepIndexAfter, flowNameOfUnit, isConditionTrue, type PxRunLists, type PxUnitPlan } from '@pixodesk/svg-animator-core/engine';
import { flowStepOfKey } from '@pixodesk/svg-animator-core/internal';
import { carryPrep, deepEquals, reportDocumentProblems, validateDeprecatedTransformChannels } from '@pixodesk/svg-animator-core/internal';
import { createDiagnostics, reportDocumentDiagnostics } from '@pixodesk/svg-animator-core/internal';
import React, { createElement, useEffect, useImperativeHandle, useMemo, useRef, useState, type ComponentType, type ReactElement, type ReactNode } from 'react';
import { Dimensions, Platform, Pressable, View } from 'react-native';
import Animated, {
    cancelAnimation,
    useAnimatedReaction,
    Easing,
    runOnJS,
    runOnUI,
    useAnimatedProps,
    useDerivedValue,
    useSharedValue,
    withDelay,
    withTiming,
    type AnimatedProps,
    type DerivedValue,
} from 'react-native-reanimated';
import { compileTracks, endlessRunMs, frameOfRun, sampleProps, type PxCompiledTracks, type PxElementTracks } from './PxRnTracks';
import { renderRnNode, type RenderRnNodeOptions } from './PxRnRender';
import { RN_SVG_COMPONENTS, type RnSvgComponent, type RnSvgProps } from './PxRnTypeMap';
import { PxRnErrorBoundary } from './PxRnErrorBoundary';
import { openClosedTextPathTargets } from './PxRnSafety';


// -- Public types -----------------------------------------------------------

/**
 * The imperative handle `playerRef` is filled with — core's `PxAnimationPlayerHandle` under this package's
 * name (review §9). It no longer "mirrors" the React one by hand: the local copy had already
 * drifted (its `setPlaybackRate` comment lost "negative plays backwards"). One definition.
 * @public
 */

/**
 * The component's props. The playback override, the control props and the callbacks are core's
 * shared shapes (review §9) — `PxPlaybackOverride`, `PxControlProps` and
 * `PxAnimationPlayerCallbacks` — so React, Vue and React Native cannot drift apart. Only what differs
 * on this platform is declared here: `fallback`, which has no web counterpart.
 * @public
 */
export type SvgAnimationPlayerProps = PxPlaybackOverride & PxControlProps & Omit<PxVariablesOptions, 'cssVariables'> & PxRunListProps & PxAnimationPlayerCallbacks & {

    // -- Source ---------------------------------------------------------------

    /** The animation document to render — the same name as the web player's option (1.26; `doc` before). */
    document: PxDocumentJson;

    // (`timeline.engine` is accepted but ignored here: React Native always uses the `native`, fully
    // flattened materialization, because react-native-svg has no `<use>` shadow-tree propagation.)

    // -- Imperative control ---------------------------------------------------

    /**
     * Ref populated with the imperative playback API. Filled in EVERY mode and never picks one
     * (review §1): with no control prop beside it the file still plays as saved — add `disableActionTriggers` for
     * code alone.
     */
    playerRef?: React.RefObject<PxAnimationPlayerHandle | null>;

    // -- Failure handling -----------------------------------------------------
    // A document that cannot be compiled or rendered is reported through `onError` — the same
    // `(diagnostic) => void` as every other player (review §25.1), with `diagnostic.error` the
    // thrown Error and, when the error boundary caught it, the component stack in `diagnostic.data`.
    // The component renders `fallback` instead of throwing, so one broken animation never
    // takes down the screen around it. Only JavaScript failures reach this — a crash inside
    // react-native-svg's native renderer bypasses JavaScript entirely.

    /** Rendered in place of the animation after a failure. Default: nothing. */
    fallback?: (error: Error) => ReactElement | null;
};


// -- Animated element wrapper ------------------------------------------------

/**
 * Whether react-native-svg is backed by NATIVE views here, rather than by the
 * DOM through react-native-web.
 *
 * The two want different things from an animated `transform`: a native view
 * declares a `matrix` prop taking six numbers, while the DOM wants a
 * `transform` attribute holding an SVG string. Getting it wrong is silent —
 * the value is dropped and the element simply never moves — so this single
 * constant decides it once and feeds both the track compiler (value form) and
 * the sampler (prop name). Everything else in the package defaults to the
 * DOM-compatible form.
 */
const NATIVE_SVG_VIEWS = Platform.OS !== 'web';

/** The reanimated twin of an element component: the same props, any of them animatable. */
type AnimatedRnSvgComponent = ComponentType<AnimatedProps<RnSvgProps>>;

/** The animated twin of an element component — from the constant table built at load (below). A
 *  component outside the table gets a fresh twin; the caller memoizes it per element instance. */
function getAnimatedComponent(Component: RnSvgComponent): AnimatedRnSvgComponent {
    return ANIMATED_SVG_COMPONENTS.get(Component) ?? Animated.createAnimatedComponent(Component);
}

/** One animated element: static props + UI-thread sampled animated props. */
function AnimatedPxElement({
    Component, staticProps, children, tracks, progress, stepMs, sampleCount,
}: {
    Component: RnSvgComponent;
    staticProps: RnSvgProps;
    children: ReactNode;
    tracks: PxElementTracks;
    progress: DerivedValue<number>;
    stepMs: number;
    sampleCount: number;
}) {
    const AnimatedComponent = useMemo(() => getAnimatedComponent(Component), [Component]);

    // Runs on the UI thread every frame; `sampleProps` is a trivial indexed
    // lookup into the precompiled tracks — no interpolation logic on the hot path.
    const animatedProps = useAnimatedProps(() => {
        // On iOS/Android these values bypass react-native-svg's JS prop layer
        // and land on the native view, which declares `matrix`, not
        // `transform`. The web build keeps the DOM-facing `transform` name.
        return sampleProps(tracks, progress.value, stepMs, sampleCount, NATIVE_SVG_VIEWS);
    }, [tracks, stepMs, sampleCount]);

    return (
        <AnimatedComponent {...staticProps} animatedProps={animatedProps}>
            {children}
        </AnimatedComponent>
    );
}


/**
 * react-native-svg elements whose `render()` returns `null`. They carry data for
 * their PARENT (a `<Stop>` is read by the gradient that owns it) rather than
 * producing a native view, so reanimated has nothing to attach to — wrapping one
 * in `Animated.createAnimatedComponent` throws
 * "Cannot find host instance for this component".
 */
const NON_HOST_TAGS = new Set(['stop', 'feMergeNode']);

/** Every host element component → its reanimated twin, built ONCE at load: a constant table like the
 *  attribute sets, never filled lazily. Shared by design — a new twin per render would be a new React
 *  component type and remount the subtree. */
const ANIMATED_SVG_COMPONENTS: ReadonlyMap<RnSvgComponent, AnimatedRnSvgComponent> = new Map(
    [...new Set(Object.entries(RN_SVG_COMPONENTS).filter(([tag]) => !NON_HOST_TAGS.has(tag)).map(([, C]) => C))]
        .map((C): [RnSvgComponent, AnimatedRnSvgComponent] => [C, Animated.createAnimatedComponent(C)]),
);

/**
 * Definition elements — they describe paint/geometry for something else rather
 * than drawing themselves. Their animated attributes (a gradient's `y1`, a
 * stop's `stop-color`) do not reliably flow through reanimated's animated-props
 * path, so an animated def is rendered by re-sampling from JS instead. There
 * are only ever a handful per document and they change slowly, so the cost is
 * negligible — visual elements still animate entirely on the UI thread.
 */
const SAMPLED_DEF_TAGS = new Set(['linearGradient', 'radialGradient', ...NON_HOST_TAGS]);

/** True when this subtree must be driven from JS rather than the UI thread:
 *  either the node itself is an animated def, or it owns an animated non-host
 *  child (an animated `<Stop>` only re-renders via its parent gradient). */
function needsJsSampling(node: PxNode, trackById: Map<string, PxElementTracks>): boolean {
    const id = node.id;
    if (SAMPLED_DEF_TAGS.has(String(node.type)) && id && trackById.has(id)) return true;
    return (node.children ?? []).some(c => needsJsSampling(c, trackById));
}

/**
 * Renders a subtree whose animation cannot run on the UI thread (see
 * {@link NON_HOST_TAGS}) by re-rendering it from JS with sampled values.
 *
 * Changing a `<Stop>`'s props does not re-render its parent gradient, so the
 * whole subtree is rebuilt — which is why this wraps the gradient rather than
 * the stop. The reaction itself runs on the UI thread and only crosses to JS
 * when the QUANTISED sample index changes, capping these few elements at
 * ~30fps instead of a JS call every frame.
 */
function SampledSubtree({
    node, trackById, progress, stepMs, sampleCount, renderOpts,
}: {
    node: PxNode;
    trackById: Map<string, PxElementTracks>;
    progress: DerivedValue<number>;
    stepMs: number;
    sampleCount: number;
    renderOpts: RenderRnNodeOptions;
}) {
    const [idx, setIdx] = useState(0);

    useAnimatedReaction(
        () => Math.floor(Math.round(progress.value / stepMs) / 2) * 2,   // half-rate
        (next, prev) => {
            if (next !== prev) runOnJS(setIdx)(next);
        },
        [stepMs]
    );

    const tMs = Math.min(Math.max(idx, 0), sampleCount - 1) * stepMs;

    return renderRnNode(node, {
        ...renderOpts,
        // Sampled values are baked in as PLAIN props — nothing reanimated-driven.
        decorate: (n, Component, staticProps, children, key) => {
            const id = n.id;
            const tracks = id ? trackById.get(id) : undefined;
            if (!tracks) return undefined;
            // Wire prop names, NOT the native ones: these go back through
            // react-native-svg's JS prop layer, which does the renaming itself.
            const sampled = sampleProps(tracks, tMs, stepMs, sampleCount);
            return createElement(Component, { ...staticProps, ...sampled, key }, children);
        },
    });
}



/** Overrides that shadow the document's own `animator` config. */
/** The override subset of the props — core's shared shape, not a local copy (review §9). */
type ConfigOverrides = PxPlaybackOverrideInput;

interface Compiled {
    /** Materialized document, or null when compilation failed. */
    doc: PxDocument | null;
    tracks: PxCompiledTracks;
    error: Error | null;
    /** The flows of the document (2026-11-22) — React Native plays the first that runs; absent: the document as it is. */
    plan?: PxUnitPlan;
}

/** Playable-but-empty tracks, so a failed compile still satisfies every hook
 *  below it — React forbids skipping hooks on an error path. */
const EMPTY_TRACKS: PxCompiledTracks = {
    duration: 1, iterations: 1, direction: PxPlaybackDirection.normal, delay: 0,
    fill: 'forwards', resetOnFinish: false, stepMs: 1, sampleCount: 2, elements: [],
};

// @px-importance important
/**
 * Materializes + compiles a document. Extracted from the component so the
 * whole thing sits behind one try/catch, and so it can be tested directly.
 */
function compileDocument(doc: PxDocument, overrides: ConfigOverrides, pinPoseFill: boolean, diag: PxDiagnostics, run?: PxRunLists): Compiled {
    // Migrate + check ONCE — the same `checked` stage and reporting as the web player's entry.
    const onProblems = (problems: Parameters<typeof reportDocumentProblems>[0]) => reportDocumentProblems(problems, diag);
    doc = prepareDocument(doc, { stage: PxDocStage.checked, onProblems });
    // §6: per-key transform channels still play (old migrated files), but are named as deprecated
    for (const w of validateDeprecatedTransformChannels(doc)) diag.warn(PxDiagnosticKind.document, PxDiagnosticCode.deprecatedTransformChannel, w);
    // The whole-document boundary diagnostic — see the note in the web player's entry; through the channel.
    reportDocumentDiagnostics(doc, '[SvgAnimationPlayer]', diag);

    // The per-instance override, applied to the WIRE document BEFORE anything reads the
    // config — `materializeAllInTree` samples motion paths against `duration`, so a later
    // patch would be read by none of the pipeline. Same call, same rules, on every surface.
    const overridden = applyPlaybackOverride(doc, overrides);
    for (const w of overridden.warnings) diag.warn(PxDiagnosticKind.usage, PxDiagnosticCode.timelineOverrideIgnored, w);
    doc = overridden.doc;

    // §10 / D5: in the play tier's ONE-SHOT world the pose contract beats the file's rest poses — pin
    // both sides (the first frame before, the last frame after), so the held poses are the same on
    // every file (a `whenFinished: jumpToStart` document would otherwise revert to its static attrs).
    if (pinPoseFill && resolvePlaybackWorld((getAnimatorConfig(doc) || {}).iterations) === PxPlaybackWorld.oneShot) {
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
    if (NATIVE_SVG_VIEWS) {
        prepared = carryPrep(prepared, openClosedTextPathTargets(prepared as PxNode) as PxDocument);
    }

    prepared = prepareDocument(prepared, { engine: PxTimelineEngine.native, freshIds: true });
    const tracks = compileTracks(prepared, { native: NATIVE_SVG_VIEWS });
    // streams (1.54): React Native plays ONE — the first that runs; the others are named once
    for (const unknown of unknownRunNames(prepared, run)) diag.warn(PxDiagnosticKind.usage, PxDiagnosticCode.runListNameUnknown, unknown.list, unknown.name);
    const plan = planUnits(prepared, run);
    if (plan && plan.units.length > 1) diag.warn(PxDiagnosticKind.host, PxDiagnosticCode.rnPlaysOneFlow, plan.units.slice(1).map(u => u.stream ?? flowNameOfUnit(plan, u)));
    return plan && plan.units.length ? { doc: prepared, tracks, error: null, plan } : { doc: prepared, tracks, error: null };
}

/** The current step's document and tracks of a planned document's first flow (2026-11-22) — what React Native plays. */
function compileStep(compiled: Compiled, stepIndex: number): Compiled {
    const { plan, doc } = compiled;
    if (!plan || !doc) return compiled;
    const step = Math.min(Math.max(stepIndex, 0), plan.units[0].steps.length - 1);
    const stepDoc = stepDocumentOf(doc, plan, 0, step, attributeOwnersOf(doc, plan));
    return { doc: stepDoc, tracks: compileTracks(stepDoc, { native: NATIVE_SVG_VIEWS }), error: null, plan };
}


// -- Main component ----------------------------------------------------------

/**
 * React Native component for rendering and controlling Pixodesk SVG animations.
 *
 * The document is materialized once through the shared core pipeline (effects,
 * loops, motion-path sampling, animated-`<use>` inlining — identical to the
 * web's `native` engine, NOT the frame loop, which keeps `<use>` live), compiled
 * into densely sampled per-element tracks, and
 * played back natively: a single reanimated value — the time of the whole
 * playback, moved by one linear `withTiming` on the UI thread — with per-element worklets
 * indexing the precompiled tracks. No JS-thread frame loop.
 * @public
 */
export function SvgAnimationPlayer({
    document: doc, timelineOptions,
    showAsStatic, showAtProgress, showAtTime, playback, disableActions, actions, playerRef, variables, variant, onVariableChange, flow, timelines,
    onReady, onPlaybackStart, onPlaybackStop, onPlaybackPause, onPlaybackResume, onPlaybackFinish, onDestroy, onError, fallback, onWarning, suppressWarnings, suppressErrors,
}: SvgAnimationPlayerProps): ReactElement | null {

    // -- Compile the document (once per doc/override change) ------------------

    // The override props are objects: a fresh literal every render would otherwise recompile the
    // whole document (materialize + compile tracks), which is the expensive path. Key on their
    // CONTENT instead — the override is small, the document is not.
    const overrideKey = JSON.stringify([timelineOptions ?? null, actions ?? null, flow ?? null, timelines ?? null]);

    // A re-created `doc` with the same content keeps the compiled tracks (core `deepEquals`, as in React and Vue).
    const docRef = useRef(doc);
    if (docRef.current !== doc && !deepEquals(docRef.current, doc)) docRef.current = doc;
    const stableDoc = docRef.current;


    /**
     * The diagnostics channel, built from the CURRENT props each time (API review §5).
     * Deliberately not hoisted into a wrapper closure: `(m, d) => onWarning?.(m, d)` would always
     * be a function, so the channel would believe a handler exists and the console fallback
     * would never fire for anyone who passed nothing.
     *
     * The handle, the worklet's finish callback and the unmount cleanup outlive the render that
     * built them, so callbacks and diagnostics are read through `latest` — refreshed every render
     * (as React's `callbacksRef`) — never the props they closed over.
     */
    const latest = useRef({ onReady, onPlaybackStart, onPlaybackStop, onPlaybackPause, onPlaybackResume, onPlaybackFinish, onDestroy, onWarning, onError, suppressWarnings, suppressErrors });
    latest.current = { onReady, onPlaybackStart, onPlaybackStop, onPlaybackPause, onPlaybackResume, onPlaybackFinish, onDestroy, onWarning, onError, suppressWarnings, suppressErrors };
    const makeDiag = (): PxDiagnostics => createDiagnostics(latest.current, '[SvgAnimationPlayer]');

    // ONE control-mode rule, decided in core and shared with React and Vue (API review §1/§7) —
    // resolved BEFORE compilation, because the play tier's pose contract pins `fillMode` there.
    const { mode: compMode, warnings: modeWarnings } =
        resolveControlMode({ showAsStatic, showAtProgress, showAtTime, playback, disableActions, actions });
    /** The file's entries (or the `actions` list given) are wired — load, tap, the visibility gate — only in the
     *  default mode; every other mode leaves them to its own driver. */
    const triggersDrive = !controlModeTakesOverTrigger(compMode);

    // The variables (docs/library/variables.md): one runtime per document; a change compiles the document again with
    // the new values on the next frame — the playback keeps running (accepted limit on React Native: a recompile,
    // where the web writes only the bound attributes). The player's own variables are not provided here yet.
    const runtime = useMemo(
        () => new PxVariablesRuntime(toPxDocument(stableDoc), { variables, variant }, makeDiag()),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- later values travel by `applyVariablesProp` below
        [stableDoc]);
    // the prop holds the names it gives — the file's own `variable.set` asks the app through `onVariableChange` (1.49)
    runtime.holdNames(Object.keys(variables ?? {}));
    runtime.setChangeListener(onVariableChange);
    const [variablesVersion, setVariablesVersion] = useState(0);
    useEffect(() => {
        let pending = false;
        return runtime.attach(() => {
            if (pending) return;
            pending = true;
            requestAnimationFrame(() => {
                pending = false;
                const changes = runtime.takeChanges();
                if (changes.names.size || changes.structural) setVariablesVersion(v => v + 1);
            });
        });
    }, [runtime]);
    const appliedVariables = useRef<{ runtime: PxVariablesRuntime; values: SvgAnimationPlayerProps['variables']; variant: string | null } | null>(null);
    useEffect(() => {
        const prev = appliedVariables.current;
        appliedVariables.current = { runtime, values: variables, variant: variant ?? null };
        if (!prev || prev.runtime !== runtime) return;   // created with these props
        if (prev.variant !== (variant ?? null)) runtime.api.setVariant(variant ?? null);
        applyVariablesProp(runtime.api, prev.values, variables);
    });
    /** One animator instance: a new document, override or mode — NOT a variable change, which only recompiles. */
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the token stands for the instance's inputs
    const instance = useMemo(() => ({}), [stableDoc, overrideKey, compMode]);

    const whole = useMemo((): Compiled => {
        try {
            return compileDocument(
                runtime.resolvedDocument(false),
                { timelineOptions, actions },
                compMode === PxControlMode.playback,
                makeDiag(),
                { flow, timelines },
            );
        } catch (e) {
            // A malformed document must not take the host screen down with it. This instance
            // will not play — an ERROR, reported once, here (review §25.1).
            const error = e instanceof Error ? e : new Error(String(e));
            makeDiag().error(PxDiagnosticKind.internal, PxDiagnosticCode.rnCompileFailed, error);
            return { doc: null, tracks: EMPTY_TRACKS, error };
        }
        // `timelineOptions` / `actions` are object props, so a fresh literal each render would recompile the whole
        // document. Key on their CONTENT — the override is small, unlike the document.
        // eslint-disable-next-line react-hooks/exhaustive-deps -- `overrideKey` stands for `timelineOptions` and `actions`; `makeDiag` is rebuilt per render on purpose (above)
    }, [runtime, overrideKey, compMode, variablesVersion]);

    // Flows (2026-11-22): the first flow's current step — its own document and tracks; a new document starts at its first step
    const actionsHeard = useMemo(() => {
        const { doc, plan } = whole;
        // what the file's actions do to the stream that plays, as the web wires them — a step's own document names none
        return doc ? getAnimatorConfig(plan ? unitConfigOf(doc, plan.units[0], plan) : doc)?.flatActions : undefined;
    }, [whole]);
    const switchSteps = useMemo(() => (whole.plan ? switchStepsOf(whole.plan.units[0], whole.plan, (whole.doc ? getAnimatorConfig(whole.doc)?.flatActions : undefined) ?? []) : []), [whole]);
    /** The flow's Entry step — where it begins, and where `flow.nextOrEntry` goes past the last (1.43). */
    const entryStep = Math.max(0, switchSteps.findIndex(s => s.initial));
    const [step, setStep] = useState<{ of: Compiled; index: number } | null>(null);
    const stepIndex = step?.of === whole ? step.index : entryStep;
    const compiled = useMemo(() => compileStep(whole, stepIndex), [whole, stepIndex]);
    // `show` (1.31; pointers 1.35): what holds now — the first unit's current step and the material it plays (React Native
    // plays the first unit only)
    const currentFlowSteps = useMemo((): PxShowNow => {
        const plan = whole.plan;
        const at = plan ? plan.units[0].steps[Math.min(Math.max(stepIndex, 0), plan.units[0].steps.length - 1)]?.id : undefined;
        if (!plan || at === undefined) return { steps: new Set(), materials: new Set() };
        return showNowOf(plan, [[at]]);
    }, [whole, stepIndex]);
    /** A step was entered by the flow: its playback starts once its tracks are in place. */
    const startOnEnter = useRef(false);
    /** The step playing, asked for again (2026-12-05): its playback from its start — set once the player is made. */
    const replayStep = useRef<(() => void) | null>(null);
    /** False when there is no such step. */
    const goToStep = (index: number): boolean => {
        if (index < 0 || index >= switchSteps.length) return false;
        if (index === stepIndex) { replayStep.current?.(); return true; }
        startOnEnter.current = true;
        setStep({ of: whole, index });
        return true;
    };
    /** A move of the flow by its action — past an end: nothing for `next` / `previous`; the Entry step for `nextOrEntry`, the
     *  last for `previousOrLast` (1.43). */
    const moveStep = (action: PxFlowAction): boolean => {
        const move = flowStepMoveOf(action);
        const to = move ? flowStepIndexAfter(stepIndex, switchSteps.length, move, entryStep) : undefined;
        return to !== undefined && goToStep(to);
    };

    const tracks: PxCompiledTracks = compiled.tracks;
    // How far a seek may go: unbounded when endless (review §3).
    const seekCeiling = seekCeilingMs(tracks.duration, tracks.iterations);

    // The time as JavaScript reads it. The picture's own time (`run` below) lives on the UI thread: a read of it from here
    // would wait for that thread, and right after a write give the old value. See `createRunClock`.
    const runClock = useMemo(() => createRunClock(seekCeiling), [seekCeiling]);

    // -- Playback state -------------------------------------------------------

    // ms of the WHOLE playback, moved by one linear animation — a pause, a seek or a turn starts another from any place.
    // Written at a jump (rest, seek, end), else it moves on from where it stands; JavaScript never reads it back.
    const run = useSharedValue(0);
    const { duration } = tracks;
    const evenBack = isReversedIteration(0, tracks.direction);
    const oddBack = isReversedIteration(1, tracks.direction);
    /** The frame `run` shows, ms within ONE iteration — all that the elements' worklets ever see. */
    const progress = useDerivedValue(() => frameOfRun(run.value, duration, evenBack, oddBack));
    /** Counts the movements of `run`: only the last one's end is an end of the playback. */
    const moveRef = useRef(0);
    const playingRef = useRef(false);
    const rateRef = useRef(1);
    /** It stands at rest: the next start waits the whole delay — not after a pause or a seek. */
    const delayDueRef = useRef(true);

    /** True when the current rate plays the timeline backwards. */
    const reversePlayback = () => rateRef.current < 0;

    /** Whether the picture stays at the end it reached — else it goes back to the start (`resetOnFinish`, no forwards fill). */
    const holdsEnd = !tracks.resetOnFinish && tracks.fill !== 'none' && tracks.fill !== 'backwards';

    /** The player's one executor (D5) — attached by `composeApiExtras` below; the natural end goes to it. */
    let executor: PxPlayExecutor | undefined;

    const notifyFinish = (move: number) => {
        if (move !== moveRef.current) return;     // the end of a movement another one has replaced meanwhile
        playingRef.current = false;
        const endMs = reversePlayback() ? 0 : Number.isFinite(seekCeiling) ? seekCeiling : tracks.duration;
        runClock.seek(endMs);
        runClock.stop();
        placeAt(holdsEnd ? endMs : 0);
        // a step that goes on at its end (2026-11-22): the flow's — no finish is told. Its ways on, in the file's order: the first
        // whose `when.condition` holds, read off the variables now (2026-12-04: branches at a step's end); none — it stays
        // — a stop's way back to the start is no end of the step
        const end = executor?.state() === PxPlaybackState.returning ? undefined : switchSteps[stepIndex]?.ends.find(e => e.condition === undefined || isConditionTrue(e.condition, name => runtime.valueOf(name)));
        const then = end?.then;
        // a `flow.next` / `flow.previous` past an end of the flow (1.30): it stays, finished as usual
        const to = !then ? undefined : 'flowStep' in then ? switchSteps.findIndex(s => s.id === then.flowStep)
            : flowStepIndexAfter(stepIndex, switchSteps.length, then.move, entryStep);
        if (to !== undefined) {
            goToStep(to);
            return;
        }
        executor?.onNaturalFinish();              // the executor tells `onPlaybackFinish`, then `whenFinished`
    };

    /** The picture moves on from where it stands — to the end, or back to the start. Set up on the UI thread, which knows the place. */
    const moveOn = () => {
        playingRef.current = true;
        const speed = Math.abs(rateRef.current) || 1;
        const backwards = reversePlayback();
        const target = backwards ? 0 : Number.isFinite(seekCeiling) ? seekCeiling : endlessRunMs(tracks.duration);
        const waitMs = backwards ? 0 : runClock.waitLeft() / speed;   // what is left of the delay — a way back has none
        const move = ++moveRef.current;
        runOnUI(() => {
            'worklet';
            cancelAnimation(run);     // else a timing to the same target goes on with the old one's start
            const animation = withTiming(target, { duration: Math.abs(target - run.value) / speed, easing: Easing.linear }, (finished?: boolean) => {
                'worklet';
                if (finished) runOnJS(notifyFinish)(move);
            });
            run.value = waitMs > 0 ? withDelay(waitMs, animation) : animation;
        })();
    };

    /** The picture at `ms` of the whole playback; whatever moved it is over. */
    const placeAt = (ms: number) => {
        moveRef.current++;
        run.value = ms;
    };

    /** At rest, at the start — nothing is left of a wait or of the way so far. */
    const toRest = () => {
        placeAt(0);
        playingRef.current = false;
        runClock.seek(0);
        runClock.stop();
        delayDueRef.current = true;
    };

    // the engine's primitives — `composeApiExtras` builds the public `playback` on top
    const api: PxPlayTarget = {
        isPlaying: () => playingRef.current,
        play: () => {
            // a play at the end begins again, from rest; a run backwards from the start begins at the end (as WAAPI's `play()`)
            const finite = Number.isFinite(seekCeiling);
            if (!reversePlayback()) { if (finite && runClock.now() >= seekCeiling) toRest(); }
            else if (finite && !runClock.waitLeft()) {
                if (runClock.now() <= 0) runClock.seek(seekCeiling);
                // the way back begins at the last frame, also where the finish did not hold it
                if (runClock.now() >= seekCeiling) placeAt(seekCeiling);
            }
            // from rest the delay is waited first; a run backwards has none
            const waits = delayDueRef.current && !reversePlayback() && tracks.delay > 0;
            delayDueRef.current = false;
            runClock.start(rateRef.current, waits ? -tracks.delay : undefined);
            moveOn();
        },
        pause: () => {
            moveRef.current++;
            cancelAnimation(run);
            playingRef.current = false;
            runClock.stop();
        },
        jumpToStart: toRest,
        getPlaybackSpeed: () => rateRef.current,
        setPlaybackSpeed: (rate: number) => {
            if (!isValidPlaybackRate(rate)) {
                makeDiag().warn(PxDiagnosticKind.usage, PxDiagnosticCode.rateRejected);
                return;
            }
            rateRef.current = rate;
            if (playingRef.current) {
                runClock.start(rate);   // resume from the current time at the new rate
                moveOn();
            }
        },

        // The engine's one clock: ms from the start of the WHOLE playback (review §3); the per-iteration reads are
        // composed on top (`composeApiExtras`).
        getTotalTime: () => runClock.now(),

        setTotalTime: (t: number) => {
            delayDueRef.current = false;
            const at = clampSeekMs(t, seekCeiling);
            runClock.seek(at);
            placeAt(at);
            // a seek while it plays goes on from there
            if (playingRef.current) moveOn(); else runClock.stop();
        },

    };
    // `playback` (the buttons, the seeks, the reads) — the one shared rule (review §10, D5), same composer as the web
    // engines; the play keys come off the compiled document's runtime view; the playback events are the executor's.
    const view = compiled.doc ? getAnimatorConfig(compiled.doc) : undefined;
    const playbackListeners = {
        onPlaybackStart: () => latest.current.onPlaybackStart?.(),
        onPlaybackStop: () => latest.current.onPlaybackStop?.(),
        onPlaybackPause: () => latest.current.onPlaybackPause?.(),
        onPlaybackResume: () => latest.current.onPlaybackResume?.(),
        onPlaybackFinish: () => latest.current.onPlaybackFinish?.(),
    };
    const player = composeApiExtras(api, { ...view, playbackListeners, duration: tracks.duration, iterations: tracks.iterations === Infinity ? 'infinite' : tracks.iterations }, (cb) => { requestAnimationFrame(cb); });
    executor = player.playExecutor;
    /** A step the flow goes to plays from its start at once: only the stream's own start waits the delay. */
    const playEntered = () => {
        toRest();                                             // the step before stands where it ended
        player.timeline.start();
        if (runClock.waitLeft() > 0) api.setTotalTime(0);     // a seek drops the wait
    };
    replayStep.current = playEntered;
    // the flow's controls (2026-11-22): one flow; a change is a cut (no `transition` on React Native)
    if (switchSteps.length) {
        const moves: PxFlowControls = {
            next: () => { moveStep(PxFlowAction.next); },
            previous: () => { moveStep(PxFlowAction.previous); },
            nextOrEntry: () => { moveStep(PxFlowAction.nextOrEntry); },
            previousOrLast: () => { moveStep(PxFlowAction.previousOrLast); },
            // the page says a step's name; the flow's steps are known by their keys (1.35)
            goTo: name => { goToStep(switchSteps.findIndex(s => flowStepOfKey(s.id)?.step === name)); },
            get: () => flowStepOfKey(switchSteps[stepIndex].id)?.step,
            getAll: () => switchSteps.map(s => flowStepOfKey(s.id)?.step).filter((n): n is string => n !== undefined),
        };
        // the one stream it plays (1.54): the flow's buttons and moves are that stream's
        const { start, play, stop, pause, resume } = player.timeline;
        const stream: PxStreamHandle = { start, play, stop, pause, resume, ...moves };
        const name = whole.plan?.units[0].stream;
        player.flow = { ...stream, getStream: wanted => wanted === undefined || wanted === name ? stream : undefined, getStreams: () => name !== undefined ? [name] : [] };
    }
    // a negative delay skips ahead, at the first start only: it stands there from the beginning
    useEffect(() => {
        if (tracks.delay < 0) api.setTotalTime(-tracks.delay);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per instance
    }, [instance]);

    // a step the flow entered plays from its start, once its tracks are in place
    useEffect(() => {
        if (!startOnEnter.current) return;
        startOnEnter.current = false;
        playEntered();
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per entered step
    }, [compiled]);

    // `onReady` (review §14): the animator exists and the tree is rendered — once per compiled
    // instance, asynchronously like the web player fires it.
    useEffect(() => {
        if (!compiled.error) queueMicrotask(() => latest.current.onReady?.());
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per instance: a variable's recompile is not a new animator
    }, [instance]);

    /** The last APPLIED declarative props, per compiled animator (§10). */
    const prevPlaybackRef = useRef<{ instance: object; props: PxDeclarativeProps } | null>(null);

    // The ref is an ambient CAPABILITY, never a mode (§10) — but a WRITE call landing while a
    // declarative driver owns playback is the actual collision: warn (PX1503) and apply. Under `showAsStatic` a write is
    // ignored with a warning (PX1506), as on the web.
    useImperativeHandle(playerRef, () => {
        const write = (call: string, run: () => void): void => {
            if (compMode === PxControlMode.static) {
                makeDiag().warn(PxDiagnosticKind.usage, PxDiagnosticCode.showAsStaticIgnoresCall, call);
                return;
            }
            if (compMode === PxControlMode.playback || compMode === PxControlMode.fixedTime) {
                makeDiag().warn(PxDiagnosticKind.usage, PxDiagnosticCode.imperativeOverDeclarative, call);
            }
            run();
        };
        // ONE forwarder for every wrapper (core `forwardPlaybackControls`); a write warns first when a driver prop owns playback
        return {
            timeline: forwardPlaybackControls(() => player.timeline, (call, run) => write(call, () => run(player.timeline))),
            flow: forwardFlowControls(() => player.flow, (call, run) => write(call, () => run(player.flow))),
            // React Native plays the first stream of the flow only (2026-11-20; 1.35: no play requests, no other flow or timeline to find)
            getFlow: (name?: string): PxFlowHandle | undefined => name === undefined || name === whole.plan?.units[0]?.flow ? player.flow : undefined,
            getTimeline: (): PxTimelineHandle | undefined => undefined,
            playFlow: (name: string) => { makeDiag().warn(PxDiagnosticKind.host, PxDiagnosticCode.rnPlaysOneFlow, [name]); },
            playTimelines: (names: Array<string>) => { makeDiag().warn(PxDiagnosticKind.host, PxDiagnosticCode.rnPlaysOneFlow, names); },
            variables: runtime.api,
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- `api` / `makeDiag` read callbacks and diagnostics through `latest`; the rest changes only with `compiled`
    }, [compiled, compMode, runtime]);

    // -- Declarative control --------------------------------------------------

    // The EFFECTIVE entries and gate, read back off the COMPILED document's runtime view — so they
    // already reflect the `timelineOptions` override and an `actions` list given, all applied before
    // compilation. Resolved through core's one table, so a document means the same here as on the
    // web: no `whenOutOfView` = 'pause'.
    const trigger = resolveTriggers(actionsHeard, switchSteps.map(s => s.id));
    const gate = resolveGate(view);
    const whenFinished = resolveActions(view).whenFinished;
    /** What a `load` presses — a start, a play, or nothing. */
    const loadPress = trigger.startPlayback.includes(PxTriggerEvent.load) ? () => player.timeline.start()
        : trigger.playPlayback.includes(PxTriggerEvent.load) ? () => player.timeline.play() : undefined;
    /** Whether visibility governs this document. `continue` means "run wherever it is". */
    const gated = gate.outOfView !== PxOutOfViewBehavior.continue;

    useEffect(() => {
        const diag = makeDiag();
        for (const w of modeWarnings) diag.warn(PxDiagnosticKind.usage, PxDiagnosticCode.controlPropsConflict, w);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [modeWarnings.join('|')]);

    useEffect(() => {
        if (compMode === PxControlMode.fixedTime) {
            // the frame to show — `showAtTime` ms inside the iteration, `showAtProgress` counted in iterations (1.26); the
            // seek rule holds it, paused there
            if (showAtTime !== undefined) player.timeline.setCurrentTime(showAtTime);
            else player.timeline.setCurrentProgress(showAtProgress ?? 0);
            return;
        }
        if (compMode === PxControlMode.playback) {
            // ONE shared rule (§10, `resolveDeclarativePlayback` in core — same as React and
            // Vue): the lever's position — off · on · paused — and a change between two positions is one
            // or two of the four buttons. HOW each step moves is the timeline's `actions`, performed by the
            // executor behind the buttons. A new `compiled` is a new animator — the carried-over props then
            // apply from scratch (mount semantics: no animation).
            const world = resolvePlaybackWorld(tracks.iterations === Infinity ? 'infinite' : tracks.iterations);
            const prev = prevPlaybackRef.current?.instance === instance ? prevPlaybackRef.current.props : undefined;
            const position: PxDeclarativeProps = { playback };
            const { actions } = resolveDeclarativePlayback({ world, prev, next: position });
            prevPlaybackRef.current = { instance, props: position };
            for (const action of actions) applyDeclarativeAction(player.timeline, action);
            return;
        }
        // a listed `click` starts from its own handler below, and a GATED document starts from the
        // visibility poll — calling timeline.start() here as well would defeat the gate.
        if (triggersDrive && loadPress && !gated) loadPress();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [instance, compMode, playback, showAtProgress, showAtTime]);

    // THE VISIBILITY GATE — permission to run, whatever started the animation, exactly as on the
    // web (`PxVisibilityGate`). React Native has no IntersectionObserver, so visibility is sampled
    // by measuring the view against the window box. The poll is cheap (a native measure every
    // 200ms) and only runs while the gate is active, which a `continue` out-of-view behavior turns off.
    const scrollRef = useRef<View | null>(null);
    const inViewRef = useRef(false);
    useEffect(() => {
        if (!triggersDrive || !gated) return;
        const threshold = gate.inViewThreshold;
        inViewRef.current = false;
        /** A `load` press is owed until the first entry; after that the executor undoes what leaving did. */
        let pendingRun = loadPress;

        const check = () => {
            const node = scrollRef.current;
            if (!node) return;
            node.measureInWindow((_x, y, _w, h) => {
                if (!h) return;
                const screen = Dimensions.get('window').height;
                const visible = Math.max(0, Math.min(y + h, screen) - Math.max(y, 0));
                const ratio = visible / h;
                const isIn = ratio > 0 && ratio >= threshold;
                if (isIn === inViewRef.current) return;
                inViewRef.current = isIn;
                // as the web gate: leaving and returning press the executor's real buttons (1.26)
                if (isIn) {
                    const run = pendingRun;
                    pendingRun = undefined;
                    if (run) run();
                    else player.playExecutor.returnToView();
                } else {
                    player.playExecutor.leaveView(gate.outOfView);   // 'continue' never reaches here — the poll does not run
                }
            });
        };

        check();
        const id = setInterval(check, 200);
        return () => clearInterval(id);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [instance, triggersDrive, gated, gate.outOfView]);

    // Stop cleanly on unmount / doc swap — and say so, the way the web's destroy() does (§18):
    // both are "the animator was thrown away", so `onDestroy` fires.
    useEffect(() => {
        return () => {
            toRest();   // the next document starts at its own start, its delay whole
            latest.current.onDestroy?.();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per instance: a variable's recompile keeps the playback running
    }, [instance]);

    // -- Render ---------------------------------------------------------------

    const trackById = useMemo(() => {
        const map = new Map<string, PxElementTracks>();
        for (const el of tracks.elements) map.set(el.id, el);
        return map;
    }, [tracks]);

    const warningsRef = useRef<Array<string>>([]);
    const renderErrorRef = useRef<Error | null>(null);
    const root = useMemo(() => {
        warningsRef.current = [];
        renderErrorRef.current = null;
        if (!compiled.doc) return null;

        const renderOpts: RenderRnNodeOptions = {
            warnings: warningsRef.current,
            defs: getDefinitions(compiled.doc),
            currentFlowSteps,
        };
        try {
            // `showAsStatic`: the picture as drawn — the static tree, no animated element at all
            if (compMode === PxControlMode.static) return renderRnNode(compiled.doc as PxNode, renderOpts);
            return renderRnNode(compiled.doc as PxNode, {
                ...renderOpts,
                decorate: (node, Component, staticProps, children, key) => {
                    // An animated definition subtree (gradient / its stops) cannot be
                    // driven on the UI thread — hand the WHOLE subtree to the
                    // JS-sampled renderer and stop descending here.
                    if (needsJsSampling(node, trackById)) {
                        return (
                            <SampledSubtree
                                key={key}
                                node={node}
                                trackById={trackById}
                                progress={progress}
                                stepMs={tracks.stepMs}
                                sampleCount={tracks.sampleCount}
                                renderOpts={renderOpts}
                            />
                        );
                    }

                    const id = node.id;
                    const elTracks = id ? trackById.get(id) : undefined;
                    if (!elTracks) return undefined;
                    return (
                        <AnimatedPxElement
                            key={key}
                            Component={Component}
                            staticProps={staticProps}
                            tracks={elTracks}
                            progress={progress}
                            stepMs={tracks.stepMs}
                            sampleCount={tracks.sampleCount}
                        >
                            {children}
                        </AnimatedPxElement>
                    );
                },
            });
        } catch (e) {
            // Building the element tree threw — this instance will not play: report it once
            // (an ERROR, review §25.1) and render nothing rather than unmount the host screen.
            const error = e instanceof Error ? e : new Error(String(e));
            renderErrorRef.current = error;
            makeDiag().error(PxDiagnosticKind.internal, PxDiagnosticCode.rnRenderFailed, error);
            return null;
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [compiled, trackById, compMode, currentFlowSteps]);

    useEffect(() => {
        const diag = makeDiag();
        // `platform`: these come from the react-native-svg prop mapper — shapes this renderer
        // cannot express, rather than anything wrong with the file.
        for (const w of warningsRef.current) diag.warn(PxDiagnosticKind.platform, PxDiagnosticCode.rnUnsupported, w);
    }, [root]);

    // A compile/render failure was reported where it was caught (once, as an error); here it
    // only decides what to show.
    const failure = compiled.error ?? renderErrorRef.current;
    if (failure) return fallback ? fallback(failure) : null;

    // A listed `click` — the touch analogue of the web player's click event, read by the same state
    // rule (core's `triggerActionFor`): the editor's click toggle taps to play and taps again to pause.
    // Hover has no touch equivalent, so `hoverIn` / `hoverOut` are left to the host app.
    let content: ReactElement | null = root;

    if (triggersDrive && triggerListsEvent(trigger, PxTriggerEvent.click) && root) {
        content = (
            <Pressable
                onPress={() => {
                    // the flow's moves first, as on the web; the step they enter plays
                    const moved = trigger.flows.filter(f => f.keys.includes(PxTriggerEvent.click))
                        .map(f => f.flowStep !== undefined ? goToStep(switchSteps.findIndex(s => s.id === f.flowStep)) : moveStep(f.name));
                    if (moved.includes(true)) return;
                    switch (triggerActionFor(trigger, player.playExecutor.state(), PxTriggerEvent.click, whenFinished)) {
                        case PxTriggerAction.startPlayback: player.timeline.start(); break;
                        case PxTriggerAction.playPlayback: player.timeline.play(); break;
                        case PxTriggerAction.resumePlayback: player.timeline.resume(); break;
                        case PxTriggerAction.pausePlayback: player.timeline.pause(); break;
                        case PxTriggerAction.stopPlayback: player.timeline.stop(); break;
                    }
                }}
            >
                {root}
            </Pressable>
        );
    }

    // The gate measures the view, so it must survive in the native tree:
    // `collapsable={false}` keeps it there.
    if (triggersDrive && gated && content) {
        content = <View ref={scrollRef} collapsable={false}>{content}</View>;
    }

    // Catches what the try/catch above cannot: throws during React's own render
    // and commit of the tree — react-native-svg internals, reanimated failing
    // to attach to a component that turns out not to be a host view, and so on.
    return (
        <PxRnErrorBoundary fallback={fallback} diag={makeDiag()}>
            {content}
        </PxRnErrorBoundary>
    );
}

export default SvgAnimationPlayer;
