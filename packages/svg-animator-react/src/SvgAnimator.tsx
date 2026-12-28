// @px-area entry
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

import type { PxDocument, PxAnimationPlayerApi, PxTimelineEngineSetting } from '@pixodesk/svg-animator-web';
import type { PxInternalAnimationPlayerOptions } from '@pixodesk/svg-animator-web/internal';
import { createSvgAnimationPlayer, PxDiagnosticKind, type PxAnimationPlayerCallbacks, type PxPlaybackOverride, type PxDiagnostics, type PxDiagnosticsConfig } from '@pixodesk/svg-animator-web';
import { applyAnimatorConfig, toPxDocument, type PxDocumentJson, getAnimatorConfig, PxDiagnosticCode, PxWhenFinished, PxPlaybackState, PxWhenIdle, type PxAnimationPlayerHandle, type PxFlowStepProps, type PxRunListProps, type PxVariablesOptions, type PxVariableValue } from '@pixodesk/svg-animator-core';
import { applyDeclarativeAction, applyPlaybackOverride, applyVariablesProp, forwardPlaybackControls, forwardFlowControls, type PxDeclarativeProps, PxControlMode, PxPlaybackWorld, PxVariablesRuntime, resolveControlMode, resolveDeclarativePlayback, resolvePlaybackWorld, controlModeTakesOverTrigger, withoutTriggerDriver, type PxControlProps } from '@pixodesk/svg-animator-core/engine';
import { createDiagnostics, createFlowLever, createRunLever, deepEquals, prepareDocumentForRender, renderPxTree, reportDocumentProblems, takeFollowedOut, type PxElementFactory, type PxFlowLever, type PxRunLever } from '@pixodesk/svg-animator-core/internal';
import type { CSSProperties, FC, ReactElement } from 'react';
import React, { createElement, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { useDepsVersion } from './Utils';


// -- Public types -----------------------------------------------------------

/** React's own prop names on the element we create — not wire keys, and not names React
 *  would let us rename. Kept as a record so they are written as data, like every other
 *  name that crosses out of this bundle. */
const REACT_PROP = { key: 'key', ref: 'ref', className: 'className', style: 'style' } as const;

/**
 * The SVG attribute names React maps from camelCase (`stroke-width` ← `strokeWidth`): the SVG 2
 * presentation attributes it knows, plus the namespaced ones. Given the kebab form of one of
 * these, React still writes it — but warns "did you mean strokeWidth" for every attribute.
 *
 * Deliberately an ALLOWLIST. A name that is not here is handed to React verbatim, and React
 * writes an attribute it does not know untouched — so an unlisted or future name is CORRECT by
 * construction. The other default fails silently: camelCase a name React does not know and it
 * writes the camelCase form, which SVG ignores — `maskType="alpha"` quietly became luminance
 * masking, `offsetDistance` did nothing.
 *
 * Every entry is checked against the real DOM by the spec "attribute names", which renders each
 * one through React and through the web player and compares what arrives.
 * @internal
 */
export const REACT_CAMEL_CASED_SVG_ATTRS: ReadonlySet<string> = new Set([
    'alignment-baseline', 'baseline-shift', 'clip-path', 'clip-rule', 'color-interpolation',
    'color-interpolation-filters', 'color-rendering', 'dominant-baseline', 'fill-opacity', 'fill-rule',
    'flood-color', 'flood-opacity', 'font-family', 'font-size', 'font-size-adjust', 'font-stretch',
    'font-style', 'font-variant', 'font-weight', 'image-rendering', 'letter-spacing', 'lighting-color',
    'marker-end', 'marker-mid', 'marker-start', 'paint-order', 'pointer-events', 'shape-rendering',
    'stop-color', 'stop-opacity', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap',
    'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity', 'stroke-width', 'text-anchor',
    'text-decoration', 'text-rendering', 'transform-origin', 'unicode-bidi', 'vector-effect',
    'word-spacing', 'writing-mode',
    'xlink:actuate', 'xlink:arcrole', 'xlink:href', 'xlink:role', 'xlink:show', 'xlink:title', 'xlink:type',
    'xml:base', 'xml:lang', 'xml:space',
]);

const SVG_CLASS_ATTR = 'class';

/** SVG attribute name (as the shared renderer hands it over) → the prop name React wants. */
function toReactPropName(attr: string): string {
    if (attr === SVG_CLASS_ATTR) return REACT_PROP.className;
    if (!REACT_CAMEL_CASED_SVG_ATTRS.has(attr)) return attr;
    return attr.replace(/[-:]([a-z])/g, (_all, c: string) => c.toUpperCase());
}

/**
 * The imperative handle `playerRef` is filled with — core's `PxAnimationPlayerHandle` under this package's
 * name (review §9). One definition for React, Vue and React Native: the three used to declare
 * the same methods separately, and their comments had already begun to drift.
 * @public
 */

export interface SvgAnimatorImplProps {
    className?: string;
    style?: CSSProperties;
    doc: PxDocument;
    compMode: PxControlMode;
    /** The variables the document was resolved with — the player takes them over and draws their changes. */
    runtime: PxVariablesRuntime;

    /** Imperative API handle populated by the inner component. */
    apiHolderRef: React.RefObject<PxAnimationPlayerApi | null>;

    /**
     * Latest lifecycle callbacks, read at invocation time so the memoised
     * inner component always calls the current props even though it never
     * re-renders.
     */
    callbacksRef: React.RefObject<SvgAnimationPlayerCallbacks & Pick<PxAnimationPlayerCallbacks, 'onFlowStepChange'>>;

    /**
     * Latest diagnostics props (API review §5). Kept OUT of
     * {@link SvgAnimationPlayerCallbacks} on purpose: that type is indexed with `keyof` and
     * every member invoked as a function, so a `suppressWarnings: boolean` in there would not type.
     */
    diagRef: React.RefObject<PxDiagnosticsConfig>;

    /** The element `timelineOptions.follows` hands over, read when the player is created (a ref is filled by then). */
    followedRef: React.RefObject<() => Element | undefined>;

    /** The `flowSteps` prop's lever — attached to the player this component builds. */
    flowLever: PxFlowLever;

    /** The `story` / `flows` / `timelines` props' lever (2026-11-22; `story` 1.47): a change plans again what runs — no remount. */
    runLever: PxRunLever;
}

/** What `timelineOptions.follows` may hand over in React instead of a word: an element of the page, or a ref to one. */
type PxReactFollowed = Element | { readonly current: Element | null };

/** An element of the page (`Element` is absent when rendering on a server). */
function isDomElement(value: unknown): value is Element {
    return typeof Element !== 'undefined' && value instanceof Element;
}

/** An element, or a ref object holding one (or nothing yet). */
function isReactFollowed(value: unknown): value is PxReactFollowed {
    return isDomElement(value)
        || (typeof value === 'object' && value !== null && 'current' in value && (value.current === null || isDomElement(value.current)));
}

/** The element handed over — a ref's, as it is now. */
function elementOf(followed: PxReactFollowed | undefined): Element | undefined {
    return followed === undefined || isDomElement(followed) ? followed : followed.current ?? undefined;
}

/**
 * The lifecycle callbacks — a subset of {@link SvgAnimationPlayerProps}, derived from core's
 * `PxAnimationPlayerCallbacks` (review §9). Kept under its own name because the inner component indexes
 * it with `keyof` and invokes every member, which the diagnostics members would not allow.
 * @public
 */
export type SvgAnimationPlayerCallbacks =
    Pick<PxAnimationPlayerCallbacks, 'onReady' | 'onPlaybackStart' | 'onPlaybackStop' | 'onPlaybackPause' | 'onPlaybackResume' | 'onPlaybackFinish' | 'onDestroy'>;

/**
 * The component's props. The playback override, the control props and every callback are
 * core's shared shapes (review §9) — `PxPlaybackOverride`, `PxControlProps` and
 * `PxAnimationPlayerCallbacks` — so React, Vue and React Native cannot drift apart. Only what is
 * React-specific is declared here. `SvgCssAnimationPlayerProps` derives from this type — a change here is checked there.
 * A scroll timeline's `timelineOptions.follows` also takes an element or a ref to one
 * (`timelineOptions={{ type: 'scroll', follows: chapterRef }}`), resolved when the player is created.
 * @public
 */
export type SvgAnimationPlayerProps = PxPlaybackOverride<PxReactFollowed> & PxControlProps & PxVariablesOptions & PxFlowStepProps & PxRunListProps & PxAnimationPlayerCallbacks & {

    /** Added to the root `<svg>`. */
    className?: string;

    /** Set on the root `<svg>`. */
    style?: CSSProperties;

    // -- Source ---------------------------------------------------------------

    /**
     * The animation document to render — the same name as the web player's option (1.26; `doc` before). Inline only
     * for now (review §16): in a component tree the app owns loading — import the JSON or fetch it, then pass it down.
     */
    document: PxDocumentJson;

    // -- Imperative control --------------------------------------------------

    /**
     * Ref the component fills with the imperative playback API — your code as the driver. Filled in
     * EVERY mode and never picks one (review §1): with no control prop beside it the file still plays as saved —
     * add `disableActionTriggers` for code alone.
     * WHY not React's `ref`: the handle is not a control mode — the drivers are the `play…` / `show…` props — and
     * Vue and React Native carry the same name, so one word reads the same in all three.
     */
    playerRef?: React.RefObject<PxAnimationPlayerHandle | null>;
};


// -- Internal types ---------------------------------------------------------

// The control mode is core's `PxControlMode`, shared with Vue and React Native (API review
// §1/§7). The local enum is gone — and with it `imperativeApi`, which existed only to make a
// REF pick a mode and so silently disabled the file's triggers.


// FIXME: add model validation (e.g. isElementFileJson check)


// -- Inner component (memoised, never re-renders) ---------------------------

// @px-importance important
const SvgAnimatorImpl: FC<SvgAnimatorImplProps> = ({
    className, style, doc, compMode, runtime, apiHolderRef, callbacksRef, diagRef, followedRef, flowLever, runLever
}) => {

    // Render what the web player renders: materialized, then fresh ids. Rendering the raw
    // document dropped every `effects` bucket — no gradient, mask or wrapper defs — so a
    // document painted by `effects` alone came out as an empty canvas.
    // The checked stage repairs what does not match the schema and says what it repaired.
    doc = prepareDocumentForRender(doc, ps => reportDocumentProblems(ps, createDiagnostics(diagRef.current ?? undefined, '[SvgAnimationPlayer]')));

    // The `<svg>` this component rendered — handed to the player, which attaches its triggers
    // to it and writes animated values to the elements under it.
    const rootRef = useRef<Element | null>(null);

    // The ONLY React-specific part of rendering: how to create an element. Every decision about
    // the document — tags, attribute names and values, sanitization, styles, text — is made by
    // core's `renderPxTree`, the same code the web player renders with.
    const createReactElement: PxElementFactory<ReactElement> = ({ tag, attrs, style: nodeStyle, children, text, node, isRoot, index }) => {
        const props: Record<string, unknown> = {};
        for (const name of Object.keys(attrs)) props[toReactPropName(name)] = attrs[name];

        props[REACT_PROP.key] = node.id ?? index;
        if (nodeStyle) props[REACT_PROP.style] = nodeStyle;

        // The component's own `className` / `style` props land on the root `<svg>`; its `style`
        // wins over the document root's own declarations.
        if (isRoot) {
            props[REACT_PROP.ref] = (domEl: Element | null) => { rootRef.current = domEl; };
            if (className) props[REACT_PROP.className] = props[REACT_PROP.className] ? props[REACT_PROP.className] + ' ' + className : className;
            if (style) props[REACT_PROP.style] = { ...nodeStyle, ...style };
        }

        return createElement(tag, props, children.length ? children : text);
    };

    const root = renderPxTree(doc, createReactElement, createDiagnostics(diagRef.current ?? undefined, '[SvgAnimationPlayer]'));

    // Create the animator once per document and tear it down on unmount.
    useEffect(() => {

        // Route lifecycle events through `callbacksRef` so the latest callback
        // props are invoked even though this component never re-renders.
        const cb = (name: keyof SvgAnimationPlayerCallbacks) => () => { callbacksRef.current?.[name]?.(); };
        // The player's own diagnostics reach the same handlers as the component's (§5). Spread
        // the CURRENT values rather than wrapping them: `(m, d) => diagRef.current?.onWarning?.(m, d)`
        // would always be a function, so the channel would never fall back to the console.
        //
        // The callbacks go INLINE, under the same names as the props (review §9). The playback events are
        // the PLAYER's executor's to fire when it performs the act — one rule, in the web package — so
        // they are passed through rather than re-derived here.
        // No `adapter`: the web player's OWN writer drives the elements React rendered, found by
        // id under the root. A second writer here was a second place for rules to go missing.
        const options: PxInternalAnimationPlayerOptions = {
            document: doc,
            // The component resolved its control mode and patched the document above, so the web player gets no
            // trigger option (the document's own, already patched, decide) — only `showAsStatic`, whose guard
            // (no scroll, every playback call ignored) lives in the player.
            showAsStatic: compMode === PxControlMode.static,
            // the variables the document was resolved with: the player draws their changes, React never re-renders
            variablesRuntime: runtime,
            // Refs are attached during commit, before this effect runs, so the root exists here — and a ref handed
            // over in `timelineOptions.follows` holds its element.
            rootElement: rootRef.current ?? undefined,
            followedElement: followedRef.current?.(),
            // the `flowSteps` prop: held from the first frame, and across rebuilds
            flowLever,
            // the `story` / `flows` / `timelines` props: what runs — a change plans again, the picture stays
            runLever,
            onReady:  cb('onReady'),
            onPlaybackStart:  cb('onPlaybackStart'),
            onPlaybackStop:   cb('onPlaybackStop'),
            onPlaybackPause:  cb('onPlaybackPause'),
            onPlaybackResume: cb('onPlaybackResume'),
            onPlaybackFinish: cb('onPlaybackFinish'),
            onFlowStepChange: (step, previous, flow, stream) => { callbacksRef.current?.onFlowStepChange?.(step, previous, flow, stream); },
            onDestroy: cb('onDestroy'),
            onWarning:   diagRef.current?.onWarning,
            onError:  diagRef.current?.onError,
            suppressWarnings:  diagRef.current?.suppressWarnings,
            suppressErrors: diagRef.current?.suppressErrors,
        };
        let api: PxAnimationPlayerApi | undefined = createSvgAnimationPlayer(options);
        apiHolderRef.current = api;

        return () => {
            api?.destroy();
            apiHolderRef.current = null;
        };
    }, [doc, compMode, runtime, apiHolderRef, callbacksRef, diagRef, followedRef, flowLever, runLever]);

    return root;
};

/** Memoised wrapper — the inner component never re-renders (props are stable by design). */
const SvgAnimatorImplOnce = React.memo(
    SvgAnimatorImpl,
    () => true // Don't re-render
);


// -- Main public component --------------------------------------------------

/**
 * React component for rendering and controlling Pixodesk SVG animations.
 *
 * Supports mutually-exclusive control modes — TypeScript accepts one at a time (`PxControlProps`):
 *
 * 1. **As the file says** (no control prop) – the document's own triggers, or `actions` to use instead.
 *    ```tsx
 *    <SvgAnimationPlayer document={animation} />
 *    <SvgAnimationPlayer document={animation} actions={[{ name: 'flow.start', triggers: [{ event: 'click' }] }]} />
 *    ```
 *
 * 2. **Declarative `playback`** – the playback's position, held by the host: `"off"` · `"on"` · `"paused"`.
 *    ```tsx
 *    <SvgAnimationPlayer document={animation} playback={hovered ? "on" : "off"} />
 *    ```
 *
 * 3. **Manual** – no triggers; a ref-based API for full programmatic control.
 *    ```tsx
 *    const api = useRef<PxAnimationPlayerHandle>(null);
 *    <SvgAnimationPlayer document={animation} disableActionTriggers playerRef={api} />
 *    <button onClick={() => api.current?.timeline.start()}>Start</button>
 *    ```
 *
 * 4. **Controlled time** – renders a single frame at a given time.
 *    ```tsx
 *    <SvgAnimationPlayer document={animation} showAtProgress={0.5} />
 *    <SvgAnimationPlayer document={animation} showAtTime={500} />
 *    ```
 *
 * 5. **Static** – the picture as drawn; nothing plays, and playback calls are ignored with a warning.
 *    ```tsx
 *    <SvgAnimationPlayer document={animation} showAsStatic />
 *    ```
 *
 * A script-free SVG + CSS export plays with the sibling {@link SvgCssAnimationPlayer}: the same prop names, fewer of
 * them ({@link SvgCssAnimationPlayerProps} is derived from these props and checked against them).
 * @public
 */
const SvgAnimationPlayer: FC<SvgAnimationPlayerProps> = ({
    className, style,
    document: docInput, showAsStatic, showAtProgress, showAtTime, playback, disableActions, actions, playerRef,

    // Override — the file's timeline merged (D4, playback-layers.md); the `actions` list travels with the control props
    timelineOptions,

    // Variables (docs/library/variables.md): values from the host, a variant, CSS delivery
    variables, variant, cssVariables, onVariableChange,

    onReady, onPlaybackStart, onPlaybackStop, onPlaybackPause, onPlaybackResume, onPlaybackFinish, onFlowStepChange, onDestroy,

    // Flows (2026-11-22; `state` 11-20): the step the page holds; what runs
    flowSteps, flow, timelines,

    // Diagnostics (API review §5)
    onWarning, onError, suppressWarnings, suppressErrors
}) => {
    // A re-created document with the same content keeps everything (core `deepEquals`, as in Vue and React Native):
    // the per-render work below is keyed on the INPUTS, so a parent re-rendering — sixty times a second with a new
    // `variables` value — does no document work at all.
    const docRef = useRef(docInput);
    if (docRef.current !== docInput && !deepEquals(docRef.current, docInput)) docRef.current = docInput;
    const stableDoc = docRef.current;
    // an element or a ref in `timelineOptions.follows` never reaches the document (documents stay JSON) — nor the key:
    // a DOM element carries React's own circular properties
    const followsTaken = takeFollowedOut(timelineOptions, isReactFollowed);
    const jsonTimelineOptions = followsTaken.timelineOptions;
    const overrideKey = JSON.stringify([jsonTimelineOptions ?? null, actions ?? null]);

    // ONE control-mode rule, decided in core and shared with Vue and React Native
    // (API review §1/§7). `playerRef` is deliberately NOT an input: the handle is populated in
    // every mode, so `<SvgAnimationPlayer document={…} playerRef={api} />` plays as the file says AND gives
    // you the handle, instead of the ref silently forcing `start: 'manual'`.
    const { mode: compMode, warnings: modeWarnings } =
        resolveControlMode({ showAsStatic, showAtProgress, showAtTime, playback, disableActions, actions });

    /**
     * The diagnostics channel, built from the CURRENT props each time (API review §5).
     * Deliberately not hoisted into a wrapper closure: `(m, d) => onWarning?.(m, d)` would always
     * be a function, so the channel would believe a handler exists and the console fallback
     * would never fire for anyone who passed nothing.
     */
    const makeDiag = (): PxDiagnostics =>
        createDiagnostics({ onWarning, onError, suppressWarnings, suppressErrors }, '[SvgAnimationPlayer]');

    // Warn once per distinct conflict, not once per render — a parent re-rendering on unrelated
    // state must not repeat the sentence. React Native guards it the same way.
    useEffect(() => {
        const diag = makeDiag();
        for (const w of modeWarnings) diag.warn(PxDiagnosticKind.usage, PxDiagnosticCode.controlPropsConflict, w);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [modeWarnings.join('|')]);

    // The override, applied ONCE through core's one rule (D4: the timing merged, the `actions` list replacing the
    // file's), and then the component's own need to take the triggers over in every control mode but `actions` — the
    // EMPTY list goes on AFTER the caller's override.
    const patched = useMemo(() => {
        let doc = toPxDocument(stableDoc);
        const overridden = applyPlaybackOverride(doc, { timelineOptions: jsonTimelineOptions, actions });
        if (overridden.warnings.length) {
            const diag = makeDiag();
            for (const w of overridden.warnings) diag.warn(PxDiagnosticKind.usage, PxDiagnosticCode.timelineOverrideIgnored, w);
        }
        doc = overridden.doc;
        if (controlModeTakesOverTrigger(compMode)) doc = withoutTriggerDriver(doc);

        // §10: the EFFECTIVE iterations (file + the `iterations` prop, folded into the patched doc
        // above) decide what `playback` drives — a POSE (one pass) or a PLAYBACK (loop).
        const world = resolvePlaybackWorld((getAnimatorConfig(doc) || {}).iterations);
        if (compMode === PxControlMode.playback && world === PxPlaybackWorld.oneShot) {
            // The pose contract beats the file's rest poses (§10, D5): while `playback` names a pose, the held
            // poses must be the same on every file — a `whenFinished: jumpToStart` document would revert to its
            // static attrs after the playback. Pin both sides: the first frame before, the last frame after.
            doc = applyAnimatorConfig(doc, { timeline: { whenIdle: PxWhenIdle.firstFrame, whenFinished: PxWhenFinished.hold } }).doc;
        }
        return { doc, world };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- `overrideKey` stands for the three override props; `makeDiag` reads the current props
    }, [stableDoc, overrideKey, compMode]);
    const world = patched.world;

    // The variables (§4): created with the document, read by the first render; later values go to the runtime and
    // the player draws them on its next frame — React never re-renders the tree for a variable.
    const cssKey = JSON.stringify(cssVariables ?? null);
    const runtime = useMemo(
        () => new PxVariablesRuntime(patched.doc, { variables, variant, cssVariables }, makeDiag()),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- the values later travel by `setVariables` below; `cssKey` stands for `cssVariables`
        [patched, cssKey]);
    const doc = useMemo(() => runtime.resolvedDocument(true), [runtime]);
    useVariablesProps(runtime, variables, variant);
    // the prop holds the names it gives — the file's own `variable.set` asks the app through `onVariableChange` (1.49)
    runtime.holdNames(Object.keys(variables ?? {}));
    runtime.setChangeListener(onVariableChange);

    // Controlled-time mode: the frame to show — `showAtProgress` counts iterations in play order (the handle's
    // `getCurrentProgress` axis, 1.26), `showAtTime` is ms inside the iteration (`getCurrentTime`). The seek goes through
    // the animator API below and the seek rule holds the frame (paused there) — the document itself stays stable, so
    // scrubbing does NOT recreate the animator.
    const seekProgress = compMode === PxControlMode.fixedTime && showAtTime === undefined ? showAtProgress : undefined;
    const seekTime = compMode === PxControlMode.fixedTime ? showAtTime : undefined;

    const apiHolderRef = useRef<PxAnimationPlayerApi | null>(null);

    // Keep the latest callback props readable by the memoised inner component.
    const callbacksRef = useRef<SvgAnimationPlayerCallbacks & Pick<PxAnimationPlayerCallbacks, 'onFlowStepChange'>>({});
    callbacksRef.current = { onReady, onPlaybackStart, onPlaybackStop, onPlaybackPause, onPlaybackResume, onPlaybackFinish, onFlowStepChange, onDestroy };

    // Same idea for the diagnostics props, so the player and the adapter report where the
    // component does (§5).
    const diagRef = useRef<PxDiagnosticsConfig>({});
    diagRef.current = { onWarning, onError, suppressWarnings, suppressErrors };

    // …and the element `timelineOptions.follows` hands over, resolved when the player is created
    const followedRef = useRef<() => Element | undefined>(() => undefined);
    followedRef.current = () => elementOf(followsTaken.followed);

    // Expose the imperative API via the consumer-provided ref. The ref is an ambient
    // CAPABILITY, never a mode (§10) — but a WRITE call landing while a declarative driver
    // (`playback` or `showAtProgress`/`showAtTime`) owns playback is the actual collision, so it warns
    // (PX1503) and is applied; the next prop change reasserts the props.
    useImperativeHandle(playerRef, () => {
        const guardWrite = (call: string): void => {
            if (compMode === PxControlMode.playback || compMode === PxControlMode.fixedTime) {
                createDiagnostics(diagRef.current ?? undefined, '[SvgAnimationPlayer]')
                    .warn(PxDiagnosticKind.usage, PxDiagnosticCode.imperativeOverDeclarative, call);
            }
        };
        // ONE forwarder for every wrapper (core `forwardPlaybackControls`); a write warns first when a driver prop owns playback
        return {
            timeline: forwardPlaybackControls(
                () => apiHolderRef.current?.timeline,
                (call, run) => { guardWrite(call); const playback = apiHolderRef.current?.timeline; if (playback) run(playback); }),
            flow: forwardFlowControls(
                () => apiHolderRef.current?.flow,
                (call, run) => { guardWrite(call); const flows = apiHolderRef.current?.flow; if (flows) run(flows); }),
            getFlow: (name?: string) => apiHolderRef.current?.getFlow(name),
            getTimeline: (name?: string) => apiHolderRef.current?.getTimeline(name),
            // a play request (1.35) — a write like a button
            playFlow: (name: string) => { guardWrite('playFlow'); apiHolderRef.current?.playFlow(name); },
            playTimelines: (names: Array<string>) => { guardWrite('playTimelines'); apiHolderRef.current?.playTimelines(names); },
            variables: runtime.api,
        };
    }, [compMode, runtime]);

    // Increment key when the document, mode, or root styling changes to force
    // a full remount (the inner component is memoised and never re-renders).
    const key = useDepsVersion(compMode, doc, className, style);

    // Sync the declarative props with the animator — ONE shared rule (§10,
    // `resolveDeclarativePlayback` in core, same in Vue and React Native). `prevPlaybackRef`
    // carries the last applied props; a remount (`key` change) clears it, so the fresh animator
    // renders the named position from scratch — a mount with `"on"` plays (a one-shot to its end), `"off"` does nothing.
    const prevPlaybackRef = useRef<{ key: number; props: PxDeclarativeProps } | null>(null);
    const position: PxDeclarativeProps = { playback };
    // strict mode unmounts and mounts again with the refs kept: the player is a new one, nothing is applied to it yet
    useEffect(() => () => { prevPlaybackRef.current = null; }, []);
    useEffect(() => {
        if (compMode === PxControlMode.playback) {
            const api = apiHolderRef.current;
            const prev = prevPlaybackRef.current?.key === key ? prevPlaybackRef.current.props : undefined;
            const { actions: steps } = resolveDeclarativePlayback({ world, prev, next: position });
            // HOW each step moves is the timeline's `actions` (playback.start / playback.stop) — the player's executor
            // behind the buttons.
            if (api) for (const action of steps) applyDeclarativeAction(api.timeline, action);
        }
        prevPlaybackRef.current = { key, props: position };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [compMode, playback, key]);

    // The `flowStep` prop: one lever per component, made with the first value — the player (built in the inner component's
    // effect, which runs first) holds it from its first frame; a later change is a request to the live player
    const flowLeverRef = useRef<PxFlowLever | null>(null);
    flowLeverRef.current ??= createFlowLever(flowSteps);
    const flowLever = flowLeverRef.current;
    const flowStepsKey = JSON.stringify(flowSteps ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `flowStepsKey` is `flowSteps` by value: a new array of the same steps is no change
    useEffect(() => { flowLever.set(flowSteps); }, [flowLever, flowStepsKey]);

    // The `flow` / `timelines` props: one lever per component — a change plans again what runs over the same picture
    const runLeverRef = useRef<PxRunLever | null>(null);
    runLeverRef.current ??= createRunLever({ flow, timelines });
    const runLever = runLeverRef.current;
    const runKey = JSON.stringify([flow ?? null, timelines ?? null]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `runKey` is the flow and the list by value
    useEffect(() => { runLever.set({ flow, timelines }); }, [runLever, runKey]);

    // Controlled-time mode: seek through the animator API. Scrubbing `showAtProgress` /
    // `showAtTime` only re-runs this effect — the animator is NOT recreated.
    useEffect(() => {
        const playbackApi = apiHolderRef.current?.timeline;
        if (!playbackApi || compMode !== PxControlMode.fixedTime) return;
        if (seekTime !== undefined) playbackApi.setCurrentTime(seekTime);
        else if (seekProgress !== undefined) playbackApi.setCurrentProgress(seekProgress);
    }, [compMode, seekProgress, seekTime, key]);

    return (
        <SvgAnimatorImplOnce
            key={key}
            className={className}
            style={style}
            compMode={compMode}
            doc={doc}
            runtime={runtime}
            apiHolderRef={apiHolderRef}
            callbacksRef={callbacksRef}
            diagRef={diagRef}
            followedRef={followedRef}
            flowLever={flowLever}
            runLever={runLever}
        />
    );
};

/**
 * The `variables` and `variant` props → the runtime, declaratively: a changed value is set, a name that left the prop
 * goes back to what the file says (`reset`). The compare is per name and cheap, so a parent re-rendering sixty times a
 * second costs one `setVariables` call per render and nothing else. A new runtime starts from the props it was
 * created with.
 */
function useVariablesProps(runtime: PxVariablesRuntime, variables: Readonly<Record<string, PxVariableValue>> | undefined, variant: string | null | undefined): void {
    const applied = useRef<{ runtime: PxVariablesRuntime; values: Readonly<Record<string, PxVariableValue>>; variant: string | null } | null>(null);
    useEffect(() => {
        const next = variables ?? {};
        const nextVariant = variant ?? null;
        const prev = applied.current;
        applied.current = { runtime, values: next, variant: nextVariant };
        if (!prev || prev.runtime !== runtime) return;   // created with these props
        if (prev.variant !== nextVariant) runtime.api.setVariant(nextVariant);
        applyVariablesProp(runtime.api, prev.values, next);
    });
}

export default SvgAnimationPlayer;