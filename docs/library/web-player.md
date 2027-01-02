# Web player — `@pixodesk/svg-animator-web`

[← Installing the players (overview)](./installation.md) · [Contents](../../README.md#documentation) · Next: [React →](./react.md)

Use this on a plain web page — or anywhere you write JavaScript without a framework — to play
a JSON animation with full control. Hand it the document and it builds the SVG DOM, drives the
animation with the Web Animations API or a frame loop, and wires up hover / click / scroll
triggers for you. It ships as ESM, CJS and UMD (global `Pixodesk.SvgAnimator`), so it fits a
bundler or a plain `<script>` tag equally well.

```bash
npm install @pixodesk/svg-animator-web
```

## Ways to use it

### Declarative — `data-px-document`

> **Example:** [`web/declarative`](../../examples/docs-examples/src/cases/web/declarative/) — `pnpm example:docs`, then open `#web/declarative`.

Point an element at the JSON file and call `createSvgAnimationPlayersFromPage()` once the DOM is ready. The
script is the UMD build, copied from the npm package into your site — see
[Installing the players (overview)](./installation.md#builds--esm-cjs-and-umd):

```html
<div data-px-document="/bouncing-ball.json" style="width: 300px; height: 300px"></div>

<script src="/js/pixodesk-svg-animator.umd.min.js"></script>
<script>Pixodesk.SvgAnimator.createSvgAnimationPlayersFromPage();</script>
```

`bouncing-ball.json` is the whole document — a ball on an eased, alternating bounce. (The
comments are explanatory; JSON does not allow comments, so the real file has none.)

```js px-player
{
  // The root <svg> element — plain SVG, written as JSON
  "type": "svg",
  "viewBox": "0 0 400 400",

  // ADDED: the playback settings — how long, how many times, what starts it
  "animator": {
    "timelines": [
      { "outTime": 1000, "iterations": "infinite", "iterationDirection": "alternate" }
    ],
    "actions": [ { "name": "flow.start", "triggers": [ { "event": "load" } ] } ]
  },
  "children": [
    {
      // A plain SVG <circle> with ordinary attributes
      "type": "circle",
      "id": "ball",
      "cx": 0, "cy": 0, "r": 40, "fill": "#0087ff",

      // ADDED: the circle's animation — keyframes for its position
      "animate": {
        "transform": {
          "keyframes": [
            { "time": 0,    "value": { "translate": [200, 60] },  "easing": [0.33, 0, 0.67, 0.33] },
            { "time": 1000, "value": { "translate": [200, 340] } }
          ]
        }
      }
    }
  ]
}
```

Every matching element gets its own player (the [playback API](#the-playback-api) below):
`createSvgAnimationPlayersFromPage()` returns the ones it created, and `getSvgAnimationPlayer(element)` finds an
element's later. Calling `createSvgAnimationPlayersFromPage()` again only picks up elements that do not have
a player yet, so it is safe to call after inserting new content. Each file plays on its own triggers, as
on every player; the call's options apply to every player it creates — `actions` gives them all other
triggers, `disableActions: true` leaves the driving to your code (`getSvgAnimationPlayer(element)`),
`showAsStatic: true` shows each picture as drawn.

### Programmatic — `createSvgAnimationPlayer(options)`

> **Example:** [`web/programmatic`](../../examples/docs-examples/src/cases/web/programmatic/) — `pnpm example:docs`, then open `#web/programmatic`.

Use `createSvgAnimationPlayer` when you want to start the animation from code, react to what it does,
or control it after it has loaded. It returns the playback API at once — even while the
document is still loading from a URL.

```html
<div id="hero" style="width: 300px; height: 300px"></div>
```

```js
import { createSvgAnimationPlayer } from '@pixodesk/svg-animator-web';
import animationDoc from './bouncing-ball.json';

// from a URL — returns immediately; control calls made before the file loads are
// queued and replayed in order once it is ready
const player = createSvgAnimationPlayer({
  document: '/bouncing-ball.json',          // a string is always a URL
  container: '#hero',                       // plays the way the editor saved it — the file's own triggers
  onPlaybackFinish: () => console.log('done'),
});

// or from a document object you already have — imported, fetched, or built in code
const player2 = createSvgAnimationPlayer({ document: animationDoc, container: document.getElementById('hero') });

player.timeline.start();
```

#### Options

<!-- px-check signature pkg=web -->
```typescript
// Create a player. `document` is required — a URL (a string is always a URL) or the
// document itself; leaving it out throws. With a URL, control calls made before the fetch
// resolves are queued and replayed in order, so
// `createSvgAnimationPlayer({ document: url }).timeline.start()` works as written. A failed fetch or an
// invalid document reaches `onError` — and `console.error` when no handler is given;
// `isReady()` stays false either way.
function createSvgAnimationPlayer(options: PxAnimationPlayerOptions): PxAnimationPlayerApi;

interface PxAnimationPlayerOptions {
    document: string | PxDocumentJson;     // a URL to fetch the JSON document from, or the document
                                           //   itself (a .json import passes as-is). `src` / `doc` until 1.25
    flow?: string;                         // what runs: a flow of the file, by name — every stream of it (1.54);
                                           //   with neither of the two the file says — its playByDefault, else its
                                           //   first flow — Flows in Playback and triggers
    timelines?: Array<string>;             // …and / or those timelines, each whole and by itself, side by side
                                           //   (names — the timeline with no name: getTimeline().start())
    container?: string | Element;          // CSS selector or element to render into (its content is
                                           //   replaced). Omit it to animate an SVG already in the
                                           //   page, found by the document's `id`

    // Callbacks, inline: `PxAnimationPlayerCallbacks`, the one shape every player takes — see
    // Callbacks below; the shape itself is spelled out once, in the library overview
    onReady?: () => void;   // the player exists and the SVG is rendered — once, async;
                            //   the push twin of isReady() (no polling while a URL loads)
    onPlaybackStart?: () => void;  onPlaybackStop?: () => void;     // the playback's two buttons, when performed
    onPlaybackPause?: () => void;  onPlaybackResume?: () => void;   // the freeze inside it (the gate's too)
    onPlaybackFinish?: () => void;  onDestroy?: () => void;
    onFlowStepChange?: (flowStep: string, previous: string, flow: string, stream: string) => void;   // a stream
                                           //   went to another step: the step's name, the one it left, the flow's
                                           //   name and the stream's
    onWarning?: (d: PxDiagnostic) => void;
    onError?: (d: PxDiagnostic) => void;
    suppressWarnings?: boolean;  suppressErrors?: boolean;

    // Control — `PxCommonControlProps`, one at a time (a mix warns, PX1501). None of them: the
    // document's own `animator.actions` start, pause and stop it, behind the visibility gate —
    // the way the editor saved it — and the returned api drives it too.
    showAsStatic?: boolean;                // the picture as drawn: nothing plays, whatever the file says — no
                                           //   triggers, no scroll; every playback call is ignored (PX1506).
                                           //   Beats every other option
    disableActions?: boolean;              // manual: the file's triggers off — nothing starts by itself, the
                                           //   returned api (`timeline.start()`, `timeline.setCurrentTime()`) drives it
    actions?: PxActionsInput | null;       // the entries INSTEAD of the file's, as a whole (an entry left
                                           //   out is not there, never the file's); null or []: none

    // Per-instance playback override: `PxPlaybackOverride<Element>`; the document is never modified.
    // The rules: Playback settings & triggers → Overriding from a player
    timelineOptions?: PxTimelineOptions<Element>;  // MERGED over the document's first timeline — its keys — and over
                                           //   the settings of whichever flow plays: delay, whenIdle,
                                           //   whenStopped, whenOutOfView, the gate numbers. A key left out keeps
                                           //   the file's value. How a stop looks: { whenStopped: 'animateToStart' }. On a scroll timeline `follows`
                                           //   also takes an element: { type: 'scroll', follows: chapterEl }

    // Variables — `PxVariablesOptions`, the same on every player (Variables guide). Applied before the
    // first paint; later changes go through `player.variables`
    variables?: Readonly<Record<string, PxVariableValue>>;   // values by name — they win over the file
    variant?: string | null;               // a named set of defaults from `definitions.variableVariants`
    onVariableChange?: (name: string, value: PxVariableValue, previous: PxVariableValue | undefined) => void;
                                           // told when the file's own `variable.set` changes a variable (1.49), and when
                                           //   a told variable's animated value changes (`tellPage`, 1.52)
    cssVariables?: boolean | Readonly<Record<string, string>>;   // deliver variables as CSS custom properties,
                                           //   so the page's stylesheet sets them: true, or { '*': 'card-*', bg: 'brand-primary' }
}
```

By default there is nothing to configure: the player takes the window, iterations, iteration
direction, what starts and stops the animation, how a stop looks and the engine from the
`animator` block inside the JSON — the settings you chose in the editor. So a file plays the way
it was saved: one saved with `{ "name": "flow.start", "triggers": [{ "event": "load" }] }` plays at once, one without triggers stays still until
your code calls `timeline.start()`.

The control options change who drives it — one at a time
([Control modes](./playback-and-triggers.md#control-modes--who-drives-it)):

<!-- px-check off the control options, prose — their types are checked in the signature block above -->
| Option | The player… |
|---|---|
| none (the default) | plays on the file's own triggers; the returned api works too |
| `actions: [ … ]` | plays on these entries instead of the file's |
| `disableActions: true` | ignores the file's triggers — nothing starts until your code says so |
| `showAsStatic: true` | shows the picture as drawn — nothing plays, playback calls are ignored with a warning (PX1506) |

`timelineOptions` and `actions` are there for when one page needs it to play differently — the same file
mounted twice at two speeds, or a heartbeat that should finish its beat before it stops. For your own transport
UI, switch the file's triggers off, and nothing starts until you say so:

```js
const player = createSvgAnimationPlayer({
  document: '/bouncing-ball.json',
  container: '#box',
  timelineOptions: { iterations: 'infinite', whenStopped: 'animateToEnd' },
  disableActions: true,
});
player.timeline.start();
player.timeline.stop();   // plays on to the end of the current pass, then rests
```

Merge or replace — the one rule for the two:

<!-- px-check off merge versus replace, prose -->
| | |
|---|---|
| `timelineOptions` | **a recursive partial** — objects merge key by key, values replace, a key left out keeps the file's value |
| `actions` | **a list** that replaces the file's as a whole — its entries belong together; an entry left out is not there, never the file's |

So the timing you do not mention stays as the file has it; to use other triggers than the file's, give
`actions` the entries themselves —
`actions: [{ name: 'flow.play', triggers: [{ event: 'hoverIn' }] }, { name: 'flow.pause', triggers: [{ event: 'hoverOut' }] }]`. Full rules — what happens when
the override changes the kind of timeline — are in
[Playback settings & triggers → Overriding from a player](./playback-and-triggers.md#overriding-from-a-player).
Every field and its meaning is in [Playback settings & triggers](./playback-and-triggers.md).

**Following the scroll.** A file saved with a scroll timeline needs nothing: create the player and the scrolling
moves the playhead. `timelineOptions` makes a clock file follow the scroll, and its `follows` also takes an
element of your page instead of a word:

```js
// Held in the centre of the screen for three screens of scrolling, playing meanwhile
createSvgAnimationPlayer({ document: '/ball.json', container: '#box',
  timelineOptions: { type: 'scroll', holdOnScreen: { at: 'center', forScreens: 3 } } });

// The chapter, on its way across the screen, drives the chart
createSvgAnimationPlayer({ document: '/chart.json', container: '#chart',
  timelineOptions: { type: 'scroll', follows: document.querySelector('#chapter-2') } });
```

The keys, the seven moments and what page code can still do:
[Following the scroll](./playback-and-triggers.md#following-the-scroll).

## The playback API

`createSvgAnimationPlayer` returns a `PxAnimationPlayerApi`: the player's own lifecycle, `timeline` — a
`PxTimelineControls`, everything a page does to the animation — and `flow`, a `PxFlowHandle`, the
[flow](./playback-and-triggers.md#flows--named-steps-of-the-animation) that plays. One interface on every player (web, React,
Vue, React Native and `bind`), one time contract over two clocks: **plain names are content ms inside
the iteration, `total…` names span the whole playback, `…AtSpeed` names the same values at the current speed —
content time ÷ the speed**; a seek clamps; a speed of `0` is rejected ([Two clocks](./playback-and-triggers.md#two-clocks)).
An entry of a file's `actions` is one of these calls, written down: `"flow.start"` is `player.getFlow().start()`, with
`"with": { "flow": "aquarium" }` it is `player.getFlow('aquarium').start()`, and
`"flow.goTo"` with `{ "flow": "aquarium", "step": "jump" }` is `player.getFlow('aquarium').goTo('jump')` —
[all of them, side by side](./playback-and-triggers.md#the-players-functions--and-the-same-calls-in-a-file).
`player.timeline.start()` and its four siblings press the same buttons on everything that plays (until 1.25 the methods sat flat on
the player; `playOnce()`, `jumpToStart()` and `jumpToEnd()` until 1.25 — `start()` on a one-iteration timeline,
`stop()` and `setCurrentProgress()` say the same).

<!-- px-check signature pkg=web -->
```typescript
// What `createSvgAnimationPlayer` returns — core's `PxAnimationPlayerApi<Element>`.
interface PxAnimationPlayerApi {
    readonly timeline: PxTimelineControls; // everything a page does to the animation — below. With several
                                           //   streams its buttons and speed act on every one, its
                                           //   reads and seeks on the first — its current step
    readonly flow: PxFlowHandle;           // the flow that plays (1.35) — below, the same as getFlow(); while a
                                           //   stream is at a step, its playback is that step's
    getFlow(name?: string): PxFlowHandle | undefined;  // one flow by its name — none: the flow that plays (1.54);
                                           //   steers it while it plays; undefined for a name the file does not have
    getTimeline(name?: string): PxTimelineHandle | undefined;  // one timeline by its name (none: the timeline
                                           //   with no name) — its controls act on what plays it, and
                                           //   playSegment(segment); undefined for a name the file does not have
    playFlow(name: string): void;          // a PLAY REQUEST (1.54): this flow plays, every stream of it from its
                                           //   start — whatever played before stops; a name the file lacks plays nothing
    playTimelines(names: Array<string>): void; // a PLAY REQUEST: these timelines play, each whole and by itself —
                                           //   whatever played before stops, the flow too
    readonly variables: PxVariablesApi;    // the document's variables: get / set / setVariables / reset,
                                           //   variants — see Variables
    isReady(): boolean;                    // true once a document from a URL has loaded and rendered
    getRootElement(): Element | null;      // the rendered <svg>; null before ready
    destroy(): void;                       // stop, remove the SVG it rendered, release everything; fires onDestroy
}

// `player.timeline` — ONE object per player, made of closures: `const { start } = player.timeline` works.
// Calls made before a document from a URL has loaded are queued; after destroy() every call is a no-op.
interface PxTimelineControls {
    start(): void;                         // a playback FROM THE START, in every state — off, finished, while
                                           //   playing (it restarts), paused (the freeze is dropped) or
                                           //   returning; the delay is waited again. Reports onPlaybackStart
    play(): void;                          // start or carry on — what a Play button wants: nothing while
                                           //   playing; paused resumes (onPlaybackResume); a picture on its
                                           //   way back to the start turns around and plays forward from where
                                           //   it is (onPlaybackStart); otherwise starts from the start
    stop(): void;                          // the built-in stop, per the flow's `whenStopped`
                                           //   (jumpToStart · animateToStart · jumpToEnd · animateToEnd ·
                                           //   animateToEndAndBack) — what a `flow.stop` trigger does;
                                           //   reports onPlaybackStop (on arrival for the stops that finish the pass)
    pause(): void;                         // freeze the current frame (only while playing); onPlaybackPause
    resume(): void;                        // carry on from the frozen frame (only while paused); onPlaybackResume
    getState(): PxPlaybackState;           // the one state read — the playback's: 'off' (no playback: before the first
                                           //   start, or back at the rest pose) | 'playing' | 'paused' (also after
                                           //   a seek made while not playing) | 'finished' (reached its end,
                                           //   whatever `whenFinished` then shows) | 'returning' (no playback, but
                                           //   the picture still plays back to the rest pose — a stop's return leg)
                                           //   | 'scrubbing' (a scroll timeline, always: the scrolling moves the
                                           //   playhead) | 'destroyed' (after destroy(); every call is then a no-op)
    isActive(): boolean;                   // a playback exists: playing · paused · finished
    isPlaying(): boolean;                  // getState() === 'playing' — a picture moving back is not playing

    // Content time, ONE iteration — the plain time names
    getDuration(): number | null;          // one pass of the content window (`outTime − inTime`), ms —
                                           //   a looping file's slider maximum; null before a URL loads
    getCurrentTime(): number | null;       // the frame on screen: ms inside the current iteration,
                                           //   0..getDuration(); a reversed pass of `alternate` counts down
    setCurrentTime(time: number): void;    // seek inside the current iteration; clamped to [0, getDuration()].
                                           //   The seek rule: playing, it continues from there; in any other
                                           //   state the playback is `paused` at that frame — a slider steps
                                           //   through it this way, and resume() plays on from it
    getCurrentProgress(): number | null;   // the position counted in iterations, in play order: 0.5 half-way
                                           //   through the first, 1.2 20 % into the second; null before ready
    setCurrentProgress(progress: number): void; // seek to that position — clamped to [0, iterations], no upper
                                           //   bound when endless, nothing wraps; the seek rule as above
    getCurrentIteration(): number;         // which pass is playing, 0-based

    // Content time, the WHOLE playback — the `total…` names
    getTotalDuration(): number | null;     // one pass × iterations; null when infinite — a finite playback's
                                           //   slider maximum, no division to guard. The delay is not counted
    getTotalTime(): number | null;         // the playhead on the whole playback, every iteration included;
                                           //   0 while the delay waits; unbounded on an endless file
    setTotalTime(time: number): void;      // seek on the whole playback; clamped to [0, getTotalDuration()];
                                           //   the seek rule as above
    getTotalProgress(): number | null;     // the playhead as 0–1 of the whole playback (GSAP's totalProgress);
                                           //   null when endless

    // The speed, and the same values at it — the `…AtSpeed` names
    getSpeed(): number;                    // 1 normal, 2 double, 0.5 half, negative plays backwards (on top
                                           //   of `iterationDirection`: a `reverse` pass at −1 plays forwards);
                                           //   starts at the file's `timeline.playbackSpeed`
    setSpeed(speed: number): void;         // replaces it — no hidden product with the file's value;
                                           //   0 and non-finite are rejected with a warning — use pause()
    getDurationAtSpeed(): number | null;   // one pass in ms at the current speed: getDuration() / |speed|
    setDurationAtSpeed(ms: number): void;  // the speed asked for as a length: one pass takes `ms` at it
    getTotalDurationAtSpeed(): number | null; // the whole playback at the current speed; null when `iterations` is 'infinite'
    getCurrentTimeAtSpeed(): number | null;   // the playhead in the pass at the current speed: getCurrentTime() / |speed|
                                           //   — derived from the position, never a stopwatch
    getTotalTimeAtSpeed(): number | null;  // the playhead on the whole playback at the current speed: getTotalTime() / |speed|
}

// The five buttons of a flow — every stream of it does it; an event or a call is answered once, for the whole flow (1.54)
interface PxPlaybackButtons {
    start(): void;                         // from the first steps, always — the flow's `delay` is waited again
    play(): void;                          // start, or carry on after a pause; nothing while playing
    stop(): void;                          // a flow of one timeline: as its `whenStopped` says; else every stream is back at its first step
    pause(): void;                         // freeze
    resume(): void;                        // carry on from there
}

// A flow's handle — `player.getFlow(name)`; `player.flow` and `getFlow()`: the flow that plays (1.54). The same names as
// the file's actions: `flow.goTo` with { "flow": "f", "step": "intro" } ↔ getFlow('f').goTo('intro'), `flow.next` ↔ next().
// It steers a flow that plays — on one that does not, nothing (PX1508): playFlow() plays it.
//   start() … resume()  every stream of the flow — in a file that writes no flow, getFlow() is its timeline
//   goTo(step)          the stream that holds the step goes to it
//   next() … get()      its ONLY stream's; with several, nothing (PX1511): getStream(name).next()
//   getAll()            every step's name, stream by stream
interface PxFlowHandle extends PxPlaybackButtons, PxFlowControls {
    getStream(name?: string): PxStreamHandle | undefined;  // one of its streams (none: its only one); undefined for a
                                           //   name it does not have
    getStreams(): Array<string>;           // its streams' names, in order — a timeline that is a stream by
                                           //   itself has none: player.getTimeline(its name)
}

// One stream of a flow — `player.getFlow(f).getStream(name)` (1.54): its moves. It has no buttons: the flow plays as a whole
interface PxStreamHandle extends PxFlowControls {}

// The moves — how a stream goes from step to step
interface PxFlowControls {
    goTo(step: string, options?: PxFlowMoveOptions): void; // go to that step and play it (a name the flow lacks
                                           //   is ignored; the current one plays again from its start), handed over by
                                           //   `options.transition` — none: a cut
    next(options?: PxFlowMoveOptions): void; // the next step; on the last, nothing. While a change runs, counted
                                           //   from where it is heading
    previous(options?: PxFlowMoveOptions): void;       // the previous one; on the first, nothing
    nextOrEntry(options?: PxFlowMoveOptions): void;     // as next(); after the last, where the stream starts
    previousOrLast(options?: PxFlowMoveOptions): void; // as previous(); before the first, the last
    get(): string | undefined;             // the current step's name — none while the flow does not play, or waits at Entry
    getAll(): Array<string>;               // its steps' names, in order
}

// How a move goes this time
interface PxFlowMoveOptions {
    transition?: PxStepTransition;         // how the step left hands over to the step entered — { starts, duration,
                                           //   easing, sameAttribute, previousStep, nextStep, nextStepStartsAt,
                                           //   ifInterrupted }; none: a cut (Transitions between steps)
}

// One timeline's handle — `player.getTimeline(name)`: the timeline controls (below), and its segments
interface PxTimelineHandle extends PxTimelineControls {
    playSegment(segment: string): void;    // play one of its segments, by the segment's settings, and rest at its end;
                                           //   a play request when the timeline does not play by itself (the flow
                                           //   stops). start() plays the whole timeline again — nothing is kept
}

// The file's arguments of these calls — an entry's `with`: of a playback action, of a go-to, of a next or a previous
interface PxFlowPlaybackActionArgs {
    flow?: string;                         // none: the flow that plays — getFlow()
}
interface PxGoToActionArgs {
    flow: string;                          // the flow — a name of `animator.flows`
    step: string;                          // the step — a name of its steps
    transition?: PxStepTransition;
}
interface PxFlowStepActionArgs {
    flow: string;                          // the flow — required
    stream?: string;                       // the stream that moves (1.54) — may be left out in a flow with one stream;
                                           //   with several, a move that names none moves nothing
    transition?: PxStepTransition;
}
```

**Two clocks.** Plain time names are content ms **inside the iteration**: `timeline.getCurrentTime()` is the frame on
screen, `0..getDuration()`, so a time slider for a looping file spans one pass and wraps — the way
lottie-web's `currentFrame` and GSAP's `time()` read. **Progress counts iterations, in the order they play**:
`timeline.getCurrentProgress()` reads `1.2` 20 % into the second iteration, and `setCurrentProgress(1.2)` goes
there (an `alternate` second pass runs backwards, so that is the frame at 80 %); nothing wraps, so `1` is the
last frame of the first iteration. A 0–1 bar for every pass is `getCurrentTime() / getDuration()`. A seek
while `playing` keeps playing; in every other state the playback becomes `paused` at that frame and
`timeline.resume()` plays on from it — a seek reports no callback
([Moving the playhead](./playback-and-triggers.md#moving-the-playhead)). The `total…` names span the **whole playback** —
"total" means including repeats, GSAP's words exactly (`time` / `totalTime`, `duration` /
`totalDuration`, `progress` / `totalProgress`): `timeline.getTotalDuration()` is the slider maximum for a finite
playback and `null` when `iterations` is `'infinite'` (the honest answer, no division to guard);
`timeline.getTotalTime()` / `timeline.getTotalProgress()` are the playhead on it, `timeline.getCurrentIteration()`
says which pass. The `…AtSpeed` names are the same values **at the current speed** — content time ÷ the speed:
`timeline.getDurationAtSpeed()` is how long one pass takes, `timeline.getTotalDurationAtSpeed()` the whole playback
("finishes in 3 s"), `timeline.getCurrentTimeAtSpeed()` / `timeline.getTotalTimeAtSpeed()` where the playhead is.
The file's `timeline.playbackSpeed` is the initial speed and `timeline.setSpeed()` replaces it. On a scroll
timeline the scroll owns the playhead: `timeline.getState()` reads `'scrubbing'`, no playback callback fires,
and the buttons and the seeks are ignored with a `usage` warning
([PX1505](../diagnostics.md#the-props-a-component-was-given)) — the reads still answer
([Following the scroll](./playback-and-triggers.md#from-page-code)). After `destroy()` every
call is ignored with a `usage` warning ([PX1504](../diagnostics.md)) and `timeline.getState()` says
`'destroyed'`.

```html
<div id="hero" style="width: 300px; height: 300px"></div>
<input id="time-slider" type="range" min="0" value="0">
```

```js
import { createSvgAnimationPlayer } from '@pixodesk/svg-animator-web';

const slider = document.querySelector('#time-slider');
const player = createSvgAnimationPlayer({
  document: '/bouncing-ball.json',
  container: '#hero',
  // §14: no polling isReady(), no hard-coded maximum — the document knows its own length
  onReady: () => { slider.max = String(player.timeline.getDuration()); },
});

slider.addEventListener('input', () => {
  player.timeline.pause();                                // a playing animation would carry on from the new frame
  player.timeline.setCurrentTime(Number(slider.value));   // from 0 to timeline.getDuration(), in ms — one iteration;
                                                          //   the playback is `paused` there, resume() plays on
});

// A slider over the WHOLE playback of a finite file: the `total…` pair
// slider.max = String(player.timeline.getTotalDuration() ?? player.timeline.getDuration());
// player.timeline.setTotalTime(Number(slider.value));
```

## Flows, timelines and segments

A file can hold more than one thing to play: several **timelines**, named parts of a timeline — its **segments** — and
**flows**. A flow holds **streams**, which play at the same time, and a stream holds **steps**, which take turns, each
playing a timeline or one of its segments
([Flows](./playback-and-triggers.md#flows--named-steps-of-the-animation)). With no word from your page the file plays
ONE flow, every stream of it: the one its `playByDefault` names, else its first — and a file that writes no flow, its
first timeline. Your page steers what plays, or asks for something else:

```js
import { createSvgAnimationPlayer } from '@pixodesk/svg-animator-web';
import saveButton from './save-button.json';

// save-button.json: a timeline `save` cut in three segments, and a flow `button` — one stream, with a step for each:
// `intro`, `loading`, `success`
const player = createSvgAnimationPlayer({
  document: saveButton,
  container: '#save',
  onFlowStepChange: (step, previous, flow) => console.log(flow, previous, '→', step),
});

// steer a flow that plays — what the file's `flow.goTo` / `flow.next` entries do
const button = player.getFlow('button');
button?.goTo('loading');
button?.goTo('success', { transition: { starts: 'whenPreviousStepEnds', duration: 300 } });
button?.next();
button?.get();                  // 'success' — its current step
button?.getAll();               // ['intro', 'loading', 'success']

// one timeline, by its name — the controls of `player.timeline`, for that timeline alone
const save = player.getTimeline('save');
save?.pause();
save?.playSegment('success');   // one named part of it, by the segment's own settings

// play requests — exactly this plays, and whatever played before stops
player.playTimelines(['save']);
player.playFlow('button');
```

With a `document` URL, `getFlow(name)` and `getTimeline(name)` answer `undefined` until the file has loaded: ask for them
in `onReady`. The calls of `player.flow` and `player.timeline` are queued.

With several streams, name the one you mean — `aquarium.json` has a flow `aquarium` with the streams `fish` and `sea`:

```js
const aquarium = player.getFlow('aquarium');
aquarium?.start();                       // both streams, from the start
aquarium?.pause();                       // both stand still; `resume()` carries both on
aquarium?.goTo('jump');                  // a step's name is unique in the flow: the fish jumps
aquarium?.getStream('fish')?.next();     // `aquarium.next()` would do nothing — next of which stream? (PX1511)
aquarium?.getStreams();                  // ['fish', 'sea']
```

<!-- px-check off the flow, timeline and segment calls, prose — their types are checked in the signature block above -->
| You want | Call | Good to know |
|---|---|---|
| one flow's handle | `player.getFlow(name)` | `undefined` for a name the file lacks; with no name, as `player.flow`: the flow that plays |
| one stream's handle | `player.getFlow(f).getStream(name)` | with no name: the flow's only stream; `getStreams()` lists them |
| to press a button | `start()` · `play()` · `stop()` · `pause()` · `resume()` — of the flow | every stream of it does it; a stream has no buttons of its own ([One playback for the whole flow](./playback-and-triggers.md#one-playback-for-the-whole-flow)) |
| to move it | `goTo(step, { transition })` · `next()` · `previous()` · `nextOrEntry()` · `previousOrLast()` | steers a flow that plays — on one that does not, nothing, with a warning ([PX1508](../diagnostics.md#the-props-a-component-was-given)); going to the current step plays it again from its start. In a flow with several streams the last four are a stream's ([PX1511](../diagnostics.md#the-props-a-component-was-given)) |
| to know where it is | `get()` · `getAll()` · the `onFlowStepChange` callback | the stream is in the step asked for from the moment a change begins |
| one timeline's handle | `player.getTimeline(name)` — no name: the timeline with no name | a `PxTimelineHandle`: every timeline control, and `playSegment` |
| to play one segment | `playSegment(segment)` | it rests where the segment ends; a name the timeline lacks does nothing, with a warning ([PX1509](../diagnostics.md#the-props-a-component-was-given)) |
| exactly this to play | `player.playFlow(name)` · `player.playTimelines([…])` — or the `flow` / `timelines` options, said once | what does not run holds nothing — its attributes show the elements' own values |

How one step hands over to the next (`transition`), what a step's end does, content shown only in some steps and the
checks: [Flows](./playback-and-triggers.md#flows--named-steps-of-the-animation). A first step chosen by conditions:
[Leaving Entry](./playback-and-triggers.md#leaving-entry--whenentry). A step that plays a whole flow — a slide show of
slides: [A step that plays a flow](./playback-and-triggers.md#a-step-that-plays-a-flow). A value an attribute has on one
timeline only: [Several timelines and `byTimeline`](./playback-and-triggers.md#several-timelines-and-bytimeline).

## Variables

A file can declare variables — a number, a colour, a text, yes or no, one of a list — and its drawing, its timing and its
conditions read them, as they are or through a formula. Your page gives them values while it plays.
The options set them before the first paint; `player.variables` changes them later, drawn on the next frame
without touching the animation:

```js
import { createSvgAnimationPlayer } from '@pixodesk/svg-animator-web';

const player = createSvgAnimationPlayer({
  document: '/card.json',
  container: '#card',
  variables: { bg: '#111827' },   // wins over the file's default
  variant: 'night',               // a named set of values the file carries
});

player.variables.set('bg', '#1e3a8a');
```

`onVariableChange` tells you when the file changes one itself — here a click on the door sets its variable `isOpen`, an
entry of the file's `actions` ([`variable.set`](./variables.md#the-file-sets-a-variable--variableset)):

```js
createSvgAnimationPlayer({
  document: '/door.json',
  container: '#door',
  onVariableChange: (name, value) => {
    if (name === 'isOpen') document.querySelector('#sign').textContent = value ? 'Come in' : 'Closed';
  },
});
```

It is never called for your own `variables` or `set()`. The file can also tell the page about an animated value — a counter,
a mark that is reached — through the same callback and as an attribute your stylesheet can read
([The page and its variables](./variables.md#the-page-and-its-variables)).

[Variants](./variables.md#variants), formulas, `cssVariables` and the page's stylesheet, the predefined `player.pointer` and
`player.timeline.…`, and how a change is drawn: [Variables](./variables.md).

## Callbacks

> **Example:** [`web/callbacks`](../../examples/docs-examples/src/cases/web/callbacks/) — `pnpm example:docs`, then open `#web/callbacks`.

Pass `onPlaybackStart`, `onPlaybackFinish` and friends — inline, next to `document` — to be told when a playback starts, pauses, resumes, stops, finishes or is
destroyed — for example to reveal the next section of a page once an intro has finished. Every
lifecycle callback is called with no arguments.

The same options carry the player's diagnostics, two severities with one meaning each: `onWarning`
— **it plays**, but something was ignored, degraded or misspelled; `onError` — **this instance
will not play**: the document failed to load, parse or build, or the render threw, and
`isReady()` stays false. Neither ever throws at you. Give a handler and the console stays out of
it; give none and the console still speaks, so nothing is lost by default. `suppressWarnings` /
`suppressErrors` switch that console fallback off — for when you know the player has something to
say about this document and are prepared to tolerate it (a handler you passed still fires).

Each one is `{ code, kind, data?, message, error? }`. `code` is a number you can switch on — its description is on the [codes page](../diagnostics.md), which `message` links to; `data` carries the specifics. `kind` says **who can act on it**:
`document` (repair the file) · `host` (fix the page) · `platform` (the browser could not do it;
the player degraded) · `usage` (fix the options you passed) · `internal` (report it to us). So
you can route rather than just log — a handler that ignores `platform` and logs the rest is one
line.

```html
<div id="box" style="width: 300px; height: 300px"></div>
```

```js
import { createSvgAnimationPlayer } from '@pixodesk/svg-animator-web';
import doc from './bouncing-ball.json';

createSvgAnimationPlayer({
  document: doc,
  container: '#box',
  onPlaybackStart:  () => {},   // a playback began — timeline.start(), timeline.play() from rest, a flow.start /
                                //   flow.play trigger, the gate starting it again; a return turned around by a play
  onPlaybackResume: () => {},   // the playback carried on after a freeze — timeline.resume(), timeline.play(), a
                                //   flow.resume trigger, the gate when it is seen again
  onPlaybackPause:  () => {},   // the playback was frozen — timeline.pause(), a flow.pause trigger, the gate's pause
  onPlaybackStop:   () => {},   // the playback was stopped — a flow.stop trigger, timeline.stop() or the gate's stop;
                                //   on arrival for the stops that finish the pass first
  onPlaybackFinish: () => {},   // the last pass ended by playing — never for a stop that goes to the end,
                                //   never for a loop without end
  onDestroy: () => {},   // destroyed

  onWarning: (d) => {}, // d = { code, kind, data? }; else console.warn
  onError: (d) => {},   // d = { code, kind, data?, error }; else console.error
  suppressWarnings: false,  // true: no console.warn — you know about the warnings and tolerate them
  suppressErrors: false,    // true: no console.error
});
```

## Triggers

> **Example:** [`web/triggers`](../../examples/docs-examples/src/cases/web/triggers/) — `pnpm example:docs`, then open `#web/triggers`.

By default the player listens on the rendered SVG for every event the document's
`animator.actions` entries name (or the `actions` option's list, given instead) — `hoverIn` / `hoverOut` (`mouseenter` / `mouseleave`), `click`,
`pointerDown` / `pointerUp`, and `keyDown` / `keyUp` on the page — and
presses the built-in buttons by the state rule: the state picks the lists an event is read from, and the
first list that names it wins — while playing `flow.pause` · `flow.stop` · `flow.start`; while paused
the resume (derived unless the file names it: the counterpart of each `flow.pause` event, plus the
`flow.start` events that do not also stop it) · `flow.play` · `flow.stop` · `flow.start`; while off
or returning `flow.start` · `flow.play`; while finished `flow.stop` first when the last frame is held,
otherwise `flow.start` · `flow.play` · `flow.stop`. A `flow.start` event always plays from the
start; a `flow.play` event starts or carries on (`flow.start` and `flow.stop` on `click` are the
start / stop click toggle). Each list names only the events
it can use; the player warns about any other event, a `flow.resume` list that differs from the
derivation and two lists colliding on one event (PX1109 – PX1111 on
[the codes page](../diagnostics.md#what-the-document-says)). HOW a stop looks is the
flow's `whenStopped`. A `load` listing starts it as soon as enough of it is on screen
(`inViewThreshold`), and with the default out-of-view behavior `pause` it pauses while scrolled out
of view — a real pause: `timeline.getState()` reads `paused` and `onPlaybackPause` / `onPlaybackResume` report it.
An absent list and an empty one (`[]`) both name nothing: nothing happens until you
call `timeline.start()` — a file that plays by itself says `{ "name": "flow.start", "triggers": [{ "event": "load" }] }`.
`disableActions` and `showAsStatic` empty the list: no event starts it. Entries with `flow.goTo`,
`flow.next`, `flow.previous`, `flow.nextOrEntry` and `flow.previousOrLast` move the [flows](./playback-and-triggers.md#flows--named-steps-of-the-animation),
`timeline.playSegment` plays one named part of a timeline, and `variable.set` sets a [variable](#variables). The lists, the events and the rule are on
[Playback settings & triggers → Triggers](./playback-and-triggers.md#triggers--when-it-plays).

`setupAnimationTriggers(api, config)` is exported for one rare case: you have replaced the
rendered SVG yourself, so the listeners the player attached are gone with the old elements, and
you need to attach them to the new ones.

## Engines

> **Example:** [`web/engine-modes`](../../examples/docs-examples/src/cases/web/engine-modes/) — `pnpm example:docs`, then open `#web/engine-modes`.

A timeline's `engine` in the document (`animator.timelines[0].engine` in a file with one) selects how the animated attributes get updated:

<!-- px-check values PxTimelineEngineSetting pkg=web -->
| Value | Behavior |
|---|---|
| `'auto'` (default) | Web Animations API, with an automatic fallback to the player's frame loop when the document animates something WAAPI cannot express (path morphing, gradient geometry, filters, text on path…). For a scroll timeline: the browser's `ScrollTimeline` / `ViewTimeline` when it can say both moments and `smoothing` is off, else the player measures the scroll itself |
| `'native'` | Web Animations API only (and the browser's `ScrollTimeline` / `ViewTimeline` for a scroll timeline, where it can say both moments) |
| `'js'` | the player's frame loop only; honors `timeline.frameRate`. Required for path morphing in Safari < 18.5 |

The fallback is per document: if any animated attribute fails the runtime `CSS.supports` gate,
the whole document runs on the frame loop. Either way it plays.

## Loading several animations

> **Example:** [`web/several`](../../examples/docs-examples/src/cases/web/several/) — `pnpm example:docs`, then open `#web/several`.

To put several animations on one page — different files, or even the same JSON file more than
once — give each one its own element and call `createSvgAnimationPlayersFromPage()` once. Every element gets its own
independent player, so the copies play, pause and finish on their own.

```html
<div class="stage" data-px-document="/bouncing-ball.json"></div>
<div class="stage" data-px-document="/bouncing-ball.json"></div>
<div class="stage" data-px-document="/bouncing-ball.json"></div>
```

```js
import { createSvgAnimationPlayersFromPage } from '@pixodesk/svg-animator-web';

createSvgAnimationPlayersFromPage();

// Calling it again is safe: only elements without a player are picked up.
createSvgAnimationPlayersFromPage();
```

The same file on many tags is fetched once per call (1.52); each tag builds from its own copy. A tag gives its copy its
own values with `data-px-var--<name>` — the seaweed of one file in three colours — and the player writes a variable the
file marks `tellPage` back onto the tag, for the page's CSS ([The page and its variables](./variables.md#the-page-and-its-variables)):

```html
<div class="edge" data-px-document="/sea-edge.json" data-px-var--accent="#fda4af"></div>
<div class="edge" data-px-document="/sea-edge.json" data-px-var--accent="#6ee7b7"></div>
<div class="mark" data-px-document="/section-light.json"></div>   <!-- the player adds data-px-var--reached="true" -->
```

Showing the same JSON file twice is safe here, unlike inlining the same pre-rendered SVG twice:
each instance gives the document fresh element ids, so the copies do not clash. The same holds
from code — `createSvgAnimationPlayer` with a `container` always renders with fresh ids:

```js
// Two copies of one animation on a page — no id handling needed
import { createSvgAnimationPlayer } from '@pixodesk/svg-animator-web';

createSvgAnimationPlayer({ document: doc, container: '#first' });
createSvgAnimationPlayer({ document: doc, container: '#second' });
```

## Every player on the page (experimental)

> **Experimental.** The registry is not settled yet: the event names, what
> `getAll()` includes (the pre-rendered builds, a player whose document is still loading from a URL) and
> the `__pixodeskSvgAnimationPlayers` global may change without a major version change. Use it for dev
> tooling and tests; expect to adjust your code as new versions come out.

The players keep a page-wide registry — the same idea as lottie-web's
`getRegisteredAnimations()`. Every player built by this package (`createSvgAnimationPlayer`,
`createSvgAnimationPlayersFromPage`, the pre-rendered builds, the React and Vue components) is listed from the
moment it exists until its `destroy()`, and announces its playback changes. One registry per
window, whatever the bundling: an ESM import in one script and the UMD build in another see
the same list.

<!-- px-check signature pkg=web -->
```typescript
function getAllSvgAnimationPlayers(): ReadonlyArray<PxAnimationPlayerApi>;
function onSvgAnimationPlayersChange(listener: PxAnimationPlayersListener): () => void;

type PxAnimationPlayersEvent = 'add' | 'remove' | 'playbackStart' | 'playbackStop' | 'playbackPause' | 'playbackResume' | 'playbackFinish';
type PxAnimationPlayersListener = (event: PxAnimationPlayersEvent, animator: PxAnimationPlayerApi) => void;

interface PxAnimationPlayerRegistry {
    getAll(): ReadonlyArray<PxAnimationPlayerApi>;
    subscribe(listener: PxAnimationPlayersListener): () => void;
}
```

`getAllSvgAnimationPlayers()` returns the live players in creation order. `onSvgAnimationPlayersChange` hears
every player appear (`add`), start a playback (`playbackStart`), stop it (`playbackStop`), pause and resume inside it
(`playbackPause` / `playbackResume`), finish it (`playbackFinish`) and go (`remove`) — the event set is the callback set
(`finish` until 1.25); a player's own
`onPlaybackStart` / `onPlaybackPause` / … callbacks run first. It returns the unsubscribe.

Code that cannot import the library — a page script next to a pre-rendered SVG, whose embedded
player keeps itself to itself, or a tool's iframe — reaches the same registry by name:
`window.__pixodeskSvgAnimationPlayers.getAll()` (the name is exported as `PX_ANIMATION_PLAYER_REGISTRY_GLOBAL`).

```js
import { getAllSvgAnimationPlayers, onSvgAnimationPlayersChange } from '@pixodesk/svg-animator-web';

// Pause everything while the tab is hidden, resume what was playing when it is back.
let paused = [];
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        paused = getAllSvgAnimationPlayers().filter(a => a.timeline.isPlaying());
        paused.forEach(a => a.timeline.pause());
    } else {
        paused.forEach(a => a.timeline.resume());
        paused = [];
    }
});

// A dev panel: how many are playing right now?
onSvgAnimationPlayersChange(() => {
    console.log(getAllSvgAnimationPlayers().filter(a => a.timeline.isPlaying()).length, 'playing');
});
```

The same store is reachable **by name** as `globalThis.__pixodeskSvgAnimationPlayers` — a
`PxAnimationPlayerRegistry` with `getAll()` and `subscribe()` — for tooling that reads a page it did
not build (a devtools panel, a test harness) without importing the library. Web only: the
React Native player keeps no registry.

## Cleaning up

> **Example:** [`web/cleanup`](../../examples/docs-examples/src/cases/web/cleanup/) — `pnpm example:docs`, then open `#web/cleanup`.

Call `destroy()` when the container goes away (route change, modal close). `onDestroy` fires
once. Frameworks: the React and Vue components do this on unmount.


## API reference

The calls above are spelled out where they are used: `createSvgAnimationPlayer` and its options under
[Programmatic](#programmatic--createsvganimationplayeroptions), the returned `PxAnimationPlayerApi` under
[The playback API](#the-playback-api). The callbacks and diagnostics are one shape on every
player, written out once in [the API at a glance](./README.md#the-api-at-a-glance). `PxActionsInput` is the type of
the `actions` option — the same list of entries the file has (`PxActions`), `flow.resume` included (derived when
left out);
`PxCommonControlProps` names the three control options every player takes (`showAsStatic`, `disableActions`,
`actions`). The rest:

<!-- px-check signature pkg=web loose=PxActionEntry.with,PxActionEntry.when -->
```typescript
// Scan the page for `<div data-px-document="animation.json">` and create one
// player per match, rendered into that element. Safe to call repeatedly: elements that
// already carry a player are skipped. Returns the players THIS call created. Nothing
// calls it for you. `options` — everything `createSvgAnimationPlayer` takes except `document` /
// `container` — applies to EVERY player this call creates; omit it for zero-config.
function createSvgAnimationPlayersFromPage(options?: PxPageAnimationPlayerOptions): Array<PxAnimationPlayerApi>;

// The player `createSvgAnimationPlayersFromPage` created in `element`, or `undefined`.
function getSvgAnimationPlayer(element: Element): PxAnimationPlayerApi | undefined;

// Wire a player to the DOM events its document's triggers list, behind the visibility gate.
// `createSvgAnimationPlayer` already does this from the document's own `animator.actions`,
// and ties the disposer to `destroy()`. Use it after you have replaced the rendered SVG
// yourself (the player's listeners went with the old elements). `config` is the document's
// runtime view — `getAnimatorConfig(doc)` from core: the entries laid flat as actions, `whenStopped` and the gate.
// To change the entries, use the `actions` option. Returns a DISPOSER that detaches
// everything this call attached — call it before re-arming an element you wired by hand, or
// the old listeners stay live next to the new ones. `diag` is optional: omit it and anything
// this has to say goes to the console.
function setupAnimationTriggers(api: PxEngineAnimationPlayerApi, config: PxAnimatorRuntimeConfig,
                                diag?: PxDiagnostics, playbackListeners?: PxPlaybackListeners): () => void;
                                           // `playbackListeners`: the playback events (`onPlaybackStart` …) for the executor the
                                           //   triggers press — attached before a `load` trigger can fire

// One entry of `PxActions` — the file's `actions` is a LIST of these (1.33; one flat action per event until then, a
// map by action until 2026-11-20, `actionTriggers` until 1.29). A wire type — the JSON format page. "When this
// happens, only when that holds, do this"; a trigger its action may not name is dropped (PX1110)
interface PxActionEntry {
    name: PxActionName;                    // flow.start · flow.play · flow.stop · flow.pause ·
                                           //   flow.resume (DERIVED when no entry names it) ·
                                           //   timeline.playSegment · flow.goTo · flow.next · flow.previous ·
                                           //   flow.nextOrEntry · flow.previousOrLast · variable.set
    with?: PxActionArgs[PxActionName];     // its arguments, by name: the five buttons' { flow } ·
                                           //   a play-segment's { timeline, segment } ·
                                           //   a go-to's { flow, step, transition } · a next / previous's { flow, stream,
                                           //   transition } · a set's { variable, value }
    triggers?: Array<PxTriggerEventObject>; // any one of them sets it off: { event, element?, selector?, with? } —
                                           //   a page event, or a step's moment (flowStep.started, flowStep.finished)
    when?: PxActionWhen;                   // all of it must hold: { flowStep? or entry?, condition? }
}
```

**Builds.** The ESM and CJS entries (`dist/index.js`, `dist/index.cjs`) carry everything on this
page. The `<script>` builds put a smaller set of functions on one global, `window.Pixodesk.SvgAnimator`
(the files themselves: [Installing the players](./installation.md#builds--esm-cjs-and-umd)):

<!-- px-check off the UMD file list, prose -->
| File | For | On `Pixodesk.SvgAnimator` |
|---|---|---|
| `pixodesk-svg-animator.umd.min.js` | a page playing JSON documents | `create` (= `createSvgAnimationPlayer`), `bind` (= `bindSvgAnimationPlayer`), `createSvgAnimationPlayersFromPage`, `setupAnimationTriggers`, `validateDocument`, `generateNewIds`, `PxTimelineEngineSetting`, `PxTimelineEngine`, `PX_ANIMATOR_DOC_KEY`, `PX_ANIM_ATTR_NAME`, `PX_DOCUMENT_ATTR_NAME` |
| `index.prerendered.umd.min.js` | a pre-rendered SVG + JS export (engine `auto` / `js`) | `bind(options: PxPrerenderedAnimationPlayerOptions)`, `setupAnimationTriggers`, `PX_ANIMATOR_DOC_KEY` |
| `index.prerendered-waapi.umd.min.js` | the same with engine `native` — the smallest build | the same as the line above |

`PxPrerenderedAnimationPlayerOptions` is `{ document: PxDocumentJson }` plus the three control options
(`showAsStatic`, `disableActions`, `actions` — `PxCommonControlProps`), what runs (`flow`, `timelines`) and the inline
callbacks. With no control option the file's own triggers play it, as the editor's SVG + JS export expects. Its
`document` carries the `animator` block with its `definitions` and `bindings`, and no `children` — the SVG is already in the
page — and it is not validated. It is inline only: there is no URL form. (`document` was `doc` until 1.25.)

<!-- px-check signature pkg=web -->
```typescript
// Bind a pre-rendered SVG that is already on the page — what an SVG + JS export's script calls,
// as `Pixodesk.SvgAnimator.bind(…)`. Every build has it; only the full build also has `create`.
function bindSvgAnimationPlayer(options: PxPrerenderedAnimationPlayerOptions): PxAnimationPlayerApi;
```

**Globals.** Importing the player writes nothing to `window`. `<script>` pages reach the player's
functions through `Pixodesk.SvgAnimator.*` on the UMD build — `createSvgAnimationPlayer` is the member `create`
there and `bindSvgAnimationPlayer` the member `bind`; ESM and CJS consumers import what they need. To drive a live instance from the console, use the page registry —
[Every player on the page](#every-player-on-the-page-experimental).

**Everything else this package exports** — ● user-facing · ○ advanced · ▪ internal, as in
[the API at a glance](./README.md#the-api-at-a-glance). Names marked **`/engine`** come from
`@pixodesk/svg-animator-web/engine`, the entry for player authors:

<!-- px-check exports @pixodesk/svg-animator-web -->
| Identifier | Audience · what it is for |
|---|---|
| `createSvgAnimationPlayer(options)`, `bindSvgAnimationPlayer(options)`, `createSvgAnimationPlayersFromPage(options?)`, `getSvgAnimationPlayer(element)`, `setupAnimationTriggers(api, config, diag?)` | ● the player — above |
| `getAllSvgAnimationPlayers()`, `onSvgAnimationPlayersChange(listener)`, `PxAnimationPlayerRegistry`, `PxAnimationPlayersEvent`, `PxAnimationPlayersListener`, `PX_ANIMATION_PLAYER_REGISTRY_GLOBAL` | ● **experimental** — [every player on the page](#every-player-on-the-page-experimental): the window-wide registry, also `globalThis.__pixodeskSvgAnimationPlayers` (that name: `PX_ANIMATION_PLAYER_REGISTRY_GLOBAL`); not settled, may change without a major version |
| `createAdapterSvgAnimationPlayer(doc, adapter, callbacks?)` | ○ **`/engine`** · the frame-loop engine against a custom `PxPlatformAdapter` — see [the core library](../format/README.md#core-library--pixodesksvg-animator-core) |
| `PxInternalAnimationPlayerOptions` | ▪ `PxAnimationPlayerOptions` plus `adapter` — the frame loop's custom render target (`PxPlatformAdapter`: `isConnected()` + `setAttribute(id, name, value)`). What the React and Vue components build the player with, so writes go to the elements they rendered; not an option of the public API, because a page has a DOM to write to |
| `renderNode(node, defs?, diag?)` → `toDomProps(props)` | ○ **`/engine`** · render one wire node to a DOM element / resolve a node's attributes. `diag` is optional — without it a blocked tag is reported on the console |
| `validateDocument(doc)` | ● the whole-document check — see [the core library](../format/README.md#core-library--pixodesksvg-animator-core) |
| `PxVariableType`, `PxPredefinedVariable`, `PxVariableValue`, `PxVariablesApi`, `PxVariablesOptions`, `PxVariableDefinition` | ● [variables](./variables.md) — the types, the predefined names, `player.variables` and the options |
| `generateNewIds` | ○ document tooling — see [the core library](../format/README.md#core-library--pixodesksvg-animator-core) |
| `PX_ANIMATOR_DOC_KEY` | ▪ attribute and property names the player writes |
| `PX_PLAYER_GLOBAL`, `PX_PLAYER_CREATE`, `PX_PLAYER_BIND` | ▪ the `<script>` builds' global (`'Pixodesk.SvgAnimator'`) and its two members, `'create'` and `'bind'` — the editor's SVG + JS export builds its call from them |
| `createVisibilityGate(root, gate, host)`, `PxVisibilityGate`, `PxGateHost` | ▪ the gate `setupAnimationTriggers` wires for every document — it opens at `inViewThreshold`, closes only at zero visibility, waits out `inViewDebounce` and treats a hidden tab as off screen; `gate` is core's `resolveGate(view)`, the host's verbs `leaveView` / `returnToView` (the executor presses the real buttons, and undoes only what it did). Exported so the CSS-only React and Vue wrappers gate on the same rules rather than each growing their own observer |
| `px`, `PxNodeBaseSchema`, `PxSvgNodeRootSchema`, `PxAnimatorConfigSchema`, `PxActionsSchema`, `PxActionEntrySchema`, `PxScrollTimelineSchema`, `PxDefinitionsSchema`, `PxSchema`, `PxInfer`, `PxValidationContext` | ○ the schema toolkit, re-exported from core — the schema values and the types to build on them |
| `PxDiagnosticsConfig`, `PxDiagnostic`, `PxDiagnosticKind` | ● the diagnostics every player shares — re-exported for the React and Vue components; spelled out in [the API at a glance](./README.md#the-api-at-a-glance) |
| `PxTimelineEngineSetting`, `PxFillMode`, `PxPlaybackDirection`, `PxTriggerEvent`, `PxTriggerEvents`, `PxActionEvent`, `PxStopPlaybackBehavior`, `PxWhenFinished`, `PxOutOfViewBehavior`, `PxWhenIdle` | ● named wire values — one const per wire enum, with the string type derived from it under the same name (`PxTriggerEvent.click` and `event: PxTriggerEvent` come from one import). `PxTimelineEngineSetting` is what `timeline.engine` accepts (`auto` · `native` · `js`); `PxTimelineEngine` is the resolved engine (`native` · `js`), the argument of `materializeAllInTree`, never an option. `PxFillMode` is the engines' CSS-style fill mode derived from `whenIdle` + `whenFinished`, not a wire key |
| `PxDocument`, `PxNode`, `PxSvgNode`, `PxAnimatorConfig`, `PxActions`, `PxActionEntry`, `PxBinding`, `PxDefinitions` | ● wire types — the shapes in [the JSON format](../format/README.md#schema-at-a-glance) |
| `PxAnimationPlayerOptions`, `PxPageAnimationPlayerOptions`, `PxAnimationPlayerApi`, `PxTimelineControls`, `PxAnimationPlayerCallbacks`, `PxEngineCallbacks`, `PxPlaybackOverride`, `PxCommonControlProps`, `PxTimelineOptions`, `PxTimelineTiming`, `PxPlatformAdapter` (`/engine`) | ● companion types of the calls above. `PxCommonControlProps` is the three control options (`showAsStatic`, `disableActions`, `actions`); `PxTimelineTiming` is the timeline's keys and a flow's settings; `PxTimelineOptions` (the `timelineOptions` option) is its recursive partial, `PxActionsInput` (the `actions` option) the whole list of entries |
| `PxPlaybackOverrideInput`, `PxPlayExecutor` | ○ the override as `applyPlaybackOverride` reads it (`timelineOptions` + `actions`), and the player's one executor of the built-in actions — [Playback settings & triggers → For player authors](./playback-and-triggers.md#for-player-authors--the-same-rules-exported) |

**Core only**: `prepareDocument` / `nestAnimatorTimeline`, the engine rules
(`resolveTimelineEngine`, …) and the scroll maths.

## Related

- [Playback settings & triggers](./playback-and-triggers.md) — every `animator` field and how to override it
- [Variables](./variables.md) — values the page changes while it plays
- [JSON format reference](../format/README.md#json-format-reference)
- [Troubleshooting](./troubleshooting.md)

[← Installing the players (overview)](./installation.md) · [Contents](../../README.md#documentation) · Next: [React →](./react.md)
