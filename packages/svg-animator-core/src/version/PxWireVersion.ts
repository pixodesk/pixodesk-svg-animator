// @px-area version
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// ============================================================================
// WIRE FORMAT VERSION + THE PLAYER'S CONVERSIONS — `svgRoot.animator.version`, `"a.b[.c]"`.
//
//   a.b   THE PLAYER SCHEMA. A reader at `a.b` reads any file at `a.[b' <= b]`, converting
//         it forward through the steps below. `a` is a generation nothing bridges.
//   c     the EDITOR's extension, covering `meta.*` only. The player neither reads nor
//         compares it, and no step here may touch `meta.*`.
//
// WHY THIS LIVES IN THE LIBRARY, not the editor: the player ships standalone. A viewer opening
// a file has no editor to repair it first, so the code that understands the version and moves a
// document forward has to travel with the player. The editor then EXTENDS this — its own fixer
// runs `convertWireDocument` first and only afterwards touches `meta.*`:
//
//     editorFixer(json) { json = convertWireDocument(json).doc;  /* then meta.* steps */ }
//
// THE VERSION IS A DIAGNOSTIC, NOT A GATE. A gap on its own means nothing and must never warn:
// a bump says the SCHEMA gained something, not that THIS document uses it. A 1.5 file using no
// post-1.1 feature plays correctly and silently in a 1.1 player. The number is consulted in
// exactly two situations — a conversion needs it, or unknown content was actually met, where it
// turns "something is wrong" into "written for 1.5, this player reads 1.1; update the player".
//
// ABSENT means UNKNOWN, never "the oldest": nothing is assumed and nothing is migrated on a guess.
// ============================================================================

import { PX_WIRE_SCHEMA_VERSION } from './PxSchemaVersion';
import { isPxDocument, maxKeyframeTimeOf, PX_DEFAULT_DURATION_MS, isFlowAction, PxStepEvent, PxVariableAction } from '../format/PxAnimatorConstants';
// The 1.27 step's `down` evaluates bindings with the grammar itself — a module with no imports, so no cycle.
import { bindingUsesFunctions, isBindingText, PX_FORMULA_MARK, PxVariableBinding } from '../variables/PxFormula';
import { PxSchemaChangeCode, schemaChangeRef } from './PxSchemaChangeCode';

/** The wire key, under the animator config block. @public @advanced */
export const PX_WIRE_VERSION_KEY = 'version';

const ANIMATOR_KEY = 'animator';
const META_KEY = 'meta';

/** Parsed form. Compare these, NEVER the strings: `"1.10" < "1.9"` lexically. @public @advanced */
export interface PxWireVersion {
    /** Generation. A change no conversion can bridge. */
    readonly a: number;
    /** Player schema revision within the generation. */
    readonly b: number;
    /** Editor extension revision, scoped to `(a,b)`. The player ignores it. */
    readonly c: number;
}

/** How a file's version relates to a reader's. @public @advanced */
export enum PxWireVersionRelation {
    /** No stamp — unknown provenance. Assume nothing, migrate nothing. */
    unstamped = 'unstamped',
    same = 'same',
    /** The file predates this reader. Any conversion its content needs may be applied. */
    older = 'older',
    /** The file is from a later build. Only meaningful once unknown content is actually met. */
    newer = 'newer',
    /** A different generation — no conversion path exists in either direction. */
    otherGeneration = 'otherGeneration',
}

const VERSION_RE = /^(\d+)\.(\d+)(?:\.(\d+))?$/;

/** `"1.2.3"` → `{a:1,b:2,c:3}`; a missing `c` is baseline 0. `undefined` when unparseable —
 *  treated exactly like an absent stamp, never as an error. * @public @advanced
 */
export function parseWireVersion(raw: unknown): PxWireVersion | undefined {
    if (typeof raw !== 'string') return undefined;
    const m = VERSION_RE.exec(raw.trim());
    if (!m) return undefined;
    return { a: Number(m[1]), b: Number(m[2]), c: m[3] === undefined ? 0 : Number(m[3]) };
}

/** @public @advanced */
export function formatWireVersion(v: PxWireVersion): string {
    return v.a + '.' + v.b + '.' + v.c;
}

/** The version this PLAYER implements, parsed. `c` is 0: the player has no editor extension. @public @advanced */
export const PX_WIRE_VERSION: PxWireVersion =
    parseWireVersion(PX_WIRE_SCHEMA_VERSION) ?? { a: 1, b: 1, c: 0 };

/** The animator config block, at either of its two wire addresses: lifted to the top level in
 *  the lightweight JSON, carried under `meta` in a pre-rendered SVG. */
function getAnimatorBlock(doc: unknown): { [key: string]: unknown } | undefined {
    if (!doc || typeof doc !== 'object') return undefined;
    const atRoot = readObjectProp(doc, ANIMATOR_KEY);
    if (atRoot) return atRoot;
    const meta = readObjectProp(doc, META_KEY);
    return meta ? readObjectProp(meta, ANIMATOR_KEY) : undefined;
}

function readObjectProp(obj: object, key: string): { [key: string]: unknown } | undefined {
    const value = (obj as { [k: string]: unknown })[key];
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as { [key: string]: unknown }
        : undefined;
}

/** The version stamped on a document, or `undefined` when it carries none. @public @advanced */
export function readWireVersion(doc: unknown): PxWireVersion | undefined {
    const animator = getAnimatorBlock(doc);
    return animator ? parseWireVersion(animator[PX_WIRE_VERSION_KEY]) : undefined;
}

/**
 * How `file` relates to `mine`. `readerReadsEditorPart` separates the two readers: the EDITOR
 * compares all three parts, the PLAYER compares only `a.b` and is blind to `c`.
 * @public @advanced
 */
export function compareWireVersion(
    file: PxWireVersion | undefined, mine: PxWireVersion, readerReadsEditorPart: boolean,
): PxWireVersionRelation {
    if (!file) return PxWireVersionRelation.unstamped;
    if (file.a !== mine.a) return PxWireVersionRelation.otherGeneration;
    if (file.b !== mine.b) return file.b > mine.b ? PxWireVersionRelation.newer : PxWireVersionRelation.older;
    if (!readerReadsEditorPart || file.c === mine.c) return PxWireVersionRelation.same;
    return file.c > mine.c ? PxWireVersionRelation.newer : PxWireVersionRelation.older;
}

/**
 * What to TELL the user about a version gap — and only ever alongside unknown content actually
 * met. `undefined` means the version explains nothing, so nothing is said.
 *
 * Every gap has one of exactly two remedies: upgrade the file, or upgrade the reader. Neither is
 * a refusal — the reader has already dropped what it could not understand and the rest renders,
 * so the worst case is a document missing a feature plus a sentence saying how to close the gap.
 * @public @advanced
 */
export function wireVersionAdvice(
    relation: PxWireVersionRelation, file: PxWireVersion | undefined, mine: PxWireVersion, isPlayer: boolean,
): string | undefined {
    if (!file) return undefined;
    const target = isPlayer ? 'player' : 'editor';
    const gap = 'written for schema ' + formatWireVersion(file)
        + ', this ' + target + ' reads ' + formatWireVersion(mine);
    switch (relation) {
        case PxWireVersionRelation.newer:
            return 'This file is ' + gap + '. Update the ' + target + ' to open it fully.';
        case PxWireVersionRelation.older:
            // The unknown part is a spelling the format has since dropped, so the FILE is what
            // moves. Re-saving from this build rewrites it in the current spelling.
            return 'This file is ' + gap + '. Saving it from this ' + target
                + ' rewrites it in the current format.';
        case PxWireVersionRelation.otherGeneration:
            // No conversion path exists in either direction — so both remedies are named and the
            // user picks. Still not a refusal: what could be read has been.
            return 'This file is ' + gap + ' \u2014 a different format generation, which no conversion bridges.'
                + ' Open it in a ' + target
                + ' of that generation, or accept this document without the parts named above.';
        default:
            // `same` and `unstamped`: the version accounts for nothing here.
            return undefined;
    }
}


// ═══════════════════════════════════════════════════════════
// THE STEP TABLE
// ═══════════════════════════════════════════════════════════

/** What a step DOES to documents — and therefore whether it needs conversion code. @public @advanced */
export enum PxWireStepKind {
    /**
     * Only OPTIONAL fields were added. An older reader ignores them; a newer reader finds them
     * absent and defaults. Nothing to convert either way — but it must still be DECLARED, so
     * that "no converter" is a decision on the record rather than an omission.
     */
    additive = 'additive',
    /** A shape or spelling changed. `up` is then mandatory; `down` where it is possible at all. */
    converted = 'converted',
}

/** One `b` step of the player schema. @public @advanced */
export interface PxWireVersionStep {
    /** The version this step converts FROM, e.g. `'1.1'`. */
    readonly from: string;
    /** …and TO. Must be the `from` of the next step, so the table is one unbroken chain. */
    readonly to: string;
    /** Why the format moved — a permanent number; the words are on docs/schema-changes.md ({@link schemaChangeRef}). */
    readonly code: PxSchemaChangeCode;
    readonly kind: PxWireStepKind;
    /**
     * Older → newer, MUTATING the document in place. Required for {@link PxWireStepKind.converted}.
     * It may not touch `meta.*`: that subtree is the editor's, and its steps are the `c` part.
     */
    readonly up?: (doc: Record<string, unknown>) => void;
    /** Newer → older. Absent means the step is one-way and down-conversion refuses. */
    readonly down?: (doc: Record<string, unknown>) => void;
}

/** Where the chain starts: the first RELEASED player schema. Everything older is pre-release. @public @advanced */
export const PX_WIRE_BASELINE_VERSION = '1.1';

/**
 * Every `b` step from {@link PX_WIRE_BASELINE_VERSION} to {@link PX_WIRE_SCHEMA_VERSION}.
 *
 * One step so far: the 1.2 trigger block. The guard spec keys off this table — bump
 * `PX_WIRE_SCHEMA_VERSION` without adding the matching step and the suite fails naming the gap.
 * That is the whole point: the last three renames shipped because nothing forced anyone to say
 * they had happened.
 * @public @advanced
 */
