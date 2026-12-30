// @px-area variables
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

/**
 * ONE player's variables (docs/library/variables.md) — platform-free: the web
 * player, the components and React Native hold one each and render what it says.
 *
 * Who wins, per variable: the host's value → its `defaultSource` (once the player has a value for it) → the chosen
 * variant → `defaultValue`. A predefined variable (`player.pointer`): the host's value → the player's live value →
 * its predefined default.
 *
 * `set` only stores and marks: nothing is drawn until the platform's next frame, which takes the changes
 * ({@link PxVariablesRuntime.takeChanges}) — many calls between two frames cost one write, nothing queues.
 */

import { PxVariableType } from '../format/PxAnimatorConstants';
import { PxTellPage, type PxDocument, type PxNode, type PxVariableDefinition } from '../format/PxAnimatorTypes';
import { getAnimatorConfig } from '../format/PxAnimatorConstants';
import { PxDocStage } from '../format/PxDocStage';
import { prepareDocument } from '../pipeline/PxPrepareDocument';
import { PxDiagnosticCode } from '../playback/PxDiagnosticCode';
import { PxDiagnosticKind, type PxDiagnostics } from '../playback/PxDiagnostics';
import { deepEquals } from '../util/PxDeepEquals';
import { isVariableName, variableNameKey, type PxVariableValue } from './PxFormula';
import { animatedVariableTimelines, animatedVariableValueAt, variableValueFromText } from './PxVariablePage';
import {
    bindingPlaceOf, collectBindingSites, cssDeliverableKey, firstKeyframeValue, isAnimatedVariableValue, isVariableValue, nodeAtPath,
    predefinedVariableOf, PxPredefinedVariable, resolveVariableBindings, variableDefaultFits, variableTakes, variableValueFits, viewBoxCenterOf, type PxBindingSite,
} from './PxVariableBindings';

/** The variables options every surface takes — the web player's, and the components' props. @public */
export interface PxVariablesOptions {
    /** Values from the host, by variable name — they win over the file. A predefined one may be given too
     *  (`'player.pointer'`). */
    variables?: Readonly<Record<string, PxVariableValue>>;
    /** A named set of defaults from the file's `definitions.variableVariants`; `null` or left out: the defaults. */
    variant?: string | null;
    /**
     * Told when the file's own `variable.set` changes a variable, or asks to change one a component's `variables` prop holds
     * (1.49): the prop is the app's, so the app decides — set the state, the prop brings the value in. Also told when a
     * `tellPage` variable's animated value changes (1.52) — at most ten times a second, or every frame with
     * `"tellPage": "everyFrame"`. Never told for the app's own `variables` or `player.variables.set()`.
     */
    onVariableChange?: (name: string, value: PxVariableValue, previous: PxVariableValue | undefined) => void;
    /**
     * Deliver variables as CSS custom properties (web only), so the page's stylesheet can set them: `true` — every
     * variable under its own name (`bg` → `--bg`); a map — variable → custom property, `"*"` a pattern for the rest
     * (`{ "*": "card-*", bg: "brand-primary" }`). Without dashes; a leading `--` is dropped. With it on, the page's
     * stylesheet wins, and the value from code or the file is its fallback: `fill: var(--bg, green)`.
     */
    cssVariables?: boolean | Readonly<Record<string, string>>;
}

/** `player.variables` — read and set a player's variables. @public */
export interface PxVariablesApi {
    /** The current value — of a declared variable or a predefined one; `undefined` for an unknown name. */
    get(name: string): PxVariableValue | undefined;
    /** Gives one variable a value; it wins over the file. Shown on the next frame. */
    set(name: string, value: PxVariableValue): void;
    /** Gives the named variables values, in one frame; the others stay. */
    setVariables(values: Readonly<Record<string, PxVariableValue>>): void;
    /** The current value of every declared variable. */
    getAll(): Record<string, PxVariableValue>;
    /** The declared variables' names, in the file's order. */
    getKeys(): Array<string>;
    /** Back to what the file says — one variable, or (no name) all. */
    reset(name?: string): void;
    /** The type, default and description of every declared variable. */
    getDefinitions(): Record<string, PxVariableDefinition>;
    /** Shows a named set of defaults; `null`: back to the defaults. */
    setVariant(name: string | null): void;
    /** The variant shown, or `null`. */
    getVariant(): string | null;
    /** The variants the file has. */
    getVariantKeys(): Array<string>;
}

