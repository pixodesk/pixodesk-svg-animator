// @px-area control
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// How a PAGE hears a player's entries: the DOM events, where each is heard. Which action an event sets off is core's rule
// (`PxActionWiring.ts`), one for every platform.

import { PxDiagnosticCode, PxDiagnosticKind, PxTriggerEvent, type PxAnimatorRuntimeConfig, type PxDiagnostics, type PxPlaybackListeners } from '@pixodesk/svg-animator-core';
import { duplicateFlowStepIds, ensurePlayExecutor, flowStepReferenceIssues, type PxConditionSources, type PxTriggerEventSpec } from '@pixodesk/svg-animator-core/engine';
import { describeFlowStepKey, reportTriggerProblems, stepsViewOf, wireMoves, wirePlayerActions, wireTriggers, type PxActionHost } from '@pixodesk/svg-animator-core/internal';
import { createDiagnostics } from '@pixodesk/svg-animator-core/internal';
import type { PxEngineAnimationPlayerApi } from '../shared/PxAnimatorWebTypes';
import { webRaf } from '../shared/PxWebRaf';
import { pageVisibilityMeter } from './PxVisibilityGate';

/**
 * Wires a document's triggers to its root element.
 *
 * The triggers say only WHEN: event lists — the five buttons `timeline.start`, `timeline.play`, `timeline.stop`,
 * `timeline.pause` and `timeline.resume` (derived unless the file names it) — over the events `load`, `hoverIn`,
 * `hoverOut`, `click`, each list naming only the events it can use. Which list an event is read from is the STATE RULE,
 * core's `triggerActionFor`. Every problem `triggerIssues` finds is reported — a disallowed event (ignored), a named
 * `timeline.resume` list that differs from the derivation (honoured), two lists reacting to one event in the same state.
 * An absent triggers block, like an EMPTY one, lists nothing — only the api drives it.
 *
 * HOW is the timeline's `actions` block, performed by the player's one executor, shared with the api's
 * `timeline.start()` / `timeline.stop()`, so a click and a `player.timeline.start()` do exactly the same thing. The visibility gate
 * (`actions.outOfView`, `inViewThreshold`, `inViewDebounce`) decides whether it may RUN, whatever
 * started it; only `load` waits for it — a hover or a click is aimed at something the reader sees. Leaving the screen
 * presses the executor's real buttons (1.26): the state and the callbacks follow.
 *
 * @param api The engine api to wire; the executor is attached to it as `playExecutor`.
 * @param config The document's runtime view (`getAnimatorConfig(doc)`): the action triggers, the actions and the gate numbers.
 * @returns A disposer that detaches every listener, observer and timer this call attached
 *   (review §14). `createSvgAnimationPlayer` ties it to `destroy()`. Call it yourself before re-arming an
 *   element you wired by hand — otherwise the old listeners stay live next to the new ones.
 * @public
 */
export function setupAnimationTriggers(
    api: PxEngineAnimationPlayerApi,
    config: PxAnimatorRuntimeConfig,
    diag?: PxDiagnostics,
    playbackListeners?: PxPlaybackListeners
): () => void {
    return setupEngineTriggers(api, config, diag, playbackListeners, undefined);
}

/** {@link setupAnimationTriggers} with what the conditions read (1.33, `when.condition`) — what the engines call with their
 *  callbacks' `conditionSources`. @internal */
export function setupEngineTriggers(
    api: PxEngineAnimationPlayerApi,
    config: PxAnimatorRuntimeConfig,
    diag: PxDiagnostics | undefined,
    playbackListeners: PxPlaybackListeners | undefined,
    sources: PxConditionSources | undefined,
): () => void {
    // Public export, so the channel is optional and falls back to the console (review §5).
    const report = diag ?? createDiagnostics(undefined, '[PxAnimator]');
    reportTriggerProblems(config, report);
    for (const issue of flowStepReferenceIssues(config)) report.warn(PxDiagnosticKind.document, PxDiagnosticCode.flowStepNotFound, issue);
    for (const key of duplicateFlowStepIds(config.flows)) report.warn(PxDiagnosticKind.document, PxDiagnosticCode.flowStepIdDuplicate, describeFlowStepKey(key));

    const root = api.getRootElement();
    if (!root) {
        report.warn(PxDiagnosticKind.host, PxDiagnosticCode.triggersNoRoot);
        return () => {};
    }
    const executor = ensurePlayExecutor(api, config, webRaf);
    // attached BEFORE anything below can press a button: a `load` trigger fires right here when the document is complete
    if (playbackListeners) executor.setListeners(playbackListeners);
    const steps = stepsViewOf(() => api.flowRuntime?.controls.get() ?? []);
    const host = pageActionHost(root, report);
    // the player's own entries first — on one element and one event their listeners come first (the moves read the new values)
    const detachPlayers = wirePlayerActions(host, config, sources, steps, undefined);
    const detachOwn = wireTriggers(host, executor, config, { sources, steps });
    const detachMoves = api.flowRuntime ? wireMoves(host, api.flowRuntime, config, steps, sources) : undefined;
    return () => { detachMoves?.(); detachOwn(); detachPlayers(); };
}

