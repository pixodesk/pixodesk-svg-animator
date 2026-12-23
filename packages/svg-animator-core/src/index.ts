/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// ============================================================================
// @pixodesk/svg-animator-core — platform-neutral animator core.
// Schema, document types, interpolation, materializers (effects → plain JSON),
// sampling, and the adapter-driven frame-loop engine. No DOM: this package
// compiles without the "dom" lib and is shared by the web and React Native
// players.
// ============================================================================

// Schema toolkit

export { px, schemaKeys, describeSchema, PxSchemaCastError } from './schema/PxSchema';
export {
    PX_WIRE_VERSION_KEY,
    PX_WIRE_VERSION,
    PX_WIRE_BASELINE_VERSION,
    PX_WIRE_STEPS,
    PxWireVersionRelation,
    parseWireVersion,
    formatWireVersion,
    readWireVersion,
    compareWireVersion,
    wireVersionAdvice,
    convertWireDocument,
    applyWireSteps,
    downgradeWireDocument,
    PxWireStepKind,
} from './version/PxWireVersion';
export { PxSchemaChangeCode, schemaChangeRef } from './version/PxSchemaChangeCode';
export type {
    PxWireVersion,
    PxWireVersionStep,
    PxWireConversionResult,
    PxWireConversionOptions,
} from './version/PxWireVersion';
export type { PxInfer, PxSchema, PxAnySchema, PxSchemaDesc, PxValidationContext, PxValidationFinding, PxRemoveIndex, PxCastResult } from './schema/PxSchema';
export type { PxValidationResult } from './format/PxAnimatorTypes';
export { PxValidationFindingKind } from './schema/PxSchema';

// Wire-format schemas
export { toPxDocument, isCompiledAnimation, PxDocumentSchema, PxAnimatorConfigSchema, PxAnyPropertyAnimationSchema, PxAttrValueSchema, PxBezierPathSchema, PxCompiledAnimationSchema, PxCubicBezierSchema, PxEasingSchema, PxStepEasingSchema, PxRgbaSchema, PxDefinitionsSchema, PxElementAnimationSchema, PxKeyframeSchema, PxKeyframeValueSchema, PxLoopSchema, PxNodeBaseSchema, PxNodeSchema, PxPropertyAnimationSchema, PxSvgNodeRootSchema, PxTransformPartsSchema, PxActionsSchema, PxTriggerEventFilterSchema, PxTriggerEventObjectSchema, PxFlowStepSchema, PxFlowSchema, PxActionEntrySchema, PxActionWhenSchema, PxTimelineTrackSchema, PxWhenFinishedSchema, PxTimelineSchema, PxTimeTimelineSchema, PxTransformValueSchema } from './format/PxAnimatorTypes';
export { PxTimelineEngine, PxCloneOmit, PxTimelineEngineSetting, PX_PLAYBACK_DEFAULTS, PX_TRANSFORM_PART_KEYS, PX_DEFAULT_ID, PX_DEFAULT_TIMELINE } from './format/PxAnimatorConstants';