export const PX_WIRE_STEPS: ReadonlyArray<PxWireVersionStep> = [
    {
        from: '1.1',
        to: '1.2',
        code: PxSchemaChangeCode.triggerTwoAxes,
        kind: PxWireStepKind.converted,
        up: upTriggerTwoAxes,
        // No `down`: 1.2 can express combinations 1.1 could not ("start on click AND pause when
        // scrolled away"), so the mapping is not invertible.
    },
    {
        from: '1.2',
        to: '1.3',
        code: PxSchemaChangeCode.timelineContentWindow,
        kind: PxWireStepKind.converted,
        up: upDurationToWindow,
        // No `down`: 1.3 can express fragments and remaps 1.2 could not.
    },
    {
        from: '1.3',
        to: '1.4',
        code: PxSchemaChangeCode.finishLeavesTrigger,
        kind: PxWireStepKind.converted,
        up: upFinishToTimeline,
        down: downFinishToTrigger,
    },
    {
        from: '1.4',
        to: '1.5',
        code: PxSchemaChangeCode.debugGlobalNameRemoved,
        kind: PxWireStepKind.converted,
        up: upDropDebugGlobalName,
        // nothing to restore: every 1.5 document is a valid 1.4 one (the key was optional)
        down: () => {},
    },
    {
        from: '1.5',
        to: '1.6',
        code: PxSchemaChangeCode.compiledAnimations,
        kind: PxWireStepKind.converted,
        // a 1.5 document has no compiled entries: nothing to convert
        up: () => {},
        // No `down`: 1.6 can express compiled animation 1.5 could not — an older player reads a
        // compiled entry as an authored one and plays it wrong.
    },
    {
        from: '1.6',
        to: '1.7',
        code: PxSchemaChangeCode.triggerEventWords,
        kind: PxWireStepKind.converted,
        up: upTriggerWords,
        // an exact rename: every 1.7 trigger has a 1.6 spelling
        down: downTriggerWords,
    },
    {
        from: '1.7',
        to: '1.8',
        code: PxSchemaChangeCode.camelCaseValues,
        kind: PxWireStepKind.converted,
        up: upCamelCaseValues,
        // an exact rename: every 1.8 value has a 1.7 spelling
        down: downCamelCaseValues,
    },
    {
        from: '1.8',
        to: '1.9',
        code: PxSchemaChangeCode.triggerEventLists,
        kind: PxWireStepKind.converted,
        up: upPlaybackKeys,
        // No `down`: 1.9 can say what 1.8 could not (a click that restarts, a stop that rewinds, …).
    },
    {
        from: '1.9',
        to: '1.10',
        code: PxSchemaChangeCode.triggersAndActions,
        kind: PxWireStepKind.converted,
        up: upTriggersAndActions,
        // No `down`: 1.10 can say what 1.9 could not (`togglePlay`).
    },
    {
        from: '1.10',
        to: '1.11',
        code: PxSchemaChangeCode.actionTriggersName,
        kind: PxWireStepKind.converted,
        up: upActionTriggersAndDo,
        // No `down`: the shorthand and the names are 1.11's; 1.10 readers do not know them.
    },
    {
        from: '1.11',
        to: '1.12',
        code: PxSchemaChangeCode.togglePlayRemoved,
        kind: PxWireStepKind.converted,
        up: upTogglePlay,
        // No `down`: the two lists are 1.11 spelling already; the shortcut is not recovered.
    },
    {
        from: '1.12',
        to: '1.13',
        code: PxSchemaChangeCode.outOfViewAction,
        kind: PxWireStepKind.converted,
        up: upOutOfView,
        down: downOutOfView,   // exactly invertible: a key rename
    },
    {
        from: '1.13',
        to: '1.14',
        code: PxSchemaChangeCode.actionBehavior,
        kind: PxWireStepKind.converted,
        up: (doc) => renameActionField(doc, 'do', 'behavior'),
        down: (doc) => renameActionField(doc, 'behavior', 'do'),   // exactly invertible: a key rename
    },
    {
        from: '1.14',
        to: '1.15',
        code: PxSchemaChangeCode.showWhenStopped,
        kind: PxWireStepKind.converted,
        up: (doc) => renameTimelineKey(doc, 'beforeStart', 'showWhenStopped'),
        down: (doc) => renameTimelineKey(doc, 'showWhenStopped', 'beforeStart'),   // exactly invertible: a key rename
    },
    {
        from: '1.15',
        to: '1.16',
        code: PxSchemaChangeCode.playSpeed,
        kind: PxWireStepKind.converted,
        up: upPlaySpeed,
        down: downPlaySpeed,   // exactly invertible once `outTime` is written
    },
    {
        from: '1.16',
        to: '1.17',
        code: PxSchemaChangeCode.noImplicitAutoplay,
        kind: PxWireStepKind.converted,
        up: upExplicitLoad,
        down: downExplicitLoad,   // the block 1.17 wrote is what 1.16 read into an absent one
    },
    {
        from: '1.17',
        to: '1.18',
        code: PxSchemaChangeCode.jumpToEnd,
        kind: PxWireStepKind.converted,
        up: (doc) => renameActionValue(doc, 'start', 'jumpToFinished', 'jumpToEnd'),
        down: (doc) => renameActionValue(doc, 'start', 'jumpToEnd', 'jumpToFinished'),   // exactly invertible: a value rename
    },
    {
        from: '1.18',
        to: '1.19',
        code: PxSchemaChangeCode.whenIdle,
        kind: PxWireStepKind.converted,
        up: (doc) => renameTimelineKey(doc, 'showWhenStopped', 'whenIdle'),
        down: (doc) => renameTimelineKey(doc, 'whenIdle', 'showWhenStopped'),   // exactly invertible: a key rename
    },
    {
        from: '1.19',
        to: '1.20',
        code: PxSchemaChangeCode.cloneOmit,
        kind: PxWireStepKind.converted,
        up: (doc) => forEachRawNode(doc, node => renameEffectKey(node, 'clone', 'without', 'omit')),
        down: (doc) => forEachRawNode(doc, node => renameEffectKey(node, 'clone', 'omit', 'without')),   // exactly invertible: a key rename
    },
    {
        from: '1.20',
        to: '1.21',
        code: PxSchemaChangeCode.cloneRetimeWindow,
        kind: PxWireStepKind.converted,
        up: (doc) => forEachRawNode(doc, upRetimeWindow),
        down: (doc) => forEachRawNode(doc, downRetimeWindow),   // exactly invertible for a complete window
    },
    {
        from: '1.21',
        to: '1.22',
        code: PxSchemaChangeCode.playbackSpeed,
        kind: PxWireStepKind.converted,
        up: (doc) => renameTimelineKey(doc, 'playSpeed', 'playbackSpeed'),
        down: (doc) => renameTimelineKey(doc, 'playbackSpeed', 'playSpeed'),   // exactly invertible: a key rename
    },
    {
        from: '1.22',
        to: '1.23',
        code: PxSchemaChangeCode.moveWords,
        kind: PxWireStepKind.converted,
        up: upActionWords,
        // exact for every 1.22 spelling; the two new stop words have none, and an older reader takes them as its default
        down: downActionWords,
    },
    {
        from: '1.23',
        to: '1.24',
        code: PxSchemaChangeCode.runModel,
        kind: PxWireStepKind.converted,
        up: upRunWords,
        down: downRunWords,   // exactly invertible: key renames, and `atEnd` back to `actions.finish`
    },
    {
        from: '1.24',
        to: '1.25',
        code: PxSchemaChangeCode.playbackNoun,
        kind: PxWireStepKind.converted,
        up: upPlaybackWords,
        down: downPlaybackWords,   // exactly invertible: key renames
    },
    {
        from: '1.25',
        to: '1.26',
        code: PxSchemaChangeCode.stateAndMoveWords,
        kind: PxWireStepKind.converted,
        up: upStateAndMoveWords,
        // no `down`: 1.25 cannot say `playback.play`, `animateToEndAndBack`, or a start that always restarts
    },
    {
        from: '1.26',
        to: '1.27',
        code: PxSchemaChangeCode.variables,
        kind: PxWireStepKind.additive,
        // exact for the picture with the defaults: every binding becomes its value, the two blocks go
        down: downVariables,
    },
    {
        from: '1.27',
        to: '1.28',
        code: PxSchemaChangeCode.scrollAndTimelines,
        kind: PxWireStepKind.converted,
        up: (doc) => { upScrollTimeline(doc); upTimelineAndElementWords(doc); upTimelinesStatesAndActions(doc); upFlowWords(doc); },
        // no `down`: 1.27 cannot say an exact place on a line other than the screen's top or bottom
    },
    {
        from: '1.28',
        to: '1.29',
        code: PxSchemaChangeCode.actionsList,
        kind: PxWireStepKind.converted,
        up: (doc) => { upActionsList(doc); },
        down: (doc) => { downActionsList(doc); },
    },
    {
        from: '1.29',
        to: '1.30',
        code: PxSchemaChangeCode.flowEnds,
        kind: PxWireStepKind.converted,
        up: (doc) => { renameFlowSteppingActions(doc, FLOW_ENDS_RENAMES); },
        down: (doc) => { downFlowEnds(doc); },
    },
    {
        from: '1.30',
        to: '1.31',
        code: PxSchemaChangeCode.showIn,
        kind: PxWireStepKind.additive,
        down: (doc) => { downShowIn(doc); },
    },
    {
        from: '1.31',
        to: '1.32',
        code: PxSchemaChangeCode.showOneOf,
        kind: PxWireStepKind.additive,
        down: (doc) => { downEffect(doc, 'showOneOf', 'a group shows one of its children'); },
    },
    {
        from: '1.32',
        to: '1.33',
        code: PxSchemaChangeCode.actionsAndFlowsShape,
        kind: PxWireStepKind.converted,
        up: (doc) => { upActionsAndFlowsShape(doc); },
        // No `down`: 1.33 says what 1.32 could not — several triggers on one entry, a condition, a step's own delay and
        // way of stopping, a timeline's way of being left, a formula that compares.
    },
    {
        from: '1.33',
        to: '1.34',
        code: PxSchemaChangeCode.flowStepTransitions,
        kind: PxWireStepKind.converted,
        up: (doc) => { upStepSegments(doc); },
        // No `down`: 1.34 says what 1.33 could not — a step's in- and out-transition, how two steps hand over.
    },
    {
        from: '1.34',
        to: '1.35',
        code: PxSchemaChangeCode.timelineFirstFlows,
        kind: PxWireStepKind.converted,
        up: (doc) => { upTimelineFirstFlows(doc); },
        // No `down`: 1.35 says what 1.34 could not — one segment played by several steps, a flow taken out of what plays.
    },
    {
        from: '1.35',
        to: '1.36',
        code: PxSchemaChangeCode.timelineLeftOut,
        kind: PxWireStepKind.converted,
        up: (doc) => { upTimelineLeftOut(doc); },
        down: (doc) => { downTimelineLeftOut(doc); },   // a spelling: the left-out timeline is `default` again
    },
    {
        from: '1.36',
        to: '1.37',
        code: PxSchemaChangeCode.leavingAndStopping,
        kind: PxWireStepKind.converted,
        up: (doc) => { upLeavingAndStopping(doc); },
        // No `down`: 1.37 says what 1.36 could not — when a transition starts, a jump's blend.
    },
    {
        from: '1.37',
        to: '1.38',
        code: PxSchemaChangeCode.oneFromStep,
        kind: PxWireStepKind.converted,
        up: (doc) => { upOneFromStep(doc); },
        // No `down`: 1.37 has no single `when.flowStep`.
    },
    {
        from: '1.38',
        to: '1.39',
        code: PxSchemaChangeCode.localValue,
        kind: PxWireStepKind.additive,
        // the same picture: a local value is a track holding one keyframe
        down: (doc) => { downLocalValue(doc); },
    },
    {
        from: '1.39',
        to: '1.40',
        code: PxSchemaChangeCode.onlyTimeline,
        kind: PxWireStepKind.converted,
        up: (doc) => { upOnlyTimeline(doc); },
        down: (doc) => { downOnlyTimeline(doc); },   // a spelling: the one timeline's tracks and names again
    },
    {
        from: '1.40',
        to: '1.41',
        code: PxSchemaChangeCode.stepEasing,
        kind: PxWireStepKind.additive,
        // the same picture to a hair: a step is a hold keyframe and a jump
        down: (doc) => { downStepEasing(doc); },
    },
    {
        from: '1.41',
        to: '1.42',
        code: PxSchemaChangeCode.showOneChildKeyframes,
        kind: PxWireStepKind.additive,
        // a keyframed index becomes its first value — the sprite stands still
        down: (doc) => { downShowOneChildKeyframes(doc); },
    },
    {
        from: '1.42',
        to: '1.43',
        code: PxSchemaChangeCode.flowMoveWords,
        kind: PxWireStepKind.converted,
        up: (doc) => { upFlowMoveWords(doc); },
        // exact while every flow a `nextOrEntry` steps starts at its first step — refused otherwise
        down: (doc) => { downFlowMoveWords(doc); },
    },
    {
        from: '1.43',
        to: '1.44',
        code: PxSchemaChangeCode.showOneChildPosition,
        kind: PxWireStepKind.converted,
        up: (doc) => { flipShowOneChildCount(doc, 'index', 'position'); },
        // the same count the other way; a binding with no options listed cannot be counted — refused
        down: (doc) => { flipShowOneChildCount(doc, 'position', 'index'); },
    },
    {
        from: '1.44',
        to: '1.45',
        code: PxSchemaChangeCode.formulaFunctions,
        kind: PxWireStepKind.additive,
        // every formula of 1.44 reads the same; one that calls a function or reads `pi` cannot be said — refused
        down: (doc) => { refuseFormulaFunctions(doc); },
    },
    {
        from: '1.45',
        to: '1.46',
        code: PxSchemaChangeCode.segmentSettingsAndPoints,
        kind: PxWireStepKind.converted,
        // the five keys a segment loses and a trigger's two pointer fields are left in place: read as unknown keys, with a
        // warning naming each (as 1.37 did)
        up: () => { /* nothing to move */ },
        // a 1.46 segment says nothing 1.45 could not; a point held the same frame (its at-end entries were read then)
        down: () => { /* nothing to move */ },
    },
    {
        from: '1.46',
        to: '1.47',
        code: PxSchemaChangeCode.playByDefaultAndStories,
        kind: PxWireStepKind.converted,
        // `parked` goes (nothing was published with it); a 1.46 file with several flows now plays its first — our own files
        // got a story by a one-off script
        up: (doc) => { dropParked(doc); },
        // the one choice said with 1.46's rule: what the choice does not play is parked
        down: (doc) => { parkWhatIsNotChosen(doc); },
    },
    {
        from: '1.47',
        to: '1.48',
        code: PxSchemaChangeCode.formulaEqualsSign,
        kind: PxWireStepKind.converted,
        // the spelling of a formula changed; nothing was published with the old one, so nothing converts (owner, 2026-12-18)
        up: () => { /* no conversion */ },
        down: () => { /* no conversion */ },
    },
    {
        from: '1.48',
        to: '1.49',
        code: PxSchemaChangeCode.variableSetAction,
        kind: PxWireStepKind.additive,
        // every 1.48 file reads the same; an entry that sets a variable cannot be said in 1.48 — refused
        down: (doc) => { refuseVariableSets(doc); },
    },
    {
        from: '1.49',
        to: '1.50',
        code: PxSchemaChangeCode.stepMoments,
        kind: PxWireStepKind.additive,
        // every 1.49 file reads the same; a step's start, or a step's end on an action 1.49 did not let take it — refused
        down: (doc) => { refuseStepMoments(doc); },
    },
    {
        from: '1.50',
        to: '1.51',
        code: PxSchemaChangeCode.keyframeFormulas,
        kind: PxWireStepKind.additive,
        // every 1.50 file reads the same; a keyframe's formula becomes its value with the defaults — exact for the default palette
        down: downKeyframeFormulas,
    },
    {
        from: '1.51',
        to: '1.52',
        code: PxSchemaChangeCode.pageAndScrollRepeat,
        kind: PxWireStepKind.additive,
        // every 1.51 file reads the same; `tellPage` dropped, a timeline's formula written as its value; a distance, endless
        // passes and `player.place` refused
        down: downPageAndScrollRepeat,
    },
    {
        from: '1.52',
        to: '1.53',
        code: PxSchemaChangeCode.timelineCurrentTime,
        kind: PxWireStepKind.additive,
        // every 1.52 file reads the same; a time timeline's `currentTime` cannot be said in 1.52 — refused; `smoothing` alone dropped
        down: downTimelineCurrentTime,
    },
    {
        from: '1.53',
        to: '1.54',
        code: PxSchemaChangeCode.flowStreams,
        // no `down`: 1.53 has no word for a stream's own delay, gate and rest pose
        kind: PxWireStepKind.converted,
        up: upFlowStreams,
    },
    {
        from: '1.54',
        to: '1.55',
        code: PxSchemaChangeCode.waysOutOfEntry,
        kind: PxWireStepKind.additive,
        // every 1.54 file reads the same; a way out of Entry cannot be said in 1.54 — refused
        down: (doc) => { refuseWaysOutOfEntry(doc); },
    },
    {
        from: '1.55',
        to: '1.56',
        code: PxSchemaChangeCode.stepPlaysFlow,
        kind: PxWireStepKind.additive,
        // every 1.55 file reads the same; a step that plays a flow cannot be said in 1.55 — refused
        down: (doc) => { refuseStepsThatPlayAFlow(doc); },
    },
    {
        from: '1.56',
        to: '1.57',
        code: PxSchemaChangeCode.enumVariables,
        kind: PxWireStepKind.additive,
        // every 1.56 file reads the same; an enum is written as a string — it draws the same
        down: downEnumVariables,
    },
    {
        from: '1.57',
        to: '1.58',
        code: PxSchemaChangeCode.timelineStreams,
        kind: PxWireStepKind.additive,
        // every 1.57 file reads the same; a stream that is a timeline becomes a stream with one step on it — it plays the same
        down: downTimelineStreams,
    },
];

/** 1.57 ← 1.58: a stream that is a timeline is a stream with one step on it — both named after it, a name its flow has gets a number. */
function downTimelineStreams(doc: Record<string, unknown>): void {
    const animator = doc['animator'];
    const list = (v: unknown): Array<Record<string, unknown>> => Array.isArray(v) ? v.filter(isWireObject) : [];
    const freeName = (name: string, taken: ReadonlyArray<unknown>): string => {
        let free = name;
        for (let i = 2; taken.includes(free); i++) free = name + String(i);
        return free;
    };
    for (const flow of list(isWireObject(animator) ? animator['flows'] : undefined)) {
        const streams = list(flow['streams']);
        for (const stream of streams) {
            const timeline = stream['timeline'];
            if (typeof timeline !== 'string') continue;
            delete stream['timeline'];
            delete stream['initialStep'];
            stream['name'] = freeName(timeline || 'Stream1', streams.filter(s => s !== stream).map(s => s['name']));
            const taken = streams.filter(s => s !== stream).flatMap(s => list(s['steps'])).map(step => step['name']);
            stream['steps'] = [{ name: freeName(timeline || 'Timeline1', taken), ...(timeline ? { timeline } : {}) }];
        }
    }
}

/** 1.56 ← 1.57: an enum variable is a `string` with the same default; its `values` go. */
function downEnumVariables(doc: Record<string, unknown>): void {
    const animator = doc['animator'];
    const definitions = isWireObject(animator) ? animator['definitions'] : undefined;
    const variables = isWireObject(definitions) ? definitions['variables'] : undefined;
    if (!isWireObject(variables)) return;
    for (const definition of Object.values(variables)) {
        if (!isWireObject(definition) || definition['type'] !== 'enum') continue;
        definition['type'] = 'string';
        delete definition['values'];
    }
}

/** 1.54 ← 1.55: an entry that is a way out of a stream's Entry has no 1.54 word. */
function refuseWaysOutOfEntry(doc: Record<string, unknown>): void {
    const animator = doc['animator'];
    const actions = isWireObject(animator) ? animator['actions'] : undefined;
    if (!Array.isArray(actions)) return;
    for (const entry of actions) {
        const when = isWireObject(entry) ? entry['when'] : undefined;
        if (isWireObject(when) && when['entry'] !== undefined) throw new Error('an entry of `actions` leaves a stream\'s Entry — 1.54 has no when.entry');
    }
}

/** 1.55 ← 1.56: a step that plays a flow has no 1.55 word. */
function refuseStepsThatPlayAFlow(doc: Record<string, unknown>): void {
    const animator = doc['animator'];
    const list = (v: unknown): Array<Record<string, unknown>> => Array.isArray(v) ? v.filter(isWireObject) : [];
    const steps = list(isWireObject(animator) ? animator['flows'] : undefined).flatMap(flow => list(flow['streams'])).flatMap(stream => list(stream['steps']));
    if (steps.some(step => step['flow'] !== undefined)) throw new Error('a step plays a flow — 1.55 has no such step');
}

/** 1.53 → 1.54 (see the step's `code`) — what 1.54 has no word for is DROPPED, not converted (nothing was published with it): the
 *  stories, a `playByDefault` that is not a flow's name, a timeline's when-settings, the entries of the five `timeline.*` playback
 *  actions. A flow's steps become its one stream. @internal */
export function upFlowStreams(doc: Record<string, unknown>): void {
    const animator = doc['animator'];
    if (!isWireObject(animator)) return;
    delete animator['stories'];
    if (typeof animator['playByDefault'] !== 'string') delete animator['playByDefault'];
    const list = (v: unknown): Array<Record<string, unknown>> => Array.isArray(v) ? v.filter(isWireObject) : [];
    for (const timeline of list(animator['timelines'])) {
        for (const key of ['delay', 'whenIdle', 'whenStopped', 'whenOutOfView', 'inViewThreshold', 'inViewDebounce']) delete timeline[key];
    }
    for (const flow of list(animator['flows'])) {
        if (flow['steps'] === undefined && flow['initialStep'] === undefined) continue;
        flow['streams'] = [{ name: 'Stream1', ...(flow['initialStep'] !== undefined ? { initialStep: flow['initialStep'] } : {}), steps: flow['steps'] ?? [] }];
        delete flow['steps'];
        delete flow['initialStep'];
    }
    const gone = ['timeline.start', 'timeline.play', 'timeline.stop', 'timeline.pause', 'timeline.resume'];
    if (Array.isArray(animator['actions'])) animator['actions'] = animator['actions'].filter(entry => !(isWireObject(entry) && gone.some(name => name === entry['name'])));
}

/** 1.52 ← 1.53: a time timeline its `currentTime` moves is refused (1.52 plays it by the clock); a lone `smoothing` dropped. */
function downTimelineCurrentTime(doc: Record<string, unknown>): void {
    const animator = doc['animator'];
    const timelines = isWireObject(animator) ? animator['timelines'] : undefined;
    if (!Array.isArray(timelines)) return;
    for (const timeline of timelines) {
        if (!isWireObject(timeline) || timeline['type'] === 'scroll') continue;
        if (timeline['currentTime'] !== undefined) throw new Error('a time timeline\'s currentTime moves it — 1.52 has no currentTime');
        delete timeline['smoothing'];
    }
}

/** 1.51 ← 1.52: no last frame as a distance, no endless scroll passes, no `player.place`; `tellPage` dropped (the file draws
 *  the same, the page is not told); a clock timeline's `delay` / `playbackSpeed` formula written as its value with the defaults. */
function downPageAndScrollRepeat(doc: Record<string, unknown>): void {
    const animator = doc['animator'];
    if (!isWireObject(animator)) return;
    if (JSON.stringify(doc).includes('player.place')) throw new Error('a formula reads player.place — 1.51 has no such variable');
    const read = wireDefaultsReader(doc);
    const timelines = animator['timelines'];
    if (Array.isArray(timelines)) {
        for (const timeline of timelines) {
            if (!isWireObject(timeline)) continue;
            const last = timeline['lastFrameWhen'];
            if (isWireObject(last) && 'scrolledBy' in last) throw new Error('a scroll timeline\'s last frame is a distance — 1.51 has no scrolledBy');
            if (timeline['type'] === 'scroll' && timeline['iterations'] === 'infinite') throw new Error('a scroll timeline repeats without end — 1.51 has finite iterations only');
            const settings: Record<string, unknown> = {};
            for (const key of ['delay', 'playbackSpeed']) if (key in timeline) settings[key] = timeline[key];
            writeBindingsIn(settings, read, NO_KEYS_SKIPPED);
            for (const key of ['delay', 'playbackSpeed']) {
                if (!(key in timeline)) continue;
                if (settings[key] === undefined) delete timeline[key];
                else timeline[key] = settings[key];
            }
        }
    }
    const definitions = animator['definitions'];
    const variables = isWireObject(definitions) ? definitions['variables'] : undefined;
    if (isWireObject(variables)) for (const definition of Object.values(variables)) if (isWireObject(definition)) delete definition['tellPage'];
}

/** 1.50 ← 1.51: each keyframe's formula (`animate.<attribute>.keyframes[].value`, and on each `byTimeline` track) written as
 *  its value with the defaults. A formula with no value leaves the keyframe's value absent. */
function downKeyframeFormulas(doc: Record<string, unknown>): void {
    const read = wireDefaultsReader(doc);
    const writeIn = (keyframes: unknown): void => {
        if (Array.isArray(keyframes)) for (const kf of keyframes) if (isWireObject(kf)) writeBindingsIn(kf, read, NO_KEYS_SKIPPED);
    };
    const walkNode = (node: unknown): void => {
        if (!isWireObject(node)) return;
        const animate = node['animate'];
        if (isWireObject(animate)) {
            for (const entry of Object.values(animate)) {
                if (!isWireObject(entry)) continue;
                writeIn(entry['keyframes']);
                const tracks = entry['byTimeline'];
                if (Array.isArray(tracks)) for (const track of tracks) if (isWireObject(track)) writeIn(track['keyframes']);
            }
        }
        const children = node['children'];
        if (Array.isArray(children)) children.forEach(walkNode);
    };
    walkNode(doc);
}