/** How a page hears a player's entries, and how it measures — what core's action rule is wired with. @internal */
export function pageActionHost(root: Element, report: PxDiagnostics): PxActionHost {
    return {
        listen: (spec, press) => {
            const cleanups: Array<() => void> = [];
            listenForKey(spec, root, report, cleanups, press);
            return () => { for (const undo of cleanups) undo(); };
        },
        meter: pageVisibilityMeter(root),
        raf: webRaf,
    };
}

/** One listener for the entry `key` — `load`: the document being ready; any other: its event, where it says. One entry
 *  that cannot be wired never stops the others (2026-12-08: `"element": "#"` stopped the whole player). */
function listenForKey(spec: PxTriggerEventSpec, root: Element, report: PxDiagnostics, cleanups: Array<() => void>,
    fire: (direct: boolean, e?: Event) => void): void {
    if (spec.event === PxTriggerEvent.load) {
        // The only event the gate may hold: nobody interacted, so there is nothing to honour at once — the gate plays when
        // enough is on screen (after the debounce).
        const onLoad = (): void => fire(false);
        if (document.readyState === 'complete') {
            onLoad();
        } else {
            window.addEventListener('load', onLoad, { once: true });
            cleanups.push(() => window.removeEventListener('load', onLoad));
        }
        return;
    }
    try {
        cleanups.push(listenFor(spec, root, root.ownerDocument, report, e => fire(true, e)));
    } catch {
        report.warn(PxDiagnosticKind.document, PxDiagnosticCode.triggerElementNotFound, spec.element ?? spec.selector ?? spec.event);
    }
}

/** The DOM event an entry listens to; hover is `pointerover` / `pointerout` on a part, `mouseenter` / `mouseleave` on
 *  the whole picture. */
function domEventOf(event: PxTriggerEvent): string | undefined {
    switch (event) {
        case PxTriggerEvent.click: return 'click';
        case PxTriggerEvent.pointerDown: return 'pointerdown';
        case PxTriggerEvent.pointerUp: return 'pointerup';
        case PxTriggerEvent.keyDown: return 'keydown';
        case PxTriggerEvent.keyUp: return 'keyup';
        case PxTriggerEvent.hoverIn: return 'pointerover';
        case PxTriggerEvent.hoverOut: return 'pointerout';
        case PxTriggerEvent.load: return undefined;
    }
}

const isHover = (event: PxTriggerEvent): boolean => event === PxTriggerEvent.hoverIn || event === PxTriggerEvent.hoverOut;
const isKey = (event: PxTriggerEvent): boolean => event === PxTriggerEvent.keyDown || event === PxTriggerEvent.keyUp;

/** The entry's `with`: every field it names must be the event's (`metaOrCtrlKey`: ⌘ or Ctrl, whichever is down). Each
 *  field read by its name — a listed set (2026-11-15). */
function matchesFilter(spec: PxTriggerEventSpec, e: Event): boolean {
    const f = spec.filter;
    if (!f) return true;
    const keyed = e instanceof KeyboardEvent ? e : undefined;
    const mouse = e instanceof MouseEvent ? e : undefined;
    const ctrl = keyed?.ctrlKey ?? mouse?.ctrlKey ?? false;
    const shift = keyed?.shiftKey ?? mouse?.shiftKey ?? false;
    const alt = keyed?.altKey ?? mouse?.altKey ?? false;
    const meta = keyed?.metaKey ?? mouse?.metaKey ?? false;
    if (f.key !== undefined && keyed?.key !== f.key) return false;
    if (f.code !== undefined && keyed?.code !== f.code) return false;
    if (f.ctrlKey !== undefined && ctrl !== f.ctrlKey) return false;
    if (f.shiftKey !== undefined && shift !== f.shiftKey) return false;
    if (f.altKey !== undefined && alt !== f.altKey) return false;
    if (f.metaKey !== undefined && meta !== f.metaKey) return false;
    if (f.metaOrCtrlKey !== undefined && (meta || ctrl) !== f.metaOrCtrlKey) return false;
    return true;
}

