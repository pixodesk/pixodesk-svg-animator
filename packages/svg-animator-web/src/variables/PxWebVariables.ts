// @px-area variables
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

/**
 * The web side of one player's variables (docs/library/variables.md): it draws what the
 * runtime says, and feeds the player's own variables (`player.pointer…`, `player.playback…`, `player.prefers…`).
 *
 * | What must hold                                                                                                |
 * |-------------------------------------------------------------------------------------------------------------|
 * | a change is written on the next frame, never at once — many `set` calls between two frames cost one write   |
 * | only the places bound to a variable that changed are written; a value set once is written once               |
 * | nothing queues — a source faster than the screen cannot get ahead                                             |
 * | a change never seeks, pauses or restarts the animation: a bound attribute is never an animated one            |
 * | nothing playing: a change asks for one frame, no loop keeps running                                           |
 *
 * A value on a node with no effects is written straight to its element(s); so is a bound part of `effects.transformBy` on a
 * node with no other effect — to that part's own wrapper (its keyframed neighbours untouched). Anything else — another
 * effect's setting, an animated default switching on or off — builds the player again, its state and time kept (the
 * host's `rebuild`).
 *
 * The page (1.52):
 *
 * | What | How |
 * |---|---|
 * | `player.variables.get()` of an animated default | its value at the playhead of its timeline, worked out when asked |
 * | a `tellPage` variable | its value read once a frame while its timeline moves and the animation is near the screen (a scroll timeline: frames with scrolling; a clock: while it plays); on a change — the attribute `data-px-var--<name>` on the animation's element (only when its text changed), then `onVariableChange` for an animated value. `true`: at most once per 100 ms, the last value always; `everyFrame`: every frame |
 * | `player.place` | the box's centre on the page, measured at the start, when the fonts are in, when the window or the page resizes, when the box changes size or comes near the screen — never per frame; a change under half a pixel is not set |
 */

import type { PxDocument, PxNode, PxTimelineControls } from '@pixodesk/svg-animator-core';
import { PxPredefinedVariable, PX_VARIABLE_ATTR_PREFIX, variableValueText, type PxVariableValue } from '@pixodesk/svg-animator-core';
import type { PxBindingSite, PxToldVariable, PxVariablesRuntime } from '@pixodesk/svg-animator-core/engine';
import {
    bindingPlaceOf, cssVarValue, domAttributeOf, isDirectWriteSite, isDirectWriteTransformPartSite, isShowOneChildPositionSite, nodeKeyOf, PX_VARIABLE_NODE_MARK,
    camelCaseToKebabWordIfNeeded, timelinesOf, transformByPartOf, transformByPartWrapperTransform, transformPartWrapperKey, transformPartWrapperKeys, TransformPart,
    drivenPlayheadMs, drivenSmoothingMs, isTimelineCurrentTimeSite, scrollSmoothedStep, timelineIndexOfSite, type PxTimelineInfo,
} from '@pixodesk/svg-animator-core/internal';
import { webRaf } from '../shared/PxWebRaf';

/** What the player gives its variables. @internal */
export interface PxWebVariablesHost {
    /** The playback of the player as it is now — for the playback variables. */
    playback(): PxTimelineControls | undefined;
    /** Build the player again from the runtime's current document, its state and time kept. */
    rebuild(): void;
    /** Values changed and were drawn — the conditions of `actions` read them again (1.33). */
    changed?(): void;
    /** A timeline's controls by name — `undefined`: the default one (1.52: an animated default's playhead). */
    timeline?(name: string | undefined): PxTimelineControls | undefined;
    /** The element the page put the animation in — a told variable is written on it (1.52). */
    container?(): Element | null;
}

/** What a told variable's telling needs to know of one of the file's timelines. */
interface PxToldTimeline {
    readonly scroll: boolean;
    /** Content ms where its window starts — keyframe times are content ms, the playhead's are the window's. */
    readonly windowStart: number;
}

/** A timeline its `currentTime` moves (1.53): where its playhead is shown, and where it goes. */
interface PxDrivenPlayhead {
    readonly info: PxTimelineInfo;
    /** Its name as `host.timeline` takes it — `undefined`: the one with no name. */
    readonly name: string | undefined;
    shown: number;
    target: number;
}