/** 1.49 ← 1.50: no `flowStep.started`; a step's end only on a flow action or `variable.set` (1.49's rule). */
function refuseStepMoments(doc: Record<string, unknown>): void {
    const animator = doc['animator'];
    const actions = isWireObject(animator) ? animator['actions'] : undefined;
    if (!Array.isArray(actions)) return;
    for (const entry of actions) {
        if (!isWireObject(entry) || !Array.isArray(entry['triggers'])) continue;
        const name = entry['name'];
        const tookEnd = typeof name === 'string' && (isFlowAction(name) || name === PxVariableAction.set);
        for (const trigger of entry['triggers']) {
            const event = isWireObject(trigger) ? trigger['event'] : undefined;
            if (event === PxStepEvent.started) throw new Error('an entry is set off by a step\'s start — 1.49 has no flowStep.started');
            if (event === PxStepEvent.finished && !tookEnd) throw new Error('a ' + String(name) + ' entry is set off by a step\'s end — 1.49 allows it on flow actions and variable.set only');
        }
    }
}

/** 1.48 ← 1.49: no entry of `actions` may set a variable. */
function refuseVariableSets(doc: Record<string, unknown>): void {
    const animator = doc['animator'];
    const actions = isWireObject(animator) ? animator['actions'] : undefined;
    if (!Array.isArray(actions)) return;
    for (const entry of actions) if (isWireObject(entry) && entry['name'] === PxVariableAction.set) throw new Error('an entry sets a variable — 1.48 has no variable.set');
}

/** 1.46 → 1.47: every timeline's and flow's `parked` is dropped. */
function dropParked(doc: Record<string, unknown>): void {
    const animator = doc['animator'];
    if (!isWireObject(animator)) return;
    for (const key of ['timelines', 'flows']) {
        const list = animator[key];
        if (Array.isArray(list)) for (const item of list) if (isWireObject(item)) delete item['parked'];
    }
}

// ── what a file of 1.47 – 1.53 plays when the page says nothing — frozen here at 1.54, for the step below ──

/** The story `playByDefault` names (1.47) — `undefined` for a pointer of another kind. @internal */
function storyOfPlayByDefault(pick: unknown): string | undefined {
    return isWireObject(pick) && typeof pick.story === 'string' ? pick.story : undefined;
}

/** The flow `playByDefault` names (1.47) — `undefined` for a pointer of another kind. @internal */
function flowOfPlayByDefault(pick: unknown): string | undefined {
    return isWireObject(pick) && typeof pick.flow === 'string' ? pick.flow : undefined;
}

/** The timeline `playByDefault` names (1.47) — `''` (`''`) for the one with no name; `undefined` for a
 *  pointer of another kind. @internal */
function timelineOfPlayByDefault(pick: unknown): string | undefined {
    return isWireObject(pick) && typeof pick.timeline === 'string' ? pick.timeline : undefined;
}

/**
 * WHAT THE FILE PLAYS when the page says nothing (1.47) — the one rule, for the player and for an editor showing it:
 *
 * | the file | plays |
 * |---|---|
 * | `playByDefault` names a story, a flow or a timeline it has | that one — a chosen flow with no steps plays nothing |
 * | it names nothing the file has, or is not written | the first story with something in it — with none, the first flow that has steps — with none, the first timeline (1.53: the first a `currentTime` does not move) |
 *
 * `{ timeline: '' }` is the timeline with no name (also a file that writes no `timelines`: one clock timeline). @internal
 */
function playByDefaultOf(animator: unknown): { story: string } | { flow: string } | { timeline: string } {
    const a = isWireObject(animator) ? animator : {};
    const list = (v: unknown): Array<Record<string, unknown>> => Array.isArray(v) ? v.filter(isWireObject) : [];
    const named = (v: Record<string, unknown>): string | undefined => typeof v.name === 'string' && v.name !== '' ? v.name : undefined;
    const timelines = list(a.timelines);
    const flows = list(a.flows);
    const stories = list(a.stories);
    const hasTimeline = (name: string): boolean => name === ''
        ? timelines.length === 0 || timelines.some(t => named(t) === undefined) : timelines.some(t => named(t) === name);
    const hasFlow = (name: string): boolean => flows.some(f => named(f) === name);
    const flowPlays = (name: string): boolean => flows.some(f => named(f) === name && list(f.steps).length > 0);
    const storyPlays = (story: Record<string, unknown>): boolean =>
        (Array.isArray(story.flows) && story.flows.some(n => typeof n === 'string' && flowPlays(n)))
        || (Array.isArray(story.timelines) && story.timelines.some(n => typeof n === 'string' && n !== '' && hasTimeline(n)));

    // the file's own choice, when it names something the file has
    const pick = a.playByDefault;
    const story = storyOfPlayByDefault(pick), flow = flowOfPlayByDefault(pick), timeline = timelineOfPlayByDefault(pick);
    if (story !== undefined && stories.some(s => named(s) === story)) return { story };
    if (flow !== undefined && hasFlow(flow)) return { flow };
    if (timeline !== undefined && hasTimeline(timeline)) return { timeline };

    // the fall-back — what can play, in this order
    const firstStory = stories.find(s => named(s) !== undefined && storyPlays(s));
    if (firstStory) return { story: named(firstStory) ?? '' };
    const firstFlow = flows.find(f => named(f) !== undefined && list(f.steps).length > 0);
    if (firstFlow) return { flow: named(firstFlow) ?? '' };
    if (timelines.length === 0) return { timeline: '' };
    // a timeline its `currentTime` moves runs anyway (1.53) — the first one a clock moves, when there is one
    const clock = timelines.find(t => t.type === 'scroll' || t.currentTime === undefined) ?? timelines[0];
    return { timeline: named(clock) ?? '' };
}

/** 1.46 ← 1.47: what the file's choice plays (`playByDefaultOf`) said with `parked` — 1.46 plays its flows not parked, with
 *  none its timelines not parked; refused when a story plays flows and timelines together (1.46 cannot). */
function parkWhatIsNotChosen(doc: Record<string, unknown>): void {
    const animator = doc['animator'];
    if (!isWireObject(animator)) return;
    const list = (v: unknown): Array<Record<string, unknown>> => Array.isArray(v) ? v.filter(isWireObject) : [];
    const timelines = list(animator['timelines']), flows = list(animator['flows']);
    const pick = playByDefaultOf(animator);
    const story = list(animator['stories']).find(st => st['name'] === storyOfPlayByDefault(pick));
    const names = (v: unknown): Array<string> => Array.isArray(v) ? v.filter((n): n is string => typeof n === 'string') : [];
    const playingFlows = story ? names(story['flows']) : names([flowOfPlayByDefault(pick)]);
    const chosenTimeline = timelineOfPlayByDefault(pick);
    const playingTimelines = story ? names(story['timelines']) : chosenTimeline !== undefined ? [chosenTimeline] : [];
    const hasSteps = (f: Record<string, unknown>): boolean => list(f['steps']).length > 0;
    const flowsThatPlay = flows.filter(f => hasSteps(f) && playingFlows.includes(String(f['name'])));
    if (flowsThatPlay.length > 0 && playingTimelines.length > 0) throw new Error('a story plays flows and timelines together — 1.46 plays timelines only when no flow plays');
    for (const f of flows) if (!flowsThatPlay.includes(f)) f['parked'] = true;
    const timelineName = (t: Record<string, unknown>): string => typeof t['name'] === 'string' ? t['name'] : '';
    for (const t of timelines) if (flowsThatPlay.length > 0 || !playingTimelines.includes(timelineName(t))) t['parked'] = true;
    delete animator['playByDefault'];
    delete animator['stories'];
}

/** 1.44 ← 1.45 (see the step's `code`): refused when a binding outside `meta` calls a function or reads `pi`. */
function refuseFormulaFunctions(doc: Record<string, unknown>): void {
    const walk = (value: unknown): void => {
        if (typeof value === 'string') {
            if (isBindingText(value) && bindingUsesFunctions(value)) throw new Error('a formula uses a function or pi — 1.44 formulas have none: ' + value);
            return;
        }
        if (Array.isArray(value)) {
            for (const item of value) walk(item);
            return;
        }
        if (value && typeof value === 'object') {
            for (const [key, item] of Object.entries(value)) if (key !== META_KEY) walk(item);
        }
    };
    walk(doc);
}

/** The name of a file's ONLY timeline — none when it has several, none, or one with no name (1.40). */
function onlyTimelineName(doc: Record<string, unknown>): string | undefined {
    const timelines = getAnimatorBlock(doc)?.['timelines'];
    const list = Array.isArray(timelines) ? timelines.filter(isWireObject) : [];
    const name = list.length === 1 ? list[0]['name'] : undefined;
    return typeof name === 'string' && name !== '' ? name : undefined;
}

/** Every `animate` entry of a document — on the nodes, and in `definitions.animations`. */
function animateEntriesOf(doc: Record<string, unknown>): Array<Record<string, unknown>> {
    const out: Array<Record<string, unknown>> = [];
    const ofAnimate = (animate: unknown): void => {
        if (isWireObject(animate)) for (const entry of Object.values(animate)) if (isWireObject(entry)) out.push(entry);
    };
    const walk = (v: unknown): void => {
        if (Array.isArray(v)) { v.forEach(walk); return; }
        if (!isWireObject(v)) return;
        ofAnimate(v['animate']);
        walk(v['children']);
    };
    walk(doc['children']);
    const animations = getAnimatorBlock(doc)?.['definitions'];
    const defs = isWireObject(animations) ? animations['animations'] : undefined;
    if (isWireObject(defs)) for (const def of Object.values(defs)) ofAnimate(def);
    return out;
}

/** 1.39 → 1.40 (see the step's `code`) — frozen at the words of the two versions: a file whose only timeline has a name —
 *  its `byTimeline` tracks become the entry's plain `keyframes` (a local value: one keyframe at time 0), and the steps,
 *  pointers and actions naming it leave it out. @internal */
export function upOnlyTimeline(doc: Record<string, unknown>): void {
    const name = onlyTimelineName(doc);
    if (name === undefined) return;
    for (const entry of animateEntriesOf(doc)) {
        const tracks = entry['byTimeline'];
        if (!Array.isArray(tracks)) continue;
        const own = tracks.filter(isWireObject).find(t => t['timeline'] === name);
        if (own) {
            const keyframes = own['keyframes'];
            entry['keyframes'] = Array.isArray(keyframes) && keyframes.length ? keyframes : [{ time: 0, value: own['value'] }];
        }
        const rest = tracks.filter(t => !(isWireObject(t) && t['timeline'] === name));
        if (rest.length) entry['byTimeline'] = rest; else delete entry['byTimeline'];
    }
    for (const holder of timelineRefHolders(doc)) if (holder['timeline'] === name) delete holder['timeline'];
    const animator = getAnimatorBlock(doc);
    for (const action of Array.isArray(animator?.['actions']) ? animator['actions'].filter(isWireObject) : []) {
        const args = action['with'];
        if (isWireObject(args) && args['timeline'] === name) delete args['timeline'];
    }
}

/** 1.40 → 1.39: a file whose only timeline has a name — its plain `keyframes` become its track, and the steps and pointers
 *  that leave their timeline out name it (1.39 gave them to the timeline with no name). @internal */
export function downOnlyTimeline(doc: Record<string, unknown>): void {
    const name = onlyTimelineName(doc);
    if (name === undefined) return;
    for (const entry of animateEntriesOf(doc)) {
        const keyframes = entry['keyframes'];
        if (entry['kind'] !== undefined || !Array.isArray(keyframes) || !keyframes.length) continue;
        delete entry['keyframes'];
        const tracks = Array.isArray(entry['byTimeline']) ? entry['byTimeline'] : [];
        entry['byTimeline'] = [{ timeline: name, keyframes }, ...tracks];
    }
    for (const holder of timelineRefHolders(doc)) if (holder['timeline'] === undefined) holder['timeline'] = name;
}

/** 1.37 → 1.38 (see the step's `code`) — frozen at the words of the two versions: an entry's `when.flowSteps` (a list) becomes
 *  `when.flowStep` (one) — an entry naming several steps becomes one entry per step, in place; none — left out. @internal */
export function upOneFromStep(doc: Record<string, unknown>): void {
    const animator = getAnimatorBlock(doc);
    const actions = animator?.['actions'];
    if (!animator || !Array.isArray(actions)) return;
    animator['actions'] = actions.flatMap((entry: unknown): Array<unknown> => {
        if (!isWireObject(entry)) return [entry];
        const when = entry['when'];
        if (!isWireObject(when) || !('flowSteps' in when)) return [entry];
        const steps: Array<unknown> = Array.isArray(when['flowSteps']) ? when['flowSteps'] : [];
        delete when['flowSteps'];
        if (steps.length <= 1) {
            if (steps.length === 1) when['flowStep'] = steps[0];
            return [entry];
        }
        return steps.map(step => {
            const copy: unknown = JSON.parse(JSON.stringify(entry));
            if (isWireObject(copy) && isWireObject(copy['when'])) copy['when']['flowStep'] = step;
            return copy;
        });
    });
}

/** 1.36 → 1.37 (see the step's `code`) — frozen at the words of the two versions: an entry's `with.transition.overlap`
 *  becomes `duration`. The keys 1.37 removed are left in place (read as unknown keys — nothing was published). @internal */
export function upLeavingAndStopping(doc: Record<string, unknown>): void {
    const animator = getAnimatorBlock(doc);
    for (const entry of Array.isArray(animator?.['actions']) ? animator['actions'].filter(isWireObject) : []) {
        const args = entry['with'];
        if (!isWireObject(args)) continue;
        const tr = args['transition'];
        if (!isWireObject(tr) || !('overlap' in tr)) continue;
        if (tr['duration'] === undefined) tr['duration'] = tr['overlap'];
        delete tr['overlap'];
    }
}

/** 1.35's word for the timeline with no name — frozen here (1.36 has none). */
const ALIAS_1_35 = 'default';

/** A plain object of a document. */
const isWireObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The steps and the `timelineSegments` pointers of a document — what names a timeline the way a step does. */
function timelineRefHolders(doc: Record<string, unknown>): Array<Record<string, unknown>> {
    const isObj = isWireObject;
    const out: Array<Record<string, unknown>> = [];
    const animator = getAnimatorBlock(doc);
    for (const flow of Array.isArray(animator?.['flows']) ? animator['flows'].filter(isObj) : []) {
        for (const step of Array.isArray(flow['steps']) ? flow['steps'].filter(isObj) : []) out.push(step);
    }
    // `timelineSegments` lists — `effects.show.when` (and wherever 1.35 holds one), on any node
    const walk = (v: unknown): void => {
        if (Array.isArray(v)) { v.forEach(walk); return; }
        if (!isObj(v)) return;
        for (const [key, child] of Object.entries(v)) {
            if (key === 'timelineSegments' && Array.isArray(child)) out.push(...child.filter(isObj));
            else walk(child);
        }
    };
    walk(doc['children']);
    return out;
}

/** 1.43 ⇄ 1.44 (see the step's `code`) — frozen at the words of the two versions: a Show one child's `when[from]` becomes
 *  `when[to]`, counted from the other end of its `n` children (`n − value`; the default of `from` — `index` 0, `position` 1 —
 *  when absent). Up, a binding that lists no options cannot be counted: its index goes; down, it is refused. @internal */
export function flipShowOneChildCount(doc: Record<string, unknown>, from: 'index' | 'position', to: 'index' | 'position'): void {
    const absent = from === 'index' ? 0 : 1;
    const flipNumber = (v: number, n: number): number => n - Math.floor(v);
    // the formula spelled as the current files write it (1.48: `=` first, bare names); a text without `=` is no formula —
    // left as written, so the check reports it as text
    const flipText = (text: string, n: number): string => {
        if (!isBindingText(text)) return text;
        const body = text.slice(PX_FORMULA_MARK.length);
        const inner = PxVariableBinding.parse(text).binding?.isFormula ? '(' + body + ')' : body;
        return PX_FORMULA_MARK + n + ' - ' + inner;
    };
    const flipValue = (v: unknown, n: number): unknown => typeof v === 'number' ? flipNumber(v, n) : typeof v === 'string' ? flipText(v, n) : v;
    const flipKeyframes = (kfs: unknown, n: number): void => {
        for (const kf of Array.isArray(kfs) ? kfs.filter(isWireObject) : []) if ('value' in kf) kf['value'] = flipValue(kf['value'], n);
    };
    const flipWhen = (when: Record<string, unknown>, n: number): void => {
        const value = from in when ? when[from] : absent;
        delete when[from];
        if (isWireObject(value)) {
            if ('value' in value) value['value'] = flipValue(value['value'], n);
            flipKeyframes(value['keyframes'], n);
            for (const track of Array.isArray(value['byTimeline']) ? value['byTimeline'].filter(isWireObject) : []) {
                if ('value' in track) track['value'] = flipValue(track['value'], n);
                flipKeyframes(track['keyframes'], n);
            }
            when[to] = value;
        } else {
            when[to] = flipValue(value, n);
        }
    };
    const whenOf = (oneChild: Record<string, unknown>): Record<string, unknown> => {
        if (!isWireObject(oneChild['when'])) oneChild['when'] = {};
        const when = oneChild['when'];
        return isWireObject(when) ? when : {};
    };
    const walk = (v: unknown): void => {
        if (Array.isArray(v)) { v.forEach(walk); return; }
        if (!isWireObject(v)) return;
        const effects = v['effects'];
        const oneChild = isWireObject(effects) ? effects['showOneChild'] : undefined;
        const children = v['children'];
        if (isWireObject(oneChild) && Array.isArray(children) && children.length) flipWhen(whenOf(oneChild), children.length);
        walk(children);
    };
    walk(doc['children']);
    const bindings = getAnimatorBlock(doc)?.['bindings'];
    for (const binding of Array.isArray(bindings) ? bindings.filter(isWireObject) : []) {
        const oneChild = binding['showOneChild'];
        if (!isWireObject(oneChild)) continue;
        const options = oneChild['options'];
        if (Array.isArray(options) && options.length) { flipWhen(whenOf(oneChild), options.length); continue; }
        if (to === 'index' && isWireObject(oneChild['when']) && from in oneChild['when']) throw new Error('a Show one child with no options listed cannot be counted');
        if (isWireObject(oneChild['when'])) delete oneChild['when'][from];
    }
}