/** A variable the page is told about (`tellPage`, 1.52). @public @advanced */
export interface PxToldVariable {
    readonly name: string;
    /** `"tellPage": "everyFrame"` — every frame it changes; else at most ten times a second. */
    readonly everyFrame: boolean;
}

/** What changed since the platform's last frame. @public @advanced */
export interface PxVariableChanges {
    /** The variables whose value changed. */
    readonly names: ReadonlySet<string>;
    /** An animated default was switched on or off — the document's structure changed, it is built again. */
    readonly structural: boolean;
}

const CSS_PATTERN_KEY = '*';
const CSS_NAME_SLOT = '*';

/** One player's variables — see the module comment. @public @advanced */
export class PxVariablesRuntime {

    /** The public `variables` API. */
    readonly api: PxVariablesApi;
    /** Every binding in the document. */
    readonly sites: ReadonlyArray<PxBindingSite>;

    private readonly source: PxDocument;
    private readonly definitions = new Map<string, PxVariableDefinition>();
    /** The places whose formula gave no value — each reported once (1.48). */
    private readonly noValuePlaces = new Set<string>();
    private readonly variants = new Map<string, ReadonlyMap<string, unknown>>();
    private readonly host = new Map<string, PxVariableValue>();
    private readonly live = new Map<string, PxVariableValue>();
    private readonly viewBoxCenter: [number, number];
    private readonly cssProperties = new Map<string, string>();
    private readonly used = new Set<string>();
    private variant: string | null = null;
    /** The names a component's `variables` prop holds (1.49) — the file's `variable.set` asks the app for them. */
    private held = new Set<string>();
    /** Held names already warned about (`variableHeldByProp`) — once each. */
    private readonly warnedHeld = new Set<string>();
    /** The app's `onVariableChange` — a component passes its latest one (`setChangeListener`). */
    private changeListener: PxVariablesOptions['onVariableChange'];
    /** The platform's reading of an animated default at the playhead (1.52) — none: its first keyframe. */
    private animatedReader: ((name: string) => PxVariableValue | undefined) | undefined;

    private readonly pendingNames = new Set<string>();
    private pendingStructural = false;
    private requestFlush: (() => void) | undefined;