/** What a told variable was last told as. */
interface PxToldState {
    value: PxVariableValue | undefined;
    text: string | undefined;
    at: number;
}

/** `tellPage: true` tells at most this often, ms (the last value always arrives). */
const TELL_INTERVAL_MS = 100;
/** `player.place` is not set again for a move smaller than this, px. */
const PLACE_TOLERANCE_PX = 0.5;
/** Near the screen: within one screen of it — told variables are read while near, `player.place` measured on coming near. */
const NEAR_MARGIN = '100%';

const POINTER_PREFIX = 'player.pointer';
const PLAYBACK_PREFIX = 'player.timeline.';
const PREFERS_PREFIX = 'player.prefers.';
const STYLE_KEY = 'style';
const TRANSFORM_KEY = 'transform';
/** `effects.transformBy.<part>` — the depth of a part's own value in a site's key path. */
const TRANSFORM_PART_DEPTH = 3;
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)';

/** One player's variables on the web — see the module comment. @internal */
export class PxWebVariables {
    private elements = new Map<string, Array<Element>>();
    private root: Element | null = null;
    private framePending = false;
    private playbackLooping = false;
    private destroyed = false;
    private readonly detachRuntime: () => void;
    private detachPointer: () => void = () => { /* nothing attached */ };
    private detachPrefers: () => void = () => { /* nothing attached */ };
    private detachTelling: () => void = () => { /* nothing attached */ };
    private detachPlace: () => void = () => { /* nothing attached */ };
    /** The file's timelines by name (`''`: the default one) — the told variables' playheads. */
    private timelineInfo = new Map<string, PxToldTimeline>();
    private readonly told: ReadonlyArray<PxToldVariable>;
    private readonly toldState = new Map<string, PxToldState>();
    private tellFramePending = false;
    private tellLooping = false;
    private trailingTell: ReturnType<typeof setTimeout> | undefined;
    private near = true;
    private lastPlace: [number, number] | undefined;
    /** The timelines a `currentTime` moves (1.53), by their place in `animator.timelines`. */
    private driven = new Map<number, PxDrivenPlayhead>();
    private drivenLooping = false;
    private drivenLastFrameMs = 0;

    constructor(
        readonly runtime: PxVariablesRuntime,
        private readonly host: PxWebVariablesHost,
        private readonly raf: (cb: () => void) => void = webRaf,
    ) {
        this.detachRuntime = runtime.attach(() => this.requestFrame());
        this.told = runtime.toldVariables();
        // an animated default's value is its value at the playhead, worked out when asked (1.52)
        runtime.setAnimatedReader(name => this.liveValueOf(name));
        this.setupPrefers();
    }

    /** After every build: the document as rendered (materialized, fresh ids) and its root. */
    bind(renderedDoc: PxDocument, root: Element | null): void {
        this.root = root;
        this.elements = indexMarkedElements(renderedDoc, root);
        this.timelineInfo = timelineInfoOf(renderedDoc);
        this.driven = drivenPlayheadsOf(renderedDoc);
        this.setupPointer();
        this.setupPlace();
        this.setupTelling();
        this.onPlaybackActivity();
    }

    /** The playback moved (a button, a seek, a trigger) — the playback variables follow while it plays; so do the told ones
     *  of a clock timeline (1.52). */
    onPlaybackActivity(): void {
        this.startTellLoop();
        if (this.destroyed || this.playbackLooping || !this.runtime.usesAnyOf(PLAYBACK_PREFIX)) return;
        this.playbackLooping = true;
        const tick = (): void => {
            if (this.destroyed) return;
            const playback = this.host.playback();
            if (playback) {
                const time = playback.getCurrentTime() ?? 0;
                const duration = playback.getDuration();
                this.runtime.setPredefined(PxPredefinedVariable.playbackCurrentTime, time);
                this.runtime.setPredefined(PxPredefinedVariable.playbackCurrentProgress, playback.getCurrentProgress() ?? 0);
                this.runtime.setPredefined(PxPredefinedVariable.playbackIterationProgress, duration ? Math.min(1, Math.max(0, time / duration)) : 0);
            }
            this.flush();
            if (playback?.isPlaying()) this.raf(tick);
            else this.playbackLooping = false;
        };
        this.raf(tick);
    }