/** 1.42 → 1.43 (see the step's `code`) — frozen at the words of the two versions. */
const FLOW_MOVE_RENAMES_1_43: ReadonlyArray<readonly [string, string]> = [['flow.nextOrWrap', 'flow.nextOrEntry'], ['flow.previousOrWrap', 'flow.previousOrLast']];

/** Renames the `name` of every entry of `animator.actions` by `renames` (`[from, to]`). */
function renameActionEntries(doc: Record<string, unknown>, renames: ReadonlyArray<readonly [string, string]>): void {
    const entries = getAnimatorBlock(doc)?.['actions'];
    for (const entry of Array.isArray(entries) ? entries.filter(isWireObject) : []) {
        const rename = renames.find(([from]) => from === entry['name']);
        if (rename) entry['name'] = rename[1];
    }
}

/** 1.42 → 1.43: an entry named `flow.nextOrWrap` is `flow.nextOrEntry`, `flow.previousOrWrap` is `flow.previousOrLast`. @internal */
export function upFlowMoveWords(doc: Record<string, unknown>): void {
    renameActionEntries(doc, FLOW_MOVE_RENAMES_1_43);
}

/** 1.43 → 1.42: the names back — refused when a `flow.nextOrEntry` steps a flow whose `initialStep` is not its first step
 *  (1.42 went round to the first). @internal */
export function downFlowMoveWords(doc: Record<string, unknown>): void {
    const animator = getAnimatorBlock(doc);
    const flows = Array.isArray(animator?.['flows']) ? animator['flows'].filter(isWireObject) : [];
    const startsLater = (name: unknown): boolean => flows.some(f => {
        const steps = Array.isArray(f['steps']) ? f['steps'].filter(isWireObject) : [];
        return f['name'] === name && f['initialStep'] !== undefined && steps.length > 0 && steps[0]['name'] !== f['initialStep'];
    });
    for (const entry of Array.isArray(animator?.['actions']) ? animator['actions'].filter(isWireObject) : []) {
        const args = entry['with'];
        if (entry['name'] === 'flow.nextOrEntry' && startsLater(isWireObject(args) ? args['flow'] : undefined)) {
            throw new Error('a next goes to the Entry step of a flow that starts after its first step');
        }
    }
    renameActionEntries(doc, FLOW_MOVE_RENAMES_1_43.map(([from, to]) => [to, from] as const));
}

/** How far before the next keyframe a 1.41 step lands when written as a 1.40 hold (ms). */
const STEP_HOLD_GAP_1_40 = 0.001;

/** 1.41 → 1.40 (see the step's `code`) — frozen at the words of the two versions: a keyframe whose `easing` is
 *  `{ "type": "step" }` (or names a step entry of `definitions.easings`) loses it and gets a copy of its value a hair
 *  before the next keyframe; the step entries go. @internal */
export function downStepEasing(doc: Record<string, unknown>): void {
    const definitions = getAnimatorBlock(doc)?.['definitions'];
    const easings = isWireObject(definitions) ? definitions['easings'] : undefined;
    const isStep = (v: unknown): boolean => isWireObject(v) && v['type'] === 'step';
    const stepNames = new Set<string>();
    if (isWireObject(easings)) {
        for (const [name, easing] of Object.entries(easings)) if (isStep(easing)) stepNames.add(name);
        for (const name of stepNames) delete easings[name];
    }
    const isStepKeyframe = (kf: Record<string, unknown>): boolean => isStep(kf['easing']) || (typeof kf['easing'] === 'string' && stepNames.has(kf['easing']));
    const timeOf = (kf: Record<string, unknown>): number => typeof kf['time'] === 'number' ? kf['time'] : 0;
    const walk = (v: unknown): void => {
        if (Array.isArray(v)) { v.forEach(walk); return; }
        if (!isWireObject(v)) return;
        const keyframes = v['keyframes'];
        if (Array.isArray(keyframes) && keyframes.some(kf => isWireObject(kf) && isStepKeyframe(kf))) {
            const out: Array<unknown> = [];
            keyframes.forEach((kf, i) => {
                out.push(kf);
                if (!isWireObject(kf) || !isStepKeyframe(kf)) return;
                delete kf['easing'];
                const next: unknown = keyframes[i + 1];
                if (!isWireObject(next)) return;
                const gap = timeOf(next) - timeOf(kf);
                if (gap > 0) out.push({ time: timeOf(next) - Math.min(STEP_HOLD_GAP_1_40, gap / 2), value: kf['value'] });
            });
            v['keyframes'] = out;
        }
        for (const child of Object.values(v)) walk(child);
    };
    walk(doc);
}

/** 1.42 → 1.41 (see the step's `code`) — frozen at the words of the two versions: a keyframed
 *  `effects.showOneChild.when.index` becomes its first keyframe's value (left out when it has none). @internal */
export function downShowOneChildKeyframes(doc: Record<string, unknown>): void {
    const walk = (v: unknown): void => {
        if (Array.isArray(v)) { v.forEach(walk); return; }
        if (!isWireObject(v)) return;
        const effects = v['effects'];
        const oneChild = isWireObject(effects) ? effects['showOneChild'] : undefined;
        const when = isWireObject(oneChild) ? oneChild['when'] : undefined;
        const index = isWireObject(when) ? when['index'] : undefined;
        if (isWireObject(when) && isWireObject(index)) {
            const keyframes = index['keyframes'];
            const first: unknown = Array.isArray(keyframes) ? keyframes[0] : undefined;
            const value = isWireObject(first) ? first['value'] : index['value'];
            if (typeof value === 'number') when['index'] = value;
            else delete when['index'];
        }
        for (const child of Object.values(v)) walk(child);
    };
    walk(doc);
}

/** 1.39 → 1.38 (see the step's `code`) — frozen at the words of the two versions: a `byTimeline` entry's local `value`
 *  becomes one keyframe at time 0 (an entry with keyframes keeps them; the value goes). @internal */
export function downLocalValue(doc: Record<string, unknown>): void {
    const walk = (v: unknown): void => {
        if (Array.isArray(v)) { v.forEach(walk); return; }
        if (!isWireObject(v)) return;
        const tracks = v['byTimeline'];
        if (Array.isArray(tracks)) {
            for (const track of tracks.filter(isWireObject)) {
                if (!('value' in track)) continue;
                const value = track['value'];
                delete track['value'];
                const keyframes = track['keyframes'];
                if (!Array.isArray(keyframes) || !keyframes.length) track['keyframes'] = [{ time: 0, value }];
            }
        }
        for (const child of Object.values(v)) walk(child);
    };
    walk(doc);
}

/** Whether a 1.35 document has a timeline really called `default` (then the word is its name, not the alias). */
function hasTimelineNamedAlias(doc: Record<string, unknown>): boolean {
    const timelines = getAnimatorBlock(doc)?.['timelines'];
    return Array.isArray(timelines) && timelines.some(t => isWireObject(t) && t['name'] === ALIAS_1_35);
}

/** 1.35 → 1.36 (see the step's `code`) — frozen at the words of the two versions: `"timeline": "default"` (or `""`) is dropped
 *  from steps and `timelineSegments` pointers, and from actions' `with` when the file has one timeline; a timeline really
 *  called `default` keeps every reference to it. @internal */
export function upTimelineLeftOut(doc: Record<string, unknown>): void {
    if (hasTimelineNamedAlias(doc)) return;
    const isAlias = (v: unknown): boolean => v === ALIAS_1_35 || v === '';
    for (const holder of timelineRefHolders(doc)) if (isAlias(holder['timeline'])) delete holder['timeline'];
    const animator = getAnimatorBlock(doc);
    const timelines = animator?.['timelines'];
    // an action naming none is on EVERY timeline — the same as the one timeline only while there is one
    if (Array.isArray(timelines) && timelines.length > 1) return;
    for (const entry of Array.isArray(animator?.['actions']) ? animator['actions'].filter(isWireObject) : []) {
        const args = entry['with'];
        if (isWireObject(args) && isAlias(args['timeline'])) delete args['timeline'];
    }
}

/** 1.36 → 1.35: a step or a pointer that leaves its timeline out names `default` again (1.35 required the field). */
export function downTimelineLeftOut(doc: Record<string, unknown>): void {
    for (const holder of timelineRefHolders(doc)) if (holder['timeline'] === undefined) holder['timeline'] = ALIAS_1_35;
}

/** 1.34 → 1.35 (see the step's `code`) — frozen at the words of the two versions. Timelines and flows: `id` → `name`;
 *  each step's window becomes a segment of its timeline (named after the step; steps with the same window on one
 *  timeline share one), and its transition segments too (`<step>-in` / `<step>-out`); steps move into their flows (a
 *  step with no `flow` into the flow `default`, 1.34's name for them); every pointer at a step says its flow. A step on the timeline with no
 *  id names it `default` (the alias that stays). A file already in the 1.35 shape is left as it is. @internal */
export function upTimelineFirstFlows(doc: Record<string, unknown>): void {
    const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
    const animator = getAnimatorBlock(doc);
    if (!animator) return;
    const timelines: Array<Record<string, unknown>> = Array.isArray(animator['timelines']) ? animator['timelines'].filter(isObj) : [];
    for (const t of timelines) if (typeof t['id'] === 'string' && t['name'] === undefined) { t['name'] = t['id']; delete t['id']; }
    const flows: Array<Record<string, unknown>> = Array.isArray(animator['flows']) ? animator['flows'].filter(isObj) : [];
    for (const f of flows) {
        if (typeof f['id'] === 'string' && f['name'] === undefined) { f['name'] = f['id']; delete f['id']; }
        if (f['initialFlowStep'] !== undefined && f['initialStep'] === undefined) { f['initialStep'] = f['initialFlowStep']; delete f['initialFlowStep']; }
    }
    const steps: Array<Record<string, unknown>> = Array.isArray(animator['flowSteps']) ? animator['flowSteps'].filter(isObj) : [];
    if (!Array.isArray(animator['flowSteps']) && !steps.length) return;
    delete animator['flowSteps'];
    // the 1.34 flow of the steps that named none was called `default` — it keeps the name
    const DEFAULT_FLOW = 'default';
    const timelineOf = (name: unknown): Record<string, unknown> | undefined =>
        timelines.find(t => (typeof name === 'string' && name !== 'default') ? t['name'] === name : typeof t['name'] !== 'string');
    // a part of a timeline as a segment of it: the same window shares one
    const segmentFor = (timeline: Record<string, unknown> | undefined, wanted: string, part: Record<string, unknown>, keys: ReadonlyArray<string>): string | undefined => {
        if (!timeline || (part['inTime'] === undefined && part['outTime'] === undefined && keys.every(k => part[k] === undefined))) return undefined;
        // a part of a scroll timeline was not read in 1.34 — only a time timeline has segments: named, never written (the step
        // names a segment its timeline lacks — not read, with a warning, as before)
        if (timeline['type'] === 'scroll') return wanted;
        const list: Array<Record<string, unknown>> = Array.isArray(timeline['segments']) ? timeline['segments'].filter(isObj) : [];
        timeline['segments'] = list;
        const inTime = typeof part['inTime'] === 'number' ? part['inTime'] : typeof timeline['inTime'] === 'number' ? timeline['inTime'] : 0;
        const outTime = typeof part['outTime'] === 'number' ? part['outTime'] : typeof timeline['outTime'] === 'number' ? timeline['outTime'] : inTime;
        const segment: Record<string, unknown> = { name: wanted, inTime, outTime };
        for (const k of keys) if (part[k] !== undefined) segment[k] = part[k];
        const same = list.find(s => JSON.stringify({ ...s, name: '' }) === JSON.stringify({ ...segment, name: '' }));
        if (same && typeof same['name'] === 'string') return same['name'];
        let name = wanted, n = 2;
        while (list.some(s => s['name'] === name)) name = wanted + n++;
        segment['name'] = name;
        list.push(segment);
        return name;
    };
    const SETTINGS = ['playbackSpeed', 'delay', 'iterations', 'iterationDirection', 'whenFinished', 'whenStopped', 'whenLeaving'];
    const flowOfStep = new Map<string, string>();
    for (const st of steps) {
        const id = typeof st['id'] === 'string' ? st['id'] : undefined;
        if (id === undefined) continue;
        const flowName = typeof st['flow'] === 'string' && st['flow'] !== '' ? st['flow'] : DEFAULT_FLOW;
        let flow = flows.find(f => f['name'] === flowName);
        if (!flow) { flow = { name: flowName }; flows.push(flow); }
        const segment = isObj(st['segment']) ? st['segment'] : {};
        const timelineName = typeof segment['timeline'] === 'string' ? segment['timeline'] : 'default';
        const timeline = timelineOf(timelineName);
        const out: Record<string, unknown> = { name: id, timeline: timelineName };
        const main = segmentFor(timeline, id, segment, SETTINGS);
        if (main !== undefined) out['segment'] = main;
        for (const [key, suffix] of [['inTransitionSegment', '-in'], ['outTransitionSegment', '-out']] as const) {
            const part = st[key];
            if (!isObj(part)) continue;
            const name = segmentFor(timeline, id + suffix, part, ['playbackSpeed', 'iterationDirection']);
            if (name !== undefined) out[key] = name;
        }
        const list: Array<Record<string, unknown>> = Array.isArray(flow['steps']) ? flow['steps'].filter(isObj) : [];
        list.push(out);
        flow['steps'] = list;
        flowOfStep.set(id, flowName);
    }
    // 1.34: a timeline no written step played was a step of `default` of its own — under its name (`default` for the one
    // with none), at its timeline's place among that flow's steps, unless a written step had the name. 1.35 plays only the
    // flows when there are any: it becomes a written step, so it plays as before (and a go-to to it still has its step)
    const playedTimelines = new Set<Record<string, unknown>>();
    for (const f of flows) for (const st of Array.isArray(f['steps']) ? f['steps'].filter(isObj) : []) { const t = timelineOf(st['timeline']); if (t) playedTimelines.add(t); }
    const stepIds = new Set(steps.map(st => st['id']));
    const implied = timelines.filter(t => !playedTimelines.has(t))
        .map(t => ({ t, name: typeof t['name'] === 'string' ? t['name'] : DEFAULT_FLOW }))
        .filter(x => !stepIds.has(x.name));
    if (steps.length && implied.length) {
        let flow = flows.find(f => f['name'] === DEFAULT_FLOW);
        if (!flow) { flow = { name: DEFAULT_FLOW }; flows.unshift(flow); }
        const own: Array<Record<string, unknown>> = Array.isArray(flow['steps']) ? flow['steps'].filter(isObj) : [];
        for (const { t, name } of implied) {
            const place = timelines.indexOf(t);
            const at = own.findIndex(st => { const o = timelineOf(st['timeline']); return o !== undefined && timelines.indexOf(o) > place; });
            const step = { name, timeline: name };
            if (at < 0) own.push(step); else own.splice(at, 0, step);
            flowOfStep.set(name, DEFAULT_FLOW);
        }
        flow['steps'] = own;
    }
    if (flows.length) animator['flows'] = flows;
    // a flow named `default` in 1.34 had no entry; one written for it keeps its name. A name no step has (a timeline's own
    // step of 1.34 among them) stays a pointer into `default` — it names nothing there, and the checks say so (never dropped
    // quietly: a `when.flowSteps` left empty would mean every step)
    const pointerOf = (id: unknown): Record<string, unknown> | undefined =>
        typeof id === 'string' && id !== '' ? { flow: flowOfStep.get(id) ?? DEFAULT_FLOW, step: id } : undefined;
    const pointersOf = (ids: unknown): Array<Record<string, unknown>> =>
        Array.isArray(ids) ? ids.map(pointerOf).filter((p): p is Record<string, unknown> => p !== undefined) : [];
    for (const entry of Array.isArray(animator['actions']) ? animator['actions'].filter(isObj) : []) {
        const name = entry['name'];
        const args = isObj(entry['with']) ? entry['with'] : undefined;
        if (name === 'flow.goTo' && args && typeof args['flowStep'] === 'string') {
            const ref = pointerOf(args['flowStep']);
            delete args['flowStep'];
            if (ref) { args['flow'] = ref['flow']; args['step'] = ref['step']; }
        } else if (typeof name === 'string' && name.startsWith('flow.')) {
            const w = args ?? {};
            if (typeof w['flow'] !== 'string' || w['flow'] === 'default') w['flow'] = DEFAULT_FLOW;
            entry['with'] = w;
        }
        const when = isObj(entry['when']) ? entry['when'] : undefined;
        if (when && Array.isArray(when['flowSteps'])) when['flowSteps'] = pointersOf(when['flowSteps']);
    }
    // `effects.show` on the nodes and on a pre-rendered file's bindings
    const visit = (node: unknown): void => {
        if (!isObj(node)) return;
        const show = isObj(node['effects']) && isObj(node['effects']['show']) ? node['effects']['show'] : undefined;
        if (show && isObj(show['when']) && Array.isArray(show['when']['flowSteps'])) show['when']['flowSteps'] = pointersOf(show['when']['flowSteps']);
        if (Array.isArray(node['children'])) node['children'].forEach(visit);
    };
    visit(doc);
    for (const binding of Array.isArray(animator['bindings']) ? animator['bindings'] : []) {
        if (!isObj(binding) || !isObj(binding['show'])) continue;
        const when = binding['show']['when'];
        if (isObj(when) && Array.isArray(when['flowSteps'])) when['flowSteps'] = pointersOf(when['flowSteps']);
    }
}

