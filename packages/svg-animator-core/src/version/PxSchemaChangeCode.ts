/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// WHY THE FORMAT MOVED, AS A NUMBER — one code per step of `PX_WIRE_STEPS`.
//
// The words are not shipped: each code's description is the comment on its member, compiled into
// docs/schema-changes.md by `node scripts/gen-schema-changes-md.mjs` (`pnpm build` runs it). A build
// carries the bare integer, printed `PXS7` with a link to the page (`schemaChangeRef`).
//
// A SEPARATE registry from `PxDiagnosticCode`: a diagnostic is something a player reports (`PX1204`),
// a schema change is a step of the file format (`PXS7`). Never mix the two.
//
// RULES FOR EDITING THIS FILE
//   - A NUMBER IS FOREVER: never renumber, never reuse. A new step takes the next number — the codes
//     only go forward, in the order of the step table (a guard in PxWireVersion.test.ts checks it).
//   - The description may be reworded or extended at any time; the number stays.
//   - Every member is used by exactly one step; the generator fails on a member without a description.
//   - Plain `enum` for the same reason as `PxDiagnosticCode`: bundles inline the numbers and drop the object.

/**
 * Why the file format moved at each step of {@link PX_WIRE_STEPS} — a permanent number.
 *
 * The words are not in the build: each code's description lives in the comment on its member and is
 * compiled into `docs/schema-changes.md`; {@link schemaChangeRef} prints the code with a link there.
 * @public @advanced
 */
export enum PxSchemaChangeCode {

    /**
     * The trigger block became two axes: `start` says what STARTS an animation, `offScreen` +
     * `visibilityThreshold` + `visibilityDebounce` say whether it may RUN. `scrollIntoView` is no longer a start
     * value — it is what `start: 'load'` behind the default gate already means — and `outAction` split into
     * `offScreen` (scroll) and `mouseOut` (hover), because one field meant three things.
     */
    triggerTwoAxes = 1,

    /**
     * The timeline's one length became a content WINDOW (first-use review §4): `duration` is renamed `outTime`,
     * and `inTime` (window start, default 0) and `playDuration` (the window remapped to wall ms) join it.
     * `duration` read as the CSS word for speed, which it never was.
     */
    timelineContentWindow = 2,

    /**
     * What is shown after the end was decided in two places (first-use review §13): `trigger.finish` moves OUT of
     * the trigger — the only trigger key about neither starting nor running — and next to `fillMode` as
     * `timeline.finish`, because the two answer the same question and must document how they combine.
     */
    finishLeavesTrigger = 3,

    /**
     * `animator.debugGlobalName` is removed: it let a FILE write any `window` property of the page playing it
     * (`fetch`, `location`, …). Reaching a live animator from the console is the page registry's job —
     * `getAllSvgAnimationPlayers()`.
     */
    debugGlobalNameRemoved = 4,

    /**
     * An `animate` entry may be COMPILED — `{ kind, keyframes }` with explicit values typed by `kind`, no `loop`,
     * no named easing — the low layer the player lowers a document to before playing it.
     * Authored entries are unchanged.
     */
    compiledAnimations = 5,

    /**
     * Trigger words name the event each key is about (first-use review §21): `start: 'mouseOver'` becomes
     * `'hover'` and `'none'` becomes `'manual'`; `mouseOut` becomes `hoverEnd`; the visibility gate is one "view"
     * family — `visibilityThreshold` / `visibilityDebounce` (its opening edge) become `inViewThreshold` /
     * `inViewDebounce`, and `offScreen` (its closing edge) becomes `outOfView`.
     */
    triggerEventWords = 6,

    /**
     * Every value the format defines is camelCase (first-use review §25): `timeline.direction:
     * 'alternate-reverse'` becomes `'alternateReverse'`, and the scroll range phases `'entry-crossing'` /
     * `'exit-crossing'` become `'entryCrossing'` / `'exitCrossing'`. The players spell them the CSS way only where
     * they hand them to the browser.
     */
    camelCaseValues = 7,

    /**
     * The trigger says only WHEN: `start` / `hoverEnd` become the event lists
     * `playStart` / `playStop` / `pauseStart` / `pauseStop`; HOW is the timeline's own — `fillMode` + `finish`
     * become `playFinishAction` (+ `showFirstFrameBeforePlayStart`), `direction` becomes `iterationDirection`, the
     * gate keys move up (`outOfView` → `outOfViewAction`), and `playStartAction` / `playStopAction` /
     * `completeIterationOnPlayStop` are new.
     */
    triggerEventLists = 8,