// Document / model types
export type { PxDocument, PxDocumentJson, PxAnimationDefinition, PxAnimationPlayerApi, PxTimelineControls, PxEngineCallbacks, PxAnimatorConfig, PxAnimatorRuntimeConfig, PxBezierPath, PxBinding, PxDefinitions, PxElementAnimation, PxGlyph, PxGlyphFont, PxKeyframe, PxLoop, PxNode, PxPropertyAnimation, PxAnyPropertyAnimation, PxCompiledAnimation, PxCompiledKeyframe, PxCubicBezier, PxEasing, PxStepEasing, PxPathValue, PxRgba, PxScrollMomentWire, PxScrollLastMomentWire, PxHoldOnScreen, PxSvgNode, PxTimeline, PxTransformParts, PxActions, PxTriggerEventFilter, PxTriggerEventObject, PxFlowStep, PxFlow, PxActionEntry, PxActionRule, PxConditionRule, PxActionWhen, PxActionArgs, PxTimelineActionArgs, PxStopActionArgs, PxGoToActionArgs, PxFlowStepActionArgs, PxTimelineTrack, PxActionsInput, PxTransformValue, PxRunListProps } from './format/PxAnimatorTypes';
// VALUE exports, not `export type`: each wire enum is a const namespace AND the string type
// derived from it under the same name (review §2.7), so a consumer gets both `PxTriggerEvent.click`
// and `start?: PxTriggerEvent` from one import.
export { PxFillMode, PxStopPlaybackBehavior, PxWhenFinished, PxOutOfViewBehavior, PxWhenIdle, PxPlaybackDirection, PxTriggerEvent, PxStepEvent, PxPlayback, PxFlowAction, PxTimelineAction, PxVariableAction, PxTransitionStart, PxSameAttribute, PxTransitionStepState, PxNextStepStart, PxIfInterrupted } from './format/PxAnimatorConstants';

// Variables (schema 1.27) — declared in `definitions.variables`, read by `"=name"` / `"=…"` bindings
export { PxVariableType } from './format/PxAnimatorConstants';
export { PxVariableDefinitionSchema, PxTellPage } from './format/PxAnimatorTypes';
export type { PxVariableDefinition } from './format/PxAnimatorTypes';
export { isBindingText, isVariableName } from './variables/PxFormula';
export type { PxVariableValue } from './variables/PxFormula';
export { PxPredefinedVariable, variableValueFits } from './variables/PxVariableBindings';
export type { PxVariablesApi, PxVariablesOptions } from './variables/PxVariablesRuntime';
export { PX_VARIABLE_ATTR_PREFIX, variableValueFromText, variableValueText } from './variables/PxVariablePage';

export { getBindings, getChildren, getDefinitions } from './format/PxAnimatorConstants';
export { getAnimatorConfig, isPxDocument, nestAnimatorTimeline } from './format/PxAnimatorConstants';

// Utils (string/color/easing/bezier math)

// Document id regeneration (fresh ids + rewritten internal refs)
export { generateNewIds } from './util/PxIdUtil';

// Motion-along-path materializer (sampling)

// `<use>` instance materializer

// Single-call materialization pipeline (effects → loops → motion-path → use)
export { materializeAllInTree } from './materialize/PxAnimatorMaterializeAll';

// The staged lowering pipeline: current → resolved → plain, stamped on the result
export { prepareDocument } from './pipeline/PxPrepareDocument';
export type { PxPrepareOptions } from './pipeline/PxPrepareDocument';
export { PxDocStage, documentStage } from './format/PxDocStage';
export type { PxPreparedDocument } from './format/PxDocStage';

// Engine wiring for player authors — the time contract, control rules, runtime form, adapter — is on
// `@pixodesk/svg-animator-core/engine` (src/engine.ts).

// The ONE diagnostics channel every player reports through (review §5)
export { PxDiagnosticCode } from './playback/PxDiagnosticCode';
export { PxDiagnosticKind } from './playback/PxDiagnostics';
export type { PxDiagnostic, PxDiagnostics, PxDiagnosticsConfig } from './playback/PxDiagnostics';

// The shapes every framework component shares (review §9) — one definition, three aliases.
export type { PxAnimationPlayerHandle, PxAnimationPlayerCallbacks, PxPlaybackListeners, PxFlowStepProps } from './format/PxAnimatorTypes';
export type { PxPlaybackOverride, PxPlaybackOverrideInput, PxTimelineTiming, PxPlaybackOverrideResult } from './playback/PxAnimatorConfigPatch';
export type { PxCommonControlProps } from './format/PxAnimatorConstants';

// Element-creation factory + glyph-text materializer

// Player-effects materializer + visual-model diff harness
export { materializeNodeEffects } from './effects/PlayerEffectsUtil';

