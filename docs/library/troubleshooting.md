# Troubleshooting & FAQ

[← Minification](./minification.md) · [Contents](../../README.md#documentation) · Next: [Pre-rendered SVG on the web →](https://pixodesk.com/docs/svga/prerendered-svg/on-the-web)


Player-library troubleshooting — find your symptom below; each entry says what to check and
what to change. For pre-rendered SVG issues (a flavor that shows a static frame, `<script>`
stripped on import, the same file inlined twice on one page) see
[Pre-rendered SVG on the web](https://pixodesk.com/docs/svga/prerendered-svg/on-the-web); for what each engine can and
cannot animate per browser, see [Choosing a format](https://pixodesk.com/docs/svga/editor/choosing-a-format). If yours
is not here, go to [Still stuck?](#still-stuck) at the end.

## Nothing plays

**No entry starts it on `load`.** Check the file's `animator.actions` for an entry
`{ "name": "flow.start", "triggers": [{ "event": "load" }] }` (or `"flow.play"`) (or *Start playback on* in the editor). `click`, `hoverIn`
and `hoverOut` wait for the user; an absent or empty list (`[]`) waits for you to call `timeline.start()` — since
schema 1.17 a file that plays by itself says so, an absent block no longer means load. An entry still called
`"timeline.start"`, its name until 1.54, is not read ([the spelling now](#typescript)). Even `load` waits until enough
of the animation is on screen, and pauses while it is scrolled out of view (`whenOutOfView: 'pause'`, the default) — see
[Triggers](./playback-and-triggers.md#triggers--when-it-plays). Remember that every control prop or option
but `actions` switches the document's triggers off — with `showAsStatic`, `disableActions`,
`playback`, `showAtProgress` or `showAtTime` the file's triggers are ignored. Passing `playerRef` does **not**
change the mode.

**`showAsStatic` is set.** It shows the picture as drawn and nothing else: no triggers, no scroll, and every
playback call is ignored with a warning ([PX1506](../diagnostics.md#the-props-a-component-was-given)). It
beats every other control prop, so a `playback` or `actions` beside it does nothing (PX1501).

**`createSvgAnimationPlayersFromPage()` ran before the elements existed.** Call it after the DOM is ready (end of
`<body>`, `DOMContentLoaded`), and call it again after inserting content dynamically — it only
creates players for elements that do not have a player yet.

**`createSvgAnimationPlayer({ document: url })` — the file did not load.** Look in the console: the player logs
`PX1003` when the request failed — a network or CORS error is the usual cause — or `PX1002` when the
file loaded but is not an animation document: the JSON must have `"type": "svg"` at the root (both on
[the codes page](../diagnostics.md#building-a-player)). Calls made before the load finishes are
queued, so `timeline.start()` is not lost.

**Scroll trigger never fires.** There is no scroll event: a `load` entry waits until enough of the element is on screen.
So the element may already be in view at load (then it starts immediately), or the flow's `inViewThreshold` may be higher
than the element can ever reach on a small viewport. Inside an `<iframe>`, visibility is measured relative to the iframe.
A picture that moves WITH the scrolling is a scroll timeline — [Following the scroll](./playback-and-triggers.md#following-the-scroll).

## React

**The animation restarts when the parent re-renders.** The player is recreated only when the
*content* of `document`, `timelineOptions`, `actions` or `cssVariables` changes — `className` and `style` too — or the
control mode does (the comparison is deep — Vue and React Native compare the same way), so a
re-created but identical object is fine.
Restarts usually come from a `document` that really is different each render — for example built
inline with a changing value. Build the document once (module level or `useMemo`).

**Console: `setAttribute: No elements found for selector "#…"` on unmount.** Cosmetic — a
late frame after teardown. Safe to ignore.

**`onDestroy` fires when I pass a different `document`.** Expected: a new
document means a new player; the old one is thrown away and reports it on its way out. The same goes for every change
named just above that builds a new player.

**Next.js: "useRef is not a function" / hooks error.** The component must be used from a client
component — add `'use client'` at the top of the file that renders it.

## TypeScript

Most entries here are a name that changed between versions, newest first. Each table's **Is** column is the spelling of
the version named in that entry — an entry further up may have changed it again, so read upwards from the version your
code was written for.

**`stories`, a flow's own `steps`, `"timeline.start"` in `actions`, or `delay` / `whenStopped` on a timeline is not read;
`playStory`, `playFlows` and the `story` / `flows` props are not there.** Changed in 1.54 (2026-12-28): a timeline says
what moves, a flow says when it plays — it holds **streams**, which play at the same time
([Streams](./playback-and-triggers.md#streams--what-plays-at-the-same-time)).

<!-- px-check off old and new spelling, prose -->
| Was | Is |
|---|---|
| `"flows": [{ "name": "lid", "initialStep": "closed", "steps": [ … ] }]` | `"flows": [{ "name": "lid", "streams": [{ "name": "main", "initialStep": "closed", "steps": [ … ] }] }]` |
| `"stories": [{ "name": "bell", "flows": [ "pointer", "notice" ] }]` | one flow with two streams: `"flows": [{ "name": "bell", "streams": [{ "name": "pointer", "steps": [ … ] }, { "name": "notice", "steps": [ … ] }] }]` — a step's name is unique in the whole flow |
| `"playByDefault": { "story": "bell" }` · `{ "flow": "…" }` · `{ "timeline": "…" }` | `"playByDefault": "bell"` — a flow's name; not written, the first flow with a step, and in a file with no flow its first timeline |
| a timeline's `delay` · `whenIdle` · `whenStopped` · `whenOutOfView` · `inViewThreshold` · `inViewDebounce` | the same keys on the flow, beside its `streams` — `timelineOptions` takes them as before. `whenStopped` is read in a flow of one timeline; any other stops at its first steps, at once |
| the actions `"timeline.start"` · `"timeline.play"` · `"timeline.stop"` · `"timeline.pause"` · `"timeline.resume"`, `"with": { "timeline": "spin" }` | `"flow.start"` · `"flow.play"` · `"flow.stop"` · `"flow.pause"` · `"flow.resume"`, `"with": { "flow": "bell" }` — with none, the flow that plays; a flow starts, stops and pauses as a whole; `timeline.playSegment` is unchanged, and so is `player.timeline.start()` |
| `"flow.next"` … in a file whose second flow plays too | `"with": { "flow": "bell", "stream": "pointer" }` — a flow with several streams needs the `stream` |
| `player.playFlows([ … ])` · `player.playStory(name)` · the `flows` and `story` options and props | `player.playFlow(name)` · the `flow` option and prop — one flow at a time |
| `player.flow` · `player.getFlow(name)`, a `PxFlowControls` | the same two, a `PxFlowHandle`: the moves, the five buttons and `getStream(name)` — a `PxStreamHandle` |
| `"flow.stop"` with its own `"with": { "whenStopped": …, "jumpTransition": … }` | the flow's `whenStopped`, the timeline's `jumpTransition` — one way to stop |
| `onFlowStepChange(flowStep, previous, flow)` | a fourth argument, `stream` |
| `PxStory` · `PxPlayByDefault` | gone; new: `PxStream`, `PxFlowSettings`, `PxFlowHandle`, `PxStreamHandle`, `PxPlaybackButtons` |

In a file stamped 1.53 or older a flow's `steps` become its one stream on read. Everything else in the left column is
dropped, the playback entries of `actions` too — write them as on the right. There is no way back to 1.53.

**`parked` is not read; a second flow no longer plays by itself.** Changed in 1.47 (2026-12-15): what plays when the
page says nothing is ONE thing, the file's `playByDefault`; flows and timelines that play side by side are a **story**
— streams of one flow since 1.54, above ([What plays](./playback-and-triggers.md#what-plays--playbydefault)).

<!-- px-check off old and new spelling, prose -->
| Was | Is |
|---|---|
| every flow not `"parked": true` played, side by side — with no flows, every timeline not parked | ONE thing plays: `"playByDefault": { "story": "…" }` · `{ "flow": "…" }` · `{ "timeline": "…" }`; not written, the first story, else the first flow that has steps, else the first timeline |
| two flows that played at once by default | a story names them, and `playByDefault` chooses it: `"stories": [ { "name": "bell", "flows": [ "pointer", "notice" ] } ]`, `"playByDefault": { "story": "bell" }` |
| `"parked": true` on a flow or a timeline | leave it out — what `playByDefault` does not choose waits for the page |
| (new) | `player.playStory(name)`, the `story` option and prop; the types `PxStory`, `PxPlayByDefault` |

Stamped 1.46 files are converted on read: `parked` is dropped — a file with several flows then plays its first. Converting
down to 1.46 says the choice with `parked`, and is refused when a story plays flows and timelines together.

**An entry's `when.flowSteps` is not read; `PxActionWhen` has no `flowSteps`.** Changed in 1.38 (2026-12-05): an entry
of `actions` is one connector — one arrow from one step — so its `when` names at most one:
[Only at one step](./playback-and-triggers.md#only-at-one-step--whenflowstep).

<!-- px-check off old and new spelling, prose -->
| Was | Is |
|---|---|
| `"when": { "flowSteps": [ { "flow": "lid", "step": "closed" } ] }` | `"when": { "flowStep": { "flow": "lid", "step": "closed" } }` |
| an entry that lists several steps | an entry each — the same `name`, `with` and `triggers`, one `when.flowStep` |
| an element's `"effects": { "show": { "when": { "flowSteps": [ … ] } } }` | unchanged — an element may show in several steps, so its `flowSteps` stays a list |

Stamped 1.37 files are converted on read: an entry that lists several steps becomes one entry per step, in place.
There is no way back to 1.37.

Nothing to change for the two steps after it. **1.39** (2026-12-06) adds a local static value on one timeline — `value`
on a `byTimeline` entry, beside the node's own, shared one
([Several timelines](./playback-and-triggers.md#several-timelines-and-bytimeline)). **1.40** (2026-12-08): a file with
one timeline needs no names to point at it — its plain `keyframes` and every left-out `timeline` are that timeline's,
named or not, and `getTimeline()` and `getTimeline(name)` both find it; `byTimeline` is for files with several.

**`whenLeaving`, a flow's `transition`, a step's `inTransitionSegment` / `outTransitionSegment`, or a transition's
`overlap` / `mix` / `leavingStep` is not read; `goTo(step, { whenLeaving })` does not compile.** Changed in 1.37
(2026-12-02): how one step hands over to the next is said in one place — the `transition` of the action that asks for
the change ([Transitions between steps](./playback-and-triggers.md#transitions-between-steps)); a jump can blend
([A jump that blends](./playback-and-triggers.md#a-jump-that-blends--jumptransition)).

<!-- px-check off old and new spelling, prose -->
| Was | Is |
|---|---|
| `"whenLeaving": "animateToEnd"` (a timeline, a segment, a `flow.goTo` entry) | the connector's `"transition": { "starts": "whenPreviousStepEnds" }` |
| `"whenLeaving": "jump"` | nothing — `"starts": "immediately"` is the default |
| `"whenLeaving": "animateToStart"` | a step that stops its playback (`"whenStopped": "animateToStart"`), or a blend: `"transition": { "duration": 300 }` |
| a flow's `"transition": { … }` | the same object on each connector — every flow action's `with.transition`; none is a cut |
| a step's `inTransitionSegment` · `outTransitionSegment` | an entrance or an exit is a step of its own, with a `flowStep.finished` entry at its end |
| `"transition": { "overlap": 200 }` | `"transition": { "duration": 200 }` — on a `flowStep.finished` entry it starts 200 ms before the end (`starts` defaults to `durationBeforePreviousStepEnds` there) |
| `"mix": "crossfade"` · `"nextOnTop"` · `"previousOnTop"` | `"sameAttribute": "mixed"` · `"nextStepWins"` · `"previousStepWins"` |
| `"leavingStep": "playsOn"` · `"holds"` | `"previousStep": "playing"` · `"frozen"` |
| (new) | `starts` · `nextStep` · `nextStepStartsAt` · `ifInterrupted` |
| (new) | `"jumpTransition": { "duration": 200 }` on a timeline or a segment, and in a `timeline.stop` entry's `with` (`flow.stop` since 1.54) — every jump (`whenStopped` `jumpToStart` / `jumpToEnd`, `whenFinished` `jumpToStart`) blends there |
| `goTo('done', { whenLeaving, transition })` · `PxFlowGoToOptions` | `goTo('done', { transition })` · `PxFlowMoveOptions` |
| `PxWhenLeaving` · `PxTransitionMix` · `PxLeavingStep` · `PxTransitionSegment` | gone · `PxSameAttribute` · `PxTransitionStepState` · gone; new: `PxTransitionStart`, `PxNextStepStart`, `PxIfInterrupted`, `PxJumpTransition` |

Stamped 1.36 files are converted on read only so far as `overlap` → `duration`; the removed keys are reported as unknown
and not read — rewrite them as above. There is no way back to 1.36.

**`"timeline": "default"` names nothing; `getTimeline('default')` answers `undefined`.** Changed in 1.36 (2026-12-01):
no word stands for the timeline with no name.

<!-- px-check off old and new spelling, prose -->
| Was | Is |
|---|---|
| a step's or a `timelineSegments` pointer's `"timeline": "default"` (or `""`) | leave `timeline` out: `{ "name": "intro", "segment": "in" }` — a name means a timeline with that name, and `default` is just a name |
| `player.getTimeline('default')` | `player.getTimeline()` — the timeline with no name; `getTimeline('press')` a named one |
| `"default"` in the `timelines` list or prop | the lists hold names only — the timeline with no name is not listed: `player.getTimeline().start()` |
| an action's `with.timeline` left out | unchanged — every timeline, the whole picture |

Stamped 1.35 files are converted on read: `"timeline": "default"` is dropped from steps and pointers, and from actions
when the file has one timeline — unless a timeline really has that name.

**The root's `flowSteps`, an `id` on a timeline, a flow or a step, `with.flowStep`, the `flowStep` prop or
`player.flow.goTo({ flowStep })` is not there; `PxFlowStepSegment` is not exported.** Changed in 1.35 (2026-11-28):
timeline first, flows on top — a timeline holds its named parts, its **segments**; a flow holds its **steps**, and a step
points at what it plays ([Flows](./playback-and-triggers.md#flows--named-steps-of-the-animation)).

<!-- px-check off old and new spelling, prose -->
| Was | Is |
|---|---|
| the root's `"flowSteps": [{ "id": "hover", "segment": { "timeline": "grow", "inTime": 0, "outTime": 150 } }]` | the range is a segment of its timeline — `"timelines": [{ "name": "grow", "segments": [{ "name": "in", "inTime": 0, "outTime": 150 }] }]` — and the step, inside its flow, points at it: `"flows": [{ "name": "pointer", "steps": [{ "name": "hover", "timeline": "grow", "segment": "in" }] }]` |
| `"id"` on a timeline, a flow or a step | `"name"` — unique among its siblings; `id` is the elements' alone |
| a flow's `"initialFlowStep"` | `"initialStep"` |
| steps in no flow — the flow `default` | every step is in a flow with a `name`, and every flow action names its flow: there is no default flow |
| `"with": { "flowStep": "open" }` · `"with": { "flowStep": "open", "flow": "menu" }` | `"with": { "flow": "menu", "step": "open" }` — `flow` is required; `flow.next` and its kin: `"with": { "flow": "menu" }` |
| `"when": { "flowSteps": ["closed"] }` | a pointer: `{ "flow": "menu", "step": "closed" }` — one of them, `when.flowStep`, since 1.38 |
| `"effects": { "show": { "when": { "flowSteps": ["a"] } } }` | pointers: `"flowSteps": [{ "flow": "f", "step": "a" }]` — or material: `"timelineSegments": [{ "timeline": "t", "segment": "s" }]` |
| `player.flow.goTo({ flowStep: 'open' })` · `.next({ flow: 'menu' })` | `player.getFlow('menu').goTo('open')` · `.next()` — `player.flow` is the first playing flow's handle; `get()` is its current step's name (a list, one id per flow, until then) |
| the `flowStep` prop — `flowStep="open"` | `flowSteps={[{ flow: 'menu', step: 'open' }]}` — one pointer per flow; Vue `:flow-steps` |
| (new) | `player.getTimeline(name)` — a `PxTimelineHandle`, with `playSegment(segment)`; `player.playFlows([…])` (`playFlow(name)` since 1.54) / `player.playTimelines([…])`; the action `timeline.playSegment`; `"parked": true` on a flow or a timeline (until 1.47) |
| `PxFlowStepSegment` · `PxFlowStepSegmentSchema` | `PxTimelineSegment` · `PxTimelineSegmentSchema`; new: `PxFlowStepRef`, `PxTimelineSegmentRef`, `PxPlaySegmentActionArgs`, `PxTimelineHandle`, `PxTimelineAction` |

Stamped 1.34 files are converted on read; there is no way back to 1.34 — it cannot say one segment played by several
steps, or a flow taken out of what plays.

**A step's `timeline` or `timelineOptions` is not read; `PxFlowStepTimelineOptions` is not exported.** Changed in
1.34 (2026-11-26): a step's timeline and its options are one object, its `segment` — and a step may play an
in-transition and an out-transition, and two steps may overlap while they hand over
([Transitions between steps](./playback-and-triggers.md#transitions-between-steps)).

<!-- px-check off old and new spelling, prose -->
| Was | Is |
|---|---|
| `{ "id": "hover", "timeline": "grow", "timelineOptions": { "whenLeaving": "animateToStart" } }` | `{ "id": "hover", "segment": { "timeline": "grow", "whenLeaving": "animateToStart" } }` — the same keys, `timeline` among them |
| a step that names no `timeline` | a `segment` that names none — the default timeline, as before |
| (new) | `"inTransitionSegment": { "inTime": 0, "outTime": 600 }` · `"outTransitionSegment": { … }` — played once on the way in and on the way out |
| (new) | `"with": { "flowStep": "done", "transition": { "overlap": 200 } }` on `flow.goTo`, `flow.next`, `flow.previous`, `flow.nextOrEntry` and `flow.previousOrLast` · `"flows": [{ "id": "menu", "transition": { … } }]` — the default of every change in a flow · `player.flow.goTo({ flowStep: 'done', transition: { overlap: 200 } })` |
| `PxFlowStepTimelineOptions` · `PxFlowStepTimelineOptionsSchema` | `PxFlowStepSegment` · `PxFlowStepSegmentSchema`; new: `PxTransitionSegment`, `PxStepTransition` and their schemas, `PxTransitionMix`, `PxLeavingStep` |

Stamped 1.33 files are converted on read; there is no way back to 1.33 — it cannot say a transition.

**An entry of `actions` with `action`, `event`, `from` or `behavior`, a step's `inTime` or `initial`, a `name`,
`showIn` or `showOneOf` is not read; `player.flow.goTo('open')` does not compile.** Changed in 1.33 (2026-11-24): an
entry of `actions` reads in three parts — what (`name` + `with`), set off by (`triggers`), only when (`when`); a step's
timeline keys sit in its `timelineOptions` (in its `segment` since 1.34); the page's flow calls take the entry's `with`
object.

<!-- px-check off old and new spelling, prose -->
| Was | Is |
|---|---|
| `{ "action": "timeline.start", "event": "load" }` | `{ "name": "timeline.start", "triggers": [{ "event": "load" }] }` — `triggers` is a list, each trigger an object; an entry with two triggers is set off by either |
| a rule's `"timeline"` · `"flowStep"` · `"flow"` | in `with`: `"with": { "timeline": "spin" }` · `{ "flowStep": "open" }` · `{ "flow": "menu" }` |
| a rule's `"element"` · `"selector"` · `"with"` (the event's fields) | on its trigger: `{ "event": "click", "element": "#lens" }` · `{ "event": "keyDown", "with": { "key": "Enter" } }` |
| `"from": "closed"` (one id or a list) | `"when": { "flowStep": { "flow": "f", "step": "closed" } }` — one step (a list until 1.38: an entry from several steps is an entry each); `when.condition` is new |
| a stop's `"behavior": "animateToStart"` · a go-to's `"behavior": "animateToEnd"` | `"with": { "whenStopped": "animateToStart" }` · `"with": { "flowStep": "…", "whenLeaving": "animateToEnd" }` |
| the event `"finished"` | `"flowStep.finished"` |
| a step's `inTime` · `outTime` · `iterations` · `iterationDirection` · `playbackSpeed` · `whenFinished` · `whenLeaving` | the same keys in its `"timelineOptions": { … }` — which also takes `delay` and `whenStopped`; a timeline may say `whenLeaving` too |
| a step's `"initial": true` | its flow's `"initialFlowStep": "‹the step›"` — for the flow `default`, an entry `{ "id": "default", "initialFlowStep": "…" }` in `flows` |
| `"name"` on a timeline, a flow or a step | gone — the `id` is the name |
| `"effects": { "showIn": { "flowSteps": ["a"] } }` | `"effects": { "show": { "when": { "flowSteps": ["a"] } } }` — on a pre-rendered binding too |
| `"effects": { "showOneOf": { "which": 2 } }` | `"effects": { "showOneChild": { "when": { "index": 2 } } }` |
| `player.flow.goTo('open', 'animateToEnd')` · `.next('menu')` | `player.flow.goTo({ flowStep: 'open', whenLeaving: 'animateToEnd' })` · `.next({ flow: 'menu' })` — the same on the React, Vue and React Native handles |
| `PxActionTriggers` · `PxActionTriggerRule` · `PxActionTriggersInput` · `PxActionTriggersSchema` · `PxActionTriggerRuleSchema` | `PxActions` · `PxActionEntry` · `PxActionsInput` · `PxActionsSchema` · `PxActionEntrySchema` |
| `PxShowInEffect` · `PxShowOneOfEffect` · `PxActionObject` · `isFlowActionObject` | `PxShowEffect` · `PxShowOneChildEffect` · gone — a step goes on by a `flowStep.finished` entry |

Stamped 1.32 files are converted on read, one entry per old rule; there is no way back to 1.32 — see
[Triggers](./playback-and-triggers.md#triggers--when-it-plays).

**Next no longer goes round from the last step; Previous does nothing on the first.** Changed in 1.30
(2026-11-23): `flow.next` / `flow.previous` stop at the ends of a flow. For a carousel or a toggle that goes round, use
`flow.nextOrEntry` / `flow.previousOrLast` — `player.flow.nextOrEntry()` from code. A file stamped before 1.30 is
converted on read and keeps going round.

**`actionTriggers` or `disableActionTriggers` is not an option or prop; the `actions` prop rejects an object; a
timeline's `actions` block or a step's `whenFinished` object is not read.** Changed in 1.29 (2026-11-22): one list
says what happens on an event, and a timeline's own keys say what it does by itself.

<!-- px-check off old and new spelling, prose -->
| Was | Is |
|---|---|
| `"animator": { "actionTriggers": [ … ] }` | `"animator": { "actions": [ … ] }` — the same rules |
| a timeline's `"actions": { "timeline.stop": "animateToStart" }` | `"whenStopped": "animateToStart"` on the timeline (on the flow since 1.54) |
| a timeline's `"actions": { "outOfView": "continue" }` | `"whenOutOfView": "continue"` on the timeline (on the flow since 1.54) |
| a step's `"whenFinished": { "action": "flow.next" }` | an entry `{ "name": "flow.nextOrEntry", "with": { "flow": "‹the flow›" }, "triggers": [{ "event": "flowStep.finished" }], "when": { "flowStep": { "flow": "‹the flow›", "step": "‹the step›" } } }` (`flow.next` since 1.30 stops on the last step) — the step's `whenFinished` takes only the picture words |
| the `actionTriggers` prop / option · `disableActionTriggers` | `actions` · `disableActions` |
| the `actions` prop `{ 'timeline.stop': 'animateToEnd' }` | `timelineOptions={{ whenStopped: 'animateToEnd' }}` — merged, like the rest of the timing |
| the `actions` prop `{ outOfView: 'continue' }` | `timelineOptions={{ whenOutOfView: 'continue' }}` |
| `PxActions` · `PxActionsInput` · `PxActionsSchema` (the timeline's block) · `withActionTriggers(doc, rules)` | gone · `PxActionTriggersInput` (the list — `PxActionsInput` again since 1.33) · the timeline schema's two keys · `withActions(doc, entries)`. Since 1.33 `PxActions` and `PxActionsSchema` name the `actions` list |
| `PxControlMode.actionTriggers` | `PxControlMode.actions` |

New in the same step: a rule could say `from` (only while a flow is at those steps) and `behavior` (its own manner of
stopping or leaving) — since 1.33 an entry's `when.flowStep` (`flowSteps` until 1.38) and `with.whenStopped` / `with.whenLeaving`
(both gone now): [Only at one step](./playback-and-triggers.md#only-at-one-step--whenflowstep). Stamped 1.28
files are converted on read.

**`animator.timeline`, `segments` or `states`, the `segment` or `state` prop, `onSegmentChange` / `onStateChange`,
`player.timeline.segment` or `player.state` is not there; `actionTriggers` is not an object.** Changed on 2026-11-20
and 2026-11-22 (schema 1.28, amended): a file can hold several timelines, flows and flow steps.

<!-- px-check off old and new spelling, prose -->
| Was | Is |
|---|---|
| `"timeline": { … }` | `"timelines": [ { … } ]` — the one with no `id` is the default |
| `timeline.segments: [{ "name": "intro", … }]` | `"flowSteps": [{ "id": "intro", … }]` beside `timelines` — the `id` is the handle and the name |
| `"actionTriggers": { "timeline.start": "load" }` | `"actions": [{ "name": "timeline.start", "triggers": [{ "event": "load" }] }]` (1.33; `flow.start` since 1.54) |
| `"timeline.segment.goTo(intro)"` · `"timeline.segment.next"` · `.previous` | `{ "name": "flow.goTo", "with": { "flowStep": "intro" } }` · `{ "name": "flow.nextOrEntry" }` · `flow.previousOrLast` (they went round; `flow.next` since 1.30 stops at the ends) |
| a segment's `"whenFinished": "timeline.segment.next"` | an entry `{ "name": "flow.nextOrEntry", "triggers": [{ "event": "flowStep.finished" }], "when": { "flowSteps": ["‹the step›"] } }` |
| `player.timeline.segment.goTo()` · `.next()` · `.get()` | `player.flow.goTo({ flowStep })` · `.nextOrEntry()` · `.get()` — `get()` is a list, one id per flow |
| the `segment` prop · `onSegmentChange` · Vue `segmentChange` | the `flowStep` prop · `onFlowStepChange` · Vue `flowStepChange` |
| a `"timeline.resume"` key with an empty list | not possible any more: with no `timeline.resume` entry, the resume is derived |
| `"states"` · `"stateMachines"` · a rule's `"state"` / `"stateMachine"` · `state.goTo` (2026-11-20) | `"flowSteps"` · `"flows"` · `with.flowStep` / `with.flow` · `flow.goTo` |
| `player.state` · the `state` prop · `onStateChange` · Vue `stateChange` | `player.flow` · the `flowStep` prop · `onFlowStepChange` · Vue `flowStepChange` |
| two timelines played side by side by themselves | one flow of two steps — give the second a flow of its own (a step `{ "id": "…", "flow": "…", "segment": { "timeline": "…" } }`), or name both in the `timelines` prop (two streams of one flow since 1.54) |

The `actionTriggers` prop and option take the list too. Stamped 1.28 files are converted on read — see
[Flows](./playback-and-triggers.md#flows--named-steps-of-the-animation).

**`playback.playOnce()` / `playback.jumpToStart()` / `playback.jumpToEnd()` is not a function; `src`, `doc`,
`playUsingActionTriggers` or `onFinish` is not an option; `timeline.atEnd` is not read.** Changed in 1.26: the
animation is ONE option, `document` — a URL or the document itself (`createSvgAnimationPlayer({ document: '/ball.json' })`,
`<SvgAnimationPlayer document={animation} />`, Vue `:document`; the pre-rendered `bind` takes it too), and the page
tag is `<div data-px-document="/ball.json">` (was `data-px-animation-src`); `playUsingActionTriggers` is gone
(and the short-lived `playerActionTriggers` of pre-release builds): with no control prop a player plays the file's
own triggers — drop a bare `playUsingActionTriggers`; an object is now `actionTriggers`,
and a mount that relied on "no prop = nothing plays" adds `disableActionTriggers` (your code drives) or
`showAsStatic` (a still). The `actions` prop now REPLACES the file's `actions` block instead of merging over it
(the type `PxActionsOptions` is `PxActionsInput`) — pass every setting you want; `onFinish` is `onPlaybackFinish` (the Vue event `playbackFinish`, the registry event
`playbackFinish`); `timeline.atEnd` is `timeline.whenFinished` and `PxAtEndBehavior` is `PxWhenFinished`. The three
calls are gone: back to the rest pose is `timeline.stop()`, a frame is `timeline.setCurrentProgress(p)` /
`timeline.setCurrentTime(ms)`, one pass is `timelineOptions: { iterations: 1 }` and `timeline.start()`.
`actions["timeline.start"]` is gone with `PxStartPlaybackBehavior`: `timeline.start()` always plays from the start,
and `timeline.play()` — or the `"timeline.play"` trigger list — starts or carries on. `actions.outOfView: 'jumpToStart'`
is `'stop'`. Stamped 1.25 files are converted on read; a start that used the default `continue` gets its hover and
click events moved to `"timeline.play"`.

**`type: 'view'`, `source`, `subject`, `range` or `pin` is not a timeline key; `PxScroll`, `PxScrollKind`,
`PxScrollPhase`, `PxScrollSource` or `PxPinAlign` is not exported.** Changed in 1.28: one scroll timeline in plain
words — `{ type: 'scroll' }` with `follows` (`thisDomElement` · `parentDomElement` · `pageDomElement` + `selector` ·
`pageScroll` · `containerScroll`) for `type` + `source` + `subject`; `firstFrameWhen` / `lastFrameWhen` (a moment
word such as `fullyIn`, an exact place `{ domElement, screen }`, or `{ scrolled }`) for `range`; `holdOnScreen`
(`at`, `forScreens`, `offset`) for `pin`; `axis: 'vertical' | 'horizontal'` for `block` · `inline` · `x` · `y`;
no `frameRate`. The types are `PxScrollFollows`, `PxScrollMoment`, `PxScrollLine`, `PxScrollAxis`, `PxHoldAt`,
`PxScrollMomentWire` and `PxHoldOnScreen`. Stamped 1.27 files are converted on read — see
[Following the scroll](./playback-and-triggers.md#following-the-scroll).

**`player.startPlayback()` / `player.play()` / `player.getCurrentTime()` is not a function.** Since 1.25 everything a page
does to the animation sits on ONE object, `player.timeline` (`PxTimelineControls`) — on the web player and on every
component's `playerRef`: `startPlayback()` → `timeline.start()`, `stopPlayback()` → `timeline.stop()`, `pausePlayback()`
→ `timeline.pause()`, `resumePlayback()` → `timeline.resume()`, `getPlaybackState()` → `timeline.getState()`,
`isPlaybackActive()` → `timeline.isActive()`, `isPlaying()` → `timeline.isPlaying()` (`playOnce()`, `jumpToStart()`
and `jumpToEnd()` are gone since 1.26 — above); the
content-time reads and seeks keep their names under `timeline.` (`timeline.getDuration()`, `timeline.getCurrentTime()`,
`timeline.setTotalTime(ms)` …); the speed is `timeline.getSpeed()` / `timeline.setSpeed(s)`, and the speed-adjusted
reads say so: `getPlaybackDuration()` → `timeline.getDurationAtSpeed()`, `setPlaybackDuration(ms)` →
`timeline.setDurationAtSpeed(ms)`, `getTotalPlaybackDuration()` → `timeline.getTotalDurationAtSpeed()`,
`getCurrentPlaybackTime()` → `timeline.getCurrentTimeAtSpeed()`, `getTotalPlaybackTime()` → `timeline.getTotalTimeAtSpeed()`.
`player.play()` / `player.pause()` are gone — `timeline.play()` starts or carries on (it resumes a pause), and
`timeline.pause()` freezes. The player keeps only `isReady()`, `getRootElement()` and `destroy()`.

**`'startPlayback'` / `'startRun'` / `'start'` is not a key of `actionTriggers`.** Since 1.25 the built-in action names
are dotted — `"timeline.start"`, `"timeline.stop"`, `"timeline.pause"`, `"timeline.resume"` — in `actionTriggers` and in
`actions` (`"actionTriggers": [{ "action": "timeline.start", "event": "load" }]`, `actions={{ 'timeline.stop': 'animateToStart' }}`);
a dot marks a built-in action, so from JavaScript an `actions` key needs quotes (`start` until 1.23, `startRun` in 1.24;
`"flow.start"`, `"flow.stop"` … since 1.54, above).

**`play` / `pause` / `playState` is not a prop; `stop()` / `getPlayState()` is not a function; `onPlay` / `onStop`
never fires; `actions.finish` is dropped; `playRun` / `onRunStart` are gone.** Renamed in 1.24 (the run model) and 1.25
(playback is the noun — `playRun` is `playback`, `onRunStart` is `onPlaybackStart`; `runOnce()` is gone — one pass
is `timelineOptions: { iterations: 1 }` and `timeline.start()`): the three props are ONE lever, `playback="off" | "on" | "paused"` (a change of position presses
one button); the buttons are `timeline.start()` · `timeline.stop()` · `timeline.pause()` · `timeline.resume()`; the
state read is `timeline.getState()` — `off` · `playing` · `paused` · `finished` · `returning` · `destroyed` (`idle` is
`off`) — plus `timeline.isActive()`; the callbacks are `onPlaybackStart` / `onPlaybackResume` (both were `onPlay`),
`onPlaybackPause` (the out-of-view gate's pause reports it too since 1.26), `onPlaybackStop`; the Vue events `playbackStart` ·
`playbackResume` · `playbackPause` · `playbackStop`; the registry events likewise. `actions.finish` is the timeline key
`whenFinished` (`"timelines": [{ "whenFinished": "hold" }]`; `atEnd` until 1.25). Types: `PxPlayState` → `PxPlaybackState`,
`PxStopBehavior` / `PxFinishBehavior` → `PxStopPlaybackBehavior` / `PxWhenFinished` (`PxStartBehavior` is gone),
`PxPlayStateRequest` → `PxPlayback` (1.24 spelt them `PxRunState`, `PxStartRunBehavior`, `PxStopRunBehavior`,
`PxPlayRun`). Stamped files are migrated on read.

**`setPlaySpeed` / `reset` / `onReset` is not there; `playWhile` is not a prop.** Renamed in 1.22 / 1.23:
`timeline.setSpeed(s)` (with `timeline.getSpeed()`), `timeline.getDurationAtSpeed()` / `timeline.setDurationAtSpeed()`, `timeline.getTotalDurationAtSpeed()`,
`timeline.getCurrentTimeAtSpeed()`; `reset()` is gone — `timeline.stop()` goes back to the rest pose (`onReset` is gone; the
state is `timeline.getState() === 'off'`); `onWarn` is `onWarning`; the component props `playWhile` /
`pauseWhile` went back to `play` / `pause` (or one `playState`) — one lever since 1.24 (`playRun`; `playback` since 1.25); `timelineOptions.playSpeed` is
`playbackSpeed`; the action words `reset` / `rewind` are `jumpToStart` / `animateToStart` (`restart` needs no word:
`timeline.start()` always plays from the start), and `stop.completeIteration: true` is `'timeline.stop': 'animateToEnd'`
(`'animateToEndAndBack'` with `rewind`); the types `PxPatch` /
`PxTimelinePatch` / `PxActionsPatch` are `PxRecursivePartial` / `PxTimelineOptions` / `PxActionsOptions` (`PxActionsInput` since 1.26),
and `null` no longer deletes a key — set the value you want. Stamped files are migrated on read.

**`setPlaybackRate` / `jumpToFinished` is not a function.** Renamed in 1.21: `setPlaybackRate` became
the speed (now `timeline.setSpeed(s)`), `jumpToFinished()` is gone (`timeline.setCurrentProgress(p)` shows a frame);
the type `PxDocumentInput` is `PxDocumentJson`. `timeline.getCurrentTime()` / `timeline.setCurrentTime()` mean the
position INSIDE the current iteration — the playback is `timeline.getTotalTime()` / `timeline.getTotalDuration()`;
`timeline.getCurrentProgress()` counts iterations since 1.26 (`1.2` = 20 % into the second).

**Two control props do not compile together.** Expected: `PxControlProps` takes ONE driver family at a
time — `showAsStatic` · `showAtProgress` · `showAtTime` · `playback` · `disableActions` · `actions`.
Pick the one that drives; from JavaScript the highest-priority family wins with a warning (PX1501).

**A JSON import is flagged on `document`.** It shouldn't be: `document` is typed `PxDocumentJson`,
which is exactly the shape a JSON import produces — so first enable `"resolveJsonModule"` in
`tsconfig.json` and update the player packages. Only `PxDocument` (the strict type,
for documents built in code) rejects a JSON import's widened strings.

## React Native

**`View config getter callback for component 'RNSVGLine' must be a function`.** Two copies of
`react-native-svg` (or reanimated / react) in your node_modules — see
[Monorepo setup](./react-native.md#monorepo-setup).

**Nothing renders, no error.** Pass `onError` — a document that fails to compile is reported
there and replaced by `fallback` (nothing by default).

**The app crashes on text along a closed path.** A native `react-native-svg` bug the player
works around on device; if you hit it, keep `startOffset` at 0 on closed paths or use an open
path. Details in [React Native → Feature support](./react-native.md#motion-timing-references).

**Hover does nothing.** `hoverIn` / `hoverOut` have no touch equivalent; use `click`, or drive it yourself
(the `playback` prop, or `playerRef`).

## Playback behavior

**It plays, but I wanted it still.** Since 1.26 a player plays the file the way it was saved, with no prop.
For a still picture pass `showAsStatic`; for a player your code starts, `disableActions` (and
`playerRef`, or the web player's returned api).

**It holds the last frame — I want it to go back to the start.** Set `timeline.whenFinished: "jumpToStart"` —
once finished the animation jumps back to the rest pose (`"animateToStart"` plays back to it instead; the
default `"hold"` keeps the last frame). Only the picture moves: the state reads `finished` either way, until the
next start or stop. The rest pose is the SVG as authored; a
file whose static attributes differ from its first keyframe can show the first frame instead with the flow's
`whenIdle: "firstFrame"`
(see [Once finished](./playback-and-triggers.md#once-finished--whenfinished)).
For one mount only, pass the same thing as an override: `timelineOptions={{ whenFinished: 'jumpToStart' }}`.

**How do I stop after the current pass, not mid-beat?** `whenStopped: 'animateToEnd'` on the flow (or in `timelineOptions`) — a stop
plays on to the end of the pass; there the playback is `finished` and `whenFinished` applies (`hold` rests there).
To play back to the start after that pass, `whenStopped: 'animateToEndAndBack'`.

**A hover or a click restarts the animation.** Since 1.26 `timeline.start()` — and a `flow.start` entry — always plays from the start — also
while the animation is playing, paused or on its way back. To carry on instead (resume a pause, turn a return
around, do nothing while playing), list the event under `"flow.play"` — or call `timeline.play()` — rather
than a start.

**How do I play backwards?** `player.timeline.setSpeed(-1); player.timeline.start();` (on a `reverse` pass the two
multiply, so it plays forwards) — or let a stop play back by itself: `whenStopped: 'animateToStart'`
on the flow, with an entry for the event that stops it (`{ "name": "flow.stop", "triggers": [{ "event": "hoverOut" }] }`); `timeline.stop()` and
`playback="off"` play back the same way (the state reads `returning` on the way).

**How do I play faster or slower?** `timeline.playbackSpeed` in the file (`2` = twice as fast), the same
key in `timelineOptions`, or `timeline.setSpeed(2)` on the handle — `timeline.setDurationAtSpeed(ms)` asks for the same
thing as a length. A speed of `0` is rejected: `timeline.pause()` is how you stop. On a scroll timeline
the scroll owns the playhead, so the playback calls do nothing there (PX1505).

**A scroll-driven file ignores `timeline.start()`, `timeline.setCurrentProgress()` or `showAtProgress`.** Expected:
on a scroll timeline only the scrolling moves the playhead — the buttons and the seeks are ignored with a warning
(PX1505), `timeline.getState()` reads `scrubbing` and no playback callback fires. To drive the file from your own
code, make it a clock timeline: `timelineOptions={{ type: 'time' }}` beside `showAtProgress` — see
[Following the scroll → From page code](./playback-and-triggers.md#from-page-code).

**A scroll-driven animation starts too early or too late.** Its two moments decide where on the screen the
first and the last frame are shown — `firstFrameWhen` / `lastFrameWhen`, from `appears` to `gone` by default.
`"lastFrameWhen": "fullyIn"` finishes once all of it is in; an exact place such as
`"firstFrameWhen": { "domElement": "top", "screen": 0.8 }` starts when its top is 80 % down the screen — see
[The two moments](./playback-and-triggers.md#the-two-moments).

**A trigger event does nothing, or the console warns about the triggers.** Each action names only
the events that make sense for it — `flow.start` and `flow.play` never `hoverOut`, `flow.stop` never `load` or `hoverIn`,
`flow.pause` and `flow.resume` never `load` — and a trigger with any other event is dropped (PX1110). A
`flow.goTo` naming a step the file does not have is ignored (PX1114), and so is an entry whose `with.flow`,
`with.stream` or `with.timeline` names nothing the file has (PX1116). What resumes a
pause is derived unless the file names it (the counterpart of the `flow.pause` event, plus the `flow.start`
events that do not stop it); named `flow.resume` entries are honoured as written, and the player notes
where it differs from that derivation (PX1111); `flow.stop` on the
same event as `flow.pause`, or on its counterpart, collides, and so does `flow.start` on the same event as
`flow.play` (PX1109) — all three on
[the codes page](../diagnostics.md#what-the-document-says). See
[Which events each action may name](./playback-and-triggers.md#which-events-each-action-may-name).

**A flow action — or a `goTo()` call — does nothing.** Check six things:

- **The names.** A move names its flow — `"with": { "flow": "menu" }`: there is no default flow (1.35) — and the step
  must be one of that flow's ([PX1114](../diagnostics.md#what-the-document-says)).
- **The stream.** In a flow with several streams, `next`, `previous`, `nextOrEntry` and `previousOrLast` move nothing
  until you say which stream — `"with": { "flow": "menu", "stream": "main" }`, or `getFlow('menu').getStream('main').next()`
  ([PX1511](../diagnostics.md#the-props-a-component-was-given); in a file, `streamNotNamed`). A `goTo` needs none: a step's name is unique in the flow.
- **The flow plays.** A flow's handle steers the flow that **plays** — on another one, or on one the `flow` prop
  replaced, it does nothing and warns ([PX1508](../diagnostics.md#the-props-a-component-was-given));
  `player.playFlow('menu')` plays it. A flow that a step plays (1.56) can be moved while that step is on; it is started,
  stopped and paused by the flow the step is in.
- **Entry.** A stream that waits at its Entry (1.55) is moved by its ways out only — an entry with no `when.flowStep`, "at any
  step", is not heard there ([Leaving Entry](./playback-and-triggers.md#leaving-entry--whenentry)).
- **The end.** `flow.next` on the last step does nothing since 1.30 — `flow.nextOrEntry` goes round.
- **The `flowSteps` prop.** While it holds a stream's step, the file's entries for that stream rest.

**With several timelines, some keyframes do not play.** With several timelines every one has a `name`, and an
attribute says which one moves it: `"byTimeline": [{ "timeline": "grow", "keyframes": [ … ] }]`. Plain `keyframes`
belong to the timeline with no name — in a file whose timelines all have a name they are nobody's and do not play
([PX1116](../diagnostics.md#what-the-document-says), `keyframesWithoutDefault`). A file with **one** timeline keeps
plain `keyframes`, named or not — [Several timelines](./playback-and-triggers.md#several-timelines-and-bytimeline).

**A second flow or timeline never plays.** A file plays ONE flow when the page says nothing — the one its
`playByDefault` names; not written, the first flow that has steps. To play two things at the same time, make them two
**streams** of that flow (1.54):
`"flows": [ { "name": "bell", "streams": [ { "name": "pointer", "steps": [ … ] }, { "name": "notice", "steps": [ … ] } ] } ]`.
A file with no flow plays its first timeline. Once a file has a flow, a timeline no step plays is material, and plays when
the page asks — `player.getTimeline('sparkle').start()`, `.playSegment('loop')`, or the `timelines` list
([What plays](./playback-and-triggers.md#what-plays--playbydefault)). React Native plays the first stream only.

**A scroll timeline beside other animations does not follow the scroll.** In a file with a flow it has to be one of the
streams of the flow that plays: `"streams": [ { "name": "fish", "steps": [ … ] }, { "timeline": "dive" } ]` (1.58). As a step
among others it follows the scroll only while it is that step's turn, and nothing ends that turn ([PX1116](../diagnostics.md#what-the-document-says),
`stepOnDrivenTimeline`) — [A timeline by itself](./playback-and-triggers.md#a-timeline-by-itself--moved-by-the-scrolling-or-a-variable).

**An element with `show` never appears — or a `showOneChild` group is empty.** `show` shows an element only while one
of its pointers holds: a flow at that step (`{ "flow": "deck", "step": "intro" }` — both names), or that segment or
timeline playing. A flow that does not play is at no step, and a step the file lacks is never current
([PX1114](../diagnostics.md#what-the-document-says)). `showOneChild` shows the child at `when.position`, counted from
the top (`1` the last in `children`) — a position past either end shows the top or the bottom one ([`show`](../format/README.md#show),
[`showOneChild`](../format/README.md#showonechild)).

**A step changes with a cut — I wanted a blend.** How one step hands over to the next is said where the change is
asked for: the flow action's `"with": { …, "transition": { "duration": 300 } }`, or the page call's
`goTo('open', { transition: { duration: 300 } })`. There is no default on the flow or on a step (1.37), and the
`flowSteps` prop always cuts. React Native changes steps at once
([Transitions between steps](./playback-and-triggers.md#transitions-between-steps)).

**Jumping to a time while playing.** `timeline.setCurrentTime(ms)` works while playing (the animation
continues from the new point); in every other state — off, paused, finished — the playback becomes `paused`
at that frame, and `timeline.resume()` (or `timeline.play()`) carries on from it. A seek reports no callback. It
seeks inside the current iteration, `0..getDuration()`; `timeline.setTotalTime(ms)` seeks on the whole playback,
`timeline.setCurrentProgress(p)` by iterations (`1.2` = 20 % into the second) — see
[Moving the playhead](./playback-and-triggers.md#moving-the-playhead).

**My slider wraps on every iteration.** `timeline.getCurrentTime()` is the frame inside the current iteration
(since 1.21, on every player) — the slider every animation player shows for a loop; a 0–1 bar for every pass is
`getCurrentTime() / getDuration()`. `timeline.getCurrentProgress()` does not wrap: since 1.26 it counts iterations.
For a slider across a finite playback use `timeline.getTotalTime()` with `timeline.getTotalDuration()` as the maximum
(`null` when `iterations` is `'infinite'`).

**`onPlaybackFinish` never fires.** It fires when the last pass ends by playing — never on a loop without end,
never for a stop that goes to the end (`whenStopped: 'animateToEnd'` reports `onPlaybackStop`, though the
state then reads `finished` too), and never on a scroll timeline, which never starts or finishes.

**`onPlaybackPause` fires, but nobody paused it.** The out-of-view gate pauses for real since 1.26: scrolled out
of view (or in a hidden tab) the playback reads `paused` and reports `onPlaybackPause`, then `onPlaybackResume` when
it is seen again. `whenOutOfView: 'continue'` keeps it playing; `'stop'` stops it at once
(`onPlaybackStop`) and starts it again when seen.

**Frame rate.** `timeline.frameRate` applies only to the player's own frame loop (`engine: 'js'`,
or `'auto'` after falling back to it); WAAPI runs at the display rate.
React Native always runs at the display rate. A scroll timeline has no `frameRate`: it draws a frame when the
scroll moves.

**A property does not animate under `timeline.engine: 'native'`.** WAAPI cannot drive it (the
console says which); leave `engine` on `auto` so the document switches to the player's frame loop.

**The animation loads but nothing moves, and only in the production build.** Your bundler may be
property-mangling third-party code, which renames the keys the player reads out of the document.
See [Minification & property mangling](./minification.md); `validateDocument(doc)` will report the
unrecognized keys.

## Still stuck?

- [Repository issues](https://github.com/pixodesk/pixodesk-svg-animator/issues) — include the
  JSON (or the SVG), the package version and the browser / platform.
- The [runnable examples](../../examples/docs-examples/) show every documented case working end to end — one page per case, each tested on every build.


[← Minification](./minification.md) · [Contents](../../README.md#documentation) · Next: [Pre-rendered SVG on the web →](https://pixodesk.com/docs/svga/prerendered-svg/on-the-web)