    destroy(): void {
        this.destroyed = true;
        this.detachRuntime();
        this.detachPointer();
        this.detachPrefers();
        this.detachTelling();
        this.detachPlace();
        this.runtime.setAnimatedReader(undefined);
    }

    // ── the page: told variables (1.52) ──────────────────────────────────────────────────────────

    /** An animated default's value at the playhead of its (first) timeline — `undefined` before the player can say. */
    private liveValueOf(name: string): PxVariableValue | undefined {
        const timeline = this.runtime.animatedTimelinesOf(name)[0];
        const controls = this.host.timeline?.(timeline);
        const ms = controls?.getCurrentTime();
        if (typeof ms !== 'number' || !Number.isFinite(ms)) return undefined;
        const info = this.timelineInfo.get(timeline ?? '');
        return this.runtime.animatedValueAt(name, timeline, ms + (info?.windowStart ?? 0));
    }

    /** True when a told variable moves on a scroll timeline — read on the frames with scrolling. */
    private toldOnScroll(): boolean {
        return this.told.some(t => this.runtime.animatedTimelinesOf(t.name).some(tl => this.timelineInfo.get(tl ?? '')?.scroll));
    }

    /** True when a told variable moves on a clock timeline that plays now. */
    private toldClockPlaying(): boolean {
        return this.told.some(t => this.runtime.animatedTimelinesOf(t.name).some(tl => !this.timelineInfo.get(tl ?? '')?.scroll && !!this.host.timeline?.(tl)?.isPlaying()));
    }

    private setupTelling(): void {
        this.detachTelling();
        this.detachTelling = () => { /* nothing attached */ };
        if (!this.told.length || typeof window === 'undefined') return;
        // the attributes say the values from the start; the callback hears changes only
        this.tell(false, true);
        const cleanups: Array<() => void> = [];
        if (this.toldOnScroll()) {
            const onScroll = (): void => { if (this.near) this.requestTell(); };
            // capture: the scrolling of any box reaches it — a scroll timeline may follow one
            window.addEventListener('scroll', onScroll, { passive: true, capture: true });
            window.addEventListener('resize', onScroll, { passive: true });
            cleanups.push(() => { window.removeEventListener('scroll', onScroll, { capture: true }); window.removeEventListener('resize', onScroll); });
            const target = this.root;
            if (target && typeof IntersectionObserver !== 'undefined') {
                const observer = new IntersectionObserver(entries => {
                    const latest = entries[entries.length - 1];
                    if (latest) this.near = latest.isIntersecting;
                    this.requestTell();   // one reading as it comes near or goes away
                }, { rootMargin: NEAR_MARGIN });
                observer.observe(target);
                cleanups.push(() => observer.disconnect());
            }
        }
        cleanups.push(() => { if (this.trailingTell !== undefined) clearTimeout(this.trailingTell); this.trailingTell = undefined; });
        this.detachTelling = () => { for (const c of cleanups) c(); };
    }

    private requestTell(): void {
        if (this.tellFramePending || this.destroyed) return;
        this.tellFramePending = true;
        this.raf(() => { this.tellFramePending = false; this.tell(true, false); });
    }

    /** While a told variable's clock timeline plays: one reading a frame. */
    private startTellLoop(): void {
        if (this.destroyed || this.tellLooping || !this.told.length || !this.toldClockPlaying()) return;
        this.tellLooping = true;
        const tick = (): void => {
            if (this.destroyed) { this.tellLooping = false; return; }
            this.tell(true, false);
            if (this.toldClockPlaying()) this.raf(tick);
            else { this.tellLooping = false; this.tell(true, false); }
        };
        this.raf(tick);
    }