// Effects schemas + walker validator
export {
    PxClipPathEffectSchema,
    PxCloneEffectSchema,
    PxEffectsSchema,
    PxFillGradientEffectSchema,
    PxGradientStopSchema,
    PxMaskedByEffectSchema,
    PxRepeaterEffectSchema,
    PxRetimeEffectSchema,
    PxScrollTimelineSchema,
    PxScrollMomentSchema,
    PxScrollPlaceSchema,
    PxScrollScrolledSchema,
    PxScrollScrolledBySchema,
    PxScrollLastMomentSchema,
    PxScrollLineSchema,
    PxHoldOnScreenSchema,
    PxTextPathEffectSchema,
    PxTextEffectSchema,
    PxShowEffectSchema,
    PxTimelineActionArgsSchema,
    PxStopActionArgsSchema,
    PxGoToActionArgsSchema,
    PxFlowStepActionArgsSchema,
    PxShowWhenSchema,
    PxShowOneChildEffectSchema,
    PxShowOneChildWhenSchema,
    PxTimelineSegmentSchema,
    PxFlowStepRefSchema,
    PxTimelineSegmentRefSchema,
    PxStorySchema,
    PxPlayByDefaultSchema,
    PxPlayStoryByDefaultSchema,
    PxPlayFlowByDefaultSchema,
    PxPlayTimelineByDefaultSchema,
    PxPlaySegmentActionArgsSchema,
    PxVariableSetActionArgsSchema,
    PxStepTransitionSchema,
    PxJumpTransitionSchema,
    PxBindingSchema,
    PxTransformByEffectSchema,
    PxStrokeTrimEffectSchema,
    validateDocument,
} from './format/PxAnimatorTypes';
export { applyAnimatorConfig, mergeAnimatorConfig } from './playback/PxAnimatorConfigPatch';
export type { PxTriggerEvents, PxTriggerEventEntry, PxActionEvent } from './format/PxAnimatorConstants';
export type { PxFlowControls, PxFlowMoveOptions } from './playback/PxFlows';
export type { PxActionName } from './format/PxAnimatorConstants';
export type { PxPlayExecutor } from './format/PxAnimatorTypes';
export { PxPlaybackState, PxTriggerAction, PxTriggerList, PxTriggerIssueKind } from './format/PxAnimatorConstants';
export type { PxRecursivePartial, PxAnimatorConfigPatch, PxAnimatorConfigMergeResult, PxTimelineOptions } from './playback/PxAnimatorConfigPatch';
export { PxEasingType, PxGradientSpreadMethod, PxGradientType, PxLoopDirection, PxLoopRepeatAt, PxStrokeTrimSubPaths, PxUnits, PxMaskType, PxPathOverflow, PxLengthAdjust, PxTextPathMethod, PxTextPathSpacing } from './format/PxAnimatorConstants';
// The remaining wire enums (review §2.7). `PxFillMode` / the transition enums (`PxStopPlaybackBehavior` · `PxWhenFinished` · `PxOutOfViewBehavior` · `PxWhenIdle`) /
// `PxPlaybackDirection` / `PxTriggerEvent` are exported above and must NOT be repeated here —
// one export per identifier.
export {
    PxAlongPathMode,
    PxHoldAt,
    PxScrollAxis,
    PxScrollFollows,
    PxScrollLine,
    PxScrollMoment,
    PX_SCROLL_MOMENT_ORDER,
    followsElement,
    scrollLineShare,
} from './format/PxAnimatorConstants';
export type {
    PxEffects,
    PxShowEffect,
    PxShowOneChildEffect,
    PxTimelineSegment,
    PxFlowStepRef,
    PxTimelineSegmentRef,
    PxStory,
    PxPlayByDefault,
    PxPlaySegmentActionArgs,
    PxVariableSetActionArgs,
    PxTimelineHandle,
    PxStepTransition,
    PxJumpTransition,
    PxFlowStepView,
    PxVec2,
} from './format/PxAnimatorTypes';

// Loop snap-back gap — the editor imports this so both sides stay in lockstep.
