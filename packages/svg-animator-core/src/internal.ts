/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// ============================================================================
// @pixodesk/svg-animator-core/internal — NOT a public API.
//
// Everything here is `@internal`: exported so the Pixodesk editor and the sibling player
// packages stay in lockstep with the player, and for no other reason. It may change in any
// release, with no note and no deprecation. If you are not this repository, import from
// `@pixodesk/svg-animator-core` instead.
//
// These names are ALSO still on the main entry for this release, so the editor keeps working
// against the published package until it moves across. The next release drops them from there.
// ============================================================================

export { PX_LOOP_JUMP_SHIFT_MS, mergeStaticTransformIntoAnimDef } from './animation/PxDefinitions';
export { channelKindOf, mapChannelKeyframes, movesAlongPath, type PxChannelLerp } from './animation/PxRuntimeChannel';
export { authorCompiledAnimations, toAuthoredAnimation } from './animation/PxAuthoredAnimation';
export { anyPropertyAnimationSchemaOf } from './format/PxAnimatorTypes';
export { compileAnimation, compileAnimationDefinition, compileAnimationsInTree, type PxCompileContext } from './animation/PxDefinitions';
export { unsupportedPathCommandsOf, validatePathCommands } from './animation/PxDefinitions';
export { diffInEffect } from './effects/PlayerEffectsUtil.visualModel';
export { createPathSampler } from './effects/text/pathSampler';
export { layoutGlyphTextChars, materializeGlyphText, materializeGlyphTextAlongPath } from './effects/text/textGlyphsEffect';
export type { PxGlyphCharBox, GlyphFactory, GlyphFontsInput, GlyphMotion, GlyphPaint, GlyphPathProps, GlyphTextNode, GlyphVisibility } from './effects/text/textGlyphsEffect';
export { extendedPathForBrowser } from './effects/text/textPathEffect';
export { PX_ANIM_ATTR_NAME, PX_DOCUMENT_ATTR_NAME, PX_TEXT_CONTENT_ATTR, PX_DEFAULT_ITERATIONS, PX_DEFAULT_UNITS_PER_EM } from './format/PxAnimatorConstants';
export type { PxAnimatable } from './format/PxAnimatorTypes';
export { diagnoseDocument, reportDocumentDiagnostics, reportDocumentProblems } from './format/PxDocumentDiagnostic';
// Stage-stamp plumbing for players that derive a doc from a prepared one without touching its config.
export { carryPrep } from './format/PxAnimatorConstants';
// Wire `timeline` → runtime view (review §17a: renamed from flattenAnimatorTimeline, demoted from the
// main entry) — public code reads the view through `getAnimatorConfig` / `prepareDocument`.
export { resolveAnimatorTimeline } from './format/PxAnimatorConstants';
export { actionTargetOf, type PxActionTarget } from './format/PxAnimatorConstants';
// a step's KEY inside the player, material by name (1.35)
export { flowStepKey, flowStepOfKey, describeFlowStepKey, flowEntryKey, flowEntryOfKey, flowEntryKeyOfRef, flowsPlayedIn, isFlowPlayedAround, materialKey, flowStepKeysOf, flowStepKeyOfRef, flowStepRefsOf, timelineByName, segmentByName, playedFlowOf, lonePlayedTimelineOf, writesFlow, streamsOfFlow, isTimelineStream, timelineStreamsOf, type PxStepStream, streamKey, flowSettingsOf, flowsWithSettings, ownFlowOf, PX_FLOW_SETTING_KEYS } from './format/PxAnimatorConstants';
export { timelinesOf, drivenPlayheadMs, drivenSmoothingMs, type PxTimelineInfo } from './playback/PxTimelineWindows';
// Our camelCase values spelled the browser's way, where a player hands them to CSS / WAAPI (review §25).
export { cssPlaybackDirection, cssRangeOfMoment, clampShare, type PxCssPlaybackDirection, type PxCssRangeName, type PxScrollMomentSettings, type PxScrollSettings } from './format/PxAnimatorConstants';
// A motion-path segment table — owned by whoever evaluates segments repeatedly (an animator, a compile).
export { createMotionPathSegments } from './materialize/PxMotionPath';
export { PxNormalizedPathValueSchema } from './format/PxAnimatorTypes';
export { legacyAnimatorOf } from './format/PxDocStage';
export type { MotionPathSegments } from './materialize/PxMotionPath';
// The bump-site string (review §16): public code reads `PX_WIRE_VERSION` / `formatWireVersion`.
export { PX_WIRE_SCHEMA_VERSION } from './version/PxSchemaVersion';
// The narrow document checkers (review §15): `validateDocument` on the MAIN entry is the one
// public answer; these are the plumbing it is built from, for players and the editor.
export { isValidPxDocument, validateDeprecatedTransformChannels, validateEasingRefs, validateNodeEffects, validateVersionStamp } from './format/PxAnimatorTypes';
export type { PxMaterializeAllOptions } from './materialize/PxAnimatorMaterializeAll';
export { prepareDocumentForRender } from './pipeline/PxPrepareDocument';
export { renderPxTree } from './render/PxRenderTree';
export type { PxElementFactory, PxElementSpec } from './render/PxRenderTree';
export { materializeMotionPathInPropAnim } from './materialize/PxMotionPath';
export { createDiagnostics } from './playback/PxDiagnostics';
export { isScrollTimeline, scrollDefaultMoments, scrollMomentFor, scrollMomentU, scrollOffsetProgress, scrollProgressOfPasses, scrollRepeatPx, scrollResolveAxis, scrollSmoothedStep, scrollTotalDurationMs, scrollViewProgress } from './playback/PxScrollMath';
// An element or a ref in `timelineOptions.follows`, taken out before the merge — web, React and Vue share the rule.
export { takeFollowedOut, type PxFollowedTakenOut } from './playback/PxAnimatorConfigPatch';
export { PX_UNKNOWN_KEY_ERROR } from './schema/PxSchema';
export { PX_VALIDATION_ROOT_SEGMENT } from './format/PxAnimatorTypes';
export { PX_COLOR_ATTR_NAMES, PX_DEFAULT_DURATION_MS, PX_PCT_BASED_ATTR_NAMES, PX_STYLE_ATTR_NAMES, PX_TRANSFORM_FN_NAMES, bezierToSvgPath, camelCaseToKebabWordIfNeeded, clamp, composeTransformParts, parseColor, cubicBezier, kebabToCamelCaseWord, reverseEasing, splitEasing, subdivideCubicBezier, toRGBA } from './util/PxAnimatorUtil';
export { deepClone, generateUniqueId } from './util/PxIdUtil';
export { deepEquals } from './util/PxDeepEquals';
export { PX_CSS_ONLY_STYLE_PROPS, PX_DISALLOWED_SVG_TAGS_LOWER, sanitizeAttributeValue } from './util/PxNodeProps';
export { schemaFieldUniverse } from './version/PxSchemaFieldUniverse';
export { diffFieldUniverse, planSchemaRelease, releaseLogProblems } from './version/PxSchemaRelease';