    constructor(document: PxDocument, options: PxVariablesOptions | undefined, private readonly diag: PxDiagnostics | undefined) {
        // the version-migrated document: bindings are found on the current wire spelling
        this.source = prepareDocument(document, { stage: PxDocStage.current });
        this.sites = collectBindingSites(this.source);
        this.viewBoxCenter = viewBoxCenterOf(this.source);
        // the base of every random() — picked once, kept for the player's life (1.45)
        this.live.set(PxPredefinedVariable.random, Math.random());

        const defs = getAnimatorConfig(this.source)?.definitions;
        for (const [name, definition] of Object.entries(defs?.variables ?? {})) {
            if (isVariableName(name)) this.definitions.set(name, definition);
        }
        for (const [name, values] of Object.entries(defs?.variableVariants ?? {})) {
            this.variants.set(name, new Map(Object.entries(values)));
        }

        for (const site of this.sites) {
            if (!site.binding) {
                diag?.warn(PxDiagnosticKind.document, PxDiagnosticCode.variableBindingInvalid, site.text, site.error);
                continue;
            }
            for (const name of site.binding.names) {
                if (!this.isKnown(name)) diag?.warn(PxDiagnosticKind.document, PxDiagnosticCode.variableUnknown, name);
                this.used.add(name);
            }
        }
        for (const definition of this.definitions.values()) {
            if (definition.defaultSource !== undefined) this.used.add(definition.defaultSource);
        }

        this.changeListener = options?.onVariableChange;
        this.setupCss(options?.cssVariables);
        if (options?.variant !== undefined && options.variant !== null) this.applyVariant(options.variant);
        for (const [name, value] of Object.entries(options?.variables ?? {})) this.applyHostValue(name, value);
        this.pendingNames.clear();
        this.pendingStructural = false;

        const runtime = this;
        this.api = {
            get: name => runtime.valueOf(name),
            set: (name, value) => runtime.mutate([name], () => runtime.applyHostValue(name, value)),
            setVariables: values => {
                const names = Object.keys(values);
                runtime.mutate(names, () => { for (const name of names) runtime.applyHostValue(name, values[name]); });
            },
            getAll: () => {
                const all: Record<string, PxVariableValue> = {};
                for (const name of runtime.definitions.keys()) {
                    const value = runtime.valueOf(name);
                    if (value !== undefined) all[name] = value;
                }
                return all;
            },
            getKeys: () => [...runtime.definitions.keys()],
            reset: name => {
                if (name === undefined) runtime.mutate([...runtime.host.keys()], () => runtime.host.clear());
                else runtime.mutate([name], () => runtime.host.delete(name));
            },
            getDefinitions: () => {
                const all: Record<string, PxVariableDefinition> = {};
                for (const [name, definition] of runtime.definitions) all[name] = { ...definition };
                return all;
            },
            setVariant: name => runtime.mutate([...runtime.definitions.keys()], () => runtime.applyVariant(name)),
            getVariant: () => runtime.variant,
            getVariantKeys: () => [...runtime.variants.keys()],
        };
    }

    // ── the file's own sets and the app's props (1.49) ───────────────────────────────────────────

    /** The names a component's `variables` prop gives now — held: the prop's value is the player's (`applyVariablesProp`). */
    holdNames(names: ReadonlyArray<string>): void {
        this.held = new Set(names);
    }

    /** The app's latest `onVariableChange` — a component passes it on every render. */
    setChangeListener(listener: PxVariablesOptions['onVariableChange']): void {
        this.changeListener = listener;
    }

    /** The file's own `variable.set` (1.49): a held variable is not set — the app is asked; any other is set, the app told.
     *  A value of the wrong type or an unknown name — nothing, a warning. */
    setFromFile(name: string, value: PxVariableValue): void {
        if (!this.isTaken(name, value)) return;
        const previous = this.valueOf(name);
        if (this.held.has(name)) {
            if (this.changeListener) { if (!deepEquals(previous, value)) this.changeListener(name, value, previous); }
            else if (!this.warnedHeld.has(name)) { this.warnedHeld.add(name); this.diag?.warn(PxDiagnosticKind.usage, PxDiagnosticCode.variableHeldByProp, name); }
            return;
        }
        if (deepEquals(previous, value)) return;
        this.api.set(name, value);
        this.changeListener?.(name, value, previous);
    }

    // ── values ───────────────────────────────────────────────────────────────────────────────────

    /** The current value of a name (animated defaults: their value at the playhead when the platform reads it, 1.52 —
     *  else their first keyframe's value). */
    valueOf(name: string): PxVariableValue | undefined {
        const hosted = this.host.get(name);
        if (hosted !== undefined) return hosted;
        const definition = this.definitions.get(name);
        if (definition) {
            const sourced = definition.defaultSource !== undefined ? this.live.get(definition.defaultSource) : undefined;
            if (sourced !== undefined) return sourced;
            const fileValue = this.fileValueOf(name, definition);
            if (isAnimatedVariableValue(fileValue)) return this.animatedReader?.(name) ?? firstKeyframeValue(fileValue);
            return isVariableValue(fileValue) ? fileValue : undefined;
        }
        const predefined = predefinedVariableOf(name);
        if (!predefined) return undefined;
        return this.live.get(name) ?? predefined.defaultValue(this.viewBoxCenter);
    }