    /**
     * Triggers and actions: `trigger` becomes `triggers` with the
     * lists `start` / `stop` / `pause` / `resume` (+ the new `togglePlay`; each list names only the events it can
     * use, and `resume` is derived for the built-in events); the play keys become one `actions` block — `start` /
     * `stop` / `finish` / `suspend`, each `{ transition }` (`resume` → `continue`, `jumpToEnd` → `jumpToFinished`,
     * `outOfViewAction` → `suspend`, `completeIterationOnPlayStop` → `stop.completeIteration`) — and
     * `showFirstFrameBeforePlayStart: true` becomes `beforeStart: 'firstFrame'`.
     */
    triggersAndActions = 9,

    /**
     * The names say the link: `timeline.triggers` becomes
     * `actionTriggers` — a key names the action it fires, the same key in `actions` says how that action looks —
     * and an action's `transition` becomes `do`, written as the word itself when it is the only setting (`stop:
     * 'rewind'`).
     */
    actionTriggersName = 10,

    /**
     * `actionTriggers.togglePlay` is gone: it only
     * ever meant `click` under both `start` and `stop`, and read as a play/pause toggle to everyone — the two
     * lists say it as it is.
     */
    togglePlayRemoved = 11,

    /**
     * `actions.suspend` becomes `actions.outOfView`:
     * the key names the condition — none of it on screen — in the words `inViewThreshold` / `inViewDebounce`
     * already use; `suspend` made readers ask "suspended by what?".
     */
    outOfViewAction = 12,

    /**
     * An action's `do` becomes `behavior`: "stop
     * behavior: rewind" says what kind of thing the value is, `do` did not. The word form (`stop: 'rewind'`) is
     * unchanged.
     */
    actionBehavior = 13,

    /**
     * `timeline.beforeStart` becomes `timeline.showWhenStopped`:
     * the key governs the whole STOPPED state — after
     * a reset or a rewind too, not only before the first start — and takes the `show…` verb of the components'
     * `showAtProgress` / `showAtTime`. The values `static` / `firstFrame` are unchanged.
     */
    showWhenStopped = 14,

    /**
     * `timeline.playDuration` (wall ms of one pass) becomes `timeline.playSpeed` (a factor, 1 = content ms pass as
     * real ms): every player spells speed as a factor, a
     * factor needs no knowledge of the content's length, and with it no key on the API is wall time. `playSpeed =
     * (outTime − inTime) / playDuration`; a file without `outTime` gets it written (the derived max keyframe time)
     * so the conversion is exact.
     */
    playSpeed = 15,

    /**
     * An absent `actionTriggers` block no longer means `start: 'load'` — absent and `{}` are the same, nothing
     * starts it: a default nobody wrote is a guess, and
     * two spellings with two meanings trapped merge patches and hand edits. A time timeline without the block gets
     * `{ start: 'load' }` written, so every file keeps playing as it did.
     */
    noImplicitAutoplay = 16,

    /**
     * `actions.start: 'jumpToFinished'` becomes `'jumpToEnd'`:
     * its siblings name positions and motion (`restart`, `rewind`, `reset`), while `finished` is a state.
     */
    jumpToEnd = 17,

    /**
     * `timeline.showWhenStopped` becomes `timeline.whenIdle`:
     * `idle` is WAAPI's word for the state it governs and carries no VCR reading — "stopped" read as
     * played-then-stopped. The values `static` / `firstFrame` are unchanged.
     */
    whenIdle = 18,

    /**
     * `effects.clone.without` becomes `effects.clone.omit`:
     * TypeScript's `Omit<T, K>` and lodash's `_.omit` mean exactly this, a copy without these keys. The value
     * `translate` is unchanged.
     */
    cloneOmit = 19,

    /**
     * `effects.clone.retime` spells its window like the timeline does:
     * `timeCrop: [a, b]` becomes `inTime: a, outTime: b`
     * (Lottie's own `ip` / `op`; tuples are for vectors and points, a window is two named points everywhere else),
     * and `start` becomes `offset` (`start` is a trigger list and an action elsewhere). `stretch` is unchanged.
     */
    cloneRetimeWindow = 20,

    /**
     * `timeline.playSpeed` becomes `timeline.playbackSpeed`:
     * "playback speed" is how media players say it, and the handle's family reads the same
     * (`getPlaybackSpeed()`, `getPlaybackDuration()`, `getCurrentPlaybackTime()`). The value is unchanged.
     */
    playbackSpeed = 21,

    /**
     * The action words name WHERE a move goes and HOW:
     * `reset` → `jumpToStart`, `rewind` → `animateToStart`, `actions.start: 'restart'` → `'jumpToStart'`;
     * `actions.stop` gains `jumpToEnd` / `animateToEnd`, and arriving at the end runs `finish` — so
     * `stop.completeIteration: true` becomes `stop: 'animateToEnd'` (an endless timeline takes the old stop word
     * as its `finish`, which only a stop could reach; a finite one keeps its `finish`).
     */
    moveWords = 22,