    /**
     * Reads every told variable and tells what changed: first every attribute (only when its text changed), then the callbacks
     * (`fromAnimation`: an animated value's change — the app's own values are never called back). `force`: the attributes
     * are written as they are now, no callback, no wait.
     */
    private tell(fromAnimation: boolean, force: boolean): void {
        if (this.destroyed) return;
        const now = Date.now();
        const element = this.host.container?.() ?? this.root?.parentElement ?? this.root;
        const calls: Array<[string, PxVariableValue, PxVariableValue | undefined]> = [];
        let wait: number | undefined;
        for (const told of this.told) {
            const value = this.runtime.valueOf(told.name);
            const state = this.toldState.get(told.name);
            if (!force && state && sameValue(state.value, value)) continue;
            if (!force && !told.everyFrame && state && now - state.at < TELL_INTERVAL_MS) {
                // too soon: the last value is told when the interval is over
                const left = TELL_INTERVAL_MS - (now - state.at);
                wait = wait === undefined ? left : Math.min(wait, left);
                continue;
            }
            const type = this.runtime.declaredTypeOf(told.name);
            const text = type !== undefined ? variableValueText(type, value) : undefined;
            if (element && (force || text !== state?.text)) {
                const attr = PX_VARIABLE_ATTR_PREFIX + told.name.toLowerCase();
                if (text === undefined) element.removeAttribute(attr);
                else element.setAttribute(attr, text);
            }
            if (fromAnimation && !force && value !== undefined && this.runtime.animatedValueOf(told.name) !== undefined) calls.push([told.name, value, state?.value]);
            this.toldState.set(told.name, { value, text, at: force && !state ? 0 : now });
        }
        for (const [name, value, previous] of calls) this.runtime.tellAnimatedChange(name, value, previous);
        if (wait !== undefined && this.trailingTell === undefined) {
            this.trailingTell = setTimeout(() => { this.trailingTell = undefined; this.tell(true, false); }, wait);
        }
    }

    // ── the page: player.place (1.52) ────────────────────────────────────────────────────────────

    private setupPlace(): void {
        this.detachPlace();
        this.detachPlace = () => { /* nothing attached */ };
        const target = this.root;
        if (!target || !this.runtime.uses(PxPredefinedVariable.place) || typeof window === 'undefined') return;
        let frame = false;
        const measure = (): void => {
            frame = false;
            if (this.destroyed) return;
            const place = placeOnPage(target);
            const last = this.lastPlace;
            if (last && Math.abs(last[0] - place[0]) < PLACE_TOLERANCE_PX && Math.abs(last[1] - place[1]) < PLACE_TOLERANCE_PX) return;
            this.lastPlace = place;
            this.runtime.setPredefined(PxPredefinedVariable.place, place);
        };
        const schedule = (): void => { if (!frame && !this.destroyed) { frame = true; this.raf(measure); } };
        // at once: the first paint has it
        measure();
        const cleanups: Array<() => void> = [];
        window.addEventListener('resize', schedule, { passive: true });
        cleanups.push(() => window.removeEventListener('resize', schedule));
        if (typeof ResizeObserver !== 'undefined') {
            const sizes = new ResizeObserver(schedule);
            sizes.observe(document.documentElement);
            sizes.observe(target);
            cleanups.push(() => sizes.disconnect());
        }
        if (typeof IntersectionObserver !== 'undefined') {
            const coming = new IntersectionObserver(schedule, { rootMargin: NEAR_MARGIN });
            coming.observe(target);
            cleanups.push(() => coming.disconnect());
        }
        let live = true;
        cleanups.push(() => { live = false; });
        document.fonts?.ready.then(() => { if (live) schedule(); }).catch(() => { /* no fonts to wait for */ });
        this.detachPlace = () => { for (const c of cleanups) c(); };
    }

    // ── the frame ────────────────────────────────────────────────────────────────────────────────

    private requestFrame(): void {
        if (this.framePending || this.destroyed) return;
        this.framePending = true;
        this.raf(() => {
            this.framePending = false;
            this.flush();
        });
    }

