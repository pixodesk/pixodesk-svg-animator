# Playback settings & triggers

[← Flows and variables in one example](./flows-and-variables.md) · [Contents](../../README.md#documentation) · Next: [Variables →](./variables.md)

Change how an animation plays — its length, loops, direction, what starts and stops it, what the
end leaves behind — without going back to the editor. Everything about *when* and *how* it plays
lives in the document's `animator` block, and every player lets you
**override it at runtime** from component props or the player options. This page is the
reference for those fields and the overrides.

There are two things in that block:

<!-- px-check off the two things, prose — their keys are checked in the tables below -->
| | Says | Holds |
|---|---|---|
| a **timeline** — `timelines` | WHAT moves, and how it runs: its length, speed, repeats, direction, what its end leaves | its `segments` — named parts |
| a **flow** — `flows` | WHEN it plays | its `streams`, which play at the same time — each goes through its `steps`, one at a time ([Flows](#flows--named-steps-of-the-animation)) |

Beside them the `actions` list says what happens on an event — a click starts the flow, the end of a step goes on to
the next. A simple file needs no flow: one that writes none plays its first timeline.

The editor writes the same block from its playback panels; if you only want to set the defaults
there, see
[Set default playback settings & triggers](https://pixodesk.com/docs/svga/editor/playback-settings).

A document with its `animator` block. (The comments are explanatory; JSON does not allow
comments, so a real file has none.)

```js px-player
{
  "type": "svg",
  "viewBox": "0 0 400 400",

  // Everything about WHEN and HOW the animation plays lives here
  "animator": {
    // WHAT moves. A list — one entry is the usual file, and a file's only timeline needs no name
    "timelines": [
      { "outTime": 2000, "iterations": "infinite", "iterationDirection": "alternate" }
    ],
    // WHEN it plays: one flow, one stream, one step — the whole of the timeline.
    // It plays as soon as half of it is on screen, and pauses while it is scrolled away
    "flows": [
      { "name": "ball", "whenOutOfView": "pause", "inViewThreshold": 0.5, "streams": [
        { "name": "main", "steps": [ { "name": "bounce" } ] }
      ] }
    ],
    // A list of actions: what to do, and the events that set it off
    "actions": [ { "name": "flow.start", "triggers": [ { "event": "load" } ] } ]
  },
  "children": [
    {
      "type": "circle",
      "id": "ball",
      "cx": 0, "cy": 0, "r": 40, "fill": "#0087ff",
      "animate": {
        "transform": {
          "keyframes": [
            { "time": 0,    "value": { "translate": [200, 60] },  "easing": [0.33, 0, 0.67, 0.33] },
            { "time": 2000, "value": { "translate": [200, 340] } }
          ]
        }
      }
    }
  ]
}
```

The same bouncing ball as in the [web player](./web-player.md#declarative--data-px-document),
now two seconds per bounce and waiting until half of it has scrolled into view. (Both settings of the flow are the
defaults, so this file plays the same without its `flows`.)

## Requests and moments

Three things make an animation go: the **triggers** (the user hovers or clicks), a component's
**`playback` prop** (your app's state — `off` · `on` · `paused`), and the **player API**
(`timeline.start()`, `timeline.play()`, `timeline.stop()`, `timeline.pause()`, `timeline.resume()` from your code).
All three press the same five **buttons** — start, play, stop, pause, resume — so the format writes down **how** a stop
looks exactly once, in the flow's `whenStopped`, and all three honour it.

A **playback** is one instance of the animation being in effect: it begins with a start (always from
the start) or a play (start, or carry on), lasts while the animation is `playing`, `paused` or
`finished`, and is retired by a stop. Pause and resume are the freeze inside it;
`off` is no playback. Reaching the end makes the playback `finished`, whatever the picture then shows. The
two places are not mirror images of each other:

- the `actions` list names the **requests** an event can make, in each entry's `name` — `flow.start`,
  `flow.play`, `flow.stop`, `flow.pause` (`flow.resume` is derived unless the file names it) —
  and the moves from step to step, `flow.goTo`, `flow.next`, `flow.previous`, `flow.nextOrEntry`, `flow.previousOrLast`
  ([Flows](#flows--named-steps-of-the-animation)).
- the `when…` keys say what happens at the **moments**: a flow's `whenStopped` (how every stop looks),
  `whenOutOfView` (what the [visibility gate](#whether-it-may-run--the-visibility-gate) does) and `whenIdle` (what the
  picture shows while off), and a timeline's `whenFinished` (what it shows once finished).
- A stop is both: `flow.stop` is a request, and `whenStopped` says how every stop looks, whoever asked for it.
  The other buttons have one behaviour each — a start always plays from the start, a pause freezes — so there is no
  `whenStarted` or `whenPaused`; going out of view is not a page event, so no entry names it. What the picture shows
  once the playback is finished is nobody's request either — it is the clock's rule, `whenFinished`, not a button.

<!-- px-check off the overview — each key and list is checked in its own table below -->
| button / moment | does | how it looks | requested by (`actions`) |
|---|---|---|---|
| **start** | any state → playing, from the start | nothing to configure — always from the start | `flow.start` |
| **play** | off or finished → playing, from the start; paused → resumes; a picture on its way back → turns around; playing → nothing | nothing to configure | `flow.play` |
| **stop** | playing, paused or finished → off, or on to the end (finished) | the flow's `whenStopped`: `jumpToStart` · `animateToStart` · `jumpToEnd` · `animateToEnd` · `animateToEndAndBack` — a flow of several steps or streams: back at its first steps, at once | `flow.stop` |
| **pause** / **resume** | freeze, and carry on | nothing to configure | `flow.pause`; `flow.resume` — derived unless the file names it |
| **finished** | the playback reached its end — the state is `finished`; this moves only the picture | the timeline's `whenFinished`: `hold` · `jumpToStart` · `animateToStart` | — (the clock) |
| **out of view** / back in view | nobody can see it / seen again | the flow's `whenOutOfView`: `pause` · `continue` · `stop` | — (the view sensor: a condition, not an event) |

So `player.timeline.stop()` on a looping heartbeat with `whenStopped: 'animateToEnd'` finishes the
beat and then rests — and so does an entry `{ "name": "flow.stop", "triggers": [ { "event": "hoverOut" } ] }`, and so does
`playback="off"` on the React component. One vocabulary, learnt once — [the action words](#the-action-words).

### The player's functions — and the same calls in a file

An entry of `actions` is a call of the player, written down: its `name` is the function, its `with` says of what. The
examples are of an aquarium — a flow `aquarium` with two streams, `fish` and `sea`:

<!-- px-check off the calls and their entries, prose — the calls are checked in the web player's signature block, the entries in the tables below -->
| On the page | Does | In `actions` |
|---|---|---|
| `player.getFlow().start()` — the same as `player.flow.start()` | the flow that plays, every stream of it, from its start; in a file that writes no flow, its timeline | `{ "name": "flow.start" }` |
| `player.getFlow('aquarium').start()` | every stream of that flow | `{ "name": "flow.start", "with": { "flow": "aquarium" } }` |
| `.play()` · `.stop()` · `.pause()` · `.resume()` on any of the three | the other four buttons | `flow.play` · `flow.stop` · `flow.pause` · `flow.resume`, with the same `with` |
| `player.getFlow('aquarium').goTo('jump')` | the stream that holds the step goes to it — a step's name is unique in its flow | `{ "name": "flow.goTo", "with": { "flow": "aquarium", "step": "jump" } }` |
| `player.getFlow('aquarium').getStream('fish').next()` · `.previous()` · `.nextOrEntry()` · `.previousOrLast()` | that stream moves on or back | `{ "name": "flow.next", "with": { "flow": "aquarium", "stream": "fish" } }` · `flow.previous` · `flow.nextOrEntry` · `flow.previousOrLast` |
| `player.getFlow('lid').next()` … | the same, on a flow with ONE stream — nothing to name | `{ "name": "flow.next", "with": { "flow": "lid" } }` … |
| `player.getTimeline('fish').playSegment('jump')` | one segment of a timeline — a [play request](#what-plays--the-pages-requests) | `{ "name": "timeline.playSegment", "with": { "timeline": "fish", "segment": "jump" } }` |
| `player.variables.set('mood', 'calm')` | a [variable](./variables.md) gets a value | `{ "name": "variable.set", "with": { "variable": "mood", "value": "calm" } }` |
| `player.timeline.start()` · `.play()` · `.stop()` · `.pause()` · `.resume()` | everything that plays, as `player.getFlow()` does; `player.timeline` also has the state and the speed, of everything that plays, and the time and the seeks, of the first stream | `flow.start` …, naming nothing |
| `player.playFlow('storm')` · `player.playTimelines(['fish'])` · `player.getTimeline('fish').start()` | something else plays, and what played before stops | — : only the page asks for another flow |

`player.getFlow()` is a `PxFlowHandle`, one of its streams a `PxStreamHandle`; the five buttons of a flow are
`PxPlaybackButtons`:

<!-- px-check off the three handles, prose — their members are checked in the web player's signature block -->
| Handle | Has |
|---|---|
| a flow — `player.getFlow(name?)`, `player.flow` | the five buttons (every stream does it) · `goTo(step)` · `getStream(name?)` · `getStreams()` · `getAll()`, every step's name, stream by stream · and, with ONE stream, that stream's `next()`, `previous()`, `nextOrEntry()`, `previousOrLast()`, `get()` |
| a stream — `getFlow(f).getStream(name?)`; no name: the flow's only one | the five moves · `get()`, its current step · `getAll()`, its steps |
| a timeline — `player.getTimeline(name?)` | the five buttons, the state, the seeks, the speed · `playSegment(segment)` |

A flow with several streams has no step of its own to go on from: its `next()` and the other three moves do nothing, with
a warning ([PX1511](../diagnostics.md#the-props-a-component-was-given)) — name the stream. The buttons and moves steer a
flow that plays; on one that does not, nothing, with a warning
([PX1508](../diagnostics.md#the-props-a-component-was-given)) — `player.playFlow(name)` plays it.

### Playback states

What the player reports is the **playback** state — `timeline.getState()` on every handle, the same words
on every player; `timeline.isActive()` is true while a playback exists (`playing` · `paused` · `finished`):

<!-- px-check values PxPlaybackState pkg=core -->
| `timeline.getState()` | Means |
|---|---|
| `off` | no playback: before the first start, or back at the rest pose after a stop |
| `playing` | the playback is on and the clock moves — `timeline.isPlaying()` |
| `paused` | the playback is on, frozen by a pause — or held on a frame by a seek made while it was not playing ([Moving the playhead](#moving-the-playhead)); a resume carries on from there |
| `finished` | the playback reached its end — whatever `whenFinished` then shows, until the next start, stop or seek; a stop still acts on it, a start makes a fresh playback |
| `returning` | no playback, but the picture still plays back to the rest pose — a stop with `animateToStart` (or the way back of `animateToEndAndBack`) on its way; `timeline.play()` turns it around, `timeline.start()` plays from the start |
| `scrubbing` | a scroll timeline, always: the scrolling moves the playhead, so nothing starts, pauses or finishes it — [Following the scroll](#following-the-scroll) |
| `destroyed` | after `destroy()` — every call is a no-op ([PX1504](../diagnostics.md#the-props-a-component-was-given)) |

`timeline.isPlaying()` is `timeline.getState() === 'playing'`: a picture moving back to the start is not playing —
neither a `returning` one nor a `finished` one that `whenFinished: 'animateToStart'` plays back. The
[visibility gate](#whether-it-may-run--the-visibility-gate) presses the same buttons, so a playback scrolled out
of view reads `paused` (or `off`, with `whenOutOfView: 'stop'`) and reports it. Of a flow with several streams
the state is the whole flow's ([below](#one-playback-for-the-whole-flow)); the time, the progress and the seeks of
`player.timeline` are the first stream's.

## Timelines — what advances the playhead

`animator.timelines` is a list of time axes. One entry is the usual file — **the file's only timeline is the default
one**: it needs no `name`, plain keyframes ride it, and `player.getTimeline()` is its handle
([the default timeline](#what-plays--playbydefault)). With several, every entry has a `name`, unique in the
list, and the attributes that move on one say so with `byTimeline`
([Several timelines](#several-timelines-and-bytimeline)). A timeline may hold named parts, its `segments`
([Flows](#flows--named-steps-of-the-animation)). A timeline never says **when** it plays: a step of a flow plays it —
or, in a file that writes no flow, the first timeline just plays ([What plays](#what-plays--playbydefault)).

A timeline says what *drives* the animation's progress, exactly like a Web Animations API timeline. Its `type`
answers one question — who moves the playhead:

<!-- px-check schema PxTimelineSchema values=type -->
| `timeline.type` | The playhead follows… |
|---|---|
| `time` (default — may be omitted) | the player's clock — something *starts* a playback (the `actions` list), and it has the playback dynamics below; with a `currentTime`, a variable instead — [A timeline moved by a variable](#a-timeline-moved-by-a-variable) |
| `scroll` | the scrolling — an element on its way across the screen, or how far the page or a box is scrolled — [Following the scroll](#following-the-scroll) |

Each type carries only the fields that mean something for it — a scroll timeline has no
`playbackSpeed`, no `whenFinished` and no `frameRate`, and the format gives them no slot there; no action starts it. Omitting
`timelines` entirely means one time-driven timeline with every default.

## Timing

How it runs — the content window, the speed, the repeats, what the end leaves, how the animated attributes get updated
and at what rate — lives in a timeline; each entry of `timelines` has its own. WHEN it plays — the delay, the visibility
gate, how a stop looks, what shows while off — is said by the flow that plays it
([When it plays](#when-it-plays--a-flows-settings)). The keys of a clock timeline:

<!-- px-check schema PxTimeTimelineSchema partial -->
| Key | Values | Default | Meaning |
|---|---|---|---|
| `name` | text | — | what steps, actions, the page and `byTimeline` tracks call it — unique in `timelines`; none: the default timeline (at most one) |
| `segments` | list | — | its named parts, each `{ name, inTime, outTime, … }` with its own repeats and direction ([Flows](#flows--named-steps-of-the-animation)) |
| `inTime` | ms | `0` | where the content WINDOW begins. Keyframe times are absolute content ms |
| `outTime` | ms | max keyframe time | …and where it ends — one pass plays `inTime` → `outTime`. The editor always writes it |
| `playbackSpeed` | a factor · a formula | `1` | the speed one pass plays at: `2` plays one pass in half the time, `0.5` in twice. Content ms stay content ms — only the speed changes. Must be positive in a file (the direction is `iterationDirection`). A [formula](./variables.md#what-else-a-variable-decides) reads variables. The handle's `timeline.setSpeed()` replaces it at runtime; `timeline.setDurationAtSpeed(ms)` asks for the same knob as a length. WHY a speed, not a duration: every player spells speed as a factor (lottie-web `setSpeed`, WAAPI `playbackRate`, GSAP `timeScale`) and a factor needs no knowledge of the content's length. WHY `playback…`: "playback speed" is how media players say it, and the handle's family reads the same (`timeline.getDurationAtSpeed()`, `timeline.getCurrentTimeAtSpeed()`) |
| `frameRate` | fps | uncapped | target rate for the player's frame loop only — a parameter of the engine `engine` selects, so it sits beside it. A clock timeline only: a scroll timeline draws a frame when the scroll moves |
| `engine` | `auto` · `native` · `js` | `auto` | how the animated attributes get updated — [Engine](#engine) |
| `iterations` | whole number · `"infinite"` | `1` | how many times the whole timeline repeats |
| `iterationDirection` | `normal` · `reverse` · `alternate` · `alternateReverse` | `normal` | each iteration's direction; `alternate` ping-pongs on every other iteration. `reverse` applies to a single pass too — still one iteration |
| `currentTime` | content ms · a formula | — | where the playhead stands — [A timeline moved by a variable](#a-timeline-moved-by-a-variable) |
| `smoothing` | ms | `0` | how long the playhead takes to catch up with a new `currentTime`; `0`: at once |

Two more keys say what a jump and the end look like: `jumpTransition`
([A jump that blends](#a-jump-that-blends--jumptransition)) and `whenFinished`
([Once finished](#once-finished--whenfinished)).

**Per-property loops vs `iterations`.** There are two kinds of repetition, and they work at
different levels. `iterations` repeats the **whole timeline** — every attribute that moves on it, from the first
frame to the last. A single property can also `loop` on its own: a part of *its own*
keyframes repeats until it fills the timeline's window, while everything else plays through
once (see [JSON format → Per-property loops](../format/README.md#per-property-loops)). The property loop is
applied first, when the document is prepared; `iterations` then repeats the result. So both
can be used at once, and one runs inside the other: a wheel whose rotation loops, on a
timeline set to infinite iterations, keeps spinning during every iteration.

### When it plays — a flow's settings

A flow starts, stops, pauses and leaves the screen **as a whole** — all its streams together. Six settings say when it plays,
and what shows while it does not. They are keys of the **flow**, beside its `name` and its `streams`:

<!-- px-check schema PxFlowSettingsSchema -->
| Key | Values | Default | Meaning |
|---|---|---|---|
| `delay` | ms · a formula | `0` | waited whenever the flow starts from rest — every start, a play from rest — never on a resume from a paused position, nor as a stream goes from one step to the next. Scaled by the speed as WAAPI's `delay` is: at `playbackSpeed: 2` a `delay: 500` waits 250 ms. A **negative** value skips ahead instead: `-500` starts right away from the frame at 0.5 s. A [formula](./variables.md#what-else-a-variable-decides) reads variables |
| `whenIdle` | `static` · `firstFrame` | `static` | what is shown while off — [What shows while off](#what-shows-while-off--whenidle) |
| `whenStopped` | `jumpToStart` · `animateToStart` · `jumpToEnd` · `animateToEnd` · `animateToEndAndBack` | `jumpToStart` | how every stop looks, in a flow of ONE timeline (one stream, one step) — [How a stop looks](#how-a-stop-looks--whenstopped); any other goes back to its first steps, at once |
| `whenOutOfView` | `pause` · `continue` · `stop` | `pause` | what happens while none of it is on screen — [the visibility gate](#whether-it-may-run--the-visibility-gate) |
| `inViewThreshold` | 0–1 | `0.5` | how much of it must be on screen before it may run |
| `inViewDebounce` | ms | `150` | …and for how long |

```json
"timelines": [ { "outTime": 1200, "iterations": "infinite" } ],
"flows": [ { "name": "heart", "delay": 300, "whenStopped": "animateToEnd", "streams": [
  { "name": "main", "steps": [ { "name": "beat" } ] } ] } ]
```

Read cold: the heart waits 300 ms, beats round and round, and a stop lets it finish its beat. A file that writes no flow
has every default; to change one, write the flow — one stream with one step is enough, and it plays exactly as the
timeline alone did. From the page the six stand in `timelineOptions`, beside the timeline's keys: they are applied to
whichever flow the page plays ([Overriding from a player](#overriding-from-a-player)). The type is
`PxFlowSettings` (`PxFlowSettingsSchema`).

#### One playback for the whole flow

An event is answered **once**, from one state, and every stream does it. An aquarium — a fish that swims once, a sea that
rolls on for ever: a click listed under `flow.play` and `flow.pause` pauses the sea though the fish has already finished,
and the next click carries it on.

<!-- px-check off how a flow's state is read off its streams, prose -->
| The flow is | when |
|---|---|
| `playing` | a stream plays |
| `paused` | none plays, one is paused |
| `returning` | it plays back to its start — a flow of one timeline only |
| `finished` | none of those, one is at its end |
| `off` | every stream waits where it starts: at its first step, or the one `initialStep` names — at its [Entry](#leaving-entry--whenentry), when conditions or triggers lead out of it |

<!-- px-check off what each button does to a flow of several streams or steps, prose -->
| Button | What every stream does |
|---|---|
| `start` | plays from where it starts — also when it stood at another step |
| `play` | from rest, or finished: as `start`. Paused: what was paused carries on, what had finished stays |
| `stop` | is back where it starts, at once |
| `pause` · `resume` | what plays freezes · what is frozen carries on |

**A paused flow stands still.** It hears none of its moves (`flow.goTo`, `flow.next` …) until it carries on, whether a button
or the visibility gate paused it; a move that was waiting for its moment goes on waiting. As it carries on, the conditions
(`when.condition`) are read again. An event that pauses or stops the flow moves none of its streams.

### A timeline moved by a variable

`currentTime` says where a time timeline's playhead stands, in content ms — a number holds that frame, a
[formula](./variables.md) follows its variables as they change. A step indicator whose bar moves to the step the
page is on:

```json
"timelines": [ { "name": "bar", "outTime": 1200, "currentTime": "=step * 400", "smoothing": 300 } ]
```

<!-- px-check off the rules of one key, in words -->
| What | How |
|---|---|
| a change of what the formula reads | the playhead goes there, live — never a rebuild; `smoothing` (ms) lets it catch up instead of jumping |
| a value outside the window | clamped to `inTime` … `outTime` |
| the clock | none: no trigger and no button starts or stops it. In a file that writes no flow it always runs, beside the timeline that plays; in a file with a flow it runs while that flow plays and has it among its streams — whether or not the flow was started |
| the clock's keys | not read — `playbackSpeed`, `iterations`, `iterationDirection`, `jumpTransition`, `whenFinished`, `segments` (`validateDocument` and the player say so: `timelineIssue` `clockKeyNotRead`) |
| in a flow | a stream by itself, `{ "timeline": "bar" }` — [A timeline by itself](#a-timeline-by-itself--moved-by-the-scrolling-or-a-variable). It is no step: nothing ends it (`stepOnDrivenTimeline`) |
| the page's handle | `player.getTimeline('bar')`: the seeks act (the next change moves it again); the buttons, the speed and `playSegment` are ignored with [PX1510](../diagnostics.md#the-props-a-component-was-given); the reads answer |
| a formula reading what changes on every frame | refused, as for `delay` and `playbackSpeed` (`player.pointer…`, `player.timeline.…`) |

### Two clocks

There are two clocks, and every time on this API is on one of them:

- **Model time** — content ms, as the keyframes are authored. `inTime` / `outTime`, a keyframe's
  `time`, the components' `showAtTime` and the handle's `timeline.getDuration()` / `timeline.getCurrentTime()` are
  model ms of **one pass**; the `total…` names span the **whole playback**, every iteration included —
  `timeline.getTotalDuration()`, `timeline.getTotalTime()`, `timeline.getTotalProgress()`.
- **Playback time** — model time ÷ the speed: the `…AtSpeed` names. `playbackSpeed` sets it;
  `timeline.getDurationAtSpeed()` is how long one pass takes, `timeline.getTotalDurationAtSpeed()` the whole playback,
  `timeline.getCurrentTimeAtSpeed()` / `timeline.getTotalTimeAtSpeed()` the playhead on the pass and on the playback.

"Total" means *including repeats* — GSAP's words exactly: `time` / `totalTime`,
`duration` / `totalDuration`, `progress` / `totalProgress`. `delay`, `inViewDebounce` and `frameRate`
are plain ms (the delay is scaled by the speed, as WAAPI's is).

**Progress counts iterations**, in the order they play: `timeline.getCurrentProgress()` is `0.5` half-way through
the first iteration and `1.2` 20 % into the second, and `timeline.setCurrentProgress(1.2)` goes there. One number
says the pass and the place in it; nothing wraps, so `1` is the last frame of the first iteration. In an
`alternate` loop the second pass runs backwards, so `1.2` is the frame at 80 %, on its way back. The value is
clamped to `0 … iterations`, with no upper bound when the playback is endless; the components' `showAtProgress`
reads the same way. A bar that runs `0 … 1` on every pass uses `timeline.getCurrentTime() / timeline.getDuration()`.

### Moving the playhead

A **seek** — `timeline.setCurrentTime(ms)` (inside the current iteration), `timeline.setCurrentProgress(p)`
(counted in iterations) or `timeline.setTotalTime(ms)` (on the whole playback) — follows one rule:

<!-- px-check off the seek rule, prose -->
| State before the seek | After the seek |
|---|---|
| `playing` | the time is corrected and it keeps playing from there |
| `off`, `paused`, `finished`, `returning` | `paused` at that frame — `timeline.resume()` (or `timeline.play()`) plays on from it |
| `scrubbing` | nothing: the seek is ignored with a warning — on a scroll timeline only the scroll moves the playhead ([From page code](#from-page-code)) |

A seek reports no callback. A seek to the exact end is `paused` too: only playing to the end gives `finished`.
To show one frame with no code, the components take `showAtProgress` / `showAtTime`, which hold the frame the
same way.

**Changed.** Progress counts iterations since 1.26; before, it was `0 … 1` of the current iteration. A file has several
timelines since 1.28, a formula in `playbackSpeed` and `delay` since 1.52, a `currentTime` since 1.53. The six settings of
a flow were keys of the timeline before 1.54 — the [older words](../format/README.md#why-these-names), one by one.

## Triggers — WHEN it plays

`animator.actions` — at the root of `animator`, beside `timelines` — is a **list of entries**. Each entry
says one thing: when this happens, only when that holds, do this. It names the action (`name`), what the action is
given (`with` — by name, what it acts on), the events that set it off (`triggers`) and what must hold (`when`):

```json
"flows": [ { "name": "heart", "whenStopped": "animateToEnd", "streams": [
  { "name": "main", "steps": [ { "name": "beat" } ] } ] } ],
"actions": [
  { "name": "flow.play",  "triggers": [ { "event": "hoverIn" }, { "event": "click" } ] },
  { "name": "flow.stop",  "triggers": [ { "event": "hoverOut" } ] },
  { "name": "flow.pause", "triggers": [ { "event": "click" } ] }
]
```

Read cold: play on hover-in or click (carrying on if it is already going), stop (after the beat) on hover-out,
a click while playing pauses and the next click carries on. Any one trigger of an entry sets it off; the order of the
entries does not matter to the playback actions — the [state rule](#one-event-several-lists) decides.

<!-- px-check schema PxActionEntrySchema -->
| Field | Means |
|---|---|
| `name` | what to do — the table below |
| `with` | what the action is given — by name, what it acts on, and how — [below](#what-an-action-is-given--with). None: its defaults |
| `triggers` | the events that set it off — any one of them. Each is an object: its `event` — `load` · `hoverIn` · `hoverOut` · `click` · `pointerDown` · `pointerUp` · `keyDown` · `keyUp`, or a flow step's moment, `flowStep.started` · `flowStep.finished` ([A step's start and its end](#a-steps-start-and-its-end--flowstepstarted-and-flowstepfinished)) — and where it is heard and with which fields ([below](#an-event-on-one-element-a-page-element-or-a-key)). None: it acts at the moment its `when.condition` becomes true ([An entry with no triggers](#only-at-one-step--whenflowstep)); with no condition either, nothing sets it off |
| `when` | what must hold for it to act — all of it: `flowStep`, a flow is at this step ([Only at one step](#only-at-one-step--whenflowstep)), or `entry`, a stream is at its Entry ([Leaving Entry](#leaving-entry--whenentry)); `condition`, a formula on variables that must be true ([formulas](../format/README.md#formulas)). None: it always acts |

<!-- px-check schema PxActionEntrySchema values=name -->
| `name` | Does | Acts while the playback is… | Editor label |
|---|---|---|---|
| `flow.start` | a start — always from the start | **off, finished or returning** — and **playing** or **paused** when no other entry names the event: it restarts | *Start playback on* |
| `flow.play` | starts, or carries on: resumes a pause, turns a picture on its way back around | **off, finished, returning or paused** — nothing to do while playing | — |
| `flow.stop` | a stop, per the flow's `whenStopped` | **playing, paused or finished** | *Stop playback on* |
| `flow.pause` | freezes the current frame | **playing** | *Pause playback on* |
| `flow.resume` | carries on from there. **Derived unless the file has such an entry** ([below](#what-resumes-a-pause--derived-unless-named)) | **paused** | *Resume playback on* (shown, not edited) |
| `timeline.playSegment` | plays one segment of a timeline — a play request: what played before stops ([What plays — the page's requests](#what-plays--the-pages-requests)) | **any state** | — |
| `flow.goTo` | goes to `with.step` of `with.flow` and plays it — in the stream that holds it ([Flows](#flows--named-steps-of-the-animation)) | **any state** but `paused` — and not on an event that pauses or stops the flow ([One event, several lists](#one-event-several-lists)) | *Add trigger* |
| `flow.next` | the next step of a stream; on the last, nothing | as `flow.goTo` | *Add trigger* |
| `flow.previous` | the previous step; on the first, nothing | as `flow.goTo` | *Add trigger* |
| `flow.nextOrEntry` | the next step; after the last, back to where the stream starts — its first step, unless `initialStep` or a [way out of Entry](#leaving-entry--whenentry) says another — a carousel, a toggle | as `flow.goTo` | *Add trigger* |
| `flow.previousOrLast` | the previous step; before the first, the last | as `flow.goTo` | *Add trigger* |
| `variable.set` | sets `with.variable` to `with.value` (`PxVariableAction`) — as `player.variables.set()`; the value plain, or a formula worked out each time it acts ([Variables](./variables.md#the-file-sets-a-variable--variableset)) | **any state** — before the moves of the same event | *Set variable* |

`flow.start` and `flow.play` differ only when something is already going: a start always plays from the
start, a play carries on. A hover animation that should not jump back when the pointer returns mid-way uses
`flow.play`; a splash that replays on every click uses `flow.start`.

An entry that does not fit the schema keeps what does: a trigger with an event its action may not name is dropped,
and an entry whose `name` is no action is **dropped whole** — with a warning
([PX1108](../diagnostics.md#what-the-document-says)). The type of one entry is `PxActionEntry` (its `name` a
`PxActionName`, its `with` that action's `PxActionArgs`, each trigger a `PxTriggerEventObject` whose `event` is a
`PxActionEvent`, its `when` a `PxActionWhen`), the list `PxActions`.

Two clicks make two toggles — spelt with the entries themselves, no extra key:

<!-- px-check off the two click toggles, prose -->
| Click toggles | Entries on `click` | A click while… |
|---|---|---|
| start / stop | `flow.start` · `flow.stop` | off starts it; playing or paused stops it |
| play / pause | `flow.play` · `flow.pause` | off starts it; playing pauses it; paused resumes it |

<!-- px-check values PxTriggerEvent pkg=core -->
| Event | Fires when… |
|---|---|
| `load` | the document is ready — the only event the visibility gate may hold back: nobody interacted, so it plays once enough of it is on screen |
| `hoverIn` | the pointer enters the element |
| `hoverOut` | the pointer leaves it — only after it entered (a pointer already over the element at load does not count) |
| `click` | the element is clicked (a tap on React Native) |
| `pointerDown` | a pointer button goes down on it (a finger touches) — with `pointerUp`, *press and hold* |
| `pointerUp` | it is released |
| `keyDown` | a key goes down — heard on the page while the animation is in view and no text field has the focus; narrow it with `with: { key }` |
| `keyUp` | it comes up |

Two more events are not the page's — a flow step's moments (`PxStepEvent`), and `when.flowStep` says which step
([A step's start and its end](#a-steps-start-and-its-end--flowstepstarted-and-flowstepfinished)); a `PxActionEvent`
is either kind:

<!-- px-check values PxStepEvent pkg=core -->
| `event` | The moment |
|---|---|
| `flowStep.started` | the step begins to play — the hand-over into it begins (a cut: it plays), whatever moved the stream there; its stream's first step: as the stream starts |
| `flowStep.finished` | the step plays to its natural end, after its repeats |

The vocabulary is open: a later interaction (focus, an app event) is a new word for `event`, never a new key.
A trigger with no `element` or `selector` hears the whole picture
([An event on one element, a page element, or a key](#an-event-on-one-element-a-page-element-or-a-key)).

### What an action is given — `with`

`with` is the action's arguments: `{ "name": "flow.goTo", "with": { "flow": "lid", "step": "open" } }` in a file is
`player.getFlow('lid').goTo('open')` on a page
([The player's functions](#the-players-functions--and-the-same-calls-in-a-file)):

<!-- px-check props PxActionArgs pkg=core -->
| `name` | `with` | Left out |
|---|---|---|
| `flow.start` · `flow.play` · `flow.stop` · `flow.pause` · `flow.resume` | `flow` — the flow, by its `name` (`PxFlowPlaybackActionArgs`): every stream of it does it | the flow that plays — in a file that writes no flow, its timeline | <!-- px names=flow.start,flow.play,flow.stop,flow.pause,flow.resume -->
| `timeline.playSegment` | `timeline` — by its `name` · `segment` — one of its segments, by its `name` (`PxPlaySegmentActionArgs`) | `segment` is required; `timeline`: the one with no name |
| `flow.goTo` | `flow` — the flow, by its `name` · `step` — the step it goes to, by its `name`; it says which stream moves · `transition` — how the step left hands over to the step entered ([Transitions between steps](#transitions-between-steps)) (`PxGoToActionArgs`) | `flow` and `step` are required; `transition`: a cut |
| `flow.next` · `flow.previous` · `flow.nextOrEntry` · `flow.previousOrLast` | `flow` — the flow, by its `name` · `stream` — the stream that moves, by its `name` · `transition`, as above (`PxFlowStepActionArgs`) | `flow` is required; `stream`: the flow's only one — in a flow with several, a move that names none moves nothing (`streamNotNamed`, [Checks](#checks)); `transition`: a cut | <!-- px names=flow.next,flow.previous,flow.nextOrEntry,flow.previousOrLast -->
| `variable.set` | `variable` — a declared variable, by its name · `value` — its new value, or a `=formula` worked out as it acts (`PxVariableSetActionArgs`) | both are required |

A playback action is no play request: naming a flow that does not play, it does nothing. None names a stream: what starts, stops or
pauses is the flow. To hold one stream while the others go on, send it to a resting step
([Streams](#streams--what-plays-at-the-same-time)). A timeline that the scrolling
or a [variable](#a-timeline-moved-by-a-variable) moves has no clock, so no button acts on it.

### Which events each action may name

Each playback action names only the events that make sense for it; a trigger with any other event is dropped,
with a warning ([PX1110](../diagnostics.md#what-the-document-says)).

<!-- px-check values PxTriggerList pkg=core -->
| `name` | `load` | `hoverIn` | `hoverOut` | `click` | Why |
|---|---|---|---|---|---|
| `flow.start` | ✓ | ✓ | — | ✓ | starting when the pointer *leaves* makes no sense |
| `flow.play` | ✓ | ✓ | — | ✓ | the same as `flow.start` |
| `flow.stop` | — | — | ✓ | ✓ | stopping on load, or when the pointer *arrives*, makes no sense |
| `flow.pause` | — | ✓ | ✓ | ✓ | a marquee pauses on hover-in, a hover animation on hover-out |
| `flow.resume` | — | ✓ | ✓ | ✓ | derived unless the file names it — see below |

The four pressed events — `pointerDown`, `pointerUp`, `keyDown`, `keyUp` — may stand with every action, and so may a
step's moments, `flowStep.started` and `flowStep.finished`. The moves from step to step, `timeline.playSegment` and `variable.set` take any event.

### What resumes a pause — derived unless named

`flow.resume` need not be written: when no entry names it, the player derives it from the
`flow.start`, `flow.stop` and `flow.pause` entries. A paused animation then resumes on

1. the **counterpart** of each `flow.pause` event — `hoverIn` ↔ `hoverOut`, `click` → `click`,
   `pointerDown` ↔ `pointerUp`, `keyDown` ↔ `keyUp` (`load` has none), and
2. the `flow.start` events that do not also stop it — so a click that starts *and* stops
   (`flow.start` and `flow.stop` on `click`) stops a paused animation, as the entries say.

<!-- px-check off worked examples of the derived resume — the actions are checked in the tables above -->
| Entries (action on event) | Resume playback on | Plays as… |
|---|---|---|
| `flow.start` on `load` · `flow.pause` on `hoverIn` | `hoverOut` (and `load`, which has fired by then) | a marquee: runs on load, holds while the pointer is over it, carries on when it leaves |
| `flow.start` on `hoverIn` · `flow.pause` on `hoverOut` | `hoverIn` | a hover animation that holds where it is when the pointer leaves |
| `flow.start` on `click` · `flow.pause` on `click` | `click` | the play / pause click toggle: start → pause → resume → pause … |
| `flow.start` on `click` · `flow.stop` on `click` | — | the start / stop click toggle: one click starts it, the next stops it — also while paused |

`flow.resume` entries the file **does** have are honoured as written. Where they differ from the
derivation — they name an event the derivation would not, or leave out one it would (that pause
then waits for another action: `flow.play`, `flow.stop` or `flow.start`) — the player notes it
([PX1111](../diagnostics.md#what-the-document-says)), so a surprising resume is no mystery. An empty resume
list cannot be written: with no `flow.resume` entry, the resume is derived.

### One event, several lists

An event may be named by entries of several actions. The player's **state** picks the actions it is read
for, in order, and the first action with an entry on the event wins — every button checks the state **as it was
when the event arrived**:

<!-- px-check off the state rule, prose — triggerActionFor is described under "For player authors" -->
| State | Actions, first match wins |
|---|---|
| `playing` | `flow.pause` · `flow.stop` · `flow.start` (a play has nothing to do) |
| `paused` | `flow.resume` · `flow.play` · `flow.stop` · `flow.start` |
| `off`, `returning` | `flow.start` · `flow.play` |
| `finished` | last frame held (`whenFinished: 'hold'`): `flow.stop` · `flow.start` · `flow.play`; otherwise `flow.start` · `flow.play` · `flow.stop` |

- `flow.play` and `flow.pause` on `click`: a click while off starts, while playing pauses,
  while paused resumes.
- `flow.start` alone on `click`: every click plays from the start — also while it is playing.
- `flow.start` and `flow.stop` on `click`, on a one-shot: a click on the finished animation
  undoes it while its last frame is held; when `whenFinished` already took the picture back, the click plays it
  again.

One event acts in this order: the `variable.set` and `timeline.playSegment` entries, then one button, as the table says, then the moves
from step to step (`flow.goTo`, `flow.next` …). So a click listed under `flow.start` and `flow.goTo` starts the flow and goes
to that step. An event that pauses or stops the flow, or that finds it paused, moves nothing
([One playback for the whole flow](#one-playback-for-the-whole-flow)).

Two actions that react to the same event **in the same state** are a **collision**: the players
report it ([PX1109](../diagnostics.md#what-the-document-says)) and one of them wins.

<!-- px-check off collision cases — the actions are checked in the tables above -->
| Entries (action on event) | Collision? | What happens |
|---|---|---|
| `flow.stop` on `click` · `flow.pause` on `click` | **yes** — `flow.stop` with `flow.pause` | while playing, `flow.pause` wins |
| `flow.start` on `load` · `flow.pause` on `hoverIn` · `flow.stop` on `hoverOut` | **yes** — `flow.stop` with the counterpart of a `flow.pause` event | while paused, `hoverOut` resumes rather than stops |
| `flow.start` on `click` · `flow.play` on `click` | **yes** — `flow.start` with `flow.play` | while off, `flow.start` wins — the file should name one |
| `flow.play` on `click` · `flow.pause` on `click` | no | the normal play / pause toggle — the state decides which action a click is read for |
| `flow.start` on `click` · `flow.stop` on `click` | no | the start / stop click toggle — the state decides which action a click is read for |
| `flow.play` on `hoverIn` · `flow.stop` on `hoverOut` | no | play on hover-in, stop on hover-out |

Every warning the players give about the entries, by kind:

<!-- px-check values PxTriggerIssueKind pkg=core -->
| Kind | Example | The player… | Code |
|---|---|---|---|
| `eventNotAllowed` | `flow.stop` on `load` | ignores the trigger (in a file, the document repair drops it first — [PX1108](../diagnostics.md#what-the-document-says)) | [PX1110](../diagnostics.md#what-the-document-says) |
| `collision` | `flow.stop` and `flow.pause` on `click` | lets `flow.pause` win while playing, the resume while paused, `flow.start` over `flow.play` while off | [PX1109](../diagnostics.md#what-the-document-says) |
| `resumeExtra` | `flow.start` on `load` · `flow.pause` on `hoverIn` · `flow.resume` on `hoverOut` and on `click` | honours the entries as written; `click` is the event the derivation would not name | [PX1111](../diagnostics.md#what-the-document-says) |
| `resumeMissing` | `flow.start` on `load` · `flow.pause` on `hoverIn` and on `click` · `flow.resume` on `hoverOut` | honours the entries as written; a pause by `click` then waits for `flow.start` or `flow.stop` | [PX1111](../diagnostics.md#what-the-document-says) |

### Absent, or empty

An absent `actions` list and an empty one, `"actions": []`, mean the same thing:
no entry, so nothing starts the animation until something drives it — your code's
`timeline.start()`, a component's `playback` prop, or an `actions` list given to the player. A file that plays by
itself says so: `"actions": [{ "name": "flow.start", "triggers": [{ "event": "load" }] }]`. The editor always writes
it. WHY: a default nobody wrote is a guess, and an absent list that means something other than an
empty one traps every merge patch, hand edit and tool that drops empty lists.

**Pause and carry on need no setting.** "Pause when the pointer leaves" is a `flow.pause` entry on
`hoverOut` (hover-in resumes it — derived); "keep playing" is no entry on `hoverOut` at all. That is
what the editor does for you: ticking *Hover in* under *Start playback on* adds *Hover out* under *Pause playback
on*, editable.

**Changed.** An absent list meant a start on `load` before 1.17. A start carried on by default before 1.26, as
`flow.play` does now. An entry was one flat rule per event before 1.33, and the buttons were called `timeline.start` …
before 1.54. Any action may be set off by a step's start or end since 1.50; before, a step's end took only the moves and
`variable.set`. The [older words](../format/README.md#why-these-names), one by one.

## How a stop looks — `whenStopped`

A flow's `whenStopped` says how a stop looks — every stop: a `flow.stop` entry, `playback="off"`,
`timeline.stop()`. It is one word, a **preset**: where the move goes and how it gets there. Every setting has a
stated default, so a document that says nothing plays the way it always did: a stop jumps back to the start, a
finished playback holds its last frame (`whenFinished`, [below](#once-finished--whenfinished)), an animation scrolled
away pauses (`whenOutOfView`, [the visibility gate](#whether-it-may-run--the-visibility-gate)). A start has nothing to configure: it
always plays from the start.

**It is read in a flow of ONE timeline** — one stream with one step, or no flow written at all. A flow of several steps or
streams stops one way: every stream is back at its first step, at once. A way back that plays is a step there — a connector
with a `transition` ([Transitions between steps](#transitions-between-steps)).

### The action words

There are two kinds of words. **State words** change the playback state: the buttons `start`, `play`, `stop`,
`pause`, `resume`, and the gate's `pause` and `stop`. **Move words** change only the picture — **where** it goes
(`…ToStart` / `…ToEnd`) and **how** (`jump…` at once, `animate…` playing there):

<!-- px-check off the one table of action words — each slot's values are checked in its own table below -->
| Word | Means | Taken by |
|---|---|---|
| `jumpToStart` | at once to the rest pose (`whenIdle`: the file's static look, or the first frame) | `whenStopped` · `whenFinished` |
| `animateToStart` | plays backwards to the rest pose | `whenStopped` (the `returning` state) · `whenFinished` |
| `jumpToEnd` | at once to the end of the current pass (a one-shot: the playback's end) | `whenStopped` |
| `animateToEnd` | plays on to the end of the current pass | `whenStopped` |
| `animateToEndAndBack` | plays on to the end of the current pass, then backwards to the rest pose | `whenStopped` |
| `hold` | stays where it is | `whenFinished` |

**A stop that goes to the end leaves the playback `finished`** — `jumpToEnd` and `animateToEnd` arrive at the end
of the **current pass** (on a one-shot, the playback's end), the state is `finished`, and `whenFinished` then says
what the picture shows, as after a natural end. `animateToEndAndBack` does not use `whenFinished`: it finishes the
pass, then plays back to the rest pose, and the playback is `off`. WHY these words: one word says where, one says
how — "reset" or "rewind" would leave a reader asking where to, or in what way.

<!-- px-check off worked examples — the words are checked in the tables below -->
| You want | `whenStopped` | What happens |
|---|---|---|
| stop after this pass — a heartbeat should not die mid-beat | `'animateToEnd'` | a stop plays on to the end of the current pass; the playback is `finished` there — `whenFinished: 'hold'` rests on that frame |
| …then snap back | `'animateToEnd'` + `whenFinished: 'jumpToStart'` | the beat completes, then the rest pose — a natural end does the same |
| …then play it back | `'animateToEndAndBack'` | the beat completes, then plays backwards to the rest pose; a natural end still does what `whenFinished` says |
| a lid that opens on hover-in and closes animated on hover-out | `'animateToStart'` | a stop plays backwards from wherever it is |

Three keys say what a stop, a jump and the edge of the screen look like — two of the flow, one of the timeline:

<!-- px-check off three keys from two schemas — each is checked in its own table: the flow's settings, the timeline's keys -->
| Key | Of the | Values | Default |
|---|---|---|---|
| `whenStopped` | flow | `jumpToStart` · `animateToStart` · `jumpToEnd` · `animateToEnd` · `animateToEndAndBack` | `jumpToStart` |
| `whenOutOfView` | flow | `pause` · `continue` · `stop` | `pause` — [the visibility gate](#whether-it-may-run--the-visibility-gate) |
| `jumpTransition` | timeline | `{ "duration": 200, "easing": … }` | none — a cut ([A jump that blends](#a-jump-that-blends--jumptransition)) |

A start, a play, a pause, a resume and the return into view have nothing to configure.

<!-- px-check values PxStopPlaybackBehavior pkg=core -->
| `whenStopped` | A stop (a `flow.stop` entry, `playback="off"`, `timeline.stop()`)… |
|---|---|
| `jumpToStart` (default) | jumps back to the rest pose at once — `off` |
| `animateToStart` | plays backwards to the rest pose from wherever it is — the `returning` state, then `off` — the trash-can lid: opens on hover-in, closes animated on hover-out |
| `jumpToEnd` | jumps to the end of the current pass — `finished`, then `whenFinished` applies |
| `animateToEnd` | plays on to the end of the current pass — `finished`, then `whenFinished` applies — "stop after this pass"; a one-shot runs to its end first |
| `animateToEndAndBack` | plays on to the end of the current pass, then backwards to the rest pose — `returning` on the way back, then `off`; `whenFinished` is not used |

`onPlaybackStop` fires when the stop is performed: at once, or on arrival at the end for the three that finish
the pass first. With `jumpToEnd` or `animateToEnd`, a stop on a playback that is already finished does nothing;
the other three take it back to the rest pose.

### A jump that blends — `jumpTransition`

`jumpToStart` and `jumpToEnd` cut. With a `jumpTransition`, the jump blends instead: the picture goes straight
from where it is to that frame, over its `duration` — what a CSS transition does on a hover-out. Every jump word reads
it: `whenStopped` `jumpToStart` / `jumpToEnd`, and `whenFinished` `jumpToStart`. The `animate…` words already play there
and take none.

```json
"timelines": [ { "outTime": 1000, "jumpTransition": { "duration": 200 } } ],
"actions": [
  { "name": "flow.play", "triggers": [ { "event": "hoverIn" } ] },
  { "name": "flow.stop", "triggers": [ { "event": "hoverOut" } ] }
]
```

Read cold: a hover-out half way through the lift glides back to the first frame in 200 ms — not the 500 ms an
`animateToStart` would take along the same path. Its type is `PxJumpTransition` (`PxJumpTransitionSchema`) — the
playback's own; it shares nothing with a flow's `transition`.

<!-- px-check schema PxJumpTransitionSchema -->
| `jumpTransition` | Means |
|---|---|
| `duration` | how long the jump takes, ms. Default `0`: at once |
| `easing` | its curve — the file's [easing](../format/README.md#easing). None: linear |

<!-- px-check off the rules of a jump's blend, prose -->
| | A jump with a blend |
|---|---|
| The playback | where the jump takes it at once — `off` (to the start) or `finished` (to the end, or a finish that jumps back); `onPlaybackStop` fires then for a stop to the start, on arrival for one to the end |
| The picture | stands still where it is and blends to the first frame, or to the end of the current pass, over `duration` |
| A button during the blend | the blend ends at once — the picture rests where the jump took it — then the button acts |
| `whenIdle: "static"` | the blend ends on the first frame, then the static look shows — set `firstFrame` for no change at the end |
| React Native | a cut — no blend yet |

### Once finished — `whenFinished`

Nobody presses the end of the playback: the clock gets there. When the last pass ends by playing, the playback
is `finished` — and it stays `finished` until the next start, stop or seek, **whatever the picture then shows**.
The timeline's `whenFinished` moves only the picture. It applies to every way a playback becomes finished: the
natural end, which reports `onPlaybackFinish`, and a stop that goes to the end (`jumpToEnd`, `animateToEnd`),
which reports `onPlaybackStop`:

<!-- px-check values PxWhenFinished pkg=core -->
| `timeline.whenFinished` | What the picture shows once the playback is finished |
|---|---|
| `hold` (default) | keeps the last frame showing |
| `jumpToStart` | jumps back to the rest pose |
| `animateToStart` | plays backwards to the rest pose; `timeline.play()` on the way turns it around |

The state is `finished` in all three, so code can always ask whether the animation finished. It changes one
trigger case: a click listed under both `flow.start` and `flow.stop` undoes a finished animation while its
last frame is held, and plays it again once `whenFinished` took the picture back
([One event, several lists](#one-event-several-lists)).

In a file: `"timelines": [{ "whenFinished": "hold" }]` (a step ends as its timeline says; one with a way on at its end goes there instead — [Flows](#a-steps-start-and-its-end--flowstepstarted-and-flowstepfinished)); per mount, the same key inside `timelineOptions`
(`timelineOptions={{ whenFinished: 'jumpToStart' }}`). The schema of the key is `PxWhenFinishedSchema`.

### What shows while off — `whenIdle`

`jumpToStart` and `animateToStart` land on ONE picture wherever they appear: the **rest pose** — by
default the SVG as authored. A file whose static attributes differ from its first
keyframe can ask for the **first frame** instead with the flow's `whenIdle`, which governs the whole
**off** state — before the first start, after a stop that went back to the start (a paused animation shows its
paused frame, a finished one whatever `whenFinished` shows).

It is CSS's `animation-fill-mode`, split in two: what shows **before** the playback is `whenIdle`, what
stays **after** it is `whenFinished`. In a stream of several steps the first frame is that of the step it goes to first:
the one `initialStep` names — or, when every way out of its [Entry](#leaving-entry--whenentry) has a condition or a trigger,
the first of them that `actions` lists. A step that plays a flow has no frame of its own: the SVG as authored shows.

<!-- px-check off the fill-mode correspondence, prose -->
| CSS `animation-fill-mode` | SVGA |
|---|---|
| `backwards` | `whenIdle: 'firstFrame'` |
| `forwards` | `whenFinished: 'hold'` (the default) |
| `both` | both of the above |
| `none` | neither — `whenIdle: 'static'` and a `whenFinished` that goes back to the start |

WHY `whenIdle`: it covers the state before the first start and after a stop alike, where "stopped" would read as
played-then-stopped and "before start" as the first start only. `idle` is WAAPI's word for the state with no playback;
the handle's own word for it is `off` (`timeline.getState()`, `PxPlaybackState`):

<!-- px-check values PxWhenIdle pkg=core -->
| `whenIdle` | What is shown while off |
|---|---|
| `static` (default) | the SVG as authored |
| `firstFrame` | the first frame's values |

An SVG file with the player inside is painted before its script runs. When such a file starts from its first frame, its
elements are drawn as that frame, so nothing blinks; what an element looks like on a timeline that does not move it stands
as `value` beside its tracks, and the player shows it there. A page that sets `whenIdle: 'static'` on such a file sees the
picture as it is drawn: the first frame.

A **one-shot document** driven by a component's `playback` prop reads these settings too:
`playback="on"` is a start (it plays to the end, and the picture then follows `whenFinished` — the last frame
by default), `playback="off"` a stop (`jumpToStart` snaps back, `animateToStart` plays back). The trash-can
lid that closes animated is `timelineOptions={{ whenStopped: 'animateToStart' }}`.

### Whether it may run — the visibility gate

An animation nobody can see does not play, whatever started it. The gate is a **condition on
every driver** — the triggers, a component's `playback` prop and the API alike — not an event: once
none of it is on screen the player does what `whenOutOfView` says, and once it is seen
again it undoes what it did. The gate presses the real buttons, so `timeline.getState()` and the callbacks
tell the truth while the animation is off screen. `whenOutOfView` is a key of the flow, and so are the
two numbers that say when the sensor counts it as seen — one gate for the whole flow, and it watches the whole
picture:

<!-- px-check values PxOutOfViewBehavior pkg=core -->
| `whenOutOfView` | Effect while none of it is on screen |
|---|---|
| `pause` (default) | pauses a playing animation — `paused`, `onPlaybackPause` — and resumes it when it comes back (`onPlaybackResume`) |
| `continue` | keep playing — and start without waiting to be seen at all |
| `stop` | stops a playing or finished animation at once — `off`, `onPlaybackStop`; no animated return, `whenStopped` is not used — and starts it again from the start when it comes back (`onPlaybackStart`) |

<!-- px-check off two plain numbers, not a closed value list — the schema block in the format guide carries their types -->
| Field | Default | Meaning |
|---|---|---|
| `inViewThreshold` | `0.5` | how much of the element must be on screen before it may run: `0` any part, `0.5` half of it, `1` all of it. Playback stops only at **zero** visibility, so an element resting on the boundary cannot flicker |
| `inViewDebounce` | `150` | and for how long, in ms. Scrolling straight past an animation therefore starts nothing; `0` starts the moment the threshold is met |

Coming back into view needs no setting: the gate undoes what it did — it resumes its own pause, starts again
after its own stop — and only that. A playback your page paused stays paused, and one that a button or a seek
changed while it was off screen is left as it is. A picture on its way back to the rest pose when it leaves
the screen goes there at once. A hidden browser tab counts as out of view. An element taller than the screen counts as
fully visible once it fills the screen, so a threshold of `0.5` or `1` can always be met. Where nothing can measure visibility — a server
render, a test environment without `IntersectionObserver` — the animation plays as if fully
visible, rather than silently never playing.

**To play an animation when it scrolls into view**, nothing has to be set: a `flow.start` entry on `load` behind
the default gate IS that behaviour — it waits on its first frame until half of it is on screen
for 150 ms, plays, pauses when scrolled away, and carries on when it comes back.

**Changed.** Before 1.26 the gate held the clock without pressing a button, so no callback reported it and the state did
not change. A `jumpTransition` is read since 1.37; an older player cuts. The keys and the words of this chapter were
spelled in other ways before — the [older words](../format/README.md#why-these-names), one by one.

### Where triggers work

- **Every player** — web, React, Vue and React Native — honours the `actions` entries, `whenStopped` and the
  gate, with one exception: React Native has no `hoverIn` / `hoverOut` and no key events, because a touch
  screen has neither, and hears an event on the whole picture only, not on one `element` or a `selector`. It plays one
  stream only — the first of the flow that plays.
- **Pre-rendered SVG + CSS animation + JS triggers** honours all of them too. The editor writes a
  few lines of script into the file for this; no library is involved.
- **Pre-rendered SVG + CSS animation** (no script at all) listens for `load` and, through CSS
  `:hover`, for `hoverIn` and `hoverOut` — `hoverOut` may pause or stop, not both. `click` and the
  visibility gate cannot be done in pure CSS and are dropped from the file; `whenStopped` keeps
  its default (a class cannot jump keyframes to their start or end, or play them backwards). The editor marks every
  choice *(CSS)* or *(JS)* so you see what the script-free flavour keeps. See
  [Pre-rendered SVG](https://pixodesk.com/docs/svga/prerendered-svg/on-the-web#flavour-1--svg--css-animation).
- **The CSS components** (`SvgCssAnimationPlayer` in React and Vue) take the JS component's prop
  names, narrowed: `actions` (the list) and `timelineOptions` with the gate — the two numbers and
  `whenOutOfView` — read with the same rules. A script-free SVG carries no triggers the
  component could read, so with no `actions` nothing starts it. Accepted limits of a class toggle: a start that is not
  from rest restarts by remounting the content (a class cannot rewind keyframes), the stop is always
  `jumpToStart`, there is no `finished` state (the class toggle does not see the CSS animation end), and
  `whenIdle` / `whenFinished` are the file's own CSS.

### An event on one element, a page element, or a key

A trigger can be heard somewhere else than the whole picture, or narrowed:

```json
"actions": [
  { "name": "flow.start", "triggers": [ { "event": "load" }, { "event": "click", "element": "#lens" } ] },
  { "name": "flow.next", "with": { "flow": "tour" }, "triggers": [
    { "event": "click", "selector": ".next-step" },
    { "event": "keyDown", "with": { "key": "ArrowRight" } }
  ] },
  { "name": "flow.pause", "triggers": [ { "event": "pointerDown" } ] }
]
```

A trigger is an event object (`PxTriggerEventObject`) — always an object, never a bare word — with four fields:

<!-- px-check schema PxTriggerEventObjectSchema -->
| Field | Means |
|---|---|
| `event` | one of the events — one its action may name; a move from step to step takes any |
| `element` | one element **of the picture**, by its id (`"#lens"`). The player renders fresh ids and follows them; a hover counts only on crossing that element's edge. An id the picture lacks is reported (PX1113) |
| `selector` | an element **of the page**, by CSS selector — a *Next* button outside the animation |
| `with` | fields the event must have — below. (The entry's own `with` is the action's arguments; a trigger's is the event's fields) |

Neither `element` nor `selector`: the whole picture. In core's helpers an event is a `PxTriggerEventEntry` — a bare
word (the whole picture) or a `PxTriggerEventObject`; `with` is a `PxTriggerEventFilter`.

<!-- px-check schema PxTriggerEventFilterSchema -->
| `with` field | The event must have… |
|---|---|
| `key` | that key, as the browser names it — `"Enter"`, `"ArrowRight"`, `"s"` |
| `code` | that physical key — `"Space"`, `"KeyS"` |
| `ctrlKey` | Ctrl down (`true`) or up (`false`) |
| `shiftKey` | Shift down or up |
| `altKey` | Alt (⌥) down or up |
| `metaKey` | ⌘ (Windows key) down or up |
| `metaOrCtrlKey` | ⌘ or Ctrl — *⌘S on a Mac, Ctrl+S elsewhere* in one entry |

A key event is heard on the page — the animation has no focus of its own — while the animation is in view and no text
field has the focus. A `hoverIn` with modifier keys (`ctrlKey`, `shiftKey`, `altKey`, `metaKey`, `metaOrCtrlKey`) fires
once the pointer is in **and** the keys are held, whichever comes second — pressing ⌘ while already hovering counts — once
each time they come to hold together. React Native hears `click` and `pointerDown` / `pointerUp` on the whole picture only; it reports an entry on anything else ([PX1606](../diagnostics.md#react-native)).

## Flows — named steps of the animation

Timeline first, flows on top. The motion is made on **timelines**; a timeline's named parts are its
**segments**. A **flow** says when it plays. It holds **streams**, which play at the same time; a stream holds
**steps**, which take turns — each step plays a timeline, the whole of it, or one of its segments. Of a stream's steps
exactly one is current, and while it is current it plays with the ordinary playback — off · playing · paused ·
finished — on its own timeline. The page, or the file's own `actions`, moves a stream from step to step.

<!-- px-check off the five words, prose -->
| | In turns or at the same time |
|---|---|
| the **steps** of a stream | in turns — one is current; an entry that goes to a step always means "one of" |
| the **streams** of a flow | at the same time — each with its own current step; none moves another's |
| the **flows** of a file | one plays; the page asks for another ([What plays](#what-plays--playbydefault)) |

A save button is one stream — its steps play one after the other:

```json
"animator": {
  "timelines": [ { "name": "save", "outTime": 3000, "segments": [
    { "name": "intro",   "inTime": 0,    "outTime": 1000 },
    { "name": "loading", "inTime": 1000, "outTime": 2000, "iterations": "infinite" },
    { "name": "success", "inTime": 2000, "outTime": 3000 } ] } ],
  "flows": [ { "name": "button", "streams": [ { "name": "main", "steps": [
    { "name": "intro",   "timeline": "save", "segment": "intro" },
    { "name": "loading", "timeline": "save", "segment": "loading" },
    { "name": "success", "timeline": "save", "segment": "success" } ] } ] } ],
  "actions": [
    { "name": "flow.start", "triggers": [ { "event": "load" } ] },
    { "name": "flow.next", "with": { "flow": "button" }, "triggers": [ { "event": "flowStep.finished" } ],
      "when": { "flowStep": { "flow": "button", "step": "intro" } } },
    { "name": "flow.goTo", "with": { "flow": "button", "step": "success", "transition": { "starts": "whenPreviousStepEnds" } },
      "triggers": [ { "event": "click", "selector": "#save" } ] }
  ]
}
```

Read cold: the intro plays once and goes on to the loading loop by itself; a click on the page's *Save* button asks
for the success — the loop first finishes its pass, then the success plays and holds its last frame.

**A segment is a part of its timeline** — where it begins and ends (`inTime` – `outTime`), how often it repeats and in
which direction — `PxTimelineSegment`. **How it plays** — speed, `whenFinished`, `jumpTransition` — is
always the timeline's; **how often** is its own — left out, it plays once, forward. A step plays its
material as the material says: a step of a whole timeline by the timeline's settings, loop and direction included, a
step of a segment by the segment's. What the flow says — its `delay`, `whenIdle`, its gate
([When it plays](#when-it-plays--a-flows-settings)) — holds at every step. While a stream is at a
step, **its playback is that step's**: `timeline.start()` plays it, `getDuration()` is its pass, a seek lands inside it.

**A point** is a segment of no length (`inTime` = `outTime`): a step on it holds that frame, and it is left by an event
only — its `flowStep.finished` entries are not read. Two points and a change with a `transition` between them: the
transition is the motion from one picture to the other. `playSegment` on a point jumps there and holds.

<!-- px-check schema PxTimelineSegmentSchema -->
| Field | Means |
|---|---|
| `name` | what steps, `show` and the page call it — unique in its timeline (a later one with a name already used is not read) |
| `inTime` | where its part of the timeline starts, ms |
| `outTime` | …and ends |
| `iterations` | passes, or `"infinite"` (default: once — never the timeline's) |
| `iterationDirection` | the direction of its passes (default: `normal` — never the timeline's) |

<!-- px-check schema PxFlowStepSchema -->
| Field | Means |
|---|---|
| `name` | what entries of `actions` (`with.step`, `when.flowStep`), `effects.show` and the page call it — unique in the WHOLE flow, whatever stream it is in: a later step with a name already used there is ignored, with a warning ([PX1115](../diagnostics.md#what-the-document-says)). From outside its flow it is a pointer, `{ "flow": "button", "step": "intro" }` |
| `timeline` | the timeline it plays, by its `name`. None: [the default timeline](#what-plays--playbydefault) |
| `segment` | the segment of that timeline it plays. None: the whole timeline, its own `inTime` – `outTime` |
| `flow` | instead of a timeline: the flow it plays, by its `name` — [A step that plays a flow](#a-step-that-plays-a-flow) |

How a step is entered or left is not a step's key: it is the change's `transition`
([Transitions between steps](#transitions-between-steps)); an entrance or an exit is a step of its own. Where a stream
starts is not a step's key either: it is the stream's `initialStep` ([below](#streams--what-plays-at-the-same-time)).

### Streams — what plays at the same time

`animator.flows` lists flows by name, each with its streams. The streams of a flow play side by side and do not know of
each other: a fish swims and jumps, and the sea around it rolls on.

<!-- px-check schema PxFlowSchema -->
| Field | Means |
|---|---|
| `name` | what an action's `with.flow`, `playByDefault` and the page (`player.getFlow(name)`) call it — unique in the list. A flow with no name is not read |
| `delay` · `whenIdle` · `whenStopped` · `whenOutOfView` · `inViewThreshold` · `inViewDebounce` | when it plays, and what shows while it does not — [a flow's settings](#when-it-plays--a-flows-settings) | <!-- px names=delay,whenIdle,whenStopped,whenOutOfView,inViewThreshold,inViewDebounce -->
| `streams` | what plays, at the same time — each a chain of steps, or [a timeline by itself](#a-timeline-by-itself--moved-by-the-scrolling-or-a-variable). A flow with none plays nothing |

<!-- px-check schema PxStreamSchema -->
| Field | Means |
|---|---|
| `name` | what an action's `with.stream` and the page (`player.getFlow(f).getStream(name)`) call it — unique in its flow. A stream of steps with no name is not read |
| `initialStep` | the step it starts at, by its `name`. None: its first step — or, when `actions` has ways out of its Entry, only those lead to a step ([Leaving Entry](#leaving-entry--whenentry)) |
| `steps` | its steps, in order — `next` / `previous` follow it |
| `timeline` | instead of all three: a scroll timeline, or one a variable moves, by its `name` — [A timeline by itself](#a-timeline-by-itself--moved-by-the-scrolling-or-a-variable) |

```json
"timelines": [
  { "name": "fish", "outTime": 3000, "segments": [
    { "name": "swim", "inTime": 0,    "outTime": 2000, "iterations": "infinite" },
    { "name": "jump", "inTime": 2000, "outTime": 3000 } ] },
  { "name": "sea", "outTime": 4000, "iterations": "infinite" }
],
"flows": [ { "name": "aquarium", "delay": 500, "streams": [
  { "name": "fish", "steps": [
    { "name": "swim", "timeline": "fish", "segment": "swim" },
    { "name": "jump", "timeline": "fish", "segment": "jump" } ] },
  { "name": "sea", "steps": [
    { "name": "roll", "timeline": "sea" } ] }
] } ],
"actions": [
  { "name": "flow.start", "triggers": [ { "event": "load" } ] },
  { "name": "flow.goTo", "with": { "flow": "aquarium", "step": "jump" }, "triggers": [ { "event": "click", "element": "#fish" } ] },
  { "name": "flow.goTo", "with": { "flow": "aquarium", "step": "swim" }, "triggers": [ { "event": "flowStep.finished" } ],
    "when": { "flowStep": { "flow": "aquarium", "step": "jump" } } },
  { "name": "flow.pause", "triggers": [ { "event": "pointerDown" } ] }
]
```

Read cold: half a second after load both streams start. A click on the fish makes it jump,
and at the end of the jump it swims on; the sea rolls all the while. Holding the pointer down pauses both — a pause is of the
whole flow — and letting go carries on ([derived](#what-resumes-a-pause--derived-unless-named)). `flow.goTo` names no
stream: the step says which one moves. A `flow.next` in this flow would have to name one — `"stream": "fish"` — for a
flow with several streams has no step of its own to go on from.

A stream is as small as it needs to be: a second timeline that simply plays beside the first is a stream with one step.
A stream that must wait while the others play stands at a **resting step** — a step on a point — until an entry moves it: a
bell in the corner whose first step is `still`, and a `flow.goTo` its step `ring`.

The wire types are `PxFlow` and `PxStream`, their schemas `PxFlowSchema` and `PxStreamSchema`.

### A timeline by itself — moved by the scrolling or a variable

A scroll timeline has nothing that starts or ends it, and neither has one that
[a variable moves](#a-timeline-moved-by-a-variable). So it is not a step, which takes its turn among others: it is a
stream by itself, named by its timeline. A fish swims round on the clock while the page's scrolling lets a diver down:

```json
"timelines": [
  { "name": "swim", "outTime": 2000, "iterations": "infinite" },
  { "name": "dive", "type": "scroll", "outTime": 3000 }
],
"flows": [ { "name": "sea", "streams": [
  { "name": "fish", "steps": [ { "name": "swim", "timeline": "swim" } ] },
  { "timeline": "dive" }
] } ],
"actions": [ { "name": "flow.start", "triggers": [ { "event": "load" } ] } ]
```

<!-- px-check off the rules of one form, in words -->
| What | How |
|---|---|
| when it runs | as long as its flow is the one that plays — from the first moment, before the flow is started too |
| the flow's start, stop, pause and settings | are for the other streams; this one does not hear them |
| how many | as many as there are such timelines, each with its own settings — one may follow the page, another an element |
| held on screen | one timeline of a flow may have `holdOnScreen`; a second one holds the picture inside the first (`holdsScreenTwice`) |
| the page's handle | `player.getTimeline('dive')` — it has no name of its own, so no `getStream()` |
| a timeline that a clock moves | has no place here: it is a step's (`streamOnClockTimeline`) |
| a flow that a step plays | does not play it — scrolling and variables follow no step (`streamCannotBePlayed`) |

Until 1.58 such a timeline was written as its stream's only step. A file written that way plays as it did, and is reported
(`stepOnDrivenTimeline`).

### A step that plays a flow

A step plays a timeline — or, with `flow`, another flow of the file. A slide show is a stream whose steps are its
slides, each slide a flow with its own streams, steps and entries:

```json
"flows": [
  { "name": "show", "streams": [ { "name": "slides", "steps": [
    { "name": "intro", "flow": "intro" },
    { "name": "chart", "flow": "chart" } ] } ] },
  { "name": "intro", "streams": [
    { "name": "title", "steps": [ { "name": "comes in", "timeline": "title" } ] },
    { "name": "sun",   "steps": [ { "name": "rises", "timeline": "sun" } ] } ] },
  { "name": "chart", "streams": [
    { "name": "bars", "steps": [ { "name": "grow", "timeline": "bars" }, { "name": "glow", "timeline": "glow" } ] } ] }
],
"actions": [
  { "name": "flow.start", "triggers": [ { "event": "load" } ] },
  { "name": "flow.next", "with": { "flow": "show" }, "triggers": [ { "event": "flowStep.finished" } ] },
  { "name": "flow.goTo", "with": { "flow": "chart", "step": "glow" }, "triggers": [ { "event": "click" } ],
    "when": { "flowStep": { "flow": "chart", "step": "grow" } } }
]
```

Read cold: the title comes in while the sun rises; when both have finished, the chart's bars grow; a click makes them glow.

<!-- px-check off how a played flow follows its step, prose -->
| The step | The flow it plays |
|---|---|
| starts, or a change's blend into it begins | starts with it: every stream leaves its Entry, together |
| plays | plays; its own entries of `actions` are heard, and its steps can be shown with `effects.show` and moved from the page — `player.getFlow('chart').goTo('glow')` |
| is left | plays on while the change's window lasts — its own entries are not heard any more — then every stream is back at its Entry and nothing of it shows; played again, it starts anew |
| has finished — its `flowStep.finished` entries are read | when every stream of the flow has finished. An endless step, or a stream that waits at Entry: never — an event leads out of the step then |

The playback is the outer flow's: its `delay`, a start, a stop, a pause and its gate hold for everything inside. The played
flow's own six settings are not read, and an entry — or a call — that starts, stops or pauses it does nothing
([PX1508](../diagnostics.md#the-props-a-component-was-given)). A flow may be nested as deep as you like, but it does not
play itself, straight or through another. More than one step of a stream may play it, but not the steps of two streams that are on
at the same time. Two slides may move one attribute, or play one timeline — they are never on at the same time.
A file that does not say `playByDefault` plays the first flow that has a step and is not itself played by a step of another.

### A step's start and its end — `flowStep.started` and `flowStep.finished`

Where a step goes on at its end is an entry like any other, triggered by `flowStep.finished`; `when.flowStep` names
the step:

<!-- px-check values PxFlowAction pkg=core -->
| Action | The entry | Goes to |
|---|---|---|
| `flow.goTo` | `{ "name": "flow.goTo", "with": { "flow": "f", "step": "hover" }, "triggers": [{ "event": "flowStep.finished" }], "when": { "flowStep": { "flow": "f", "step": "intro" } } }` | that step |
| `flow.next` | `{ "name": "flow.next", "with": { "flow": "f" }, "triggers": [{ "event": "flowStep.finished" }], "when": { "flowStep": { "flow": "f", "step": "intro" } } }` | the next step of the stream — on the last, none: it holds |
| `flow.previous` | `{ "name": "flow.previous", "with": { "flow": "f" }, "triggers": [{ "event": "flowStep.finished" }], "when": { "flowStep": { "flow": "f", "step": "intro" } } }` | the previous one — on the first, none |
| `flow.nextOrEntry` | `{ "name": "flow.nextOrEntry", "with": { "flow": "f" }, "triggers": [{ "event": "flowStep.finished" }] }` | the next one — after the last, back to where the stream starts: a chain that plays round and round |
| `flow.previousOrLast` | `{ "name": "flow.previousOrLast", "with": { "flow": "f" }, "triggers": [{ "event": "flowStep.finished" }], "when": { "flowStep": { "flow": "f", "step": "intro" } } }` | the previous one — before the first, the last |

- The table's flow `f` has one stream. In a flow with several, a next or previous entry names the one it moves —
  `"with": { "flow": "f", "stream": "s" }`.
- A `flowStep.finished` entry with no `when.flowStep` is **every** step's end of the stream it moves: a slideshow that steps on by
  itself is one entry — with `flow.next` it stops on its last step, with `flow.nextOrEntry` it starts again.
- The first entry that fits the step wins; with none, the step holds — its `whenFinished` says what shows.
- A step that goes on reports no finish; a step that repeats for ever, or is left before its end, never finishes.

Any other action may be set off by a step's start or its end too — another stream of the flow, a variable, a
played segment:

<!-- px-check off worked examples of step moments — the events are checked in the table under Triggers -->
| Wanted | The entry |
|---|---|
| a command taken once — the app sets `fish` = `right`, the fish swims right once | `{ "name": "variable.set", "with": { "variable": "fish", "value": "stay" }, "triggers": [{ "event": "flowStep.started" }], "when": { "flowStep": { "flow": "fish", "step": "right" } } }` |
| a bell rings as the doors open, whichever way the stream `doors` got there | `{ "name": "flow.goTo", "with": { "flow": "lift", "step": "ring" }, "triggers": [{ "event": "flowStep.started" }], "when": { "flowStep": { "flow": "lift", "step": "open" } } }` |
| the rain stops as the storm is over | `{ "name": "flow.goTo", "with": { "flow": "weather", "step": "dry" }, "triggers": [{ "event": "flowStep.started" }], "when": { "flowStep": { "flow": "weather", "step": "calm" } } }` |
| the page hears that the intro is over, with a count it can watch | `{ "name": "variable.set", "with": { "variable": "introDone", "value": "=introDone + 1" }, "triggers": [{ "event": "flowStep.finished" }], "when": { "flowStep": { "flow": "intro", "step": "outro" } } }` — and on the page `onVariableChange` ([Variables](./variables.md)) |

<!-- px-check off the rules of a step's moments, prose -->
| Rule | |
|---|---|
| when a step starts | as the hand-over into it begins — not at the request: a change that waits (`starts: whenPreviousStepEnds`) and is replaced before it begins starts nothing. `get()` and `onFlowStepChange` say the new step from the request |
| its stream's first step | starts as the stream starts — at load, or on the event that starts it |
| at one moment | the `variable.set` and `timeline.playSegment` entries first, then the rest in the file's order — their conditions read the new values |
| `when.condition` beside it | read at that moment |
| a go-to, a next or a previous at the end of one of its own stream's steps | is that step's way on (above); at a step's start, or at another stream's step, it acts as on any event |
| a `flow.goTo` to the step that just started, on its start | not acted on — it would start it again, for ever |
| no `when.flowStep` | any step of any stream — a timeline playing by itself has no steps here |

### What plays — `playByDefault`

**What plays when the page says nothing is one flow** — every stream of it. The rest of the file waits: another
flow until the page asks for it ([What plays — the page's requests](#what-plays--the-pages-requests)), a timeline until a
step or the page plays it.

<!-- px-check off what the file plays by default, prose -->
| The file | Plays |
|---|---|
| `"playByDefault": "storm"` | the flow `storm` — a chosen flow with no step plays nothing |
| no `playByDefault`, or one that names no flow of the file (`referenceNotFound`) | the first flow that has a step and is not itself played by a step of another |
| flows, but not one step in them | nothing — a timeline no step plays does not play |
| no flow at all | the first timeline, whole — started, as anything else, by an entry of `actions`. One [moved by a variable](#a-timeline-moved-by-a-variable) is passed over: it runs beside the one that plays |

```json
"flows": [ { "name": "calm", "streams": [ … ] }, { "name": "storm", "streams": [ … ] } ],
"playByDefault": "calm"
```

An aquarium with two flows: it opens calm, and the page asks for the storm — `player.playFlow('storm')`, or the `flow`
prop. Two things that play **at the same time** are two streams of one flow, never two flows.

**The default timeline** is the timeline with no `name` — wherever it stands in `timelines`; a file has at most one (a
second one with no name is not read) — or the file's ONLY timeline, named or not. Keyframes that name no timeline
are its; a step or a `timelineSegments` pointer that leaves its `timeline` out means it; the page gets it with
`player.getTimeline()` (and, when it has a name, with `player.getTimeline(name)` too). No word stands for it — a timeline
called `default` is just a timeline with that name. So a file with one timeline and nothing else plays as it always
did, whether that timeline has a name or not.

```json
"timelines": [ { "name": "idle", "outTime": 2000, "iterations": "infinite" }, { "name": "sparkle", "outTime": 800 } ]
```

Two timelines, no flow: the first, `idle`, plays; `sparkle` waits for
`player.getTimeline('sparkle').start()`. Both at once are two streams:

```json
"flows": [ { "name": "star", "streams": [
  { "name": "idle",    "steps": [ { "name": "idle",    "timeline": "idle" } ] },
  { "name": "sparkle", "steps": [ { "name": "sparkle", "timeline": "sparkle" } ] } ] } ]
```

### Several timelines and `byTimeline`

A file can hold several timelines; then every timeline is named by its `name`, and an attribute that moves on one says
what it does there in **`byTimeline`** — its `keyframes`, counted from that timeline's time 0. A file with one timeline
keeps the plain `keyframes`, whether that timeline has a name or not — the name is there only to be called by. (Plain `keyframes` beside a timeline with no name among several still
play, as that timeline's — the file check reports it: `unnamedAmongSeveral`.) On a timeline with no entry for it,
the attribute has the node's own value. A node names timelines only, never a step — so cutting or regrouping steps
touches no node.

```json
"timelines": [
  { "name": "idle", "outTime": 4000, "iterations": "infinite" },
  { "name": "grow", "outTime": 150 },
  { "name": "dip",  "outTime": 200 }
],
"children": [
  { "type": "rect", "id": "bg", "width": 200, "height": 80, "fill": "#2a7fff",
    "animate": {
      "transform": { "byTimeline": [
        { "timeline": "grow", "keyframes": [
          { "time": 0,   "value": { "scale": [1, 1] } },
          { "time": 150, "value": { "scale": [1.08, 1.08] } } ] },
        { "timeline": "dip", "keyframes": [
          { "time": 0,   "value": { "scale": [1.08, 1.08] } },
          { "time": 100, "value": { "scale": [0.96, 0.96] } },
          { "time": 200, "value": { "scale": [1.08, 1.08] } } ] } ] } } }
]
```

**A value that only looks different on a timeline** needs no keyframes: a `byTimeline` entry may hold a **local
`value`** instead — static, held for as long as that timeline plays. The node's own attribute is the **shared**
value: what every timeline with no entry for the attribute shows.

```json
{ "type": "rect", "id": "bg", "width": 200, "height": 80, "fill": "#2a7fff",
  "animate": { "fill": { "byTimeline": [ { "timeline": "dip", "value": "#1f5fbf" } ] } } }
```

Read cold: the button is `#2a7fff` wherever nothing else is said, and `#1f5fbf` while `dip` plays.

<!-- px-check off what an attribute shows on a timeline, prose -->
| The attribute, on a timeline that has… | Shows |
|---|---|
| `keyframes` in its entry | the keyframes, from that timeline's time 0 (a `value` beside them is not played) |
| a local `value` in its entry | that value, for the whole timeline |
| no entry | the shared value — the node's own attribute; unwritten: its parent's for an inherited attribute (`fill`), else the attribute's default (`opacity` 1, no transform) |

A change between two steps mixes whatever the two sides have — keyframes, a local value or the shared one — so with a
`transition` that has a `duration`, a button whose `dip` step only recolours it fades to that colour and back
([Transitions between steps](#transitions-between-steps)).

`byTimeline` works wherever an animated value does — a node's `animate`, a shared animation in
`definitions.animations`, and the animatable parameters of effects. One entry is a `PxTimelineTrack`; the full shape
is on the [JSON format page](../format/README.md#timelines-segments-and-flows).

### Moving between steps

<!-- px-check off the four ways to move a step, prose -->
| From | How |
|---|---|
| an entry of the file | `{ "name": "flow.goTo", "with": { "flow": "button", "step": "success" }, "triggers": [{ "event": "click" }] }`; `flow.next` / `flow.previous` (`flow.nextOrEntry` — past the last, back to where the stream starts; `flow.previousOrLast`) with `with.flow` and, in a flow with several streams, `with.stream` — any event, read after the playback actions ([One event, several lists](#one-event-several-lists)) |
| a step's end, a step's start | an entry on `flowStep.finished`, `flowStep.started` — [above](#a-steps-start-and-its-end--flowstepstarted-and-flowstepfinished) |
| page code | a flow's handle, `player.getFlow('button')` — `player.flow` is the one that plays: `.goTo('success')`; `.next()`, `.previous()`, `.nextOrEntry()`, `.previousOrLast()`, `.get()` its current step's name — on a flow with several streams, of one of them: `.getStream('fish').next()`; `.getAll()` the steps' names — [the web player](./web-player.md#the-playback-api) |
| a component | the `flowSteps` prop — one pointer per stream it holds: `<SvgAnimationPlayer document={saveIcon} flowSteps={[{ flow: 'button', step: status }]} />` (React, Vue) |

`onFlowStepChange(flowStep, previous, flow, stream)` tells the page the step's name, the one it left (`''` from Entry), the flow's name and
the stream's — the Vue event is `flowStepChange`. Going to the current step plays it again from its start (no step
change is told); a step the file does not have is ignored and
reported ([PX1114](../diagnostics.md#what-the-document-says)); a flow's handle moves a flow that plays — on one that
does not, nothing, with a warning ([PX1508](../diagnostics.md#the-props-a-component-was-given)). The stream is in the step asked for
from the moment the change begins — `get()` and `onFlowStepChange` say it at once — so a next or previous during a
change counts from there: two presses of *Next* while a step finishes its pass move two steps. While the
`flowSteps` prop holds a stream's step, the page holds that stream and the file's entries for it rest; at mount a step that
ends is shown at its end without playing, one that repeats plays, and a change of the prop is a cut. The prop's type is `PxFlowStepProps` (its entries
`PxFlowStepRef`), the handles' `PxFlowHandle` and `PxStreamHandle` (the moves `PxFlowControls`, their options
`PxFlowMoveOptions`), the wire
types `PxTimelineSegment`, `PxFlow`, `PxStream`, `PxFlowStep`, `PxStepTransition`; the action names `PxFlowAction` and `PxTimelineAction` (`timeline.playSegment`), and the schemas
of the pointers and the new action's arguments, `PxFlowStepRefSchema`, `PxFlowEntryRefSchema`, `PxTimelineSegmentRefSchema` and
`PxPlaySegmentActionArgsSchema`.
Every move takes a `transition` — how the step left hands over to the step entered, as an entry's `with.transition`:
`player.getFlow('button').goTo('success', { transition: { starts: 'whenPreviousStepEnds', duration: 300 } })`,
`.next({ transition })`.

### What plays — the page's requests

A **play request** says exactly what plays; whatever played before stops. Everything else steers what is playing and
touches nothing beside it.

<!-- px-check off the play requests and the steering calls, prose -->
| Call | Plays |
|---|---|
| `player.playFlow('storm')` | that flow, every stream of it from its start — a name the file lacks: nothing, with a warning (PX1507) |
| `player.playTimelines(['intro', 'glow'])` | those timelines, side by side, each whole and by itself — no flow |
| `player.getTimeline('intro').playSegment('loop')` | that segment, by its settings, and it rests where it ends — a play request when the timeline does not play by itself (the flow stops); on a timeline that does, it steers it. The action `timeline.playSegment` does the same: `{ "name": "timeline.playSegment", "with": { "timeline": "intro", "segment": "loop" } }` |
| `player.getTimeline('intro').start()` | the whole timeline again — nothing is kept of a segment it played |
| `player.getFlow('storm').goTo('thunder')` · `.start()` · `.pause()` · `.getStream('rain').next()` · a timeline's `pause()` / `resume()` / a seek / `stop()` | steer what plays: that flow, a stream's step, that timeline — the others go on. On a flow that does not play, nothing (PX1508) |
| the `flow` / `timelines` options and props | the same request said once — the file's `playByDefault` is not read |

A segment's name the timeline lacks does nothing, with a warning ([PX1509](../diagnostics.md#the-props-a-component-was-given)).
`player.getTimeline(name)` is a `PxTimelineHandle` — the timeline controls and `playSegment`.

### Transitions between steps

How one step hands over to the next is said by the action that asks for the change — a move's
`with.transition`, or a page call's `transition` — and nowhere else. WHY on the change: a blend needs both
steps — the same step can be reached by a cut from one and a slow crossfade from another. With none: a cut — the next
step plays from its start at once.

An entrance or an exit is a step of its own. A card that flies in, bobs in a loop, and flies out when it is clicked —
one timeline cut in three segments, a step for each:

```json
"animator": {
  "timelines": [
    { "name": "card", "outTime": 3200, "segments": [
      { "name": "flyIn",  "inTime": 0,    "outTime": 600 },
      { "name": "bob",    "inTime": 600,  "outTime": 2600, "iterations": "infinite" },
      { "name": "flyOut", "inTime": 2600, "outTime": 3200 } ] },
    { "name": "check", "outTime": 400 } ],
  "flows": [ { "name": "message", "streams": [ { "name": "main", "steps": [
    { "name": "enter", "timeline": "card", "segment": "flyIn" },
    { "name": "card",  "timeline": "card", "segment": "bob" },
    { "name": "leave", "timeline": "card", "segment": "flyOut" },
    { "name": "done",  "timeline": "check" } ] } ] } ],
  "actions": [
    { "name": "flow.start", "triggers": [ { "event": "load" } ] },
    { "name": "flow.next", "with": { "flow": "message" }, "triggers": [ { "event": "flowStep.finished" } ],
      "when": { "flowStep": { "flow": "message", "step": "enter" } } },
    { "name": "flow.goTo", "with": { "flow": "message", "step": "leave", "transition": { "starts": "whenPreviousStepEnds" } },
      "triggers": [ { "event": "click" } ], "when": { "flowStep": { "flow": "message", "step": "card" } } },
    { "name": "flow.next", "with": { "flow": "message", "transition": { "duration": 200 } },
      "triggers": [ { "event": "flowStep.finished" } ], "when": { "flowStep": { "flow": "message", "step": "leave" } } }
  ]
}
```

Read cold: on load the card flies in (0 – 600 ms of `card`), then bobs (600 – 2600, round and round). A click asks for
`leave`: the bob finishes its pass, the card flies out (2600 – 3200), and the check mark starts 200 ms before the card
is gone — at a step's end a transition starts `duration` before it unless it says otherwise.

<!-- px-check schema PxStepTransitionSchema -->
| `transition` | Means |
|---|---|
| `starts` | when it starts, once asked for (`PxTransitionStart`): `immediately` (default) · `whenPreviousStepEnds` — the previous step plays on to the end of its pass, the transition starts there · `durationBeforePreviousStepEnds` — one `duration` earlier, so both finish together. An entry on `flowStep.finished` defaults to `durationBeforePreviousStepEnds` |
| `duration` | how long the two steps are on screen together, mixed, ms. Default `0`: a cut |
| `easing` | the curve of the blend — the file's [easing](../format/README.md#easing): `[x1, y1, x2, y2]` or the name of one in `definitions.easings`. None: linear |
| `sameAttribute` | an attribute either step moves, meanwhile (`PxSameAttribute`): `mixed` (default) — from the previous step's value to the next one's · `nextStepWins` — the next step's from the first frame · `previousStepWins` — the previous step's until the end. A step with nothing for the attribute — no keyframes, no local value on its timeline — takes part with the attribute's shared value: the node's own; unwritten, its parent's for an inherited attribute (`fill`), else its default (`opacity` 1, no transform). An element shown in one step only ([`show`](../format/README.md#show)) takes part with `opacity` 0 on the side that hides it — it fades in or out the same way |
| `previousStep` | what the previous step does meanwhile (`PxTransitionStepState`): `playing` (default) — it goes on playing · `frozen` — it stands at the pose it has when the transition starts |
| `nextStep` | what the next step does meanwhile: `playing` (default) — it plays from where it starts · `frozen` — it stands on its starting frame, and plays once the transition is over |
| `nextStepStartsAt` | where the next step starts (`PxNextStepStart`): `beginning` (default) · `previousStepProgress` — the same share of its pass as the previous step is through its own, so a walk at 40 % goes on into a run at 40 % |
| `ifInterrupted` | another change asked for while this one runs (`PxIfInterrupted`): `switchImmediately` (default) — the new one starts at once, from the picture where it is · `finishFirst` — this one finishes, then every change asked for runs, in the order asked |

Its type is `PxStepTransition` (`PxStepTransitionSchema`).

<!-- px-check off the rules of a change, prose -->
| | A change from step A to step B |
|---|---|
| What plays | A, until the transition starts · the blend, `duration` ms · B's playback, from where the blend left it |
| When it starts | `immediately`: at the request. `whenPreviousStepEnds`: at the end of A's current pass (with repeats: of this pass). `durationBeforePreviousStepEnds`: `duration` before it. A not playing (paused, stopped, finished), or less than `duration` left: at once |
| An entry on `flowStep.finished` | `starts` defaults to `durationBeforePreviousStepEnds`; `immediately` reads as `whenPreviousStepEnds`; `nextStepStartsAt` reads as `beginning` |
| `previousStep: "frozen"` | with `durationBeforePreviousStepEnds` it reads as `whenPreviousStepEnds` — a frozen step is never cut short |
| `nextStep: "frozen"` + `previousStepProgress` | B stands at that share of its pass, then plays from there |
| A value that cannot be mixed | two paths of a different shape, a word — it switches at the blend's middle. An attribute only one side animates keeps that side's values |
| The current step | B, from the moment the change is asked for: `get()` and `onFlowStepChange` say B at once, and an event during the change — its wait too — is read as in B (the entries whose `when.flowStep` names B) |
| A change asked for while one runs | the running change's `ifInterrupted` says: `switchImmediately` — while it waits for its start, the newest request wins (back to A: A stays, nothing is blended); during the blend, a new blend starts at once from the picture where it is, back to A too · `finishFirst` — queued: the running change finishes, then each request runs whole, in the order asked |
| A go-to B while A → B runs | nothing — B is current |
| `effects.show` | follows the steps on screen: during the blend, an element is shown if either step shows it |
| Start | plays the current step from its start; a change at work settles first |
| Stop | a change at work settles in the current step, which stops by its `whenStopped` — and blends by its `jumpTransition` ([A jump that blends](#a-jump-that-blends--jumptransition)) |
| The engines | the blend is mixed at the change into one short playback of its own, so every engine — and a pre-rendered SVG + JS file — plays it the same way |
| React Native | no transitions yet: its steps change at once |

### Content shown only in some steps — `show`

An element can be shown only while one of its steps is current — the pages of a presentation, the splash of a
fish — or while some material plays:

```json
"children": [
  { "type": "g", "id": "page1", "effects": { "show": { "when": { "flowSteps": [ { "flow": "deck", "step": "intro" } ] } } } },
  { "type": "g", "id": "page2", "effects": { "show": { "when": { "flowSteps": [ { "flow": "deck", "step": "details" }, { "flow": "deck", "step": "summary" } ] } } } },
  { "type": "g", "id": "splash", "effects": { "show": { "when": { "timelineSegments": [ { "timeline": "fish", "segment": "dive" } ] } } } },
  { "type": "g", "id": "footer" }
]
```

Any pointer counts — a step of any stream; a segment while it plays, as a step's or by the page's call; `{ "timeline": "fish" }` while any part of that timeline plays. A flow that does
not play is at no step. The element is hidden
at once with its own `display: none` (no fade of its own), so it takes no clicks either. It follows the steps on
screen: while a step finishes its pass before a transition, its content stays; during a blend, an element
either step shows is shown ([Transitions between steps](#transitions-between-steps)). [The format](../format/README.md#show) has the details. Its `when` is
the same word as an entry's `when` — with a list, `flowSteps`, where an entry has one step, `flowStep`: an element may
show in several steps, an entry is one arrow from one.

### Only at one step — `when.flowStep`

`when.flowStep` limits an entry to one step: it acts only while a flow is at it.

```json
"actions": [
  { "name": "flow.goTo", "with": { "flow": "lid", "step": "open" },   "triggers": [ { "event": "click" } ], "when": { "flowStep": { "flow": "lid", "step": "closed" } } },
  { "name": "flow.goTo", "with": { "flow": "lid", "step": "closed" }, "triggers": [ { "event": "click" } ], "when": { "flowStep": { "flow": "lid", "step": "open" } } }
]
```

Read cold: one click opens, the next closes — each entry waits at its own step. `flowStep` is one pointer,
`{ flow, step }`; an entry with none acts at every step; from several steps — an entry each, one connector each. Any
action takes it — a `flow.pause` that only the loading loop hears is `{ "name": "flow.pause", "triggers": [{ "event": "click" }], "when": { "flowStep": { "flow": "button", "step": "loading" } } }`.
With several streams, `when.flowStep` may name a step of ANY of them — a `variable.set` while the fish is at `jump`, or a
move of the stream `sea`, also while the fish is at `jump`: a step's name is unique in its flow, so the pointer needs
no stream, and the order of the streams does not change what a file does.
On a `flowStep.finished` entry, it names the step whose end it is. Beside it, `when.condition` is a formula on
variables that must be true as well — `"when": { "condition": "=progress >= 1" }`
([formulas](../format/README.md#formulas)). Only `true` counts: a number, a text, a name with no value
or a formula that does not parse is not true. The type of `when` is `PxActionWhen`.
At a step's end the first of its `flowStep.finished` entries whose condition holds is taken; when none holds, the step
rests on its last frame and its entries are read again whenever a variable changes — a step stops for good only when
nothing leads out of it. One whose transition counts back (`durationBeforePreviousStepEnds`) is read at that moment.

**An entry with no triggers** acts at the moment its `when` becomes true — the condition turns true, or the stream arrives
at its `flowStep` with the condition already true; true when the player starts, it acts once then. It is checked
on the next frame after a variable or the step changes, so two entries that are always true cannot spin: one acts per
frame. When its transition waits for the step that plays (`starts`: `whenPreviousStepEnds` or
`durationBeforePreviousStepEnds`), the move is **pending**: the stream stays at its step, and the condition is read again
at that moment — still true, it goes; false, it does not, and the entry acts again the next time its `when` becomes
true. Of several pending, the first in the list that holds goes; any other move drops them. A move set off by an event
cannot be read again, so it is kept through its wait. A loading step that ends when the page says so:

```json
{ "name": "flow.goTo", "with": { "flow": "button", "step": "done" }, "when": { "flowStep": { "flow": "button", "step": "loading" }, "condition": "=progress >= 1" } }
```

The web player, React and Vue read it, and so does a pre-rendered SVG + JS file, and React Native.

<!-- px-check schema PxActionWhenSchema -->
| `when` field | The entry acts only… |
|---|---|
| `flowStep` | while a flow is at this step — a pointer `{ flow, step }` |
| `entry` | while a stream is at its Entry — a pointer `{ flow, stream }`, in place of `flowStep` ([below](#leaving-entry--whenentry)) |
| `condition` | while this formula on variables is true — `"=unlocked"`, `"=progress >= 1"` |

### Leaving Entry — `when.entry`

**Entry** is where a stream stands before its first step. By itself it is left at once, to the step `initialStep` names, or the
first. With `when.entry` a stream has several ways out of it, each an entry of `actions` with its own condition or
trigger:

```json
"flows": [ { "name": "door", "streams": [ { "name": "leaf", "initialStep": "closed", "steps": [
  { "name": "closed", "timeline": "rest" }, { "name": "open", "timeline": "open" }, { "name": "locked", "timeline": "shake" } ] } ] } ],
"actions": [
  { "name": "flow.start", "triggers": [ { "event": "load" } ] },
  { "name": "flow.goTo", "with": { "flow": "door", "step": "locked" }, "when": { "entry": { "flow": "door" }, "condition": "=isLocked" } },
  { "name": "flow.goTo", "with": { "flow": "door", "step": "open" },   "when": { "entry": { "flow": "door" }, "condition": "=!isNight" } }
]
```

Read cold: as the flow starts, a locked door shakes; else by day it opens; else it stands closed.

`entry` is a pointer, `{ flow, stream }` (`PxFlowEntryRef`) — the stream may be left out in a flow with one. As the stream starts:

1. its ways out with a condition and no trigger are tried in the order of `actions`; the first that holds is taken;
2. none holds — the step `initialStep` names;
3. no `initialStep` — the stream **waits at Entry**, drawn as the flow's `whenIdle` says (`firstFrame`: the first frame of the first way out that `actions` lists), until one of the conditions turns true, or
   the trigger of a way out comes: `"triggers": [ { "event": "click" } ]` beside `when.entry` is heard only there.

Without a way out nothing changes: a stream starts at `initialStep`, or its first step. A `flow.stop` brings the streams back to
Entry, and so does `flow.nextOrEntry` on a stream's last step; the next start, and that move, leave it by the same rule. While a
stream waits there the flow **plays** — a pause, a stop and the gate work as at any step — and `player.getFlow('door').get()` is
`undefined`. An entry with no `flowStep` — "at any step" — is not heard at Entry. From
the page, `next()` goes to the first step from there, and `previous()` does nothing. The transition of a way out blends from the
picture drawn at Entry.

### What runs — the page's lists

With no word from the page the file says — its `playByDefault` ([What plays](#what-plays--playbydefault)).
The `flow` and `timelines` options and props (`PxRunListProps`) say exactly what runs instead — a play request
said once, as `playFlow` / `playTimelines`: `flow` — a flow of the file, every stream of it;
`timelines` — each of those timelines whole, by itself, side by side. Given together,
both run. They hold names — the default timeline is not listed (`player.getTimeline().start()`). What does not run holds
nothing: its attributes show the elements' own values and its `actions` entries are not heard. A changed name plans again over the same picture — the element stays.
A name in `flow` or `timelines` the file does not have is ignored, with a warning ([PX1507](../diagnostics.md#the-props-a-component-was-given)).

```tsx
<SvgAnimationPlayer document={aquarium} flow="storm" />                   // another flow than the file's own
<SvgAnimationPlayer document={bird} timelines={['flap', 'glide']} />      // two timelines at once, no flow
```

### How it plays

<!-- px-check off how flows play, prose -->
| | |
|---|---|
| A step | plays with the ordinary playback on its own timeline. Going to another step stops it — it lets go of what it holds — and the next plays from its start — or as the change's `transition` says — also when the playback was paused or off |
| A button that names nothing — `flow.start`, `player.getFlow().start()`, `player.timeline.start()` | acts on everything that plays: every stream of the flow — or, with no flow, every timeline that plays by itself. It is answered once for the whole flow ([One playback for the whole flow](#one-playback-for-the-whole-flow)) |
| `player.timeline` | its buttons, its state and its speed are of everything that plays; its other reads and its seeks are of the first stream — its current step. `player.getTimeline(name)` is the same kind of handle for that timeline — its steering calls act on the stream that plays it, its `start()` and `playSegment()` are play requests when it does not play by itself (`getTimeline()`: the default timeline; `undefined` for a name the file lacks) |
| The callbacks | `onPlaybackStart` … `onPlaybackFinish` report the first stream; `onFlowStepChange` reports every stream. A step that goes on at its end reports no finish |
| Key events | heard on the page, only while the picture is in view and not while typing in a field |
| What shows before anything plays | as the flow's `whenIdle` says: the drawing as it is in the file, or the first frame of the step it goes to first; an attribute no running step moves: the node's own value |
| A flow's `delay` | waited each time the flow starts from rest — never between two steps, nor after a pause |
| A timeline the page plays by itself (`playTimelines`, `getTimeline(name).start()`) | goes by the settings of the flow that has a step on it — the one that plays by default before the others; with none, the defaults |
| A scroll timeline | an entry with `"type": "scroll"`: a [stream by itself](#a-timeline-by-itself--moved-by-the-scrolling-or-a-variable), moved by the scrolling while the others go on; it has no segments |
| Two streams on one attribute | the first keeps it (a node's transform parts count as one attribute) — the order of `streams` decides. Two that are never on at the same time, as two slides of a show, each move it |
| Two streams on one timeline | the first keeps it — the later one's steps on it are not read (`timelineShared`) |

### Checks

Each is a finding of the file check; none stops a file from playing — the player keeps the first and goes on.
Repeated step names in a flow are [PX1115](../diagnostics.md#what-the-document-says), a `flow.goTo` naming no step
[PX1114](../diagnostics.md#what-the-document-says); every other finding is
[PX1116](../diagnostics.md#what-the-document-says), with its `kind`:

<!-- px-check values PxTimelineIssueKind pkg=core -->
| `kind` | When | What the player does |
|---|---|---|
| `idDuplicate` | two timelines (also two with no name), two flows, two streams of one flow, or two segments of one timeline share a name | the first wins |
| `referenceNotFound` | a `timeline`, `segment`, `initialStep`, `flow`, `stream`, `entry` or step names nothing — on a step, a stream, an entry's `with` or `when`, a `byTimeline` entry or `playByDefault` | it is not read — a `playByDefault` that names nothing reads as not written |
| `timelineShared` | two streams that can be on at the same time are on one timeline, by a step or by themselves | the first stream keeps it |
| `partOfScrollTimeline` | a step that plays a segment of a scroll timeline | not read |
| `flowUnnamed` | a flow with no name | its streams are not read |
| `flowWithoutStream` | a flow with no stream | it plays nothing |
| `streamUnnamed` | a stream of steps with no name | it is not read |
| `streamNotNamed` | a `flow.next`, `flow.previous`, `flow.nextOrEntry` or `flow.previousOrLast` that names no stream of a flow with several | it moves nothing |
| `attributeSplit` | one attribute is moved by two streams that can be on at the same time. A node's transform parts in `animate` (translate, rotate, scale, skew, origin) count as one attribute; the parts of `effects.transformBy` play apart, so each is its own, named `transformBy.translate`, `transformBy.rotate` and so on | the first wins |
| `keyframesWithoutDefault` | plain `keyframes` in a file whose timelines all have a name | they are no timeline's: not played |
| `unnamedAmongSeveral` | a timeline with no name in a file with several — with several, every timeline has a name | it plays, as the default one: plain `keyframes` and what names no timeline are its |
| `stepOnDrivenTimeline` | a step on a timeline that the scrolling or its `currentTime` moves | nothing starts or ends it, so it is no step: write it as a stream by itself, `{ "timeline": "dive" }`. The whole of one, alone in its stream, plays all the same; on a timeline a variable moves, a step beside others or on a segment is not read |
| `streamOnClockTimeline` | a stream by itself — `{ "timeline": … }` — on a timeline a clock moves | it is not played: a clock's timeline is a step's |
| `streamPlaysTwoThings` | a stream with a `timeline` and `steps` | it plays the timeline |
| `holdsScreenTwice` | two timelines of one flow have `holdOnScreen` | both hold the picture, one inside the other |
| `clockKeyNotRead` | a key of the clock (`playbackSpeed`, `iterations`, `whenFinished`, …) on a timeline its `currentTime` moves | not read |
| `iterationsNotWhole` | a timeline's or a segment's `iterations` that end inside a pass — `1.5` | rounded up: `2` |
| `flowPlaysItself` | a step plays the flow it is in, straight or through other flows | the step is not read |
| `flowPlayedTwice` | steps of two streams that can be on at the same time play one flow | the first stream's do; the other steps are not read |
| `stepPlaysTwoThings` | a step names a `flow` and a `timeline` or `segment` | it plays the flow |
| `streamCannotBePlayed` | in a flow that a step plays: a scroll timeline, or one its `currentTime` moves | it does not play there — scrolling and variables follow no step |

### Accepted limits

<!-- px-check off accepted limits, prose -->
| Limit | The way round |
|---|---|
| One step — one timeline: two clocks of different length in one step cannot be said | two streams moved by the same event — or one timeline and a per-property `loop` |
| A change asked for during a blend starts from the picture as it stands — a blend is never run back | `ifInterrupted: "finishFirst"` lets each change finish; a shorter `duration` |
| A step's name is unique in its flow, a segment's in its timeline | a pointer from outside names both: `{ flow, step }`, `{ timeline, segment }` |
| One flow plays at a time | what plays at the same time are streams of one flow — a third thing beside them is one more stream |
| `playFlow` and `playTimelines` do not mix in one call | the `flow` and `timelines` options and props, given together — or a stream with one step on that timeline |
| The transform parts of one node are one attribute — `scale` in one stream and `rotate` in another: the first stream keeps both | a group around the node takes the second move, as in SVG itself |
| An entry applies at every step | `when.flowStep` — [Only at one step](#only-at-one-step--whenflowstep) |
| `getState()` naming the step | the stream's `get()` beside it |
| `timelineOptions` changing one segment | `timelineOptions` patches the file's first timeline only; segments are the file's |
| A change into or out of a step that plays a flow does not mix values — what the flow moves switches as the change's window begins or ends | an element shown in steps still fades; or fade the slide's own first and last step |
| Exports other than the players — SVG + CSS with no script, Lottie, video | one timeline, whole — in SVG + CSS, with a flow of scroll timelines only, all of them |
| React Native | one stream — the first of the flow that plays ([PX1605](../diagnostics.md#react-native)); a step that plays a flow shows nothing of it and is over at once; its steps change with a cut (the blend of a `transition` is not played, nor a `jumpTransition`); no play requests (`playFlow` and `playTimelines` warn, `getTimeline()` gives `undefined`) |

**Changed.** What this chapter describes came step by step; an older player does not read what is newer than it. Flows and
steps with 1.28 · `next` and `previous` that stop at the ends with 1.30 (they went round before) · `show` with 1.31 · a
`transition` on the change with 1.37 · local values with 1.39 · one flow by default, `playByDefault`, with 1.47 (before, every flow
not `parked` played) · entries on a step's start with 1.50 · streams, and the settings on the flow, with 1.54 · ways out of
Entry with 1.55 · a step that plays a flow with 1.56 · a timeline that is a stream by itself with 1.58. An older file is converted as it is read; the
[older words](../format/README.md#why-these-names), one by one.

## Overriding from a player

> **Example:** [`playback/override-web`](../../examples/docs-examples/src/cases/playback/override-web/) — `pnpm example:docs`, then open `#playback/override-web`.
> **Example:** [`playback/override-react`](../../examples/docs-examples/src/cases/playback/override-react/) — `pnpm example:docs`, then open `#playback/override-react`.

One document can play differently in each place you use it — the same file shown twice at two
speeds, or a file that starts by itself everywhere except inside your own play/pause UI. With no
option at all a player plays the file **the way it was saved**: its own `actions` start it and its
flow's `whenStopped` says how a stop looks. Every player takes the **same two overrides**, and the file on disk is
never modified:

<!-- px-check off the two override props, prose — their types are checked in each player's signature block -->
| | prop / option | what it carries |
|---|---|---|
| the timing | `timelineOptions` | corrections to how it runs and when it plays — a timeline's keys (`iterations`, `playbackSpeed`, `whenFinished`, …), **merged** over the file's first timeline, and [a flow's settings](#when-it-plays--a-flows-settings) (`delay`, `whenStopped`, `whenOutOfView`, `whenIdle`, the gate numbers), given to whichever flow plays; whoever needs more edits the document |
| the triggers | `actions` | the `actions` list to use **instead** of the file's — the same entries a file can have, `flow.resume`, the moves, `with` and `when` included, so the override has the file's power. An entry left out is not there, never the file's. `null` or `[]`: no triggers, the same as `disableActions` ([Control modes](#control-modes--who-drives-it)) |

Merge or replace — the one rule for the two:

<!-- px-check off merge versus replace, prose -->
| | |
|---|---|
| `timelineOptions` | **a recursive partial** — "options": objects merge key by key, values replace, a key left out keeps the file's value |
| `actions` | **a list** that replaces the file's as a whole — its entries belong together: switching hover → click wants other entries too |

So a hover file whose flow saves `whenOutOfView: 'continue'`, mounted with
`timelineOptions={{ whenStopped: 'animateToStart' }}`, stops animated and still plays on out of view — the key left
out keeps the file's value.

The prop is `timelineOptions`, not `timeline`: it is not a timeline of the file — the `actions` sit beside the timelines —
and a prop that shares a file key's name would promise the same shape. `actions` keeps the file's name because it IS
that list. With several timelines, `timelineOptions` patches the **first** one; the others run as the file says.

**Web player**

```html
<div id="box" style="width: 300px; height: 300px"></div>
```

```js
import { createSvgAnimationPlayer } from '@pixodesk/svg-animator-web';

const a = createSvgAnimationPlayer({
  document: '/bouncing-ball.json',
  container: '#box',
  timelineOptions: { iterations: 'infinite', whenStopped: 'animateToEnd' },
  disableActions: true,   // the file's triggers off: nothing starts until a.timeline.start()
});
a.timeline.start();
a.timeline.stop();   // plays on to the end of the current pass, then rests — whenStopped said so
```

**React / Vue / React Native** — the same objects, as props:

```jsx
// the file's triggers (the default), looping forever
<SvgAnimationPlayer document={animation} timelineOptions={{ iterations: 'infinite' }} />

// these triggers instead of the file's: plays on hover-in, plays back on hover-out —
// a hover-in on the way back turns it around
<SvgAnimationPlayer document={animation}
  actions={[
    { name: 'flow.play', triggers: [{ event: 'hoverIn' }] },
    { name: 'flow.stop', triggers: [{ event: 'hoverOut' }] },
  ]}
  timelineOptions={{ whenStopped: 'animateToStart' }} />

// one click starts it, the next stops it
<SvgAnimationPlayer document={animation}
  actions={[
    { name: 'flow.start', triggers: [{ event: 'click' }] },
    { name: 'flow.stop', triggers: [{ event: 'click' }] },
  ]} />

// driven by your state — the same buttons, the same settings
<SvgAnimationPlayer document={spinner} playback={busy ? 'on' : 'off'} timelineOptions={{ whenStopped: 'animateToEnd' }} />
```

### How the merge works

`timelineOptions` is the one override that merges:

<!-- px-check off the merge rules, prose -->
| | |
| --- | --- |
| **Objects merge, key by key** | `timelineOptions: { outTime: 2000 }` changes the window end and leaves `iterations` and everything else as the file has them |
| **Values replace** | numbers, strings and arrays are taken as given, never combined |
| **A key left out changes nothing** | there is no delete: a key left out — or `null` from JavaScript — keeps the file's value. To get a default, set it: `{ timelineOptions: { delay: 0, whenFinished: 'hold' } }`. WHY no `null` delete: nobody resets one key to "absent" from a page — setting the value wanted is clearer, and React reads `null` as "nothing" anyway |
| **`actions` is not a timeline key** | the file keeps the `actions` beside the timelines, and so do the props: only `actions` carries them, so every key is reachable exactly one way — `timelineOptions={{ actions: … }}` is a type error. The list is set as given |
| **Changing the `type` starts over** | switching the first timeline between a clock and a scroll timeline keeps only `inTime`, `outTime`, `iterations` and `engine` — the keys both kinds share. Clock-only keys (`jumpTransition`, `whenFinished`, `playbackSpeed`, `iterationDirection`, `frameRate`, `currentTime`) and a flow's settings (`delay`, `whenStopped`, `whenIdle`, `whenOutOfView`, the gate numbers) have no meaning on a scroll timeline and are dropped, with a console warning; so is `iterations: 'infinite'` |
| **A moment and `holdOnScreen` are one value each** | on a scroll timeline, `firstFrameWhen`, `lastFrameWhen` and `holdOnScreen` are replaced whole — a word and an object never mix: `timelineOptions: { holdOnScreen: { at: 'center' } }` over a file's `{ forScreens: 3 }` holds at the centre for the page's own tall section |

Every player uses the same code from core. `applyPlaybackOverride(doc, { timelineOptions, actions })`
is the one implementation the web player and the three components call: the timing merged
(`mergeAnimatorConfig`'s rules, above), then the `actions` list, SET as a whole when given (`actions: null` is left
to the control mode — [below](#control-modes--who-drives-it)).
Its input is a `PxPlaybackOverrideInput` (the `timelineOptions` of `PxPlaybackOverride` plus `actions`), its answer a `PxPlaybackOverrideResult`: the new document, sharing every untouched subtree,
and the merge's warnings. `applyAnimatorConfig(doc, patch)` applies a patch to a whole document;
`mergeAnimatorConfig` does the same one level down, on the `animator` block alone, and reports what it could
and could not do in a `PxAnimatorConfigMergeResult`. A patch is a `PxRecursivePartial` of the wire type —
every key optional at every depth, arrays and primitives replaced whole, no delete — so
`PxAnimatorConfigPatch` patches the `animator` block and `PxTimelineOptions` (the `timelineOptions` prop) the
timing, typed from `PxTimelineTiming` (the timeline's keys and a flow's settings); its parameter,
`PxTimelineOptions<TFollowed>`, is what a scroll timeline's `follows` may also take from page code — an `Element`
on the web player, none by default ([From page code](#from-page-code)). `PxActionsInput`
(the `actions` prop) is the list of entries, taken as given — a `PxActions` from a file, or entries typed one by one.
WHY the names: `PxRecursivePartial` says what the type IS — the common `RecursivePartial`; "options" is the word
for a merge, "input" for a value taken as given. `withActions(doc, actions)` is the SET the list needs (an empty
list and a replacement that drops entries are things a merge cannot say).

### Control modes — who drives it

Every player takes the same three control options — `PxCommonControlProps`: the web player's options, the
pre-rendered `bind` and the three components alike. The components add the props that hold a position.
**None of them set, the file plays the way it was saved**: its own `actions` start it, and your code
can still drive it through the handle.

<!-- px-check values PxControlMode pkg=core -->
| Mode (`PxControlMode`) | Chosen by | The file's triggers | The handle (`timeline.start()` …) |
|---|---|---|---|
| `static` | `showAsStatic` | off — and no scroll: the picture as drawn | every playback call is ignored with a warning ([PX1506](../diagnostics.md#the-props-a-component-was-given)); the reads still answer |
| `fixedTime` | `showAtProgress` / `showAtTime` (components) | off; the player seeks and holds that frame | works; a write warns ([PX1503](../diagnostics.md#the-props-a-component-was-given)) and the next prop change reasserts the frame |
| `playback` | `playback` (components) | off; the lever presses the buttons | works; a write warns (PX1503) and the next prop change reasserts the lever |
| `manual` | `disableActions` (or `actions: null`) | off — nothing starts it by itself | your code presses the buttons |
| `actions` (default) | nothing — or an `actions` list | the file's own, or the list given | works too |

When two are set at once the higher row wins — `showAsStatic` beats everything — and the player warns
once, naming both and the winner ([PX1501](../diagnostics.md#the-props-a-component-was-given)); TypeScript
rejects the mix on the components first. `actions={[]}` is the default mode with an empty list, so
it does what `disableActions` does. `playerRef` (a Vue template ref, the web player's returned api)
is not a mode: the handle is filled in every mode and never changes which one you are in, so a bare
component with `playerRef` plays as the file says AND gives you the handle — add `disableActions`
when your code alone should start it.

The `playback` prop presses the built-in buttons — a change of position is one press: `off` → `on` is
`timeline.start()`, `on` → `paused` is `timeline.pause()`, `paused` → `on` is `timeline.resume()`, anything →
`off` is `timeline.stop()` — so the flow's `whenStopped` (the file's, or `timelineOptions`) still says how a stop looks;
a mount with `"off"` presses nothing, a mount with `"paused"` starts the playback frozen. Its positions are
`PxPlayback` (`off` · `on` · `paused`).

**One driver family at a time.** The React and React Native components type their control props as
`PxControlProps`, a union: `showAsStatic` · `showAtProgress` · `showAtTime` · `playback` ·
`disableActions` · `actions` — two families together do not compile. Vue's runtime props, the
web player's options, or a JavaScript caller can still pass any mix (`PxAnyControlProps` is every control
prop, in any mix): every player decides it with the same core function, so they always agree.
`resolveControlMode` reads the props you passed and returns a `PxResolvedControlMode` — the mode that wins
(`PxControlMode`), plus a ready-made PX1501 warning when they came from more than one family (also when both
`showAtProgress` and `showAtTime` are set: `showAtProgress` wins). `controlModeTakesOverTrigger` then says
whether that mode switches the file's triggers off — true for every mode except `actions`.
`withControlMode(doc, mode)` applies it to a document, after the override so nothing re-arms what it
switched off: `static` → `withStaticPicture(doc)` (the triggers emptied and `whenIdle: 'static'`, so the
picture is the SVG as drawn; a scroll-driven document comes back as it is — its scroll is simply not
attached), the other modes that take the triggers over → `withoutTriggerDriver(doc)` (an **empty**
`actions` list; a scroll-driven document is spared), `actions` → as it is. The web player and
the pre-rendered builds call it; the components apply their own pose rules beside it.

### For player authors — the same rules, exported

Everything above is decided by functions in `@pixodesk/svg-animator-core`, so a player you
write yourself cannot drift from the four shipped ones:

- **Defaults.** `PX_PLAYBACK_DEFAULTS` is the one table of what an absent key means
  (`stopPlaybackBehavior: 'jumpToStart'` · `whenFinished: 'hold'` · `outOfViewBehavior: 'pause'`,
  `whenIdle: 'static'`, 0.5, 150 ms — and no `flow.start`: an absent `actions` list names no event).
  `resolveTriggers(actions, stepIds?)` returns a `PxResolvedTriggers` —
  the actions grouped by playback action, each an array of the events it may name (`triggerEventList` normalises
  one), `flow.resume` derived unless an action names it, an absent list and an empty one both nothing.
  `resolveActions(view, whenFinished?)` returns a
  `PxResolvedActions` — `stopPlayback.behavior` (the flow's `whenStopped`), `outOfView.behavior` (its `whenOutOfView`) and
  `whenFinished`, every one defaulted. `resolveGate(view)`
  returns a `PxResolvedGate`: `outOfView` and the two sensor numbers, defaulted.
- **Entries and actions.** The engines do not read the file's entries as written: `flatActionsOf(entries)` lays the
  `actions` list flat, **one action per trigger** (a `PxFlatAction` — the action, its event, where it is heard, what it
  acts on, `from` = the entry's `when.flowStep` or `when.entry` (its key), `transition` a move's, and the
  `condition`) — the runtime view's `flatActions`; `actionEntryOf(action)` turns one action back into an entry (a
  `PxActionEntry` with one trigger). The entries with no triggers and a `when.condition` are the runtime view's
  `flatConditions` (`flatConditionsOf(entries)`, each a `PxFlatCondition`; `conditionEntryOf(action)` turns one back);
  `isConditionTrue(condition, read)` says whether one holds now. A player gives its engines what the conditions read in
  `PxEngineCallbacks.conditionSources` (`PxConditionSources`: the variables, told when they change, and `setFromFile` —
  what a `variable.set` hands its value to). `variableSetValueOf(value, read, place)` is a `variable.set` value as it
  acts (a formula worked out, `place` naming the run so a `random()` rolls again); `PxVariableSetActionArgsSchema` checks
  its `with`; `resolveTriggers` lists the ones heard on a page event (`variables`, each a `PxVariableSetTrigger`) and
  `stepEndSetsOf(actions)` the ones a step's end sets off (each a `PxStepEndSet`) — run before that step's ways on are read. Every helper below
  takes actions. `PX_ACTION_NAMES` lists every action an entry may
  name (a `PxActionName`), `isPlaybackAction(action)`
  tells the five playback actions (`flow.start` …) from the five moves from step to step (`PxFlowAction`, `isFlowAction(action)`);
  `flowStepMoveOf(action)` is a next or previous action's move (`PxFlowStepMove`: on or back, and where it goes past an end —
  `PxFlowPastEnd`: it stays, the Entry step, the last) and `flowStepIndexAfter(from, count, move, entry)` the step it lands on. `actionEntriesOf(actions, name)`
  gives the events of the actions that name an action, `actionEventEntry(action)` one action's event as an entry (a bare word,
  or a `PxTriggerEventObject`), and `actionsOfEntries(name, entries, refs?)` turns entries back into actions —
  `PxTriggerEvents` is one entry or several, as those helpers take them.
  `resolveTriggers` keys every entry — `triggerKeys(resolved)`, `triggerKeyOf(entry)`, `triggerSpecOf(entry)` → a
  `PxTriggerEventSpec` (`triggerEventOf` gives its event) — and lists the moves (`flows`, each a
  `PxFlowTrigger`; the `timeline.playSegment` ones, `PxSegmentTrigger`); `isTriggerEvents(value)` guards an open value; `PX_ALL_TRIGGER_EVENTS` is every page event,
  `PX_STEP_EVENTS` a step's moments (`flowStep.started`, `flowStep.finished`) and `PX_ACTION_EVENTS` both. `isStepEvent(event)` /
  `isPageEvent(event)` tell them apart, `isPageEventAction(action)` an action the page listens for; `actionSpecOf(action)` is that action's
  spec — its event, where it is heard, its `from` and its `condition`, all part of its key — and `fromStepOf(action)` the step
  its `from` names (none: any step).
- **Flows.** `flowStepViewsOf(flows, timelines)` gives every flow's steps as the engines read them — each with what it
  plays resolved: its segment's range and settings laid flat on it (a step of a whole timeline: the timeline's own), and
  `initial` on the step its stream's `initialStep` names (a `PxFlowStepView`, the runtime view's `flowStepViews`; its `id`
  is the step's key, unique in the file, its `name` the step's own, its `flow` and `stream` where it is);
  `initialFlowStepsOf(flows)` is where each stream starts, by the stream's key.
  `flowStepReferenceIssues(view, showInSteps?)` lists the `flow.goTo`, `when.flowStep` and `show` pointers that name
  no step (`PxFlowStepReferenceIssue`, PX1114), `duplicateFlowStepIds(flows)` the steps whose name a flow uses twice
  (PX1115). `PX_DEFAULT_TIMELINE` is `""` (the default timeline's name inside the engines — a file leaves it out) and
  `PX_DEFAULT_ID` is `default` (the step the default timeline is when no step names it); `defaultTimelineOf(view)` is
  the default timeline and `isOnDefaultTimeline(step)` says whether a step is a part of it. `forwardFlowControls(target, write)` builds the forwarding `flow` every wrapper hands out — the twin of
  `forwardPlaybackControls`. `shouldWireOwnTriggers(callbacks)` tells an engine whether to wire its document's triggers
  itself — not for a flow's step, whose flow wires them once.
- **Several timelines.** `timelineIssues(doc)` returns every finding of [Checks](#checks) as a `PxTimelineIssue` —
  `{ kind, key?, id?, at?, attribute? }`, its `kind` a `PxTimelineIssueKind`; the web player reports them as PX1116.
  The players plan a file into units — one per stream of the flow that plays, or per timeline that plays by itself — and play them side by side, one step's ordinary
  playback live in each (`planUnits`, `createFlowSwitch`, internal).
- **The playback actions.** `PxTriggerList` names them (`flow.start` · `flow.play` · `flow.stop` · `flow.pause` · `flow.resume`);
  `allowedTriggerEvents(list)` is the table of events each may name (the schema is built from it);
  `counterpartTriggerEvent(event)` is the event that undoes another (`hoverIn` ↔ `hoverOut`,
  `click` → `click`, none for `load`); `derivedResume(startPlayback, stopPlayback, pausePlayback)` is the derived resume.
- **Schemas.** `PxActionsSchema` is the `actions` list — `PxActionEntrySchema` one entry, a member per action, each
  stating its `with` (`PxFlowPlaybackActionArgsSchema`, `PxGoToActionArgsSchema`,
  `PxFlowStepActionArgsSchema`) and limiting its triggers to the events it may name, so a trigger that does not fit is
  dropped and an entry naming no action is dropped whole; `PxActionWhenSchema` is its `when`. `PxFlowStepSchema` ·
  `PxStreamSchema` · `PxFlowSchema` are a step, a stream and a flow, `PxFlowSettingsSchema` a flow's six settings
  (`PxStepTransitionSchema` a move's `transition`, `PxJumpTransitionSchema` a
  `jumpTransition`), `PxTimelineTrackSchema` one `byTimeline` entry. `PxWhenFinishedSchema` is the `whenFinished` enum on the timeline (`hold` · `jumpToStart` ·
  `animateToStart`, default `hold`); `whenStopped` and `whenOutOfView` are enums of the flow's schema, each stating
  its default.
- **The event rule.** `triggerActionFor(triggers, state, event, whenFinished)` — the playback's state (`PxPlaybackState`:
  off · playing · paused · finished · returning — and `scrubbing` and `destroyed`, which answer nothing) picks the lists, in the order of
  [One event, several lists](#one-event-several-lists) (`whenFinished` decides the order while finished), and the answer is a
  `PxTriggerAction`: `flow.start`, `flow.play`, `flow.stop`, `flow.pause` or `flow.resume`.
  `triggerListsEvent` says which listeners to attach at all.
- **The warnings.** `triggerIssues(actions)` returns every problem with the actions as a
  `PxTriggerIssue` — `{ kind, list, event, otherList? }`, its `kind` a `PxTriggerIssueKind`
  (`eventNotAllowed` · `collision` · `resumeExtra` · `resumeMissing`); an empty array is a clean list. The web
  player reports them as PX1110, PX1109 and PX1111 (both resume kinds).
- **Where they live.** The trigger functions (`resolveTriggers` … `triggerIssues`) and their types
  (`PxResolvedTriggers`, `PxTriggerIssue`) come from `@pixodesk/svg-animator-core/engine`; the
  consts `PxTriggerList`, `PxTriggerIssueKind`, `PxPlaybackState` and `PxTriggerAction` from the main entry.
- **The executor.** One `PxPlayExecutor` per player performs every button — its own flat methods `startPlayback()`
  (from the start, in every state), `playPlayback()` (start or carry on), `stopPlayback(behavior?)` per
  `whenStopped`, `pausePlayback()` / `resumePlayback()`, `seek(totalMs)` (the seek rule),
  `leaveView(behavior)` / `returnToView()` (the visibility gate's two edges: it presses the real buttons and undoes
  only what it did), and `onNaturalFinish()`, called when the engine's clock reaches an end — the playback's
  finish (`finished`, `onPlaybackFinish`, then `whenFinished`), or the end of a return leg. It owns the states
  engines cannot report — paused versus off, finished, returning — and tells the playback events
  (`setListeners(PxPlaybackListeners)`: `onPlaybackStart` · `onPlaybackStop` · `onPlaybackPause` · `onPlaybackResume` ·
  `onPlaybackFinish` · `onFlowStepChange`, the playback subset of `PxAnimationPlayerCallbacks`); an engine's own raw end never reaches a page.
  `resolveDeclarativePlayback(args)` (`/engine`) turns a change of the `playback` prop (`PxDeclarativeProps`) into
  the buttons to press — `PxDeclarativeAction`: `startPlayback` · `stopPlayback` · `pausePlayback` · `resumePlayback` — so every
  framework component resolves `playback` the same way (a mount with `"off"` presses nothing; no position pair is
  invalid). `createPlayExecutor(api, config, raf)` builds
  one over any `PxPlayTarget` (the engine primitives it drives) from a `PxPlayExecutorConfig` (the
  playback's geometry, `whenStopped` and `whenFinished` — `executorConfigOf(view)` reads them from the runtime view, a
  `PxApiExtrasConfig`); `ensurePlayExecutor` reuses the one an engine attached. `composeApiExtras(api, cfg, raf)`
  then completes an engine's primitives (a `PxApiExtrasTarget`) with `timeline` — the five buttons, the seeks,
  the state reads and every per-iteration and at-speed read — as `PxApiExtras`, so one engine keeps
  one clock and no rule can drift between engines. `forwardPlaybackControls(target, write)` builds the forwarding
  `timeline` every wrapper hands out — the web player before it is ready, the React / Vue / React Native handles — so
  their tables cannot drift either. `applyDeclarativeAction` presses one of the four on a `PxDeclarativeTarget`
  (`player.timeline`, or a component's forwarder).
- **CSS.** `fillModeOf(whenIdle, whenFinished)` is the `animation-fill-mode` the two
  settings spell — (`static`, `hold`) `forwards`, (`firstFrame`, `hold`) `both`, (`static`, `jumpToStart`)
  `none`, (`firstFrame`, `jumpToStart`) `backwards` — what the CSS export and the WAAPI engine hand to the browser.

## The contract

What the names alone do not settle — each row is a test in the packages:

<!-- px-check off behaviour rules, prose -->
| Rule | What it means |
|---|---|
| `timeline.start()` always plays from the start | in every state — `playing` (it restarts), `paused` (the freeze is dropped), `returning`, `finished` — from code, from a `flow.start` trigger and from the `playback` prop; the delay is waited again. `timeline.play()` is the start that carries on instead: nothing while playing, a resume while paused, a turn-around while the picture goes back |
| `finished` is a state, not a picture | after the last pass ends by playing, `timeline.getState()` reads `finished` under every `whenFinished` — also while `animateToStart` plays the picture back — until the next start, stop or seek |
| `onPlaybackFinish` is for playing to the end | it fires when the last pass ends by playing — never for a stop that goes to the end (`jumpToEnd`, `animateToEnd` report `onPlaybackStop`), never for the end of a return leg, never on a loop without end |
| A stop that reaches the end leaves the playback finished | `whenStopped: 'jumpToEnd'` or `'animateToEnd'` arrives at the end of the current pass: the state is `finished`, then `whenFinished` applies. `onPlaybackStop` fires when the stop is performed: at once, or on arrival for `animateToEnd` and `animateToEndAndBack` |
| The state during a stop's return leg reads `returning` | while a `whenStopped: 'animateToStart'` stop (or the way back of `animateToEndAndBack`) is on its way, `timeline.getState()` reads `returning`: the playback is over, `timeline.isActive()` and `timeline.isPlaying()` are false, the picture still moves; `timeline.play()` turns it around, `timeline.start()` plays from the start. An `animateToEnd` stop in flight is still the playback — `playing` — until it arrives |
| A seek holds the frame unless playing | `timeline.setCurrentTime()`, `timeline.setCurrentProgress()` and `timeline.setTotalTime()` while `playing` keep playing from there; in every other state the playback becomes `paused` at that frame, and `timeline.resume()` plays on from it. A seek reports no callback |
| Progress counts iterations | `timeline.getCurrentProgress()` / `timeline.setCurrentProgress()` and `showAtProgress`: `1.2` is 20 % into the second iteration, in play order; clamped to `0 … iterations`, no upper bound when endless; nothing wraps |
| A negative speed multiplies with `iterationDirection` | `timeline.setSpeed(-1)` plays a `reverse` pass forwards. A file's `playbackSpeed` must be positive — in a file the direction is `iterationDirection` |
| On a scroll timeline only the scroll moves the playhead | `timeline.getState()` reads `scrubbing` on every engine and no playback callback fires. The buttons — `timeline.start()`, `timeline.play()`, `timeline.stop()`, `timeline.pause()`, `timeline.resume()` — `timeline.setSpeed()`, `timeline.setDurationAtSpeed()` and the seeks — `timeline.setCurrentTime()`, `timeline.setCurrentProgress()`, `timeline.setTotalTime()`, the components' `showAtProgress` / `showAtTime` — are ignored with the usage warning `scrollOwnsPlayhead` ([PX1505](../diagnostics.md#the-props-a-component-was-given)); the reads still answer |
| With no control prop the file drives | no `showAsStatic`, `showAt…`, `playback`, `disableActions` or `actions`: the document's own `actions` start it, on every player — a file saved with a `flow.start` entry on `load` plays at once, a file without triggers stays still until code calls `timeline.start()` |
| A player shown with `showAsStatic` never moves | the picture as drawn, whatever the file says: no triggers, no scroll, and `timeline.start()`, `timeline.play()`, `timeline.stop()`, `timeline.pause()`, `timeline.resume()`, every seek, `timeline.setSpeed()` and `timeline.setDurationAtSpeed()` are no-ops with the usage warning `showAsStaticIgnoresCall` ([PX1506](../diagnostics.md#the-props-a-component-was-given)); the reads still answer. It beats every other control prop |
| `playback="off"` on mount does nothing | a component mounted with `playback="off"` presses no button — there is nothing to stop yet; a change from `"on"` to `"off"` stops. A mount with `"on"` starts the playback, with `"paused"` starts it frozen |
| The gate presses the real buttons | scrolled out of view, `whenOutOfView: 'pause'` makes the state `paused` and reports `onPlaybackPause` (`onPlaybackResume` when seen again); `'stop'` makes it `off` and reports `onPlaybackStop` (`onPlaybackStart` when it starts again). It only undoes what it did: a playback the page paused stays paused |

## Following the scroll

Instead of a clock, the **scrolling** can move the playhead: scroll on and the animation goes forward, scroll
back and it goes backward, stop and it stays on that frame. Nothing starts, pauses or finishes it — it is always
on, and where the page is scrolled decides which frame is on screen. Choose *Timeline → Scroll* in the editor's
playback panel, or set it in the file:

```js
"animator": {
  // The playhead follows this animation on its way across the screen: the first frame as it
  // appears at the bottom, the last frame as it is gone at the top. The keyframes up to
  // `outTime` are spread between those two moments.
  "timelines": [ { "type": "scroll", "outTime": 3000 } ]
}
```

A scroll timeline answers three questions, one key each. Every key has a default, so `{ "type": "scroll" }`
alone is a whole timeline:

- **what** the playhead follows — `follows`: this animation, unless it says otherwise;
- **from which moment to which** — `firstFrameWhen` and `lastFrameWhen`: from when it appears to when it is
  gone, unless they say otherwise;
- whether it is **held on screen** meanwhile — `holdOnScreen`.

The clock keys — `jumpTransition`, `playbackSpeed`, `iterationDirection`, `whenFinished` and `frameRate` — have no slot on
a scroll timeline, and no entry of `actions` starts it. In a flow it is a
[stream by itself](#a-timeline-by-itself--moved-by-the-scrolling-or-a-variable), and the flow's settings (`delay`,
`whenStopped`, the gate …) have nothing to say to it.
A scroll timeline can be the only one, or stand beside clock timelines: an entry with a `name`, and the attributes
that follow the scroll ride it through `byTimeline` ([Several timelines](#several-timelines-and-bytimeline)) — in a file
with a flow, it is one more stream: `{ "timeline": "dive" }`. Several may run side by side, each with settings of its own.

<!-- px-check schema PxScrollTimelineSchema -->
| Key | Values | Default | Meaning |
|---|---|---|---|
| `name` | text | — | what steps, actions and `byTimeline` tracks call it — unique in `timelines`; a file's only timeline needs none |
| `type` | `scroll` | — | the scrolling moves the playhead |
| `follows` | `thisDomElement` · `parentDomElement` · `pageDomElement` · `pageScroll` · `containerScroll` | `thisDomElement` | what the playhead follows — [What it follows](#what-it-follows) |
| `selector` | a CSS selector **in the page** | — | the element `pageDomElement` follows, or the scrolling box `containerScroll` follows (without one: the box around the animation) |
| `firstFrameWhen` | a moment word · `{ domElement, screen }` · `{ scrolled }` | `appears` — `{ scrolled: 0 }` with a `…Scroll` word, `fullyIn` when held | when the first frame is shown — [The two moments](#the-two-moments) |
| `lastFrameWhen` | the same, or `{ scrolledBy }` | `gone` — `{ scrolled: 1 }` with a `…Scroll` word, `startsToLeave` when held | when the last frame is shown — or px of scrolling after the first frame: [Every so many px](#every-so-many-px) |
| `holdOnScreen` | `true` · `{ at, forScreens, offset }` | not held | held in place while the page scrolls on, playing meanwhile — instead of `follows` and `selector` — [Held on screen](#held-on-screen) |
| `axis` | `vertical` · `horizontal` | the way the page scrolls | which way the scrolling goes, when it is not the page's own way |
| `smoothing` | ms | none — the playhead keeps up at once | how long the playhead takes to catch up with the scrolling — smoother under momentum scrolling; the player then measures by itself ([Engine](#engine)) |
| `inTime` · `outTime` | ms | `0` · the last keyframe | the keyframes spread between the two moments — the same window as on a clock | <!-- px names=inTime,outTime -->
| `iterations` | a number · `"infinite"` | `1` | how many times it plays between the two moments — finite; `"infinite"` only with `{ scrolledBy }`: a pass every that many px, without end |
| `engine` | `auto` · `native` · `js` | `auto` | who measures the scroll and applies the values — [Engine](#engine) |

**Changed.** A file saved with schema 1.27 or earlier (`"type": "view"`, `source`, `subject`, `range`, `pin`) is converted when
it is read: `{ "type": "view" }` becomes `{ "type": "scroll" }`, a `range` the two moments, `pin` `holdOnScreen`. A distance as
the last frame (`{ scrolledBy }`) came with 1.52.

### What it follows

<!-- px-check values PxScrollFollows pkg=core -->
| `follows` | The playhead follows… | In a file |
|---|---|---|
| `thisDomElement` (default) | the animation itself, on its way across the screen | `{ "type": "scroll" }` |
| `parentDomElement` | the element around it — the nearest one that really moves (sticky and fixed ones are skipped) | `{ "type": "scroll", "follows": "parentDomElement" }` |
| `pageDomElement` | an element of the page, named by `selector`, on its way across the screen | `{ "type": "scroll", "follows": "pageDomElement", "selector": "#chapter-2" }` |
| `pageScroll` | how far the page is scrolled | `{ "type": "scroll", "follows": "pageScroll" }` |
| `containerScroll` | how far the scrolling box around it is scrolled — or the box `selector` names | `{ "type": "scroll", "follows": "containerScroll", "selector": "#panel" }` |

The ending of the word says what is measured: a `…DomElement` word follows where an element is on the screen, a
`…Scroll` word how far something is scrolled. **The screen** is the visible area of whatever scrolls the followed
element — the browser window, or a scrolling box around it.

**It stands still while the page scrolls?** Look for `overflow: hidden` on a box around the animation: to CSS that box is
a scrolling one, which never scrolls. `overflow: clip` cuts the corners the same way and lets the animation follow the page.

`selector` is a CSS selector **in the page**, not in the file. It stays in the file all the same, so the file says
everything and a pre-rendered SVG with no page code can do all of it. A selector that is not valid, or matches
nothing, is reported and the animation itself is followed instead
([the codes page](../diagnostics.md#scroll-driven-playback)). Page code can also hand over the element itself —
[From page code](#from-page-code).

### The two moments

`firstFrameWhen` is when the first frame is shown and `lastFrameWhen` when the last one is; the scrolling moves
the playhead between them. A moment is written one of three ways:

<!-- px-check off the three forms of a moment, prose -->
| `follows` | A moment is | For example |
|---|---|---|
| a `…DomElement` word | one of seven words — they adapt to the element's size | `"lastFrameWhen": "fullyIn"` |
| a `…DomElement` word | or an exact place: a line of the element at a line of the screen | `"firstFrameWhen": { "domElement": "top", "screen": 0.8 }` |
| a `…Scroll` word | a share of all there is to scroll | `"firstFrameWhen": { "scrolled": 0.2 }` |

```text
 scrolling ▶      appears    halfIn    fullyIn       centered      startsToLeave   halfOut     gone
                     │         │          │              │               │            │          │
  below the screen   │      coming in     │        fully on screen       │       going out       │   above the screen
```

**The seven words**, in the order they happen as you scroll on. They adapt to the size: for an element taller
than the screen, `fullyIn` means it fills the screen and `startsToLeave` means it stops filling it — so one file
is right on a phone and on a wide screen. When `axis` is horizontal, read left and right for top and bottom.

<!-- px-check values PxScrollMoment pkg=core -->
| Word | The moment | The element fits the screen | The element is taller than the screen |
|---|---|---|---|
| `appears` | its first pixel comes in | its top at the screen's bottom | the same |
| `halfIn` | half-way in | its center at the screen's bottom | its top at the screen's center |
| `fullyIn` | all of it is in — or it fills the screen | its bottom at the screen's bottom | its top at the screen's top |
| `centered` | it is in the middle of the screen | its center at the screen's center | the same |
| `startsToLeave` | its first pixel goes out — or it stops filling the screen | its top at the screen's top | its bottom at the screen's bottom |
| `halfOut` | half-way out | its center at the screen's top | its bottom at the screen's center |
| `gone` | its last pixel goes out | its bottom at the screen's top | the same |

**An exact place** is for a moment no word names — "when its top is 80 % down the screen". It is literal: it does
not adapt to the size.

<!-- px-check off the exact place and the share scrolled, prose -->
| Key | Values |
|---|---|
| `domElement` | `top` · `center` · `bottom` (`left` · `right` when `axis` is horizontal), or a share 0–1 down the element — the element `follows` names |
| `screen` | the same words, or a share 0–1 down the screen |
| `scrolled` | a share 0–1 of all there is to scroll — with `pageScroll` and `containerScroll` |

The defaults:

<!-- px-check off the default moments, prose -->
| `follows` | First frame | Last frame | In words |
|---|---|---|---|
| a `…DomElement` word | `appears` | `gone` | from the first pixel in to the last pixel out |
| a `…Scroll` word | `{ "scrolled": 0 }` | `{ "scrolled": 1 }` | from not scrolled to scrolled to the end |
| none — `holdOnScreen` | `fullyIn` | `startsToLeave` | the held stretch, from caught to let go — both of the section it is held in |

The player never refuses a moment; `validateDocument` reports what is off, and the player plays on:

- **A moment that does not fit what is followed is ignored** — `{ scrolled }` beside a `…DomElement` word, a word
  or an exact place beside a `…Scroll` word: the default is used.
- **A share is 0–1.** One outside is kept inside. A stretch cannot begin before the element appears: start the
  animation at a later frame with `inTime` instead.
- **The stretch is always taken in scroll order.** Two words in the wrong order (`"firstFrameWhen": "gone",
  "lastFrameWhen": "appears"`) are reported; two exact places that come out reversed on some screen are not an
  error. Either way scrolling on moves the playhead forward, scrolling back moves it back, and nothing jumps.
- **`pageDomElement` needs a `selector`**; a `selector` goes only with `pageDomElement` and `containerScroll`; and
  `holdOnScreen` goes with neither `follows` nor `selector`.

### Every so many px

A stretch between two moments grows and shrinks with the page and the window. For a pass of a set length — a wave of
1300 px down any page — the last frame is a distance after the first:

```json
{ "name": "sway", "type": "scroll", "outTime": 1000, "iterations": "infinite",
  "follows": "pageDomElement", "selector": ".journey-line",
  "firstFrameWhen": { "domElement": "top", "screen": 0.42 },
  "lastFrameWhen":  { "scrolledBy": 1300 } }
```

<!-- px-check off a distance as the last frame, prose -->
| `iterations` | The playhead |
|---|---|
| absent · `1` | one pass over the 1300 px after the first frame; the first frame held before, the last one after |
| a number k | k passes, one per 1300 px; held at both ends |
| `"infinite"` | a pass every 1300 px without end — before the first frame too, so the first frame says only where a pass starts |

- Either kind of `follows`: px after an element's moment, or after a `{ scrolled }` share.
- On the browser's own timeline (`engine: "auto"`): the passes are counted from the page's and the element's sizes, and
  counted again when they change — never per frame.

### Held on screen

`holdOnScreen` keeps the element in place while the page scrolls on, and the animation plays meanwhile — the
"scrollytelling" pattern in one key. It follows its own held stretch, so it takes no `follows` and no
`selector`; its moments default to `fullyIn` → `startsToLeave` **of the section it is held in**. `true` holds it
at the top, inside the page's own tall section; the object says more:

<!-- px-check schema PxHoldOnScreenSchema -->
| `holdOnScreen.` | Values | Default | Meaning |
|---|---|---|---|
| `at` | `top` · `center` · `bottom` | `top` | where on the screen it stays |
| `forScreens` | a number | the page's own tall section | how many screens of scrolling it is held for — the player makes that room |
| `offset` | px | `0` | a distance from `at` |

Moments still narrow it, and then speak of that section: `{ "type": "scroll", "holdOnScreen": true,
"firstFrameWhen": "centered", "lastFrameWhen": "gone" }` plays over the second half of its stay. A progress bar
stuck to the screen while the page scrolls is not a held element: the page's CSS sticks it (`position: sticky`),
and its file says `{ "type": "scroll", "follows": "pageScroll" }`.

### The common cases

```js
// Each line is one entry of `timelines`.

// Across the screen: the first frame as it appears, the last as it is gone (the defaults)
{ "type": "scroll" }

// Draws itself while it comes in — done once all of it is in
{ "type": "scroll", "lastFrameWhen": "fullyIn" }

// Plays out as it goes
{ "type": "scroll", "firstFrameWhen": "startsToLeave" }

// From the middle of the screen until it is half out
{ "type": "scroll", "firstFrameWhen": "centered", "lastFrameWhen": "halfOut" }

// A reading-progress bar: how far the page is scrolled, top to bottom
{ "type": "scroll", "follows": "pageScroll" }

// …over the middle of the page only: from 20 % to 80 % scrolled
{ "type": "scroll", "follows": "pageScroll",
  "firstFrameWhen": { "scrolled": 0.2 }, "lastFrameWhen": { "scrolled": 0.8 } }

// Held in the centre of the screen for three screens of scrolling, playing meanwhile
{ "type": "scroll", "holdOnScreen": { "at": "center", "forScreens": 3 } }

// An element of the page drives it: the chapter, on its way across the screen
{ "type": "scroll", "follows": "pageDomElement", "selector": "#chapter-2" }

// An exact place: the first frame when its top is 80 % down the screen
{ "type": "scroll", "firstFrameWhen": { "domElement": "top", "screen": 0.8 } }

// A horizontal strip, a soft catch-up, a window of the keyframes played twice across the stretch
{ "type": "scroll", "axis": "horizontal", "smoothing": 150,
  "inTime": 1000, "outTime": 3000, "iterations": 2 }
```

### From page code

A scroll-driven file needs nothing from the page: create the player, and the scrolling drives it. What page code
sees on a scroll timeline:

<!-- px-check off page code on a scroll timeline, prose -->
| | |
|---|---|
| `timeline.getState()` | `scrubbing`, on every engine — before the first moment, between the two and after the last, held or not. `timeline.isPlaying()` is false |
| Playback callbacks | none fire: a scroll timeline never starts and never finishes, so `onPlaybackStart` … `onPlaybackFinish` stay silent |
| The buttons | `timeline.start()`, `timeline.play()`, `timeline.stop()`, `timeline.pause()`, `timeline.resume()`, `timeline.setSpeed()`, `timeline.setDurationAtSpeed()` — ignored, with a warning ([PX1505](../diagnostics.md#the-props-a-component-was-given)) |
| The seeks | `timeline.setCurrentTime()`, `timeline.setCurrentProgress()`, `timeline.setTotalTime()`, and the components' `showAtProgress` / `showAtTime` — ignored too (PX1505): the scroll owns the playhead |
| The reads | answer as usual: `timeline.getCurrentProgress()` is where the scroll has put the playhead — at the start before the first moment, at the end after the last |

**To drive a scroll file yourself**, make it a clock timeline — then the seeks work:

```jsx
// React (Vue has the same props): your own scroll maths gives a progress 0–1
<SvgAnimationPlayer document={scrollFile} timelineOptions={{ type: 'time' }} showAtProgress={progress} />
```

**To make a clock file follow the scroll**, name the type in `timelineOptions`; its clock keys are dropped, with
a warning ([How the merge works](#how-the-merge-works)):

```js
createSvgAnimationPlayer({ container, document: ballDoc,
  timelineOptions: { type: 'scroll', holdOnScreen: true } });
```

**An element instead of a selector.** Page code can give `timelineOptions.follows` the element itself — a DOM
element to the web player, a ref to the React and Vue components — in place of the word. It is the same as
`pageDomElement` with a `selector`, and needs no id; a held element follows its own stretch and does not use it:

```js
// Web player
createSvgAnimationPlayer({ container, document: '/chart.json',
  timelineOptions: { type: 'scroll', follows: document.querySelector('#chapter-2') } });
```

```jsx
// React — in Vue, a template ref: :timeline-options="{ type: 'scroll', follows: chapterRef }"
const chapterRef = useRef(null);

<section ref={chapterRef}>…</section>
<SvgAnimationPlayer document={chart} timelineOptions={{ type: 'scroll', follows: chapterRef }} />
```

### What is measured

A `…DomElement` word follows **where the element is in the page's layout**. Scrolling is the usual reason that
changes, not the only one:

<!-- px-check off what moves the playhead, prose -->
| What happens | The playhead |
|---|---|
| The page scrolls | follows |
| The element moves with no scrolling — content above it grows, a new `top` | follows |
| The element moves by a CSS `transform` — a carousel, a parent's `translate` | follows only when the player measures by itself (`engine: 'js'`, `smoothing`, a browser without scroll timelines): it reads the box as drawn. The browser's own timeline does not count a transform |
| Nothing can scroll — the page fits the screen | stays on one frame, by where the element sits |

### Where it works

<!-- px-check off support by player, prose -->
| Player | Follows the scroll |
|---|---|
| The web player, every engine | ✅ |
| React and Vue | ✅ — they play through the web player |
| The editor's *SVG + JS* export (a pre-rendered SVG) | ✅ |
| React Native | ❌ — measure your scroll view and pass the progress with `showAtProgress`, on a clock timeline (`timelineOptions={{ type: 'time' }}` for a scroll file) |

### In a tool of your own

Core exports what the players read a scroll timeline with, so a tool or a player of your own reads it the same way.
`PxScrollTimelineSchema` is the scroll member of `PxTimelineSchema`. A moment is `PxScrollMomentSchema`: one of the
seven words, a `PxScrollPlaceSchema` (`domElement` and `screen`, each a `PxScrollLineSchema` — a named line or a share), or
a `PxScrollScrolledSchema`; the last frame's moment is `PxScrollLastMomentSchema` — those, or a `PxScrollScrolledBySchema`
(`{ scrolledBy }`); `holdOnScreen` as an object is `PxHoldOnScreenSchema`. `PX_SCROLL_MOMENT_ORDER` lists
the seven words in scroll order — how two words in the wrong order are found. `followsElement(follows)` is true for
the `…DomElement` words, false for the `…Scroll` words. `scrollLineShare(line, fallback)` turns a line into a share
from the start edge: `top` / `left` 0, `center` 0.5, `bottom` / `right` 1, a number as it is.

### What it does not do

<!-- px-check off accepted limits, prose -->
| Not possible | Instead |
|---|---|
| A shift in px on a moment — "100 px after it appears" | an exact place on a share of the screen |
| An exact place that adapts to the element's size | the seven words adapt; an exact place is literal |
| Backwards while scrolling on, or there and back in one pass — no `iterationDirection` | scrolling back already plays it backwards |
| A seek from page code | make it a clock timeline |
| A held element that follows something else | stick it with the page's CSS and follow `pageScroll` |
| A stretch that begins before the element appears — a share outside 0–1 | `inTime` starts the animation at a later frame |
| Steps on a scroll timeline | it is a stream by itself, beside the streams that have steps |
| An `axis` across the page's writing direction (vertical lines of text) | `horizontal` on an ordinary page |

## Engine

`timeline.engine` says **how the animated attributes get updated** — the same values on every timeline type:

<!-- px-check values PxTimelineEngineSetting pkg=core -->
| Value | Time-driven timeline | Scroll timeline |
|---|---|---|
| `auto` (default) | the Web Animations API — played by the browser itself, so it stays smooth even while the page is busy — with an **automatic fallback** to the player's frame loop when the document animates something WAAPI cannot express (path morphing, gradient geometry, filters, text on a path, …) | the browser's own `ScrollTimeline` / `ViewTimeline` unless `smoothing` is on — words and shares as its named ranges, an exact place or a distance (`{ scrolledBy }`) in px worked out from the sizes; otherwise the player measures the scroll itself and drives WAAPI (or the frame loop, if WAAPI declines the document) |
| `native` | Web Animations API only | the browser's own `ScrollTimeline` / `ViewTimeline` driving WAAPI; with `smoothing`, or a browser without scroll timelines, the player measures instead — WAAPI stays |
| `js` | a `requestAnimationFrame` loop that writes attributes every frame; honors `frameRate`; universal browser support | the player measures the scroll *and* applies values through its frame loop — identical everywhere |

On a scroll timeline every moment word and every `{ scrolled }` has a browser spelling. An exact place
(`{ domElement, screen }`) and a distance (`{ scrolledBy }`) go to the browser too: the player works the range
out in px from the element's and the screen's sizes — the same arithmetic as its own measuring, a reversed pair taken in
scroll order — and again when the sizes change (never per frame). Only `smoothing` makes the player measure by itself,
and it says so: PX1301 ([the codes page](../diagnostics.md#scroll-driven-playback)).

Leave it on `auto` unless you need a guarantee — for instance `js` for path morphing in
Safari < 18.5. React Native ignores `engine` (playback is always native-driven).

Core exports the helpers the players decide this with, so a player you write yourself gets the
same answer: `resolveTimelineEngine` turns the document's setting into
the engine that will actually run, `isNativeForced` says whether `native` was asked for outright,
and `mayUseNativeScrollTimeline` whether a scroll timeline may be handed to the browser's own
`ScrollTimeline` / `ViewTimeline`.

[← Flows and variables in one example](./flows-and-variables.md) · [Contents](../../README.md#documentation) · Next: [Variables →](./variables.md)