    /** The animated default when that is the variable's current value, else `undefined`. */
    animatedValueOf(name: string): Record<string, unknown> | undefined {
        if (this.host.has(name)) return undefined;
        const definition = this.definitions.get(name);
        if (!definition) return undefined;
        if (definition.defaultSource !== undefined && this.live.has(definition.defaultSource)) return undefined;
        const fileValue = this.fileValueOf(name, definition);
        return isAnimatedVariableValue(fileValue) ? fileValue : undefined;
    }

    // ── the page (1.52) ──────────────────────────────────────────────────────────────────────────

    /** The variables the page is told about — declared with `tellPage`, in the file's order. */
    toldVariables(): Array<PxToldVariable> {
        const out: Array<PxToldVariable> = [];
        for (const [name, definition] of this.definitions) {
            if (definition.tellPage === true || definition.tellPage === PxTellPage.everyFrame) out.push({ name, everyFrame: definition.tellPage === PxTellPage.everyFrame });
        }
        return out;
    }

    /** A declared variable's type (`undefined` for an unknown or a predefined name). */
    declaredTypeOf(name: string): PxVariableType | undefined {
        return this.definitions.get(name)?.type;
    }

    /** The timelines a variable's animated default moves on (plain keyframes: `undefined`, the default timeline) — none when
     *  its value is not animated now. */
    animatedTimelinesOf(name: string): Array<string | undefined> {
        const animated = this.animatedValueOf(name);
        return animated ? animatedVariableTimelines(animated) : [];
    }

    /** An animated default's value at a content time of one of its timelines; `undefined` when it is not animated now. */
    animatedValueAt(name: string, timeline: string | undefined, contentMs: number): PxVariableValue | undefined {
        const animated = this.animatedValueOf(name);
        const type = this.definitions.get(name)?.type;
        if (!animated || type === undefined) return undefined;
        return animatedVariableValueAt(type, animated, timeline, contentMs, getAnimatorConfig(this.source)?.definitions);
    }

    /** The platform reads animated defaults at the playhead from now on (`undefined`: back to the first keyframe). */
    setAnimatedReader(reader: ((name: string) => PxVariableValue | undefined) | undefined): void {
        this.animatedReader = reader;
    }

    /** A told variable's animated value changed — the app's `onVariableChange` hears it. */
    tellAnimatedChange(name: string, value: PxVariableValue, previous: PxVariableValue | undefined): void {
        this.changeListener?.(name, value, previous);
    }

    /** Values the page wrote as text (`data-px-var--<name>`, 1.52) — names in any letter case; each read by its declared
     *  type and applied as the host's value, in one change. An unknown name, or a text that does not fit, is told and
     *  skipped. */
    applyHostTexts(texts: Readonly<Record<string, string>>): void {
        const byKey = new Map<string, string>();
        for (const name of this.definitions.keys()) byKey.set(variableNameKey(name), name);
        const values: Record<string, PxVariableValue> = {};
        for (const [written, text] of Object.entries(texts)) {
            const name = byKey.get(variableNameKey(written));
            const type = name !== undefined ? this.definitions.get(name)?.type : undefined;
            if (name === undefined || type === undefined) { this.diag?.warn(PxDiagnosticKind.usage, PxDiagnosticCode.variableUnknown, written); continue; }
            const value = variableValueFromText(type, text);
            if (value === undefined) { this.diag?.warn(PxDiagnosticKind.usage, PxDiagnosticCode.variableTypeMismatch, name, type, text); continue; }
            values[name] = value;
        }
        if (Object.keys(values).length) this.api.setVariables(values);
    }

    /** The custom property a variable is delivered to as CSS, or `undefined` (code delivery). */
    cssPropertyOf(name: string): string | undefined {
        return this.cssProperties.get(name);
    }

    /** True when a site's value travels as a CSS custom property (§8). */
    isCssSite(site: PxBindingSite): boolean {
        const binding = site.binding;
        if (!binding || binding.isFormula) return false;
        return this.cssPropertyOf(binding.names[0]) !== undefined && cssDeliverableKey(site.keyPath) !== undefined;
    }

    /** True when the document reads a name — through a binding or a `defaultSource`. */
    uses(name: string): boolean {
        return this.used.has(name);
    }