/** 1.33 → 1.34 (see the step's `code`) — frozen at the words of the two versions: a step's `timeline` and
 *  `timelineOptions` become its `segment`. A step already in the 1.34 shape is left as it is. @internal */
export function upStepSegments(doc: Record<string, unknown>): void {
    const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
    const animator = getAnimatorBlock(doc);
    const steps = animator && Array.isArray(animator['flowSteps']) ? animator['flowSteps'].filter(isObj) : [];
    for (const step of steps) {
        const timeline = step['timeline'];
        const options = step['timelineOptions'];
        if (timeline === undefined && options === undefined) continue;
        const segment: Record<string, unknown> = isObj(step['segment']) ? { ...step['segment'] } : {};
        if (timeline !== undefined && segment['timeline'] === undefined) segment['timeline'] = timeline;
        if (isObj(options)) for (const [key, value] of Object.entries(options)) if (segment[key] === undefined) segment[key] = value;
        delete step['timeline'];
        delete step['timelineOptions'];
        if (Object.keys(segment).length) step['segment'] = segment;
    }
}

/** 1.32 → 1.33 (see the step's `code`) — frozen at the words of the two versions. Each entry stays one entry (one
 *  trigger); a step's `initial` goes to its flow; every `name` of a timeline, a flow and a step is dropped (a label —
 *  nothing referred to it). @internal */
export function upActionsAndFlowsShape(doc: Record<string, unknown>): void {
    const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
    const animator = getAnimatorBlock(doc);
    if (animator) {
        // a rule of 1.32 has an `action`; an entry already in the 1.33 shape is left as it is (twice is the same as once)
        if (Array.isArray(animator['actions'])) animator['actions'] = animator['actions'].map(entry => isObj(entry) && entry['action'] !== undefined ? entryOfAction(entry) : entry);
        for (const timeline of Array.isArray(animator['timelines']) ? animator['timelines'] : []) if (isObj(timeline)) delete timeline['name'];
        const flows: Array<Record<string, unknown>> = Array.isArray(animator['flows']) ? animator['flows'].filter(isObj) : [];
        for (const flow of flows) delete flow['name'];
        const steps = Array.isArray(animator['flowSteps']) ? animator['flowSteps'].filter(isObj) : [];
        for (const step of steps) {
            delete step['name'];
            const options: Record<string, unknown> = {};
            for (const key of STEP_TIMELINE_KEYS_1_32) {
                if (step[key] === undefined) continue;
                options[key] = step[key];
                delete step[key];
            }
            if (Object.keys(options).length) step['timelineOptions'] = options;
            const initial = step['initial'];
            delete step['initial'];
            if (initial !== true || typeof step['id'] !== 'string') continue;
            const flowId = typeof step['flow'] === 'string' ? step['flow'] : 'default';
            let flow = flows.find(f => f['id'] === flowId);
            if (!flow) {
                flow = { id: flowId };
                flows.push(flow);
            }
            // the first step marked `initial` was where the flow started
            if (flow['initialFlowStep'] === undefined) flow['initialFlowStep'] = step['id'];
        }
        if (flows.length) animator['flows'] = flows;
        const bindings = Array.isArray(animator['bindings']) ? animator['bindings'] : [];
        for (const binding of bindings) if (isObj(binding)) upShowEffects(binding);
    }
    const walk = (node: unknown): void => {
        if (!isObj(node)) return;
        if (isObj(node['effects'])) upShowEffects(node['effects']);
        if (Array.isArray(node['children'])) node['children'].forEach(walk);
    };
    walk(doc);
}

/** The keys a 1.32 step carried of its timeline — 1.33 puts them in `timelineOptions`. */
const STEP_TIMELINE_KEYS_1_32: ReadonlyArray<string> = ['inTime', 'outTime', 'iterations', 'iterationDirection', 'playbackSpeed', 'whenFinished', 'whenLeaving'];

/** A 1.32 rule as a 1.33 entry: `action` → `name`, its targets and `behavior` → `with`, its event → one trigger, `from` →
 *  `when.flowSteps`, `finished` → `flowStep.finished`. */
function entryOfAction(flatAction: Record<string, unknown>): Record<string, unknown> {
    const action = flatAction['action'];
    const entry: Record<string, unknown> = { name: action };
    const args: Record<string, unknown> = {};
    const behavior = flatAction['behavior'];
    if (action === 'flow.goTo') {
        if (flatAction['flowStep'] !== undefined) args['flowStep'] = flatAction['flowStep'];
        if (behavior !== undefined) args['whenLeaving'] = behavior;
    } else if (action === 'flow.next' || action === 'flow.previous' || action === 'flow.nextOrWrap' || action === 'flow.previousOrWrap') {
        if (flatAction['flow'] !== undefined) args['flow'] = flatAction['flow'];
    } else {
        if (flatAction['timeline'] !== undefined) args['timeline'] = flatAction['timeline'];
        if (action === 'timeline.stop' && behavior !== undefined) args['whenStopped'] = behavior;
    }
    if (Object.keys(args).length) entry['with'] = args;
    if (flatAction['event'] !== undefined) {
        const trigger: Record<string, unknown> = { event: flatAction['event'] === 'finished' ? 'flowStep.finished' : flatAction['event'] };
        for (const key of ['element', 'selector', 'with']) if (flatAction[key] !== undefined) trigger[key] = flatAction[key];
        entry['triggers'] = [trigger];
    }
    const from = flatAction['from'];
    const steps = typeof from === 'string' ? [from] : Array.isArray(from) ? from : [];
    if (steps.length) entry['when'] = { flowSteps: steps };
    return entry;
}

/** `showIn: { flowSteps }` → `show: { when: { flowSteps } }`, `showOneOf: { which, options }` → `showOneChild: { when:
 *  { index }, options }` — on a node's `effects`, or a pre-rendered binding. */
function upShowEffects(holder: Record<string, unknown>): void {
    const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
    const showIn = holder['showIn'];
    if (isObj(showIn)) holder['show'] = { when: { flowSteps: showIn['flowSteps'] ?? [] } };
    delete holder['showIn'];
    const old = holder['showOneOf'];
    if (isObj(old)) {
        const next: Record<string, unknown> = {};
        if (old['which'] !== undefined) next['when'] = { index: old['which'] };
        if (old['options'] !== undefined) next['options'] = old['options'];
        holder['showOneChild'] = next;
    }
    delete holder['showOneOf'];
}

/** 1.31 → 1.30 — the way back, refused (thrown) where 1.30 cannot say it: an element shown only in some steps (a node's
 *  `effects.showIn`, a binding's `showIn`). @internal */
export function downShowIn(doc: Record<string, unknown>): void {
    downEffect(doc, 'showIn', 'an element is shown only in some steps');
}

/** The way back, refused (thrown) for a file that uses the effect `key` — on a node, or on a pre-rendered binding. */
function downEffect(doc: Record<string, unknown>, key: string, what: string): void {
    const says = (o: unknown, key: string): boolean => !!o && typeof o === 'object' && !Array.isArray(o) && (o as Record<string, unknown>)[key] !== undefined;
    const walk = (node: unknown): void => {
        if (!node || typeof node !== 'object' || Array.isArray(node)) return;
        const n = node as Record<string, unknown>;
        if (says(n['effects'], key)) throw new Error(what);
        if (Array.isArray(n['children'])) n['children'].forEach(walk);
    };
    walk(doc);
    const animator = getAnimatorBlock(doc);
    const bindings = animator && Array.isArray(animator['bindings']) ? animator['bindings'] : [];
    if (bindings.some(b => says(b, key))) throw new Error(what);
}

/** 1.29 → 1.30 (see the step's `code`) — frozen at the words of the two versions: a stepping action of 1.29 wrapped,
 *  so it keeps doing so under its 1.30 name. */
const FLOW_ENDS_RENAMES: ReadonlyArray<readonly [string, string]> = [['flow.next', 'flow.nextOrWrap'], ['flow.previous', 'flow.previousOrWrap']];

/** Renames the `action` of every entry of `animator.actions` by `renames` (`[from, to]`). */
function renameFlowSteppingActions(doc: Record<string, unknown>, renames: ReadonlyArray<readonly [string, string]>): void {
    const animator = getAnimatorBlock(doc);
    const entries = animator && Array.isArray(animator['actions']) ? animator['actions'] : [];
    for (const entry of entries) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
        const e = entry as Record<string, unknown>;
        const rename = renames.find(([from]) => from === e['action']);
        if (rename) e['action'] = rename[1];
    }
}

/** 1.30 → 1.29 — the way back, refused (thrown) where 1.29 cannot say it: a next or previous that stops at the ends.
 *  @internal */
export function downFlowEnds(doc: Record<string, unknown>): void {
    const animator = getAnimatorBlock(doc);
    const entries = animator && Array.isArray(animator['actions']) ? animator['actions'] : [];
    for (const entry of entries) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
        const action = (entry as Record<string, unknown>)['action'];
        if (FLOW_ENDS_RENAMES.some(([from]) => from === action)) throw new Error('a next or previous stops at the ends of its flow');
    }
    renameFlowSteppingActions(doc, FLOW_ENDS_RENAMES.map(([from, to]) => [to, from] as const));
}

/** 1.28 → 1.29 (see the step's `code`) — frozen at the words of the two versions, never the live constants:
 *  - `animator.actionTriggers` → `animator.actions`
 *  - a timeline's `actions["timeline.stop"]` → `whenStopped`, `actions.outOfView` → `whenOutOfView` (a word, or the
 *    settings' `behavior`); the block goes
 *  - a step's `whenFinished` object (`flow.goTo` / `flow.next` / `flow.previous`) → an entry `{ event: "finished",
 *    from: <step>, … }` at the end of the list; the step's `whenFinished` goes (it was `hold` for the picture)
 *  Exported (internal) so a writer can bring its own documents over once. @internal */
export function upActionsList(doc: Record<string, unknown>): void {
    const animator = getAnimatorBlock(doc);
    if (!animator) return;
    if (animator['actionTriggers'] !== undefined) {
        if (animator['actions'] === undefined) animator['actions'] = animator['actionTriggers'];
        delete animator['actionTriggers'];
    }
    const timelines = Array.isArray(animator['timelines']) ? animator['timelines'] : [];
    for (const timeline of timelines) {
        if (!timeline || typeof timeline !== 'object' || Array.isArray(timeline)) continue;
        const t = timeline as Record<string, unknown>;
        const block = t['actions'];
        if (block && typeof block === 'object' && !Array.isArray(block)) {
            const slots = block as Record<string, unknown>;
            const wordOf = (slot: unknown): string | undefined => typeof slot === 'string' ? slot
                : slot && typeof slot === 'object' && typeof (slot as Record<string, unknown>)['behavior'] === 'string' ? String((slot as Record<string, unknown>)['behavior']) : undefined;
            const stop = wordOf(slots['timeline.stop']);
            const outOfView = wordOf(slots['outOfView']);
            if (stop !== undefined && t['whenStopped'] === undefined) t['whenStopped'] = stop;
            if (outOfView !== undefined && t['whenOutOfView'] === undefined) t['whenOutOfView'] = outOfView;
        }
        delete t['actions'];
    }
    const steps = Array.isArray(animator['flowSteps']) ? animator['flowSteps'] : [];
    const added: Array<Record<string, unknown>> = [];
    for (const step of steps) {
        if (!step || typeof step !== 'object' || Array.isArray(step)) continue;
        const st = step as Record<string, unknown>;
        const wf = st['whenFinished'];
        if (!wf || typeof wf !== 'object' || Array.isArray(wf)) continue;
        const action = (wf as Record<string, unknown>)['action'];
        delete st['whenFinished'];
        if ((action !== 'flow.goTo' && action !== 'flow.next' && action !== 'flow.previous') || typeof st['id'] !== 'string') continue;
        const entry: Record<string, unknown> = { action };
        const target = (wf as Record<string, unknown>)['flowStep'];
        const flow = (wf as Record<string, unknown>)['flow'];
        if (typeof target === 'string') entry['flowStep'] = target;
        if (typeof flow === 'string') entry['flow'] = flow;
        entry['event'] = 'finished';
        entry['from'] = st['id'];
        added.push(entry);
    }
    if (added.length) animator['actions'] = [...(Array.isArray(animator['actions']) ? animator['actions'] : []), ...added];
}

/** 1.29 → 1.28 — the way back, refused (thrown) where 1.28 cannot say it: an entry's `behavior`, a `from` on any
 *  entry but a step's end, a step's end with several `from` or none. @internal */
export function downActionsList(doc: Record<string, unknown>): void {
    const animator = getAnimatorBlock(doc);
    if (!animator) return;
    const entries = Array.isArray(animator['actions']) ? animator['actions'] : undefined;
    const steps = Array.isArray(animator['flowSteps']) ? animator['flowSteps'] : [];
    if (entries) {
        const kept: Array<unknown> = [];
        for (const entry of entries) {
            if (!entry || typeof entry !== 'object' || Array.isArray(entry)) { kept.push(entry); continue; }
            const e = entry as Record<string, unknown>;
            if (e['behavior'] !== undefined) throw new Error('an entry says its own behavior');
            if (e['event'] !== 'finished') {
                if (e['from'] !== undefined) throw new Error('an entry is limited to some steps (from)');
                kept.push(entry);
                continue;
            }
            const from = e['from'];
            if (typeof from !== 'string') throw new Error('a step\'s end names no single step');
            const step = steps.find(s => s && typeof s === 'object' && !Array.isArray(s) && (s as Record<string, unknown>)['id'] === from);
            if (!step) continue;
            const wf: Record<string, unknown> = { action: e['action'] };
            if (typeof e['flowStep'] === 'string') wf['flowStep'] = e['flowStep'];
            if (typeof e['flow'] === 'string') wf['flow'] = e['flow'];
            (step as Record<string, unknown>)['whenFinished'] = wf;
        }
        animator['actionTriggers'] = kept;
        delete animator['actions'];
    }
    const timelines = Array.isArray(animator['timelines']) ? animator['timelines'] : [];
    for (const timeline of timelines) {
        if (!timeline || typeof timeline !== 'object' || Array.isArray(timeline)) continue;
        const t = timeline as Record<string, unknown>;
        const block: Record<string, unknown> = {};
        if (typeof t['whenStopped'] === 'string') block['timeline.stop'] = t['whenStopped'];
        if (typeof t['whenOutOfView'] === 'string') block['outOfView'] = t['whenOutOfView'];
        delete t['whenStopped'];
        delete t['whenOutOfView'];
        if (Object.keys(block).length) t['actions'] = block;
    }
}

/** 1.27 → 1.28 (see the step's `code`). Frozen at the words of the two versions — never the live constants. */
function upScrollTimeline(doc: Record<string, unknown>): void {
    const animator = getAnimatorBlock(doc);
    const timeline = animator ? readObjectProp(animator, 'timeline') : undefined;
    if (!animator || !timeline) return;
    const type = timeline['type'];
    if (type !== 'view' && type !== 'scroll') return;
    const out: Record<string, unknown> = { type: 'scroll' };
    for (const key of ['inTime', 'outTime', 'engine', 'smoothing']) if (timeline[key] !== undefined) out[key] = timeline[key];
    if (typeof timeline['iterations'] === 'number') out['iterations'] = timeline['iterations'];
    const axis = timeline['axis'];
    if (axis === 'x' || axis === 'inline') out['axis'] = 'horizontal';
    else if (axis === 'y') out['axis'] = 'vertical';
    const horizontal = out['axis'] === 'horizontal';
    const range = readObjectProp(timeline, 'range');
    const start = range ? readObjectProp(range, 'start') : undefined;
    const end = range ? readObjectProp(range, 'end') : undefined;
    if (type === 'view') {
        const pin = timeline['pin'];
        const pinParams = pin && typeof pin === 'object' ? pin as Record<string, unknown> : undefined;
        if (pin === true || pinParams) {
            // held: it follows its own held stretch — `subject` goes; the old default range was the whole pass
            const hold: Record<string, unknown> = {};
            if (pinParams?.['align'] !== undefined) hold['at'] = pinParams['align'];
            if (pinParams?.['distance'] !== undefined) hold['forScreens'] = pinParams['distance'];
            if (pinParams?.['offset'] !== undefined) hold['offset'] = pinParams['offset'];
            out['holdOnScreen'] = Object.keys(hold).length ? hold : true;
            const first = viewMomentOf(start, 0, horizontal), last = viewMomentOf(end, 1, horizontal);
            if (first !== 'fullyIn') out['firstFrameWhen'] = first;
            if (last !== 'startsToLeave') out['lastFrameWhen'] = last;
        } else {
            const subject = timeline['subject'];
            if (subject === 'parent') out['follows'] = 'parentDomElement';
            else if (typeof subject === 'string' && subject && subject !== 'scroller') { out['follows'] = 'pageDomElement'; out['selector'] = subject; }
            const first = viewMomentOf(start, 0, horizontal), last = viewMomentOf(end, 1, horizontal);
            if (first !== 'appears') out['firstFrameWhen'] = first;
            if (last !== 'gone') out['lastFrameWhen'] = last;
        }
    } else {
        // `pin` on a scroll of the page or a box is not carried: the page's CSS sticks an element
        out['follows'] = timeline['source'] === 'root' ? 'pageScroll' : 'containerScroll';
        const share = (point: Record<string, unknown> | undefined, fallback: number): number => {
            const f = point?.['fraction'];
            return typeof f === 'number' ? Math.min(1, Math.max(0, f)) : fallback;
        };
        const first = share(start, 0), last = share(end, 1);
        if (first !== 0) out['firstFrameWhen'] = { scrolled: first };
        if (last !== 1) out['lastFrameWhen'] = { scrolled: last };
    }
    animator['timeline'] = out;
}

/** The 1.28 amendment (2026-11-15, see the step's `code`) — frozen at the words of the two spellings:
 *  - `timeline.actionTriggers` → `animator.actionTriggers`, its `playback.*` keys → `timeline.*`; the same keys in
 *    `timeline.actions`; a scroll timeline's triggers dropped (nothing starts it)
 *  - `bindings[].target` → `element`; `effects.maskedBy.source` / `effects.clone.source` → `sourceElement`
 *  Exported (internal) so a writer can bring its own documents stamped 1.28 in the first spelling over once. @internal */
