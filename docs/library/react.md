# React — `@pixodesk/svg-animator-react`

[← Web player](./web-player.md) · [Contents](../../README.md#documentation) · Next: [Next.js →](./nextjs.md)

Use this in a React or Next.js app: drop in the component, pass it the JSON, and it renders
the animation and controls its playback. It wraps the [web player](./web-player.md)
and renders the SVG with React itself, so it is SSR-safe and works in Next.js. Control it the
way that suits your code — the document's triggers, your own state, a ref, or a controlled position.

```bash
npm install @pixodesk/svg-animator-react
```

```tsx
import { SvgAnimationPlayer } from '@pixodesk/svg-animator-react';
import animation from './animation.json';

export function Logo() {
  return <SvgAnimationPlayer document={animation} />;   // plays the way the file was saved
}
```

The component renders the root `<svg>` of the document; size it with `className` / `style` or
by sizing the parent (the SVG keeps its `viewBox`).

## Control modes

With no control prop the component plays the file **the way it was saved** — its own `actions` start
it (on load, on hover, on click), behind the visibility gate; a file without triggers stays still until your
code starts it. The control props change who drives it:

<!-- px-check off the control props, prose — their types are checked under Props -->
| Prop | Mode | Who drives it |
|---|---|---|
| none (the default) | `actions` | the file's own triggers — and `playerRef`, if you pass one |
| `actions={[ … ]}` | `actions` | these entries instead of the file's |
| `disableActions` | `manual` | your code, through `playerRef` — the file's triggers are off |
| `playback="off" \| "on" \| "paused"` | `playback` | your state |
| `showAtProgress` / `showAtTime` | `fixedTime` | your position — one frame, held |
| `showAsStatic` | `static` | nobody — the picture as drawn |

TypeScript accepts ONE of them at a time (`PxControlProps` is a union); from JavaScript, set more than one
and the highest-priority one wins — `showAsStatic` → `showAtProgress` → `showAtTime` → `playback` →
`disableActions` → `actions` — and the component warns, naming both props and the winner
([PX1501](../diagnostics.md#the-props-a-component-was-given)). In every mode but the default the file's own
triggers are switched off ([Control modes — who drives it](./playback-and-triggers.md#control-modes--who-drives-it)).
`playerRef` is not a mode: it is filled in **every** mode and never changes which one you are in, so you can
always call `timeline.play()` / `timeline.pause()` / `timeline.stop()` yourself — a bare component with
`playerRef` plays as the file says AND gives you the handle. React, Vue and React Native all resolve this the
same way, from one rule in core.

### Imperative API (`playerRef`)

> **Example:** [`react/imperative`](../../examples/docs-examples/src/cases/react/imperative/) — `pnpm example:docs`, then open `#react/imperative`.

Pass a ref as `playerRef`. Once the component has mounted, the ref holds the playback API, so
any button, timer or effect in your app can start, stop, pause, or jump to any point in the animation.
`disableActions` switches the file's own triggers off, so your buttons alone drive it; leave it out and
the handle works beside the file's triggers.

```tsx
import { useRef } from 'react';
import { SvgAnimationPlayer, type PxAnimationPlayerHandle } from '@pixodesk/svg-animator-react';
import animation from './animation.json';

export function Player() {
  const playerRef = useRef<PxAnimationPlayerHandle>(null);
  return (
    <>
      <SvgAnimationPlayer document={animation} disableActions playerRef={playerRef} />
      <button onClick={() => playerRef.current?.timeline.play()}>Play</button>
      <button onClick={() => playerRef.current?.timeline.pause()}>Pause</button>
      <button onClick={() => playerRef.current?.timeline.stop()}>Stop</button>
    </>
  );
}
```

What `playerRef.current` gives you — the web API minus `destroy` / `getRootElement` / `isReady`,
because the component owns the element's lifetime: `timeline`, everything a page does to the playback, `flow` and the
other timelines ([Flows](#flows-flowsteps)), and `variables` ([Variables](#variables)). It is
core's `PxAnimationPlayerHandle`, under that one name in every framework package, so the three cannot drift
apart; `timeline` is the same `PxTimelineControls` the web player hands out — [every member is listed
there](./web-player.md#the-playback-api). The five buttons take no arguments: `timeline.start()` always plays from
the start, `timeline.play()` starts or carries on (a Play button), `timeline.stop()`, `timeline.pause()` and
`timeline.resume()`. How a stop looks is written once, in the flow's `whenStopped`
([How a stop looks](./playback-and-triggers.md#how-a-stop-looks--whenstopped)), which the handle follows exactly as the
triggers and the `playback` prop do. One spelling per act (until 1.25 the methods sat flat on the handle, and
`playOnce()`, `jumpToStart()` and `jumpToEnd()` existed — a one-iteration timeline and `start()`, `stop()` and
`setCurrentProgress()` say the same).

<!-- px-check signature pkg=react -->
```typescript
interface PxAnimationPlayerHandle {
    readonly timeline: PxTimelineControls; // start · play · stop · pause · resume — the buttons;
                                           //   getState · isActive · isPlaying — the state;
                                           //   setCurrentTime · setCurrentProgress · setTotalTime — the
                                           //   seeks; getDuration · getCurrentTime · … ·
                                           //   getTotalProgress — content time; getSpeed / setSpeed and the
                                           //   …AtSpeed reads — the speed
    readonly flow: PxFlowHandle;           // the flow that plays — start · play · stop · pause · resume, goTo(step) ·
                                           //   next() · previous() · get() · getAll(), getStream(name): the same as
                                           //   the web player's (Flows, below)
    getFlow(name?: string): PxFlowHandle | undefined;  // one flow by its name (none: the flow that plays, 1.54) —
                                           //   steers it while it plays
    getTimeline(name?: string): PxTimelineHandle | undefined;  // one timeline of the file by its `name` (none: the
                                           //   timeline with no name): the same controls on that timeline alone, and
                                           //   playSegment(segment); undefined for a name it lacks
    playFlow(name: string): void;          // a play request (1.54): this flow plays, every stream of it — whatever
                                           //   played before stops
    playTimelines(names: Array<string>): void; // a play request: these timelines play, each by itself
    readonly variables: PxVariablesApi;    // the document's variables — get · set · setVariables · reset ·
                                           //   setVariant …, the same as the web player's (Variables below)
}
```

**Two clocks.** Plain time names are content ms **inside the iteration**: `timeline.getCurrentTime()` is the
frame on screen, `0..getDuration()` — the way every animation player shows it. Progress counts iterations, in
the order they play: `timeline.getCurrentProgress()` is `1.2` 20 % into the second
([Moving the playhead](./playback-and-triggers.md#moving-the-playhead)). The `total…` names span the **whole playback** ("total" = including repeats,
GSAP's words): `timeline.getTotalDuration()` is the slider maximum for a finite playback and `null` when
`iterations` is `'infinite'` (the honest answer, no division to guard); `timeline.getTotalTime()` /
`timeline.getTotalProgress()` are the playhead on it. The `…AtSpeed` names are the same values at the current
speed: `timeline.getDurationAtSpeed()` is how long one pass takes, `timeline.getCurrentTimeAtSpeed()` /
`timeline.getTotalTimeAtSpeed()` where the playhead is; the file's `timeline.playbackSpeed` is the initial
speed and `timeline.setSpeed()` replaces it ([Two clocks](./playback-and-triggers.md#two-clocks)).
A seek (`setCurrentTime()`, `setCurrentProgress()`, `setTotalTime()`) while `playing` keeps playing; in any other
state the playback becomes `paused` at that frame and `timeline.resume()` plays on from it — a seek reports
nothing. `timeline.stop()` runs the file's stop action and reports `onPlaybackStop`. A call on a handle
whose component has unmounted is ignored ([PX1504](../diagnostics.md)); `timeline.getState()` then says
`'destroyed'`.

### Action triggers (`actions`)

> **Example:** [`react/play-using-action-triggers`](../../examples/docs-examples/src/cases/react/play-using-action-triggers/) — `pnpm example:docs`, then open `#react/play-using-action-triggers`.

The default — no prop needed: the component starts the animation the way the file says it should — on
load, on hover, on click — once enough of it is on screen.

```tsx
import { SvgAnimationPlayer } from '@pixodesk/svg-animator-react';
import animation from './animation.json';

export function Intro() {
  return <SvgAnimationPlayer document={animation} />;
}
```

It uses the triggers saved in the document — their event lists and the visibility gate
([Triggers — WHEN it plays](./playback-and-triggers.md#triggers--when-it-plays)). Pass `actions` and
that is the whole list of entries to use for this mount instead — a replacement, not a merge: an entry you leave
out is simply not there, never the file's. `actions={null}` (or `[]`) names nothing, the same as
`disableActions`. How a stop looks stays the flow's `whenStopped`, which `timelineOptions`
corrects — see [Playback overrides](#playback-overrides).

```tsx
// plays while hovered; when the pointer leaves it plays on to the end of the current pass, then rests
// (`flow.play` carries on — a hover-in on the way to the end does not restart it)
<SvgAnimationPlayer document={animation}
  actions={[
    { name: 'flow.play', triggers: [{ event: 'hoverIn' }] },
    { name: 'flow.stop', triggers: [{ event: 'hoverOut' }] },
  ]}
  timelineOptions={{ whenStopped: 'animateToEnd' }} />

// a click toggles off → playing → paused → playing (the state rule picks the entry)
<SvgAnimationPlayer document={animation}
  actions={[
    { name: 'flow.play', triggers: [{ event: 'click' }] },
    { name: 'flow.pause', triggers: [{ event: 'click' }] },
  ]} />

// a click starts it, the next click stops it
<SvgAnimationPlayer document={animation}
  actions={[
    { name: 'flow.start', triggers: [{ event: 'click' }] },
    { name: 'flow.stop', triggers: [{ event: 'click' }] },
  ]} />

// every click plays it from the start — also while it plays
<SvgAnimationPlayer document={animation} actions={[{ name: 'flow.start', triggers: [{ event: 'click' }] }]} />
```

### Flows (`flowSteps`)

A file with [flows](./playback-and-triggers.md#flows--named-steps-of-the-animation) — steps that play its timelines or
their segments, an intro, a loop, a success — is moved between them by its own `actions`, by `playerRef`
(`playerRef.current?.getFlow('button')?.goTo('success')`), or by the `flowSteps` prop. The prop is a lever: while it
holds a stream's step, your app holds that stream and the file's entries for it rest. It holds one step per stream, each
a pointer `{ flow, step }` — a step's name is unique in its flow, so it says which stream (`flowStep` until 1.35). The
`flow` prop (1.54: a flow of the file, by its name) and the `timelines` prop say what runs — a change plans again over the
same picture, with no remount.

```tsx
// the save icon follows your app: 'idle' · 'saving' · 'success' are steps of the file's flow `button`
<SvgAnimationPlayer document={saveIcon} flowSteps={[{ flow: 'button', step: status }]} onFlowStepChange={(step, previous) => console.log(previous, '→', step)} />

// two streams of one flow, at the same time — the bell follows the pointer, its badge the unread messages
<SvgAnimationPlayer document={bell} flowSteps={[{ flow: 'bell', step: hovered ? 'hover' : 'idle' }, { flow: 'bell', step: unread ? 'unread' : 'calm' }]} />

// another flow of the file than the one it plays by itself
<SvgAnimationPlayer document={weather} flow={raining ? 'storm' : 'calm'} />
```

**One timeline of several.** A file may hold several timelines — here a bird's `idle` and `jump`. Ask for one by its name:
through the ref it has the same controls as `timeline`, and as a prop it alone runs:

```tsx
// the bird jumps on a press — what played before stops
<SvgAnimationPlayer document={bird} playerRef={playerRef} />
<button onClick={() => playerRef.current?.getTimeline('jump')?.start()}>Jump</button>

// only the jump, from your own state
<SvgAnimationPlayer document={bird} timelines={['jump']} playback={isJumping ? 'on' : 'off'} />
```

The rules are in Playback & triggers: [which call stops what played](./playback-and-triggers.md#what-plays--the-pages-requests),
[several streams at the same time](./playback-and-triggers.md#streams--what-plays-at-the-same-time),
[a first step chosen by conditions](./playback-and-triggers.md#leaving-entry--whenentry) and
[a step that plays a whole flow](./playback-and-triggers.md#a-step-that-plays-a-flow).

### The picture as drawn (`showAsStatic`)

`showAsStatic` shows the SVG as drawn and nothing else, whatever the file says: no triggers, no scroll, and
every playback call on `playerRef` is ignored with a warning
([PX1506](../diagnostics.md#the-props-a-component-was-given)); the reads still answer. It beats every other
control prop — for a thumbnail, or a reduced-motion setting:

```tsx
<SvgAnimationPlayer document={animation} showAsStatic={prefersReducedMotion} />
```

### Controlled time (`showAtProgress` / `showAtTime`)

> **Example:** [`react/controlled-time`](../../examples/docs-examples/src/cases/react/controlled-time/) — `pnpm example:docs`, then open `#react/controlled-time`.

Render one frame, and move through the animation by changing the prop. The player is **not** recreated on change —
it just jumps to the new position.

```tsx
import { useRef, useState } from 'react';
import { SvgAnimationPlayer, type PxAnimationPlayerHandle } from '@pixodesk/svg-animator-react';
import animation from './animation.json';

export function Scrubber() {
  const playerRef = useRef<PxAnimationPlayerHandle>(null);
  const [time, setTime] = useState(0);
  const [max, setMax] = useState(0);
  return (
    <>
      <SvgAnimationPlayer document={animation} showAtTime={time} playerRef={playerRef}
                   onReady={() => setMax(playerRef.current?.timeline.getDuration() ?? 0)} />
      <input type="range" min={0} max={max} value={time} onChange={e => setTime(+e.target.value)} />
    </>
  );
}
```

`showAtProgress` is a position counted in **iterations**, in the order they play: `0` the first frame, `1` the
end of the first iteration, `1.2` 20 % into the second (an `alternate` second pass runs backwards, so that is
the frame at 80 %) — clamped to `0 … iterations`, no upper bound when endless, nothing wraps (0–1 of one
iteration until 1.25). `showAtTime` is milliseconds inside one iteration, `0` to `timeline.getDuration()`.
Their read twins on the handle are `timeline.getCurrentProgress()` and `timeline.getCurrentTime()`.

### Declarative playback — `playback`

> **Example:** [`react/declarative`](../../examples/docs-examples/src/cases/react/declarative/) — `pnpm example:docs`, then open `#react/declarative`.

**`playback` names a position, not a command** — a lever your app holds, like a CSS class that is
applied or not: `"off"` (no playback), `"on"` (a playback) or `"paused"` (the playback, frozen). A change of position
presses one of the built-in buttons — `off` → `on` is `timeline.start()`, `on` → `paused` is `timeline.pause()`,
`paused` → `on` is `timeline.resume()`, anything → `off` is `timeline.stop()` — and HOW a stop looks is
the flow's `whenStopped` (the file's, or `timelineOptions`), which the triggers and the handle
honour too
([How a stop looks](./playback-and-triggers.md#how-a-stop-looks--whenstopped)).
`playback="off"` performs the **stop** action (`whenStopped`: `jumpToStart`, `animateToStart`,
`jumpToEnd`, `animateToEnd` or `animateToEndAndBack`) — it does not pause; freeze with `"paused"`. With the defaults:

- **One-shot document (a single pass):** `playback="on"` plays to the end, and the last frame stays
  (`whenFinished` `hold`) — on mount too (the end pose without motion is `showAtProgress={1}`);
  `playback="off"` snaps back to the start (stop `jumpToStart`). `"on"` is a start, so it always plays
  **from the start** — an `"on"` while a stop plays the picture back jumps to the start first (a hover that
  turns around smoothly is the `'flow.play'` trigger list, or `timeline.play()` on the ref). A **mount
  with `playback="off"` presses nothing**: there is nothing to stop yet.
- **Looping document (`iterations` > 1 or `'infinite'`):** `"on"` runs, `"off"`
  snaps to rest — or, with `timelineOptions={{ whenStopped: 'animateToEnd' }}`, first plays on to the end of the
  current pass (a heartbeat should not die mid-beat) and then rests.
- **`"paused"` freezes the current frame, immediately,** and `"on"` carries on from it. A mount with
  `"paused"` starts the playback frozen on its first frame. No pair of positions is invalid: the lever has
  three, and every move between them is exactly one button.

WHY one lever (`play` / `pause` / `playState` until 1.23): two booleans had an impossible pair (`pause`
without `play`), and the one word mixed what the host asks for with what the player reports. `playback`'s
positions are requests — `off` · `on` · `paused` (`PxPlayback`); `timeline.getState()` is the readout (`playing`
or `finished` for `on`, plus the states the player reaches by itself).

The everyday recipes — the same actions, the same settings:

```tsx
// Hover icon (trash-can lid): plays on enter, plays BACK on leave, from wherever it is
// (an enter on the way back starts it again from the start)
<SvgAnimationPlayer document={lid} playback={hovered ? 'on' : 'off'} timelineOptions={{ whenStopped: 'animateToStart' }} />

// Splash / stamp — zero config: plays forward, off SNAPS back to clean.
// To replay on EVERY click, re-arm on finish — every start plays from the start:
<SvgAnimationPlayer document={splash} playback={splashing ? 'on' : 'off'}
  onPlaybackFinish={() => setSplashing(false)} />

// Spinner: runs while busy; when busy ends it finishes the current turn, then rests
<SvgAnimationPlayer document={spinner} playback={busy ? 'on' : 'off'} timelineOptions={{ whenStopped: 'animateToEnd' }} />

// Heartbeat with two buttons: Pause freezes it (the freeze inside the playback), Stop lets the beat finish first
<SvgAnimationPlayer document={beat} playback={paused ? 'paused' : running ? 'on' : 'off'}
  timelineOptions={{ whenStopped: 'animateToEnd' }} />

// Doorbell — click plays one pass, start to finish; there is no "off", so it is a ref verb:
<SvgAnimationPlayer document={bell} disableActions playerRef={playerRef} timelineOptions={{ iterations: 1 }} />
/* + onClick={() => playerRef.current?.timeline.start()} */
```

The same lever drives a pre-rendered SVG+CSS export as class names on its root —
`px-anim-enabled` (a playback exists; removing it jumps back to the start) and `px-anim-playing` (not frozen) — and the Vue
and React Native components share this component's rule (`resolveDeclarativePlayback` in core,
acting through `applyDeclarativeAction`), so the behaviour cannot drift.

A WRITE call on the ref while `playback` or `showAtProgress` / `showAtTime` own playback warns
([PX1503](../diagnostics.md)) and is applied; the next prop change reasserts the props. With `showAsStatic`
it is ignored ([PX1506](../diagnostics.md#the-props-a-component-was-given)).

## Playback overrides

> **Example:** [`playback/override-react`](../../examples/docs-examples/src/cases/playback/override-react/) — `pnpm example:docs`, then open `#playback/override-react`.

The same document can play differently in each place you mount it. Two props, the same on every
player ([Overriding from a player](./playback-and-triggers.md#overriding-from-a-player)), and
the document you passed is never modified:

- `timelineOptions` — corrections to how the file runs and when: the keys of a timeline — `iterations`,
  `playbackSpeed`, `whenFinished` … — for the file's first one, and a flow's settings — `delay`, `whenIdle`, `whenStopped`
  (how a stop looks), `whenOutOfView`, the gate numbers — for whichever flow of the file plays; whoever needs more edits
  the document.
- `actions` — the whole `actions` list to use instead of the file's
  ([Action triggers](#action-triggers-actions)). To have your code drive instead, pass
  `disableActions` — the file's triggers are then switched off and `playerRef` is the driver.

(Until 1.29 there were three: the list was `actionTriggers`, and the `actions` prop was the timeline's block —
`actions={{ 'timeline.stop': 'animateToStart' }}` is `timelineOptions={{ whenStopped: 'animateToStart' }}` now.)

Merge or replace — the one rule for the two:

<!-- px-check off merge versus replace, prose -->
| | |
|---|---|
| `timelineOptions` | **a recursive partial** — objects merge key by key, values replace, a key left out keeps the file's value |
| `actions` | **a list** that replaces the file's as a whole — its entries belong together |

```tsx
// The file loops twice and plays on load; here it loops forever and waits for timeline.start() —
// `disableActions` switches the file's triggers off, so only your code starts it.
<SvgAnimationPlayer document={animation} timelineOptions={{ iterations: 'infinite' }} disableActions playerRef={playerRef} />

// The file's triggers, with the timing corrected
<SvgAnimationPlayer document={animation} timelineOptions={{ outTime: 2000, playbackSpeed: 2 }} />

// These triggers instead of the file's, and a smooth retreat on hover-out (a hover-in on the way back turns it around)
<SvgAnimationPlayer document={animation}
  actions={[
    { name: 'flow.play', triggers: [{ event: 'hoverIn' }] },
    { name: 'flow.stop', triggers: [{ event: 'hoverOut' }] },
  ]}
  timelineOptions={{ whenStopped: 'animateToStart' }} />
```

There is no delete in `timelineOptions`: a key you leave out keeps the file's value. To get a default back, set it:

```tsx
<SvgAnimationPlayer document={animation} timelineOptions={{ delay: 0 }} />
```

`actions` works the other way: it is the whole list, so an entry you leave out is not there — write every entry
you want kept.

`actions` is not a key of `timelineOptions` — only the `actions` prop carries entries, so every key is reachable
exactly one way. The visibility gate is a flow's settings and goes in `timelineOptions`: the out-of-view behavior
(`timelineOptions={{ whenOutOfView: 'continue' }}`) and the numbers `inViewThreshold` and `inViewDebounce`
([the visibility gate](./playback-and-triggers.md#whether-it-may-run--the-visibility-gate)).

**To repeat the whole animation**, pass `timelineOptions={{ iterations: 'infinite' }}` — there is no
`loop` prop. A `loop` inside a file means something narrower: it repeats part of one property's
keyframes ([per-property loops](../format/README.md#per-property-loops)).

**To follow the scroll**, a file saved with a scroll timeline needs no prop. `timelineOptions` makes a clock file
follow it, and its `follows` also takes a ref to an element of your page — the same as `pageDomElement` with a
`selector`, without needing an id:

```tsx
const chapterRef = useRef<HTMLElement>(null);

<section ref={chapterRef}>…</section>
// The chapter, on its way across the screen, drives the chart
<SvgAnimationPlayer document={chart} timelineOptions={{ type: 'scroll', follows: chapterRef }} />
```

On a scroll timeline `timeline.getState()` reads `'scrubbing'`, no playback callback fires, and the buttons, the
seeks and `showAtProgress` are ignored (PX1505) — to drive a scroll file yourself, pass
`timelineOptions={{ type: 'time' }}` beside `showAtProgress`. The keys and the seven moments:
[Following the scroll](./playback-and-triggers.md#following-the-scroll).

Full merge rules — including what happens when the override changes the kind of timeline — are
in [Playback & triggers → How the merge works](./playback-and-triggers.md#how-the-merge-works).

## Variables

A file can declare variables — a number, a colour, a text, yes or no, one of a list — and its drawing, its timing and its
conditions read them, as they are or through a formula. Your app gives them values. Pass them as a
prop: a change is drawn on the player's next frame, with no React render of the SVG and no new player, and the
animation keeps playing:

```tsx
<SvgAnimationPlayer document={card} variables={{ bg: theme.accent, title: user.name }} variant="dark" />
```

A name that leaves `variables` goes back to the file's value; `variant` picks a named set of defaults from the
file; `cssVariables` lets the page's stylesheet set them. From code, `playerRef.current.variables.set('size', 60)`.

`onVariableChange` tells you when the file changes one itself. Here a click on the door sets its variable `isOpen` — an entry
of the file's `actions`, `variable.set` — and the page shows the same answer:

```tsx
import { useState } from 'react';
import { SvgAnimationPlayer } from '@pixodesk/svg-animator-react';
import door from './door.json';   // a boolean variable `isOpen`; a click sets it: `variable.set`, "=!isOpen"

export function Door() {
  const [isOpen, setOpen] = useState(false);
  return (
    <>
      <SvgAnimationPlayer
        document={door}
        variables={{ isOpen }}
        onVariableChange={(name, value) => { if (name === 'isOpen') setOpen(value === true); }}
      />
      <p>{isOpen ? 'Come in' : 'Closed'}</p>
    </>
  );
}
```

A variable the prop names is your app's: the file asks, your state answers. One it does not name is set by the file, and
you are told ([who owns a variable](./variables.md#the-file-sets-a-variable--variableset)). You are also told of an animated
value the file marks for the page — a counter, a mark that is reached
([The page and its variables](./variables.md#the-page-and-its-variables)).
Everything else — who wins, [variants](./variables.md#variants), the stylesheet, formulas, the predefined `player.pointer`:
[Variables](./variables.md).

## Props

Only `document` is required; everything else overrides what the document already says. React renders
the SVG; the player drives its attributes.

<!-- px-check signature pkg=react loose=SvgAnimationPlayerProps.timelineOptions -->
```typescript
const SvgAnimationPlayer: FC<SvgAnimationPlayerProps>;

interface SvgAnimationPlayerProps {
    document: PxDocumentJson;             // the animation document (a .json import passes as-is); inline only, no URL form yet
    className?: string;                   // added to the root <svg>
    style?: CSSProperties;                // set on the root <svg>

    // Playback override — see Playback overrides above:
    //   timelineOptions={{ iterations, delay, iterationDirection, playbackSpeed, inViewThreshold, … }}
    timelineOptions?: PxTimelineOptions;  // the timing, MERGED over the file's; a key left out keeps the file's
                                          //   value — how a stop looks too: timelineOptions={{ whenStopped:
                                          //   'animateToEnd' }}, and what shows once finished: { whenFinished: … }

    // Control — `PxControlProps`: ONE at a time compiles (Control modes, above); none of them = the
    // file's own triggers drive it
    playerRef?: React.RefObject<PxAnimationPlayerHandle | null>;   // never a mode: filled in every mode
    actions?: PxActionsInput | null;      // these entries INSTEAD of the file's — a list of { name, with, triggers,
                                          //   when }: [{ name: 'flow.start', triggers: [{ event: 'load' }] }]; a
                                          //   trigger its action may not name is dropped; flow.resume is derived
                                          //   when no entry names it. null or []: none
    disableActions?: boolean;             // manual: the file's triggers off — your code drives it through playerRef
    showAsStatic?: boolean;               // the picture as drawn: nothing plays, no scroll; playback calls on the
                                          //   handle are ignored (PX1506). Beats every other control prop
    showAtProgress?: number;              // controlled: a position counted in iterations — 1.2 = 20 % into the second
    showAtTime?: number;                  // controlled: ms inside one iteration, 0..getDuration()
    flowSteps?: Array<PxFlowStepRef>;     // holds these steps of the file — one { flow, step } per stream; a lever
                                          //   beside the others: the file's entries for that stream rest while it is
                                          //   set. See Flows in Playback and triggers (`flowStep` until 1.35)
    flow?: string;                        // what runs: a flow of the file, by name — every stream of it (1.54); with
                                          //   neither of the two, the file's playByDefault. A change re-plans, no remount
    timelines?: Array<string>;            // …and / or those timelines, each whole and by itself
    playback?: 'off' | 'on' | 'paused';    // a LEVER (`PxPlayback`): its position is held, a change presses one
                                          //   button — off → on timeline.start(), on → paused timeline.pause(), paused → on
                                          //   timeline.resume(), → off timeline.stop() — how a stop looks is the
                                          //   flow's whenStopped; a mount with 'off' presses nothing, with
                                          //   'paused' starts the playback frozen

    // Variables — `PxVariablesOptions` (Variables above); never a new player, never a React render of the SVG
    variables?: Readonly<Record<string, PxVariableValue>>;   // values by name — they win over the file; a name that
                                          //   leaves the prop goes back to the file's value
    variant?: string | null;              // a named set of defaults from `definitions.variableVariants`
    cssVariables?: boolean | Readonly<Record<string, string>>;   // deliver as CSS custom properties — the page's
                                          //   stylesheet sets them; a change builds the player again
    onVariableChange?: (name: string, value: PxVariableValue, previous: PxVariableValue | undefined) => void;
                                          // the file's own `variable.set` (1.49): a variable `variables` gives is the
                                          //   app's — it is not set, you are asked; set your state, the prop brings it in.
                                          //   And a told variable's animated value changed (`tellPage`, 1.52)

    // Lifecycle — no arguments
    onReady?: () => void;    // the player exists and the SVG is rendered — fires once, async;
                             //   the push twin of isReady()
    onPlaybackStart?: () => void; // a playback began — timeline.start(), timeline.play() from rest, a `flow.start` /
                             //   `flow.play` trigger, playback to 'on' / 'paused' from 'off', the gate starting it
                             //   again; a returning picture turned around by a play
    onPlaybackResume?: () => void; // the playback carried on after a freeze — timeline.resume(), timeline.play(), a
                             //   `flow.resume` trigger, playback back to 'on', or the gate when it is seen again
    onPlaybackPause?: () => void; // the playback was frozen — timeline.pause(), a `flow.pause` trigger, playback="paused",
                             //   or the gate's `pause` when it left the screen
    onPlaybackFinish?: () => void; // the last pass ended by playing — the state is 'finished', whatever whenFinished then
                             //   shows; never for a stop that goes to the end (onPlaybackStop), never for an endless loop
    onDestroy?: () => void;   // the player was destroyed — unmount, or a change that builds a new one (below)
    onPlaybackStop?: () => void;  // the playback was stopped — a `flow.stop` trigger, playback="off", timeline.stop(), the
                             //   gate's `stop`; at once, or on arrival for the stops that finish the pass first. A pause
                             //   is onPlaybackPause, the end onPlaybackFinish, a removal onDestroy; a seek reports nothing
    onFlowStepChange?: (flowStep: string, previous: string, flow: string, stream: string) => void;  // a stream went
                             //   to another step: the step's name, the one it left, the flow's name and the stream's

    // Diagnostics — the shared channel (the API at a glance): onWarning = it plays, but something was
    // ignored, degraded or misspelled; onError = this instance will not play, `playerRef` stays empty
    onWarning?: (d: PxDiagnostic) => void;
    onError?: (d: PxDiagnostic) => void;
    suppressWarnings?: boolean; suppressErrors?: boolean;
}
```

Each diagnostic is `{ code, kind, data?, message, error? }`. `code` is a number you can switch on — its description is on the [codes page](../diagnostics.md), which `message` links to; `data` carries the specifics. `kind` says **who can act on it**:
`document` (repair the file) · `host` (fix the page) · `platform` (the browser could not do it;
the player degraded) · `usage` (fix the props you passed) · `internal` (report it to us). So you
can route rather than just log — surface `document` problems in a build check, for instance. Once
you know what a document has to say and tolerate it, `suppressWarnings` keeps it out of the console.

Passing a different `document` (or changing the content of `timelineOptions`, `actions`, `cssVariables`, `className` or
`style`, or the control mode) throws the
old player away and builds a new one; the old instance emits `onDestroy` on its
way out. Changing `showAtProgress` / `showAtTime`, `playback`, `flowSteps`, `flow`, `timelines`, `variables` or `variant` does
not recreate anything.

## CSS-flavor SVGs — `SvgCssAnimationPlayer`

> **Example:** [`react/css-svgr`](../../examples/docs-examples/src/cases/react/css-svgr/) — `pnpm example:docs`, then open `#react/css-svgr`.

For a **pre-rendered SVG + CSS animation** file imported as a component with
[SVGR](https://react-svgr.com/) (`@svgr/webpack`, `vite-plugin-svgr`), this small wrapper adds
the triggers and the visibility gate. It renders a `<div>` of its own around your SVG component —
that is what `SvgCssAnimationPlayer` becomes on the page — and starts, pauses or stops the
animation by switching the file's CSS classes on that `<div>`. Its props are `SvgAnimationPlayer`'s
names, narrowed where a class toggle can do less (`SvgCssAnimationPlayerProps` is derived from
`SvgAnimationPlayerProps`, so the two cannot drift):

```tsx
import { SvgCssAnimationPlayer } from '@pixodesk/svg-animator-react';
import AnimationSvg from './animation.svg?react';   // vite-plugin-svgr

export function HoverLogo() {
  return (
    <SvgCssAnimationPlayer
      actions={[
        { name: 'flow.play', triggers: [{ event: 'hoverIn' }] },
        { name: 'flow.pause', triggers: [{ event: 'hoverOut' }] },
      ]}
      style={{ width: 400, height: 400 }}>
      <AnimationSvg />
    </SvgCssAnimationPlayer>
  );
}
```

`actions` is the JSON player's list — the same entries over the same events, read by
the same rules ([Triggers — WHEN it plays](./playback-and-triggers.md#triggers--when-it-plays)) —
and the gate is the same gate. Unlike the JSON component, it has no file triggers to fall back on: a
script-free SVG imported as a component carries none the component could read. So with no `actions`
(or `null`, or an empty list) nothing starts the animation; to play on load, say so:
`actions={[{ name: 'flow.start', triggers: [{ event: 'load' }] }]}`. The gate numbers go in `timelineOptions`, as on the JSON
component: `timelineOptions={{ inViewThreshold: 1 }}`.

<!-- px-check signature pkg=react loose=SvgCssAnimationPlayerProps.timelineOptions -->
```typescript
// Wraps the SVG in a div and drives it by toggling class names — `px-anim-enabled` once
// started (paused), plus `px-anim-playing` while running.
const SvgCssAnimationPlayer: FC<SvgCssAnimationPlayerProps>;

// DERIVED from SvgAnimationPlayerProps — the same names, narrowed; a type-level guard fails to
// compile the moment one drifts
interface SvgCssAnimationPlayerProps {
    children: ReactNode;                  // the SVGR-imported SVG component
    actions?: PxActionsInput | null;      // a list of entries { name, triggers }: flow.start · flow.play ·
                                          //   flow.stop · flow.pause · flow.resume, each triggered on
                                          //   'load' | 'hoverIn' | 'hoverOut' | 'click'; flow.resume is derived when
                                          //   no entry names it. None given: nothing starts it
    timelineOptions?: { inViewThreshold?: number; inViewDebounce?: number; whenOutOfView?: PxOutOfViewBehavior };
                                          // the gate only: 0–1 of the SVG on screen before it may run (default
                                          //   0.5; 0 = any visible pixel), ms it must hold first (150), and
                                          //   whenOutOfView: 'pause' (default) | 'continue' | 'stop' (replays on
                                          //   the next entry) while nobody can see it
    className?: string;                   // on the wrapper div
    style?: CSSProperties;                // on the wrapper div
}
```

**Accepted limits** of a class toggle — how the moves look stays in the file's CSS, so here:

- a start that is not from rest restarts by remounting the content — a class cannot rewind keyframes;
- the stop is always `jumpToStart` — a class cannot play keyframes backwards or on to their end;
- there is no `finished` state — the class toggle does not see the CSS animation end;
- `whenIdle` and `whenFinished` are the file's own CSS and are not changed from here.

> ⚠️ **Don't put the SAME SVG file on a page twice.** You can have as many
> `<SvgCssAnimationPlayer>` on a page as you like, each with a *different* file. What does not
> work is the *same* file twice: the imported component is the file's markup, element ids
> included, so two copies share the same ids and their masks and gradients cross over. To show
> one animation several times, use the JSON component instead — the player gives every copy
> its own ids ([read more](https://pixodesk.com/docs/svga/prerendered-svg/on-the-web#the-same-file-twice-on-one-page)).

SVGR strips `<script>` tags, so only the pure CSS flavor works this way. Files with scripts
(JS triggers / JS animation) should be inlined as raw HTML, or switched to JSON.

## API reference

Everything is spelled out above: `SvgAnimationPlayer` and its props under [Props](#props), the
handle under [Imperative API](#imperative-api-playerref), `SvgCssAnimationPlayer` under
[CSS-flavor SVGs](#css-flavor-svgs--svgcssanimationplayer). The callbacks and diagnostics are
the shape every player shares — [the API at a glance](./README.md#the-api-at-a-glance).

<!-- px-check exports @pixodesk/svg-animator-react -->
Also exported: **●** `SvgAnimationPlayerProps`, `SvgCssAnimationPlayerProps` (derived from it),
`PxAnimationPlayerHandle` and its `PxTimelineControls` (what `timeline` is), the [variables](./variables.md) types `PxVariableValue`, `PxVariablesApi`, `PxVariablesOptions`, `SvgAnimationPlayerCallbacks` (the `on*` props as a standalone type), and `PxDocument`
(the strict document type, for a document built in code — [TypeScript](./installation.md#typescript)).

[← Web player](./web-player.md) · [Contents](../../README.md#documentation) · Next: [Next.js →](./nextjs.md)