    /** True when the document reads any name starting with `prefix`. */
    usesAnyOf(prefix: string): boolean {
        for (const name of this.used) if (name.startsWith(prefix)) return true;
        return false;
    }

    /** True when the document has bindings or declares variables. */
    hasVariables(): boolean {
        return this.sites.length > 0 || this.definitions.size > 0;
    }

    // ── the document ─────────────────────────────────────────────────────────────────────────────

    /** The document with every binding's current value written in — `markDirectWriteNodes`: the nodes whose bound
     *  values the player writes straight to their element are marked, so it finds them after materialization. */
    resolvedDocument(markDirectWriteNodes: boolean): PxDocument {
        return resolveVariableBindings(this.source, this.sites, {
            read: name => this.valueOf(name),
            cssPropertyOf: name => this.cssPropertyOf(name),
            animatedValueOf: name => this.animatedValueOf(name),
            markDirectWriteNodes,
            onValue: (site, value) => this.noteValue(site, value),
        });
    }

    /** Notes the value a formula gave: none is reported once per place for the player's life — never per frame (1.48).
     *  A formula naming an unknown variable was reported when the player was made (1701), so it is not told again. */
    noteValue(site: PxBindingSite, value: PxVariableValue | undefined): void {
        if (value !== undefined || !site.binding || !site.binding.names.every(name => this.isKnown(name))) return;
        const place = bindingPlaceOf(site);
        if (this.noValuePlaces.has(place)) return;
        this.noValuePlaces.add(place);
        this.diag?.warn(PxDiagnosticKind.document, PxDiagnosticCode.variableNoValue, site.text);
    }

    /** The source (version-migrated) node at a path. */
    sourceNodeAt(nodePath: ReadonlyArray<number>): PxNode | undefined {
        return nodeAtPath(this.source, nodePath);
    }

    /** The sites that read any of the names. */
    sitesReading(names: ReadonlySet<string>): Array<PxBindingSite> {
        return this.sites.filter(site => site.binding?.names.some(name => names.has(name)));
    }

    // ── the player's sources ─────────────────────────────────────────────────────────────────────

    /** The player's live value of a predefined variable (the pointer moved, the playback advanced). */
    setPredefined(name: string, value: PxVariableValue): void {
        if (deepEquals(this.live.get(name), value)) return;
        this.mutate([name], () => this.live.set(name, value));
    }

    // ── the platform's frame ─────────────────────────────────────────────────────────────────────

    /** The platform asks to be told when there is something to draw; returns the detach. Pending changes ask at once. */
    attach(requestFlush: () => void): () => void {
        this.requestFlush = requestFlush;
        if (this.pendingNames.size || this.pendingStructural) requestFlush();
        return () => { if (this.requestFlush === requestFlush) this.requestFlush = undefined; };
    }

    /** What changed since the last call — the platform's frame takes it and draws. */
    takeChanges(): PxVariableChanges {
        const changes: PxVariableChanges = { names: new Set(this.pendingNames), structural: this.pendingStructural };
        this.pendingNames.clear();
        this.pendingStructural = false;
        return changes;
    }

    // ── internals ────────────────────────────────────────────────────────────────────────────────

    private isKnown(name: string): boolean {
        return this.definitions.has(name) || predefinedVariableOf(name) !== undefined;
    }

    private typeOf(name: string): PxVariableType | undefined {
        return this.definitions.get(name)?.type ?? predefinedVariableOf(name)?.type;
    }

    /** The chosen variant's value, else the declared default. */
    private fileValueOf(name: string, definition: PxVariableDefinition): unknown {
        const fromVariant = this.variant !== null ? this.variants.get(this.variant)?.get(name) : undefined;
        if (definition.type !== PxVariableType.enum) return fromVariant !== undefined ? fromVariant : definition.defaultValue;
        // an enum holds one of its values, whatever the file says (1.57): the variant's, else the default, else its first
        const isOwn = (value: unknown): boolean => variableDefaultFits({ ...definition, defaultValue: value });
        if (fromVariant !== undefined && isOwn(fromVariant)) return fromVariant;
        return isOwn(definition.defaultValue) ? definition.defaultValue : definition.values?.[0] ?? definition.defaultValue;
    }