    /**
     * The run model: the four buttons of the player box name the
     * trigger lists and the actions — `start` → `startRun`, `stop` → `stopRun`, `pause` → `pauseRun`, `resume` →
     * `resumeRun` (the handle's methods and the `playRun` prop's edges say the same) — and `actions.finish` moves
     * beside `whenIdle` as `timeline.atEnd`: the clock's rule, not a button's. Every value is unchanged.
     */
    runModel = 23,

    /**
     * Playback is the noun, and a built-in action is named `<state variable>.<verb>`:
     * "start / stop /
     * pause / resume playback" are the phrases of every media player, where "run" read as a verb — `startRun` →
     * `playback.start`, `stopRun` → `playback.stop`, `pauseRun` → `playback.pause`, `resumeRun` →
     * `playback.resume`, in the trigger lists and the action slots (the handle says `player.playback.start()`).
     * The dot reserves the built-in names against custom ones. Every value is unchanged.
     */
    playbackNoun = 24,

    /**
     * State words and move words: `playback.start` always
     * plays from the start, so `actions["playback.start"]` leaves the file — its default `continue` becomes the
     * new `playback.play` list for the events where the two differ (hover, click; `load` stays a start), and
     * `jumpToStart` / `jumpToEnd` become plain starts. `timeline.atEnd` → `timeline.whenFinished` (the playback
     * stays finished whatever it then shows), `actions.outOfView: jumpToStart` → `stop`, and the stop gains
     * `animateToEndAndBack`.
     */
    stateAndMoveWords = 25,

    /**
     * Variables (docs/library/variables.md): `definitions.variables` declares named, typed values with a default,
     * `definitions.variableVariants` names sets of defaults, and a static value anywhere may be written
     * `"var(name)"` or `"calc(…)"` instead of the value. Nothing older has any of it, so there is nothing to
     * convert up.
     */
    variables = 26,

    /**
     * One scroll timeline in plain words (docs/library/playback-and-triggers.md, "Following the scroll"): `type:
     * "view"` and `"scroll"` become `type: "scroll"` with `follows` (`thisElement`, `parentElement`, `pageElement`
     * + `selector`, `pageScroll`, `containerScroll`) in place of `source` and `subject`; `range` becomes
     * `firstFrameWhen` / `lastFrameWhen` — one of seven words (`appears` … `gone`, the old range names at 0, 50
     * and 100 %), an exact place `{ element, screen }`, or `{ scrolled }`; `pin` becomes `holdOnScreen` (`at`,
     * `forScreens`, `offset`), which follows its own held stretch; `axis` says `vertical` / `horizontal`;
     * `frameRate` leaves the scroll timeline. Amended before release (2026-11-15, the segments design): the page's
     * elements are DOM elements — `thisDomElement`, `parentDomElement`, `pageDomElement`, an exact place `{
     * domElement, screen }` — so that `element` can mean one of the file's own: a binding's `target` becomes
     * `element`, an effect's `source` (`maskedBy`, `clone`) becomes `sourceElement`. The timeline is the thing
     * that plays: `playback.start` … `playback.resume` become `timeline.start` … `timeline.resume` (the trigger
     * lists and the action slots), and `actionTriggers` moves out of `timeline` to the root of `animator`. New in
     * the same step: `timeline.segments` (a list of named parts of the timeline, played one at a time;
     * `timeline.segment.next` / `.previous` / `.goTo(‹name›)` in `actionTriggers` and a segment's `whenFinished`),
     * and an event can be an object `{ event, element | selector, with }` — `pointerDown`, `pointerUp`, `keyDown`,
     * `keyUp` among the events. Amended again before release (2026-11-20, the timelines-and-states design):
     * `timeline` becomes `timelines`, a list whose first entry is the default; the segments leave their timeline
     * as `states` (a segment's `name` is a state's `id`), beside `stateMachines`; `actionTriggers` becomes a list
     * of rules `{ action, event, … }` — a `timeline.segment.goTo(‹name›)` key a rule `{ "action": "state.goTo",
     * "state": "‹name›" }`, `timeline.segment.next` / `.previous` the actions `state.next` / `state.previous`, in
     * a `whenFinished` too, as an object; an animated value may say what it does on the other timelines
     * (`byTimeline`). Amended a third time before release (2026-11-22, the flows): `states` become `flowSteps` and
     * `stateMachines` become `flows`; a step's and a rule's `stateMachine` becomes `flow`, a rule's and a
     * `whenFinished`'s `state` becomes `flowStep`, and the actions `state.goTo` / `state.next` / `state.previous`
     * become `flow.goTo` / `flow.next` / `flow.previous`. The default timeline is the one with no id, wherever it
     * stands, and keyframes that name no timeline are its; a timeline no step names is a step of the flow `default`;
     * a `byTimeline` entry holds keyframes only.
     */
    scrollAndTimelines = 27,