export function upTimelineAndElementWords(doc: Record<string, unknown>): void {
    const animator = getAnimatorBlock(doc);
    if (animator) {
        const renameKeys = (block: Record<string, unknown>): Record<string, unknown> => {
            const out: Record<string, unknown> = {};
            for (const [key, value] of Object.entries(block)) {
                out[key.startsWith('playback.') ? 'timeline.' + key.slice('playback.'.length) : key] = value;
            }
            return out;
        };
        const timeline = readObjectProp(animator, 'timeline');
        if (timeline) {
            const triggers = readObjectProp(timeline, 'actionTriggers');
            if (triggers) {
                delete timeline['actionTriggers'];
                if (timeline['type'] !== 'scroll' && timeline['type'] !== 'view') animator['actionTriggers'] = renameKeys(triggers);
            }
            const actions = readObjectProp(timeline, 'actions');
            if (actions) timeline['actions'] = renameKeys(actions);
        }
        const rootTriggers = readObjectProp(animator, 'actionTriggers');
        if (rootTriggers) animator['actionTriggers'] = renameKeys(rootTriggers);
        const bindings = animator['bindings'];
        if (Array.isArray(bindings)) {
            for (const binding of bindings) {
                if (binding && typeof binding === 'object' && !Array.isArray(binding) && 'target' in binding) {
                    const b = binding as Record<string, unknown>;
                    if (b['element'] === undefined) b['element'] = b['target'];
                    delete b['target'];
                }
            }
        }
    }
    const visit = (node: unknown): void => {
        if (!node || typeof node !== 'object' || Array.isArray(node)) return;
        const n = node as Record<string, unknown>;
        const effects = readObjectProp(n, 'effects');
        if (effects) {
            for (const bucket of ['maskedBy', 'clone']) {
                const fx = readObjectProp(effects, bucket);
                if (fx && fx['source'] !== undefined) {
                    if (fx['sourceElement'] === undefined) fx['sourceElement'] = fx['source'];
                    delete fx['source'];
                }
            }
        }
        const children = n['children'];
        if (Array.isArray(children)) children.forEach(visit);
    };
    visit(doc);
}

/** The 1.28 second amendment (2026-11-20, the timelines-and-states design), on a document in the 1.28 spelling of
 *  2026-11-15 — frozen at those words, never the live constants:
 *  - `animator.timeline` → `animator.timelines: [timeline]`; its `segments` → `animator.states`, `name` → `id`
 *  - `animator.actionTriggers`, a map by action → a list of rules: one per key × entry, in the keys' order;
 *    `timeline.segment.goTo(‹name›)` → `{ action: "state.goTo", state: ‹name› }`, `timeline.segment.next` /
 *    `.previous` → `state.next` / `state.previous`
 *  - a segment's `whenFinished` naming a segment action → the same action as an object
 *  Idempotent: a document already in the new spelling is left as it is. Exported (internal) so a writer can bring its
 *  own documents stamped 1.28 in the older spelling over once. @internal */
export function upTimelinesStatesAndActions(doc: Record<string, unknown>): void {
    const animator = getAnimatorBlock(doc);
    if (!animator) return;
    const timeline = readObjectProp(animator, 'timeline');
    if (timeline && animator['timelines'] === undefined) {
        const segments = timeline['segments'];
        delete timeline['segments'];
        delete animator['timeline'];
        animator['timelines'] = [timeline];
        if (Array.isArray(segments) && animator['states'] === undefined) {
            animator['states'] = segments.map((seg: unknown) => {
                if (!seg || typeof seg !== 'object' || Array.isArray(seg)) return seg;
                const out: Record<string, unknown> = {};
                for (const [key, value] of Object.entries(seg as Record<string, unknown>)) {
                    if (key === 'name') out['id'] = value;
                    else if (key === 'whenFinished') out['whenFinished'] = actionObjectOf128(value) ?? value;
                    else out[key] = value;
                }
                return out;
            });
        }
    }
    const triggers = readObjectProp(animator, 'actionTriggers');
    if (triggers) {
        const flatActions: Array<Record<string, unknown>> = [];
        for (const [key, value] of Object.entries(triggers)) {
            const action = actionObjectOf128(key) ?? { action: key };
            const entries = Array.isArray(value) ? value : [value];
            for (const entry of entries) {
                if (typeof entry === 'string') flatActions.push({ ...action, event: entry });
                else if (entry && typeof entry === 'object' && !Array.isArray(entry)) flatActions.push({ ...action, ...(entry as Record<string, unknown>) });
            }
        }
        animator['actionTriggers'] = flatActions;
    }
}

/** The 1.28 third amendment (2026-11-22, the flows): the 2026-11-20 words → the flow words — frozen at those words,
 *  never the live constants:
 *  - `animator.states` → `animator.flowSteps`; `animator.stateMachines` → `animator.flows`
 *  - in a step: `stateMachine` → `flow`; in a rule and in a `whenFinished` object: `state` → `flowStep`,
 *    `stateMachine` → `flow`, and the actions `state.goTo` · `state.next` · `state.previous` → `flow.*`
 *  Idempotent: a document already in the flow words is left as it is. Exported (internal) so a writer can bring its
 *  own documents stamped 1.28 in the older spelling over once. @internal */
export function upFlowWords(doc: Record<string, unknown>): void {
    const animator = getAnimatorBlock(doc);
    if (!animator) return;
    const renameKey = (o: Record<string, unknown>, from: string, to: string): void => {
        if (o[from] === undefined) return;
        if (o[to] === undefined) o[to] = o[from];
        delete o[from];
    };
    const actionOf = (o: Record<string, unknown>): void => {
        const action = o['action'];
        if (action === 'state.goTo') o['action'] = 'flow.goTo';
        else if (action === 'state.next') o['action'] = 'flow.next';
        else if (action === 'state.previous') o['action'] = 'flow.previous';
        renameKey(o, 'state', 'flowStep');
        renameKey(o, 'stateMachine', 'flow');
    };
    const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
    renameKey(animator, 'states', 'flowSteps');
    renameKey(animator, 'stateMachines', 'flows');
    const steps = animator['flowSteps'];
    if (Array.isArray(steps)) {
        for (const step of steps) {
            if (!isObject(step)) continue;
            renameKey(step, 'stateMachine', 'flow');
            const wf = step['whenFinished'];
            if (isObject(wf)) actionOf(wf);
        }
    }
    const flatActions = animator['actionTriggers'];
    if (Array.isArray(flatActions)) for (const flatAction of flatActions) if (isObject(flatAction)) actionOf(flatAction);
}

/** A 1.28 (2026-11-15) segment action word as a 2026-11-20 action object, or `undefined` for any other value. */
function actionObjectOf128(word: unknown): Record<string, unknown> | undefined {
    if (typeof word !== 'string') return undefined;
    if (word === 'timeline.segment.next') return { action: 'state.next' };
    if (word === 'timeline.segment.previous') return { action: 'state.previous' };
    const prefix = 'timeline.segment.goTo(';
    if (word.startsWith(prefix) && word.endsWith(')')) return { action: 'state.goTo', state: word.slice(prefix.length, -1) };
    return undefined;
}

/** The 1.28 word a 1.27 view-range point is for every size, or `undefined`. A switch, not a table: the phase names are
 *  data, and a literal-keyed table would be mangled with the bundle's property names. */
function viewWordOf(phase: string, f: number): string | undefined {
    const at = (zero: string | undefined, half: string | undefined, one: string | undefined): string | undefined =>
        f === 0 ? zero : f === 0.5 ? half : f === 1 ? one : undefined;
    switch (phase) {
        case 'cover': return at('appears', 'centered', 'gone');
        case 'entry': return at('appears', 'halfIn', 'fullyIn');
        case 'exit': return at('startsToLeave', 'halfOut', 'gone');
        case 'contain': return at('fullyIn', 'centered', 'startsToLeave');
        case 'entryCrossing': return at('appears', undefined, undefined);
        case 'exitCrossing': return at(undefined, undefined, 'gone');
        default: return undefined;
    }
}

/** A 1.27 view-range point as a 1.28 moment: a word where the point IS one for every size (the old names at 0, 50,
 *  100 %), else the exact place it is for an element that fits the screen. */
function viewMomentOf(point: Record<string, unknown> | undefined, fallback: number, horizontal: boolean): unknown {
    const phase = typeof point?.['phase'] === 'string' ? point['phase'] : 'cover';
    const raw = point?.['fraction'];
    const f = typeof raw === 'number' ? Math.min(1, Math.max(0, raw)) : fallback;
    const word = viewWordOf(phase, f);
    if (word) return word;
    const line = (share: number): unknown => {
        const rounded = Math.round(share * 10000) / 10000;
        if (rounded === 0) return horizontal ? 'left' : 'top';
        if (rounded === 0.5) return 'center';
        if (rounded === 1) return horizontal ? 'right' : 'bottom';
        return rounded;
    };
    switch (phase) {
        case 'entry': case 'entryCrossing': return { domElement: line(f), screen: line(1) };
        case 'exit': case 'exitCrossing': return { domElement: line(f), screen: line(0) };
        case 'contain': return { domElement: line(1 - f), screen: line(1 - f) };
        default: return { domElement: line(f), screen: line(1 - f) };   // cover
    }
}

/** No key skipped — a keyframe's record is walked whole (only its `value` can hold a formula). */
const NO_KEYS_SKIPPED: ReadonlySet<string> = new Set();

/** What a name reads with a file's declared defaults (an animated default: its first keyframe) — for the down steps. */
function wireDefaultsReader(doc: Record<string, unknown>): (name: string) => number | string | boolean | Array<number> | undefined {
    const definitions = readObjectProp(getAnimatorBlock(doc) ?? {}, 'definitions');
    const declared = definitions ? readObjectProp(definitions, 'variables') ?? {} : {};
    return (name: string) => {
        const definition = readObjectProp(declared, name);
        let value: unknown = definition?.['defaultValue'];
        const animated = value && typeof value === 'object' && !Array.isArray(value) ? readObjectProp(value, 'keyframes') : undefined;
        if (animated !== undefined || (value && typeof value === 'object' && !Array.isArray(value))) {
            const keyframes = (value as { [k: string]: unknown })['keyframes'];
            const first: unknown = Array.isArray(keyframes) ? keyframes[0] : undefined;
            value = first && typeof first === 'object' ? (first as { [k: string]: unknown })['value'] : undefined;
        }
        return typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean' || Array.isArray(value) ? value : undefined;
    };
}

/** Every formula under `obj` (its keys in `skip` left alone) replaced by its value with `read`; one with no value: absent
 *  (in a list: 0). */
function writeBindingsIn(obj: { [key: string]: unknown } | Array<unknown>, read: (name: string) => number | string | boolean | Array<number> | undefined, skip: ReadonlySet<string>): void {
    const keys = Array.isArray(obj) ? obj.map((_, i) => i) : Object.keys(obj).filter(k => !skip.has(k));
    for (const key of keys) {
        const value: unknown = Array.isArray(obj) ? obj[Number(key)] : obj[String(key)];
        if (isBindingText(value)) {
            const resolved = PxVariableBinding.parse(value).binding?.evaluate(read);
            if (Array.isArray(obj)) obj[Number(key)] = resolved ?? 0;
            else if (resolved === undefined) delete obj[String(key)];
            else obj[String(key)] = resolved;
        } else if (value && typeof value === 'object') {
            writeBindingsIn(value as { [key: string]: unknown }, read, skip);
        }
    }
}

/** 1.27 → 1.26: every binding replaced by its value with the defaults (an animated default: its first keyframe), the
 *  `variables` and `variableVariants` blocks removed. A binding that has no value leaves its place absent. */
function downVariables(doc: Record<string, unknown>): void {
    const definitions = readObjectProp(getAnimatorBlock(doc) ?? {}, 'definitions');
    const read = wireDefaultsReader(doc);
    const skip = new Set(['type', 'id', 'children', 'animate', 'meta', 'animator', 'domType', 'keyframes', 'loop']);
    const walkNode = (node: unknown): void => {
        if (!node || typeof node !== 'object') return;
        writeBindingsIn(node as { [key: string]: unknown }, read, skip);
        const children = (node as { [key: string]: unknown })['children'];
        if (Array.isArray(children)) children.forEach(walkNode);
    };
    walkNode(doc);
    if (definitions) {
        delete definitions['variables'];
        delete definitions['variableVariants'];
    }
}

/** 1.25 → 1.26 (see the step's `code`). Frozen at the words of the two versions — never the live constants. */
function upStateAndMoveWords(doc: Record<string, unknown>): void {
    const animator = getAnimatorBlock(doc);
    const timeline = animator ? readObjectProp(animator, 'timeline') : undefined;
    if (!timeline) return;
    renameKey(timeline, 'atEnd', 'whenFinished');
    const actions = readObjectProp(timeline, 'actions');
    const startWord = (actions ? slotWordOf(actions, 'playback.start') : undefined) ?? 'continue';
    if (actions) {
        delete actions['playback.start'];
        renameActionValue(doc, 'outOfView', 'jumpToStart', 'stop');
        if (Object.keys(actions).length === 0) delete timeline['actions'];
    }
    // a `continue` start carried on: what `playback.play` says now, for the events where a restart differs — `load`
    // fires once, from rest, so it stays a start
    const triggers = readObjectProp(timeline, 'actionTriggers');
    const starts = triggers?.['playback.start'];
    if (startWord !== 'continue' || !triggers || starts === undefined) return;
    const events: Array<unknown> = Array.isArray(starts) ? starts : [starts];
    const kept = events.filter(e => e === 'load');
    const moved = events.filter(e => e !== 'load');
    if (moved.length === 0) return;
    triggers['playback.play'] = moved.length === 1 ? moved[0] : moved;
    if (kept.length === 0) delete triggers['playback.start'];
    else triggers['playback.start'] = kept.length === 1 ? kept[0] : kept;
}

/** The 1.24 → 1.25 key renames of the trigger lists and the action slots (old → new) — spelled out, never the live
 *  constants: a step is frozen at the words of its two versions. */
const PLAYBACK_KEYS_1_25: ReadonlyArray<readonly [from: string, to: string]> = [
    ['startRun', 'playback.start'], ['stopRun', 'playback.stop'], ['pauseRun', 'playback.pause'], ['resumeRun', 'playback.resume'],
];

/** 1.24 → 1.25 (`toNewer`) or back: the four lists and the two action slots renamed; values untouched. */
function renamePlaybackWords(doc: Record<string, unknown>, toNewer: boolean): void {
    const animator = getAnimatorBlock(doc);
    const timeline = animator ? readObjectProp(animator, 'timeline') : undefined;
    if (!timeline) return;
    const triggers = readObjectProp(timeline, 'actionTriggers');
    const actions = readObjectProp(timeline, 'actions');
    for (const [older, newer] of PLAYBACK_KEYS_1_25) {
        const [from, to] = toNewer ? [older, newer] : [newer, older];
        if (triggers) renameKey(triggers, from, to);
        if (actions) renameKey(actions, from, to);    // only `startRun` / `stopRun` are slots; the others are never there
    }
}
function upPlaybackWords(doc: Record<string, unknown>): void { renamePlaybackWords(doc, true); }
function downPlaybackWords(doc: Record<string, unknown>): void { renamePlaybackWords(doc, false); }

/** The 1.23 → 1.24 key renames of the trigger lists and the action slots (old → new). */
const RUN_KEYS_1_24: ReadonlyArray<readonly [from: string, to: string]> = [
    ['start', 'startRun'], ['stop', 'stopRun'], ['pause', 'pauseRun'], ['resume', 'resumeRun'],
];

/** Renames one key of a plain object, value untouched; nothing to do when it is absent. */
function renameKey(obj: Record<string, unknown>, from: string, to: string): void {
    if (obj[from] === undefined) return;
    obj[to] = obj[from];
    delete obj[from];
}

/** 1.23 → 1.24: the lists and the slots renamed; `actions.finish` (its word, or its settings' `behavior`) becomes
 *  `timeline.atEnd`; an `actions` block left empty is dropped. */
function upRunWords(doc: Record<string, unknown>): void {
    const animator = getAnimatorBlock(doc);
    const timeline = animator ? readObjectProp(animator, 'timeline') : undefined;
    if (!timeline) return;
    const triggers = readObjectProp(timeline, 'actionTriggers');
    if (triggers) for (const [from, to] of RUN_KEYS_1_24) renameKey(triggers, from, to);
    const actions = readObjectProp(timeline, 'actions');
    if (!actions) return;
    renameKey(actions, 'start', 'startRun');
    renameKey(actions, 'stop', 'stopRun');
    if (actions['finish'] !== undefined) {
        const word = slotWordOf(actions, 'finish');
        delete actions['finish'];
        if (word !== undefined) timeline['atEnd'] = word;
    }
    if (Object.keys(actions).length === 0) delete timeline['actions'];
}

/** 1.24 → 1.23: the keys back; `atEnd` back into `actions.finish` as the word. */
function downRunWords(doc: Record<string, unknown>): void {
    const animator = getAnimatorBlock(doc);
    const timeline = animator ? readObjectProp(animator, 'timeline') : undefined;
    if (!timeline) return;
    const triggers = readObjectProp(timeline, 'actionTriggers');
    if (triggers) for (const [from, to] of RUN_KEYS_1_24) renameKey(triggers, to, from);
    const actions = readObjectProp(timeline, 'actions');
    if (actions) {
        renameKey(actions, 'startRun', 'start');
        renameKey(actions, 'stopRun', 'stop');
    }
    if (typeof timeline['atEnd'] === 'string') {
        const block = actions ?? {};
        block['finish'] = timeline['atEnd'];
        delete timeline['atEnd'];
        timeline['actions'] = block;
    }
}

/** The content window's length, ms, of a time timeline — `outTime − inTime`; an absent `outTime` is WRITTEN first
 *  (the max keyframe time the player derives, else the 1000 ms default), so a conversion through the length stays
 *  exact on the way back. `undefined` when the window is degenerate. */