    /** Whether the variable `name` takes `value`; when not, why is told: no such name, the wrong type, no value of the enum's. */
    private isTaken(name: string, value: PxVariableValue): boolean {
        const type = this.typeOf(name);
        if (type === undefined) { this.diag?.warn(PxDiagnosticKind.usage, PxDiagnosticCode.variableUnknown, name); return false; }
        if (!variableValueFits(type, value)) { this.diag?.warn(PxDiagnosticKind.usage, PxDiagnosticCode.variableTypeMismatch, name, type, value); return false; }
        const definition = this.definitions.get(name);
        if (!definition || variableTakes(definition, value)) return true;
        this.diag?.warn(PxDiagnosticKind.usage, PxDiagnosticCode.variableValueUnknown, name, value, (definition.values ?? []).join(', '));
        return false;
    }

    private applyHostValue(name: string, value: PxVariableValue): void {
        if (this.isTaken(name, value)) this.host.set(name, value);
    }

    private applyVariant(name: string | null): void {
        if (name !== null && !this.variants.has(name)) {
            this.diag?.warn(PxDiagnosticKind.usage, PxDiagnosticCode.variantUnknown, name);
            return;
        }
        this.variant = name;
    }

    /** Runs a change and marks what it changed: the names given, the declared variables that follow them as their
     *  `defaultSource`, and whether an animated default switched (structure). */
    private mutate(names: ReadonlyArray<string>, change: () => void): void {
        const affected = new Set(names);
        for (const [name, definition] of this.definitions) {
            if (definition.defaultSource !== undefined && affected.has(definition.defaultSource)) affected.add(name);
        }
        const before = new Map<string, { value: PxVariableValue | undefined; animated: boolean }>();
        for (const name of affected) before.set(name, { value: this.valueOf(name), animated: this.animatedValueOf(name) !== undefined });
        change();
        let changed = false;
        for (const name of affected) {
            const was = before.get(name);
            const animated = this.animatedValueOf(name) !== undefined;
            if (was?.animated !== animated) { this.pendingStructural = true; changed = true; }
            if (!deepEquals(was?.value, this.valueOf(name))) { this.pendingNames.add(name); changed = true; }
        }
        if (changed) this.requestFlush?.();
    }

    private setupCss(cssVariables: PxVariablesOptions['cssVariables']): void {
        if (!cssVariables) return;
        const entries = cssVariables === true ? new Map([[CSS_PATTERN_KEY, CSS_NAME_SLOT]]) : new Map(Object.entries(cssVariables));
        const pattern = entries.get(CSS_PATTERN_KEY);
        for (const name of this.definitions.keys()) {
            const named = entries.get(name);
            const property = named !== undefined ? named : pattern !== undefined ? pattern.split(CSS_NAME_SLOT).join(name) : undefined;
            if (property !== undefined && property !== '') this.cssProperties.set(name, '--' + property.replace(/^--/, ''));
        }
    }
}

/**
 * A component's `variables` prop → the runtime, declaratively — ONE rule for React, Vue and React Native: a changed
 * value is set (in one `setVariables`), a name that left the prop goes back to what the file says (`reset`). The
 * compare is per name, so a parent re-rendering with the same values costs nothing.
 * @public @advanced
 */
export function applyVariablesProp(
    api: PxVariablesApi,
    prev: Readonly<Record<string, PxVariableValue>> | undefined,
    next: Readonly<Record<string, PxVariableValue>> | undefined,
): void {
    const before = prev ?? {};
    const after = next ?? {};
    const changed: Record<string, PxVariableValue> = {};
    let any = false;
    for (const [name, value] of Object.entries(after)) {
        const had = Object.prototype.hasOwnProperty.call(before, name) ? before[name] : undefined;
        if (!deepEquals(had, value)) { changed[name] = value; any = true; }
    }
    if (any) api.setVariables(changed);
    for (const name of Object.keys(before)) {
        if (!Object.prototype.hasOwnProperty.call(after, name)) api.reset(name);
    }
}