    private flush(): void {
        if (this.destroyed) return;
        const changes = this.runtime.takeChanges();
        if (changes.structural) {
            this.host.rebuild();
            return;
        }
        if (changes.names.size === 0) return;
        // a timeline's `currentTime` (1.53): its playhead goes there — never a rebuild
        const reading = this.runtime.sitesReading(changes.names);
        this.followCurrentTimes(reading.filter(isTimelineCurrentTimeSite));
        // a bound `showOneChild` index is read live by the player (1.42) — told below (`changed`), never a rebuild
        const sites = reading.filter(site => !isShowOneChildPositionSite(site) && !isTimelineCurrentTimeSite(site));
        if (sites.some(site => !this.canWriteDirectly(site))) {
            this.host.rebuild();
            return;
        }
        // a told variable the app or the file set: its attribute follows (1.52)
        if (this.told.some(t => changes.names.has(t.name))) this.tell(false, false);
        // one write per bound attribute — every site of that attribute evaluated together
        const written = new Set<string>();
        for (const site of sites) {
            const key = String(site.keyPath[0]);
            const part = transformByPartOf(site);
            const group = nodeKeyOf(site.nodePath) + '|' + key + (key === STYLE_KEY ? '|' + String(site.keyPath[1]) : part !== undefined ? '|' + part : '');
            if (written.has(group)) continue;
            written.add(group);
            if (part !== undefined) this.writeTransformPart(site, part);
            else this.write(site, key);
        }
        this.host.changed?.();
    }

    // ── a timeline its `currentTime` moves (1.53) ────────────────────────────────────────────────

    /** Each changed `currentTime`: its new place, clamped to the window — reached at once, or chased with its `smoothing`. */
    private followCurrentTimes(sites: ReadonlyArray<PxBindingSite>): void {
        if (!sites.length) return;
        const read = (name: string): PxVariableValue | undefined => this.runtime.valueOf(name);
        let chase = false;
        for (const site of sites) {
            const at = timelineIndexOfSite(site);
            const playhead = at !== undefined ? this.driven.get(at) : undefined;
            const target = playhead ? drivenPlayheadMs(playhead.info, site.binding?.evaluate(read, bindingPlaceOf(site))) : undefined;
            if (!playhead || target === undefined || target === playhead.target) continue;
            playhead.target = target;
            if (drivenSmoothingMs(playhead.info) > 0) chase = true;
            else this.showPlayhead(playhead, target);
        }
        if (chase) this.startDrivenLoop();
    }

    private showPlayhead(playhead: PxDrivenPlayhead, ms: number): void {
        playhead.shown = ms;
        this.host.timeline?.(playhead.name)?.setCurrentTime(ms);
    }

    /** One step a frame towards each target — frame-rate independent, the scroll timeline's own chase; stops once all are there. */
    private startDrivenLoop(): void {
        if (this.drivenLooping || this.destroyed) return;
        this.drivenLooping = true;
        this.drivenLastFrameMs = 0;
        const tick = (): void => {
            if (this.destroyed) { this.drivenLooping = false; return; }
            const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
            const dtSec = this.drivenLastFrameMs ? Math.min(0.1, (now - this.drivenLastFrameMs) / 1000) : 1 / 60;
            this.drivenLastFrameMs = now;
            let moving = false;
            for (const playhead of this.driven.values()) {
                if (playhead.shown === playhead.target) continue;
                this.showPlayhead(playhead, scrollSmoothedStep(playhead.shown, playhead.target, dtSec, drivenSmoothingMs(playhead.info) / 1000));
                if (playhead.shown !== playhead.target) moving = true;
            }
            if (moving) this.raf(tick);
            else this.drivenLooping = false;
        };
        this.raf(tick);
    }

    private canWriteDirectly(site: PxBindingSite): boolean {
        const node = this.runtime.sourceNodeAt(site.nodePath);
        if (!node) return false;
        // a bound `transformBy` part: its wrapper(s) drawn — none (no value when it was built): rebuild
        const part = transformByPartOf(site);
        if (part !== undefined) {
            return isDirectWriteTransformPartSite(site, node) && transformPartWrapperKeys(nodeKeyOf(site.nodePath), part).every(key => this.elements.has(key));
        }
        return isDirectWriteSite(site, node) && this.elements.has(nodeKeyOf(site.nodePath))
            && (site.keyPath[0] !== STYLE_KEY || site.keyPath.length === 2);
    }