function writtenWindowLengthOf(doc: Record<string, unknown>, timeline: Record<string, unknown>): number | undefined {
    const inTime = typeof timeline['inTime'] === 'number' ? timeline['inTime'] : 0;
    if (typeof timeline['outTime'] !== 'number') timeline['outTime'] = (isPxDocument(doc) ? maxKeyframeTimeOf(doc) : undefined) ?? PX_DEFAULT_DURATION_MS;
    const length = (timeline['outTime'] as number) - inTime;
    return length > 0 ? length : undefined;
}

/** 1.15 → 1.16: `playDuration` (wall ms of one pass) → `playSpeed` (window length / playDuration); a non-positive
 *  `playDuration` was ignored by every reader, so it is dropped without a speed. */
function upPlaySpeed(doc: Record<string, unknown>): void {
    const animator = getAnimatorBlock(doc);
    const timeline = animator ? readObjectProp(animator, 'timeline') : undefined;
    if (!timeline || timeline['playDuration'] === undefined) return;
    const playDuration = timeline['playDuration'];
    delete timeline['playDuration'];
    if (typeof playDuration !== 'number' || !(playDuration > 0)) return;
    const length = writtenWindowLengthOf(doc, timeline);
    if (length !== undefined) timeline['playSpeed'] = length / playDuration;
}

/** 1.16 → 1.15: `playSpeed` → `playDuration` (window length / playSpeed). */
function downPlaySpeed(doc: Record<string, unknown>): void {
    const animator = getAnimatorBlock(doc);
    const timeline = animator ? readObjectProp(animator, 'timeline') : undefined;
    if (!timeline || timeline['playSpeed'] === undefined) return;
    const playSpeed = timeline['playSpeed'];
    delete timeline['playSpeed'];
    if (typeof playSpeed !== 'number' || !(playSpeed > 0) || !Number.isFinite(playSpeed)) return;
    const length = writtenWindowLengthOf(doc, timeline);
    if (length !== undefined) timeline['playDuration'] = length / playSpeed;
}

/** The `animator.timeline` block of a TIME timeline (type absent or `'time'`), created when the stamped document has none;
 *  `undefined` for a scroll / view timeline, which has no triggers. */
function timeTimelineOf(doc: Record<string, unknown>): Record<string, unknown> | undefined {
    const animator = getAnimatorBlock(doc);
    if (!animator) return undefined;
    const timeline = readObjectProp(animator, 'timeline');
    if (timeline === undefined) { const created: Record<string, unknown> = {}; animator['timeline'] = created; return created; }
    const type = timeline['type'];
    return type === undefined || type === 'time' ? timeline : undefined;
}

/** 1.16 → 1.17: a time timeline without an `actionTriggers` block gets the `{ start: 'load' }` that 1.16 read into it. */
function upExplicitLoad(doc: Record<string, unknown>): void {
    const timeline = timeTimelineOf(doc);
    if (timeline && timeline['actionTriggers'] === undefined) timeline['actionTriggers'] = { start: 'load' };
}

/** 1.17 → 1.16: the block that says exactly `{ start: 'load' }` is what 1.16 reads into an absent one — dropped. */
function downExplicitLoad(doc: Record<string, unknown>): void {
    const timeline = timeTimelineOf(doc);
    const triggers = timeline ? readObjectProp(timeline, 'actionTriggers') : undefined;
    if (!timeline || !triggers) return;
    if (Object.keys(triggers).length === 1 && triggers['start'] === 'load') delete timeline['actionTriggers'];
}

/** Visits the document and every node under it, raw — `children` arrays all the way down (defs are children too). */
function forEachRawNode(doc: Record<string, unknown>, visit: (node: Record<string, unknown>) => void): void {
    const walk = (node: Record<string, unknown>): void => {
        visit(node);
        const children = node['children'];
        if (!Array.isArray(children)) return;
        for (const child of children) if (child && typeof child === 'object' && !Array.isArray(child)) walk(child as Record<string, unknown>);
    };
    walk(doc);
}

/** Renames one key inside a node's `effects.<effect>` bucket, value untouched; nothing to do when it is absent. */
function renameEffectKey(node: Record<string, unknown>, effect: string, from: string, to: string): void {
    const effects = readObjectProp(node, 'effects');
    const bucket = effects ? readObjectProp(effects, effect) : undefined;
    if (!bucket || bucket[from] === undefined) return;
    bucket[to] = bucket[from];
    delete bucket[from];
}

/** A node's `effects.clone.retime` block, when it has one. */
function retimeOf(node: Record<string, unknown>): Record<string, unknown> | undefined {
    const effects = readObjectProp(node, 'effects');
    const clone = effects ? readObjectProp(effects, 'clone') : undefined;
    return clone ? readObjectProp(clone, 'retime') : undefined;
}

/** 1.20 → 1.21, one node: `start` → `offset`; `timeCrop: [a, b]` → `inTime: a, outTime: b` (a malformed tuple is dropped). */
function upRetimeWindow(node: Record<string, unknown>): void {
    const retime = retimeOf(node);
    if (!retime) return;
    if (retime['start'] !== undefined) { retime['offset'] = retime['start']; delete retime['start']; }
    const crop = retime['timeCrop'];
    if (crop === undefined) return;
    delete retime['timeCrop'];
    if (Array.isArray(crop) && typeof crop[0] === 'number' && typeof crop[1] === 'number') {
        retime['inTime'] = crop[0];
        retime['outTime'] = crop[1];
    }
}

/** 1.21 → 1.20, one node: `offset` → `start`; a complete `inTime` / `outTime` pair → `timeCrop` (one alone was ignored). */
function downRetimeWindow(node: Record<string, unknown>): void {
    const retime = retimeOf(node);
    if (!retime) return;
    if (retime['offset'] !== undefined) { retime['start'] = retime['offset']; delete retime['offset']; }
    const inTime = retime['inTime'], outTime = retime['outTime'];
    delete retime['inTime'];
    delete retime['outTime'];
    if (typeof inTime === 'number' && typeof outTime === 'number') retime['timeCrop'] = [inTime, outTime];
}

/** Renames one preset VALUE of an `animator.timeline.actions` slot — in its word form or its settings' `behavior`. */
function renameActionValue(doc: Record<string, unknown>, slotKey: string, from: string, to: string): void {
    const animator = getAnimatorBlock(doc);
    const timeline = animator ? readObjectProp(animator, 'timeline') : undefined;
    const actions = timeline ? readObjectProp(timeline, 'actions') : undefined;
    if (!actions) return;
    if (actions[slotKey] === from) { actions[slotKey] = to; return; }
    const slot = readObjectProp(actions, slotKey);
    if (slot && slot['behavior'] === from) slot['behavior'] = to;
}

/** The 1.22 → 1.23 word renames per action slot (old → new); a slot's word or its `behavior` is renamed. */
const ACTION_WORDS_1_23: ReadonlyArray<readonly [slot: string, from: string, to: string]> = [
    ['start', 'restart', 'jumpToStart'],
    ['stop', 'reset', 'jumpToStart'], ['stop', 'rewind', 'animateToStart'],
    ['finish', 'reset', 'jumpToStart'], ['finish', 'rewind', 'animateToStart'],
    ['outOfView', 'reset', 'jumpToStart'],
];

/** The `animator.timeline.actions` block of a document, when there is one. */
function actionsBlockOf(doc: Record<string, unknown>): { timeline: Record<string, unknown>; actions: Record<string, unknown> } | undefined {
    const animator = getAnimatorBlock(doc);
    const timeline = animator ? readObjectProp(animator, 'timeline') : undefined;
    const actions = timeline ? readObjectProp(timeline, 'actions') : undefined;
    return timeline && actions ? { timeline, actions } : undefined;
}

/** The word a slot names — the string form, or its settings' `behavior`. */
function slotWordOf(actions: Record<string, unknown>, slot: string): string | undefined {
    const value = actions[slot];
    if (typeof value === 'string') return value;
    const settings = readObjectProp(actions, slot);
    return settings && typeof settings['behavior'] === 'string' ? settings['behavior'] : undefined;
}

/** 1.22 → 1.23: `completeIteration` folds into `stop: 'animateToEnd'` (an endless timeline's `finish` takes the old
 *  stop word), then every slot's word is renamed. */
function upActionWords(doc: Record<string, unknown>): void {
    const block = actionsBlockOf(doc);
    if (!block) return;
    const { timeline, actions } = block;
    const stop = readObjectProp(actions, 'stop');
    if (stop && stop['completeIteration'] !== undefined) {
        const completes = stop['completeIteration'] === true;
        delete stop['completeIteration'];
        if (completes) {
            const oldWord = typeof stop['behavior'] === 'string' ? stop['behavior'] : 'reset';
            if (timeline['iterations'] === 'infinite') actions['finish'] = oldWord;   // renamed below with the rest
            actions['stop'] = 'animateToEnd';
        } else if (Object.keys(stop).length === 1 && typeof stop['behavior'] === 'string') {
            actions['stop'] = stop['behavior'];                                       // the shortest spelling
        } else if (Object.keys(stop).length === 0) {
            delete actions['stop'];
        }
    }
    for (const [slot, from, to] of ACTION_WORDS_1_23) renameActionValue(doc, slot, from, to);
}

/** 1.23 → 1.22: the words renamed back; `stop: 'animateToEnd'` becomes `completeIteration` with the finish's way
 *  back as its word (`jumpToStart` when it holds). `stop: 'jumpToEnd'` stays — 1.22 has no spelling for it. */
function downActionWords(doc: Record<string, unknown>): void {
    const block = actionsBlockOf(doc);
    if (!block) return;
    const { actions } = block;
    if (slotWordOf(actions, 'stop') === 'animateToEnd') {
        const finish = slotWordOf(actions, 'finish');
        actions['stop'] = { behavior: finish === 'animateToStart' ? 'rewind' : 'reset', completeIteration: true };
    }
    for (const [slot, from, to] of ACTION_WORDS_1_23) renameActionValue(doc, slot, to, from);
}

/** Renames one `animator.timeline` key, value untouched; nothing to do when it is absent. */
function renameTimelineKey(doc: Record<string, unknown>, from: string, to: string): void {
    const animator = getAnimatorBlock(doc);
    const timeline = animator ? readObjectProp(animator, 'timeline') : undefined;
    if (!timeline || timeline[from] === undefined) return;
    timeline[to] = timeline[from];
    delete timeline[from];
}

/** Renames a field inside every `animator.timeline.actions` slot that is in its settings (object) form. */
function renameActionField(doc: Record<string, unknown>, from: string, to: string): void {
    const animator = getAnimatorBlock(doc);
    const timeline = animator ? readObjectProp(animator, 'timeline') : undefined;
    const actions = timeline ? readObjectProp(timeline, 'actions') : undefined;
    if (!actions) return;
    for (const key of Object.keys(actions)) {
        const slot = readObjectProp(actions, key);
        if (!slot || slot[from] === undefined) continue;
        slot[to] = slot[from];
        delete slot[from];
    }
}

/** 1.12 → 1.13: `actions.suspend` → `actions.outOfView`, the slot's content untouched. */
function upOutOfView(doc: Record<string, unknown>): void { renameActionSlot(doc, 'suspend', 'outOfView'); }
/** 1.13 → 1.12: the key back. */
function downOutOfView(doc: Record<string, unknown>): void { renameActionSlot(doc, 'outOfView', 'suspend'); }

/** Renames one `animator.timeline.actions` slot, content untouched; nothing to do when the slot is absent. */
function renameActionSlot(doc: Record<string, unknown>, from: string, to: string): void {
    const animator = getAnimatorBlock(doc);
    const timeline = animator ? readObjectProp(animator, 'timeline') : undefined;
    const actions = timeline ? readObjectProp(timeline, 'actions') : undefined;
    if (!actions || actions[from] === undefined) return;
    actions[to] = actions[from];
    delete actions[from];
}

/** 1.11 → 1.12: `actionTriggers.togglePlay` folded into `start` and `stop` — the two lists it always stood for. */
function upTogglePlay(doc: Record<string, unknown>): void {
    const animator = getAnimatorBlock(doc);
    const timeline = animator ? readObjectProp(animator, 'timeline') : undefined;
    const triggers = timeline ? readObjectProp(timeline, 'actionTriggers') : undefined;
    if (!triggers || triggers['togglePlay'] === undefined) return;
    const toggle = wireEventList(triggers['togglePlay']);
    for (const list of ['start', 'stop']) {
        const merged = wireEventList(triggers[list]);
        for (const event of toggle) if (!merged.includes(event)) merged.push(event);
        // the shortest spelling: one event is the word; an empty toggle leaves the list as it was
        if (merged.length > 0) triggers[list] = merged.length === 1 ? merged[0] : merged;
    }
    delete triggers['togglePlay'];
}