    /**
     * One list says what happens on an event, a timeline's own keys say what it does by itself (2026-11-22,
     * docs/library/playback-and-triggers.md): `animator.actionTriggers` becomes
     * `animator.actions`; a timeline's `actions` block goes — `actions["timeline.stop"]` becomes `whenStopped`,
     * `actions.outOfView` becomes `whenOutOfView`; a step's `whenFinished` that goes on (`flow.goTo`, `flow.next`,
     * `flow.previous`) becomes an entry `{ "event": "finished", "from": "‹step›", … }` of the list. An entry may say
     * `from` (only while a flow is at those steps) and `behavior` (a stop's manner, a go-to's way of leaving).
     */
    actionsList = 28,

    /**
     * Next and previous stop at the ends of a flow (2026-11-23, docs/library/playback-and-triggers.md):
     * `flow.next` on the last step and `flow.previous` on the first do nothing; the new `flow.nextOrWrap` and
     * `flow.previousOrWrap` go round to the first or the last step, as `flow.next` and `flow.previous` did. A file
     * from before keeps its meaning: its `flow.next` becomes `flow.nextOrWrap`, its `flow.previous`
     * `flow.previousOrWrap`.
     */
    flowEnds = 29,

    /**
     * An element can be shown only in some flow steps (2026-11-23, docs/library/playback-and-triggers.md):
     * `"effects": { "showIn": { "flowSteps": ["swimming", "resting"] } }` — shown while one of them is current, hidden
     * otherwise, at once. A pre-rendered SVG carries the same object on the element's binding.
     */
    showIn = 30,

    /**
     * A group can show one of its children (2026-11-24, docs/format/README.md): `"effects": { "showOneOf": { "which": 1 } }`
     * shows the second child and hides the others, at once; `which` may be a variable (`var(mood)`) or a formula. The same
     * release writes a variable as `var(name)` (it was `variable(name)`; an older file reads it as text).
     */
    showOneOf = 31,

    /**
     * Fewer words and structures for actions, flows and steps (2026-11-24, docs/library/playback-and-triggers.md). An
     * entry of `actions` reads in three parts — `{ "name": "flow.goTo", "with": { "flowStep": "save" }, "triggers": [ {
     * "event": "click" } ], "when": { "flowSteps": ["idle"] } }`: its `action` is `name`; what it acts on and how
     * (`timeline`, `flow`, `flowStep`, `behavior`) is its arguments' object `with` — `behavior` becomes `whenStopped` or
     * `whenLeaving`; its event (`event`, `element`, `selector`, `with`) is one object of the list `triggers`; `from` is
     * `when.flowSteps`, always a list; `when.condition` is new. The event `finished` is `flowStep.finished`. A step's
     * timeline keys (`inTime`, `outTime`, `iterations`, `iterationDirection`, `playbackSpeed`, `whenFinished`,
     * `whenLeaving`) move into its `timelineOptions`, which also takes `delay` and `whenStopped`; a timeline has
     * `whenLeaving` too. Where a flow starts is its `initialFlowStep` (a step's `initial: true` until then). Timelines,
     * flows and steps have no `name` — the id is the name. `effects.showIn: { flowSteps }` is `effects.show: { when: {
     * flowSteps } }`, `effects.showOneOf: { which }` is `effects.showOneChild: { when: { index } }` — on a pre-rendered
     * binding too. A formula (`calc(…)`) may compare, join conditions with `and` · `or` · `not` and pick one of two
     * values (`a ? b : c`).
     */
    actionsAndFlowsShape = 32,

    /**
     * Transitions between flow steps (2026-11-26, docs/library/playback-and-triggers.md). A step's `timeline` and
     * `timelineOptions` become one object, its `segment` — `{ "id": "card", "segment": { "timeline": "card", "inTime":
     * 600, "outTime": 2600 } }`. A step may also have an `inTransitionSegment`, played once each time it is entered, and
     * an `outTransitionSegment`, played once each time it is left (`timeline`, `inTime`, `outTime`, `playbackSpeed`,
     * `iterationDirection`). How two steps hand over is the arrow's: `with.transition` of `flow.goTo`, `flow.next`,
     * `flow.previous` and the `…OrWrap` actions — `{ "overlap": 200, "mix": "crossfade", "leavingStep": "playsOn",
     * "easing": [0.42, 0, 0.58, 1] }` — and a flow's `transition` is the default of every change in it.
     */
    flowStepTransitions = 33,

