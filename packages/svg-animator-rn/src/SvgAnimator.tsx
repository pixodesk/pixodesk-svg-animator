// @px-area entry
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

import {
    getDefinitions, PxDiagnosticCode, PxDiagnosticKind, PxTriggerEvent, toPxDocument, type PxAnimationPlayerCallbacks, type PxAnimationPlayerHandle, type PxDiagnostics,
    type PxDocumentJson, type PxFlowStepProps, type PxNode, type PxPlaybackOverride, type PxRunListProps, type PxTimelineHandle, type PxVariablesOptions,
} from '@pixodesk/svg-animator-core';
import {
    applyDeclarativeAction, applyVariablesProp, forwardFlowControls, forwardPlaybackControls, isReversedIteration, PxControlMode, PxVariablesRuntime, resolveControlMode,
    resolveDeclarativePlayback, type PxControlProps, type PxDeclarativeProps,
} from '@pixodesk/svg-animator-core/engine';
import { createDiagnostics, deepEquals } from '@pixodesk/svg-animator-core/internal';
import React, {
    createElement, useEffect, useImperativeHandle, useMemo, useRef, useState, useSyncExternalStore, type ComponentType, type ReactElement, type ReactNode,
} from 'react';
import { Platform, Pressable, View } from 'react-native';
import Animated, {
    cancelAnimation,
    useAnimatedReaction,
    Easing,
    ReduceMotion,
    runOnJS,
    runOnUI,
    useAnimatedProps,
    useDerivedValue,
    useSharedValue,
    withDelay,
    withTiming,
    type AnimatedProps,
    type DerivedValue,
    type SharedValue,
} from 'react-native-reanimated';
import { compileDocument } from './PxRnCompile';
import { PxRnErrorBoundary } from './PxRnErrorBoundary';
import type { PxRnMotion } from './PxRnLeg';
import { createRnPlayer } from './PxRnPlayer';
import { renderRnNode, type RenderRnNodeOptions } from './PxRnRender';
import { DRAWN_FRAME, frameOfRun, REST_MS, sampleProps, type PxElementTracks } from './PxRnTracks';
import { RN_SVG_COMPONENTS, type RnSvgComponent, type RnSvgProps } from './PxRnTypeMap';
import { screenVisibilityMeter } from './PxRnVisibility';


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
export type SvgAnimationPlayerProps = PxPlaybackOverride & PxControlProps & Omit<PxVariablesOptions, 'cssVariables'> & PxFlowStepProps & PxRunListProps & PxAnimationPlayerCallbacks & {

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
const DRAWN_INDEX = -1;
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
    const [idx, setIdx] = useState(DRAWN_INDEX);

    useAnimatedReaction(
        () => progress.value <= DRAWN_FRAME ? DRAWN_INDEX : Math.floor(Math.round(progress.value / stepMs) / 2) * 2,   // half-rate
        (next, prev) => {
            if (next !== prev) runOnJS(setIdx)(next);
        },
        [stepMs]
    );

    const tMs = Math.min(Math.max(idx, 0), sampleCount - 1) * stepMs;

    return renderRnNode(node, {
        ...renderOpts,
        // Sampled values are baked in as PLAIN props — nothing reanimated-driven; at rest the subtree is as it is drawn.
        decorate: idx === DRAWN_INDEX ? undefined : (n, Component, staticProps, children, key) => {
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


/** Where the picture is, kept on the UI thread: ms of the WHOLE playback, moved by one linear animation. JavaScript tells it to jump or to
 *  move on and never reads it back — a read would wait for that thread, and right after a write give the old value. */
function useMotion(): { readonly run: SharedValue<number>; readonly motion: PxRnMotion } {
    const run = useSharedValue(REST_MS);
    const motion = useMemo((): PxRnMotion => {
        /** Counts what `run` is told: only the last movement's end is an arrival. */
        let told = 0;
        let arrive: (() => void) | undefined;
        const arrived = (move: number): void => {
            if (move !== told) return;
            const then = arrive;
            arrive = undefined;
            then?.();
        };
        return {
            place: ms => {
                told++;
                run.value = ms;
            },
            hold: () => {
                told++;
                cancelAnimation(run);
            },
            moveTo: (target, speed, waitMs, onArrive) => {
                const move = ++told;
                arrive = onArrive;
                // set up on the UI thread, which knows where the picture stands
                runOnUI(() => {
                    'worklet';
                    cancelAnimation(run);     // else a timing to the same target goes on with the old one's start
                    // played whatever the phone's Reduce Motion says, as on the web: skipped, it would jump to its last frame
                    const animation = withTiming(target, { duration: Math.abs(target - run.value) / speed, easing: Easing.linear, reduceMotion: ReduceMotion.Never }, (finished?: boolean) => {
                        'worklet';
                        if (finished) runOnJS(arrived)(move);
                    });
                    run.value = waitMs > 0 ? withDelay(waitMs, animation, ReduceMotion.Never) : animation;
                })();
            },
        };
    }, [run]);
    return { run, motion };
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
 *
 * The component only draws and measures; what plays, and why, is `createRnPlayer`'s — one player per document.
 * @public
 */
export function SvgAnimationPlayer({
    document: doc, timelineOptions,
    showAsStatic, showAtProgress, showAtTime, playback, disableActions, actions, playerRef, variables, variant, onVariableChange, flowSteps, flow, timelines,
    onReady, onPlaybackStart, onPlaybackStop, onPlaybackPause, onPlaybackResume, onPlaybackFinish, onFlowStepChange, onDestroy, onError, fallback, onWarning, suppressWarnings, suppressErrors,
}: SvgAnimationPlayerProps): ReactElement | null {

    // The override props are objects: a fresh literal every render would otherwise recompile the
    // whole document (materialize + compile tracks), which is the expensive path. Key on their
    // CONTENT instead — the override is small, the document is not.
    const overrideKey = JSON.stringify([timelineOptions ?? null, actions ?? null]);
    const runKey = JSON.stringify([flow ?? null, timelines ?? null]);
    const flowStepsKey = JSON.stringify(flowSteps ?? null);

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
     * The player and the handle outlive the render that built them, so callbacks and diagnostics are read
     * through `latest` — refreshed every render (as React's `callbacksRef`) — never the props they closed over.
     */
    const latest = useRef<PxAnimationPlayerCallbacks>({});
    latest.current = { onReady, onPlaybackStart, onPlaybackStop, onPlaybackPause, onPlaybackResume, onPlaybackFinish, onFlowStepChange, onDestroy, onWarning, onError, suppressWarnings, suppressErrors };
    const makeDiag = (): PxDiagnostics => createDiagnostics(latest.current, '[SvgAnimationPlayer]');

    // ONE control-mode rule, decided in core and shared with React and Vue (API review §1/§7) —
    // resolved BEFORE compilation, because the play tier's pose contract pins `fillMode` there.
    const { mode: compMode, warnings: modeWarnings } =
        resolveControlMode({ showAsStatic, showAtProgress, showAtTime, playback, disableActions, actions });

    // The variables (docs/library/variables.md): one runtime per document; a change compiles the document again with
    // the new values on the next frame — the playback goes on (accepted limit on React Native: a recompile,
    // where the web writes only the bound attributes). The player's own variables are not provided here yet.
    const runtime = useMemo(
        () => new PxVariablesRuntime(toPxDocument(stableDoc), { variables, variant }, makeDiag()),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- later values travel by `applyVariablesProp` below
        [stableDoc]);
    // the prop holds the names it gives — the file's own `variable.set` asks the app through `onVariableChange` (1.49)
    runtime.holdNames(Object.keys(variables ?? {}));
    runtime.setChangeListener(onVariableChange);
    const appliedVariables = useRef<{ runtime: PxVariablesRuntime; values: SvgAnimationPlayerProps['variables']; variant: string | null } | null>(null);
    useEffect(() => {
        const prev = appliedVariables.current;
        appliedVariables.current = { runtime, values: variables, variant: variant ?? null };
        if (!prev || prev.runtime !== runtime) return;   // created with these props
        if (prev.variant !== (variant ?? null)) runtime.api.setVariant(variant ?? null);
        applyVariablesProp(runtime.api, prev.values, variables);
    });

    // -- The player -----------------------------------------------------------

    const { run, motion } = useMotion();
    /** The component's own view — measured while the visibility gate is on. */
    const viewRef = useRef<View | null>(null);

    /** One per document, override and mode — a render, a variable's change or another `flow` keeps it. */
    const player = useMemo(() => createRnPlayer({
        runtime,
        compile: lists => compileDocument(runtime.resolvedDocument(false), {
            overrides: { timelineOptions, actions }, mode: compMode, run: lists, native: NATIVE_SVG_VIEWS, diag: makeDiag(),
        }),
        run: { flow, timelines },
        flowSteps,
        isStatic: compMode === PxControlMode.static,
        native: NATIVE_SVG_VIEWS,
        motion,
        meter: screenVisibilityMeter(() => viewRef.current),
        callbacks: () => latest.current,
        diag: makeDiag,
        raf: cb => { requestAnimationFrame(cb); },
        // eslint-disable-next-line react-hooks/exhaustive-deps -- `overrideKey` stands for `timelineOptions` and `actions`; the callbacks are read through `latest`; `flow`, `timelines` and `flowSteps` travel by the effects below
    }), [runtime, overrideKey, compMode, motion]);

    const content = useSyncExternalStore(player.subscribe, player.getContent);
    const { tracks } = content;
    // in this order: what is drawn is known to the player before it starts
    useEffect(() => { player.drawn(content); }, [player, content]);
    /** Counts the player's starts — what a control prop has applied belongs to one (a new player, a strict-mode remount). */
    const starts = useRef(0);
    useEffect(() => {
        starts.current++;
        return player.attach();
    }, [player]);

    const given = useRef({ player, runKey, flowStepsKey });
    useEffect(() => {
        const before = given.current;
        given.current = { player, runKey, flowStepsKey };
        if (before.player !== player) return;   // made with these props
        if (before.runKey !== runKey) player.setRun({ flow, timelines });
        if (before.flowStepsKey !== flowStepsKey) player.holdSteps(flowSteps);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- the keys stand for the props, by value
    }, [player, runKey, flowStepsKey]);

    // The ref is an ambient CAPABILITY, never a mode (§10) — but a WRITE call landing while a
    // declarative driver owns playback is the actual collision: warn (PX1503) and apply. Under `showAsStatic` a write is
    // ignored with a warning (PX1506), as on the web.
    useImperativeHandle(playerRef, () => {
        const write = (call: string, press: () => void): void => {
            if (compMode === PxControlMode.static) {
                makeDiag().warn(PxDiagnosticKind.usage, PxDiagnosticCode.showAsStaticIgnoresCall, call);
                return;
            }
            if (compMode === PxControlMode.playback || compMode === PxControlMode.fixedTime) {
                makeDiag().warn(PxDiagnosticKind.usage, PxDiagnosticCode.imperativeOverDeclarative, call);
            }
            press();
        };
        // ONE forwarder for every wrapper (core `forwardPlaybackControls`); a write warns first when a driver prop owns playback
        return {
            timeline: forwardPlaybackControls(() => player.timeline, (call, press) => write(call, () => press(player.timeline))),
            flow: forwardFlowControls(() => player.flow, (call, press) => write(call, () => press(player.flow))),
            getFlow: (name?: string) => player.getFlow(name),
            // React Native plays the first stream of the flow only (2026-11-20; 1.35: no play requests, no other timeline to find)
            getTimeline: (): PxTimelineHandle | undefined => undefined,
            playFlow: (name: string) => { makeDiag().warn(PxDiagnosticKind.host, PxDiagnosticCode.rnPlaysOneFlow, [name]); },
            playTimelines: (names: Array<string>) => { makeDiag().warn(PxDiagnosticKind.host, PxDiagnosticCode.rnPlaysOneFlow, names); },
            variables: runtime.api,
        };
         
    }, [player, compMode, runtime]);

    // -- Declarative control --------------------------------------------------

    useEffect(() => {
        const diag = makeDiag();
        for (const w of modeWarnings) diag.warn(PxDiagnosticKind.usage, PxDiagnosticCode.controlPropsConflict, w);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [modeWarnings.join('|')]);

    // The `playback` prop — ONE shared rule (§10, `resolveDeclarativePlayback` in core, same as React and Vue): the lever's
    // position — off · on · paused — and a change between two positions is one or two of the four buttons. HOW each step
    // moves is the timeline's `actions`, performed by the executor behind the buttons. A player just started applies the
    // position from scratch.
    const applied = useRef<{ start: number; props: PxDeclarativeProps } | null>(null);
    useEffect(() => {
        const position: PxDeclarativeProps = { playback };
        if (compMode === PxControlMode.playback) {
            const prev = applied.current?.start === starts.current ? applied.current.props : undefined;
            for (const action of resolveDeclarativePlayback({ world: player.world, prev, next: position }).actions) applyDeclarativeAction(player.timeline, action);
        }
        applied.current = { start: starts.current, props: position };
    }, [player, compMode, playback]);

    // The frame to show — `showAtTime` ms inside the iteration, `showAtProgress` counted in iterations (1.26); the
    // seek rule holds it, paused there
    useEffect(() => {
        if (compMode !== PxControlMode.fixedTime) return;
        if (showAtTime !== undefined) player.timeline.setCurrentTime(showAtTime);
        else player.timeline.setCurrentProgress(showAtProgress ?? 0);
    }, [player, compMode, showAtProgress, showAtTime]);

    // -- Render ---------------------------------------------------------------

    const { duration } = tracks;
    const evenBack = isReversedIteration(0, tracks.direction);
    const oddBack = isReversedIteration(1, tracks.direction);
    // `whenIdle: static` — no backwards fill: at rest, and through the delay, the picture is as drawn
    const restsDrawn = tracks.fill === 'none' || tracks.fill === 'forwards';
    /** The frame `run` shows, ms within ONE iteration — all that the elements' worklets ever see. */
    const progress = useDerivedValue(() => frameOfRun(run.value, duration, evenBack, oddBack, restsDrawn));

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
        if (!content.doc) return null;

        const renderOpts: RenderRnNodeOptions = {
            warnings: warningsRef.current,
            defs: getDefinitions(content.doc),
            currentFlowSteps: content.show,
        };
        try {
            // `showAsStatic`: the picture as drawn — the static tree, no animated element at all
            if (compMode === PxControlMode.static) return renderRnNode(content.doc as PxNode, renderOpts);
            return renderRnNode(content.doc as PxNode, {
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
    }, [content, trackById, compMode]);

    useEffect(() => {
        const diag = makeDiag();
        // `platform`: these come from the react-native-svg prop mapper — shapes this renderer
        // cannot express, rather than anything wrong with the file.
        for (const w of warningsRef.current) diag.warn(PxDiagnosticKind.platform, PxDiagnosticCode.rnUnsupported, w);
    }, [root]);

    // A compile/render failure was reported where it was caught (once, as an error); here it
    // only decides what to show.
    const failure = content.error ?? renderErrorRef.current;
    if (failure) return fallback ? fallback(failure) : null;

    // An entry on a `click`, `pointerDown` or `pointerUp` of the whole picture is heard as a touch of it, read by the same rule as on
    // the web (core's action rule). Hover has no touch equivalent: an entry on it is reported (PX1606).
    let picture: ReactElement | null = root;
    if (player.hearsTouch && picture) {
        picture = (
            <Pressable
                onPress={() => player.touch(PxTriggerEvent.click)}
                onPressIn={() => player.touch(PxTriggerEvent.pointerDown)}
                onPressOut={() => player.touch(PxTriggerEvent.pointerUp)}
            >
                {picture}
            </Pressable>
        );
    }

    // The gate measures the view, so it must survive in the native tree:
    // `collapsable={false}` keeps it there.
    if (player.isMeasured && picture) picture = <View ref={viewRef} collapsable={false}>{picture}</View>;

    // Catches what the try/catch above cannot: throws during React's own render
    // and commit of the tree — react-native-svg internals, reanimated failing
    // to attach to a component that turns out not to be a host view, and so on.
    return (
        <PxRnErrorBoundary fallback={fallback} diag={makeDiag()}>
            {picture}
        </PxRnErrorBoundary>
    );
}

export default SvgAnimationPlayer;