/** A wire event list — one event or several — as an array of its strings (anything else reads as empty). */
function wireEventList(value: unknown): Array<string> {
    if (typeof value === 'string') return [value];
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

/** 1.10 → 1.11: `triggers` → `actionTriggers`; in every action slot `transition` → `do`, collapsed to the word when alone. */
function upActionTriggersAndDo(doc: Record<string, unknown>): void {
    const animator = getAnimatorBlock(doc);
    const timeline = animator ? readObjectProp(animator, 'timeline') : undefined;
    if (!timeline) return;
    if (timeline['triggers'] !== undefined) {
        timeline['actionTriggers'] = timeline['triggers'];
        delete timeline['triggers'];
    }
    const actions = readObjectProp(timeline, 'actions');
    if (!actions) return;
    for (const key of Object.keys(actions)) {
        const slot = readObjectProp(actions, key);
        if (!slot) continue;
        if (slot['transition'] !== undefined) { slot['do'] = slot['transition']; delete slot['transition']; }
        const keys = Object.keys(slot);
        if (keys.length === 1 && keys[0] === 'do') actions[key] = slot['do'];
    }
}

/** 1.9 → 1.10 trigger list keys, `[1.9, 1.10]`. */
const TRIGGER_LISTS_1_10: ReadonlyArray<readonly [string, string]> = [
    ['playStart', 'start'], ['playStop', 'stop'], ['pauseStart', 'pause'], ['pauseStop', 'resume'],
];
/** 1.9 play keys → the 1.10 `actions` block they move into, `[1.9 key, action, field]`. */
const ACTION_KEYS_1_10: ReadonlyArray<readonly [string, string, string]> = [
    ['playStartAction', 'start', 'transition'], ['playStopAction', 'stop', 'transition'],
    ['completeIterationOnPlayStop', 'stop', 'completeIteration'], ['playFinishAction', 'finish', 'transition'],
    ['outOfViewAction', 'suspend', 'transition'],
];
/** 1.9 → 1.10 transition values that changed spelling. */
const TRANSITION_VALUES_1_10: ReadonlyArray<readonly [string, string]> = [['resume', 'continue'], ['jumpToEnd', 'jumpToFinished']];

/** 1.9 → 1.10: `triggers`, `actions`, `beforeStart` (see the step's `code`). */
function upTriggersAndActions(doc: Record<string, unknown>): void {
    const animator = getAnimatorBlock(doc);
    const timeline = animator ? readObjectProp(animator, 'timeline') : undefined;
    if (!timeline) return;
    const trigger = readObjectProp(timeline, 'trigger');
    if (trigger) {
        const triggers: Record<string, unknown> = {};
        for (const [from, to] of TRIGGER_LISTS_1_10) if (trigger[from] !== undefined) triggers[to] = trigger[from];
        timeline['triggers'] = triggers;
        delete timeline['trigger'];
    }
    const actions: Record<string, Record<string, unknown>> = {};
    for (const [key, action, field] of ACTION_KEYS_1_10) {
        const value = timeline[key];
        if (value === undefined) continue;
        const renamed = TRANSITION_VALUES_1_10.find(([from]) => from === value);
        (actions[action] ??= {})[field] = renamed ? renamed[1] : value;
        delete timeline[key];
    }
    if (Object.keys(actions).length > 0) timeline['actions'] = actions;
    if (timeline['showFirstFrameBeforePlayStart'] === true) timeline['beforeStart'] = 'firstFrame';
    delete timeline['showFirstFrameBeforePlayStart'];
}

/** 1.8 → 1.9: the trigger's event lists, the play keys on the timeline (see the step's `code`). */
function upPlaybackKeys(doc: Record<string, unknown>): void {
    const animator = getAnimatorBlock(doc);
    const timeline = animator ? readObjectProp(animator, 'timeline') : undefined;
    if (!timeline) return;
    if (timeline['direction'] !== undefined) {
        timeline['iterationDirection'] = timeline['direction'];
        delete timeline['direction'];
    }
    const fillMode = timeline['fillMode'];
    const finish = timeline['finish'];
    if (fillMode !== undefined || finish !== undefined) {
        const firstFrameBefore = fillMode === 'backwards' || fillMode === 'both';
        const holdAfter = (fillMode === undefined || fillMode === 'forwards' || fillMode === 'both') && finish !== 'reset';
        if (firstFrameBefore) timeline['showFirstFrameBeforePlayStart'] = true;
        if (!holdAfter) timeline['playFinishAction'] = 'reset';
        delete timeline['fillMode'];
        delete timeline['finish'];
    }
    const trigger = readObjectProp(timeline, 'trigger');
    if (!trigger) return;
    if (trigger['outOfView'] !== undefined) { timeline['outOfViewAction'] = trigger['outOfView']; }
    if (trigger['inViewThreshold'] !== undefined) { timeline['inViewThreshold'] = trigger['inViewThreshold']; }
    if (trigger['inViewDebounce'] !== undefined) { timeline['inViewDebounce'] = trigger['inViewDebounce']; }
    const start = trigger['start'];
    const hoverEnd = trigger['hoverEnd'] ?? 'pause';
    for (const key of Object.keys(trigger)) delete trigger[key];
    switch (start) {
        case 'hover':
            trigger['playStart'] = 'hoverIn';
            if (hoverEnd === 'pause') trigger['pauseStart'] = 'hoverOut';
            else if (hoverEnd === 'reset' || hoverEnd === 'reverse') {
                trigger['playStop'] = 'hoverOut';
                if (hoverEnd === 'reverse') timeline['playStopAction'] = 'rewind';
            }
            break;                                   // `continue`: the leave does nothing — not listed
        case 'click':
            trigger['playStart'] = 'click';
            trigger['pauseStart'] = 'click';            // the old toggle
            break;
        case 'manual':
            break;                                   // an empty block: nothing starts it
        default:
            trigger['playStart'] = 'load';              // `load`, or the old absent-start default
    }
}

/** 1.4 → 1.5: `animator.debugGlobalName` dropped, at either animator address. */
function upDropDebugGlobalName(doc: Record<string, unknown>): void {
    const animator = getAnimatorBlock(doc);
    if (animator) delete animator['debugGlobalName'];
}

/** 1.3 → 1.4: `timeline.trigger.finish` → `timeline.finish`, at either animator address. */
function upFinishToTimeline(doc: Record<string, unknown>): void {
    const animator = getAnimatorBlock(doc);
    const timeline = animator ? readObjectProp(animator, 'timeline') : undefined;
    const trigger = timeline ? readObjectProp(timeline, 'trigger') : undefined;
    if (!timeline || !trigger || trigger['finish'] === undefined) return;
    timeline['finish'] = trigger['finish'];
    delete trigger['finish'];
    if (Object.keys(trigger).length === 0) delete timeline['trigger'];
}

/** 1.6 ↔ 1.7 trigger words: `[1.6, 1.7]` key pairs and `start` values — renamed exactly, both ways. */
const TRIGGER_KEYS_1_7: ReadonlyArray<readonly [string, string]> = [
    ['mouseOut', 'hoverEnd'], ['offScreen', 'outOfView'], ['visibilityThreshold', 'inViewThreshold'], ['visibilityDebounce', 'inViewDebounce'],
];
const TRIGGER_STARTS_1_7: ReadonlyArray<readonly [string, string]> = [['mouseOver', 'hover'], ['none', 'manual']];

function renameTriggerWords(doc: Record<string, unknown>, up: boolean): void {
    const animator = getAnimatorBlock(doc);
    const timeline = animator ? readObjectProp(animator, 'timeline') : undefined;
    const trigger = timeline ? readObjectProp(timeline, 'trigger') : undefined;
    if (!trigger) return;
    for (const [older, newer] of TRIGGER_KEYS_1_7) {
        const [from, to] = up ? [older, newer] : [newer, older];
        if (trigger[from] === undefined) continue;
        trigger[to] = trigger[from];
        delete trigger[from];
    }
    for (const [older, newer] of TRIGGER_STARTS_1_7) {
        if (trigger['start'] === (up ? older : newer)) trigger['start'] = up ? newer : older;
    }
}

/** 1.6 → 1.7: the trigger words (see the step's `code`). */
function upTriggerWords(doc: Record<string, unknown>): void { renameTriggerWords(doc, true); }

/** 1.7 → 1.6: the exact inverse. */
function downTriggerWords(doc: Record<string, unknown>): void { renameTriggerWords(doc, false); }

const DIRECTIONS_1_8: ReadonlyArray<readonly [string, string]> = [['alternate-reverse', 'alternateReverse']];
const PHASES_1_8: ReadonlyArray<readonly [string, string]> = [['entry-crossing', 'entryCrossing'], ['exit-crossing', 'exitCrossing']];

/** Swaps `rec[key]` along `pairs` (`[older, newer]`): up older → newer, down newer → older. */
function swapValue(rec: Record<string, unknown>, key: string, pairs: ReadonlyArray<readonly [string, string]>, up: boolean): void {
    for (const [older, newer] of pairs) {
        if (rec[key] === (up ? older : newer)) { rec[key] = up ? newer : older; return; }
    }
}

function renameCamelCaseValues(doc: Record<string, unknown>, up: boolean): void {
    const animator = getAnimatorBlock(doc);
    const timeline = animator ? readObjectProp(animator, 'timeline') : undefined;
    if (!timeline) return;
    swapValue(timeline, 'direction', DIRECTIONS_1_8, up);
    const range = readObjectProp(timeline, 'range');
    for (const end of ['start', 'end']) {
        const point = range ? readObjectProp(range, end) : undefined;
        if (point) swapValue(point, 'phase', PHASES_1_8, up);
    }
}

/** 1.7 → 1.8: the three kebab-case values (see the step's `code`). */
function upCamelCaseValues(doc: Record<string, unknown>): void { renameCamelCaseValues(doc, true); }

/** 1.8 → 1.7: the exact inverse. */
function downCamelCaseValues(doc: Record<string, unknown>): void { renameCamelCaseValues(doc, false); }

/** 1.4 → 1.3: the exact inverse — the move loses nothing either way. */
function downFinishToTrigger(doc: Record<string, unknown>): void {
    const animator = getAnimatorBlock(doc);
    const timeline = animator ? readObjectProp(animator, 'timeline') : undefined;
    if (!timeline || timeline['finish'] === undefined) return;
    const trigger = (readObjectProp(timeline, 'trigger') ?? {}) as Record<string, unknown>;
    trigger['finish'] = timeline['finish'];
    timeline['trigger'] = trigger;
    delete timeline['finish'];
}

/** 1.2 → 1.3: `timeline.duration` → `timeline.outTime`, at either animator address. */
function upDurationToWindow(doc: Record<string, unknown>): void {
    const animator = getAnimatorBlock(doc);
    const timeline = animator ? readObjectProp(animator, 'timeline') : undefined;
    if (!timeline || timeline['duration'] === undefined) return;
    timeline['outTime'] = timeline['duration'];
    delete timeline['duration'];
}

/**
 * 1.1 → 1.2. `outAction` meant three different things depending on `startOn`, so it can only be
 * moved by reading both together.
 *
 * | 1.1 | 1.2 |
 * |---|---|
 * | `startOn: 'scrollIntoView'` + `outAction: X` | `offScreen: X`, and NO `start` — its default already means this |
 * | `startOn: 'mouseOver'` + `outAction: X` | `start: 'mouseOver'`, `mouseOut: X` |
 * | `startOn: 'click'` / `'load'` + `outAction` | the action is dropped; it was never read for those |
 * | `startOn: 'programmatic'` | `start: 'none'` |
 * | `scrollIntoViewThreshold: T` | `visibilityThreshold: T` — including an explicit `0`, which is no longer the default |
 * | `finishAction: X` | `finish: X` |
 */
function upTriggerTwoAxes(doc: Record<string, unknown>): void {
    const animator = doc['animator'];
    if (!animator || typeof animator !== 'object') return;
    const timeline = (animator as Record<string, unknown>)['timeline'];
    const holder = (timeline && typeof timeline === 'object' ? timeline : animator) as Record<string, unknown>;
    const trigger = holder['trigger'];
    if (!trigger || typeof trigger !== 'object') return;
    const t = trigger as Record<string, unknown>;

    const startOn = t['startOn'];
    const outAction = t['outAction'];
    delete t['startOn'];
    delete t['outAction'];

    if (startOn === 'scrollIntoView') {
        // The gate IS the default now, so the document says nothing about what starts it.
        if (outAction !== undefined) t['offScreen'] = outAction;
    } else {
        if (startOn === 'programmatic') t['start'] = 'none';
        else if (startOn !== undefined) t['start'] = startOn;
        // A hover document keeps its out action; a click or load document never read one.
        if (startOn === 'mouseOver' && outAction !== undefined) t['mouseOut'] = outAction;
        // Nothing said visibility should stop it, so 1.1 behaviour is kept explicitly.
        if (t['offScreen'] === undefined) t['offScreen'] = 'continue';
    }

    if (t['scrollIntoViewThreshold'] !== undefined) {
        t['visibilityThreshold'] = t['scrollIntoViewThreshold'];
        delete t['scrollIntoViewThreshold'];
    }
    if (t['finishAction'] !== undefined) {
        t['finish'] = t['finishAction'];
        delete t['finishAction'];
    }
}


/** What a conversion pass did, so a caller can report it. @public @advanced */
export interface PxWireConversionResult {
    /**
     * The document to read. A converted COPY when steps applied, otherwise the input itself,
     * unchanged and identical by reference — the caller's object is never mutated, so a failed
     * or partial conversion can never leave a half-migrated document behind.
     */
    readonly doc: unknown;
    /** The version found on the file, if any. */
    readonly from: PxWireVersion | undefined;
    readonly relation: PxWireVersionRelation;
    /** The steps actually applied, oldest first. Empty when nothing was needed. */
    readonly applied: ReadonlyArray<PxWireVersionStep>;
    /** Set only when the version could not be honored — never a refusal to render. */
    readonly advice?: string;
}

/** Which table to run, and what to bring the document up TO. @public @advanced */
export interface PxWireConversionOptions {
    /** The step table — the player's, or the editor's `meta.*` one. */
    readonly steps: ReadonlyArray<PxWireVersionStep>;
    /** The version the document should end up at. */
    readonly target: PxWireVersion;
    /** `true` for the EDITOR (compares and stamps `c`), `false` for the PLAYER (blind to it). */
    readonly readerReadsEditorPart: boolean;
}

/**
 * THE STEP ENGINE — one implementation, two tables.
 *
 * The player runs it over `PX_WIRE_STEPS`; the editor runs it a second time over its own
 * `meta.*` table, on the document the player pass returned. Keeping it one function is what
 * stops the two halves from drifting into two different ideas of what conversion means.
 *
 * It NEVER refuses and never throws:
 *   · unstamped   → nothing is assumed, nothing is converted; the file is read as it is.
 *   · newer / other generation → no step exists, so nothing is applied; `advice` says which way
 *                  to close the gap, and the caller renders whatever the schema could keep.
 *   · older       → the due steps run on a COPY. A step with no `up` is skipped; a step that
 *                  throws stops the chain, and the ORIGINAL comes back rather than a half-
 *                  converted one.
 * @public @advanced
 */
export function applyWireSteps(doc: unknown, cfg: PxWireConversionOptions): PxWireConversionResult {
    const from = readWireVersion(doc);
    const relation = compareWireVersion(from, cfg.target, cfg.readerReadsEditorPart);
    if (!from || relation !== PxWireVersionRelation.older) {
        return {
            doc, from, relation, applied: [],
            advice: wireVersionAdvice(relation, from, cfg.target, !cfg.readerReadsEditorPart),
        };
    }

    // Which steps this document actually needs, decided BEFORE anything is copied so the common
    // "older but nothing to do" case costs nothing. A step is due when the FILE is older than
    // what that step produces — the same comparison the reader itself uses.
    const due: Array<{ step: PxWireVersionStep; up: NonNullable<PxWireVersionStep['up']> }> = [];
    for (const step of cfg.steps) {
        const stepTo = parseWireVersion(step.to);
        if (!stepTo) continue;
        if (compareWireVersion(from, stepTo, cfg.readerReadsEditorPart) !== PxWireVersionRelation.older) continue;
        if (!step.up) continue;   // additive, or one-way with no code
        due.push({ step, up: step.up });
    }
    if (!due.length || !doc || typeof doc !== 'object') return { doc, from, relation, applied: [] };

    // Work on a COPY: a step that throws mid-way must not leave the caller's document
    // half-migrated, and callers routinely hold the parsed file for other purposes.
    const target = clonePlain(doc) as Record<string, unknown>;
    const applied: Array<PxWireVersionStep> = [];
    for (const { step, up } of due) {
        // One bad step degrades to "that step did not happen" — never to a failed open.
        try {
            up(target);
            applied.push(step);
        } catch {
            break;   // stop at the first failure: later steps assume this one ran
        }
    }
    if (!applied.length) return { doc, from, relation, applied: [] };
    // The document now speaks the target schema, so it says so.
    stampVersion(target, cfg.target, cfg.readerReadsEditorPart);
    return { doc: target, from, relation, applied };
}

/**
 * BRING A DOCUMENT UP TO THIS PLAYER'S SCHEMA — the `playerFixer` half of the pair.
 * Runs {@link applyWireSteps} over {@link PX_WIRE_STEPS}, touching nothing under `meta.*`.
 * @public @advanced
 */
export function convertWireDocument(doc: unknown): PxWireConversionResult {
    return applyWireSteps(doc, {
        steps: PX_WIRE_STEPS, target: PX_WIRE_VERSION, readerReadsEditorPart: false,
    });
}

/** A structural copy of a parsed JSON document. `structuredClone` where the runtime has it
 *  (every browser the player targets, and Node 17+), else a JSON round trip — the input is
 *  parsed wire data either way, so both are lossless for it. `structuredClone` refuses a Proxy
 *  (a Vue reactive document is one): the JSON round trip reads through it. */
function clonePlain<T>(value: T): T {
    const structured = (globalThis as { structuredClone?: (v: unknown) => unknown }).structuredClone;
    if (structured) {
        try { return structured(value) as T; } catch { /* a Proxy — fall through to the JSON copy */ }
    }
    return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Re-stamp a converted document with the version it now conforms to.
 *
 * A PLAYER pass moves `a.b` and PRESERVES the file's `c`: it did not touch `meta.*`, so it has
 * no business claiming the editor's extension moved with it. An EDITOR pass stamps all three.
 */
function stampVersion(doc: Record<string, unknown>, target: PxWireVersion, readerReadsEditorPart: boolean): void {
    const animator = getAnimatorBlock(doc);
    if (!animator) return;
    const previous = parseWireVersion(animator[PX_WIRE_VERSION_KEY]);
    animator[PX_WIRE_VERSION_KEY] = formatWireVersion({
        a: target.a, b: target.b,
        c: readerReadsEditorPart ? target.c : (previous ? previous.c : 0),
    });
}


// ═══════════════════════════════════════════════════════════
// DOWN-CONVERSION (task 6.7)
// ═══════════════════════════════════════════════════════════

/**
 * What an EXPLICIT down-conversion did. Unlike reading, this may refuse — it is an output the
 * user asked for ("save for an older player"), and handing back a file that silently lacks what
 * the older schema cannot say would be worse than saying no.
 * @public @advanced
 */
export type PxWireDowngradeResult =
    | { readonly ok: true; readonly doc: unknown; readonly applied: ReadonlyArray<PxWireVersionStep> }
    | { readonly ok: false; readonly reason: string; readonly blocking: ReadonlyArray<PxWireVersionStep> };

/** Which table to walk BACK through, from the version the document is at to the one wanted. @public @advanced */
export interface PxWireDowngradeOptions {
    readonly steps: ReadonlyArray<PxWireVersionStep>;
    /** The version the document must end up at. */
    readonly target: PxWireVersion;
    /** `true` for the editor table (`c` steps), `false` for the player table (`b` steps). */
    readonly readerReadsEditorPart: boolean;
}

/**
 * BRING A DOCUMENT DOWN TO AN OLDER SCHEMA — only when EVERY step in between can be undone.
 *
 * All or nothing: if even one step on the way back has no `down` (the shape rework never will —
 * its old shell had one clock and cannot express per-parameter animation), the whole request is
 * refused and the reason names those steps. A partial downgrade is never produced, and the
 * caller's document is never mutated — the work happens on a copy.
 * @public @advanced
 */
export function applyWireStepsDown(doc: unknown, cfg: PxWireDowngradeOptions): PxWireDowngradeResult {
    const from = readWireVersion(doc);
    if (!from) {
        return { ok: false, blocking: [], reason: 'The document carries no version, so there is nothing to convert down from.' };
    }
    const relation = compareWireVersion(from, cfg.target, cfg.readerReadsEditorPart);
    if (relation === PxWireVersionRelation.otherGeneration) {
        return {
            ok: false, blocking: [],
            reason: 'Schema ' + formatWireVersion(from) + ' and ' + formatWireVersion(cfg.target)
                + ' are different generations; no conversion bridges them.',
        };
    }
    // Already at (or older than) the target: nothing to undo.
    if (relation !== PxWireVersionRelation.newer) return { ok: true, doc, applied: [] };

    // Every step whose RESULT is newer than the target must be undone, newest first.
    const toUndo: Array<PxWireVersionStep> = [];
    for (const step of cfg.steps) {
        const stepTo = parseWireVersion(step.to);
        if (!stepTo) continue;
        if (compareWireVersion(stepTo, cfg.target, cfg.readerReadsEditorPart) !== PxWireVersionRelation.newer) continue;
        if (compareWireVersion(stepTo, from, cfg.readerReadsEditorPart) === PxWireVersionRelation.newer) continue;
        toUndo.push(step);
    }
    toUndo.reverse();

    // Additive steps need no `down`: an older reader simply ignores what they added.
    const blocking = toUndo.filter(s => s.kind === PxWireStepKind.converted && !s.down);
    if (blocking.length) {
        return {
            ok: false, blocking,
            reason: 'Cannot convert down to ' + formatWireVersion(cfg.target) + ': '
                + blocking.map(s => s.from + ' → ' + s.to + ' (' + schemaChangeRef(s.code) + ')').join('; ')
                + ' cannot be undone.',
        };
    }

    const target = clonePlain(doc) as Record<string, unknown>;
    const applied: Array<PxWireVersionStep> = [];
    for (const step of toUndo) {
        if (!step.down) continue;   // additive
        try {
            step.down(target);
            applied.push(step);
        } catch (e) {
            // Output path: a half-downgraded file is exactly what this function exists to avoid.
            return {
                ok: false, blocking: [step],
                reason: 'Undoing ' + step.from + ' → ' + step.to + ' failed: ' + String(e),
            };
        }
    }
    stampVersion(target, cfg.target, cfg.readerReadsEditorPart);
    return { ok: true, doc: target, applied };
}

/** Down-convert through the PLAYER table only — `meta.*` is untouched, as on the way up. @public @advanced */
export function downgradeWireDocument(doc: unknown, target: PxWireVersion): PxWireDowngradeResult {
    return applyWireStepsDown(doc, { steps: PX_WIRE_STEPS, target, readerReadsEditorPart: false });
}