    /** A bound `transformBy` part: its value with every binding inside it, written to its wrapper(s) as the effect draws them
     *  (`transformByPartWrapperTransform`) — no value: the wrapper is the identity. */
    private writeTransformPart(site: PxBindingSite, part: TransformPart): void {
        const read = (name: string): PxVariableValue | undefined => this.runtime.valueOf(name);
        const node = this.runtime.sourceNodeAt(site.nodePath);
        const raw: unknown = node ? transformByPartRawOf(node, part) : undefined;
        const sitesOfPart = this.runtime.sites.filter(s => sameNode(s, site) && transformByPartOf(s) === part);
        const value = valueWithBindings(raw, sitesOfPart, read, (s, v) => this.runtime.noteValue(s, v), TRANSFORM_PART_DEPTH);
        const nodeKey = nodeKeyOf(site.nodePath);
        const wrappers: Array<[string, boolean]> = part === TransformPart.Origin
            ? [[transformPartWrapperKey(nodeKey, part, false), false], [transformPartWrapperKey(nodeKey, part, true), true]]
            : [[transformPartWrapperKey(nodeKey, part, false), false]];
        for (const [key, invert] of wrappers) {
            const transform = value === undefined ? undefined : transformByPartWrapperTransform(part, value, invert);
            const attr = transform === undefined ? undefined : domAttributeOf(TRANSFORM_KEY, transform);
            for (const el of this.elements.get(key) ?? []) {
                if (!attr) el.removeAttribute(TRANSFORM_KEY);
                else el.setAttribute(attr.name, attr.value);
            }
        }
    }

    private write(site: PxBindingSite, key: string): void {
        const elements = this.elements.get(nodeKeyOf(site.nodePath)) ?? [];
        const read = (name: string): PxVariableValue | undefined => this.runtime.valueOf(name);

        const place = bindingPlaceOf(site);
        if (key === STYLE_KEY) {
            const property = String(site.keyPath[1]);
            const value = site.binding?.evaluate(read, place);
            this.runtime.noteValue(site, value);
            const css = this.runtime.isCssSite(site) && site.binding ? this.runtime.cssPropertyOf(site.binding.names[0]) : undefined;
            for (const el of elements) setStyle(el, camelCaseToKebabWordIfNeeded(property), css !== undefined ? cssVarValue(css, value) : value);
            return;
        }
        if (this.runtime.isCssSite(site) && site.binding) {
            const css = this.runtime.cssPropertyOf(site.binding.names[0]);
            const value = site.binding.evaluate(read, place);
            this.runtime.noteValue(site, value);
            if (css !== undefined) for (const el of elements) setStyle(el, camelCaseToKebabWordIfNeeded(key), cssVarValue(css, value));
            return;
        }

        const node = this.runtime.sourceNodeAt(site.nodePath);
        const raw: unknown = node ? attributeOf(node, key) : undefined;
        const sitesOfKey = this.runtime.sites.filter(s => sameNode(s, site) && String(s.keyPath[0]) === key);
        const value = valueWithBindings(raw, sitesOfKey, read, (s, v) => this.runtime.noteValue(s, v));
        const attr = value === undefined ? undefined : domAttributeOf(key, value);
        for (const el of elements) {
            if (!attr) el.removeAttribute(camelCaseToKebabWordIfNeeded(key));
            else if (attr.isStyle) setStyle(el, attr.name, attr.value);
            else el.setAttribute(attr.name, attr.value);
        }
    }

    // ── the player's own variables ───────────────────────────────────────────────────────────────

    private setupPointer(): void {
        this.detachPointer();
        this.detachPointer = () => { /* nothing attached */ };
        const target = this.root;
        if (!target || !this.runtime.usesAnyOf(POINTER_PREFIX)) return;
        const svg = target instanceof SVGSVGElement ? target : target.querySelector('svg');
        const rt = this.runtime;
        const moveTo = (e: MouseEvent): void => {
            const point = svg ? toViewBox(svg, e.clientX, e.clientY) : undefined;
            if (!point) return;
            rt.setPredefined(PxPredefinedVariable.pointer, point);
        };
        const onMove = (e: MouseEvent): void => moveTo(e);
        const onEnter = (e: MouseEvent): void => { rt.setPredefined(PxPredefinedVariable.pointerOver, true); moveTo(e); };
        const onLeave = (): void => { rt.setPredefined(PxPredefinedVariable.pointerOver, false); rt.setPredefined(PxPredefinedVariable.pointerDown, false); };
        const onDown = (e: MouseEvent): void => { rt.setPredefined(PxPredefinedVariable.pointerDown, true); moveTo(e); };
        const onUp = (): void => rt.setPredefined(PxPredefinedVariable.pointerDown, false);
        // each listener made ONCE, so the same function is removed again
        const listeners: Array<[string, EventListener]> = [
            ['pointermove', asListener(onMove)], ['pointerenter', asListener(onEnter)], ['pointerleave', asListener(onLeave)],
            ['pointerdown', asListener(onDown)], ['pointerup', asListener(onUp)], ['pointercancel', asListener(onUp)],
        ];
        for (const [type, listener] of listeners) target.addEventListener(type, listener);
        this.detachPointer = () => { for (const [type, listener] of listeners) target.removeEventListener(type, listener); };
    }

