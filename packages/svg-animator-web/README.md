# animator-web

> 📖 Full user guide: [docs/library/web-player.md](../../docs/library/web-player.md) · [all docs](../../README.md#documentation)

[![CI](https://github.com/pixodesk/pixodesk-svg-animator/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/pixodesk/pixodesk-svg-animator/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

A lightweight JavaScript library for playing SVG animations in the browser. Pixodesk Animator runs animations created in the Pixodesk editor using the Web Animations API or requestAnimationFrame. An animation starts on load, click or hover, or from your code. The library ships as ESM, CJS, and UMD bundles.

What a file can hold, and the page can steer:

- **Flows** — named steps (idle, loading, done) it moves between on events, on conditions or by `player.getFlow(name).goTo(step)`. [Flows](../../docs/library/playback-and-triggers.md#flows--named-steps-of-the-animation)
- **Several timelines** — one plays alone with `player.getTimeline(name).start()`, or several at the same time. [Flows, timelines and segments](../../docs/library/web-player.md#flows-timelines-and-segments)
- **Variables** — numbers, colours, texts, yes / no and choices, set while it plays; `onVariableChange` tells you when the file changes one. [Variables](#variables)
- **Scroll** — a timeline can follow the scroll. [Following the scroll](../../docs/library/playback-and-triggers.md#following-the-scroll)


# 🚧 **Status - This project is currently under development.**

## Usage

### Embed/Inline SVG with animation

```html
<body>
  <svg width="200" height="200" viewBox="0 0 200 200">
    <!-- animation here -->
  </svg>
</body>
```

#### CSS Keyframes

```html
<body>
  <svg width="200" height="200" viewBox="0 0 200 200">
    <!-- animation here -->
  </svg>
</body>
```

#### JS


### Declarative (HTML)

Add a `data-px-document` attribute to any element pointing to your animation JSON file, then call `createSvgAnimationPlayersFromPage()`:

```html
<div data-px-document="/animation.json"></div>

<!-- UMD -->
<script src="pixodesk-svg-animator.umd.js"></script>
<script>
  Pixodesk.SvgAnimator.createSvgAnimationPlayersFromPage();
</script>
```

Each element gets its own player, playing the file the way it was saved: `createSvgAnimationPlayersFromPage()` returns the ones it created, and `getSvgAnimationPlayer(element)` finds an element's later — use it for playback control.

### Programmatic

Use `createSvgAnimationPlayer` for full control:

```js
import { createSvgAnimationPlayer } from '@pixodesk/svg-animator-web';

// From a URL — returns a proxy immediately; control calls made before the
// document loads are queued and replayed once it's ready. It plays the way the
// file was saved: the file's own triggers start it.
const player = createSvgAnimationPlayer({
  document: '/animation.json',          // a string is always a URL
  container: '#container',
  onPlaybackFinish: () => console.log('done'),
});

// Or from an already-loaded document object
const fromObject = createSvgAnimationPlayer({ document: animationDoc, container: '#container' });

player.timeline.start();               // always from the start
player.timeline.pause();
player.timeline.setCurrentTime(500);   // 0.5 s into the current iteration — held there (paused)
player.timeline.play();                // carry on from there (start() would restart)
player.timeline.setSpeed(2);   // 2x speed (-1 plays in reverse)
player.timeline.stop();                // the flow's `whenStopped`: back to the rest pose, unless the file says otherwise
player.destroy();             // cleanup
```

### API

`createSvgAnimationPlayer(options)` takes a single options object:

<!-- px-check props PxAnimationPlayerOptions pkg=web -->
| Option | Type | Description |
| ----------- | ------------------------- | -------------------------------------------------- |
| `document`  | `string \| PxDocumentJson` | Required: a URL to fetch the animation document from (a string is always a URL), or the document object itself (a `.json` import passes as-is). `src` / `doc` until 1.25 |
| `container` | `string \| Element`       | CSS selector or element to render the SVG into      |
| `flow` | `string` | what runs: a [flow](../../docs/library/playback-and-triggers.md#flows--named-steps-of-the-animation) of the file, by name — every stream of it (1.54); with neither `flow` nor `timelines`, the file's `playByDefault`, else its first flow ([What plays](../../docs/library/playback-and-triggers.md#what-plays--playbydefault)) |
| `timelines` | `Array<string>` | …or those timelines, each whole and by itself, side by side |
| `onReady` · `onPlaybackStart` · `onPlaybackStop` · `onPlaybackPause` · `onPlaybackResume` · `onPlaybackFinish` · `onDestroy` | `() => void` | the lifecycle callbacks, inline — the same names the components take (`onReady` fires once, async: the push twin of `isReady()`; the `onPlayback…` callbacks are the playback's events, told when the act is performed; `onPlaybackFinish` only when the last pass ends by playing); plus `onWarning`, `onError`, `suppressWarnings`, `suppressErrors` for diagnostics. See [Callbacks](#callbacks) | <!-- px names=onReady,onPlaybackStart,onPlaybackStop,onPlaybackPause,onPlaybackResume,onPlaybackFinish,onDestroy,onWarning,onError,suppressWarnings,suppressErrors -->
| `onFlowStepChange` | `(flowStep: string, previous: string, flow: string, stream: string) => void` | a stream went to another [step](../../docs/library/playback-and-triggers.md#flows--named-steps-of-the-animation) — the step's name, the one it left, the flow's name and the stream's |
| `showAsStatic` | `boolean` | the picture as drawn — nothing plays, whatever the file says: no triggers, no scroll; every playback call is ignored with a warning (PX1506). Beats every other option |
| `disableActions` | `boolean` | manual: the file's triggers are switched off — nothing starts by itself, the returned api drives playback |
| `actions` | `PxActionsInput \| null` | the entries to use instead of the file's — the whole list, `[{ name: 'flow.start', triggers: [{ event: 'load' }] }]` (an entry left out is not there); `null` or `[]`: none. Left out (with the two above): the document's own triggers start, pause and stop it, the way the editor saved it |
| `timelineOptions` | `PxTimelineOptions` | per-instance override of how the document runs — its first timeline's keys — and when: a flow's settings (how a stop looks: `{ whenStopped: 'animateToStart' }`), for whichever flow plays. Merged over the file; a key left out keeps the file's value. See [Overriding from a player](../../docs/library/playback-and-triggers.md#overriding-from-a-player) |
| `variables` | `Record<string, PxVariableValue>` | values for the document's variables, by name — they win over the file's defaults; applied before the first paint. See [Variables](../../docs/library/variables.md) |
| `variant` | `string \| null` | a named set of defaults from the file's `definitions.variableVariants` |
| `cssVariables` | `boolean \| Record<string, string>` | deliver variables as CSS custom properties (`fill: var(--bg, #2a7fff)`), so the page's stylesheet sets them: `true`, or a map with a `"*"` pattern — `{ '*': 'card-*', bg: 'brand-primary' }` |
| `onVariableChange` | `(name, value, previous) => void` | told when the file's own `variable.set` changes a variable (1.49); the web player holds none: it is set, and you are told. Also when an animated value [the file tells the page about](../../docs/library/variables.md#the-page-and-its-variables) changes (1.52) |

The document plays the way it was designed with no configuration at all; `timelineOptions` and `actions` are for when
one page needs it to play differently — the same file mounted twice at two speeds, or a heartbeat that finishes its
beat before it stops. For your own transport UI, switch the file's triggers off:

```js
const player = createSvgAnimationPlayer({
  document: '/animation.json',
  container: '#box',
  timelineOptions: { iterations: 'infinite' },
  disableActions: true,   // the file's triggers off: nothing starts until timeline.start()
});
player.timeline.start();
```

It returns a `PxAnimationPlayerApi` — the player's lifecycle, `timeline`, the flows and the `variables`:

<!-- px-check props PxAnimationPlayerApi pkg=web -->
| Member                  | Description                                                       |
| ----------------------- | ----------------------------------------------------------------- |
| `timeline`              | Everything a page does to the animation — a `PxTimelineControls`, below. One object per player, made of closures (`const { start } = player.timeline` works) |
| `flow`                  | The [flow](../../docs/library/playback-and-triggers.md#flows--named-steps-of-the-animation) that plays — a `PxFlowHandle`: `start()` · `play()` · `stop()` · `pause()` · `resume()` of every stream, `goTo(step, { transition? })`, `getStream(name?)` — one stream's handle, a `PxStreamHandle` — and `getStreams()`; `next()` · `previous()` · `nextOrEntry()` · `previousOrLast()` · `get()` (the current step's name) of its only stream, `getAll()` |
| `getFlow(name?)`        | One flow by its `name` (none: the one that plays) — the same handle; it steers the flow while it plays |
| `getTimeline(name?)`   | One timeline of the file by its `name` (none: the timeline that has no name) — the same controls as `timeline`, on that timeline alone, and `playSegment(segment)`; `undefined` for a name the file does not have |
| `playFlow(name)`        | A play request: this flow plays, every stream of it from its start — whatever played before stops (1.54) |
| `playTimelines(names)` | A play request: these timelines play, each whole and by itself — whatever played before stops |
| `variables`             | The document's variables — `get` / `set` / `setVariables` / `reset`, `setVariant` … (a `PxVariablesApi`); a change is drawn on the next frame and never touches the playback. See [Variables](../../docs/library/variables.md) |
| `isReady()`             | Whether the document has loaded (relevant for URL-based creation) — calls made before are queued |
| `getRootElement()`      | The rendered SVG DOM element                                      |
| `destroy()`             | Remove the animation and clean up; every later call is ignored (PX1504) |

`player.timeline` — the buttons, the state, the seeks and both clocks (one spelling per act; until 1.25 these
methods sat flat on the player; `playOnce()`, `jumpToStart()` and `jumpToEnd()` until 1.25 — a one-iteration
timeline and `start()`, `stop()` and `setCurrentProgress()` say the same):

<!-- px-check props PxTimelineControls pkg=web -->
| Method                  | Description                                                       |
| ----------------------- | ----------------------------------------------------------------- |
| `start()`               | A playback from the start — in every state: off, finished, while playing (it restarts), paused or returning; the delay is waited again; reports `onPlaybackStart` |
| `play()`                | Start or carry on — a Play button: nothing while playing; paused resumes (`onPlaybackResume`); a picture on its way back to the start turns around (`onPlaybackStart`); otherwise starts from the start (`onPlaybackStart`) |
| `stop()`                | The built-in stop, per the flow's `whenStopped`: `jumpToStart` · `animateToStart` · `jumpToEnd` · `animateToEnd` · `animateToEndAndBack`; reports `onPlaybackStop` |
| `pause()`               | Freeze the playback at the current frame (only while playing); reports `onPlaybackPause` |
| `resume()`              | Carry on from the frozen frame (only while paused); reports `onPlaybackResume` |
| `getState()`            | The one state read — the playback's: `off` · `playing` · `paused` · `finished` · `returning` · `scrubbing` · `destroyed`; `finished` after the natural end whatever `whenFinished` then shows; a stop's `animateToStart` leg on its way back reads `returning`; a scroll timeline always reads `scrubbing` |
| `isActive()`            | A playback exists: `playing` · `paused` · `finished`              |
| `isPlaying()`           | `getState() === 'playing'` — a picture moving back to the start is not playing |
| `getDuration()`         | One pass of the content window, ms — a looping file's slider maximum (`null` before a URL loads) |
| `getCurrentTime()`      | The frame on screen: ms inside the current iteration, `0..getDuration()`; a reversed pass of `alternate` counts down |
| `setCurrentTime(ms)`    | Seek inside the current iteration; clamped to `[0, getDuration()]`. While playing it keeps playing; otherwise the playback is `paused` at that frame |
| `getCurrentProgress()`  | The position counted in iterations, in play order — `1.2` is 20 % into the second (`null` before ready) |
| `setCurrentProgress(p)` | Seek to that position; clamped to `[0, iterations]`, nothing wraps; the same seek rule |
| `getCurrentIteration()` | Which pass is playing, 0-based                                    |
| `getTotalDuration()`    | The whole playback, ms: one pass × iterations; `null` when infinite — a finite playback's slider maximum |
| `getTotalTime()` / `setTotalTime(ms)` | The playhead on the whole playback, every iteration included (0 while the delay waits); the setter seeks on it, by the same seek rule | <!-- px names=getTotalTime,setTotalTime -->
| `getTotalProgress()`    | The playhead as 0–1 of the whole playback (GSAP's `totalProgress`); `null` when endless |
| `getSpeed()` / `setSpeed(speed)` | The speed: 1 normal, 2 double, 0.5 half, negative = reverse (it multiplies with `iterationDirection`); starts at the file's `timeline.playbackSpeed`, the setter replaces it (0 is rejected — use `pause()`) | <!-- px names=getSpeed,setSpeed -->
| `getDurationAtSpeed()` / `setDurationAtSpeed(ms)` | One pass in ms at the current speed; the setter sets the speed so one pass takes `ms` | <!-- px names=getDurationAtSpeed,setDurationAtSpeed -->
| `getTotalDurationAtSpeed()` | The whole playback at the current speed; `null` when `iterations` is `'infinite'` |
| `getCurrentTimeAtSpeed()` | The playhead in the pass at the current speed: `getCurrentTime() / \|speed\|` |
| `getTotalTimeAtSpeed()` | The playhead on the whole playback at the current speed: `getTotalTime() / \|speed\|` |

Plain time names are content ms **inside the iteration**, progress counts **iterations** (`1.2` = 20 % into the
second), `total…` names span the **whole playback** (including repeats — GSAP's words), the `…AtSpeed` names are
the same values **at the current speed** — content time ÷ the speed — the one contract on every player
([Two clocks](../../docs/library/playback-and-triggers.md#two-clocks)). A seek while playing keeps playing; in
every other state it leaves the playback `paused` there, and reports nothing. On a
scroll timeline the playback verbs and the seeks are no-ops (PX1505): the scrolling owns the playhead.

### Callbacks

```js
createSvgAnimationPlayer({
  document: doc,
  container: '#container',
  onPlaybackStart:  () => { /* a playback began */ },
  onPlaybackResume: () => { /* the playback carried on after a freeze */ },
  onPlaybackPause:  () => { /* the playback was frozen (also by the out-of-view gate) */ },
  onPlaybackStop:   () => { /* the playback was stopped */ },
  onPlaybackFinish: () => { /* the last pass ended by playing (not a stop that went to the end) */ },
  onDestroy: () => { /* destroyed / cleaned up */ },
});
```

### Variables

A file can declare variables — a number, a colour, a text, yes or no, one of a list — that your page changes while it plays:

```js
const player = createSvgAnimationPlayer({
  document: '/card.json',
  container: '#card',
  variables: { bg: '#111827' },   // wins over the file's default
  variant: 'fr',                  // a named set of defaults the file carries
  onVariableChange: (name, value) => console.log(name, value),   // the file changed one itself — a click, say
});

player.variables.set('title', 'Hi');   // drawn on the next frame; the animation keeps playing
```

With `cssVariables: true` the page's stylesheet sets them instead (`.card { --bg: #111827 }`). Variants, the
stylesheet, the predefined `player.pointer` and how a change is drawn: [Variables](../../docs/library/variables.md).

### Engines

The first timeline's `engine` selects how the animated attributes get updated:

- `'auto'` (default) — the browser where it can (Web Animations API; its ScrollTimeline for scroll-driven documents), the player's frame loop where it must.
- `'native'` — the browser only (Web Animations API).
- `'js'` — the player's `requestAnimationFrame` loop only (and its own scroll measuring); honors `timeline.frameRate` on a clock timeline. Required for path morphing in Safari < 18.5.

### Document format & effects

The `document` passed to `createSvgAnimationPlayer` is the animation document (`type: 'svg'`), the
same shape as the JSON export. It comes in two modes:

- **Self-contained document** — has `children`: the player renders the SVG tree and animates it.
- **Bind-by-id document** — no `children`: the player animates a pre-existing SVG DOM:
  each `bindings` entry names an element (`element`, `"#id"`) and the named animations it plays (`animateWith`).

Elements may also carry a `node.effects` bucket (structural effects such as
`transformBy`, `repeater`, `maskedBy`, `strokeTrim`, `clone`, `fillGradient` /
`strokeGradient`, `textPath`). This player materializes and removes them at
runtime before any other normalization.

When you want the markup without a player — a static first frame, a thumbnail, a snapshot —
`renderNode` (from `@pixodesk/svg-animator-web/engine`) is that one step on its own: hand it a node and it returns the DOM element for it, or
`null` when the node renders to nothing. Give it the document's `animator.definitions` as the
second argument so named fonts resolve, and a diagnostics channel as the third to hear about
anything it skips. It renders; it does not animate. `toDomProps(props)` is the attribute half of
that step on its own: a node's attributes, resolved to what the DOM receives.

See the [JSON format reference](../../docs/format/README.md#json-format-reference) and
[Player effects](../../docs/format/README.md#player-effects) for the full schema and
examples, and [Schema at a glance](../../docs/format/README.md#schema-at-a-glance) for the whole
format as typings. The wire types live in
[`PxAnimatorTypes.ts`](../svg-animator-core/src/format/PxAnimatorTypes.ts).

