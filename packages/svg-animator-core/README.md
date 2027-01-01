# animator-core

> 📖 Full user guide: [docs/format/README.md › Core library](../../docs/format/README.md#core-library--pixodesksvg-animator-core) · [all docs](../../README.md#documentation)

[![CI](https://github.com/pixodesk/pixodesk-svg-animator/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/pixodesk/pixodesk-svg-animator/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

Platform-neutral core of the Pixodesk SVG animator: the document schema, the
effect materializers, the interpolation engine and the path sampler — with **no
DOM dependency at all**. It is what every player shares, so the web player and
the React Native player produce identical values from the same document.

# 🚧 **Status - This project is currently under development.**

## Do I need this package?

Usually **no**. If you just want to play an animation, install a player:

<!-- px-check off the package list, prose -->
| You are building for | Install |
|---|---|
| Browser (vanilla JS) | [`@pixodesk/svg-animator-web`](../svg-animator-web/README.md) |
| React | [`@pixodesk/svg-animator-react`](../svg-animator-react/README.md) |
| Vue | [`@pixodesk/svg-animator-vue`](../svg-animator-vue/README.md) |
| React Native | [`@pixodesk/svg-animator-rn`](../svg-animator-rn/README.md) 🧪 |

Each of those depends on this package and re-exports what you need.

Install it **directly** when you want to work with documents rather than play
them — validating them, transforming them, flattening them for a renderer of
your own, or computing values at a given time without rendering anything.

```bash
npm install @pixodesk/svg-animator-core
```

## Why it exists

A player has to answer two very different questions:

1. **What should be on screen at time _t_?** — schema, effects, easing,
   interpolation, path sampling. Pure computation, identical on every platform.
2. **How do I put it there?** — DOM elements, WAAPI, `react-native-svg`.
   Platform-specific.

Everything in category 1 lives here. The package compiles without the TypeScript
`dom` library, so a stray `document` reference is a build error rather than a
runtime crash on a non-browser platform.

## What's inside

<!-- px-check exports @pixodesk/svg-animator-core partial -->
| Area | Exports |
|---|---|
| **Schema & types** | `PxDocumentSchema`, `PxNodeSchema`, `PxEffectsSchema`, … plus every `Px*` TypeScript type and the `px` schema builder |
| **Validation** | `validateDocument` (the whole document, strict), `isPxDocument`, `isValidPxDocument`, `validateNodeEffects` |
| **Materializers** | `materializeAllInTree`, `materializeNodeEffects` |
| **Interpolation** (`/engine`) | `calcAnimationValues`, `normalizeBindings` (typed runtime channels: `PxRuntimeAnimation`, `PxValueKind`) |
| **Sampling / geometry** | `createPathSampler`, bezier helpers, `cubicBezier`, `splitEasing` |
| **Variables** | `PxVariableType`, `PxVariableDefinitionSchema`, `PxPredefinedVariable`, `isVariableName`, `isBindingText`, `variableValueFits`, `variableTakes` |
| **Text** | `materializeGlyphText`, `layoutGlyphTextChars`, `extendedPathForBrowser` |
| **Node helpers** | `toDomProps` (`/engine`), `sanitizeAttributeValue`, `generateNewIds` |
| **Playback engine** (`/engine`) | `createAdapterSvgAnimationPlayer` + the `PxPlatformAdapter` interface, the time contract, the component control rules |
| **Wire enums** | `PxTimelineEngine` / `PxTimelineEngineSetting`, `PxTriggerEvent`, `PxFlowAction`, `PxTransitionStart`, `PxSameAttribute`, `PxTransitionStepState`, `PxNextStepStart`, `PxIfInterrupted`, `PxStopPlaybackBehavior`, `PxWhenFinished`, `PxOutOfViewBehavior`, `PxWhenIdle`, `PxFillMode`, `PxPlaybackDirection`, `PxScrollFollows`, `PxScrollMoment`, `PxScrollAxis`, `PxScrollLine`, `PxHoldAt`, `PxAlongPathMode`, `PxLoopRepeatAt`, `PxLoopDirection`, `PxStrokeTrimSubPaths`, `PxMaskType`, `PxCloneOmit`, `PxUnits`, `PxGradientType`, `PxGradientSpreadMethod`, `PxPathOverflow`, `PxLengthAdjust`, `PxTextPathMethod`, `PxTextPathSpacing` — every two-or-more-way wire selector is a named enum, not a bare string. Each is a const namespace AND the string type derived from it under the same name, so `PxTriggerEvent.click` and `event: PxTriggerEvent` come from one import |

### Validating a document

`isPxDocument(json)` is the cheap shallow gate (is this a Px document at all?);
`isValidPxDocument(json)` runs the full schema. For per-field diagnostics, call a schema's
`isValid` with a context:

```ts
import { PxDocumentSchema, type PxValidationContext } from '@pixodesk/svg-animator-core';

const ctx: PxValidationContext = { errors: [], warnings: [], strict: true };
const ok = PxDocumentSchema.isValid(doc, ctx, []);
if (!ok) console.error(ctx.errors);   // ["children[0].effects.strokeTrim.range: …", …]
```

**Two modes, two different questions:**

<!-- px-check off validation modes, prose -->
| mode | question it answers | undeclared keys |
|---|---|---|
| default (`strict` absent/false) | *is this document repairable?* — what `sanitize` would accept | ignored, so unknown future fields stay forward-compatible |
| `strict: true` | *is this document well-formed?* — the wire shape locked to its schema | reported as errors on closed objects |

Use default in production readers and `strict` in tests and tooling. Two notes on strict, both
deliberate: it reaches **inside unions** (a union member is checked in the caller's mode, though its
per-branch errors are not reported unless every branch fails), and it **ignores keys whose value is
`undefined`** — those cannot survive `JSON.stringify`, so strict judges the document rather than the
in-memory object that produced it.

### The schema the format is written in

Nothing above is validated by hand. Every block of the format has a runtime schema built with the
`px` schema builder, and `validateDocument` walks those. You can walk them too: `describeSchema`
turns any schema into a plain description — keys, types, and whether each is optional — which is
how this repo generates its published `SCHEMA.json`, and `schemaKeys` lists just the keys.

The schema also says **what a field means when a document leaves it out**. Every optional choice
states its default there (`px.enum([...], x)`, `px.number(x)`) and every object schema offers the
stated ones as a typed `defaults` property: `PxFlowSettingsSchema.defaults.whenStopped` is `jumpToStart`,
`PxTextPathEffectSchema.defaults.pathOverflow` is `extend`, `PxFlowSettingsSchema.defaults.inViewDebounce`
is 150 ms. Only stated fields are keys of it, so asking for a field whose absence simply means
"unset" (such as `clone.without`), or for a key the schema has renamed, does not compile. Every
reader takes the value from there rather than restating it: the player normalises an absent field
to it, and the Pixodesk editor defaults its model to it, so the two can never disagree about a
field neither of them was given. `PxTimelineSchema` is a union of the two timeline kinds — the clock and the scroll;
`PxTimeTimelineSchema` is the time-driven member an absent `type` selects, exported so its own
defaults can be read the same way.

There is one schema value per block, named after it: `PxActionsSchema`, `PxElementAnimationSchema`,
`PxKeyframeValueSchema`, `PxAttrValueSchema`, `PxTransformValueSchema`, `PxBezierPathSchema`,
`PxScrollTimelineSchema`, `PxScrollMomentSchema`, `PxHoldOnScreenSchema`, `PxRetimeEffectSchema` and
`PxGradientStopSchema` among them. Two hold a node's shared halves rather than a block of their
own — `PxNodeBaseSchema` is what every node has, `PxSvgNodeRootSchema` what only the root `<svg>` adds.

To type a schema, or build one of your own: `PxSchema` is the schema type itself, `PxSchemaDesc`
what `describeSchema` hands back, `PxInfer` the document type a schema describes, and `PxRemoveIndex`
strips the index signature that SVG pass-through keys bring with them.

### Reading and reshaping a document

`diagnoseDocument` is the load-time check every player runs before it builds anything: it hands
back the problems it found instead of throwing, and `validateDocument` above is the fuller form of
the same question.

A document's timeline has two shapes — the nested object the file stores, and the flat view the
engines read. `getAnimatorConfig` reads the engines' view of a document, `nestAnimatorTimeline`
turns that view back into the stored shape, so an editor can hold one and a player the other with
neither having to guess.
`PX_TRANSFORM_PART_KEYS` lists the parts a transform is written in, in the order they compose.

## The materialization pipeline

`materializeAllInTree(doc, engine)` is the single entry point that turns a
lightweight editor document into a flat tree any renderer can walk:

1. **Effects** — `node.effects` (transformBy, repeater, maskedBy, strokeTrim,
   clone/retime, gradients, textPath) become real nodes, wrappers and defs.
2. **Loops** — each property's `loop` is expanded into explicit keyframes.
3. **Motion paths** — tangented `transform` keyframes plus `autoOrient` are
   sampled into plain `{translate, rotate}` keyframes.
4. **Animated `<use>`** — replaced by `<g>` + a deep clone with fresh ids.

Steps 3 and 4 run when `engine` is `native`. Pass `native` for **any renderer
without live `<use>` propagation** — that includes `react-native-svg` — and
`js` only for the DOM, which resolves `<use>` references natively.

```ts
import { materializeAllInTree, generateNewIds, PxTimelineEngine } from '@pixodesk/svg-animator-core';
import { calcAnimationValues, normalizeBindings } from '@pixodesk/svg-animator-core/engine';

// Flatten once …
const flat = generateNewIds(materializeAllInTree(doc, PxTimelineEngine.native));

// … then ask for values at any time, with no renderer involved.
for (const binding of normalizeBindings(flat, PxTimelineEngine.js)) {
    const values = calcAnimationValues(binding.channels, 500); // t = 500 ms
    console.log(binding.id, values);   // → { opacity: '0.5', transform: 'translate(…)' }
}
```

This is exactly how the React Native player precomputes its animation tracks, and
how the frame-loop engine renders each tick in the browser — same function, same
numbers.

## Writing your own player

Implement `PxPlatformAdapter` and hand it to `createAdapterSvgAnimationPlayer` — both from
`@pixodesk/svg-animator-core/engine`, the entry for player authors; the engine handles timing, delay, direction, iterations, fill, playback rate and the
lifecycle callbacks, then calls you with plain attribute writes.

```ts
import { createAdapterSvgAnimationPlayer, type PxPlatformAdapter } from '@pixodesk/svg-animator-core/engine';

const adapter: PxPlatformAdapter = {
    isConnected: () => true,
    setAttribute: (id, attrName, value) => { /* apply to your element */ },
};

const api = createAdapterSvgAnimationPlayer(flatDoc, adapter, {
    onFinish: () => console.log('done'),
});
api.timeline.start();
```

Frame scheduling resolves `requestAnimationFrame` from `globalThis` at call time
and falls back to `setTimeout`, so the engine works in browsers, React Native and
test environments with faked timers.

Every player agrees on one meaning of time, and the helpers that define it are exported from
`/engine` so a player of your own cannot drift from it. `seekCeilingMs` is the highest time you can seek to and
`progressSpanMs` the span a `0`–`1` progress maps onto; `clampSeekMs` holds a seek inside that span,
and `timeToProgress` / `progressToTimeMs` convert between the two. `isValidPlaybackRate` says
whether a rate can be used, and `PX_RATE_REJECTED` is what a setter reports when it cannot.
`iterationTimeOf` is the frame a time of the whole playback shows — repeats and directions counted — and
`isReversedIteration` whether a pass plays backwards. `createRunClock` keeps that time for a player whose picture
moves on another thread, as on React Native. The callbacks the frame loop accepts are
`PxEngineCallbacks` — the playback lifecycle plus the diagnostics channel, and the shape each
player's own callback type is built on.

## Versioning

Every package in this repo is released in lockstep. A player depends on the
matching core version (`^x.y.z`), so upgrading a player upgrades the core with it.

A **document** carries its own version, which moves independently of the package's: `animator.version`,
stored under the key `PX_WIRE_VERSION_KEY` and parsed into a `PxWireVersion`. `PX_WIRE_VERSION` is
the version this build writes and `PX_WIRE_BASELINE_VERSION` the oldest it still reads;
`PX_WIRE_STEPS` is the ordered list of conversions between them, each a `PxWireVersionStep` of
some `PxWireStepKind`. `convertWireDocument` brings a document up to this build and reports what it
did in a `PxWireConversionResult`. `applyWireSteps` runs a chosen subset of those steps instead,
taking a `PxWireConversionOptions` — which is what the release tooling uses.

## License

[MIT](../../LICENSE) © [Pixodesk](https://pixodesk.com)