    /**
     * Timeline first, flows on top (2026-11-28, docs/library/playback-and-triggers.md). A timeline holds its named parts
     * — `"segments": [ { "name": "loop", "inTime": 1000, "outTime": 2000, "iterations": "infinite" } ]`, each its
     * timeline's settings with some changed — and a flow holds its steps; a step points at its material: `{ "name":
     * "hover", "timeline": "pointer", "segment": "loop", "inTransitionSegment": "in", "outTransitionSegment": "out" }`
     * (both transitions on the step's own timeline). The root's `flowSteps` is gone; a flow's `initialFlowStep` is
     * `initialStep`. Timelines, flows and steps are called by `name` (was `id`); a step's name is unique in its flow, a
     * segment's in its timeline, so a pointer from outside says both — `{ "flow": "pointer", "step": "hover" }` in a
     * go-to's `with`, in `when.flowSteps`, in `effects.show`, which may also point at material (`"timelineSegments": [ {
     * "timeline": "pointer", "segment": "loop" } ]`). Every flow action names its flow — there is no default flow. What
     * plays when the page says nothing: the flows not `parked` — with no flows, the timelines not `parked`. A new
     * action, `timeline.playSegment` (`{ "timeline", "segment" }`), plays one segment as a play request. A 1.34 file
     * converts on read: each step's range becomes a segment named after it (an equal range shares one; a part of a
     * scroll timeline is named, not written — it was not read before either), steps with no flow go to the flow
     * `default`, a timeline no step played becomes a step of `default` under its name (it played as one before), and a
     * step name nothing has stays a pointer into `default`, so the checks report it.
     */
    timelineFirstFlows = 34,
    /**
     * 1.35 → 1.36 (2026-12-01): no word stands for the timeline with no name. A step and a `timelineSegments` pointer
     * that leave their `timeline` out mean it (`{ "name": "intro", "segment": "in" }`); a name means that timeline — a
     * timeline called `default` is just a timeline with that name. An action's `timeline` is unchanged: left out, every
     * timeline. Page code: `player.getTimeline()` is the timeline with no name, `getTimeline('press')` a named one; the
     * `timelines` list holds names. A 1.35 file converts on read: `"timeline": "default"` (and `""`) is dropped from
     * steps and pointers, and from actions when the file has one timeline — unless a timeline really has that name.
     */
    timelineLeftOut = 35,
    /**
     * 1.36 → 1.37 (2026-12-02): how one flow step hands over to the next is said in ONE place — the `transition` of
     * the action that asks for the change (`flow.goTo`, `flow.next` / `previous` / `nextOrWrap` / `previousOrWrap`, a
     * page call's `transition` option): `starts` (`immediately`, `whenPreviousStepEnds`, `durationBeforePreviousStepEnds`),
     * `duration` (`overlap` until now), `easing`, `sameAttribute`, `previousStep` / `nextStep` (`playing`, `frozen`),
     * `nextStepStartsAt` (`beginning`, `previousStepProgress`), `ifInterrupted` (`switchImmediately`, `finishFirst`); no
     * transition = a cut. Gone: `whenLeaving` (timelines, segments, a go-to's `with`), a flow's `transition`, a step's
     * `inTransitionSegment` / `outTransitionSegment` (an entrance or an exit is a flow step of its own). A jump to a rest
     * frame (`whenStopped: jumpToStart | jumpToEnd`, `whenFinished: jumpToStart`) can blend: `jumpTransition` (`duration`,
     * `easing`) on a timeline, a segment, or in a `timeline.stop` entry's `with`. A 1.36 file converts on read: an
     * entry's `transition.overlap` becomes `duration`; the removed keys are read as unknown.
     */
    leavingAndStopping = 36,
    /**
     * 1.37 → 1.38 (2026-12-05): an entry's `when` names at most ONE step — `when.flowStep` (`flowSteps`, a list, until
     * now): an entry is one connector, one arrow from one step; from several steps, an entry each. Left out — at any step,
     * as before. An element's `show.when.flowSteps` stays a list. A 1.37 file converts on read: an entry whose
     * `when.flowSteps` lists several steps becomes one entry per step, in place; one step — `when.flowStep`; none — left
     * out.
     */
    oneFromStep = 37,
    /**
     * 1.38 → 1.39 (2026-12-06): an attribute can have a LOCAL static value on one timeline — `value` on its `byTimeline`
     * entry, beside the shared value (the node's own attribute). It plays as a track that holds it over the whole
     * timeline; with `keyframes` in the same entry, the keyframes play. A change between two steps now mixes an attribute
     * one side has nothing for with its shared value. Down to 1.38: `value` becomes one keyframe at time 0.
     */
    localValue = 38,
    /**
     * 1.39 → 1.40 (2026-12-08): a file with ONE timeline needs no names to point at it — its plain `keyframes` and every
     * left-out `timeline` (a step, a `timelineSegments` pointer, an action) are that timeline's, whether it has a `name`
     * or not; `getTimeline()` and `getTimeline(name)` both find it. `byTimeline` is for files with several timelines. A
     * 1.39 file converts on read: with one named timeline, its `byTimeline` tracks become plain `keyframes` (a local
     * value — one keyframe at time 0) and the references naming it leave it out. Down to 1.39: plain keyframes become its
     * tracks again and the steps and pointers name it.
     */
    onlyTimeline = 39,
    /**
     * 1.40 → 1.41 (2026-12-09): an easing is a curve `[x1, y1, x2, y2]` or a kind — `{ "type": "step" }`: the value holds
     * until the next keyframe, then jumps (a keyframe's `easing`, a `definitions.easings` entry). Down to 1.40: a step
     * keyframe becomes a hold — the value again a hair before the next keyframe; step entries of `definitions.easings` go.
     */
    stepEasing = 40,
    /**
     * 1.41 → 1.42 (2026-12-09): `effects.showOneChild.when.index` can be keyframed (`{ keyframes }`, on the timelines as
     * any attribute) — a sprite: each key switches at once (a step). An index out of range shows the first or the last
     * child (none until now). The other children are hidden with `opacity: 0` and no pointer events (`display: none` until
     * now) — a child's own opacity is replaced inside the group. Down to 1.41: a keyframed index becomes its first value.
     */
    showOneChildKeyframes = 41,
    /**
     * 1.42 → 1.43 (2026-12-09): the moves that go on past an end of a flow say where — `flow.nextOrEntry` (past the last: to
     * the flow's Entry step, its `initialStep`) and `flow.previousOrLast` (past the first: to the last); `flow.nextOrWrap` /
     * `flow.previousOrWrap` until now, "wrap" being an unclear word. The page calls follow: `player.flow.nextOrEntry()`,
     * `previousOrLast()`. A 1.42 file converts on read; a `nextOrWrap` now goes to the Entry step — the first step, unless
     * the flow starts elsewhere.
     */
    flowMoveWords = 42,
    /**
     * 1.43 → 1.44 (2026-12-09): Show one child counts its children as a designer's layer list shows them —
     * `effects.showOneChild.when.position`: `1` the child drawn on top (the LAST in `children`), `2` the one under it, …;
     * default `1`. `when.index` until now: `0` the first in `children` — the bottom of the list. A 1.43 file converts on read:
     * with `n` children, `position = n − index` (a number, every keyframe's value; a binding as `calc(n - …)`; no index — `n`). A
     * pre-rendered binding that lists no options cannot be counted: its index goes. Down to 1.43: the same the other way.
     */
    showOneChildPosition = 43,
    /**
     * 1.44 → 1.45 (2026-12-10): a formula (`calc(…)`) may call functions — `min` `max` `clamp` `round` `floor` `ceil` `abs`
     * `sign` `mod` `sqrt` `pow` `exp` `log` `hypot` · `sin` `cos` `tan` `asin` `acos` `atan` `atan2` (angles in degrees, as
     * `rotate`) · `mix` `map` · `random` — and read the constant `pi`; the predefined variable `player.random` is what every
     * `random()` starts from. Nothing in a 1.44 file changes. Down to 1.44: refused when a formula uses any of it.
     */
    formulaFunctions = 44,
    /**
     * 1.45 → 1.46 (2026-12-13): a segment says where it begins and ends, how often it repeats and in which direction — its
     * `playbackSpeed`, `delay`, `whenFinished`, `whenStopped` and `jumpTransition` are gone: speed and the three ends are
     * always its timeline's, and it never waits. A segment with `inTime` = `outTime` is a POINT: a step on it holds that
     * frame and is left by an event only (its `flowStep.finished` entries are not read). A 1.45 file's five keys are left
     * in place and read as unknown keys, with a warning (nothing was published with them). A trigger's `with.button` and
     * `with.pointerType` are gone too (2026-12-14): a click is the browser's click, a press any pointer's (left in place and
     * read as unknown keys the same way). Down to 1.45: nothing changes.
     */
    segmentSettingsAndPoints = 45,
    /**
     * 1.46 → 1.47 (2026-12-15): what plays when the page says nothing is ONE thing, said by `playByDefault` — a story, a
     * flow or a timeline; not written: the first story, the first flow with steps, the first timeline. A STORY (`stories`)
     * names flows and timelines that play at the same time. `parked` is gone: what is not chosen waits until the page asks.
     * Up from 1.46: `parked` is dropped (nothing was published with it). Down to 1.46: what plays is said with `parked`;
     * refused when a story plays flows and timelines together.
     */
    playByDefaultAndStories = 46,
    /**
     * 1.47 → 1.48 (2026-12-18): a formula is a string whose first character is `=`, with bare names — `"=size"`,
     * `"=x + 5"`, `"=[player.pointer[0] + 10, 20]"`; `var(…)` and `calc(…)` are gone (free to mean CSS again). The
     * language is a subset of JS: `&&` `||` `!` (not `and` `or` `not`), `%`, lists `[a, b]` and an item by index `a[i]`;
     * `player.pointer.x` / `.y` are `player.pointer[0]` / `[1]`. A name is an English letter or `_`, then letters, digits,
     * `_` — not a JS keyword, a formula word or a function — and unique ignoring case. `textContent` is always text. Up
     * from 1.47: nothing is converted (nothing was published with the old spelling). Down to 1.47: nothing is converted.
     */
    formulaEqualsSign = 47,
    /**
     * 1.48 → 1.49 (2026-12-20): an entry of `actions` may set a variable — `{ "name": "variable.set", "with": { "variable":
     * "fish", "value": "right" } }`; the value plain, or a formula worked out each time it acts (`"=roll + 1"`, a `random()`
     * rolling again). Set off by a page event, a step's end (`flowStep.finished`) or its condition, as any entry. Up from
     * 1.48: nothing to convert. Down to 1.48: refused when an entry sets a variable (1.48 had no such action).
     */
    variableSetAction = 48,
    /**
     * 1.49 → 1.50 (2026-12-22): a step's start is an event — `{ "event": "flowStep.started" }`: the step begins to play (the
     * hand-over into it begins; its flow's first step, as the flow starts); and every action may be set off by a step's moments
     * — `timeline.start` · `play` · `stop` · `pause` · `resume` and `timeline.playSegment` too, at a step's start or its end
     * (`flowStep.finished`). The step is the entry's `when.flowStep`. Up from 1.49: nothing to convert. Down to 1.49: refused
     * when an entry names `flowStep.started`, or a playback action or `timeline.playSegment` names a step's end.
     */
    stepMoments = 49,
    /**
     * 1.50 → 1.51 (2026-12-23): a keyframe's `value` may be a formula — `{ "time": 0, "value": "=brand" }` — so an animated
     * colour follows a palette (a variant, `player.variables.set`). Only the value: a keyframe's time, easing and the loop
     * stay plain. A keyframe's formula may not read what changes on every frame (`player.pointer…`, `player.timeline.…`).
     * A change of what it reads builds the player again in place, its state and time kept. Up from 1.50: nothing to convert.
     * Down to 1.50: each keyframe's formula is written as its value with the defaults (exact for the default palette).
     */
    keyframeFormulas = 50,
    /**
     * 1.51 → 1.52 (2026-12-23): a scroll timeline may repeat every so many px — `"lastFrameWhen": { "scrolledBy": 1300 }`: one pass per 1300 px of scrolling after the first frame, whatever the page's size; with `"iterations": "infinite"` without end, forwards and backwards from the first frame. A variable may tell the page — `"tellPage": true` (at most ten times a second) or `"everyFrame"`: its value is written as `data-px-var--<name>` on the animation's element, given to `onVariableChange` and `player.variables.get()`. A clock timeline's `delay` and `playbackSpeed` may be a formula (`"=random(-4800, 0)"`), worked out when the player is built. A new predefined variable, `player.place`: where the animation's box stands on the page. Up from 1.51: nothing to convert. Down to 1.51: `tellPage` dropped; each timeline formula written as its value with the defaults; refused when a last frame is a distance, a scroll timeline repeats without end, or a formula reads `player.place`.
     */
    pageAndScrollRepeat = 51,
    /**
     * 1.52 → 1.53 (2026-12-23): a time timeline may say where its playhead stands — `"currentTime": "=step * 400"` (content ms; a number holds that frame). A formula follows its variables as they change, live; `"smoothing": 300` (ms) lets the playhead catch up instead of jumping. Clamped to the timeline's window. Such a timeline always runs and no clock moves it: no trigger or flow step starts it, and the clock's keys (`playbackSpeed`, `delay`, `iterations`, …) are not read. Up from 1.52: nothing to convert. Down to 1.52: refused when a time timeline has a `currentTime`; a lone `smoothing` dropped.
     */
    timelineCurrentTime = 52,
    /**
     * 1.53 → 1.54 (2026-12-28): two things instead of three — timelines (what moves) and flows (when it plays). A flow holds STREAMS — `"flows": [{ "name": "Flow1", "streams": [{ "name": "Fish", "steps": [ … ] }, { "name": "Sea", "steps": [ … ] }] }]` — chains of steps that play at the same time, each with its own current step; a step's name is unique in its flow. `stories` is gone, and `playByDefault` is a flow's name (none: the first flow). When something plays is said only by a flow, and a flow has ONE playback: `delay`, `whenIdle`, `whenStopped`, `whenOutOfView`, `inViewThreshold` and `inViewDebounce` are a flow's keys (a timeline's until then), and the five playback actions are calls of a flow — `flow.start`, `flow.play`, `flow.stop`, `flow.pause`, `flow.resume` with `{ "flow" }` (none: the flow that plays) — every stream of it does the same. A start plays every stream from its first step, a stop takes every stream back there (a flow of one timeline: as `whenStopped` says), and a paused flow moves no stream until it carries on. A stop entry has no `whenStopped` and no `jumpTransition` of its own any more. `flow.next` … name the `stream` of a flow with several. A timeline its `currentTime` moves may be its stream's one step. Up from 1.53: what is gone is dropped (nothing was published with it) and a flow's steps become its one stream. No way down.
     */
    flowStreams = 53,
    /**
     * 1.54 → 1.55 (2026-12-29): a stream may leave its Entry by several ways — an entry of `actions` with `"when": { "entry": { "flow": "Door", "stream": "Leaf" } }` (the stream is needed only in a flow with several) in place of `flowStep`. As the stream starts, its ways out with a condition and no trigger are tried in the file's order and the first that holds is taken; else it goes to the step `initialStep` names; with neither it waits at Entry — drawn as its flow's `whenIdle` says — until a condition turns true or a way out's trigger comes. A stop and "next or Entry" go back there by the same rule. "Any step" — no `flowStep` — is never Entry. Up from 1.54: nothing to convert. Down to 1.54: refused when an entry has a `when.entry`.
     */
    waysOutOfEntry = 54,
    /**
     * 1.55 → 1.56 (2026-12-29): a flow step may play a flow — `{ "name": "intro", "flow": "Intro" }` in place of a timeline. Every stream of that flow leaves its Entry as the step starts, its own connectors work while the step is on, and it is back at its Entry once the step is left. The step has finished when every stream of the flow has. The flow the step is in has the playback: it starts, stops and pauses both, and the played flow's own settings and playback actions are not read. A flow does not play itself, straight or through another, and is not played by two streams at one time. Up from 1.55: nothing to convert. Down to 1.55: refused when a step has a `flow`.
     */
    stepPlaysFlow = 55,
    /**
     * 1.56 → 1.57 (2026-12-30): a variable may be an enum — `"weather": { "type": "enum", "values": ["sun", "rain"], "defaultValue": "sun" }`: a text that is one of its `values`. In a formula it is a text (`=weather == 'rain'`). A value it does not have is not set (a warning); a default or a variant's value it does not have reads as the default, else its first value. Up from 1.56: nothing to convert. Down to 1.56: a `string` with the same default, its `values` dropped — the file draws the same.
     */
    enumVariables = 56,
    /**
     * 1.57 → 1.58 (2027-01-01): a stream is steps, or one timeline that no clock moves — `"streams": [{ "name": "Ball", "steps": [ … ] }, { "timeline": "Reveal" }]`: a scroll timeline, or one its `currentTime` moves, whole, from the flow's first moment. It has no name, no step and no Entry; the flow's start, stop and pause do not touch it. A step on such a timeline — the spelling until now — plays as it did and is reported (PX1116), as are a stream that is a timeline a clock moves (not played) and a second timeline of a flow that holds the picture on screen. Up from 1.57: nothing to convert. Down to 1.57: a stream with one step on that timeline — it plays the same.
     */
    timelineStreams = 57,
}

/** Where the words behind a code live. One string, shared by every code. */
const SCHEMA_CHANGES_URL = 'https://github.com/pixodesk/pixodesk-svg-animator/blob/main/docs/schema-changes.md';

/**
 * `PXS7 https://…/schema-changes.md#pxs7` — the code, and where to read why the format moved.
 * @public @advanced
 */
export function schemaChangeRef(code: PxSchemaChangeCode): string {
    return 'PXS' + code + ' ' + SCHEMA_CHANGES_URL + '#pxs' + code;
}