// Variables — the plumbing the players and the editor share
export { resolveVariableBindings, isKeyframeSite, isTimelineSettingSite, isTimelineCurrentTimeSite, timelineIndexOfSite, PX_TIMELINE_FORMULA_KEYS, PX_FLOW_FORMULA_KEYS, isPerFrameVariable, isShowOneChildPositionSite, transformByPartOf, isDirectWriteTransformPartSite, transformPartWrapperKey, transformPartWrapperKeys, PX_TRANSFORM_PART_MARK, PX_VARIABLE_NODE_MARK, PX_SHOW_ONE_CHILD_POSITION_MARK, PX_CSS_DELIVERABLE_PROPERTIES, PX_PREDEFINED_VARIABLES, PX_PREDEFINED_PREFIX, PX_RANDOM_BASE_DEFAULT, nodeKeyOf, bindingPlaceOf, nodeAtPath, isDirectWriteSite, cssDeliverableKey, cssVarValue, firstKeyframeValue, isAnimatedVariableValue, isVariableValue, variableDefaultFits, predefinedVariableOf, viewBoxCenterOf } from './variables/PxVariableBindings';
export type { PxResolveBindingsOptions, PxPredefinedDefinition } from './variables/PxVariableBindings';
export { domAttributeOf } from './render/PxRenderTree';
// a bound `transformBy` part written straight to its wrapper by the web player (no rebuild)
export { transformByPartWrapperTransform } from './effects/transform/transformationEffect';
export { TransformPart } from './effects/shared/transformParts';

/** The 1.28 amendments (2026-11-15, 2026-11-20): bring a document stamped 1.28 in an older spelling over to the
 *  current one — for a writer converting its own files once. Run in this order. @internal */
export { upTimelineAndElementWords, upTimelinesStatesAndActions, upFlowWords } from './version/PxWireVersion';

// The components' `state` prop (2026-11-20; `segment` 2026-11-15): the lever between a component and the player it builds.
export { createFlowLever, createRunLever } from './playback/PxFlows';
export type { PxFlowLever, PxFlowHolder, PxRunLever } from './playback/PxFlows';

// What every platform's player does alike — a platform brings the events, the measuring and a step's playback
export { createVisibilityGate, isGated } from './playback/PxVisibilityGate';
export type { PxGateHost, PxVisibilityGate, PxVisibilityMeter } from './playback/PxVisibilityGate';
export { reportTriggerProblems, stepsViewOf, wireMoves, wirePlayerActions, wireTriggers } from './playback/PxActionWiring';
export type { PxActionHost, PxPlaySegmentRequest, PxStepsView, PxTriggerWiringOptions } from './playback/PxActionWiring';
export { createFlowPlayback, flowPlaybacksOf, isClocked } from './playback/PxFlowPlayback';
export type { PxFlowEar, PxFlowPlayback, PxPlaybackPresser } from './playback/PxFlowPlayback';
export { createUnitSwitch, flowStepInfoOf, PxStreamPresence, wireUnits } from './playback/PxUnitSwitch';
export type { PxUnitAtWork, PxUnitSwitchOptions, PxUnitWiringOptions } from './playback/PxUnitSwitch';
export { areUnitsNeverTogether, isOneTimelineFlow, leadUnitOf } from './playback/PxUnits';
export { createFlowHandles } from './playback/PxFlowHandles';
export type { PxFlowsAtWork, PxStreamAtWork } from './playback/PxFlowHandles';
export { createDrivenPlayheads } from './playback/PxDrivenPlayheads';
export type { PxDrivenPlayheads } from './playback/PxDrivenPlayheads';
// the editor writes a constant `variable.set` value plain (1.49)
export { bindingUsesFunctions } from './variables/PxFormula';