/** A key event counts while the picture is in view and no text field has the focus. */
function keyCounts(root: Element, e: Event): boolean {
    const target = e.target;
    if (target instanceof HTMLElement && (target.isContentEditable || target instanceof HTMLInputElement
        || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement)) return false;
    const r = root.getBoundingClientRect();
    const view = root.ownerDocument.defaultView;
    const w = view?.innerWidth ?? 0, h = view?.innerHeight ?? 0;
    return r.bottom > 0 && r.right > 0 && r.top < h && r.left < w;
}

/** The bare id of an `element` reference (`#id`-spelled). */
const bareId = (ref: string): string => ref.startsWith('#') ? ref.slice(1) : ref;

/** An `element` with no id (`#`, '') or an empty `selector` — an unfinished trigger: it names nothing. */
function namesNothing(spec: PxTriggerEventSpec): boolean {
    return (spec.element !== undefined && !bareId(spec.element).trim()) || (spec.selector !== undefined && !spec.selector.trim());
}

/** The element `spec` is heard on that contains `node` — by the page selector, or the picture's element id — or null. */
function placeOf(spec: PxTriggerEventSpec, root: Element, node: EventTarget | null): Element | null {
    if (!(node instanceof Element)) return null;
    if (spec.selector !== undefined) {
        try { return node.closest(spec.selector); } catch { return null; }
    }
    if (spec.element !== undefined) {
        const id = bareId(spec.element);
        // no id: no element (every element with no id would match)
        if (!id) return null;
        for (let el: Element | null = node; el && el !== root.parentElement; el = el.parentElement) if (el.id === id) return el;
    }
    return null;
}

/** The entry's filter names a modifier key — ⌘, Ctrl, Shift, Alt. */
function namesModifierKeys(spec: PxTriggerEventSpec): boolean {
    const f = spec.filter;
    return !!f && (f.ctrlKey !== undefined || f.shiftKey !== undefined || f.altKey !== undefined || f.metaKey !== undefined || f.metaOrCtrlKey !== undefined);
}

/** A hover in WITH modifier keys (2026-12-07): it fires once the pointer is in AND the keys are held — whichever comes second —
 *  once each time they come to hold together. The keys are read from the page's key events and from the pointer's moves inside
 *  (they carry the keys too — a picture in a frame without the keyboard focus). */
interface HoverInWithKeys {
    enter(e: Event): void;
    leave(): void;
    /** A key or a pointer move while inside. */
    recheck(e: Event): void;
}

function hoverInWithKeys(spec: PxTriggerEventSpec, press: (e: Event) => void): HoverInWithKeys {
    let inside = false;
    let holds = false;
    const update = (e: Event): void => {
        const now = inside && matchesFilter(spec, e);
        if (now && !holds) press(e);
        holds = now;
    };
    return {
        enter: e => { inside = true; update(e); },
        leave: () => { inside = false; holds = false; },
        recheck: e => { if (inside) update(e); },
    };
}

/** Attaches the listener for one entry and returns its undo. The whole picture: the root's own events (hover as
 *  enter / leave, an out only after an in, as before); a key: the page; an element of the picture or of the page:
 *  delegated, found with `closest`. */
