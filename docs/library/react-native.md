# React Native — `@pixodesk/svg-animator-rn` 🧪 (in development)

[← Nuxt](./nuxt.md) · [Contents](../../README.md#documentation) · Next: [Flows and variables in one example →](./flows-and-variables.md)

> **In development.** This player is not finished yet. The API may change without a major
> version change, and some things are unimplemented or not yet verified on real devices — see
> [Feature support](#feature-support). Use it to evaluate and prototype; expect to adjust your
> code as new versions come out.

Use this in a React Native or Expo app. Give `<SvgAnimationPlayer document={…} />` the **same
JSON the web player uses** and it renders native SVG (`react-native-svg`), driven on the UI
thread by `react-native-reanimated`. There is no JavaScript frame loop: once a document is
compiled, the JS thread has next to nothing to do while it plays ([How playback works](#how-playback-works)), so your app
stays responsive. The props are
the same as on the [React web component](./react.md), so a component you wrote for
a React website works in the React Native app with little change — and the other way round.

## Install

One package, plus the native libraries it renders and animates with:

```bash
npm install @pixodesk/svg-animator-rn
# also needed, if your app does not have them yet:
npx expo install react-native-svg react-native-reanimated
# Reanimated 4 and later also needs its worklets runtime:
npx expo install react-native-worklets
```

Required alongside it: `react >= 18`, `react-native >= 0.76`, `react-native-svg >= 15`,
`react-native-reanimated >= 3.16`. Reanimated needs its Babel plugin, last in the list:

```js
// babel.config.js
module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    plugins: ['react-native-reanimated/plugin'], // must be last
  };
};
```

> **Monorepo users:** `react-native-svg`, `react-native-reanimated` and `react` must resolve to
> a **single copy** each, or you get `View config getter callback for component 'RNSVGLine'
> must be a function` at runtime. This is a general React Native issue with pnpm / yarn
> workspaces, not something this package causes — you would hit it with any library that uses
> `react-native-svg`. We mention it because the error message gives no hint of the cause; the
> fix is in [Monorepo setup](#monorepo-setup).

## Quick start

The whole common case — an animation that plays the way the file was saved (on mount, if it says
`load`) and loops if the document says so:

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

The component has no size of its own: it fills whatever `View` you put it in. To set its size,
give that `View` a `width` and `height`, as in the example above.

Common variations. Each line is the `<SvgAnimationPlayer>` element inside a component like
`Logo` above; `isPlaying`, `scrollProgress` and `setDone` stand for your own state:

```tsx
// Play once when a screen opens, then hold the last frame (one pass; `whenFinished: 'hold'` is the default)
<SvgAnimationPlayer document={animation} timelineOptions={{ iterations: 1 }} />

// Loop forever regardless of what the document says
<SvgAnimationPlayer document={animation} timelineOptions={{ iterations: 'infinite' }} />

// Static — the picture as drawn, nothing plays
<SvgAnimationPlayer document={animation} showAsStatic />

// Toggle from your own state — the `playback` lever: 'off' · 'on' · 'paused'
<SvgAnimationPlayer document={animation} playback={isPlaying ? 'on' : 'off'} />

// Tie the position to a gesture / slider (no playback, just a frame)
<SvgAnimationPlayer document={animation} showAtProgress={scrollProgress} />

// Follow your ScrollView with a file saved to follow the scroll: React Native measures nothing itself,
// so make it a clock timeline and pass the progress (contentOffset.y ÷ the scrollable height)
<SvgAnimationPlayer document={scrollFile} timelineOptions={{ type: 'time' }} showAtProgress={scrollProgress} />

// Override the document's timing
<SvgAnimationPlayer document={animation} timelineOptions={{ outTime: 4000, delay: 500 }} />

// Do something when it finishes
<SvgAnimationPlayer document={animation} onPlaybackFinish={() => setDone(true)} />
```

Steps your app moves, one timeline of several, and variables: [Flows and timelines](#flows-and-timelines) and
[Variables](#variables).

TypeScript: `document` accepts `import animation from './animation.json'` as-is (it is typed
`PxDocumentJson` — the shape a JSON import produces); enable `"resolveJsonModule"` in
`tsconfig.json`.

## Control modes

The same props as the [React component](./react.md#control-modes). With none of them the component plays
the file **the way it was saved** — its own `actions` start it — and `playerRef` works beside them.
`actions` gives other triggers instead of the file's; `disableActions` switches them off so your
code drives through `playerRef`; `playback` is your state (`off` · `on` · `paused`); `showAtProgress` /
`showAtTime` is your position; `showAsStatic` shows the picture as drawn — nothing plays, and playback calls
on the handle are ignored with a warning ([PX1506](../diagnostics.md#the-props-a-component-was-given)).
TypeScript accepts ONE of them at a time (`PxControlProps` is a union); from JavaScript, set more than one and
the highest-priority one wins — `showAsStatic` → `showAtProgress` → `showAtTime` → `playback` →
`disableActions` → `actions` — and the component warns, naming both props and the winner
([PX1501](../diagnostics.md#the-props-a-component-was-given)). `playerRef` is filled in every mode and never
changes which one you are in. React, Vue and React Native all resolve this the same way, from one rule in
core. In every mode but the default the file's own triggers are switched off
([Control modes — who drives it](./playback-and-triggers.md#control-modes--who-drives-it)).

**Action triggers** — the default: the document's `actions`, or the `actions` list you pass instead
([Triggers — WHEN it plays](./playback-and-triggers.md#triggers--when-it-plays)): `load` plays
once enough of it is visible in the window; `click` is a tap — the component wraps the animation
in a `Pressable` — read by the same state rule as on the web, so `flow.play` and `flow.pause` on `click`
tap to play and tap again to pause, `flow.start` and `flow.stop` on `click` tap to play and tap again to
stop, and `flow.start` alone on `click` plays it from the start on every tap. `pointerDown` and `pointerUp` are the
finger going down and up. What an entry waits for — `when.flowStep`, `when.condition` —, `variable.set`, the entries with no
trigger and those on a step's start or end work as on the web. A touch screen has no hover and no keys, and a tap is heard on
the whole picture, not on one element: an entry that asks for one of these does nothing, and the component says so
([PX1606](../diagnostics.md#react-native)).

```tsx
import { SvgAnimationPlayer } from '@pixodesk/svg-animator-rn';
import animation from './animation.json';

export function Intro() {
  return <SvgAnimationPlayer document={animation} />;
}
```

**Declarative playback** — `playback` names a POSITION your app holds (`'off'` · `'on'` · `'paused'`),
the same shared rule as the React and Vue components (`resolveDeclarativePlayback` in core): a change of
position presses one built-in button — `off` → `on` is `timeline.start()`, `on` → `paused` is `timeline.pause()`,
`paused` → `on` is `timeline.resume()`, anything → `off` is `timeline.stop()` — and how a stop looks is
the flow's `whenStopped` — the file's, or `timelineOptions`
([How a stop looks](./playback-and-triggers.md#how-a-stop-looks--whenstopped)). `playback="off"`
performs the **stop** action (`whenStopped`: `jumpToStart`, `animateToStart`, `jumpToEnd`,
`animateToEnd` or `animateToEndAndBack`) — it does not pause; freeze with `"paused"`. With the defaults a one-shot
document plays to the end on `"on"` and the last frame stays (`whenFinished` `hold`), and snaps back on `"off"`; a
looping document runs on `"on"` and snaps to rest on `"off"`, or plays on to the end of the current pass first with
`timelineOptions={{ whenStopped: 'animateToEnd' }}`. `"on"` is a start, so it always plays **from the start** — an
`"on"` while a stop plays the picture back jumps to the start first; `timeline.play()` on the ref turns it around
instead. A mount with `"on"` plays (a one-shot to its end), a mount with `"off"` presses nothing, a mount with
`"paused"` starts the playback frozen. No pair of positions is invalid (`play` / `pause` / `playState` until 1.23).
The recipes are on the [React page](./react.md#declarative-playback--playback).

```tsx
import { useState } from 'react';
import { Button, View } from 'react-native';
import { SvgAnimationPlayer } from '@pixodesk/svg-animator-rn';
import animation from './animation.json';

export function Controlled() {
  const [on, setOn] = useState(false);
  const [frozen, setFrozen] = useState(false);
  return (
    <View>
      {/* the lid: plays to the end on 'on', plays BACK on 'off'; 'paused' freezes the playback */}
      <SvgAnimationPlayer document={animation} playback={frozen ? 'paused' : on ? 'on' : 'off'} timelineOptions={{ whenStopped: 'animateToStart' }} />
      <Button title={on ? 'Back to start' : 'Play'} onPress={() => setOn(!on)} />
      <Button title={frozen ? 'Resume' : 'Freeze'} onPress={() => setFrozen(!frozen)} />
    </View>
  );
}
```

**Imperative API** — `disableActions` switches the file's triggers off, so your buttons alone drive it:

```tsx
import { useRef } from 'react';
import { Button, View } from 'react-native';
import { SvgAnimationPlayer, type PxAnimationPlayerHandle } from '@pixodesk/svg-animator-rn';
import animation from './animation.json';

export function Imperative() {
  const playerRef = useRef<PxAnimationPlayerHandle>(null);
  return (
    <View>
      <SvgAnimationPlayer document={animation} disableActions playerRef={playerRef} />
      <Button title="Play" onPress={() => playerRef.current?.timeline.play()} />
      <Button title="Pause" onPress={() => playerRef.current?.timeline.pause()} />
      <Button title="Stop" onPress={() => playerRef.current?.timeline.stop()} />
    </View>
  );
}
```

`PxAnimationPlayerHandle` has `timeline`, `flow`, `getFlow(name)` and `variables` — `variables` is the document's variables, the same API
as on the web ([Variables](#variables)); `flow` the flow that plays, with its one stream, and `getFlow(name)` a flow by
its name ([Flows and timelines](#flows-and-timelines)); `timeline` the same `PxTimelineControls` as the web player
([every member](./web-player.md#the-playback-api)): the five buttons `timeline.start()` (always from the start, in
every state), `timeline.play()` (start, or carry on — a paused playback resumes, a picture on its way back turns
around, nothing while playing), `timeline.stop()` (the configured stop, `whenStopped`),
`timeline.pause()`, `timeline.resume()`; the state `timeline.getState()` (`off` · `playing` · `paused` · `finished` · `returning` · `destroyed`),
`timeline.isActive()`, `timeline.isPlaying()`; the speed `timeline.getSpeed()` / `timeline.setSpeed(speed)`
(negative = reverse; `0` is rejected with a warning — use `timeline.pause()`) and the `…AtSpeed` reads; content
time `timeline.getDuration()`, `timeline.getCurrentTime()`, `timeline.setCurrentTime(ms)`, `timeline.getCurrentProgress()`,
`timeline.setCurrentProgress(p)`, `timeline.getCurrentIteration()`, `timeline.getTotalDuration()`, `timeline.getTotalTime()`, `timeline.setTotalTime(ms)`,
`timeline.getTotalProgress()` — a seek while playing continues from there; in any other state the playback becomes
`paused` at that frame, and `timeline.resume()` plays on from it. The buttons take no arguments: how a stop looks is
the flow's `whenStopped`, the same as on the web. (Until 1.25 the methods sat flat on the handle, and `playOnce()`,
`jumpToStart()` and `jumpToEnd()` existed — a one-iteration timeline and `start()`, `stop()` and
`setCurrentProgress()` say the same.)

One time contract, the same as the web players: `timeline.getCurrentTime()` is the frame on screen inside
the current iteration, `0..getDuration()`; progress counts iterations in the order they play —
`timeline.getCurrentProgress()` is `1.2` 20 % into the second
([Moving the playhead](./playback-and-triggers.md#moving-the-playhead)); the `total…` names count the whole
playback — `timeline.getTotalTime()` / `timeline.getTotalDuration()` for a slider that must not wrap on a finite file,
`null` as the maximum when `iterations` is `'infinite'`; the `…AtSpeed` names are the same values at the
current speed ([Two clocks](./playback-and-triggers.md#two-clocks)). (Until 1.21 `getCurrentTime()` counted whole-playback
ms on the web and iteration ms on React Native, so a slider behaved differently per platform.)

**Controlled time:**

```tsx
import { useState } from 'react';
import { View } from 'react-native';
import Slider from '@react-native-community/slider';   // any slider works — this one is `npm install @react-native-community/slider`
import { SvgAnimationPlayer } from '@pixodesk/svg-animator-rn';
import animation from './animation.json';

export function Scrubber() {
  const [time, setTime] = useState(0);
  return (
    <View>
      <SvgAnimationPlayer document={animation} showAtTime={time} />
      <Slider minimumValue={0} maximumValue={2000} value={time} onValueChange={setTime} />
    </View>
  );
}
```

## Flows and timelines

A file can hold several timelines and a **flow** — named steps, one after another, each playing one of the timelines
([Flows](./playback-and-triggers.md#flows--named-steps-of-the-animation)). The file's own `actions` move its steps;
so can your app, with the `flowSteps` prop:

```tsx
import { View } from 'react-native';
import { SvgAnimationPlayer } from '@pixodesk/svg-animator-rn';
import saveIcon from './save-icon.json';   // a flow `button` with the steps `idle`, `saving` and `success`

export function SaveIcon({ status }: { status: 'idle' | 'saving' | 'success' }) {
  return (
    <View style={{ width: 48, height: 48 }}>
      <SvgAnimationPlayer document={saveIcon} flowSteps={[{ flow: 'button', step: status }]} />
    </View>
  );
}
```

Or ask once, through the ref, and let the file's own `actions` go on from there. And to play one timeline of a file that has
several, name it:

```tsx
// the same file, moved from code: the step plays from its start
playerRef.current?.getFlow('button')?.goTo('success');

// a bird with the timelines `idle` and `jump`: only the jump plays
<SvgAnimationPlayer document={bird} timelines={['jump']} playback={isJumping ? 'on' : 'off'} />
```

React Native plays **one stream** — the first of the flow that plays, or the first name in `timelines` — so there is no
`getTimeline()` here, and `playFlow()` / `playTimelines()` only warn: the `flow` and `timelines` props say what runs
([What runs](./playback-and-triggers.md#what-runs--the-pages-lists)). The full list is in
[Playback and triggers](#playback-and-triggers) below.

## Variables

A file can declare variables — a number, a colour, a text, yes or no, one of a list — and its drawing, its timing and its
conditions read them, as they are or through a formula ([Variables](./variables.md)). `variables` gives them values and
`onVariableChange` tells you when the file changes one itself. Here a tap on the door sets its variable `isOpen`, and the app
shows the same answer:

```tsx
import { useState } from 'react';
import { Text, View } from 'react-native';
import { SvgAnimationPlayer } from '@pixodesk/svg-animator-rn';
import door from './door.json';   // a boolean variable `isOpen`; a tap sets it: `variable.set`, "=!isOpen"

export function Door() {
  const [isOpen, setOpen] = useState(false);
  return (
    <View style={{ width: 200, height: 300 }}>
      <SvgAnimationPlayer
        document={door}
        variables={{ isOpen }}
        onVariableChange={(name, value) => { if (name === 'isOpen') setOpen(value === true); }}
      />
      <Text>{isOpen ? 'Come in' : 'Closed'}</Text>
    </View>
  );
}
```

A variable the prop names is your app's: the file asks, your state answers. One it does not name is set by the file, and
you are told ([who owns a variable](./variables.md#the-file-sets-a-variable--variableset)). `variant="dark"` picks a named
set of values the file carries ([Variants](./variables.md#variants)), and `playerRef.current?.variables.set('size', 60)` sets
one from code. What differs from the web: [Variables → React Native](./variables.md#react-native).

## Props

Only `document` is required. The file already carries the timing and the triggers you set in the
editor; every other prop is optional and, when passed, adjusts the file's value for this one
component.

Works like the React component, drawn with `react-native-svg` and animated with `reanimated`:
the document's effects are expanded once, its animated values are worked out in advance for
every element, and playback runs on the UI thread. No CSS-flavor component, no
`className` / `style`, and a `fallback` element instead of a DOM.

<!-- px-check signature pkg=rn loose=SvgAnimationPlayerProps.timelineOptions -->
```typescript
// The component — a plain function, also the default export.
function SvgAnimationPlayer(props: SvgAnimationPlayerProps): ReactElement | null;

interface SvgAnimationPlayerProps {
    document: PxDocumentJson;             // required — the animation; a .json import passes as-is (inline only)

    flow?: string;                        // what runs: a flow of the file, by name (1.54) — React Native plays its
                                          //   first stream (PX1605); with neither of the two, the file's playByDefault
    timelines?: Array<string>;            // …or those timelines, each whole and by itself — the first one only
    flowSteps?: Array<PxFlowStepRef>;     // holds this step of the file — { flow, step }; a lever beside the control
                                          //   props: the file's entries for the stream rest while it is set

    // Playback override — the same objects as React (Playback overrides below). `engine` and
    // `frameRate` inside `timelineOptions` are accepted but ignored: React Native always plays natively.
    timelineOptions?: PxTimelineOptions;  // the timing of the first timeline, MERGED over the file's; a key left
                                          //   out keeps the file's value — how a stop looks too: { whenStopped:
                                          //   'animateToStart' }, and what shows once finished: { whenFinished: … }

    // Control — `PxControlProps`: ONE at a time compiles (Control modes above); none of them = the
    // file's own triggers drive it
    actions?: PxActionsInput | null;      // these entries INSTEAD of the file's — a list of { name, with,
                                          //   triggers, when } (`PxActionsInput`); null or []: none. `click` = a tap;
                                          //   no hover, no keys, no single element on a touch screen (PX1606);
                                          //   visibility is measured every 200 ms
    disableActions?: boolean;             // manual: the file's triggers off — your code drives it through playerRef
    showAsStatic?: boolean;               // the picture as drawn: nothing plays; playback calls on the handle are
                                          //   ignored (PX1506). Beats every other control prop
    playback?: 'off' | 'on' | 'paused';    // a LEVER (`PxPlayback`): a change of position presses one button — off → on
                                          //   timeline.start(), on → paused timeline.pause(), paused → on timeline.resume(), → off timeline.stop();
                                          //   how a stop looks is whenStopped; a mount with 'off' presses nothing
    showAtProgress?: number;              // a position counted in iterations — 1.2 = 20 % into the second
    showAtTime?: number;                  // ms inside one iteration, 0..timeline.getDuration()

    playerRef?: React.RefObject<PxAnimationPlayerHandle | null>;   // `{ timeline, flow, getFlow, variables }` — the same
                                          //   `PxTimelineControls` as on the web, the same meanings: iteration time, `total…`
                                          //   for the playback, the `…AtSpeed` reads at the current speed, clamped seeks,
                                          //   speed 0 rejected. What plays only: getTimeline() answers undefined, playFlow()
                                          //   and playTimelines() warn (PX1605)

    // Variables — `PxVariablesOptions` minus `cssVariables` (no stylesheet here). A change compiles the document
    // again on the next frame; the playback goes on, paused stays paused
    variables?: Readonly<Record<string, PxVariableValue>>;   // values by name — they win over the file; a name that
                                          //   leaves the prop goes back to the file's value
    variant?: string | null;              // a named set of defaults from `definitions.variableVariants`
    onVariableChange?: (name: string, value: PxVariableValue, previous: PxVariableValue | undefined) => void;
                                          // the file's own `variable.set` (1.49): one `variables` gives is asked for

    // Lifecycle — no arguments; the same meanings as on the web
    onReady?: () => void;                 // once per compiled document, asynchronously
    onPlaybackStart?: () => void; onPlaybackStop?: () => void; onPlaybackPause?: () => void; onPlaybackResume?: () => void;
                                          // the playback events — told when the button's act is performed (the gate's
                                          //   pause and stop included)
    onPlaybackFinish?: () => void;        // the last pass ended by playing — never for a stop that goes to the end
    onFlowStepChange?: (flowStep: string, previous: string, flow: string, stream: string) => void;  // the stream went
                                          //   to another step: the step's name, the one it left, the flow's, the stream's
    onDestroy?: () => void;                // the player is thrown away: an unmount, another `document`, or another content
                                          //   of `timelineOptions` / `actions` (a new player takes its place)

    // Diagnostics — the shared channel (the API at a glance): onError means THIS INSTANCE WILL NOT
    // PLAY — the compile or the render threw; d.error is the Error, and d.data carries the
    // component stack when the error boundary caught it — and `fallback` is what shows instead.
    // Only JavaScript failures reach it; a crash inside the native renderer does not.
    onWarning?: (d: PxDiagnostic) => void;
    onError?: (d: PxDiagnostic) => void;
    suppressWarnings?: boolean; suppressErrors?: boolean;
    fallback?: (error: Error) => ReactElement | null;   // rendered in place of a failed animation
}
```

The package exports the component (`SvgAnimationPlayer`, also its default export), its props
(`SvgAnimationPlayerProps`), its handle (`PxAnimationPlayerHandle`) with the types of its `timeline` and `variables`
(`PxTimelineControls`, `PxVariablesApi`), the variables' types (`PxVariableValue`, `PxVariablesOptions`) and the document
type `PxDocument` — the strict one, for a document built in code ([TypeScript](./installation.md#typescript)); nothing else.

With none of the control props set, the file's own triggers drive it — a file saved with
`{ "name": "flow.start", "triggers": [{ "event": "load" }] }` plays on mount. React Native plays **one stream** — the
first of the flow that plays (PX1605); its steps change with a cut (a `transition` starts when it says, its blend is not
played, nor a `jumpTransition`), `getTimeline()` answers `undefined`, and `playFlow()` / `playTimelines()`
only warn: the `flow` and `timelines` props say what runs. A step begins once it is drawn, so a change of step takes a
frame or two.

### Playback overrides

The same document can play differently on each screen. Two props, the same on every player
([Overriding from a player](./playback-and-triggers.md#overriding-from-a-player)), and the
document you passed is never modified: `timelineOptions` carries corrections to the file's first
timeline (`animator.timelines[0]`) and to when it plays — a flow's settings, `whenStopped` and `whenOutOfView` among them;
`actions` is the whole list of entries to use instead of the file's (`actionTriggers` until 1.29).

Merge or replace — the one rule for the two:

<!-- px-check off merge versus replace, prose -->
| | |
|---|---|
| `timelineOptions` | **a recursive partial** — objects merge key by key, values replace, a key left out keeps the file's value |
| `actions` | **a list** that replaces the file's as a whole — its entries belong together; an entry left out is not there |

```tsx
// The file loops twice and plays on load; here it loops forever and finishes the beat before stopping.
<SvgAnimationPlayer
  document={animation}
  timelineOptions={{ iterations: 'infinite', whenStopped: 'animateToEnd' }}
/>

// These triggers instead of the file's: a tap plays, a second tap pauses
<SvgAnimationPlayer document={animation}
  actions={[
    { name: 'flow.play', triggers: [{ event: 'click' }] },
    { name: 'flow.pause', triggers: [{ event: 'click' }] },
  ]} />
```

There is no delete in `timelineOptions`: a key you leave out keeps the file's value. To get a default back, set
it (`timelineOptions={{ delay: 0 }}`).

**To repeat the whole animation**, pass `timelineOptions={{ iterations: 'infinite' }}` — there is no
`loop` prop. A `loop` inside a file means something narrower: it repeats part of one property's
keyframes ([per-property loops](../format/README.md#per-property-loops)).

Every playback setting goes inside `timelineOptions` — the timeline's (`iterations`, `iterationDirection`, `whenFinished` …)
and the flow's (how a stop looks, `whenStopped`; what happens out of view, `whenOutOfView`; `delay`, `whenIdle`, and the gate
numbers `inViewThreshold` and `inViewDebounce`). What sets it off goes in `actions`, and nothing else does. Full merge rules
are in [Playback & triggers → How the merge works](./playback-and-triggers.md#how-the-merge-works).

### Differences from the React package

<!-- px-check off differences from React, prose -->
| Prop | Why it differs |
|---|---|
| `timeline.engine` | accepted — in the file, or inside `timelineOptions` — but ignored — there is no Web Animations API on React Native; playback is always native-driven |
| `timeline.frameRate` | ignored — the screen's own refresh rate is used. On React Native the player does not compute values frame by frame; when the document loads it works out the animated values in advance, as a list of snapshots — 60 per second of animation, and no more than 600 for one pass — and while playing, each screen refresh shows the nearest one. The closest thing to a frame rate is how many snapshots per second are prepared, which the player decides: 60 for a pass of up to 10 s, fewer for a longer one |
| `hoverIn` / `hoverOut`, `keyDown` / `keyUp`, an event on one `element` | a touch screen has none of them: the entry does nothing and is reported ([PX1606](../diagnostics.md#react-native)). `load`, `click` (a tap), `pointerDown` and `pointerUp` on the whole picture work as they do on the web, from the file or from `actions` |
| `variables` / `variant` | accepted; a change compiles the document again with the new values (the web writes only the bound attributes). Of the predefined `player.…` variables only `player.random` has a value of its own — the others are not fed yet — and there is no `cssVariables`: see [Variables](./variables.md#react-native) |
| `className` / `style` | not accepted — you cannot style the component itself. It fills whatever `View` you put it in, so to set its size, give that `View` a `width` and `height` (see [Quick start](#quick-start)). Styling *inside* the document — `style` on an element in the JSON — is supported |

### Failure handling

The component never throws errors for a bad document: compilation and rendering run in `try/catch`
and behind an error boundary, so a failure reaches `onError` — the shared diagnostic, exactly as
on the web: **this instance will not play** — and shows `fallback` while the rest of the screen
keeps working. It is reported once, as an error; nothing else is logged for it.

```tsx
import { Text } from 'react-native';
import { SvgAnimationPlayer } from '@pixodesk/svg-animator-rn';
import animation from './animation.json';

export function Safe() {
  return (
    <SvgAnimationPlayer
      document={animation}
      onError={d => console.warn('animation failed:', d.message)}
      fallback={() => <Text>could not play this animation</Text>}
    />
  );
}
```

A crash inside `react-native-svg`'s **native** renderer never reaches JavaScript and cannot be
caught — see the limitations below.

## How playback works

The work is split into two stages: a heavier one done once, when the document loads, and a
very light one repeated on every screen refresh while it plays.

1. **Once, when the document loads.** The shared core (the same code the web player uses)
   first turns everything special in the document into plain SVG elements and attributes —
   effects, property loops, motion along a path, animated `<use>` copies. Then, for every
   animated property, it works out the value at each moment of the animation in advance and
   stores them as a list of snapshots: 60 per second of animation, and no more than 600 for one
   pass, so a pass longer than 10 s has fewer per second. It uses the same value
   calculation as the web player's frame loop, so the animation looks the same as on
   the web.
2. **On every screen refresh while playing.** A single number — how far along the animation
   is — is advanced by `react-native-reanimated` directly on the UI thread, the part of the app
   that draws the screen. Each animated element runs a tiny piece of code there that picks the
   snapshot for the current moment and applies it. Your app's JavaScript does not run per frame,
   which is why playback stays smooth even while your app is busy. One exception: an animated
   gradient cannot be moved there, so it alone is drawn again from JavaScript, about 30 times a
   second.

Anything `react-native-svg` cannot draw directly — motion along a path, text on a path — is
converted into plain positions and values in stage 1, so stage 2 never has to deal with it.

## Feature support

Every ✅ row was verified by running a document through the real pipeline and checking that
the element maps to a `react-native-svg` component and that its animated properties change
over time. The code is unit-tested and was run end-to-end through `react-native-web`; ⚠️
marks what works there but has not yet been checked on a real iOS / Android device; ❌ is
not supported.

### Elements

<!-- px-check off support matrix, prose -->
| Element | Supported | Notes |
|---|---|---|
| `svg`, `g`, `defs` | ✅ | |
| `rect`, `circle`, `ellipse`, `line`, `path`, `polygon`, `polyline` | ✅ | |
| `text`, `tspan`, `textPath` | ✅ | |
| `image` | ✅ | `data:` URIs only — the player has a built-in safety check that removes remote image URLs |
| `use`, `symbol` | ✅ | an animated target is copied into a real clone before rendering |
| `linearGradient`, `radialGradient`, `stop` | ✅ | an animated one is drawn from JavaScript, about 30 times a second ([How playback works](#how-playback-works)) |
| `mask`, `clipPath` | ✅ | |
| `pattern`, `marker` | ⚠️ | static use verified; complex cases not yet checked on a device |
| `filter` and all `fe*` primitives | ⚠️ | compiles and renders; visual result not yet checked on a device |
| `foreignObject`, `script` | ❌ | removed |

### Animatable attributes

<!-- px-check off support matrix, prose -->
| Attribute | Supported | Notes |
|---|---|---|
| `opacity`, `fillOpacity`, `strokeOpacity` | ✅ | |
| `fill`, `stroke`, `stopColor` | ✅ | colors blend through RGBA |
| `strokeWidth`, `strokeDashoffset` | ✅ | |
| `strokeDasharray` | ⚠️ | animates; the native value bridge not yet checked on a device |
| `x`, `y`, `width`, `height`, `cx`, `cy`, `r`, `rx`, `ry` | ✅ | |
| `d` (path morphing) | ✅ | keyframes must share the same command structure |
| `transform` (record keyframes holding the parts: translate, rotate, scale, …) | ✅ | per-key `translate` / `rotate` / `scale` channels are deprecated — still read, warned as [PX1107](../diagnostics.md) |
| gradient stop `offset`, `stopColor` | ✅ | |
| `fontSize` and any other numeric attribute | ✅ | |
| filter primitive attributes | ⚠️ | compiles; on-device rendering not yet checked |

### Effects

<!-- px-check schema PxEffectsSchema -->
| Effect | Supported | Notes |
|---|---|---|
| `transformBy` | ✅ | |
| `repeater` | ✅ | |
| `maskedBy` | ✅ | |
| `clipPath` | ✅ | |
| `strokeTrim` | ✅ | incl. `offset` and `subPaths: 'combined'` |
| `clone` + `retime` | ✅ | incl. the `inTime` / `outTime` window |
| `fillGradient` / `strokeGradient` | ✅ | animated stops **and** geometry | <!-- px names=fillGradient,strokeGradient -->
| Animated `gradientTransform` | ❌ | not implemented in the shared core, so unavailable on every player; a static `gradientTransform` works | <!-- px skip -->
| `textPath` | ✅ | incl. animated `startOffset` |
| `text.useGlyphs` | ✅ | |
| `show` | ✅ | reads the step the stream that plays is at; every other stream counts as at its start (React Native plays one stream) |
| `showOneChild` | ✅ | the other children stay, with opacity 0 |

### Motion, timing, references

<!-- px-check off support matrix, prose -->
| Feature | Supported | Notes |
|---|---|---|
| Motion along a path, `autoOrient` | ✅ | positions worked out in advance by the core |
| Text along a path | ✅ | two ways: native `textPath`, or one motion path per letter. The example app uses the latter — animating native `startOffset` stutters in `react-native-svg` |
| Text on a *closed* path with a non-zero `startOffset` | ⚠️ | worked around, not fixed: `react-native-svg`'s own text-on-path layout crashes on this (iOS), so the player gives such text its own *open* copy of the path; text that would wrap past the end of the loop is cut off instead. The web player is unaffected |
| Per-property `loop`, incl. ping-pong | ✅ | |
| Cubic-bezier and named easings | ✅ | |
| `definitions.animations` / `easings` / `fonts` | ✅ | |
| `node.style` (inline record) | ✅ | |
| Variables of every type: `variables`, `variant`, bindings and formulas, variants, `onVariableChange` | ✅ | a change compiles the document again — [Variables](./variables.md#react-native) |
| Predefined variables (`player.pointer`, `player.timeline.…`, `player.prefers.…`, `player.place`) | ❌ | not fed yet — they read their defaults unless your code sets them. `player.random` works |
| Variables told to the page (`tellPage`) | ❌ | `onVariableChange` hears the file's own `variable.set` only ([The page and its variables](./variables.md#the-page-and-its-variables)) |
| `cssVariables` | ❌ | no stylesheet on React Native |

### Playback and triggers

<!-- px-check off support matrix, prose -->
| Feature | Supported | Notes |
|---|---|---|
| `inTime` / `outTime` / `playbackSpeed`, `delay`, `iterations` (incl. infinite) | ✅ | |
| `iterationDirection` — all four values | ✅ | through `timeline` — see [Playback overrides](#playback-overrides) |
| `whenStopped`: the stop presets, `whenFinished` | ✅ | `animateToStart` plays back natively; the run clock behind `timeline.getTotalTime()` / `timeline.getCurrentTime()` is approximate while it plays back |
| `timeline.start()` / `play()` / `stop()` / `pause()` / `resume()` | ✅ | |
| Seeking to any time, also while playing | ✅ | |
| Playback speed (`timeline.setSpeed`): faster, slower, reverse | ✅ | |
| Trigger events `load`, `click` (a tap), `pointerDown`, `pointerUp`, in the lists that may name them | ✅ | on the whole picture |
| `when.flowStep`, `when.condition`, `variable.set`, entries with no trigger, entries on `flowStep.started` / `flowStep.finished` | ✅ | |
| The gate: `whenOutOfView`, `inViewThreshold`, `inViewDebounce` | ✅ | visibility measured against the window every 200 ms — React Native has no `IntersectionObserver`; an app in the background is out of view |
| `whenIdle` | ✅ | at rest and through the delay: the picture as drawn, or the first frame. A colour or a path the file does not write on the element shows its first frame |
| A timeline moved by a variable (`currentTime`, `smoothing`) | ✅ | |
| A flow's steps: `flow.goTo`, `flow.next` … in the file, the `flowSteps` prop, `player.flow` and `getFlow(name)`, `onFlowStepChange` | ✅ | |
| Leaving Entry by conditions (`when.entry`) | ✅ | a stream waits at its Entry as on the web ([Leaving Entry](./playback-and-triggers.md#leaving-entry--whenentry)) |
| The `flow` and `timelines` props | ✅ | the flow's first stream, or the first timeline named |
| The phone's Reduce Motion | – | not read: the animation plays, as on the web. Ask `AccessibilityInfo` and pass `showAsStatic` to respect it |
| Trigger events `hoverIn` / `hoverOut`, `keyDown` / `keyUp`, an event on one `element` or a `selector`, or with a key held | ❌ | reported (PX1606) |
| `timeline.frameRate`, `timeline.engine` | ❌ | see [Differences from the React package](#differences-from-the-react-package) |
| Several streams at once; the blend of a `transition` between steps and of a `jumpTransition` | ❌ | one stream — the first of the flow that plays (PX1605); its steps change with a cut ([Streams](./playback-and-triggers.md#streams--what-plays-at-the-same-time)) |
| A step that plays a flow | ❌ | it shows nothing of that flow and is over at once (PX1605) — [A step that plays a flow](./playback-and-triggers.md#a-step-that-plays-a-flow) |
| Play requests: `playFlow()`, `playTimelines()`, `getTimeline()`, the action `timeline.playSegment` | ❌ | `getTimeline()` answers `undefined`, the others only warn (PX1605) — use the `flow` and `timelines` props |
| Following the scroll (`timeline.type: 'scroll'`) | ❌ | reported (PX1606). Measure your `ScrollView` and pass the progress with `showAtProgress`, on a clock timeline — `timelineOptions={{ type: 'time' }}` for a file saved to follow the scroll ([Following the scroll](./playback-and-triggers.md#following-the-scroll)) |

## Monorepo setup

This section is about a general React Native problem, not one this package causes; it is
here in case you hit it. A plain Expo or React Native app with a single `node_modules` never
does. pnpm and yarn workspaces, however, can install **two physical copies** of a native
package when peer versions differ even slightly — and then the copy of `react-native-svg` the
player imports is not the one whose native views were registered, which fails at runtime with
`View config getter callback for component 'RNSVGLine' must be a function`. Two things
prevent it:

1. Keep `@types/react`, `react` and `react-native` versions aligned across every workspace
   package.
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

## Example apps

Two Expo apps in the repository show the player running on a device. Each is one command from
the repository root:

```bash
pnpm example:rn            # preview player with several animations and controls
pnpm example:rn:web        # quickest look — runs via react-native-web
pnpm example:rn:explorer   # feature explorer
```

See [`examples/react-native-preview-player`](../../examples/react-native-preview-player).

[← Nuxt](./nuxt.md) · [Contents](../../README.md#documentation) · Next: [Flows and variables in one example →](./flows-and-variables.md)
