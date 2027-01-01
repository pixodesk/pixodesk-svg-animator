# animator-rn

> 📖 Full user guide: [docs/library/react-native.md](../../docs/library/react-native.md) · [all docs](../../README.md#documentation)

[![CI](https://github.com/pixodesk/pixodesk-svg-animator/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/pixodesk/pixodesk-svg-animator/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

React Native component for rendering and controlling Pixodesk SVG animations,
built on `react-native-svg` and `react-native-reanimated`. Props mirror
[`@pixodesk/svg-animator-react`](../svg-animator-react/README.md).

# 🧪 **Status — in development (experimental)**

- API may change without a major version bump.
- A few things are unimplemented, or not yet checked on real devices — see [Feature support](#feature-support).

## What it does

`<SvgAnimationPlayer document={…} />` takes an animation document exported from the
Pixodesk editor — the **same `.json` the web player uses** — and renders it as
native SVG, driven on the UI thread.

- **One prop to render:** put the `.json` next to your component, import it, pass
  it as `document`.
- **Playback control:** none needed — it plays the file the way it was saved; or declarative props
  (`actions`, `playback`, `showAtTime`, `showAsStatic`) or an imperative ref (`timeline.play()`, `timeline.pause()`, `timeline.stop()`, `timeline.setCurrentTime()`, …).
- **Flows:** a file's named steps, moved by taps, conditions or your app (`flowSteps`, `getFlow('button').goTo('success')`) —
  one stream at a time ([Flows and timelines](../../docs/library/react-native.md#flows-and-timelines)).
- **Variables:** numbers, colours, texts, yes / no … with formulas and variants — set them with `variables`, hear the file
  change them with `onVariableChange` ([Variables](#variables)).
- **No size of its own:** it fills whatever `View` you put it in — give that `View` a `width` and `height`.

## Quick start

Drop `animation.json` next to your component and render it:

```tsx
import { View } from 'react-native';
import { SvgAnimationPlayer } from '@pixodesk/svg-animator-rn';
import animation from './animation.json';

export function Logo() {
    return (
        <View style={{ width: 200, height: 200 }}>
            <SvgAnimationPlayer document={animation} />
        </View>
    );
}
```

That's the whole common case: an animation that plays the way the file was saved — on mount
if it says `load` — and loops if the document says so.

### Typical cases

```tsx
// Play once when a screen opens, then hold the last frame (one pass; `whenFinished: 'hold'` is the default)
<SvgAnimationPlayer document={animation} timelineOptions={{ iterations: 1 }} />

// Loop forever regardless of what the document says
<SvgAnimationPlayer document={animation} timelineOptions={{ iterations: 'infinite' }} />

// Static — the picture as drawn, no playback
<SvgAnimationPlayer document={animation} showAsStatic />

// Toggle from your own state — the `playback` lever: 'off' · 'on' · 'paused'
<SvgAnimationPlayer document={animation} playback={isPlaying ? 'on' : 'off'} />

// Tie the position to a gesture / slider (no playback, just a frame)
<SvgAnimationPlayer document={animation} showAtProgress={scrollProgress} />

// Override the document's timing (window end in ms, delay before start)
<SvgAnimationPlayer document={animation} timelineOptions={{ outTime: 4000, delay: 500 }} />

// Do something when it finishes
<SvgAnimationPlayer document={animation} onPlaybackFinish={() => setDone(true)} />
```

TypeScript: `document` accepts `import animation from './animation.json'` as-is (it is typed
`PxDocumentJson` — the shape a JSON import produces); enable `"resolveJsonModule"` in
`tsconfig.json`.

## Install

```bash
npm install @pixodesk/svg-animator-rn
# peers, if you don't have them already:
npx expo install react-native-svg react-native-reanimated
# Reanimated 4 and later also needs its worklets runtime:
npx expo install react-native-worklets
```

Peer dependencies: `react >=18`, `react-native >=0.76`,
`react-native-svg >=15`, `react-native-reanimated >=3.16`.

Reanimated needs its Babel plugin. In `babel.config.js`:

```js
module.exports = function (api) {
    api.cache(true);
    return {
        presets: ['babel-preset-expo'],
        plugins: ['react-native-reanimated/plugin'], // must be last
    };
};
```

> **Monorepo users:** make sure `react-native-svg`, `react-native-reanimated`
> and `react` resolve to a **single copy**. Two copies produce
> `View config getter callback for component 'RNSVGLine' must be a function`
> at runtime. See [Monorepo setup](#monorepo-setup).

## Control modes

With no control prop it plays the file the way it was saved. The control props change who drives it —
pick one, they are mutually exclusive (from JavaScript the highest wins with a warning: `showAsStatic` →
`showAtProgress` / `showAtTime` → `playback` → `disableActions` → `actions`); `playerRef` is
filled in every one of them.

### Action triggers — the default

Uses the triggers defined in the animation document (a `flow.start` entry on `load` plays once enough of it is
on screen; `click` is a tap; a touch screen has no hover and no keys — an entry on one is reported,
PX1606), or the `actions` list you pass instead of the file's:

```tsx
<SvgAnimationPlayer document={animation} />
<SvgAnimationPlayer document={animation}
  actions={[
    { name: 'flow.play', triggers: [{ event: 'click' }] },
    { name: 'flow.pause', triggers: [{ event: 'click' }] },
  ]} />   {/* tap plays, tap again pauses */}
<SvgAnimationPlayer document={animation}
  actions={[
    { name: 'flow.start', triggers: [{ event: 'click' }] },
    { name: 'flow.stop', triggers: [{ event: 'click' }] },
  ]} />   {/* tap plays, tap again stops */}
<SvgAnimationPlayer document={animation} showAsStatic />   {/* the picture as drawn — nothing plays */}
```

### Declarative playback — `playback`

Control playback with one lever — `playback` holds a position, `'off'` (no playback) · `'on'` (a playback) ·
`'paused'` (the playback, frozen); a change of position presses one built-in button (`flow.start` · `flow.pause` ·
`flow.resume` · `flow.stop`), and how a stop looks is the flow's `whenStopped` — the file's, or
`timelineOptions`' (`{ whenStopped: 'animateToStart' }`):

```tsx
const [playing, setPlaying] = useState(false);
const [paused, setPaused] = useState(false);

<SvgAnimationPlayer document={animation} playback={paused ? 'paused' : playing ? 'on' : 'off'} />
<Button title={playing ? 'Playback (on)' : 'Playback (off)'} onPress={() => setPlaying(p => !p)} />
<Button title={paused ? 'Frozen' : 'Freeze'} onPress={() => setPaused(p => !p)} />
```

### Imperative API

Use a ref for full programmatic control — `disableActions` switches the file's triggers off, so your
buttons alone drive it:

```tsx
import { useRef } from 'react';
import type { PxAnimationPlayerHandle } from '@pixodesk/svg-animator-rn';

const playerRef = useRef<PxAnimationPlayerHandle>(null);

<SvgAnimationPlayer document={animation} disableActions playerRef={playerRef} />
<Button title="Play"    onPress={() => playerRef.current?.timeline.play()} />
<Button title="Pause"   onPress={() => playerRef.current?.timeline.pause()} />
<Button title="Stop"    onPress={() => playerRef.current?.timeline.stop()} />
<Button title="Restart" onPress={() => playerRef.current?.timeline.start()} />
```

`PxAnimationPlayerHandle` is `{ timeline, flow, getFlow, variables }` — `variables` is the document's variables ([Variables](#variables)); `flow` the flow that plays, with its one stream, and `getFlow(name)` a flow by its name — `playerRef.current?.getFlow('button')?.goTo('success')` goes to a step (React Native plays the first stream only: `getTimeline()` answers `undefined`, `playFlow()` and `playTimelines()` only warn); `timeline` the same `PxTimelineControls` as the web player: the five buttons
`timeline.start()` (always from the start, in every state), `timeline.play()` (start, or carry on — a paused
playback resumes, a picture on its way back turns around, nothing while playing), `timeline.stop()` (the configured
stop, the flow's `whenStopped` — `animateToEnd` stops after the current pass), `timeline.pause()`,
`timeline.resume()`; the state `timeline.getState()` (off · playing · paused · finished · returning · destroyed),
`timeline.isActive()`, `timeline.isPlaying()`; one iteration — `timeline.getDuration()`, `timeline.getCurrentTime()` /
`timeline.setCurrentTime(ms)` (the frame inside the current iteration), `timeline.getCurrentProgress()` /
`timeline.setCurrentProgress(p)` (counted in iterations — `1.2` is 20 % into the second), `timeline.getCurrentIteration()`; the whole playback — `timeline.getTotalDuration()`
(`null` when infinite), `timeline.getTotalTime()` / `timeline.setTotalTime(ms)`, `timeline.getTotalProgress()`; the
speed — `timeline.getSpeed()` / `timeline.setSpeed(speed)` and the same values at it, `timeline.getDurationAtSpeed()` /
`timeline.setDurationAtSpeed(ms)`, `timeline.getTotalDurationAtSpeed()`, `timeline.getCurrentTimeAtSpeed()`,
`timeline.getTotalTimeAtSpeed()`. A seek while playing keeps playing; in any other state the playback becomes
`paused` at that frame. One spelling per act (until 1.25 the methods sat flat on the handle, and `playOnce()`,
`jumpToStart()` and `jumpToEnd()` existed — a one-iteration timeline and `start()`, `stop()` and
`setCurrentProgress()` say the same). The same contract as the web players
([Two clocks](../../docs/library/playback-and-triggers.md#two-clocks)).

### Controlled time

Move through the animation with a slider, or show one fixed frame:

```tsx
const [time, setTime] = useState(0);

<SvgAnimationPlayer document={animation} showAtTime={time} />
<Slider minimumValue={0} maximumValue={2000} value={time} onValueChange={setTime} />
```

### Variables

A file can declare variables — a number, a colour, a text, yes or no, one of a list — and your app gives them values:

```tsx
<SvgAnimationPlayer document={card} variables={{ bg: theme.accent, title: user.name }} variant="dark" playerRef={playerRef} />

playerRef.current?.variables.set('size', 60);   // or from code, through the handle
```

A change compiles the document again with the new values on the next frame; the playback keeps running.
`onVariableChange` tells you when the file changes one itself — a tap on a door that sets its `isOpen`
([an example](../../docs/library/react-native.md#variables)). Not
here yet: `cssVariables` (there is no stylesheet), variables told to the page, and the player's own `player.pointer` /
`player.timeline.…` variables (`player.random` works). See [Variables](../../docs/library/variables.md#react-native).

## Props

<!-- px-check props SvgAnimationPlayerProps pkg=rn -->
| Prop | Type | Description |
|---|---|---|
| `document` | `PxDocumentJson` | The animation document to render (required); a `.json` import passes as-is (inline only, no URL form yet) |
| `actions` | `PxActionsInput \| null` | these entries instead of the document's own — a list of `{ name, with, triggers, when }`, `[{ name: 'flow.start', triggers: [{ event: 'load' }] }]`; a trigger whose event its action may not name is dropped; `flow.resume` is derived when no entry names it; `null` or `[]`: none. `click` is a tap; `hoverIn` / `hoverOut` never fire. See [Triggers](../../docs/library/playback-and-triggers.md#triggers--when-it-plays) |
| `disableActions` | `boolean` | manual: the document's triggers are switched off — your code drives it through `playerRef` |
| `showAsStatic` | `boolean` | the picture as drawn — nothing plays, whatever the file says; playback calls on `playerRef` are ignored with a warning (PX1506). Beats every other control prop |
| `playback` | `'off' \| 'on' \| 'paused'` | A lever (`PxPlayback`): its position is held, and a change presses one button — `off` → `on` `timeline.start()`, `on` → `paused` `timeline.pause()`, `paused` → `on` `timeline.resume()`, → `off` `timeline.stop()`. How a stop looks is the flow's `whenStopped` — the file's, or `timelineOptions`' — see [How a stop looks](../../docs/library/playback-and-triggers.md#how-a-stop-looks--whenstopped); `'on'` always plays from the start. A mount with `'off'` presses nothing; with `'paused'` starts the playback frozen |
| `playerRef` | `RefObject<PxAnimationPlayerHandle \| null>` | Ref for imperative control; filled in every mode |
| `showAtProgress` | `number` | show the frame at this position, counted in iterations: `0` is the first frame, `0.5` the middle of the first iteration, `1` its last frame, `1.2` 20 % into the second |
| `showAtTime` | `number` | show the frame at that time, in milliseconds inside one iteration (`0` to `timeline.getDuration()`) |
| `timelineOptions` | `PxTimelineOptions` | per-instance override of how the document runs — its first timeline's keys — and when: a flow's settings (how a stop looks: `{ whenStopped: 'animateToStart' }`). Merged over the file; a key left out keeps the file's value. `engine` and `frameRate` are ignored here. See [Overriding from a player](../../docs/library/playback-and-triggers.md#overriding-from-a-player) |
| `flow` | `string` | what runs: a flow of the file, by name (1.54) — React Native plays its first stream ([Streams](../../docs/library/playback-and-triggers.md#streams--what-plays-at-the-same-time), PX1605); with neither `flow` nor `timelines`, the file's `playByDefault`, else its first flow |
| `timelines` | `Array<string>` | …or those timelines, each whole and by itself — React Native plays the first |
| `flowSteps` | `Array<PxFlowStepRef>` | holds a step of the file — `[{ flow: 'button', step: 'done' }]`; a lever beside the control props: the file's entries for the stream rest while it is set |
| `variables` | `Record<string, PxVariableValue>` | values for the document's variables, by name — they win over the file's defaults; a name that leaves the prop goes back to the file's value. A change compiles the document again; the playback keeps running. See [Variables](../../docs/library/variables.md#react-native) |
| `variant` | `string \| null` | a named set of defaults from the file's `definitions.variableVariants` |
| `onVariableChange` | `(name, value, previous) => void` | told when the file's own `variable.set` changes a variable (1.49); one the `variables` prop gives is not set — you are asked |
| `onReady` | `() => void` | The player exists and the tree is rendered — once, async |
| `onPlaybackStart` | `() => void` | A playback began — `timeline.start()`, `timeline.play()` from rest, a `flow.start` / `flow.play` trigger, `playback` to `'on'` / `'paused'` from `'off'`, the visibility gate starting it again |
| `onPlaybackResume` | `() => void` | The playback carried on after a freeze — `timeline.resume()`, `timeline.play()`, a `flow.resume` trigger, `playback` back to `'on'`, the visibility gate when it is seen again |
| `onPlaybackPause` | `() => void` | The playback was frozen — `timeline.pause()`, a `flow.pause` trigger, `playback` `'paused'`, or the visibility gate's `pause` when it left the screen |
| `onPlaybackFinish` | `() => void` | The last pass ended by playing — the state is `finished`, whatever `whenFinished` then shows. Never for a stop that goes to the end (that is `onPlaybackStop`), never for a loop without end |
| `onFlowStepChange` | `(step, previous, flow, stream) => void` | the stream went to another step — the step's name, the one it left, the flow's name and the stream's |
| `onDestroy` | `() => void` | Called when the player is thrown away — the component unmounted, or a new `document` (or another content of `timelineOptions` / `actions`) built a new one |
| `onPlaybackStop` | `() => void` | The playback was stopped — a `flow.stop` trigger, `playback` `'off'`, `timeline.stop()` or the visibility gate's `stop`; at once, or on arrival for the stops that finish the pass first. A pause, the end and a destroy each fire their own; a seek reports nothing |
| `onError` | `(diagnostic) => void` | this instance will not play — the document could not be compiled or rendered; `fallback` shows instead. `diagnostic.error` is the Error; `diagnostic.data` carries the component stack too when the error boundary caught it |
| `onWarning` | `(diagnostic) => void` | it plays, but something was ignored, degraded or misspelled; without it → `console.warn` |
| `suppressWarnings` | `boolean` | switch the `console.warn` fallback off — for when you know the player has something to say about this document and are prepared to tolerate it. `onWarning`, if you gave it, still fires: this is about the console, not about you |
| `suppressErrors` | `boolean` | the same switch for `console.error` |
| `fallback` | `(error) => ReactElement \| null` | Rendered in place of a failed animation (default: nothing) |

With no control prop (`showAsStatic` / `showAtProgress` / `showAtTime` / `playback` / `disableActions` /
`actions`) the component plays the file the way it was saved — its own triggers drive it. TypeScript
accepts one driver family at a time (`PxControlProps` is a union).

### Failure handling

The component never throws for a bad document. Compilation and rendering both
run inside `try`/`catch`, and the rendered tree sits behind an error boundary,
so a failure is reported through `onError` — the shared diagnostic (`diagnostic.error` is the
Error), exactly as on the web — and shows `fallback` while the surrounding screen keeps working.

```tsx
<SvgAnimationPlayer
    document={animation}
    onError={d => console.warn('animation failed:', d.message)}
    fallback={() => <Text>could not play this animation</Text>}
/>
```

This covers JavaScript errors. A crash inside react-native-svg's **native**
renderer never reaches JavaScript and cannot be caught — see
[Known limitations](#known-limitations).

### Differences from the React package

<!-- px-check off differences from React, prose -->
| Prop | Why it differs |
|---|---|
| `timeline.engine` | Accepted — in the file, or inside `timelineOptions` — but ignored. There is no Web Animations API on React Native; playback is always native-driven. |
| `timeline.frameRate` | Ignored. The screen's own refresh rate is used. The player does not compute values frame by frame: when the document loads it works out the animated values in advance, as a list of snapshots (60 per second of animation, no more than 600 for one pass), and each screen refresh shows the nearest one. The closest thing to a frame rate is how many snapshots per second are prepared, which the player decides: 60 for a pass of up to 10 s, fewer for a longer one. |
| `hoverIn` / `hoverOut`, `keyDown` / `keyUp`, an event on one `element` | A touch screen has none of them: the entry does nothing and is reported (PX1606). `load`, `click` (a tap), `pointerDown` and `pointerUp` on the whole picture work as they do on the web, from the file or from `actions`. |
| `className` / `style` | Not accepted — you cannot style the component itself. It fills whatever `View` you put it in, so to set its size, give that `View` a `width` and `height`. Styling *inside* the document (`style` on an element in the JSON) is supported. |
| `variables` / `variant` | Accepted; a change compiles the document again with the new values (the web writes only the bound attributes). There is no `cssVariables`, and of the predefined `player.…` variables only `player.random` has a value of its own. |

## How playback works

There is **no JavaScript frame loop** — the JS thread has next to nothing to do while an
animation runs. One exception: an animated gradient cannot be moved on the UI thread, so it
alone is drawn again from JavaScript, about 30 times a second.

1. **Once per document:** the shared core flattens it
   (`materializeAllInTree` → effects, loops, motion-path sampling, animated
   `<use>` inlining), then a track compiler densely samples every animated
   property with `calcAnimationValues` — the same function the web frame-loop engine
   renders with, so values match the web player exactly.
2. **Per frame:** one reanimated value — the time of the whole playback, moved by
   one linear `withTiming` on the UI thread — and a tiny worklet per animated
   element that indexes its precompiled track.

This is why sampling appears so often below: where `react-native-svg` cannot
express something directly (motion along a path, text on a path), the core
converts it into plain values ahead of time instead of fighting the platform.

## Feature support

Every ✅ row below was verified by running the document through the real
pipeline (`materializeAllInTree` → track compilation) and checking that the
element maps to a `react-native-svg` component and that its animated
properties actually change over time. ⚠️ marks what works through `react-native-web` but
has not yet been checked on a real iOS / Android device; ❌ is not supported.

### Elements

<!-- px-check off support matrix, prose -->
| Element | Renders | Notes |
|---|---|---|
| `svg`, `g`, `defs` | ✅ | |
| `rect`, `circle`, `ellipse`, `line`, `path`, `polygon`, `polyline` | ✅ | |
| `text`, `tspan` | ✅ | content via `textContent` |
| `textPath` | ✅ | see *Text along a path* below |
| `image` | ✅ | `href` accepts `data:` URIs; remote URLs are blocked by the sanitizer |
| `use`, `symbol` | ✅ | animated targets are **inlined into real clones** before render — `<use>` does not propagate animation natively in React Native |
| `linearGradient`, `radialGradient`, `stop` | ✅ | an animated one is drawn from JavaScript, about 30 times a second |
| `pattern`, `marker` | ⚠️ | static geometry verified; complex cases unverified on device |
| `mask`, `clipPath` | ✅ | |
| `filter` + all `fe*` primitives | ⚠️ | `feGaussianBlur`, `feDropShadow`, `feColorMatrix`, `feMerge`, `feComponentTransfer` + `feFunc*`, … **The visual result has not yet been checked on a real device** |
| `foreignObject` | ❌ | blocked by the shared sanitizer (embeds arbitrary host content) |
| `script` | ❌ | blocked by the shared sanitizer |

### Animatable attributes

<!-- px-check off support matrix, prose -->
| Attribute | Animates | Notes |
|---|---|---|
| `opacity`, `fillOpacity`, `strokeOpacity` | ✅ | |
| `fill`, `stroke`, `stopColor` | ✅ | interpolated as RGBA |
| `strokeWidth`, `strokeDashoffset` | ✅ | |
| `strokeDasharray` | ⚠️ | animates — dash arrays are converted to the numeric form React Native expects; not yet checked on a device |
| `x`, `y`, `width`, `height`, `cx`, `cy`, `r`, `rx`, `ry` | ✅ | |
| `d` (**path morphing**) | ✅ | keyframes must share command structure |
| `transform` (unified parts record) | ✅ | `translate`, `rotate`, `skew`, `scale`, `origin` |
| `translate` / `rotate` / `scale` (legacy per-key form) | ✅ | |
| `offset` and `stopColor` on gradient stops | ✅ | |
| filter primitive attrs (e.g. `stdDeviation`) | ⚠️ | compiles correctly; on-device rendering unverified |
| `fontSize` | ✅ | |
| Any other numeric SVG attribute | ✅ | interpolated numerically and written straight through |

### Effects (`node.effects`)

All effects are materialized by the shared core before rendering, so the React Native
player sees plain nodes. **All are supported:**

<!-- px-check schema PxEffectsSchema -->
| Effect | Status | Notes |
|---|---|---|
| `transformBy` | ✅ | all parts animatable, including `skew` |
| `repeater` | ✅ | copies materialized as real elements; per-copy params animatable |
| `maskedBy` | ✅ | including an animated mask source |
| `clipPath` | ✅ | including animated clip geometry |
| `strokeTrim` | ✅ | incl. `offset` and `subPaths: 'combined'` |
| `clone` + `retime` | ✅ | each clone keeps its own time shift, incl. the `retime.inTime` / `outTime` window (visibility on the document timeline) |
| `fillGradient` / `strokeGradient` | ✅ | animated stops **and animated geometry** (`animate.gradientX1`/`Cx`/`R`, …); `gradientTransform` is static (core-wide) | <!-- px names=fillGradient,strokeGradient -->
| `textPath` | ✅ | incl. animated `startOffset` |
| `text.useGlyphs` | ✅ | text becomes `<path>` outlines from `definitions.fonts` — no font needed |
| `show` | ✅ | not drawn while none of its flow steps is current — the first stream's step; the others at their start |
| `showOneChild` | ✅ | only the picked child is seen — the others stay, with opacity 0 |

### Motion, timing and references

<!-- px-check off support matrix, prose -->
| Feature | Status | Notes |
|---|---|---|
| **Motion along a path** + `autoOrient` | ✅ | **sampled** by the core into plain transform keyframes — `react-native-svg` has no native path motion |
| **Text along a path** | ✅ two ways | native `textPath` (incl. animated `startOffset`), or **per-letter motion paths** for smooth results — the example app uses the latter, since animating native `startOffset` is janky in `react-native-svg` |
| Per-property `loop` (incl. `alternate` pingpong) | ✅ | expanded before playback |
| Easing (cubic-bezier and named refs) | ✅ | baked into the sampled tracks |
| `definitions.animations` / `easings` / `fonts` | ✅ | named refs resolved |
| `node.style` (inline record) | ✅ | applied as props — React Native has no CSS, so explicit attributes win |
| Variables of every type: `variables`, `variant`, bindings and formulas, `onVariableChange` | ✅ | a change compiles the document again |
| Predefined variables (`player.pointer`, `player.timeline.…`, `player.prefers.…`, `player.place`), variables told to the page (`tellPage`), `cssVariables` | ❌ | not provided yet — `player.random` works |

### Playback and triggers

<!-- px-check off support matrix, prose -->
| Feature | Status | Notes |
|---|---|---|
| `inTime` / `outTime` / `playbackSpeed`, `delay`, `iterations` (incl. `'infinite'`) | ✅ | |
| `iterationDirection` — all four values | ✅ | |
| `whenStopped` — the stop behaviors, `whenFinished` | ✅ | `animateToStart` plays back natively; the run clock behind `timeline.getTotalTime()` / `timeline.getCurrentTime()` is approximate while it plays back |
| `flow.start` / `flow.play` / `flow.stop` / `flow.pause` / `flow.resume` | ✅ | |
| `setCurrentTime` — jump to a time, including **while playing** | ✅ | playback continues from the new point; in any other state it holds that frame, paused |
| `timeline.setSpeed` — faster, slower and **reverse** (negative) | ✅ | multiplies with `iterationDirection`; `timeline.playbackSpeed` is the initial value |
| Trigger event `load` | ✅ | |
| Trigger events `click`, `pointerDown`, `pointerUp` | ✅ | a tap, the finger down and up — the animation is wrapped in a `Pressable`; `click` listed in `flow.pause` too, a second tap pauses |
| `when.flowStep`, `when.condition`, `variable.set`, entries with no trigger or on a step's start or end | ✅ | |
| `whenIdle` | ✅ | at rest and through the delay: the picture as drawn, or the first frame |
| A timeline moved by a variable (`currentTime`, `smoothing`) | ✅ | |
| A flow's steps: `flow.goTo`, `flow.next` … in the file, the `flowSteps` prop, `player.flow` and `getFlow(name)`, `onFlowStepChange` | ✅ | |
| Leaving Entry by conditions (`when.entry`) | ✅ | a stream waits at its Entry as on the web ([Leaving Entry](../../docs/library/playback-and-triggers.md#leaving-entry--whenentry)) |
| The `flow` and `timelines` props | ✅ | the flow's first stream, or the first timeline named |
| The gate — `whenOutOfView`, `inViewThreshold`, `inViewDebounce` | ✅ | visibility sampled by measuring against the window every 200 ms (React Native has no `IntersectionObserver`); an app in the background is out of view |
| Trigger events `hoverIn` / `hoverOut`, `keyDown` / `keyUp`, an event on one `element` or a `selector`, or with a key held | ❌ | no touch equivalent, reported (PX1606) — use `click`, or drive `playback` yourself |
| `timeline.frameRate` | n/a | reanimated runs at the display refresh rate; the player prepares 60 snapshots per second of animation, no more than 600 for one pass |
| `timeline.engine` (`auto` / `native` / `js`) | n/a | there is no Web Animations API on React Native — playback is always native-driven |
| Streams after the first and what they play; the blend of a `transition` or a `jumpTransition` | ❌ | the first stream of the flow that plays only (PX1605), its steps one after the other with a cut |
| A step that plays a flow | ❌ | it shows nothing of that flow and is over at once (PX1605) |
| Play requests: `playFlow()`, `playTimelines()`, `getTimeline()`, the action `timeline.playSegment` | ❌ | `getTimeline()` answers `undefined`, the others only warn (PX1605) — use the `flow` and `timelines` props |
| Following the scroll (`timeline.type: 'scroll'`) | ❌ | reported (PX1606) — measure your `ScrollView` and pass the progress with `showAtProgress`, on a clock timeline (`timelineOptions={{ type: 'time' }}`) |
| The phone's Reduce Motion | – | not read: the animation plays, as on the web. Ask `AccessibilityInfo` and pass `showAsStatic` to respect it |

### Known limitations

- **On-device verification is incomplete.** The pipeline, prop mapping and
  driving logic are covered by unit tests and were exercised end-to-end
  through `react-native-web`; the native reanimated ↔ `react-native-svg` prop
  bridge (notably filters and `strokeDasharray`) still needs checking on real
  iOS/Android.
- **animated `gradientTransform`** is unimplemented
  in the core, so it is unavailable here too.
- **`hoverIn` / `hoverOut`** have no touch analogue and will not be implemented.
- **Text on a closed path is worked around, not fixed.** react-native-svg's
  native text-on-path layout crashes the app (an `NSRangeException` on iOS) when
  a `<textPath>` has a non-zero `startOffset` on a *closed* path: it bounds
  glyph placement by `startOffset … startOffset + pathLength` instead of
  `0 … pathLength`, so glyphs past the end of the path reach a lookup that
  returns `NSNotFound`. On native the player gives such a `<textPath>` its own
  open copy of the path, which restores the
  correct bounds. Text that would have wrapped around past the end of the loop
  is clipped instead. Web is unaffected and left untouched.

## Monorepo setup

pnpm and yarn workspaces can install **two physical copies** of a native package
when peer versions differ even slightly. If the copy this player imports is not
the copy the app registered natively, you get:

```
Invariant Violation: View config getter callback for component `RNSVGLine`
must be a function (received `undefined`)
```

Two things prevent it:

1. Keep `@types/react`, `react` and `react-native` versions aligned across every
   workspace package.
2. Force single instances in `metro.config.js`:

```js
const SINGLETONS = ['react', 'react-dom', 'react-native', 'react-native-svg',
                    'react-native-reanimated', 'react-native-worklets'];

const base = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
    if (SINGLETONS.some(n => moduleName === n || moduleName.startsWith(n + '/'))) {
        return context.resolveRequest(
            { ...context, originModulePath: path.join(projectRoot, 'index.js') },
            moduleName, platform);
    }
    return (base ?? context.resolveRequest)(context, moduleName, platform);
};
```

A complete config is in
[`examples/react-native-preview-player/metro.config.js`](../../examples/react-native-preview-player/metro.config.js).

## Example app

A full preview player with six animations and transport controls:

```bash
pnpm example:rn          # or: cd examples/react-native-preview-player && npx expo start
```

See [`examples/react-native-preview-player`](../../examples/react-native-preview-player).

## License

[MIT](../../LICENSE) © [Pixodesk](https://pixodesk.com)