function listenFor(spec: PxTriggerEventSpec, root: Element, page: Document, report: PxDiagnostics, press: (e: Event) => void): () => void {
    const type = domEventOf(spec.event);
    if (!type) return () => {};
    // an element with no id, an empty selector (2026-12-08): not found — heard nowhere, never the whole picture
    if (namesNothing(spec)) {
        report.warn(PxDiagnosticKind.document, PxDiagnosticCode.triggerElementNotFound, spec.element ?? spec.selector ?? '');
        return () => {};
    }
    if (isKey(spec.event)) {
        const onKey = (e: Event): void => { if (keyCounts(root, e) && matchesFilter(spec, e)) press(e); };
        page.addEventListener(type, onKey);
        return () => page.removeEventListener(type, onKey);
    }
    const withKeys = spec.event === PxTriggerEvent.hoverIn && namesModifierKeys(spec) ? hoverInWithKeys(spec, press) : undefined;
    if (spec.element === undefined && spec.selector === undefined) {
        if (withKeys) {
            const onEnter = (e: Event): void => withKeys.enter(e);
            const onLeave = (): void => withKeys.leave();
            const onRecheck = (e: Event): void => withKeys.recheck(e);
            root.addEventListener('mouseenter', onEnter);
            root.addEventListener('mouseleave', onLeave);
            root.addEventListener('pointermove', onRecheck);
            page.addEventListener('keydown', onRecheck);
            page.addEventListener('keyup', onRecheck);
            return () => {
                root.removeEventListener('mouseenter', onEnter);
                root.removeEventListener('mouseleave', onLeave);
                root.removeEventListener('pointermove', onRecheck);
                page.removeEventListener('keydown', onRecheck);
                page.removeEventListener('keyup', onRecheck);
            };
        }
        if (isHover(spec.event)) {
            // An OUT may only follow an IN. A `mouseleave` with no preceding `mouseenter` happens when the pointer is
            // already over the element at load and then moves away — and a stop on `hoverOut` with a rewinding stop
            // would start the animation running backwards.
            let entered = false;
            const onEnter = (e: Event): void => { entered = true; if (spec.event === PxTriggerEvent.hoverIn && matchesFilter(spec, e)) press(e); };
            const onLeave = (e: Event): void => { if (entered && spec.event === PxTriggerEvent.hoverOut && matchesFilter(spec, e)) press(e); };
            root.addEventListener('mouseenter', onEnter);
            root.addEventListener('mouseleave', onLeave);
            return () => { root.removeEventListener('mouseenter', onEnter); root.removeEventListener('mouseleave', onLeave); };
        }
        const onEvent = (e: Event): void => { if (matchesFilter(spec, e)) press(e); };
        root.addEventListener(type, onEvent);
        return () => root.removeEventListener(type, onEvent);
    }
    if (spec.element !== undefined && !root.querySelector('#' + cssEscape(bareId(spec.element)))) {
        report.warn(PxDiagnosticKind.document, PxDiagnosticCode.triggerElementNotFound, spec.element);
    }
    // an element of the picture (inside the root) or of the page (anywhere): one delegated listener
    const host: EventTarget = spec.selector !== undefined ? page : root;
    if (withKeys) {
        // in and out of the place (moving inside it is neither), the keys and the moves while in
        const crossing = (e: Event): Element | null => {
            const place = placeOf(spec, root, e.target);
            const related = e instanceof MouseEvent ? e.relatedTarget : null;
            return place && !(related instanceof Node && place.contains(related)) ? place : null;
        };
        const onOver = (e: Event): void => { if (crossing(e)) withKeys.enter(e); };
        const onOut = (e: Event): void => { if (crossing(e)) withKeys.leave(); };
        const onRecheck = (e: Event): void => withKeys.recheck(e);
        host.addEventListener('pointerover', onOver);
        host.addEventListener('pointerout', onOut);
        host.addEventListener('pointermove', onRecheck);
        page.addEventListener('keydown', onRecheck);
        page.addEventListener('keyup', onRecheck);
        return () => {
            host.removeEventListener('pointerover', onOver);
            host.removeEventListener('pointerout', onOut);
            host.removeEventListener('pointermove', onRecheck);
            page.removeEventListener('keydown', onRecheck);
            page.removeEventListener('keyup', onRecheck);
        };
    }
    const onEvent = (e: Event): void => {
        const place = placeOf(spec, root, e.target);
        if (!place) return;
        if (isHover(spec.event)) {
            const related = e instanceof MouseEvent ? e.relatedTarget : null;
            if (related instanceof Node && place.contains(related)) return;   // moving inside it is no hover in or out
        }
        if (matchesFilter(spec, e)) press(e);
    };
    host.addEventListener(type, onEvent);
    return () => host.removeEventListener(type, onEvent);
}

function cssEscape(id: string): string {
    return typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(id) : id;
}