    private setupPrefers(): void {
        if (!this.runtime.usesAnyOf(PREFERS_PREFIX) || typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
        const motion = window.matchMedia(REDUCED_MOTION_QUERY);
        const scheme = window.matchMedia(DARK_SCHEME_QUERY);
        const update = (): void => {
            this.runtime.setPredefined(PxPredefinedVariable.prefersReducedMotion, motion.matches);
            this.runtime.setPredefined(PxPredefinedVariable.prefersColorScheme, scheme.matches ? 'dark' : 'light');
        };
        update();
        motion.addEventListener?.('change', update);
        scheme.addEventListener?.('change', update);
        this.detachPrefers = () => {
            motion.removeEventListener?.('change', update);
            scheme.removeEventListener?.('change', update);
        };
    }
}

/** The file's timelines as the told variables need them — by name, the default one under `''` (the document's own list:
 *  the runtime view has none). */
function timelineInfoOf(doc: PxDocument): Map<string, PxToldTimeline> {
    const out = new Map<string, PxToldTimeline>();
    for (const timeline of timelinesOf(doc)) {
        const info: PxToldTimeline = { scroll: timeline.scroll, windowStart: timeline.windowStart };
        if (timeline.isDefault) out.set('', info);
        if (timeline.id !== undefined) out.set(timeline.id, info);
    }
    return out;
}

/** The timelines a `currentTime` moves (1.53), by their place in `animator.timelines` — each shown where the built
 *  document says (the units stand it there at bind). */
function drivenPlayheadsOf(doc: PxDocument): Map<number, PxDrivenPlayhead> {
    const out = new Map<number, PxDrivenPlayhead>();
    const raw = doc.animator?.timelines;
    for (const info of timelinesOf(doc)) {
        if (!info.driven) continue;
        const at = Array.isArray(raw) ? raw.findIndex(t => t === info.timeline) : -1;
        const ms = drivenPlayheadMs(info) ?? 0;
        if (at >= 0) out.set(at, { info, name: info.isDefault ? undefined : info.name, shown: ms, target: ms });
    }
    return out;
}

/** Where a box's centre stands on the page, px from its top-left — in the window for a box fixed to it. */
function placeOnPage(el: Element): [number, number] {
    const rect = el.getBoundingClientRect();
    const fixed = isFixed(el);
    const x = rect.left + rect.width / 2 + (fixed ? 0 : window.scrollX);
    const y = rect.top + rect.height / 2 + (fixed ? 0 : window.scrollY);
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
}

/** The box, or one around it, is fixed to the window. */
function isFixed(el: Element): boolean {
    for (let p: Element | null = el; p && p !== document.documentElement; p = p.parentElement) {
        if (getComputedStyle(p).position === 'fixed') return true;
    }
    return false;
}

function sameValue(a: PxVariableValue | undefined, b: PxVariableValue | undefined): boolean {
    if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => v === b[i]);
    return a === b;
}

/** The rendered elements of every marked node, by node key — a marked node may be rendered several times (an inlined
 *  `<use>` clone carries the mark too). */
function indexMarkedElements(doc: PxDocument, root: Element | null): Map<string, Array<Element>> {
    const idsByKey = new Map<string, Array<string>>();
    const walk = (node: PxNode): void => {
        const meta: unknown = node.meta;
        const key = meta && typeof meta === 'object' ? (meta as { [k: string]: unknown })[PX_VARIABLE_NODE_MARK] : undefined;
        if (typeof key === 'string' && typeof node.id === 'string') {
            const ids = idsByKey.get(key) ?? [];
            ids.push(node.id);
            idsByKey.set(key, ids);
        }
        node.children?.forEach(walk);
    };
    walk(doc);
    const byId = new Map<string, Element>();
    if (root) {
        if (root.id) byId.set(root.id, root);
        root.querySelectorAll('[id]').forEach(el => byId.set(el.id, el));
    }
    const out = new Map<string, Array<Element>>();
    for (const [key, ids] of idsByKey) {
        const elements = ids.map(id => byId.get(id)).filter((el): el is Element => !!el);
        if (elements.length) out.set(key, elements);
    }
    return out;
}

function sameNode(a: PxBindingSite, b: PxBindingSite): boolean {
    return a.nodePath.length === b.nodePath.length && a.nodePath.every((v, i) => v === b.nodePath[i]);
}

function attributeOf(node: PxNode, key: string): unknown {
    const record: { readonly [k: string]: unknown } = node;
    return record[key];
}

/** An attribute's value with every binding inside it evaluated: the whole value, or the items / parts of a
 *  structured one. `undefined` when one of them has no value — the attribute then reads as absent. `depth`: how many keys of
 *  a site's path lead to the value (1: an attribute; 3: a `transformBy` part). */
function valueWithBindings(raw: unknown, sites: ReadonlyArray<PxBindingSite>, read: (name: string) => PxVariableValue | undefined,
    note: (site: PxBindingSite, value: PxVariableValue | undefined) => void, depth = 1): unknown {
    const whole = sites.find(s => s.keyPath.length === depth);
    if (whole) {
        const v = whole.binding?.evaluate(read, bindingPlaceOf(whole));
        note(whole, v);
        return v;
    }
    let value = cloneJson(raw);
    for (const site of sites) {
        const v = site.binding?.evaluate(read, bindingPlaceOf(site));
        note(site, v);
        if (v === undefined) return undefined;
        value = setIn(value, site.keyPath.slice(depth), v);
    }
    return value;
}

/** A node's `effects.transformBy.<part>` as written (bindings included). */
function transformByPartRawOf(node: PxNode, part: TransformPart): unknown {
    const transformBy = node.effects?.transformBy;
    if (!transformBy || typeof transformBy !== 'object') return undefined;
    const record: { readonly [k: string]: unknown } = transformBy;
    return record[part];
}

function cloneJson(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(cloneJson);
    if (value && typeof value === 'object') {
        const out: { [k: string]: unknown } = {};
        for (const [k, v] of Object.entries(value)) out[k] = cloneJson(v);
        return out;
    }
    return value;
}

function setIn(target: unknown, path: ReadonlyArray<string | number>, value: unknown): unknown {
    if (path.length === 0) return value;
    const [head, ...rest] = path;
    if (Array.isArray(target)) {
        const copy = [...target];
        copy[Number(head)] = setIn(copy[Number(head)], rest, value);
        return copy;
    }
    const record: { [k: string]: unknown } = target && typeof target === 'object' ? { ...(target as { [k: string]: unknown }) } : {};
    record[String(head)] = setIn(record[String(head)], rest, value);
    return record;
}

function setStyle(el: Element, property: string, value: unknown): void {
    if (!(el instanceof HTMLElement || el instanceof SVGElement)) return;
    if (value === undefined) el.style.removeProperty(property);
    else el.style.setProperty(property, String(value));
}

/** A client point in the drawing's coordinates — the inverse of the `<svg>`'s screen matrix. */
function toViewBox(svg: SVGSVGElement, clientX: number, clientY: number): [number, number] | undefined {
    const m = svg.getScreenCTM?.();
    if (!m) return undefined;
    const det = m.a * m.d - m.b * m.c;
    if (!det) return undefined;
    const x = clientX - m.e;
    const y = clientY - m.f;
    return [(m.d * x - m.c * y) / det, (-m.b * x + m.a * y) / det];
}

/** A pointer handler as a DOM listener — a pointer event is a `MouseEvent` (`PointerEvent` extends it). */
function asListener(fn: (e: MouseEvent) => void): EventListener {
    return e => { if (e instanceof MouseEvent) fn(e); };
}
