# Player JSON format

The **JSON** animation document, in one page: the principles behind the format, the full
reference, the player effects, the editor's `meta`, and the core library that validates and
transforms documents. (The other shape an animation takes — a finished `.svg` file — has its
own documentation: [Pre-rendered SVG](https://pixodesk.com/docs/svga/prerendered-svg).)

**On this page:**
[Format principles](#format-principles) ·
[JSON format reference](#json-format-reference) ·
[Player effects](#player-effects) ·
[Editor meta and applied effects](#editor-meta-and-applied-effects) ·
[Core library](#core-library--pixodesksvg-animator-core)

## Format principles

Read this if you write animation files by hand, need to read one to diagnose a problem, or
are simply curious *why* the format looks the way it does.

### Plain SVG, with layers on top

Start from what already exists: **SVG**, the standard format for vector graphics on the web —
every browser draws it. What SVG does not give us is a good way to describe *animation*: how
those shapes move, change color, morph over time. The Pixodesk format does not replace SVG
to get there. It **keeps SVG as its base and adds what is missing on top, one addition at a
time** — first typed values, then animation, then effects, then the editor's own data. Each
addition is called a **layer**: plain SVG is layer zero (L0), and every layer above it adds
exactly **one idea** and uses only the layers beneath it.

These rules hold the stack together.

**Rule 1 — the layers don't mix.** Each layer keeps its data in its own place: animation
always under `animate`, effects under `effects`, editor data under `meta`. So a program
reading the file can take the parts it understands and simply skip the rest.

**Rule 2 — higher layers get translated down into simpler ones, never the other way.** In
the end, a browser can only draw plain SVG. So everything a higher layer describes is, at
some point, converted into the simpler layers below it. This happens when:

- when the **editor saves** a file, it converts its editor-only constructs (L4 — for example
  a star shape preset) into the plain layers below (a path, and its animation);
- when the **player loads** a JSON file, it converts the effects (L3) into plain elements,
  attributes and animation (L0–L2);
- when the **editor exports a pre-rendered SVG**, it converts everything into plain SVG plus
  CSS (L0).

Whichever of these conversions runs, its output is always written in the simple layers
only.

<!-- px-check off the layer model, prose -->
| Layer | Where its data lives | What it adds | Who reads it |
|---|---|---|---|
| **L0 — plain SVG** | the element object itself: `{type, ...attributes, children}` | the drawing — elements and their SVG attributes, exactly as in any SVG; values are plain strings | the browser |
| **L1 — typed values** | the same SVG attributes as L0 — the layer changes their values, not their place | values become typed instead of strings: numbers (`opacity: 0.5`), arrays (`translate: [96.8, 46.8]`), objects (`transform: { translate, rotate, scale }`). Units are never written — each property has one fixed, implied unit. A value written this way is exactly what a keyframe of L2 holds | the player |
| **L2 — animated attributes** | `node.animate`, one entry per animated attribute name | keyframes for any attribute; the element itself and its place in the tree are untouched — delete every `animate` key and a valid static SVG remains | the player |
| **L2 compiled — the low layer** | the same `node.animate` entries, spelled `{ kind, keyframes }` | the explicit form the player lowers every entry to before it plays: values typed by `kind`, easings resolved, loops expanded, a motion path sampled (or kept for the frame loop) — nothing left to resolve. An entry is all authored or all compiled — [Compiled animation](#compiled-animation--the-low-layer) | the player writes it; the editor reads it, never writes it |
| **L3 — player effects** | `node.effects` | effects — short descriptions of masks, gradients, copies and other effects ([see more](#player-effects)), which the player expands into plain elements and attributes when the file loads | the player |
| **L4 — editor meta** | `node.meta` | everything only the editor needs — labels, shape presets, the sources of applied effects; the player ignores this key entirely — [Editor meta and applied effects](#editor-meta-and-applied-effects) | the editor |
| **L5 — pre-rendered SVG** | unlike the layers above, this one is not a part of the JSON document — it is a separate `.svg` file the editor produces on export | the same document, converted into an ordinary SVG file: the animation travels as CSS or a script inside it, and the editor data as `data-px-meta` attributes — [Meta in pre-rendered SVG](https://pixodesk.com/docs/svga/prerendered-svg/data-px-meta) | depends on the flavor: a CSS-animation file is played by the browser alone; a JS-animation file is played by the player embedded in it |

## JSON format reference

This page is the reference for the JSON format. It lists every key of the document, with its
type and its meaning. A document is simply **SVG written as JSON, with the animation added
alongside** — if you understand SVG files, you will understand these too. If SVG itself is
new to you, start with an SVG introduction first (for example
[MDN's SVG tutorial](https://developer.mozilla.org/en-US/docs/Web/SVG/Tutorials/SVG_from_scratch)) and come back. Why the
format is shaped this way: [Format principles](#format-principles).

### A complete small document

Everything the format is, in one small document — a ball that drops with an ease-in-out.
The comments mark what is **added on top of plain SVG** (JSON itself does not allow
comments, so a real file has none):

```js px-player
{
  // The root <svg> element — plain SVG, written as JSON
  "type": "svg",
  "viewBox": "0 0 400 400",

  // ADDED: the playback settings — how long, how many times, what starts it
  "animator": {
    "timelines": [ { "outTime": 1000, "iterations": "infinite" } ],
    "actions": [ { "name": "flow.start", "triggers": [ { "event": "load" } ] } ]
  },

  "children": [
    {
      // A plain <ellipse> element with ordinary SVG attributes
      "type": "ellipse",
      "cx": 139, "cy": 163, "rx": 64, "ry": 64,
      "fill": "#007fff85", "stroke": "#003a73",

      // ADDED: the element's animation — keyframes for its transform attribute
      "animate": {
        "transform": { "keyframes": [
          { "time": 0,    "value": { "translate": [0, 0] } },
          { "time": 1000, "value": { "translate": [0, 147] }, "easing": [0.42, 0, 0.58, 1] }
        ] }
      }
    }
  ]
}
```

A few ideas cover most of the format:

1. **Every element is a JSON object** — `type` holds the SVG tag name, every other key is an
   SVG attribute, and `children` is an array of the element's child elements, nested the same
   way the tags nest in an SVG file.
2. **Any attribute can be animated by adding keyframes next to it** — they go under the
   element's `animate` key, filed by the attribute's name. The static attribute itself stays
   where it is, so if you remove every `animate`, a valid static SVG remains.
3. **One place for playback settings** — the root `animator` object holds everything about
   how the document plays: its timelines (what moves: the content window, loops), its flows (when it plays) and the
   actions that start it.

### Schema at a glance

The whole format as flattened TypeScript-style typings, with comments. First, the smallest
document that animates — everything not written in it is a default:

```json px-player
{
  "type": "svg", "viewBox": "0 0 100 100",
  "children": [
    { "type": "circle", "cx": 50, "cy": 50, "r": 20, "fill": "#3b82f6",
      "animate": { "opacity": { "keyframes": [ { "time": 0, "value": 0 }, { "time": 1000, "value": 1 } ] } } }
  ]
}
```

No `animator` block at all means: one time-driven timeline (no `type` needed), one iteration of
1000 ms, holding the final state — and **nothing starts it**: an absent `actions` list, like
an empty one (`[]`), has no entry. A file
that plays by itself says so — `"animator": { "actions": [{ "name": "flow.start", "triggers": [{ "event": "load" }] }] }` —
and the editor always writes it. WHY: a default nobody wrote is a guess, and an absent block meaning
something other than an empty one trapped every merge patch, hand edit and tool that drops empty objects.
(A file stamped before schema 1.17 meant `load` by an absent block; it is converted when it is read.)

A `flow.start` entry on `load` is something a **file** says, never a player default — and every player follows
it: with no control prop or option, a player plays the file the way it was saved, the components and
`createSvgAnimationPlayer` exactly as the `<div data-px-document>` tag and a standalone SVG file do. A page
switches the file's triggers off with `disableActions`, replaces them with `actions`, or shows the
picture as drawn with `showAsStatic`
([Control modes](../library/playback-and-triggers.md#control-modes--who-drives-it)).

Every block below also has a name you can import from `@pixodesk/svg-animator-core`, for when you
write or transform documents in TypeScript rather than by hand:

<!-- px-check off the TypeScript spelling of the blocks below, prose -->
| Import this | to type this part of the document |
|---|---|
| `PxDocument` | the whole file |
| `PxNode` | any element in `children`; `PxSvgNode` is the root `<svg>`, which adds the document keys |
| `PxAnimatorConfig` | the `animator` block as a whole |
| `PxTimeline` | one entry of `animator.timelines` — what advances the playhead |
| `PxTimelineSegment` · `PxFlow` · `PxStream` · `PxFlowSettings` · `PxFlowStep` · `PxFlowStepRef` · `PxFlowEntryRef` · `PxTimelineSegmentRef` · `PxStepTransition` | one entry of a timeline's `segments`, one entry of `animator.flows`, one of its `streams`, a flow's six settings (`delay`, `whenIdle`, `whenStopped`, `whenOutOfView`, `inViewThreshold`, `inViewDebounce`), one of its `steps`, a pointer at a step from outside its flow (`{ flow, step }`) and at material (`{ timeline, segment? }`), and how two steps hand over — a move's `with.transition` — [Timelines, segments and flows](#timelines-segments-and-flows) |
| `PxActions` · `PxActionEntry` | `animator.actions`, a list of entries, and one entry: its `name` (a `PxActionName` — `flow.start`, `flow.play`, `flow.stop`, `flow.pause`, `flow.resume`, `timeline.playSegment`, `flow.goTo`, `flow.next`, `flow.previous`, `flow.nextOrEntry`, `flow.previousOrLast`, `variable.set`), its `with` (`PxActionArgs` by name: `PxFlowPlaybackActionArgs`, `PxPlaySegmentActionArgs`, `PxGoToActionArgs`, `PxFlowStepActionArgs`, `PxVariableSetActionArgs`), its `triggers` (each a `PxTriggerEventObject` whose `event` is a `PxActionEvent`: a page event, or a step's moment, `flowStep.started` · `flowStep.finished` — a `PxStepEvent`) and its `when` (`PxActionWhen`) |
| `PxElementAnimation` | one element's `animate` map; `PxKeyframe` is one entry of a property's `keyframes`, `PxLoop` that property's `loop`, and `PxTimelineTrack` one entry of its `byTimeline` |
| `PxBinding` | one entry of `animator.bindings`, in a bind-by-id document |
| `PxDefinitions` | `animator.definitions`; `PxAnimationDefinition` is one named animation in it, `PxGlyphFont` one embedded face and `PxGlyph` one letter outline in that face |
| `PxVariableDefinition` · `PxVariableType` · `PxVariableValue` | one entry of `animator.definitions.variables`, its `type`, and the value a variable holds — [Variables](#variables) |
| `PxEffects` | a node's `effects` bucket |
| `PxTransformParts` | a transform written in parts; `PxTransformValue` is one such value and `PxVec2` an `[x, y]` pair |
| `PxEasing` · `PxStepEasing` | a keyframe's `easing` once a name is resolved: a curve `[x1, y1, x2, y2]` or a kind — `PxStepEasing` is `{ "type": "step" }` |
| `PxBezierPath` | a path outline as bezier segments |
| `PxScrollMomentWire` · `PxScrollLastMomentWire` · `PxHoldOnScreen` | one of a scroll timeline's two moments, `firstFrameWhen` / `lastFrameWhen` — a word, an exact place `{ domElement, screen }` or `{ scrolled }`; the last one also `{ scrolledBy }` — and its `holdOnScreen` object |
| `PxTellPage` | a variable's `tellPage` word, `everyFrame` — `true` tells at most ten times a second |
| `PxTimelineEngineSetting` · `PxTimelineEngine` · `PxPlaybackDirection` | the timeline's `engine` (as written: `auto` · `native` · `js`; as resolved: `native` · `js`) and `iterationDirection`. Every two-or-more-way wire selector is a named constant like these — a const namespace AND the string type of the same name, so `PxTriggerEvent.click` and `event: PxTriggerEvent` come from one import |
| `PxTriggerEvent` · `PxFlowAction` · `PxTransitionStart` · `PxSameAttribute` · `PxTransitionStepState` · `PxNextStepStart` · `PxIfInterrupted` · `PxStopPlaybackBehavior` · `PxOutOfViewBehavior` · `PxWhenFinished` · `PxWhenIdle` | the triggers' events, the five moves from step to step, a move's `transition` words (`starts`, `sameAttribute`, `previousStep` / `nextStep`, `nextStepStartsAt`, `ifInterrupted`), a flow's `whenStopped` and `whenOutOfView`, a timeline's `whenFinished` and a flow's `whenIdle` — [Playback settings & triggers](../library/playback-and-triggers.md#requests-and-moments) |
| `PxScrollFollows` · `PxScrollMoment` · `PxScrollLine` · `PxScrollAxis` · `PxHoldAt` | a scroll timeline's `follows`, the seven moment words, the lines of an exact place (`top` · `center` · `bottom` · `left` · `right`), its `axis`, and `holdOnScreen.at` — [Following the scroll](../library/playback-and-triggers.md#following-the-scroll) |
| `PxAlongPathMode` · `PxLoopRepeatAt` · `PxLoopDirection` | a property animation's `alongPathMode`, and its `loop.repeatAt` / `loop.direction` |
| `PxEasingType` | the kinds an easing object names in its `type` (`step`) |
| `PxStrokeTrimSubPaths` · `PxCloneOmit` · `PxMaskType` · `PxUnits` · `PxGradientType` · `PxGradientSpreadMethod` · `PxPathOverflow` · `PxLengthAdjust` · `PxTextPathMethod` · `PxTextPathSpacing` | the effects' selectors: `strokeTrim.subPaths`, `clone.omit`, `maskedBy.maskType`, the mask and gradient units, a gradient's `type` and `spreadMethod`, and `textPath`'s `pathOverflow` / `lengthAdjust` / `method` / `spacing` |

<!-- px-check schema-block SVG_JSON=PxDocumentSchema NODE=PxNodeSchema ANIMATE=PxPropertyAnimationSchema EFFECTS=PxEffectsSchema GRADIENT=PxFillGradientEffectSchema TRIGGER=PxTriggerEventObjectSchema WHEN=PxActionWhenSchema TRANSITION=PxStepTransitionSchema JUMP_TRANSITION=PxJumpTransitionSchema -->
```typescript
// PxDocument
// Self-contained document: has children — player renders SVG tree and animates it
// Bind-by-id document: no children — player animates a pre-existing SVG DOM via animator.bindings
// The root <svg> is a NODE too (every node key applies), plus:
interface SVG_JSON extends NODE {
    type: 'svg' | string;   // the root tag: 'svg', or an HTML tag ('div') around svg children
    id?: string;        // DOM id; in a bind-by-id document it locates the pre-rendered element
    viewBox?: string;   // internal coordinate space, e.g. "0 0 700 380"
    width?: number | string;   // rendered size; a string may carry CSS units, e.g. "100%"
    height?: number | string;
    [camelCaseDomKey: string]: any; // any SVG attribute under its camelCase DOM name (viewBox, strokeWidth, …), as React spells it; pass-through to DOM —
                                    // preserveAspectRatio: 'none' STRETCHES the drawing to its box (see The document root)

    animator?: {
        // WHAT ADVANCES THE PLAYHEAD — a flat list of time axes.
        // Each entry is a discriminated object mirroring WAAPI's DocumentTimeline / ScrollTimeline /
        // ViewTimeline; timing and the playback dynamics live INSIDE it, and each type carries only the
        // fields that mean something for it. The entry with NO name is the default timeline, wherever
        // it stands — at most one; so is the file's ONLY entry, named or not. Plain keyframes ride it, a step or a
        // `timelineSegments` pointer that leaves its `timeline` out means it, and the page gets it with
        // `player.getTimeline()` (no word stands for it — `default` is just a name). Omitting `timelines` = one clock timeline with all defaults.
        // A timeline says WHAT moves and how it runs — never WHEN: that is a flow's business, below. In a file that writes no
        // flow the first timeline plays.
        timelines?: Array<
            | {
                name?: string;                     // what steps, actions, the page and byTimeline tracks call it — unique
                                                   // in the list; none = the default timeline
                segments?: Array<{                 // ITS NAMED PARTS — what flow steps and the page play (a Lottie marker is one)
                    name: string;                  // unique in this timeline; a later one with a used name is not read
                    inTime: number;                // its part, content ms; inTime = outTime is A POINT: it holds that frame, and a
                    outTime: number;               // step on it is left by an event only (its 'flowStep.finished' entries are not read)
                    iterations?: number | 'infinite';  // how often it repeats (default 1) — its speed and its end are its
                                                   // timeline's
                    iterationDirection?: 'normal' | 'reverse' | 'alternate' | 'alternateReverse';  // default 'normal'
                }>;
                type?: 'time';                     // the clock — something STARTS it (the actions). OPTIONAL: absent = 'time'
                engine?: 'auto' | 'native' | 'js';  // WHO RUNS IT (default 'auto'): the browser where it can — WAAPI here,
                                                   // its scroll timelines for a scroll timeline — else the player's own frame loop;
                                                   // 'native' = browser only; 'js' = the player's own loop (+ own scroll measurement)
                frameRate?: number;                // target fps for the player's own frame loop ('js', or 'auto' after
                                                   // falling back to it); uncapped when absent, ignored by WAAPI/RN
                inTime?: number;                   // the content WINDOW's start, ms (default 0); keyframe times are absolute content ms
                outTime?: number;                  // …and its end. The editor always writes it; absent = the max keyframe time (else 1000)
                playbackSpeed?: number | string;   // the speed one pass plays at: 1 (default) = one content ms per playback ms,
                                                   // 2 = twice as fast, 0.5 = half. Positive; the direction is iterationDirection.
                                                   // A formula ("=speed") is read when a playback starts
                currentTime?: number | string;     // where the playhead stands, content ms — a number holds that frame, a
                                                   // formula ("=step * 400") follows its variables live; clamped to the window. Written:
                                                   // no clock moves it — no trigger starts it, the clock's keys are not read; in a flow it is
                                                   // a stream by itself: { timeline }
                smoothing?: number;                // how long that playhead takes to catch up with a new currentTime, ms (default 0)
                iterations?: number | 'infinite';  // repeat count (default 1); composes with per-property loop (loop-within-loop)
                iterationDirection?: 'normal' | 'reverse' | 'alternate' | 'alternateReverse';  // each iteration's direction (default 'normal')
                jumpTransition?: JUMP_TRANSITION;  // HOW A JUMP is made — read by every jump word: a flow's whenStopped
                                                   // 'jumpToStart' / 'jumpToEnd', whenFinished 'jumpToStart'; none = at once, a cut
                whenFinished?: 'hold' | 'jumpToStart' | 'animateToStart';  // what the PICTURE shows once the playback is finished —
                                                   // the clock's rule, not a button's, so a timeline key: after the natural end, or a
                                                   // stop that went to the end.
                                                   // Default 'hold' keeps the last frame; 'jumpToStart' / 'animateToStart' go back to the
                                                   // rest pose. The state stays `finished` either way, until the next start, stop or seek
              }
            | {
                name?: string;                     // as above — a scroll timeline has no segments
                type: 'scroll';                    // the SCROLLING moves the playhead: nothing starts, pauses or finishes it, so
                                                   // no whenFinished/speed/direction/frameRate slots exist here.
                                                   // In a flow it is a stream by itself: { timeline }
                follows?: 'thisDomElement' | 'parentDomElement' | 'pageDomElement' | 'pageScroll' | 'containerScroll';
                                                   // WHAT it follows (default 'thisDomElement'): a …DomElement word = where that element
                                                   // is on the screen; a …Scroll word = how far the page / the box around it is scrolled
                selector?: string;                 // a CSS selector IN THE PAGE: the element 'pageDomElement' follows, or the
                                                   // scrolling box 'containerScroll' follows (absent = the box around the animation)
                firstFrameWhen?:                   // WHEN the first frame is shown — one of three forms:
                    | 'appears' | 'halfIn' | 'fullyIn' | 'centered' | 'startsToLeave' | 'halfOut' | 'gone'
                                                   //   a moment word, for a …DomElement word; they adapt to the size
                                                   //   ('fullyIn' = all of it is in, or it fills the screen)
                    | { domElement: LINE; screen: LINE }  // an exact place: that line of the followed DOM element at that line of the screen
                    | { scrolled: number };        //   a share 0–1 of all there is to scroll, for a …Scroll word
                                                   // default 'appears' · { scrolled: 0 } · held: 'fullyIn'
                lastFrameWhen?:                    // …and the last frame — the same three forms, or a fourth:
                    | 'appears' | 'halfIn' | 'fullyIn' | 'centered' | 'startsToLeave' | 'halfOut' | 'gone'
                    | { domElement: LINE; screen: LINE }
                    | { scrolled: number }         // default 'gone' · { scrolled: 1 } · held: 'startsToLeave'
                    | { scrolledBy: number };      //   px of scrolling after the first frame — one pass per that many px,
                                                   //   whatever the page's or the element's size; either kind of `follows`
                    // LINE = 'top' | 'center' | 'bottom' | 'left' | 'right' | a share 0–1 from the top (left)
                holdOnScreen?: boolean | {         // held in place while the page scrolls on, playing meanwhile — INSTEAD of
                                                   // follows/selector: it follows its own held stretch; true = at the top,
                                                   // inside the page's own tall section
                    at?: 'top' | 'center' | 'bottom';  // where on the screen it stays (default 'top')
                    forScreens?: number;           // how many screens of scrolling it is held for (absent = the page's own section)
                    offset?: number;               // px from `at` (default 0)
                };
                axis?: 'vertical' | 'horizontal';  // absent = the way the page scrolls
                smoothing?: number;                // ms the playhead takes to catch up with the scrolling
                inTime?: number;                   // the content WINDOW's start, ms (default 0)
                outTime?: number;                  // …and its end — the keyframes spread between the two moments
                iterations?: number | 'infinite';  // how many times it plays between the two moments — finite; 'infinite'
                                                   // only with { scrolledBy }: a pass every that many px, without end,
                                                   // forwards and backwards from the first frame
                engine?: 'auto' | 'native' | 'js';  // as above — 'auto'/'native' use the browser's ScrollTimeline /
                                                   // ViewTimeline when they can say both moments; 'js' measures itself
              }
        >;

        // FLOWS — WHEN things play, each holding streams. ONE flow plays at a time: the one `playByDefault` names, else the
        // first with a step that no other flow's step plays; the page asks for another (player.playFlow, the `flow` option). Once a file writes a flow, a
        // timeline no step plays does not play. A file with no flow plays its first timeline
        flows?: Array<{
            name: string;                          // what an action's `with.flow`, `playByDefault` and the page (player.getFlow) call
                                                   // it — unique; a flow with no name is not read
            delay?: number | string;               // WHEN IT PLAYS — a flow starts, stops and leaves the screen as a whole. Waited whenever
                                                   // it starts from rest, ms (default 0) — every start, a play
                                                   // from rest; never on a resume from a pause, nor from one step to the next. Negative =
                                                   // skip ahead, e.g. -500 starts from the 0.5 s frame. Scaled by the speed as WAAPI's
                                                   // delay is: at playbackSpeed 2 a delay of 500 waits 250 ms. A formula
                                                   // ("=row * 80") is read when the flow starts
            whenIdle?: 'static' | 'firstFrame';    // what shows while OFF — before the first start, after a move back to the
                                                   // start: the SVG as authored (default 'static'), or the first frame's values of the
                                                   // steps it goes to first.
                                                   // CSS animation-fill-mode split in two: 'firstFrame' = backwards, whenFinished 'hold' = forwards
            whenStopped?: 'jumpToStart' | 'animateToStart' | 'jumpToEnd' | 'animateToEnd' | 'animateToEndAndBack';
                                                   // how EVERY stop looks — written once here, honoured by the actions, a component's
                                                   // `playback` prop and the api alike — in a flow of ONE timeline (one stream, one step);
                                                   // any other goes back to its first steps, at once. A PRESET:
                                                   // WHERE it goes (…ToStart / …ToEnd) and HOW (jump… at once, animate… playing there).
                                                   // Default 'jumpToStart': at once back to the rest pose; 'animateToStart' plays back to
                                                   // it (the `returning` state); 'jumpToEnd' / 'animateToEnd' go on to the end of the
                                                   // current pass (at once / playing — "stop after this pass"), the playback is
                                                   // `finished`, then `whenFinished` applies; 'animateToEndAndBack' plays on to the end of
                                                   // the pass, then backwards to the rest pose. A start has no key: it always
                                                   // plays from the start
            whenOutOfView?: 'pause' | 'continue' | 'stop';
                                                   // the visibility GATE — a condition on every driver, not an event: while none of it
                                                   // is on screen (default 'pause' — a real pause; 'continue' = keep running; 'stop' = a
                                                   // hard stop at once). Seen again, it undoes what it did (resumes its pause, starts
                                                   // again after its stop)
            inViewThreshold?: number;              // how much must be on screen before it may run: 0 = any part, 1 = all of it; default 0.5
            inViewDebounce?: number;               // and for how long, ms; default 150, so scrolling straight past starts nothing
            streams?: Array<{                      // WHAT PLAYS AT THE SAME TIME — each with its own current step; an action that
                                                   // goes to a step always means "one of", side by side is said only by several streams
                                                   // each is steps that take turns, or — { timeline } alone — one timeline no clock moves
                name?: string;                     // a stream of steps needs one, unique in its flow — an action's `with.stream`,
                                                   // getFlow(f).getStream(name)
                timeline?: string;                 // → timelines, instead of the rest: a scroll timeline, or one its currentTime moves —
                                                   // the whole of it, from the first moment; the flow's start, stop and pause do not touch it
                initialStep?: string;              // → its steps: the step it starts at; none = its first
                                                   // — or only the ways out of its Entry (`when.entry` below), when it has some
                steps?: Array<{                    // in order — next / previous follow it
                    name: string;                  // what { flow, step } pointers call it — unique in the WHOLE flow, whatever its
                                                   // stream; a repeated name: the first wins (PX1115)
                    timeline?: string;             // → timelines: what it plays (none: the one with no name) — the whole of it (its own inTime / outTime)…
                    segment?: string;              // …or one of that timeline's segments (its repeats and direction; the rest the timeline's)
                                                   // an entrance or an exit is a step of its own, with an entry at its end
                                                   // ('flowStep.finished')
                    flow?: string;                 // → flows, in place of a timeline: the flow it plays — starts and ends with the
                                                   // step; the step has finished when every stream of that flow has
                }>;
            }>;
        }>;

        playByDefault?: string;                    // → flows: the flow that plays when the page says nothing. None, or a name the
                                                   // file lacks: the first flow with a step that no other flow plays; a chosen flow with no step plays nothing

        // WHEN things happen — a LIST OF ENTRIES at the animator's root, beside `timelines`. Each entry: WHAT (`name` + `with`),
        // SET OFF BY any one of `triggers` (with none: by its condition), ONLY WHEN all of `when` holds. Absent and [] are the
        // SAME: nothing starts it until something drives it (timeline.start(), the `playback` prop, an override); a file that
        // plays by itself says { name: 'flow.start', triggers: [{ event: 'load' }] } — the editor writes it. A trigger with an event its action may not name is dropped; an entry naming no action is dropped
        // whole. The playback's state picks the actions an event is read for, first match wins: playing → pause · stop ·
        // start; paused → resume · play · stop · start; off, returning → start · play; finished → stop · start · play while
        // the last frame is held, else start · play · stop. The moves (flow.goTo, flow.next …) of the same event are read after
        // that one button — and not at all when it pauses or stops the flow, or the flow was paused
        actions?: Array<
            | {
                name:                              // WHAT to do:
                    | 'flow.start'                 //   a start — always from the start. load · hoverIn · click
                    | 'flow.play'                  //   start or carry on: resumes a pause, turns a returning picture around. load · hoverIn · click
                    | 'flow.pause'                 //   freezes the current frame, when playing. hoverIn · hoverOut · click
                    | 'flow.resume';               //   carries on, when paused — DERIVED when no entry names it: each pause event's
                                                   //   counterpart (hoverIn ↔ hoverOut, click → click) + the start events that do not
                                                   //   also stop; named entries are honoured as written (PX1111). hoverIn · hoverOut · click
                with?: {                           // WHAT it acts on — the entry is a call of the player:
                    flow?: string;                 // → flows; none = the flow that plays: getFlow().start() — in a file with no flow, its timeline
                                                   //   Every stream of it does it: a flow starts, stops and pauses as a whole
                };
                triggers?: Array<TRIGGER>;         // any one of them sets it off; none = the entry acts when its
                                                   //   `when.condition` turns true (with no condition either: never)
                when?: WHEN;                       // all of it must hold; none = always
              }
            | {
                name: 'flow.stop';                 //   a stop, when playing, paused or finished — a flow of one timeline: per its
                                                   //   whenStopped; else back at the first steps, at once. hoverOut · click
                with?: { flow?: string };          // as above
                triggers?: Array<TRIGGER>;
                when?: WHEN;
              }
            | {
                name: 'timeline.playSegment';      //   a PLAY REQUEST: plays one segment of a timeline — whatever played
                                                   //   before stops (flows too); the same as player.getTimeline(t).playSegment(s). Any event
                with?: {
                    timeline?: string;             // → timelines; none = the one with no name
                    segment: string;               // → that timeline's segments
                };
                triggers?: Array<TRIGGER>;
                when?: WHEN;
              }
            | {
                name: 'flow.goTo';                 //   goes to `with.step` of `with.flow` (PX1114 when it has no such step). Any event
                with?: {
                    flow: string;                  // → flows — required
                    step: string;                  // → that flow's steps; it says which stream moves
                    transition?: TRANSITION;       // how the step left hands over to the step entered — written here only;
                                                   // none = a cut
                };
                triggers?: Array<TRIGGER>;
                when?: WHEN;
              }
            | {
                name:
                    | 'flow.next'                  //   the next step of the stream; on the last, nothing
                    | 'flow.previous'              //   the previous one; on the first, nothing
                    | 'flow.nextOrEntry'           //   the next one; after the last, back to where the stream starts
                    | 'flow.previousOrLast';       //   the previous one; before the first, the last. Any event
                with?: {
                    flow: string;                  // → flows — required
                    stream?: string;               // → that flow's streams: the one that moves — may be left out when the flow has one;
                                                   // with several, a move that names none moves nothing
                    transition?: TRANSITION;       // as flow.goTo's
                };
                triggers?: Array<TRIGGER>;
                when?: WHEN;
              }
            | {
                name: 'variable.set';              //   sets a variable of the file, before the moves of the same event. Any event
                with?: {
                    variable: string;              // → definitions.variables — required
                    value: unknown;                // the value, plain, or a formula worked out each time it acts:
                                                   // "right", 2, "=roll + 1"
                };
                triggers?: Array<TRIGGER>;
                when?: WHEN;
              }
        >;  // The two click toggles: flow.start + flow.stop on 'click'; flow.play + flow.pause on 'click'

        // reusable definitions, resolved at runtime — materialize (inline) every ref before
        // handing the document to a player without them. `fonts` is the one in everyday use;
        // easings / animations are supported but rarely used.
        definitions?: {
            easings?: Record<string, [number, number, number, number] | { type: 'step' }>; // name → [x1,y1,x2,y2] or a kind   (rarely used)
            animations?: Record<string, Record<string, ANIMATE>>;       // name → { propName: ANIMATE }   (rarely used)
            // embedded fonts for glyph-mode text (effects.text.useGlyphs) — renders without
            // shipping a font file. The KEY is the FACE name, i.e. exactly the node's
            // `fontFamily` ("Roboto-Light"): outlines belong to one face, and `fontWeight` /
            // `fontStyle` are attributes on top of it — they never pick a different face.
            fonts?: Record<string, {
                fontFamily: string;   // the real family, e.g. "Roboto"
                fontStyle: string;    // the face, e.g. "" | "Regular" | "Bold" | "Bold Italic"
                ascent: number;       // in unitsPerEm
                unitsPerEm?: number;  // the units of `ascent`, `width` and `pathData`; default 1000
                glyphs: Record<string, { width: number; pathData: string }>;  // keyed by the character
            }>;
            // named, typed values — a static value or a keyframe's value may be written
            // "=name" or "=…" instead of the value; see Variables below
            variables?: Record<string, {
                type: 'number' | 'vector' | 'color' | 'string' | 'boolean' | 'image' | 'numberList' | 'path' | 'enum';
                defaultValue: unknown;     // required — the file draws without any code. Plain, or { keyframes: [...] }
                values?: string[];         // an enum's values, in their order — required there, not read elsewhere: ["sun", "rain"]
                description?: string;      // for whoever reads the file
                defaultSource?: string;    // a predefined variable it follows: "player.pointer", …
                tellPage?: true | 'everyFrame';  // the page is told when its value changes: the attribute
                                           // data-px-var--<name> on the animation's element, onVariableChange,
                                           // player.variables.get() — true: at most ten times a second, the last value
                                           // always; 'everyFrame': every frame it changes. Absent: not told
            }>;
            variableVariants?: Record<string, Record<string, unknown>>;  // variant → { variable: value }
        };

        version?: string;          // "a.b.c" — the schema the file was written for: a = generation,
                                   // b = player schema (this release reads 1.58), c = editor extension
                                   // (meta.*, ignored by the player) — see Versioning. Written by the
                                   // editor on save, never by the player; absent = unknown

        // bind-by-id documents (a pre-rendered SVG + JS export): the elements already exist as
        // markup, so the document lists WHICH element plays WHICH named animations.
        // `…With` is the format's spelling for "by name, from `definitions`": the bare key
        // holds the thing itself (`node.animate` holds keyframes), `<key>With` an array of
        // names of the same concept (`animateWith` → `definitions.animations`).
        bindings?: Array<{
            element: string;            // one of this file's elements, '#id'-spelled like every element reference
            animateWith: Array<string>; // names into definitions.animations, applied in order
            show?: { when: {            // the element's `effects.show` — no nodes to carry it here
                flowSteps?: Array<{ flow: string, step: string }>;
                timelineSegments?: Array<{ timeline?: string, segment?: string }>;   // timeline none: the one with no name
            } };
            showOneChild?: { when?: { position?: number | string }, options?: Array<{ element: '#id' }> };  // a group's
                                                // `showOneChild`; `position` may stay binding text here —
                                                // the player reads its variables (a keyframed position is the children's own
                                                // opacity keyframes by then)
        }>;
    };

    // self-contained documents — SVG element tree; its absence makes the document bind-by-id
    children?: Array<NODE>;
}

// One trigger of an entry of `actions` — always an object
interface TRIGGER {
    event: 'load' | 'hoverIn' | 'hoverOut' | 'click' | 'pointerDown' | 'pointerUp' | 'keyDown' | 'keyUp' | 'flowStep.started' | 'flowStep.finished';
                        // the four pressed events and a step's two moments — it begins to play, it reached its end —
                        // may stand with every action
    element?: string;   // heard on one element of the picture, '#id' (the player follows its fresh id)
    selector?: string;  // heard on an element of the page, a CSS selector; neither = the whole picture
    with?: {            // fields the event must have — a key event is heard while the picture is in view and no text
                        // field has the focus. (Not the entry's `with`: that one is the action's arguments)
        key?: string;   // the browser's `key`: 'Enter', 'ArrowRight', 's'
        code?: string;  // the physical key: 'Space', 'KeyS'
        ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean; metaKey?: boolean;
        metaOrCtrlKey?: boolean;   // ⌘ on a Mac, Ctrl elsewhere — whichever is down
    };
}

// What must hold for an entry of `actions` to act — all of it
interface WHEN {
    flowStep?: { flow: string, step: string };  // a flow is at this step; none = at any step. With 'flowStep.finished':
                                // the step whose end it is
    entry?: { flow: string, stream?: string };  // in place of flowStep: the stream is at its Entry — the entry is a way out of
                                // it, tried in order as the stream starts; no `stream`: the flow's only one
    condition?: string;         // a formula on variables that must be true: "=unlocked", "=progress >= 1"
}

// How the previous step (the one left) hands over to the next step (the one entered) — a move's
// `with.transition` (flow.goTo, flow.next / previous / nextOrEntry / previousOrLast) or a page call's `transition`
// option, and nowhere else; none = a cut. The first value is the default. Read in five steps:
interface TRANSITION {
    // 1. from being asked for to the start
    starts?:
        | 'immediately'                         //   when it is asked for — by an event or by a condition
        | 'whenPreviousStepEnds'                //   the previous step plays on to the end of its pass; it starts there
        | 'durationBeforePreviousStepEnds';     //   one `duration` earlier — both finish together. The DEFAULT of an
                                                //   entry set off by 'flowStep.finished'
    // 2. the transition itself
    duration?: number;                          // ms both steps are on screen, mixed; 0 (default) = a cut
    easing?: string | [number, number, number, number];  // the blend's curve — the file's easing type; none = linear
    sameAttribute?: 'mixed' | 'nextStepWins' | 'previousStepWins';  // an attribute either step moves: from one value to
                                                // the other · the next step's from the first frame · the previous step's until the end.
                                                // A step with nothing for it (no keyframes, no local value) takes part with
                                                // the attribute's shared value — unwritten: its parent's for an
                                                // inherited attribute (fill), else its default (opacity 1, no transform)
    // 3. the previous step during it
    previousStep?: 'playing' | 'frozen';        // goes on playing · stands at its pose
    // 4. the next step during it
    nextStep?: 'playing' | 'frozen';            // plays · stands on its starting frame, and plays when the transition is over
    nextStepStartsAt?: 'beginning' | 'previousStepProgress';  // its first frame · the same share of its pass as the
                                                // previous step is through its own (with starts 'immediately')
    // 5. another transition is asked for while this one runs
    ifInterrupted?: 'switchImmediately' | 'finishFirst';  // the new one starts at once, from the picture where it is ·
                                                // this one finishes, then everything asked for runs, in the order asked
}

// How a JUMP of a timeline is made — a timeline's `jumpTransition`; read by every jump word (a flow's whenStopped
// 'jumpToStart' / 'jumpToEnd', whenFinished 'jumpToStart').
// The picture goes straight from where it is to that frame, standing still meanwhile. The playback's own: it shares
// nothing with a flow's TRANSITION
interface JUMP_TRANSITION {
    duration?: number;                          // ms the jump takes; 0 (default) = at once
    easing?: string | [number, number, number, number];  // its curve — the file's easing type; none = linear
}

// One SVG element
interface NODE {
    type: string;       // SVG element tag: "rect", "g", "path", "ellipse", "use", …
    id?: string;        // DOM id; required for href="#id" refs or as a binding's `element`
    [camelCaseDomKey: string]: unknown; // SVG attrs by camelCase DOM name — cx, cy, r, fill, strokeWidth, fontSize, transform, … (kebab-case is accepted too); pass-through
                        // any static value here, in `style` or in `effects` may be "=name" / "=…"
    domType?: string;   // the `type` ATTRIBUTE of the few elements that have one (feTurbulence, …):
                        // `type` is taken by the tag name, so the attribute travels here
    textContent?: string; // text content for <text>/<tspan> — always text, never a formula
    style?: { [camelCaseCssProperty: string]: string | number };   // inline declarations, camelCase like React's style prop (whiteSpace, pointerEvents); an object only
    // the normal form is the inline record { propName: ANIMATE }; the string forms
    // reference definitions.animations by name (rarely used), and can be mixed in an array
    animate?: Record<string, ANIMATE> | string | Array<string | Record<string, ANIMATE>>;
    effects?: EFFECTS;  // see "Player effects" below; JSON-only — the pre-rendered SVG export materializes these
    meta?: unknown;     // editor-only (label, shape, …); not rendered, ignored by the player
    children?: Array<NODE>; // recursive; <g>, <defs>, <symbol>, <text>, <use>, …
}

// Player effects — expanded into plain elements when the document loads
interface EFFECTS {
    // each part is animatable: raw value | {value} | {keyframes}
    transformBy?:     { translate?: [x,y], rotate?: deg, skew?: deg, scale?: [x,y], origin?: [x,y] };
    repeater?:        { copies?: number, translate?: [x,y], rotate?: deg, skew?: deg, scale?: [sx,sy] /*per-copy multiplier, compounds v^i*/, origin?: [x,y] };
    maskedBy?:        { sourceElement?: '#id',                // the element that becomes the mask
                        maskType?: 'alpha' | 'luminance',
                        maskUnits?: 'userSpaceOnUse' | 'objectBoundingBox',
                        maskContentUnits?: 'userSpaceOnUse' | 'objectBoundingBox',
                        x?: number, y?: number, width?: number, height?: number };   // mask viewport, in maskUnits
    clipPath?:        { pathData?: "M…" | ANIMATE };            // ONE animatable slot: a path string, or ANIMATE ({ value } static, { keyframes } animated)
    strokeTrim?:      { offset?: number, range?: [a,b], subPaths?: 'separate' | 'combined' };  // offset/range animatable
    clone?:           { omit?: 'translate',                   // which part of the SOURCE's own transform is left out: absent = whole element (moves with the source);
                                                              // 'translate' = stays where the <use> put it, still rotates/scales with the source ('transform' may follow)
                        sourceElement?: '#id',                // what it clones
                        retime?: { offset?: number, stretch?: number, inTime?: number, outTime?: number } };  // retime is PURE timing — Lottie's st / sr / ip / op
    fillGradient?:    GRADIENT;               // paints the fill …
    strokeGradient?:  GRADIENT;               // … or the stroke; same settings
    textPath?:        { pathData: string | Animated /*inline SVG d, static or keyframed {pathData}*/, pathOverflow?, lengthAdjust?, method?, spacing?, startOffset?, textLength? };
    text?:            { useGlyphs?: boolean };  // render text from embedded glyph outlines (definitions.fonts)
    show?:            { when: { flowSteps?: Array<{ flow: string, step: string }>,  // shown only while a step is current,
                                    timelineSegments?: Array<{ timeline?: string, segment?: string }> } };  // or this material plays (timeline none: the one with no name)
                                                     // — kept by the lowering; a pre-rendered SVG has it on the binding
    showOneChild?:    { when?: { position?: number | string | ANIMATE },   // on a group: only the child at this position is
                        options?: Array<{ element: '#id' }> };  // shown, 1 = the one on top — a number, "=name" / "=…", or
                                                     // keyframes: a sprite, each key a step; out of range — the first
                                                     // or the last; the others: opacity 0, no pointer events;
                                                     // `options`: listed by the lowering
}

// Geometry slots animate like any other slot ({value} | {keyframes});
// gradient geometry animation runs on the player's frame loop ('auto' switches to it).
interface GRADIENT {
    type: 'linear' | 'radial';
    start?; end?;                             // linear: the line the gradient runs along
    center?; radius?; focal?;                 // radial
    stops?;                                   // [{ offset, color }, …] — animated: every keyframe carries the whole list
    gradientUnits?; spreadMethod?; gradientTransform?;   // gradientTransform is static
}
```

<!-- px-check schema-block -->
```typescript
// PxPropertyAnimation — single-property animation
interface ANIMATE {
    keyframes?: Array<{
        time?: number;                        // content ms on its timeline, counted from that timeline's 0
        value?: any;                          // see "Keyframe values" below; "=name" / "=…" too
        easing?: string | [number, number, number, number] | { type: 'step' }; // named ref, cubic-bezier or a kind
        tangentOut?: [number, number];        // motion-path delta tangent at this kf
        tangentIn?:  [number, number];        // motion-path delta tangent at this kf
    }>;
    value?: any;                              // optional static baseline (rarely needed — the node's own attribute is the baseline; an SVG
                                              // file with the player inside says it here when its elements are drawn as the first frame)
    autoOrient?: boolean;                     // translate-only: rotate element to face the path tangent
    alongPathMode?: 'sampled' | 'offsetPath'; // transform-only: how a motion path is rendered — pre-sampled keyframes (default) or CSS offset-path
    // pre-processes keyframes to fill the timeline window by repeating a segment
    // true → default: repeat last segment, cycling forward
    // independent of timeline.iterations; composes as loop-within-loop
    loop?: boolean | {
        segmentCount?: number;           // intervals forming the segment; undefined = whole sequence; clamped [1, n-1]
        repeatAt?: 'start' | 'end';      // which END the repetition fills: 'end' (default, absent) = idle/outro,
                                         // 'start' = intro
        direction?: 'normal' | 'alternate'; // 'normal' (default) = cycle same direction; 'alternate' = pingpong
    };
    // what the attribute does on each of the file's timelines — one entry per timeline, by its name. A file
    // with one timeline needs no name and keeps the plain keys above; with several, every timeline has a name and every
    // keyframe list is here. On a timeline with no entry for it, the attribute has the node's own value —
    // its SHARED value (unwritten: its parent's for an inherited attribute, else the attribute's default)
    byTimeline?: Array<{
        timeline: string;                     // → animator.timelines, by name
        value?: any;                          // its LOCAL value on this timeline — static, held over the whole timeline;
                                              // with `keyframes`, the keyframes play
        keyframes?: ANIMATE['keyframes'];     // counted from that timeline's time 0
        loop?: ANIMATE['loop'];
        autoOrient?: boolean;
        alongPathMode?: 'sampled' | 'offsetPath';
    }>;
}
```

#### Requests and moments

An entry of `actions` names a **request** an event can make, in its `name` — `flow.start`,
`flow.play`, `flow.stop`, `flow.pause` (`flow.resume` is derived unless an entry names it), and the
moves from step to step. The `when…` keys say what happens at the **moments**: a flow's `whenStopped` (how every stop
looks), `whenOutOfView` (the visibility gate) and `whenIdle` (what the picture shows while off), a timeline's
`whenFinished` (what it shows once finished). A stop is both a request and a moment; the other buttons have one behaviour
each — a start always plays from the start, a play starts or carries on, a pause freezes — so they have no `when…` key;
going out of view is not a page event, so no entry names it. The entries, the state rule and the presets are on
[Playback settings & triggers](../library/playback-and-triggers.md#requests-and-moments), and so is the table of the
player's functions beside the entries that are
[the same calls](../library/playback-and-triggers.md#the-players-functions--and-the-same-calls-in-a-file).

#### Timelines, segments and flows

Two things: a **timeline** is what moves, a **flow** is when it plays. A file can hold several timelines; a timeline
holds its named parts, its **segments**. A flow holds **streams**, which play at the same time; a stream holds its
**steps**, which take turns — each plays a timeline or one of its segments (timeline first: the material is made on the
timelines, the flows are built over it). A name is unique among its siblings — a segment in its timeline, a stream in its
flow — and a step's in its whole flow, so a pointer from outside says both:
`{ "flow": "pointer", "step": "hover" }`, `{ "timeline": "grow", "segment": "idle" }`.

<!-- px-check off the lists and their references, prose -->
| List | One entry | Refers to |
|---|---|---|
| `timelines` | a time axis — one needs no `name`; with several, each has one. Its `segments`: named parts — `inTime` – `outTime`, how often each repeats and in which direction; `inTime` = `outTime` is a point, one frame held | — |
| `flows` | one complete behaviour of the file: its streams, played at the same time, and when they play: `delay`, `whenIdle`, `whenStopped`, `whenOutOfView`, `inViewThreshold`, `inViewDebounce`. One flow plays | — |
| `flows[].streams` | steps of which exactly one is current | its `initialStep` (a step's name) |
| `flows[].streams[].steps` | it plays a `timeline` — the whole of it, or one of its `segment`s —, or a `flow`; how one step hands over to the next is said by the action that asks for it (its `with.transition`) | its `timeline`, and that timeline's segments; its `flow` |
| `actions` | an entry: an action (`name` + `with`), the events that set it off (`triggers`), what must hold (`when`) | in `with`: a `flow` (a move: a `step`, or the `stream` that goes on), a `timeline` and a `segment`, or a `variable`; in `when`: the step it is limited to (`flowStep`, a pointer) or the stream whose Entry it leaves (`entry`); in a trigger: an `element` (`"#id"`) |

What plays when the page says nothing is **one flow** — every stream of it: the one `playByDefault` names
(`"playByDefault": "bell"`; a chosen flow with no step plays nothing), else the first with a step that no other flow's
step plays. The rest waits: a step plays a timeline, or the page asks — `player.playFlow(name)`, `player.playTimelines([…])`, the `flow` / `timelines`
options and props, `player.getTimeline(name).start()`, `.playSegment(segment)`, the action `timeline.playSegment`. A file
that writes no flow plays its first timeline, started by an entry of `actions`. Steps play in turns; what plays side by
side is another **stream** — a bell that follows the pointer while it rings:

```json
"flows": [ { "name": "bell", "delay": 300, "streams": [
  { "name": "pointer", "steps": [ { "name": "idle", "timeline": "grow", "segment": "rest" }, { "name": "hover", "timeline": "grow" } ] },
  { "name": "notice", "steps": [ { "name": "ringing", "timeline": "ring" } ] }
] } ]
```

A node names timelines only — `byTimeline` says what an animated value does on each timeline (its `keyframes`, from
that timeline's time 0); a file with one timeline keeps the plain `keyframes` instead. So cutting or regrouping steps
touches no node. An attribute that only LOOKS different on a timeline — no motion — says so with a local `value`
there: `{ "timeline": "dip", "value": "#1f5fbf" }`; on a timeline with no entry, the node's own (shared) value shows. A
change between two steps mixes the two values whatever they come from — keyframes, a local value or the shared one. A small file, a button that grows on hover and dips on press:

```json
{ "type": "svg", "viewBox": "0 0 200 80",
  "animator": {
    "timelines": [
      { "name": "grow", "outTime": 150, "segments": [ { "name": "idle", "inTime": 0, "outTime": 0 } ] },
      { "name": "dip", "outTime": 200 } ],
    "flows": [ { "name": "pointer", "streams": [ { "name": "main", "steps": [
      { "name": "idle",  "timeline": "grow", "segment": "idle" },
      { "name": "hover", "timeline": "grow" },
      { "name": "press", "timeline": "dip" } ] } ] } ],
    "actions": [
      { "name": "flow.goTo", "with": { "flow": "pointer", "step": "hover" },
        "triggers": [ { "event": "flowStep.finished" } ], "when": { "flowStep": { "flow": "pointer", "step": "press" } } },
      { "name": "flow.goTo", "with": { "flow": "pointer", "step": "hover" }, "triggers": [ { "event": "hoverIn" } ] },
      { "name": "flow.goTo", "with": { "flow": "pointer", "step": "idle" },  "triggers": [ { "event": "hoverOut" } ] },
      { "name": "flow.goTo", "with": { "flow": "pointer", "step": "press" }, "triggers": [ { "event": "pointerDown" } ] } ] },
  "children": [
    { "type": "rect", "id": "bg", "width": 200, "height": 80, "rx": 16, "fill": "#2a7fff",
      "animate": {
        "opacity": { "byTimeline": [
          { "timeline": "grow", "keyframes": [ { "time": 0, "value": 0.8 }, { "time": 150, "value": 1 } ] } ] },
        "fill": { "byTimeline": [ { "timeline": "dip", "value": "#1f5fbf" } ] } } } ] }
```

`byTimeline` works on a node's `animate`, in `definitions.animations` and in the animatable parameters of effects.
The schema of the whole `animator` block — `timelines`, `flows`, `playByDefault`, `actions`, `definitions`, `bindings` and `version` —
is `PxAnimatorConfigSchema`.
Every timeline here has a name, as with several timelines every one must (a timeline with no name among others still
plays, as the default one, and is reported); the one stream of the flow `pointer` starts at its first step (`idle` · `hover` · `press`).
How it plays, the moves between steps, the
checks (PX1114 – PX1116) and the accepted limits:
[Flows](../library/playback-and-triggers.md#flows--named-steps-of-the-animation); how one step hands over to the
next — a move's `with.transition`:
[Transitions between steps](../library/playback-and-triggers.md#transitions-between-steps).

**Changed.** A file of an older shape is converted when it is read — one `timeline` with `segments`, `states`, one flat
action per event, a step's `timelineOptions`, the root's `flowSteps`, a flow's own `steps` (they become its one stream).
What has no word any more is dropped, not converted: in a file stamped 1.53 or older the `stories`, a timeline's
`delay` and `when…` settings, and the entries `timeline.start` … `timeline.resume` of `actions` — a file whose only start
was `timeline.start` then starts nothing. Write them as
[the old and the new spelling](../library/troubleshooting.md#typescript) shows.

#### Why these names

<!-- px-check off naming rationale, prose -->
| Name | Why |
|---|---|
| `animator` | the one block for everything about *playing* — the `timelines` (with their `segments`), the `flows` (with their `streams` and steps) and `playByDefault`, the `actions`, and the lookup tables `definitions` / `bindings`; the drawing around it stays plain SVG |
| `timelines` | WAAPI's word for what advances the playhead (`DocumentTimeline` / `ScrollTimeline` / `ViewTimeline`): `type` picks the kind, and timing lives inside it. A list, so a second time axis is one more entry and nothing written earlier changes shape |
| `flows` · `streams` · `steps` · `segments` | plain words for a person who never heard of a state machine: a flow goes from step to step (Figma's prototypes and the no-code tools say "flow"); a stream is one of several that run side by side in it, as streams do; a segment is a named part of a timeline, as Lottie's markers. Each lives inside its owner — a timeline its segments, a flow its streams, a stream its steps — so the short words suffice inside |
| a flow's `delay` · `whenIdle` · `whenStopped` · `whenOutOfView` · `inViewThreshold` · `inViewDebounce` | two things, not three: a timeline is WHAT moves and how it runs, a flow is WHEN it plays — so every key that says when stands on a flow, and none on a timeline. Not on a stream either: a click, a stop and the edge of the screen are about the whole picture, and two streams answering one click apart would drift apart. The same timeline can play at once in one flow and after a delay in another. The page says the six in `timelineOptions`, beside the timeline's own: page code corrects "how it plays" in one place |
| `name` | the handle and the name a person reads — unique among its siblings, what others refer to: `id` stays the elements' alone, the one handle that reaches the page as `#id`. A reference to an element has a hash (`"#ball"`), every other reference is the bare name |
| `{ flow, step }` · `{ timeline, segment }` | a step's name is unique in its flow, a segment's in its timeline — duplicating a flow or a timeline keeps the names inside — so a pointer from outside says the owner and the item. A step's name is unique across the streams of its flow, so a pointer needs no stream: `flow.goTo` says a step, and the step says which stream moves |
| `playByDefault` | what plays when the page says nothing is ONE choice, said once at the root — not an exception mark on each thing left out, which a reader would have to look for on every flow and timeline. A flow's name and nothing else: what plays at the same time is inside the flow, so there is no other kind of thing to choose. Not written, the first flow plays: a file with one needs no choice |
| several `streams`, never several playing flows | in turns and side by side are two jobs, and the file says each in one place only: a stream plays its steps in turns, a flow plays its streams side by side. An arrow (`flow.goTo`, `flow.next`) always means "one of" — nobody has to ask whether two arrows from one step split the flow in two |
| `byTimeline` | what an attribute does on a timeline — a timeline's name is unique, so nothing else is needed; the node names timelines only, never a step |
| `type: 'scroll'` | one question — who moves the playhead, the clock (`time`) or the scrolling (`scroll`). One scroll type, not CSS's two (`scroll()` / `view()`): GSAP, Motion and anime.js have one "scroll" too, with an option for what is measured — here `follows` |
| `follows` | says what the playhead follows, in the words you would say aloud; the ending of the value says what is measured — `thisDomElement` · `parentDomElement` · `pageDomElement` follow where an element is on the screen, `pageScroll` · `containerScroll` how far something is scrolled. One key, not several that have to agree; `selector` says plainly that the element is named by a CSS selector in the page — `element` names an `#id` inside the document |
| `firstFrameWhen` / `lastFrameWhen` | two frames tied to two moments, with the scrolling moving the playhead between them — not `start…` / `end…`, which read as a clock that begins to play; `firstFrame` is already a word of the format (`whenIdle: 'firstFrame'`) |
| `appears` · `halfIn` · `fullyIn` · `centered` · `startsToLeave` · `halfOut` · `gone` | the moments of an element crossing the screen, as you would say them; they adapt to the size exactly as CSS's range names do (`cover` 0 %, `entry` 50 % and 100 %, `cover` 50 %, `exit` 0 % and 50 %, `cover` 100 %), which need the spec to read — `contain` even means two things, for an element smaller or taller than the screen |
| `domElement` / `screen` · `scrolled` · `scrolledBy` | an exact place names both sides — a line of the element at a line of the screen — because GSAP (`"top bottom"`), Motion (`"start end"`) and anime.js (`"bottom top"`) each put a bare pair in a different order. `domElement`, not `self`: with `parentDomElement` or `pageDomElement` the line belongs to that other element. `scrolled` is how far everything is scrolled, a share; `scrolledBy` a distance from the first frame, px |
| `holdOnScreen` | the element stays on screen while the page scrolls on — one key that needs no other beside it; `forScreens` says the unit, `at` where it stays |
| `vertical` · `horizontal` | plain directions, not CSS's `block` · `inline` · `x` · `y`; no `axis` still means the way the page scrolls |
| `actions` | ONE list for everything that happens on an event — an entry's `name` is the request, its `triggers` what makes it; a step's end is one more event (`flowStep.finished`), not a second place. A list of entries, not a map by action: one shape for every entry, and what it acts on is a reference, not a made-up key |
| `name` · `with` · `triggers` · `when` | an entry reads in three parts — what, set off by, only when; in one flat object a reader could not tell an argument from an event's field. `name`, not `action` — `actions › action` said the word twice; `with`, what the function is given, as an event's own `with` is what it carries; `when`, what must hold — one object, as `with` is. One entry with several triggers is one arrow in a graph |
| `whenStopped` · `whenOutOfView` | what a flow does by itself at a moment is a plain key of it, in the family of `whenIdle` and a timeline's `whenFinished` — `when` + the moment |
| `when.flowStep` | the arrow of a state machine starts at a state — it names where an entry waits; a click that means "open" at one step and "close" at another is two plain entries. One pointer, `{ flow, step }`: an entry is one connector, one arrow from one step — from several steps, an entry each. An element's `effects.show` keeps a list: `when.flowSteps` — shown in any of them |
| `when.entry` | Entry is where a stream stands before its first step, as in a state machine; it is no step, so it has a pointer of its own, `{ flow, stream }`, and no name a step could take |
| `flow` on a step | the same word as in an action's `with`: a step plays a timeline or a flow, and a flow in a flow is the flow itself, by its name — not a copy, not a second kind of thing |
| `flowStep.started` · `flowStep.finished` | a bare word comes from outside, a dotted name is the animation's own — and it says WHAT started or finished |
| `segment` | a step plays its timeline whole, or one named part of it; the segment says from where to where and how. An entrance or an exit is a step of its own, with an entry at its end — no second kind of part |
| `transition` | how one step hands over to the next needs both of them, so it is the connector's — a move's `with`, the page call's argument — and only there: what a change does is read where the change is asked for, with no default on the flow or on a step |
| `starts` · `duration` · `easing` · `sameAttribute` · `previousStep` · `nextStep` · `nextStepStartsAt` · `ifInterrupted` | the object reads in the order things happen — when it starts, the blend, what each step does meanwhile, what another request does; `previous` / `next` always come with `Step`, so a value never stands for a step by itself. `duration`, not `overlap`: every other tool calls it so, and where the time sits follows from `starts` |
| `jumpTransition` | named after the words that read it — every `jumpTo…` word (`whenStopped: 'jumpToStart' | 'jumpToEnd'`, `whenFinished: 'jumpToStart'`); a type of its own, the playback's: a jump has one picture, nothing to mix or to keep playing, so it shares nothing with a flow's `transition` |
| `initialStep` | the start is said once, on the parent, the stream — as dotLottie's, XState's and SCXML's `initial`; with none, SCXML's rule too — the first in order |
| `flow.start` · `flow.play` · `flow.stop` · `flow.pause` · `flow.resume` | an action names the BUTTON an event presses — a verb and the noun it acts on, the same five words as the handle's methods: `flow.start` ↔ `player.getFlow().start()`. The noun is the flow, because when something plays is a flow's business; `with` may name which `flow` — never a stream of it, a flow starts and stops as a whole. One family, so `flow.resume` cannot be read as "start again". `start` always means from the start; `play` is the media word for "start, or carry on" |
| `variable.set` | the same `<noun>.<verb>`; `with` takes the two things the page's call takes, `player.variables.set(name, value)` |
| `whenFinished` | nobody presses the end of the playback — the clock gets there — so its rule is a timeline key, not a button; it pairs with a flow's `whenIdle` and names the state it governs: the playback is `finished`, and the key says only what the picture shows |
| `whenOutOfView` | names the condition in the words `inViewThreshold` / `inViewDebounce` already use; `suspend` asked "suspended by what?". Its values are state words — `pause`, `stop` — because the gate presses the real buttons |
| `whenIdle` | it governs the whole state with no playback — after a move back to the start too, not only before the first start — and `idle` is WAAPI's word for exactly that state (`playState: idle`); the playback's readout says `off` (`timeline.getState()`), the key keeps WAAPI's word; `showWhenStopped` read as played-then-stopped, `beforeStart` as "the first start only" |
| `actions` absent ≡ `[]` | a default nobody wrote is a guess, and an absent block meaning something other than an empty one trapped every merge patch and hand edit; a file that plays by itself has a `flow.start` entry on `load` — always written, never implied |
| `flow.goTo` · `flow.next` · `flow.previous` | the same `<noun>.<verb>` as the playback actions and the page's call (`player.getFlow('pointer').goTo('hover')`); every move names its flow — and a next or a previous its `stream`, when the flow has several |
| `timeline.playSegment` | the page's call on a timeline's handle, `player.getTimeline(t).playSegment(s)` — Lottie's "play a marker"; it names a timeline and one of its segments |
| `jumpToStart` · `animateToStart` · `jumpToEnd` · `animateToEnd` · `animateToEndAndBack` | move words: one destination word and one manner word say what a reader had to look up — "reset to where?", "rewind how?", "complete what?". They move only the picture — a stop that goes to the end leaves the playback `finished`, and `whenFinished` applies |
| `inTime` / `outTime` | the editor's in and out points — positions in the CONTENT, not in the playback (a playback with `iterations: 3` has one `outTime` and three passes); not `startTime` / `endTime` |
| `playbackSpeed` | a factor where 2 is faster, as every player spells speed (lottie-web `setSpeed`, WAAPI `playbackRate`, GSAP `timeScale`): it needs no knowledge of the content's length. `playback…` because "playback speed" is how media players say it, and the handle's family reads the same (`timeline.getDurationAtSpeed()`, `timeline.getCurrentTimeAtSpeed()`) |
| `currentTime` · `smoothing` | WAAPI's word for where the playhead stands, and the handle's (`timeline.setCurrentTime(ms)`); `smoothing` is a scroll timeline's key with the same meaning — how long the playhead takes to catch up |
| `clone.omit` | subtractive on purpose — the choice is which layer of the source's own transform the clone leaves out, and the ladder may grow (`transform`); `omit` is TypeScript's word for exactly that operation (`Omit<T, K>`), read right by every TS developer, and it grows into a list |
| `retime.offset` / `inTime` / `outTime` | a window is two named points everywhere else in the format (the timeline's `inTime` / `outTime`, a scroll timeline's `firstFrameWhen` / `lastFrameWhen`) — tuples are for vectors and points; `offset`, not `start`, because that word reads as a button. Lottie's layer `st` / `ip` / `op` in the timeline's own words |
| `iterations` / `iterationDirection` | WAAPI's words and values; `iteration` in front because the direction is per iteration — a scroll timeline has an axis direction of its own |
| `engine: 'native'` | platform-neutral: the browser's Web Animations API on the web, the platform's own driver elsewhere — React Native accepts the key and ignores it. `engine`, not `mode`: it selects HOW attributes get updated, not what you see |
| `load` | not `ready`: the gate is a condition on every driver, so `load` is the event as it is; `ready` would read as the gate's answer |
| `element` · `sourceElement` | one of the file's own elements, always an `#id`, never a CSS selector — a binding's and a trigger's `element`, an effect's `sourceElement`: players mint fresh ids and remap an `#id`, a raw selector could not be remapped. The page's elements are spelt apart (`…DomElement`, `selector`), so `element` never means two things |
| `version` | not `schemaVersion`: inside `animator` the word already says whose version it is, and the three-part number is this format's own, not semver |

**Changed — the words an older file uses.** Code that writes or reads files of an older version needs them; the spelling
side by side is in [Troubleshooting](../library/troubleshooting.md#typescript), every step in
[Schema changes](../schema-changes.md).

<!-- px-check off older spellings, prose -->
| Today | Before | Changed in |
|---|---|---|
| `timelines` | one `timeline` object | 1.28 |
| a stream that is a timeline, `{ "timeline": "dive" }` | a stream whose only step played it | 1.58 |
| a flow's `streams`, each with its `steps` | a flow's own `steps` · before that the root's `flowSteps` | 1.54 · 1.35 |
| `delay` · `whenIdle` · `whenStopped` · `whenOutOfView` · `inViewThreshold` · `inViewDebounce` on a flow | the same keys on a timeline | 1.54 |
| `name` on a timeline, a flow, a step | `id` | 1.35 |
| `playByDefault`, a flow's name | an object — a story, a flow or a timeline · before that `parked: true` on everything that should not play | 1.54 · 1.47 |
| `type: 'scroll'` with `follows` · `selector` | two types, `scroll` and `view`, with `source` and `subject` | 1.28 |
| `firstFrameWhen` · `lastFrameWhen` | `range.start` · `range.end`, each a `phase` and a `fraction` | 1.28 |
| `holdOnScreen` | `pin`, with `subject: 'parent'` and a `contain` range beside it | 1.28 |
| `axis: 'vertical'` · `'horizontal'` | `block` · `inline` · `x` · `y` | 1.28 |
| `actions`, a list | `actionTriggers` · before that a map by action | 1.29 · 1.28 |
| an entry's `name` · `with` · `triggers` · `when` | one flat object per event | 1.33 |
| `flow.start` · `flow.play` · `flow.stop` · `flow.pause` · `flow.resume` | `timeline.start` … `timeline.resume` · before the dotted names `start` · `stop` · `pause` · `resume` | 1.54 · 1.24 |
| `whenStopped` · `whenOutOfView` | `timeline.stop` · `outOfView` in a timeline's `actions` block · before that `suspend` for the second | 1.29 · 1.13 |
| `whenOutOfView: 'stop'` | `jumpToStart` | 1.26 |
| `whenFinished` | `atEnd` · before that `actions.finish` | 1.26 · 1.24 |
| `whenIdle` | `showWhenStopped` · before that `beforeStart` | 1.19 · 1.15 |
| `jumpToStart` · `animateToStart` · `animateToEnd` | `reset` · `rewind` · `stop.completeIteration` | 1.23 |
| `when.flowStep`, one pointer | `when.flowSteps`, a list · before that `from` | 1.38 · 1.33 |
| `flowStep.finished` | `finished` | 1.33 |
| a stream's `initialStep` | a flow's `initialFlowStep` · before that `initial: true` on a step | 1.35 · 1.33 |
| a step's `segment`, a name | the ranges on the step itself · an `inTransitionSegment` · `outTransitionSegment` beside it | 1.35 · 1.37 |
| a move's `transition` | a flow's `transition`, a step's `whenLeaving` | 1.37 |
| a segment's speed and end: its timeline's | its own `playbackSpeed`, `whenFinished`, `jumpTransition` | 1.46 |
| `playbackSpeed` | `playSpeed` · before that `playDuration`, the ms of one pass | 1.22 · 1.16 |
| `"=size"` · `"=size / 2"` | `var(size)` · `calc(size / 2)` | 1.48 |
| `player.pointer[0]` · `player.pointer[1]` | `player.pointer.x` · `player.pointer.y` | 1.48 |
| `effects.show` · `effects.showOneChild` | `showIn` · `showOneOf` | 1.33 |
| `showOneChild.when.position`, from 1 at the top | `when.index`, from 0 at the bottom | 1.44 |
| `clone.omit` | `without` | 1.20 |
| `retime.offset` · `inTime` · `outTime` | `start` · `timeCrop: [a, b]` | 1.21 |
| `element` · `sourceElement` | `target` · `source` | 1.28 |

### HTML around SVG

The root may be an HTML element instead of `svg`: a small page — headings, text, layout — with one or more
`svg` drawings inside it. Elements are **HTML outside `<svg>` and SVG inside it**: the player creates them in the
matching namespace, a node without `type` is a `div` outside and a `g` inside. The animator, bindings and
`animate` work the same; animate HTML elements through properties that apply to them (CSS ones in `style`).
Tags that load or run other content (`script`, `iframe`, `object`, `embed`, `link`, `meta`, `base`, `frame`) are
never rendered.

```json
{
  "type": "div",
  "style": { "textAlign": "center" },
  "animator": { "timelines": [ { "outTime": 1000 } ] },
  "children": [
    { "type": "h1", "textContent": "Hello, world!" },
    { "type": "svg", "viewBox": "0 0 400 400", "width": 300, "height": 300,
      "children": [{ "type": "circle", "cx": 200, "cy": 60, "r": 40,
        "animate": { "cy": { "keyframes": [{ "time": 0, "value": 60 }, { "time": 1000, "value": 320 }] } } }] }
  ]
}
```

### The document root

<!-- px-check schema PxDocumentSchema -->
| Field | Type | Meaning |
|---|---|---|
| `type` | string — usually `"svg"` | required — the root element's tag. `"svg"` for a drawing; an HTML tag such as `"div"` for a page that wraps one or more `svg` children (see [HTML around SVG](#html-around-svg)) |
| `id` | string | the element's identifier — it becomes the DOM id, and other elements and effects reference the element by it ([documents without `children`](#animating-a-pre-rendered-svg) rely on these references) |
| `viewBox` | string | the drawing's coordinate space, exactly as in SVG — e.g. `"0 0 700 380"` means "the drawing spans 700 × 380 units" |
| `width` · `height` | number or string | how big the drawing appears on the page — the same `width` / `height` you would put on an `<svg>` tag. Write a plain number (`400`) for pixels, or a string for anything with a unit: `"32px"`, `"100%"` | <!-- px names=width,height -->
| `animator` | object | the playback settings — the window, loops, triggers, etc — see [Playback settings](../library/playback-and-triggers.md) and [Definitions](#definitions--animatordefinitions) |
| `children` | array of element objects | the nested SVG children tree |
| `animate` · `effects` · `style` · `meta` · `textContent` · `domType` | as on any node | the root `<svg>` is a node too — every [node key](#nodes) applies to it | <!-- px names=animate,effects,style,meta,textContent,domType -->
| `preserveAspectRatio` | string | SVG's own: how the `viewBox` fits the box. Absent (`"xMidYMid meet"`): whole and centred, its shape kept. `"none"`: **stretched** to the box — a line as tall as the page, a light as wide as it. A shape's stroke stretches with it; `"vectorEffect": "non-scaling-stroke"` on the shape keeps its width and its dashes | <!-- px skip -->
| any SVG attribute | string or number | any other key is passed through to the rendered `<svg>` as an SVG attribute (`fill`, `style`, …) | <!-- px skip -->

### Nodes

Every element of the SVG tree is written as a JSON object, called a **node**. The `type` key
holds the tag name (`"rect"`, `"circle"`, `"path"`, …), the element's SVG attributes are
ordinary keys next to it, and three optional keys can be added: `children` (the element's
child elements), `animate` (its animation) and `effects` (its effects):

```js
// A plain SVG <rect>, written as JSON
{ "type": "rect", "id": "box", "x": 10, "y": 10, "width": 80, "height": 40, "rx": 6, "fill": "#6366f1",
  // ADDED: the rect's animation — keyframes for its opacity
  "animate": { "opacity": { "keyframes": [ { "time": 0, "value": 0 }, { "time": 500, "value": 1 } ] } } }
```

<!-- px-check schema PxNodeSchema -->
| Field | Meaning |
|---|---|
| `type` | the SVG tag: `rect`, `circle`, `ellipse`, `line`, `path`, `g`, `text`, `tspan`, `use`, `symbol`, `defs`, `image`, `mask`, `clipPath`, `linearGradient`, `radialGradient`, `stop`, `pattern`, `marker`, `filter` and the `fe*` primitives, … |
| `id` | DOM id — required when something references the element (`href="#id"`, `maskedBy`, a binding's `element` — references are always `#id`-spelled, record keys included). When the player creates the DOM elements, it replaces every id with a fresh one (that is how several copies of one file coexist on a page), so ids need only be unique within the file |
| `children` | nested nodes |
| `animate` | this node's animations — [below](#animating--the-animate-channel) |
| `effects` | this node's effects — [Player effects](#player-effects) |
| `style` | inline style declarations — an object of camelCase CSS property → value, like React's `style` prop (`whiteSpace`, `pointerEvents`); an explicit attribute on the node wins |
| `textContent` | text content of `<text>` / `<tspan>` — always drawn as written, never a [formula](#formulas) |
| `domType` | the `type` **attribute** of the few elements that have one (`feTurbulence`, `feColorMatrix`, …) — `type` itself is taken by the tag name; the player writes it back as `type` |
| `meta` | editor-only data (labels, shape presets, applied effects). Players ignore it, so if the file will only ever be played — never edited in the editor again — this key can be removed — [Editor meta and applied effects](#editor-meta-and-applied-effects) |
| any other key | an SVG attribute | <!-- px skip -->

**Attribute names are the camelCase DOM names** — the spelling React uses for SVG
(`strokeWidth`, `fontSize`, `viewBox`, `clipPath`): that is what the editor writes and what every
example here uses. The player renders them to the standard SVG attribute (`stroke-width`), and
accepts that kebab spelling on the way in as well. `style` keys follow the same rule — camelCase CSS
property names, as in React's `style` prop (`whiteSpace`, `pointerEvents`, `mixBlendMode`).

**Values the format defines are camelCase too** — `alternateReverse`, `fullyIn`, `offsetPath`,
`userSpaceOnUse` — even the ones taken from CSS or Web Animations: the players spell them the
browser's way only where they hand them over. Attribute and `style` *values* are not the format's own
words; they are written as the DOM takes them (`fill: 'none'`, `whiteSpace: 'pre-wrap'`).

**Static values** are typed: numbers (`opacity: 0.5`), number lists (`strokeDasharray: [16,
16]`), strings (`fill: "#33b366"`, `viewBox`), a transform written as an **object with one key per part** (`transform:
{ translate: [10, 10], rotate: 45 }`) or an SVG transform string. Note that a static
attribute value is written exactly the same way as a keyframe's `value` for that attribute —
learn one way of writing values and you know both.

**Reserved keys** — `type`, `children`, `animator`, `animate`, `effects`, `meta` and
`textContent` never reach the DOM as attributes: they are instructions for the player, which
turns them into other things — the element itself, its child elements, its text, its
animation.

One name clashes with this rule. A few SVG filter elements (such as `<feTurbulence>`) have an
attribute that is itself called `type` — but in a node, the `type` key is already taken by
the tag name. For these elements, write the attribute under the name **`domType`** instead;
when the player creates the element, it turns `domType` back into a real `type` attribute:

```js
// In SVG this would be:  <feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="2" />
{ "type": "feTurbulence", "domType": "fractalNoise", "baseFrequency": 0.05, "numOctaves": 2 }
```

##### Text

Text nodes carry their content in `textContent`, not as children:

```json
{ "type": "text", "x": 20, "y": 40, "fill": "#111", "fontSize": 18, "textContent": "Hello",
  "children": [ { "type": "tspan", "dy": 20, "textContent": "second line" } ] }
```

With `effects.text.useGlyphs: true` the text renders from glyph outlines embedded in
`definitions.fonts` — no font needed on the viewer's machine (the editor embeds them for you).

### Animating — the `animate` channel

A node animates through its `animate` map — one entry per attribute, each holding that
attribute's keyframes:

```js
// Three attributes of one element, each animated on its own channel
"animate": {
  "opacity":   { "keyframes": [ { "time": 0, "value": 0 }, { "time": 1000, "value": 1 } ] },
  "fill":      { "keyframes": [ { "time": 0, "value": "#3b82f6" }, { "time": 1000, "value": "#ec4899" } ] },
  "transform": { "keyframes": [ { "time": 0, "value": { "rotate": 0 } }, { "time": 1000, "value": { "rotate": 360 } } ] }
}
```

**Before it plays, and after a jump back to the start, an element shows its static attributes.** An animated
attribute that has no static value beside it rests on its **first frame** — the player fills
that value in as if you had written it. So the ellipse below sits at `139, 163` before anything
starts it, not at the origin, even though it states no `transform` of its own; and the
editor always writes the static value out explicitly (`"transform": { "translate": [139, 163] }`
next to the keyframes), so its files carry it either way. To rest somewhere *other* than the
first frame, write the static attribute yourself — an authored value is always left alone.

```js
{ "type": "ellipse", "rx": 64, "ry": 64,
  "animate": { "transform": { "keyframes": [
    { "time": 0,    "value": { "translate": [139, 163] } },
    { "time": 1000, "value": { "translate": [139, 310] } } ] } } }
```

That is the usual form: an object with one entry per animated attribute. There are also
shorthand forms, all built on **named animations** — animations defined once in
`definitions.animations` ([below](#definitions--animatordefinitions)) and reused by name:

```js
// One named animation, by itself
"animate": "fadeIn"

// Several named animations at once
"animate": ["fadeIn", "spin"]

// Named animations mixed with an ordinary inline one
"animate": ["fadeIn", { "r": { "keyframes": [ { "time": 0, "value": 20 }, { "time": 1000, "value": 30 } ] } }]
```

**An attribute holds a plain value; its keyframes stand under `animate`.** A setting of a
[player effect](#player-effects) has no such second place, so it holds either, in one of these forms:

```js
{ fill: '#3b82f6' }                                                         // an attribute — always the value itself

{ effects: { repeater: { rotate: 30 } } }                                   // an effect's setting: 1. the value — static
{ effects: { repeater: { rotate: { value: 30 } } } }                        // 2. {value} — static, the same thing
{ effects: { repeater: { rotate: { keyframes: [ … ] } } } }                 // 3. {keyframes} — animated
```

##### Property animation

<!-- px-check schema PxPropertyAnimationSchema -->
| Field | Type | Meaning |
|---|---|---|
| `keyframes` | array | the keyframes — on the default timeline (the one with no name, or the file's only one); they may stand beside `byTimeline` |
| `value` | same as a keyframe's `value` ([Keyframe values](#keyframe-values)) | optional static baseline (rarely needed — the static attribute on the node is the baseline) |
| `loop` | `true` or object | this one property repeats on its own, independent of the whole document's `iterations` — [Per-property loops](#per-property-loops) |
| `autoOrient` | boolean | translate animations with tangents: rotate the element to face the path — [Motion along a path](#motion-along-a-path) |
| `alongPathMode` | `sampled` (default) · `offsetPath` | transform only: how a motion path is rendered — as pre-sampled keyframes, or as CSS `offset-path` |
| `byTimeline` | array of `{ timeline, value?, keyframes?, loop?, autoOrient?, alongPathMode? }` | what the attribute does on the file's named timelines, one entry each (`PxTimelineTrack`): its keyframes, or its local `value` there — [Timelines, segments and flows](#timelines-segments-and-flows) |

##### Keyframes

<!-- px-check schema PxKeyframeSchema -->
| Field | Type | Meaning |
|---|---|---|
| `time` | ms | content time on the timeline it plays on, counted from that timeline's `0` |
| `value` | depends on the property — [Keyframe values](#keyframe-values) | the property's value at this time; it may be a [formula](#formulas) — `"=brand"` |
| `easing` | `[x1, y1, x2, y2]`, `{ "type": "step" }` or a name | how the value moves **from this keyframe to the next one**: a cubic-bezier curve, a step (holds, then jumps), or the name of one defined in `definitions.easings` |
| `tangentOut` · `tangentIn` | `[dx, dy]` | spatial tangents for motion along a path (translate only), relative to this keyframe's position | <!-- px names=tangentOut,tangentIn -->

Every keyframe key has exactly one spelling — there are no short aliases such as `t` / `v`.

##### Keyframe values

<!-- px-check off keyframe value shapes, prose -->
| Property kind | `value` | Example |
|---|---|---|
| a single number (`opacity`, `r`, `strokeWidth`, `rotate`, …) | number | `0.5` |
| a list of numbers (`strokeDasharray`, `scale`, `translate`) | number array | `[80, 40]` |
| color (`fill`, `stroke`, `stopColor`, …) | CSS color string (or an RGBA number array) | `"#ec4899"` |
| unified `transform` | an object with one key per transform part — `translate`, `rotate`, `scale`, `skew`, `origin` | `{ "translate": [8, 4], "rotate": 90, "scale": [2, 2] }` |
| path `d` | `{ "pathData": "M…" }` (a bare `"M…"` string is also accepted); the commands `M`, `L`, `C` and `Z` only, absolute — any other is warned as [PX1117](../diagnostics.md#what-the-document-says) | `{ "pathData": "M0,0 L50,0 L50,50 Z" }` |
| gradient `stops` (inside gradient effects) | array of `{ offset, color }` — each keyframe's value is the complete stop list, every stop with its position and color at that moment | `[{ "offset": 0, "color": "#3b82f6" }, { "offset": 1, "color": "#ec4899" }]` |

##### Easing

Easing controls the pace of the change between two keyframes — for example start fast and
slow down towards the end. It is written on the keyframe where the movement begins and
applies to the movement from that keyframe to the next.

Give it a cubic-bezier curve directly:

```json
{ "time": 0, "value": 0, "easing": [0.33, 0, 0.67, 1] }
```

Or give it a name — the named curve must then be defined in `animator.definitions.easings`
of the same document:

```js
// on the keyframe
{ "time": 0, "value": 0, "easing": "smooth" }

// at the document root
"animator": {
  "definitions": { "easings": { "smooth": [0.42, 0, 0.58, 1] } }
}
```

A keyframe with no `easing` gets linear movement: the value changes at a constant, even pace
all the way to the next keyframe.

Or make it a step: the value holds until the next keyframe, then jumps to it — no
movement in between; a segment that ends on that next keyframe rests on the value before it. Every property can step;
`PxEasingType` lists the kinds. The type of an easing is `PxEasing`
(`PxEasingSchema`) — a curve, or a `PxStepEasing` (`PxStepEasingSchema`).

```json
{ "time": 0, "value": 0, "easing": { "type": "step" } }
```

##### Per-property loops

A property can repeat part of its own keyframes to fill the timeline's window (`outTime`), independently of
the document's `iterations`:

```json
"transform": { "keyframes": [ { "time": 0, "value": { "rotate": 0 } }, { "time": 1000, "value": { "rotate": 360 } } ], "loop": true }
"r":         { "keyframes": [ { "time": 0, "value": 20 }, { "time": 500, "value": 24 }, { "time": 1000, "value": 20 } ],
               "loop": { "segmentCount": 1, "repeatAt": "end", "direction": "alternate" } }
```

<!-- px-check schema PxLoopSchema -->
| Field | Meaning |
|---|---|
| `segmentCount` | how big the repeated piece is, counted in **intervals** — an interval is the stretch between two neighbouring keyframes. By default the whole sequence repeats; `"segmentCount": 1` repeats only one interval — the last one with `repeatAt: "end"`, the first one with `repeatAt: "start"`. In the example above, the radius `r` has three keyframes (two intervals), and only its second half — the shrink back from 24 to 20 — keeps repeating |
| `repeatAt` | which end of the timeline the repetition fills. `"end"` (default): the animation plays through once, then the **last** intervals repeat until the document's duration is used up — e.g. a character lands and then keeps breathing. `"start"`: the **first** intervals repeat first, and the rest of the keyframes play at the end — e.g. a logo pulses for a while and then settles |
| `direction` | `"normal"` (default) replays in the same direction; `"alternate"` ping-pongs |

`loop: true` = repeat the whole sequence, after, forward.

### Transforms

Animate every part together as **one** `transform` property. Each keyframe's value is an
object holding all the parts — `translate`, `rotate`, `scale` — side by side:

```js
// One transform property; every keyframe carries all the parts together
"animate": { "transform": { "keyframes": [
  { "time": 0,    "value": { "translate": [0, 0],   "rotate": 0,  "scale": [1, 1] } },
  { "time": 1000, "value": { "translate": [80, 40], "rotate": 90, "scale": [1.5, 1.5] } }
] } }
```

<!-- px-check schema PxTransformPartsSchema -->
| Part | Type | Notes |
|---|---|---|
| `translate` | `[x, y]` | how far to move along x and y — plain numbers in the drawing's coordinates (the `viewBox` space) |
| `rotate` | number | degrees |
| `skew` | number | skewX degrees, composed between rotate and scale |
| `scale` | `[sx, sy]` | multipliers: `1` = unchanged, `2` = double size, `0.5` = half |
| `origin` | `[x, y]` | pivot for rotate / skew / scale — only meaningful alongside one of them |

The parts are applied in this order: `translate · +origin · rotate · skewX · scale · −origin`.

The same kind of object is also the preferred way to write a **static** `transform`
attribute (`"transform": { "translate": [100, 100], "rotate": 45 }`); an ordinary SVG
transform string is accepted too.

An element has one `transform` attribute, so its static and its animated transform are put together **part by part**:

- a part the keyframes do not set keeps its static value — `transform: {rotate: 45}` and keyframes of `translate`
  alone slide the element *while it stays rotated*;
- a part the keyframes set replaces the static one, it is not added to it: with a static `translate` and keyframes of
  `translate` the static one is never seen while it plays. Put a fixed placement on a wrapping `<g>` instead.

All parts share one set of keyframes, so they run on one schedule; to give each part its own timing, use the
[`transformBy` effect](#8--transformby).

> **Deprecated:** the per-key form (`animate: { translate: {…} }`, one channel per part) is
> still READ — files migrated from older versions carry it — but it is no longer the way to
> write documents, and the player warns about it
> ([PX1107](../diagnostics.md)): two per-key channels on one node are last-write-wins,
> each writing the whole `transform`. Spell the pose as `animate.transform` record keyframes;
> parts that need their own timing belong in the [`transformBy` effect](#8--transformby).

### Motion along a path

Translate keyframes can carry Bézier tangents; the element then moves along the curve, and
`autoOrient` turns it to face the direction of travel:

```js
"animate": { "transform": {
  // The element turns to face its direction of travel
  "autoOrient": true,
  "keyframes": [
    // The tangents bend the straight line between the keyframes into a curve
    { "time": 0,    "value": { "translate": [30, 150] },  "tangentOut": [46, -80] },
    { "time": 3000, "value": { "translate": [270, 150] }, "tangentIn":  [-46, -80] }
  ]
} }
```

The tangents are the Bézier control points of the curve, written relative to their keyframe's
own position (like the handles of a pen tool).

### Shape morphing — animating a `<path>`'s outline

A path's shape is its `d` attribute — a string of drawing commands. Animate `d` and the
shape morphs from one form to the next. One rule: every keyframe's path must have the
**same number of points** (in the example below, both shapes have four). Paths drawn in the
editor get this right automatically:

```js
{ "type": "path", "fill": "#f59e0b", "d": "M-50,0 L0,-50 L50,0 L0,50 Z",
  // The diamond morphs into a square — both shapes have four points
  "animate": { "d": { "keyframes": [
    { "time": 0,    "value": { "pathData": "M-50,0 L0,-50 L50,0 L0,50 Z" } },
    { "time": 2000, "value": { "pathData": "M-50,-50 L50,-50 L50,50 L-50,50 Z" } }
  ] } } }
```

Morphing runs on the player's frame loop (`engine: 'auto'` switches to it automatically).

### Compiled animation — the low layer

Before it plays a document, the player LOWERS every `animate` entry to its **compiled** form, and
the result stays a valid document of this format — the same keyframe keys, the values typed by a
`kind`, and nothing left to resolve:

```js
"fill": { "keyframes": [ { "time": 0, "value": "#ff0000", "easing": "smooth" }, { "time": 400, "value": "#0000ff" } ], "loop": true }   // authored
"fill": { "kind": "color", "keyframes": [ { "time": 0, "value": [1, 0, 0, 1], "easing": [0.42, 0, 0.58, 1] }, … ] }                    // compiled
```

- **All authored or all compiled.** An entry with a `kind` is compiled through and through; an entry
  without one is authored. A compiled kind with authored values (`"kind": "color"` holding `"#ff0000"`)
  is not valid.
- **Explicit.** `time` is required; `easing` is a resolved curve, never a name; there is no `loop`
  (it is expanded into keyframes over the window). Times are content ms, like the authored ones.
- **Per engine.** For the native engine a motion path is sampled into plain `transform` keyframes;
  for the frame loop it keeps its tangents and `autoOrient`, and is evaluated each frame.
- **Who writes it.** The player, in `prepareDocument`'s `plain` stage. The editor reads a compiled
  entry back as its authored form and never writes one.

<!-- px-check off compiled kinds, prose -->
| `kind` | `value` | Extra |
|---|---|---|
| `number` | a number | `unit` — the unit every authored value carried (`"20%"` → `20` with `"unit": "%"`) |
| `percent` | a 0..1 number, written as a percentage (`offset-distance`) | |
| `rotate`, `skew` | a number (degrees) | |
| `color` | `[r, g, b, a]`, every channel 0..1 — always four | |
| `path` | `{ "paths": [ { "v", "i", "o", "c" } ] }` — the parsed bezier paths of `d` | |
| `transform` | a parts record | keyframe `tangentIn` / `tangentOut` and `autoOrient` — a motion path the frame loop evaluates |
| `numberList`, `translate`, `scale` | an array of numbers | |
| `discrete` | a string — switches at the half, never blends (`url(#a)`, `none`, …) | |

`isCompiledAnimation(entry)` tells the two forms apart; `PxAnyPropertyAnimationSchema` validates an
entry of either form (`PxAnyPropertyAnimation`), `PxCompiledAnimationSchema` the compiled one alone
(`PxCompiledAnimation`, its keyframes `PxCompiledKeyframe`). A compiled colour is a `PxRgba`
(`PxRgbaSchema`), a resolved easing a `PxCubicBezier` (`PxCubicBezierSchema`).

### Definitions — `animator.definitions`

`animator.definitions` is where things are **defined once, under a name, and used in many
places by that name** — instead of repeating the same easing curve or the same animation on
every element that needs it:

```json
"definitions": {
  "easings":    { "smooth": [0.42, 0, 0.58, 1] },
  "animations": { "fadeIn": { "opacity": { "keyframes": [ { "time": 0, "value": 0 }, { "time": 2000, "value": 1 } ] } } },
  "fonts":      { "Roboto": { "fontFamily": "Roboto", "fontStyle": "", "ascent": 928, "unitsPerEm": 1000,
                              "glyphs": { "H": { "width": 722, "pathData": "M100,0L100,-722L190,-722L190,-400L532,-400L532,-722L622,-722L622,0L532,0L532,-320L190,-320L190,0Z" } } } }
}
```

<!-- px-check schema PxDefinitionsSchema -->
| Field | What it holds | How an element uses it |
|---|---|---|
| `easings` | named easings — curves, or a kind such as `{ "type": "step" }` | a keyframe writes the name instead of the curve: `"easing": "smooth"` |
| `animations` | named animations | a node writes the name instead of the keyframes: `"animate": "fadeIn"` (a bind-by-id document names them in its `bindings`) |
| `fonts` | embedded fonts: for each FACE, the outline of every letter used, stored under that face's name (`"Roboto-Light"` — the same string the node's `fontFamily` carries). Each entry's own `glyphs` map holds the outlines | a `<text>` node with `effects.text.useGlyphs: true` is drawn from these outlines — its `fontFamily` names the face to use. `fontWeight` / `fontStyle` are styling on top of that face, not a way to select another one. No font file is needed on the viewer's machine |
| `variables` | named, typed values with a default — [Variables](#variables) | a static value names one instead of holding the value: `"fill": "=bg"` |
| `variableVariants` | named sets of default values for the declared variables — [Variants](#variants--animatordefinitionsvariablevariants) | a player picks one by name: the `variant` option or prop |

### Variables

A **variable** is a named, typed value, declared once in `animator.definitions.variables`. A static value
or a keyframe's value can name it instead of holding the value — `"fill": "=bg"`. The file draws
its defaults on its own; a page gives other values at runtime — from code, by picking a named variant, or from
its stylesheet ([Variables guide](../library/variables.md)).

```json
{
  "type": "svg", "viewBox": "0 0 400 200",
  "animator": {
    "timelines": [ { "outTime": 1000, "iterations": "infinite", "iterationDirection": "alternate" } ],
    "actions": [ { "name": "flow.start", "triggers": [ { "event": "load" } ] } ],
    "definitions": {
      "variables": {
        "bg":      { "type": "color",  "defaultValue": "#2a7fff", "description": "Ball colour" },
        "size":    { "type": "number", "defaultValue": 40 },
        "weather": { "type": "enum",   "values": ["sun", "rain"], "defaultValue": "sun" }
      },
      "variableVariants": {
        "dark":  { "bg": "#111827" },
        "rainy": { "weather": "rain" }
      }
    }
  },
  "children": [
    { "type": "circle", "cx": 100, "cy": 100, "r": "=size", "fill": "=bg",
      "animate": { "transform": { "keyframes": [
        { "time": 0, "value": { "translate": [0, 0] } }, { "time": 1000, "value": { "translate": [200, 0] } } ] } } },
    { "type": "ellipse", "id": "cloud", "cx": 200, "cy": 30, "rx": 60, "ry": 20, "fill": "#94a3b8",
      "opacity": "=weather == 'rain' ? 1 : 0" },
    { "type": "rect", "x": 0, "y": 0, "height": 4, "fill": "=bg",
      "width": "=player.timeline.iterationProgress * 400" }
  ]
}
```

Played as it is, the ball is `#2a7fff` with a radius of `40`, and the cloud is not seen. The `transform` is
animated and `r` / `fill` are bound — different attributes, so the timeline and the variables never touch the
same value.

#### Declaring a variable

<!-- px-check schema PxVariableDefinitionSchema -->
| Field | Meaning |
|---|---|
| `type` | what kind of value it holds — see the table below |
| `defaultValue` | required, so a file always draws without any code. Plain, or animated: `{ "keyframes": [ … ] }`, the form any animated value takes — every attribute bound to it then moves with the timeline |
| `values` | an `enum`'s values, in their order — texts, each once. An `enum` must have them, no other type may |
| `description` | optional; for whoever reads the file (the editor shows it) |
| `defaultSource` | optional; a [predefined variable](#predefined-variables--player) this one follows while the page gives it no value — `"player.pointer"`. Its type must match |
| `tellPage` | optional; the page is told its value — the attribute `data-px-var--<name>` on the animation's element, `onVariableChange`, `player.variables.get()`: `true` at most ten times a second, the last value always; `"everyFrame"` every frame it changes. Absent: not told — [The page and its variables](../library/variables.md#the-page-and-its-variables) |

**Names** are stricter than JS names (`isVariableName(name)`): an English letter or `_`, then letters, digits or `_` —
no `$`, no `-`, no other letters — and never a JS keyword (`if`, `class`), a formula word (`true`, `pi`) or a
[function](#functions) name. Names are **unique ignoring letter case** (`bg` and `BG` clash): an SVG + CSS file writes
them in lower case. A dot is not allowed: dotted names belong to the player (`player.pointer`).

<!-- px-check values PxVariableType pkg=core -->
| `type` | Value | Typical use |
|---|---|---|
| `number` | `40` | a radius, opacity, stroke width, rotation, a repeater's `copies`, one number of a pair |
| `vector` | `[200, 60]` | a translate, scale or origin — any `[x, y]` pair |
| `color` | `"#2a7fff"` | `fill`, `stroke`, a gradient stop's colour |
| `string` | `"round"` | an attribute that takes a word (`strokeLinecap`), a text a formula compares. Not the words of a `<text>`: `textContent` is never a formula |
| `boolean` | `true` | an effect switch (`text.useGlyphs`) |
| `image` | a URL or a data URL | an `<image>`'s `href` |
| `numberList` | `[16, 16]` | `strokeDasharray` |
| `path` | `"M0 0L…"` | a path's `d` |
| `enum` | `"rain"` — a text, one of its `values` | a state picked by name: the weather, a size, a mood |

An **enum** lists what it may hold: `"weather": { "type": "enum", "values": ["sun", "rain", "snow"], "defaultValue": "sun" }`.
In a formula it is a text: `"=weather == 'rain'"`. A value it does not list is not set, and the player says so
([PX1707](../diagnostics.md#variables)). A variant's value it does not list reads as its default, a default it does not
list as its first value.

#### Variants — `animator.definitions.variableVariants`

A variant is a name and values for some of the declared variables. Choosing one swaps those variables'
defaults — nothing else: the type, the `defaultSource` and the description stay in the declaration.

```json
"variableVariants": {
  "dark":  { "bg": "#111827" },
  "storm": { "bg": "#64748b", "weather": "rain" }
}
```

- A variable a variant does not name keeps its `defaultValue`.
- A value in a variant takes the same forms as `defaultValue`: plain, or `{ "keyframes": [ … ] }`.
- One variant at a time — the player's `variant` option or prop picks it
  ([Variants](../library/variables.md#variants)).

#### Formulas

A **formula** (a binding) is a static value written as a formula on variables instead of the value itself: a string
whose **first character is `=`** (`var(…)` and `calc(…)` are CSS's own, and pass through as text):

<!-- px-check off binding grammar, prose -->
| Written | Means |
|---|---|
| `"=bg"` | the variable's value, whatever its type |
| `"=player.pointer"` | a [predefined variable](#predefined-variables--player) — nothing to declare |
| `"=size / 2"` | a number computed from variables: numbers, names, `+ - * / %`, brackets, a leading minus and [functions](#functions) — `"=max(size, 10)"` |
| `"=big ? 40 : 20"` | one of two values, picked by a condition — numbers here, but a colour or a text works the same: `"=mode == 'dark' ? '#000' : bg"` |
| `"=progress >= 1 && !muted"` | true or false, from comparisons joined with `&&` · `\|\|` · `!` |
| `"=[player.pointer[0] + 10, player.pointer[1] + 10]"` | a list of numbers, and an item of one by its index |
| `"=dragging ? player.pointer : [0, 0]"` | one of two lists |

- **The whole value** is the formula — `=` first, nothing before it. A pair is written whole or item by item:
  `"translate": "=[x + 5, 60]"`, `"translate": ["=x + 5", 60]`.
- **A formula is parsed, never run.** The text is read into a tree of operators once and the tree is
  evaluated — no code from a file is ever executed.
- **No value, no attribute.** A binding that names an unknown variable, an operator that gets a value of the wrong
  kind (`bg + 1` with `bg` a colour), a division by zero: the place reads as if it were not written. For an
  item of a pair or a list, the whole attribute goes.

What a formula is made of — a **subset of JS**, each operator reading its own kind of value:

<!-- px-check off formula grammar, prose -->
| In `=…`, loosest first | Reads → gives |
|---|---|
| `a ? b : c` | true-or-false, then two values of one kind → that kind. Only the picked value is read; the last one may be a choice again: `a ? 1 : b ? 2 : 3` |
| `a \|\| b` · `a && b` | two true-or-false → true-or-false. The right side is read only when the left one does not decide |
| `a == b` · `a != b` | two numbers, two texts or two true-or-false → true-or-false. Never two lists, never two kinds — so they never convert, as `===` does not |
| `a < b` · `a <= b` · `a > b` · `a >= b` | two numbers → true-or-false. They do not chain — no `a < b < c` |
| `a + b` · `a - b` · `a * b` · `a / b` · `a % b` | numbers → a number; `%` as JS: the remainder with the sign of the left side (`mod()` takes the divisor's) |
| `-a` · `!a` | a number → a number; true-or-false → the opposite. As JS, tighter than any operator between two: `!a == b` is `(!a) == b` |
| `list[i]` | a list and a whole number in range → that item; out of range, negative or not whole → no value |
| `12.5` · `'text'` · `true` · `false` · `pi` · `name` · `[a, b]` · `( … )` | text stands in single quotes; a quote or a backslash inside follows a backslash — `'it\'s'`. A list holds numbers |
| `max(a, b)` · `clamp(0, x, 1)` · `random()` | a function's arguments → what the [table below](#functions) says |

Another language's habit does not parse, and the error says what to write: `and` · `or` · `not` (write `&&` · `||` ·
`!`), `===` (write `==`), a single `=` inside, `"double quotes"`, `calc( )`, `var( )`.

##### Functions

A formula may call functions — named and ordered as CSS names them where CSS has them, so `clamp`,
`round`, `mod` and `random` read as a web developer expects. One difference: **angles are degrees**, as `rotate` and
`skew` are in the file (CSS reads a bare number as radians).

<!-- px-check values PxFormulaFunctionName pkg=core -->
| Function | Written | Gives |
|---|---|---|
| `min` | `min(a, b, …)` | the smallest |
| `max` | `max(a, b, …)` | the largest — `max(size, 10)` |
| `clamp` | `clamp(min, value, max)` | the value, kept between min and max |
| `round` | `round(value)` · `round(value, step)` | the nearest whole number, or the nearest step — `round(x, 10)` |
| `floor` | `floor(value)` | down to a whole number |
| `ceil` | `ceil(value)` | up to a whole number |
| `abs` | `abs(value)` | the value without its sign |
| `sign` | `sign(value)` | −1, 0 or 1 |
| `mod` | `mod(value, divisor)` | the remainder, with the sign of the divisor — a count that goes round: `mod(step, 3)` |
| `sqrt` | `sqrt(value)` | the square root |
| `pow` | `pow(base, exponent)` | the base to the power of the exponent |
| `exp` | `exp(value)` | e to the power of the value |
| `log` | `log(value)` · `log(value, base)` | the logarithm — natural, or of a base |
| `hypot` | `hypot(a, b, …)` | the length of a vector — `hypot(dx, dy)` |
| `sin` | `sin(angle)` | the sine of an angle in degrees — `sin(player.timeline.iterationProgress * 360) * 10` |
| `cos` | `cos(angle)` | the cosine of an angle in degrees |
| `tan` | `tan(angle)` | the tangent of an angle in degrees |
| `asin` | `asin(value)` | the angle in degrees whose sine it is |
| `acos` | `acos(value)` | the angle in degrees whose cosine it is |
| `atan` | `atan(value)` | the angle in degrees whose tangent it is |
| `atan2` | `atan2(y, x)` | the angle in degrees of a direction — turn something towards the pointer |
| `mix` | `mix(a, b, amount)` | between a and b: 0 gives a, 1 gives b — two numbers, two lists of one length, or two colours (`#hex`, `rgb()`): `mix('#2a7fff', '#ef4444', load / 100)` |
| `map` | `map(value, inMin, inMax, outMin, outMax)` | the value from one range to another, kept inside it — `map(speed, 0, 60, 0.5, 2)` |
| `random` | `random()` · `random(min, max)` · `random(min, max, step)` | a number 0 – 1, between min and max, or in steps (`random(1, 6, 1)` is a die) |

- The functions are global, as a page's own script would define them — no `Math.` in front.
- **`pi`** is a word of its own, like `true`: `=2 * pi * r`.
- **A wrong argument gives no value**, as a wrong operand does: `max(bg, 1)` with `bg` a colour, `sqrt(-1)`,
  `log(0)`, `mod(1, 0)`. A wrong number of arguments does not parse, and the error names the forms.
- **`random()` gives one number per place** — one value of one element — and keeps it while the player lives: a
  formula read again (a variable in it changed) gives the same number. Two elements, or two attributes of one element,
  get two numbers; the same number in two places is a variable. Every random number starts from the predefined
  variable `player.random` (below): give it a value and every random value repeats — tests, screenshots.

Where a formula may stand — wherever a static value is written, and in a few more places:

<!-- px-check off where bindings may stand, prose -->
| Place | Example |
|---|---|
| a node attribute | `"r": "=size"`, `"fill": "=bg"` |
| an item of a pair or a list | `"strokeDasharray": ["=dash", 8]` |
| a part of a `transform` record | `"transform": { "translate": "=player.pointer", "rotate": "=angle" }` |
| a `style` declaration | `"style": { "fill": "=bg" }` |
| a player effect's setting | `"effects": { "repeater": { "copies": "=count" } }`, a gradient stop's `color` |
| a keyframe's value | `"animate": { "fill": { "keyframes": [ { "time": 0, "value": "=brand" }, { "time": 1000, "value": "#ff0000" } ] } }` — on a `byTimeline` track's keyframes too |
| a flow's `delay`, a clock timeline's `playbackSpeed` | `"flows": [ { "name": "seaweed", "delay": "=random(-4800, 0)", "streams": [ { "name": "main", "steps": [ { "name": "sway" } ] } ] } ]` — each copy of a file starts at its own place in the loop |
| a clock timeline's `currentTime` | `"timelines": [ { "name": "bar", "outTime": 1200, "currentTime": "=step * 400" } ]` — the variable moves the timeline |
| what a `variable.set` entry sets | `"with": { "variable": "roll", "value": "=random(1, 6, 1)" }` — worked out each time it acts |
| an entry's condition | `"when": { "condition": "=progress >= 1" }` |

Inside `animate` only a keyframe's `value` — never its `time` or `easing`, never a `loop`. A keyframe's formula may not
read what changes on every frame (`player.pointer…`, `player.timeline.…`) — validation says so; bind those to the
attribute itself. The same holds for the settings of a flow or a timeline. `delay` and `playbackSpeed` are worked out when the player is built, and
again — the player built again in place — when a variable they read changes;
[`currentTime`](../library/playback-and-triggers.md#a-timeline-moved-by-a-variable) is followed live. Never in `meta`, never in the keys that name
or structure a node: `type`, `id`, `children`, `domType`, `animator` (the places of the table above are its only ones) —
and never in `textContent`: **text is always text**, `"=5"` there reads `=5`.
**An attribute is animated or bound, never both** — the animation wins, and validation says so. To make an animated
attribute follow a variable, name the variable in its keyframes.

Any other value that must literally start with `=` is written as a formula giving that text: `"='= 5'"`.

#### Predefined variables — `player.…`

The player provides some variables itself. Every name starts with `player.`, so none can collide with a
declared one (a declared name has no dot):

<!-- px-check values PxPredefinedVariable pkg=core -->
| Name | Type | Default | Value |
|---|---|---|---|
| `player.pointer` | `vector` | the centre of the `viewBox` | the pointer over the drawing, in `viewBox` coordinates; keeps its last value when the pointer leaves — its x is `player.pointer[0]`, its y `player.pointer[1]` |
| `player.pointer.over` | `boolean` | `false` | the pointer is over the drawing |
| `player.pointer.down` | `boolean` | `false` | a button is pressed over it |
| `player.timeline.currentTime` | `number` | `0` | ms inside the iteration — what `timeline.getCurrentTime()` returns |
| `player.timeline.currentProgress` | `number` | `0` | counted in iterations — what `timeline.getCurrentProgress()` returns |
| `player.timeline.iterationProgress` | `number` | `0` | 0–1 inside the current iteration |
| `player.prefers.reducedMotion` | `boolean` | `false` | the system asks for reduced motion |
| `player.prefers.colorScheme` | `string` | `"light"` | `"light"` or `"dark"`, the system's colour scheme |
| `player.random` | `number` | `0.5` | a number 0 – 1 the player picks once when it starts — what every [`random()`](#functions) starts from |
| `player.place` | `vector` | `[0, 0]` | where the centre of the animation's box stands on the page, px from its top-left — measured when the player starts, when the page's layout changes and when the box comes near the screen, never per frame; in the window for a box fixed to it. A mark that rides a wave down the page: `"=7 * sin(360 * player.place[1] / 1300)"` |

Two ways to use one:

```json
// 1 — directly: nothing to declare, the predefined default applies
{ "type": "circle", "r": 20, "transform": { "translate": "=player.pointer" } }

// 2 — through a variable of your own: your name, your default, and a page can give it a value by that name
"variables": { "spot": { "type": "vector", "defaultValue": [40, 40], "defaultSource": "player.pointer" } }
{ "type": "circle", "r": 20, "transform": { "translate": "=spot" } }
```

<!-- px-check off direct use versus defaultSource, prose -->
| | Directly | Through `defaultSource` |
|---|---|---|
| To write | the reference only | one declaration |
| Before the player has a value (the pointer has not moved yet) | the predefined default | your `defaultValue` |
| A page replaces it | `variables: { 'player.pointer': [50, 50] }` — for every place that uses it | `variables: { spot: [50, 50] }` — this variable only |

Which players feed them: [Predefined variables](../library/variables.md#predefined-variables) in the guide.

#### Validation

`validateDocument` checks a document with variables in two passes: the schema sees every binding replaced by
its default (so `"copies": "=weather"` in a repeater fails as a text `copies` would), and the variables
are checked on their own:

<!-- px-check off validation findings, prose -->
| Problem | Finding `kind` |
|---|---|
| a declared name that is not a variable name (`"my.bg"`, `"1st"`) | `invalidValue` |
| two names that differ only in letter case (`"bg"` and `"BG"`) | `invalidValue` |
| a `defaultValue` (or a keyframe of an animated one) that does not fit its `type` — an `enum`'s that is not one of its `values` too | `typeMismatch` |
| an `enum` with no `values`, or with one of them twice; `values` on any other type | `invalidValue` |
| a `defaultSource` the player does not provide | `missingReference` |
| a `defaultSource` of another type | `typeMismatch` |
| a variant entry naming no declared variable | `missingReference` |
| a variant value that does not fit the variable's type | `typeMismatch` |
| a binding that does not parse (`"=x +"`) | `invalidValue` |
| a binding naming a variable that is neither declared nor predefined | `missingReference` |
| a formula whose operator gets a value of the wrong kind — `=bg + 1` with `bg` a colour, `=size ? 1 : 2` with `size` a number, two kinds on the sides of `==` or of `? :` | `typeMismatch` |
| a keyframe's formula, or a timeline's or a flow's, that reads what changes on every frame (`player.pointer…`, `player.timeline.…`) | `invalidValue` |
| an attribute that is bound and animated on the same node | `invalidValue` — the animation wins |

At runtime the player reports what goes wrong with a variable once, as [PX1701 – PX1707](../diagnostics.md#variables).

#### Older players

A file with variables needs a player that reads schema 1.27 or newer, and one of today's version cannot be written for
an older player: `downgradeWireDocument` refuses every version below 1.54 ([Versioning](#versioning)). Down to 1.56 an
`enum` becomes a `string` with the same default — the file draws the same.

### Animating a pre-rendered SVG

When the editor saves a **pre-rendered *SVG + JS animation*** file, it puts these into
that one `.svg` file:

- the **markup** — the elements, as ordinary SVG, each with an id;
- a shortened **JSON document** inside the file's `<script>`, which carries only the
  animations and links them to the markup through those ids.

This section is about that shortened JSON document. It looks like a normal document, with one
difference: it has no `children` — the elements already exist as markup, so instead of
carrying them again it carries its animations by name in `definitions.animations` and a list
of **bindings**, each saying which element (`element`, by `#id`) plays which of those animations
(`animateWith`). You will normally never write such a document yourself; the editor generates it.

The elements are found on the page by their ids, so the player gets **no `container`** — with one it would render the
document there, and a document with no `children` renders an empty `<svg>`:

```html
<svg id="_px_root" viewBox="0 0 300 100">
  <rect id="_px_rect" width="100" height="100" fill="#0087ff" />
  <ellipse id="_px_ellipse" cx="200" cy="50" rx="50" ry="50" fill="#0087ff" />
</svg>
```

```js
import { createSvgAnimationPlayer } from '@pixodesk/svg-animator-web';

const player = createSvgAnimationPlayer({ document: {
  type: 'svg', id: '_px_root',                                       // the <svg> above
  animator: {
    timelines: [{ outTime: 2000 }],
    definitions: { animations: {
      fadeIn: { opacity: { keyframes: [ { time: 0, value: 0 }, { time: 2000, value: 1 } ] } },
      warm:   { fill:    { keyframes: [ { time: 0, value: '#0087ff' }, { time: 2000, value: '#ff3b30' } ] } },
    } },
    bindings: [
      { element: '#_px_rect',    animateWith: ['fadeIn'] },          // one named animation
      { element: '#_px_ellipse', animateWith: ['fadeIn', 'warm'] },  // several, applied in order
    ],
  },
} });
player.timeline.start();   // this document has no `actions`, so nothing else starts it
```

A binding carries names only — the keyframes live in `definitions.animations`, once, however
many elements play them. `animateWith` is the format's spelling for "by name, from
`definitions`": a bare key holds the thing itself (`node.animate` holds keyframes), `<key>With`
holds an array of names of the same concept.

**Reference spelling — one rule, everywhere:** every element reference is `#id`-spelled —
`href`, `partOf`, every `sourceElement`, a binding's and a trigger's `element` alike.

### Units of the values in a document

Every number in a document — a keyframe's `time`, a `duration`, a coordinate, an angle — is
written as a plain number, never with a unit after it (no `"500ms"`, no `"45deg"`). Instead,
each property has one fixed unit that is always understood:

<!-- px-check off units, prose -->
| Value | Unit |
|---|---|
| time (`time`, `timeline.inTime` / `outTime`, a flow's `delay`, `retime.offset` / `inTime` / `outTime`) | milliseconds of MODEL time — inside the iteration; `delay` is ms before the playback, scaled by the speed like every other ms |
| `timeline.playbackSpeed` | a factor from model time to playback time: `1` = one content ms per playback ms, `2` = twice as fast, `0.5` = half |
| lengths, coordinates, `fontSize` in px | plain numbers in the drawing's coordinates (the `viewBox` space) — no unit is written |
| `rotate`, `skew`, angles | degrees |
| `opacity`, trim `range` / `offset`, stop `offset`, `inViewThreshold` | a share of the whole, from `0` (none) to `1` (all) |
| every `scale` | a multiplier: `1` = unchanged, `2` = double, `0.5` = half |
| `retime.stretch` | a multiplier of duration: `2` = twice as long (half speed), `0.5` = half as long (double speed) |
| `frameRate` | frames per second |
| easing | cubic-bezier `[x1, y1, x2, y2]`, or a kind: `{ "type": "step" }` |

### What the player does with an invalid document

The player is lenient: it renders what it can, never throws on a shape problem and never refuses
a document.

- **On load, every player checks the whole document** against the schema and prints one
  `console.warn` listing the problems (the first few, then a count), e.g.
  `root.animator.timelines[0].duratoin: unexpected extra key`. The strict parts — the `animator`
  block, every `ANIMATE`, every effect — report any unknown key, so a `keyframe` where
  `keyframes` was meant is caught.
- **Effects** are also checked one by one (`validateNodeEffects`); each problem is a
  `console.warn` prefixed with the node's path, and materialization still does its best.
- **Unknown attributes on a node** pass through to the DOM — that is how any SVG/CSS
  presentation attribute works. So a misspelled attribute with a plain value (`"fil": "red"`)
  is not an error and is not reported; one whose value is an object is.
- **Bindings** (`"=name"`, `"=…"`) are checked as the defaults they stand for, and on their
  own — [Validation](#validation); a binding with no value leaves its place as if it were not written.

To check a generated document before it ships, call `validateDocument(doc)` — see
[Validating a document](#validating-a-document). Its `errors` are the same problem strings, empty when
the document is sound. [SCHEMA.json](../../SCHEMA.json) is a JSON Schema generated from the same
runtime schemas (`node scripts/gen-schema-json.mjs`), for tools that validate JSON themselves.

### Examples

Complete documents, one idea each.

**Self-contained, clock timeline:**

```json px-player
{
  "type": "svg",
  "viewBox": "0 0 400 400",
  "animator": {
    "timelines": [ { "outTime": 1000, "iterations": "infinite"} ],
    "actions": [ { "name": "flow.start", "triggers": [ { "event": "load" } ] } ]
  },
  "children": [
    { "type": "ellipse", "fill": "#007fff85", "rx": 64, "ry": 64,
      "animate": { "transform": { "keyframes": [
        { "time": 0,    "value": { "translate": [139, 163] } },
        { "time": 1000, "value": { "translate": [139, 310] } }
      ] } } }
  ]
}
```

**Named definitions + unified transform:**

```json px-player
{
  "type": "svg",
  "viewBox": "0 0 600 400",
  "animator": {
    "timelines": [ { "outTime": 2000, "iterationDirection": "alternate", "iterations": "infinite" } ],
    "definitions": {
      "easings": { "smooth": [0.42, 0, 0.58, 1] },
      "animations": { "fadeIn": { "opacity": { "keyframes": [
        { "time": 0, "value": 0 }, { "time": 2000, "value": 1 } ] } } }
    }
  },
  "children": [
    { "type": "rect", "x": 40, "y": 40, "width": 120, "height": 90, "fill": "#6366f1",
      "animate": "fadeIn" },
    { "type": "path", "id": "star", "d": "M300,60L340,140L260,140z", "fill": "#f59e0b",
      "animate": { "transform": { "keyframes": [
        { "time": 0,    "value": { "translate": [0, 0],   "rotate": 0,  "scale": [1, 1] } },
        { "time": 2000, "value": { "translate": [80, 40], "rotate": 90, "scale": [1.5, 1.5] }, "easing": "smooth" }
      ] } } }
  ]
}
```

**Bind-by-id** (no `children` — animates a pre-existing SVG DOM; each binding names its element
by `#id` and the animations it plays by name — [above](#animating-a-pre-rendered-svg)):

```json
{
  "type": "svg",
  "id": "heroSvg",
  "animator": {
    "timelines": [ { "outTime": 3000, "iterations": "infinite" } ],
    "definitions": { "animations": {
      "spin":     { "transform": { "keyframes": [ { "time": 0, "value": { "rotate": 0 } }, { "time": 3000, "value": { "rotate": 360 } } ] } },
      "spinBack": { "transform": { "keyframes": [ { "time": 0, "value": { "rotate": 0 } }, { "time": 3000, "value": { "rotate": -360 } } ] } }
    } },
    "bindings": [
      { "element": "#gear-big",   "animateWith": ["spin"] },
      { "element": "#gear-small", "animateWith": ["spinBack"] }
    ]
  }
}
```

**Effects** (repeater + animated stroke trim + gradient):

```json px-player
{
  "type": "svg",
  "viewBox": "0 0 400 200",
  "animator": { "timelines": [ { "outTime": 1000 } ] },
  "children": [
    { "type": "path", "d": "M20,100C60,20,140,20,180,100", "stroke": "#000000", "fill": "none",
      "effects": {
        "repeater":    { "copies": 3, "translate": [90, 0] },
        "strokeTrim":  { "offset": { "keyframes": [ { "time": 0, "value": 0 }, { "time": 1000, "value": 1 } ] },
                         "range": [0, 0.6] },
        "fillGradient": { "type": "linear", "start": [0, 0], "end": [1, 0],
                          "stops": [ { "offset": 0, "color": "#ff0000" }, { "offset": 1, "color": "#0000ff" } ] }
      } }
  ]
}
```

**Following the scroll** (the square slides across while the SVG crosses the screen, from when it appears at
the bottom to when it is gone at the top — the two moments are the defaults, written out):

```json
{
  "type": "svg",
  "viewBox": "0 0 400 400",
  "animator": {
    "timelines": [ { "type": "scroll", "outTime": 3000,
                     "firstFrameWhen": "appears", "lastFrameWhen": "gone" } ]
  },
  "children": [
    { "type": "rect", "width": 80, "height": 80, "fill": "#10b981",
      "animate": { "transform": { "keyframes": [
        { "time": 0, "value": { "translate": [0, 0] } }, { "time": 3000, "value": { "translate": [320, 0] } } ] } } }
  ]
}
```

## Player effects

An **effect** is a shortcut. Everything an effect does could be written out by hand with
plain elements and attributes — a mask as a `<mask>` element, five copies of a shape as five
elements — but that means a lot of repeated markup. An effect says the same thing in one
short declaration on the element: *"mask me with that circle"*, *"repeat me five times, each
copy 80 further right"*. When a JSON document loads, the player expands each effect into the
plain elements and attributes it stands for. (This applies to JSON only — in a pre-rendered
SVG export the editor has already done the expanding.)

```js
// A plain SVG <rect> with ordinary attributes
{ "type": "rect", "x": 0, "y": 0, "width": 40, "height": 40, "fill": "#3b82f6",
  // ADDED: two effects — the player turns them into real elements when the file loads
  "effects": {
    "transformBy": { "translate": [50, 50], "rotate": 30 },
    "repeater":    { "copies": 5, "translate": [80, 0], "rotate": 15 }
  } }
```

**Effect attribute values — static or animated.** Many of an effect's attributes can be
animated, just like an element's attributes. In the tables below their type is written as a
union, e.g. `number | Animated<number>` — the attribute accepts either form:

- a static value — `"rotate": 30` (also accepted wrapped in an object: `"rotate": { "value": 30 }`)
- an `Animated<…>` value — keyframes written exactly like in an element's `animate`:
  `"rotate": { "keyframes": [ … ] }`, optionally with `"loop"`

When an element has several effects, the player applies them in a fixed order — the
**Applied** column below. How you order the keys inside `effects` makes no difference:

<!-- px-check schema PxEffectsSchema col=2 -->
| Applied | Effect | What it does |
|---|---|---|
| 1 | [`text`](#1--text) | glyph-outline text rendering |
| 2 | [`textPath`](#2--textpath) | text along a path |
| 3 | [`fillGradient` / `strokeGradient`](#3--fillgradient--strokegradient) | gradient paint with animatable stops and geometry | <!-- px names=fillGradient,strokeGradient -->
| 4 | [`strokeTrim`](#4--stroketrim) | reveal or hide a stroke progressively along its path |
| 5 | [`repeater`](#5--repeater) | N copies, each stepped by a delta |
| 6 | [`maskedBy`](#6--maskedby) | mask by another element |
| 7 | [`clipPath`](#7--clippath) | clip to a (possibly animated) path |
| 8 | [`transformBy`](#8--transformby) | per-part transforms with independent timing |
| 9 | [`clone`](#9--clone) | `<use>` semantics: what it copies, and re-timing |
| — | [`show`](#show) | shown only while one of its flow steps is current — not applied: the player shows and hides the element as the flows move |
| — | [`showOneChild`](#showonechild) | on a group: only one child shown, picked by a value — not applied: the player shows and hides the children |

For example, `repeater` + `transformBy` on one element always means "repeat, then transform
the whole row", because `repeater` (5) is applied before `transformBy` (8). For "transform
each copy, then repeat", put the `transformBy` on a child and the `repeater` on the parent
group.

### 1 — `text`

Draws a `<text>` element from letter outlines stored in the document itself
(`definitions.fonts`) instead of using a font: the text looks identical on every machine,
and no font file needs to be installed or loaded.

<!-- px-check schema PxTextEffectSchema -->
| Field | Type | Meaning |
|---|---|---|
| `useGlyphs` | boolean | render the text from the glyph outlines in `definitions.fonts` — self-contained, identical on every machine, no font loading |

```js px-player
{
  "type": "svg",
  "viewBox": "0 0 400 100",
  "animator": {
    "timelines": [ { "outTime": 1000 } ],
    "definitions": {
      // The outlines the text is drawn from — one entry per letter used: absolute M, L, C and Z,
      // the baseline at y 0 and up negative (two plain letters here; the editor writes the real ones)
      "fonts": {
        "Roboto": { "fontFamily": "Roboto", "fontStyle": "", "ascent": 928, "unitsPerEm": 1000,
                    "glyphs": { "H": { "width": 690, "pathData": "M80,0L80,-700L190,-700L190,-410L500,-410L500,-700L610,-700L610,0L500,0L500,-310L190,-310L190,0Z" },
                                "i": { "width": 260, "pathData": "M75,0L75,-500L180,-500L180,0ZM75,-590L75,-700L180,-700L180,-590Z" } } }
      }
    }
  },
  "children": [
    { "type": "text", "x": 20, "y": 70, "fontFamily": "Roboto", "fontSize": 64, "textContent": "Hi",
      // Draw "Hi" from the embedded outlines instead of loading the font
      "effects": { "text": { "useGlyphs": true } } }
  ]
}
```

The editor embeds the used glyphs when you switch a text to glyph mode. Combined with
`textPath`, the glyphs are laid along the path directly.

### 2 — `textPath`

Put this on a `<text>` element to lay its text along a curved path — and, if you want, to
move the text along that path over time.

The text is rendered either as **browser text** (a native SVG `<textPath>`, using
a font), or as **glyph text** (from embedded outlines, when the element also has
`effects.text.useGlyphs: true`). Not every field applies to both; the **Applies to** column
says which:

<!-- px-check schema PxTextPathEffectSchema -->
| Field | Type | Meaning | Applies to |
|---|---|---|---|
| `pathData` | path string \| `Animated<path string>` | the path geometry (inline — no separate element needed). Animated: each keyframe's value is `{ "pathData": "M…" }`, every keyframe with the same points, like an animated `d` | browser text, glyphs |
| `startOffset` | number \| `Animated<number>` | where the text starts along the path ([SVG spec](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Attribute/startOffset)) | browser text, glyphs |
| `textLength` | number \| `Animated<number>` | stretch / squeeze the text to this length ([SVG spec](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Attribute/textLength)) | browser text, glyphs |
| `lengthAdjust` | `spacing` (default) · `spacingAndGlyphs` | how `textLength` is reached: by changing the space between glyphs only, or by stretching the glyphs too ([SVG spec](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Attribute/lengthAdjust)) | browser text only |
| `method` | `align` (default) · `stretch` | each glyph is rotated to sit on the path, or the glyphs themselves are bent to follow its curve ([SVG spec](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Attribute/method)) | browser text only |
| `spacing` | `auto` · `exact` (default) | `exact` places glyphs strictly by the SVG layout rules; `auto` lets the renderer adjust the spacing to look better on curves ([SVG spec](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Attribute/spacing)) | browser text only |
| `pathOverflow` | `extend` (default) · `clip` | glyphs past the end of an open path continue along the tangent, or disappear. Browser text falls back to `clip` while `pathData` animates | browser text, glyphs |

A **moving path** (animated `pathData`) works everywhere for glyph text — each glyph is
re-placed on the path as it bends. Browser text follows it only with the frame loop
(`engine: 'auto'` switches for you); CSS exports keep the first keyframe's path.

```js
{ "type": "text", "fill": "#111", "fontSize": 18,
  // Lay the text along the curve, and slide it 260 units along the path over 2 s
  "effects": { "textPath": {
    "pathData": "M20,100 Q150,20 280,100",
    "startOffset": { "keyframes": [ { "time": 0, "value": 0 }, { "time": 2000, "value": 260 } ] }
  } },
  "children": [ { "type": "tspan", "textContent": "animated text on a path" } ] }
```

### 3 — `fillGradient` / `strokeGradient`

Paints the element's fill (or its stroke) with a color gradient, and lets the gradient's
colors and geometry animate. Under the hood it generates a `<linearGradient>` /
`<radialGradient>` element and points the `fill` (or `stroke`) at it. Both effects have the
same settings; the only difference is which of the two attributes is painted.

<!-- px-check schema PxFillGradientEffectSchema -->
| Field | Type | Meaning |
|---|---|---|
| `type` | `linear` · `radial` | a gradient along a line from `start` to `end`, or one spreading out from a `center` |
| `start` · `end` | `[x, y]` \| `Animated<[x, y]>` | the line the linear gradient runs along — SVG's `x1`/`y1`/`x2`/`y2` ([SVG `<linearGradient>` spec](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/linearGradient)) | <!-- px names=start,end -->
| `center` · `radius` · `focal` | `[x, y]` \| `Animated<[x, y]>` · number \| `Animated<number>` · `[x, y]` \| `Animated<[x, y]>` | the radial gradient's center, radius and focal point — SVG's `cx`/`cy`, `r`, `fx`/`fy` ([SVG `<radialGradient>` spec](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/radialGradient)) | <!-- px names=center,radius,focal -->
| `stops` | array of `{ offset, color }` \| `Animated<array of { offset, color }>` | the gradient's color stops — each becomes an SVG [`<stop>` element](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/stop). When animated, each keyframe's value is the complete stop list — every stop with its position and color at that moment — and every keyframe must have the same number of stops |
| `gradientUnits` | `objectBoundingBox` (default) · `userSpaceOnUse` | which coordinates `start`, `end`, `center`, `radius`, `focal` are in: positions across the element's own box (`0` = its left / top edge, `1` = its right / bottom edge), or the drawing's own coordinates ([SVG spec](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Attribute/gradientUnits)) |
| `spreadMethod` | `pad` (default) · `reflect` · `repeat` | what to paint beyond the last stop: extend the end color, mirror the gradient back, or start it over ([SVG spec](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Attribute/spreadMethod)) |
| `gradientTransform` | string | static only ([SVG spec](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Attribute/gradientTransform)) |

```js
{ "type": "rect", "x": 0, "y": 0, "width": 200, "height": 120,
  // A horizontal gradient; its two colors cross-fade to new ones over one second
  "effects": { "fillGradient": {
    "type": "linear", "start": [0, 0], "end": [1, 0],   // 0 – 1 across the rect's own box, the default units
    "stops": { "keyframes": [
      { "time": 0,    "value": [ { "offset": 0, "color": "#3b82f6" }, { "offset": 1, "color": "#ec4899" } ] },
      { "time": 1000, "value": [ { "offset": 0, "color": "#10b981" }, { "offset": 1, "color": "#f59e0b" } ] }
    ] }
  } } }
```

Animated stop **colors** work everywhere; animated stop *offsets* and geometry need the frame
loop (`engine: 'auto'` switches for you). CSS exports can animate stop colors only.

### 4 — `strokeTrim`

Shows only a part of the **stroke** along the path — a line that draws itself, or erases itself. Works
by generating `stroke-dasharray` / `stroke-dashoffset`; the path geometry and fill are
untouched (unlike Lottie's *trim paths*, which cut the shape itself).

<!-- px-check schema PxStrokeTrimEffectSchema -->
| Field | Type | Meaning |
|---|---|---|
| `range` | `[start, end]` \| `Animated<[start, end]>` | which part of the stroke is visible, as two positions along the path: `0` is the start of the path, `1` its end — `[0, 0.5]` shows the first half |
| `offset` | number \| `Animated<number>` | slides that visible part along the path, as a share of its length: `0.25` moves it a quarter of the way |
| `subPaths` | `separate` (default) · `combined` | what those positions are measured against: each sub-path against its own length, or all sub-paths chained into one so the visible part slides across them |

```js
{ "type": "path", "d": "M 30 360 C 130 290 230 420 330 350", "stroke": "#ef4444", "strokeWidth": 3, "fill": "none",
  // The stroke draws itself: the visible part grows from nothing to the full length in 2 s
  "effects": { "strokeTrim": { "range": { "keyframes": [ { "time": 0, "value": [0, 0] }, { "time": 2000, "value": [0, 1] } ] } } } }
```

The trim can also be put on a group. Then it applies to every path inside the group, and
`subPaths` decides how:

- `"separate"` — every path inside is trimmed on its own, each against its own length;
- `"combined"` — all the paths are chained into one long line, and the visible part slides
  across them as a whole.

### 5 — `repeater`

Repeats the element: the player creates `copies` real copies, each one shifted, rotated or
scaled a step further than the one before — like rubber-stamping a shape across the page.
If the element is animated, every copy carries the same animation.

<!-- px-check schema PxRepeaterEffectSchema -->
| Field | Type | Meaning |
|---|---|---|
| `copies` | number | static — the count cannot animate |
| `translate` | `[x, y]` \| `Animated<[x, y]>` | per-copy step |
| `rotate` | number \| `Animated<number>` | per-copy degrees |
| `skew` | number \| `Animated<number>` | per-copy skewX degrees |
| `scale` | `[sx, sy]` \| `Animated<[sx, sy]>` | per-copy multiplier (`0.85` = each copy 85 % of the previous) |
| `origin` | `[x, y]` \| `Animated<[x, y]>` | pivot for the per-copy rotate / scale |

```js
{ "type": "rect", "x": 0, "y": 0, "width": 30, "height": 30, "fill": "#6366f1",
  "animate": { "opacity": { "keyframes": [ { "time": 0, "value": 1 }, { "time": 1000, "value": 0.2 } ] } },
  // Four copies, each 50 further right; the per-copy rotation step grows from 0° to 20°
  "effects": { "repeater": { "copies": 4, "translate": [50, 0], "rotate": { "keyframes": [ { "time": 0, "value": 0 }, { "time": 1000, "value": 20 } ] } } } }
```

### 6 — `maskedBy`

Shows this element only where another element is: that other element becomes the mask.
Under the hood the player builds a `<mask>` from it and applies it to this element.

<!-- px-check schema PxMaskedByEffectSchema -->
| Field | Type | Meaning |
|---|---|---|
| `sourceElement` | `"#id"` | the element that becomes the mask — one of this file's elements |
| `maskType` | `alpha` · `luminance` (default) | how the source's pixels become mask values ([CSS spec](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/mask-type)) |
| `maskUnits` · `maskContentUnits` | `userSpaceOnUse` · `objectBoundingBox` | SVG's mask coordinate systems — omitted, `maskUnits` is `objectBoundingBox` and `maskContentUnits` is `userSpaceOnUse`, as in SVG ([SVG spec](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Attribute/maskUnits), [maskContentUnits](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Attribute/maskContentUnits)) | <!-- px names=maskUnits,maskContentUnits -->
| `x` · `y` · `width` · `height` | numbers | the area the mask covers, in user units; leave all four out for SVG's default (`-10%,-10%,120%,120%` — [SVG `<mask>` spec](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/mask)). A `0` is a real value, not "absent" | <!-- px names=x,y,width,height -->

```js
// The element that will become the mask — a growing circle
{ "type": "defs", "children": [ { "type": "circle", "id": "spot", "cx": 100, "cy": 100, "r": 80, "fill": "#fff",
    "animate": { "r": { "keyframes": [ { "time": 0, "value": 20 }, { "time": 1000, "value": 120 } ] } } } ] },
// The element being masked
{ "type": "rect", "x": 0, "y": 0, "width": 200, "height": 200, "fill": "#ec4899",
  // Use the circle as this rect's mask: the rect shows only where the circle is
  "effects": { "maskedBy": { "sourceElement": "#spot", "maskType": "alpha" } } }
```

### 7 — `clipPath`

Clips the element by the given path — which can be animated. It simply creates a usual
[`<clipPath>`](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/clipPath)
for this element and links the two.

<!-- px-check schema PxClipPathEffectSchema -->
| Field | Type | Meaning |
|---|---|---|
| `pathData` | path string \| `Animated<path string>` | static `"M…"`, or `{ "keyframes": [ { "time", "value": { "pathData": "M…" } } ] }` |

```js
// The visible area widens from a narrow strip to the full 200 × 200 square
"effects": { "clipPath": { "pathData": { "keyframes": [
  { "time": 0,    "value": { "pathData": "M0,0 L20,0 L20,200 L0,200 Z" } },
  { "time": 1000, "value": { "pathData": "M0,0 L200,0 L200,200 L0,200 Z" } }
] } } }
```

### 8 — `transformBy`

Lets each part of a transform — translate, rotate, scale, skew — animate on its **own
schedule**, with its own keyframe times and easing. A plain `transform` animation cannot do
that: all its parts share one set of keyframes. Under the hood, the effect wraps the element
in one group per part, and each group animates independently.

<!-- px-check schema PxTransformByEffectSchema -->
| Field | Type | Meaning |
|---|---|---|
| `translate` | `[x, y]` \| `Animated<[x, y]>` | how far to move along x and y — plain numbers in the drawing's coordinates |
| `rotate` | number \| `Animated<number>` | degrees |
| `skew` | number \| `Animated<number>` | skewX degrees |
| `scale` | `[sx, sy]` \| `Animated<[sx, sy]>` | multipliers: `1` = unchanged, `2` = double size, `0.5` = half |
| `origin` | `[x, y]` \| `Animated<[x, y]>` | pivot |

```js
// Two parts on their own timelines: move during the first half second, then spin during the next
"effects": { "transformBy": {
  "translate": { "keyframes": [ { "time": 0,   "value": [0, 0] },   { "time": 500,  "value": [200, 0] } ] },
  "rotate":    { "keyframes": [ { "time": 500, "value": 0 },        { "time": 1000, "value": 360 } ] }
} }
```

### 9 — `clone`

Shows copies of one animated element at several places — like a rubber stamp: draw a wheel
once, stamp it three times, and each copy can play on its own schedule. The copies are
ordinary SVG [`<use>`](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/use)
elements; the effect on each `<use>` says what it copies (`sourceElement`) and, optionally,
re-times that copy's animation (`retime` — start later, play slower, show only for a while).
It is an effect, rather than a plain `<use>`, because those things need real copies: the
player materializes each clone into its own elements with its own timing.

<!-- px-check schema PxCloneEffectSchema -->
| Field | Type | Meaning |
|---|---|---|
| `sourceElement` | `"#id"` | the element / symbol copied (the `<use>` also keeps its normal `href`) — one of this file's elements |
| `omit` | `translate` (optional) | leave the field out for a direct copy of the whole element; `translate` (`PxCloneOmit.translate`) copies the source's content WITHOUT its own outer position — the clone stays where the `<use>` put it |
| `retime.offset` | ms | shift the source's internal timeline: the document ms its time 0 lands on (Lottie's `st`) |
| `retime.stretch` | a multiplier of duration | `2` = twice as long (half speed), `0.5` = half as long (double speed) — After Effects' and Lottie's authoring word (`sr`); the player's speed is `playbackSpeed` |
| `retime.inTime` | ms | show the instance only from this time of the document timeline… (both or neither; materialized as a wrapping `<g>` with an opacity gate) |
| `retime.outTime` | ms | …to this one |

```js
// The source: a spinning-wheel symbol with its own one-second animation
{ "type": "defs", "children": [ { "type": "symbol", "id": "wheel", "viewBox": "0 0 100 100", "children": [
    { "type": "circle", "cx": 50, "cy": 50, "r": 40, "fill": "none", "stroke": "#0087ff", "strokeWidth": 8, "strokeDasharray": "40 20",
      "animate": { "transform": { "keyframes": [
        { "time": 0,    "value": { "rotate": 0,   "origin": [50, 50] } },
        { "time": 1000, "value": { "rotate": 360, "origin": [50, 50] } } ] } } }
] } ] },
// An exact copy of the wheel
{ "type": "use", "href": "#wheel", "x": 0,   "y": 0, "effects": { "clone": { "sourceElement": "#wheel" } } },
// A copy that starts 0.5 s later and spins at half speed
{ "type": "use", "href": "#wheel", "x": 120, "y": 0, "effects": { "clone": { "sourceElement": "#wheel", "retime": { "offset": 500, "stretch": 2 } } } },
// A copy shown only between 1 s and 2 s of the document timeline
{ "type": "use", "href": "#wheel", "x": 240, "y": 0, "effects": { "clone": { "sourceElement": "#wheel", "retime": { "inTime": 1000, "outTime": 2000 } } } }
```

WHY these keys: a window is two named
points everywhere else in the format — the timeline's `inTime` / `outTime`, a scroll timeline's
`firstFrameWhen` / `lastFrameWhen` —
and tuples are for vectors and points; `offset`, not `start`, because that word reads as a button;
`omit` is TypeScript's word for "a copy without these parts".

Symbols with their own animation length are how the editor builds reusable animated components;
instances re-time them freely.

### `show`

Shown only while its `when` holds — one of these [flow steps](../library/playback-and-triggers.md#flows--named-steps-of-the-animation)
is current, or one of these segments or timelines plays; hidden otherwise, at once:

```json
{ "type": "g", "id": "ripples", "effects": { "show": { "when": {
    "flowSteps": [ { "flow": "fish", "step": "swimming" }, { "flow": "fish", "step": "resting" } ],
    "timelineSegments": [ { "timeline": "pond", "segment": "rain" } ] } } } }
```

<!-- px-check schema PxShowEffectSchema -->
| Field | Means |
|---|---|
| `when` | what must hold for it to show — the same word as an entry of `actions` has |
| `when.flowSteps` | the steps it is shown in — pointers `{ flow, step }` |
| `when.timelineSegments` | the material it is shown with — `{ timeline, segment }`: while that segment plays, as any part of a step or by the page's call; `{ timeline }`: while any part of that timeline plays |

Its type is `PxShowEffect` (`PxShowEffectSchema`, its `when` `PxShowWhenSchema`). WHY `when`: the test is one part,
later settings (how it appears) another — they never mix in one object.

- Any pointer counts — a step of any stream, a segment, a timeline; a flow that does not play is at no step.
- Hidden is the element's own `display: none` — not drawn, no pointer events; its children go with it.
- The element's own attributes and animations are untouched; outside a transition it has no fade of its own.
- While two steps hand over, it follows the steps on screen: during a transition it is shown if either step shows it,
  and one shown by only one of them fades as any attribute the two steps differ in — its `opacity` is 0 on the side that
  hides it, mixed by the transition's `sameAttribute` (`mixed`: in or out along the easing; `nextStepWins` /
  `previousStepWins`: at the start / at the end). Inside a group that fades the same way it fades with the group, not twice
  ([Transitions between steps](../library/playback-and-triggers.md#transitions-between-steps)).
- No pointer says nothing: always shown. A step the file lacks is never current
  ([PX1114](../diagnostics.md#what-the-document-says)).
- A pre-rendered SVG has no nodes, so the same object rides on the element's binding:
  `{ "element": "#ripples", "animateWith": [], "show": { "when": { "flowSteps": [ { "flow": "fish", "step": "swimming" } ] } } }`.

### A pre-rendered file's binding

A pre-rendered SVG has no nodes: each element the player drives has a binding in `animator.bindings` instead.

<!-- px-check schema PxBindingSchema -->
| Field | Means |
|---|---|
| `element` | the element, `"#id"` |
| `animateWith` | names into `definitions.animations`, played on it in order |
| `show` | its [`show`](#show) |
| `showOneChild` | a group's [`showOneChild`](#showonechild) — `when.position` may stay `=name` here: the player reads its variables; `options` left out: the group's children as rendered |

### `showOneChild`

On a group: of its children only one is shown — the one at `when.position`, counted as a layer list shows them: `1` the
child drawn on top (the LAST in `children`), `2` the one under it, … The others are hidden, at once.

```json
{ "type": "g", "id": "mouth",
  "effects": { "showOneChild": { "when": { "position": "=mood" } } },
  "children": [ { "type": "path", "d": "…" }, { "type": "path", "d": "…" }, { "type": "path", "d": "…" } ] }
```

<!-- px-check schema PxShowOneChildEffectSchema -->
| Field | Means |
|---|---|
| `when` | which child shows — the same word as `show`'s `when`: the test in one object |
| `when.position` | the child shown, `1` the top one (the last in `children`) — a fraction is rounded down; out of range — the top or the bottom one. A number, `=name`, `=…` or keyframes. Default `1` |
| `options` | the children, as the lowering lists them (`{ "element": "#id" }` each) — written by the player's pipeline and by a pre-rendered SVG; leave it out |

Its type is `PxShowOneChildEffect` (`PxShowOneChildEffectSchema`, its `when` `PxShowOneChildWhenSchema`).

- Hidden with `opacity: 0` and no pointer events — still laid out, no clicks; the
  child's own opacity is replaced inside the group. A child hidden by [`show`](#show) too is hidden.
- With a variable, the page picks the child: `<SvgAnimationPlayer document={face} variables={{ mood: 2 }} />` — a change
  switches the opacity in place, nothing is rebuilt.
- With keyframes, a sprite: each key switches at once — every key is a step, whatever its `easing`. The player
  turns them into each child's own `opacity` keyframes, so CSS, WAAPI and React Native play them as any animation.

```json
{ "type": "g", "id": "walk",
  "effects": { "showOneChild": { "when": { "position": { "keyframes": [
    { "time": 0, "value": 1 }, { "time": 100, "value": 2 }, { "time": 200, "value": 3 } ] } } } },
  "children": [ { "type": "path", "d": "…" }, { "type": "path", "d": "…" }, { "type": "path", "d": "…" } ] }
```

## Editor meta and applied effects

The **editor app** writes its own information into a dedicated field that every **node** can
carry, called **`meta`**. It holds things like element labels, shape presets, and the
settings of applied effects.
**Players never read this field**: a file with no `meta` at all plays exactly the same. This
page explains what the editor puts there and why, so you can make sense of a `meta` block you
find in a file — or know what you can safely leave out when writing a file by hand.

### Where it lives

Every node may carry a `meta` object. In the JSON format it sits on the node as `node.meta`;
in a pre-rendered SVG the same object is written into a per-element `data-px-meta` attribute
([Meta in pre-rendered SVG](https://pixodesk.com/docs/svga/prerendered-svg/data-px-meta)). One read pipeline handles both.

```js
// A plain SVG path — this is what every player draws
{ "type": "path", "id": "star", "d": "M50,122L78,172.4L22,172.4L50,122z",
  // ADDED: editor-only data — players skip `meta` entirely
  "meta": { "label": "Triangle", "appliedEffects": { "shape": { "preset": { "type": "polygon", "points": 3, "radius": 30 } } } } }
```

### The fields

<!-- px-check off editor meta — not a player schema -->
| Field | Which elements carry it | What it holds |
|---|---|---|
| `label` | any element | the display name shown in the editor's element tree |
| `bone` | any element | `{ show: true }` — the element is drawn as a bone in the editor's Bone tool: its joint is its transform origin, and the bone runs to the joints of the nearest bones nested inside it. Only a mark for the tool: posing a bone writes ordinary `rotate` keyframes on the element's `transform`, so a rig plays in every player and export with nothing extra to read |
| `appliedEffects` | a plain node | this node's own effects, **already applied** — [Applied effects](#applied-effects) |
| `effectsHost` | the host of expanded parts, **pre-rendered SVG only** | some effects turn one drawn element into several written elements (a repeater becomes its copies) — its "expanded parts". This field sits on the expansion's outermost element (its **host**) and holds `{ coreId?, appliedEffects }`: all the effects the drawn element had, so the editor can fold the parts back into that one element — [Expanded parts](https://pixodesk.com/docs/svga/prerendered-svg/data-px-meta#applied-effects-that-create-derived-elements-host--core--part) |
| `partOf` | every element derived by that expansion, **pre-rendered SVG only** | the counterpart of `effectsHost`: each element the expansion produced carries `"#hostId"` pointing back at the host element that holds the `effectsHost` field, so the whole unit can be found from any of its parts |
| `runtime` | root `<svg>` only | how the animation code was generated: `{ useCssAnimation, useJsTriggers, externalJs, unoptimizedJs }` — the export-format choices, not the animation |
| `animator` | root `<svg>`, **pre-rendered SVG only** | the playback settings; in JSON they are the top-level `animator` instead ([read more](https://pixodesk.com/docs/svga/prerendered-svg/data-px-meta#the-animator-config-lives-in-two-different-places)) |
| `timeline` | `<symbol>` only | `{ duration }` — the symbol's own animation length, ms |
| `lineSpacing` | text line `<tspan>`s from the second line on | the *Auto* line-height multiplier the materialized `y` was computed from |
| `animate` | any element, **pre-rendered SVG only** | the node's keyframes, so a CSS export can be re-opened; in JSON this is the node's own `animate` |

### Applied effects

Sometimes the editor **materializes** an effect: it writes the effect's finished result
straight into the node's ordinary attributes — a star preset becomes path data, rounded
corners become the rounded path. The drawing still looks right, but the effect itself is no
longer in it. To keep the file editable, the editor saves the effect's settings in
`meta.appliedEffects`: a record of what was applied.

As a result, an effect description can sit in either of these places, and the place says what
it means:

<!-- px-check off where effects live, prose -->
| | Meaning | Which effects can appear |
|---|---|---|
| `node.effects` | **apply these.** The player reads this when the document loads and applies the effects — [Player effects](#player-effects) | the player effects: `text`, `textPath`, `fillGradient`, `strokeGradient`, `strokeTrim`, `repeater`, `maskedBy`, `clipPath`, `transformBy`, `clone` — and `show` / `showOneChild`, which are never applied: the player keeps them and shows or hides the element while it plays |
| `node.meta.appliedEffects` | **these were already applied.** The result is in the node's ordinary attributes; the settings are kept for the editor, so that when it opens the file it can read the effect back as an effect — not just its materialized result | the same names, plus keys only the editor knows: `shape`, `combinedPath`, and widened `text` / `clone` — listed below |

The player never reads `appliedEffects`, and the editor never re-applies it. Editing a value
in `appliedEffects` by hand changes nothing on screen — the materialized result is what plays.

Where `appliedEffects` matters is when the editor opens the file again: it reads each entry
and collapses the materialized result back into the editable effect it came from — a star
preset becomes a star with a radius handle again, not a frozen path. The entries use the same
names as the effects in `node.effects`, plus a few keys only the editor knows:

- **`shape`** — **where the path came from**, so the file re-opens as a star with a radius
  handle, not as a fixed path. The finished outline always goes into `node.d` (or
  `node.animate.d` when it animates); `shape` keeps the source:
  - `preset` — a **ready-made shape** described by a few settings (radius, number of points,
    roundness, …): `star`, `polygon`, `spiral`, `arc`, `wave`, `arrow`, `heart`, `cross`,
    `frame`, `cog`, `crescent`, `tear`, `eye`, `trapezoid`. The settings **can carry
    keyframes**; only the structure (say, a polygon's side count) is fixed.
  - `path` — the original path, when a modifier (rounded `corners`) was applied to it.
- **`text`** — widened with `fontSource` and `content`, the payload that lets glyph-rendered
  text be edited as text again.
- **`clone`** — widened with the `width` / `height` of a materialized `<use>`.
- **`combinedPath: true`** — an *identity* effect the writer adds beside `strokeTrim` when it
  had to split a multi-sub-path shape into a `<g>` of one `<path>` each; it tells the reader to
  join them back into one shape.

```json
"meta": { "appliedEffects": {
  "shape": {
    "preset": { "type": "polygon", "points": 6, "radius": 40, "startAngle": 0,
                "roundness": { "keyframes": [ { "time": 0, "value": 0 }, { "time": 1000, "value": 12 } ] } }
  }
} }
```

Some effects expand one drawn element into SEVERAL written elements — that expansion exists only in pre-rendered SVG files and is documented there: [Expanded parts — host / core / part](https://pixodesk.com/docs/svga/prerendered-svg/data-px-meta#applied-effects-that-create-derived-elements-host--core--part).

## Core library — `@pixodesk/svg-animator-core`

Use the core when you need to validate, transform or sample a document **without rendering
it** — in a build step, a test, a server, or a tool of your own. It is the platform-neutral
heart of every player: the document schema, the effect materializers, the interpolation engine
and the path sampler, with **no DOM dependency**. It is also what makes the web player and the
React Native player produce identical values from the same document.

### Do I need it?

Usually **no** — install a [player](../library/installation.md) instead; each depends on the core and
re-exports what you need. Install the core directly when you work with **documents rather
than playback**: validating them, transforming them, materializing them for a renderer of your
own, or computing values at a given time without rendering anything.

```bash
npm install @pixodesk/svg-animator-core
```

### Validating a document

ONE call answers everything: `validateDocument(doc)` checks the whole document —
the wire schema, every node's `effects` bucket, the glyph-font, easing and variable references, the
version stamp — and returns a `PxValidationResult`:

```ts
// Check a generated document before it ships — a build step, a test, a tool taking user files
import { validateDocument, isPxDocument, PxValidationFindingKind } from '@pixodesk/svg-animator-core';   // the first two also from the web player
import { readFile } from 'node:fs/promises';

const json = JSON.parse(await readFile('animation.json', 'utf8'));   // Node — or fetch() in a browser

if (!isPxDocument(json)) throw new Error('not a Pixodesk document');  // the cheap shallow gate

const { valid, errors, findings } = validateDocument(json);
if (!valid) throw new Error(errors.join('\n'));    // "path: what is wrong", one line per problem

// Code that must BRANCH on what went wrong reads `findings`, never the text — the structured
// twin of `errors`: one PxValidationFinding per line, with a PxValidationFindingKind and the
// path as segments: { kind, path: ['children', '[0]', …], reason, message, expected?, memberFindings? }
const writtenByNewerVersion = findings.some(f => f.kind === PxValidationFindingKind.unknownKey);
```

The kinds are `unknownKey` (a key the schema does not declare — only reported under `strict`),
`typeMismatch`, `invalidValue` (a `literal` / `enum` miss, or an unparseable version stamp), `missingValue`,
`missingReference` (a glyph font face, an easing or a variable name with no definition) and `unionMismatch`.
A failed union is ONE `unionMismatch` finding: the best-matching member's own diagnosis sits
nested in its `memberFindings`, so an extra key met while trying a union member describes a
malformed value and never counts as the document's own unknown key.

<!-- px-check off validation modes, prose -->
| Mode | Question it answers | Unknown keys |
|---|---|---|
| `validateDocument(doc)` — strict, the default | *is this document exactly well-formed?* — before you ship | reported as errors |
| `validateDocument(doc, { strict: false })` | *is this document usable?* — what a reader accepts | tolerated (forward-compatible: an unknown key usually means a newer writer) |

These two are the whole public checking surface for a DOCUMENT — `validateDocument` and the
`isPxDocument` guard. The narrower checkers it is built from (per-part walkers) live on
`@pixodesk/svg-animator-core/internal` for the players and the editor.

#### Casting a value with its schema

Every schema can also turn an unchecked value into a typed one — the way to read any part of a
document without guessing its type:

```ts
import { PxKeyframeSchema, PxSchemaCastError } from '@pixodesk/svg-animator-core';

PxKeyframeSchema.is(value);          // a type guard: true narrows `value` to a keyframe
PxKeyframeSchema.cast(value);        // the keyframe, or throws PxSchemaCastError naming each problem's path
PxKeyframeSchema.castOrNull(value);  // the keyframe, or null
const { value: kf, problems } = PxKeyframeSchema.castOrFix(value);   // a repaired copy + what was repaired
```

- **`castOrFix` checks in one visit** and builds a NEW value: declared fields are checked and
  repaired (to the schema's default, or dropped), undeclared keys are kept as they are — it is as
  forgiving as a reader — and `problems` lists every repair (`PxCastResult`). The input is never
  modified.
- **Checked values are stamped.** Every object and array `castOrFix` builds remembers which
  schemas it satisfies, so `is` / `cast` / `castOrNull` on it answer at once instead of walking it
  again. The stamp is invisible to `JSON.stringify` and `Object.keys`; a copy, a clone or a saved
  file loses it and is simply checked again. Passing a stamped value to `castOrFix` returns it as it
  is, and an edited copy only re-checks what changed.
- `prepareDocument` runs `castOrFix` over the whole document in its `checked` stage (below), so
  every part of a prepared document casts for free.
- To walk a schema itself, `describeSchema(schema)` returns its structure (`PxSchemaDesc`: an
  object's fields, an array's item, a union's members, …). Each part is a `PxAnySchema` — a schema
  of some value — so a walker stays typed all the way down.

### Reading a document

`getAnimatorConfig(doc)`, `getChildren(doc)`, `getBindings(doc)` and `getDefinitions(doc)` read
the `animator` block, the element tree, the bindings and the definitions of a document without
knowing where they sit — reach for them over `doc.animator?.…` in a tool of your own.
`getAnimatorConfig` returns the block as the players read it, a `PxAnimatorRuntimeConfig`: the default timeline
(the one with no name) folded into top-level `duration`, `iterations`, `whenFinished` and the rest — with the settings of
the flow that plays (`delay`, `whenStopped`, the gate) — beside `actions`
and `flows` as written, and every flow's steps laid flat (`flowStepViews`). That flat shape is not
something to write — a file's `animator` is a `PxAnimatorConfig`, and `nestAnimatorTimeline` turns
the flat shape back into one.

### Variables in a tool of your own

The grammar of [bindings](#formulas) is exported, so a tool reads, checks and rewrites
them the way the players do. Four checks are on the main entry:

<!-- px-check signature pkg=core -->
```typescript
// ● True when a raw value is written as a formula — a string whose first character is `=`. It may
//   still fail to parse. A type guard: true narrows to string.
function isBindingText(raw: unknown): boolean;

// ● True for a valid name of a declared variable: an English letter or `_`, then letters, digits, `_`; not a
//   JS keyword, not a formula word or function.
function isVariableName(name: string): boolean;

// ● True when a value fits a variable of that type — a `vector` is 2 numbers (3 are kept open for a 3D vector).
function variableValueFits(type: PxVariableType, value: unknown): boolean;

// ● True when a variable declared so may hold the value — it fits the type and, for an `enum`, is one of its `values`.
function variableTakes(definition: Pick<PxVariableDefinition, 'type' | 'values'>, value: unknown): boolean;
```

The rest is on `@pixodesk/svg-animator-core/engine` (○):

```ts
import { toPxDocument } from '@pixodesk/svg-animator-core';
import { collectBindingSites, PxVariableBinding, PxVariablesRuntime, renameInBinding } from '@pixodesk/svg-animator-core/engine';
import card from './card.json';

const doc = toPxDocument(card);

// every place the document reads a variable, in tree order
for (const site of collectBindingSites(doc)) {
  console.log(site.nodePath, site.keyPath, site.text, site.binding?.names ?? site.error);
}

// one binding, parsed once, evaluated against any values — nothing is ever `eval`ed
const { binding } = PxVariableBinding.parse('=size / 2');
binding?.evaluate(name => (name === 'size' ? 80 : undefined));   // 40

// a rename that reaches inside formulas — only the name changes, the spacing stays
renameInBinding('=size/2', 'size', 'radius');       // '=radius/2'

// a renderer of your own: the document with every binding's current value written in
const drawn = new PxVariablesRuntime(doc, { variables: { bg: '#111827' } }, undefined).resolvedDocument(false);
```

- `collectBindingSites(root)` lists each `PxBindingSite`: `nodePath` (child indexes from the root), `keyPath`
  (keys from the node to the value — `['fill']`, `['transform', 'translate', 0]`, `['effects', 'repeater',
  'copies']`), the `text` as written, and the parsed `binding` — or the `error` that says why it does not parse.
- `PxVariableBinding.parse(text)` answers a `PxVariableBindingParseResult`, `{ binding?, error?, problem? }`;
  `PxVariableBinding.parseFormula(formula)` reads one without its `=` (an editor's text). A formula knows the `names`
  it reads and whether it `isFormula` (false for a lone name); `print()` writes it back normalised, `printFormula()`
  without the `=`, and
  `evaluate(read)` computes it through a `PxVariableReader` — `(name) => value | undefined`.
  `resultType(typeOf, problems)` tells the kind of its value without evaluating — a `PxFormulaResultType`:
  `number`, `boolean`, `string` or `list` — from a `PxFormulaTypeReader`, `(name) => kind | undefined`
  (`formulaResultTypeOf(type)` gives the kind of a declared type, `formulaResultTypeOfValue(value)` of a value),
  and adds a line to `problems` for every operator that gets the wrong kind. Its `root` is a tree of
  `PxFormulaNode`s: `PxFormulaNumber`, `PxFormulaBoolean`, `PxFormulaText`, `PxFormulaVariable`,
  `PxFormulaNegate` (a leading minus), `PxFormulaNot` (`!`), `PxFormulaBinary` (two operands and a
  `PxFormulaOperator`: `+` `-` `*` `/` `%`, `<` `<=` `>` `>=`, `==` `!=`, `&&` `||`), `PxFormulaChoice` (`a ? b : c`),
  `PxFormulaList` (`[a, b]`), `PxFormulaIndex` (`list[i]`), `PxFormulaCall` (a function) and `PxFormulaConstant` (`pi`).
- `renameInBinding(text, from, to)` returns text that is not a formula, or does not name `from`, unchanged;
  `renameInFormula(text, from, to)` does the same to a formula's text with or without its `=`.
- `PX_FORMULA_MARK` is the `=` every formula in a file starts with; `variableNameKey(name)` is the key two names clash
  on — names are unique ignoring letter case.
- `isVariableReadName(name)` is true for any name a binding may read — a declared one, or a dotted predefined
  one; `isPredefinedVariableName(name)` only for the player's own (`player.pointer`, …).
- `PxVariableDefinitionSchema` is the schema of one declaration, a `PxVariableDefinition` — cast one with it like
  any other part ([Casting a value with its schema](#casting-a-value-with-its-schema)).
- `PxVariablesRuntime` holds one player's values; `resolvedDocument(false)` is the document with each binding's
  current value written in, ready for `prepareDocument`. The runtime as a whole is described for player authors
  in the [Variables guide](../library/variables.md#for-player-authors).

### Preparing a document

`prepareDocument(doc, options?)` is the one call that lowers a document as far as you need —
always in this order — and remembers how far it got:

<!-- px-check off stage ladder, prose -->
| Stage (`PxDocStage`) | What is done |
|---|---|
| `current` | migrated to the schema this build reads — [Versioning](#versioning) |
| `checked` | checked and repaired against the schema in one visit, every part stamped — see [Casting a value with its schema](#casting-a-value-with-its-schema); `onProblems` receives what was repaired |
| `resolved` | the animator config's runtime view computed once and attached: `getAnimatorConfig` on the result is a plain read |
| `plain` (the default) | materialized for an engine — [Materializing a document](#materializing-a-document), below — what the Web Animations API or the frame loop consumes directly |

- **The input is never changed.** The result is a new document stamped with its stage
  (`documentStage(doc)`); the stamp is invisible to `JSON.stringify` and `Object.keys`, and a
  saved or cloned copy loses it.
- **Prepared once, trusted after.** Preparing a document that already reached the stage (for the
  same engine) returns it unchanged — passing a prepared document on and preparing it again "just
  in case" costs nothing. The result's type, `PxPreparedDocument`, says it was prepared.
- **Edits start over.** The stamp is trusted only while the document keeps the animator config it
  was prepared with; an edited copy is a new object and is prepared afresh.
- `freshIds: true` mints new ids on the result — needed before putting the same animation on a
  page twice.

```ts
import { prepareDocument, documentStage, getAnimatorConfig } from '@pixodesk/svg-animator-core';
import doc from './bouncing-ball.json';

const ready = prepareDocument(doc, { freshIds: true });   // current → checked → resolved → plain
documentStage(ready);                                      // 'plain'
getAnimatorConfig(ready)?.duration;                        // a property read — nothing re-derived
prepareDocument(ready) === ready;                          // true: trusted, nothing redone
```

### Materializing a document

`materializeAllInTree(doc, engine)` — the `plain` step of `prepareDocument` — expands every
indirection into plain nodes and plain keyframes, a tree any renderer can walk:

1. **Effects** — every `node.effects` becomes real nodes, wrappers and defs.
2. **Animations** — every `animate` entry is lowered to its [compiled form](#compiled-animation--the-low-layer):
   values typed by kind, easings resolved, each `loop` expanded into explicit keyframes, the static
   `transform` composed under the animated one, and a motion path (tangented `transform` keyframes,
   `autoOrient`) sampled into plain `{ translate, rotate }` keyframes — or, for the frame loop, kept
   to be evaluated each frame.
3. **Animated `<use>`** — replaced by a `<g>` with a deep clone and fresh ids.
4. **Rest poses** — an animated property with no static value gets the value of its **first
   frame** as a plain attribute. At rest — not yet played, or cancelled — a player shows the
   static document, and a node an effect generated (a `transformBy` wrapper, a mask's inverse
   chain, a glyph on a path) has no static value of its own: without this step it sits at the
   identity until something plays. A node that still animates one part as its own channel
   (`translate`, `rotate`, `scale`, `skew` — the [deprecated form](#transforms)) gets its pose
   in `transform`, as a record of parts. The value is what the engine itself writes at the first
   frame, never "the first keyframe" (keyframes may begin before time 0). An authored static
   value is left alone, and the step never changes the animation — only the frame shown at
   rest: the engine is run again with the poses in place, and a pose that changes anything it
   writes, at any point of the iteration, is taken back.

Step 3 runs when `engine` is `native`, as does the sampling in step 2. Pass `native` for **any renderer without live `<use>`
propagation** (including `react-native-svg`); `js` only for the DOM, which resolves `<use>`
natively.

```ts
import { materializeAllInTree, generateNewIds, PxTimelineEngine } from '@pixodesk/svg-animator-core';
import { calcAnimationValues, normalizeBindings } from '@pixodesk/svg-animator-core/engine';
import doc from './bouncing-ball.json';

const plain = generateNewIds(materializeAllInTree(doc, PxTimelineEngine.native));

// values at any time, no renderer involved
for (const binding of normalizeBindings(plain, PxTimelineEngine.js) ?? []) {
  const values = calcAnimationValues(binding.channels, 500);   // t = 500 ms
  console.log(binding.id, values);   // → _px_… { transform: 'translate(200,129.65)' }   (the bouncing ball on its way down; the id is a fresh one)
}
```

This is exactly how the React Native player precomputes its tracks and how the web frame loop
renders each tick. The two sampling calls come from `@pixodesk/svg-animator-core/engine`, the entry
for player authors.

`normalizeBindings` hands back each element as a `PxNormalizedBinding`: its id and its
`channels` (`PxRuntimeAnimation`) — one compiled animation (`PxCompiledAnimation`) per animated
property, shifted from content ms into window ms. An authored entry (an unprepared document, the
pre-rendered builds) is compiled there. What a property's values ARE is decided once and carried
as its `kind` (`PxValueKind`): a colour as RGBA numbers (`PxRgba`), `d` as bezier paths
(`PxPathValue`), `transform` as a parts record, a number with its unit (`"20%"` → `"80%"` blends and
stays a percentage); a value that fits no blendable kind (`url(#a)` → `url(#b)`) switches at the
halfway point instead of blending. Easings are resolved (`PxCubicBezier`); each keyframe is a
`PxCompiledKeyframe`, typed by its kind.

### Writing your own player

Implement `PxPlatformAdapter` and hand it to `createAdapterSvgAnimationPlayer` — both from
`@pixodesk/svg-animator-core/engine`, the entry for player authors; the engine handles timing,
delay, iterations and their direction, the play actions, playback rate and the lifecycle callbacks, then calls you
with plain attribute writes:

```ts
import { materializeAllInTree, generateNewIds, PxTimelineEngine } from '@pixodesk/svg-animator-core';
import { createAdapterSvgAnimationPlayer, type PxPlatformAdapter } from '@pixodesk/svg-animator-core/engine';
import doc from './bouncing-ball.json';

const flatDoc = generateNewIds(materializeAllInTree(doc, PxTimelineEngine.js));

const adapter: PxPlatformAdapter = {
  isConnected: () => true,
  setAttribute: (id, attrName, value) => { /* apply to your element */ },
};

const api = createAdapterSvgAnimationPlayer(flatDoc, adapter, { onFinish: () => console.log('done') });
api.timeline.start();
```

Frame scheduling uses `requestAnimationFrame` when it exists and falls back to `setTimeout`, so
the engine runs in browsers, React Native and test environments.

### Reference

The calls above, and the rest of what you would call directly, in signature form. Marks:
● user-facing · ○ advanced document tooling · ▪ internal — see
[the API at a glance](../library/README.md#the-api-at-a-glance).

<!-- px-check signature pkg=core -->
```typescript
// ○ The one lowering pipeline — current → resolved → plain — stamped on the result; a document
//   that already reached the stage comes back unchanged (see Preparing a document).
function prepareDocument(doc: PxDocument, options?: PxPrepareOptions): PxPreparedDocument;
function documentStage(doc: PxDocument): PxDocStage | undefined;   // undefined = a raw document

interface PxPrepareOptions {
    stage?: PxDocStage;          // 'current' | 'checked' | 'resolved' | 'plain' (the default)
    engine?: PxTimelineEngine;   // what `plain` materializes for; default: the document's own
    freshIds?: boolean;          // mint new ids on the result
    onProblems?: (problems: ReadonlyArray<PxValidationFinding>) => void;   // what `checked` repaired
}

// ○ Run the whole materialization pipeline: effects → loops → motion paths →
//   <use> instances → rest poses, always in this order. This is exactly what the player
//   runs internally, so a document materialized here plays identically — the way
//   to feed a renderer that has no effects support. `resolveTimelineEngine`
//   turns a document's `timeline.engine` into this argument.
function materializeAllInTree(
    doc: PxDocument,
    engine: 'native' | 'js',
    options?: { motionPath?: MotionPathMaterializationOptions },
): PxDocument;

// ○ One stage of it: `node.effects` → plain renderable nodes (+ generated defs).
function materializeNodeEffects(root: PxNode): ApplyResult;

// ● The cheap shallow gate — "is this a Pixodesk document at all?" (a type guard). With
//   `validateDocument` below, the whole public checking surface.
function isPxDocument(doc: unknown): boolean;   // a type guard: true narrows to PxDocument

// ● THE whole-document check — the ONE public answer: the wire schema (undeclared
//   keys included under strict), every `effects` bucket, the glyph-font, easing and variable
//   references and the version stamp. Answers `{ valid, errors, findings }`: problem lines
//   (`path: what is wrong`) and their structured twins; never throws. Every player runs the
//   same check on load and prints the problems as one console warning — call this before
//   shipping a document instead of relying on the console.
function validateDocument(doc: unknown, options?: { strict?: boolean }): PxValidationResult;
//   `strict` (default true) rejects keys the schema does not declare — right before you ship.
//   `{ strict: false }` tolerates them, which is what a READER wants: an unknown key usually
//   means a newer writer — worth a warning, never a refusal. The narrower checkers live on
//   the `/internal` entry.

// ── Declarative playback plumbing — what the React / Vue / React Native
// components are built FROM, public for anyone building a component of their own. ○
// ONE executor performs every button (from `/engine`): `createPlayExecutor(api, cfg, raf)`
//   builds a `PxPlayExecutor` over any `PxPlayTarget` from a `PxPlayExecutorConfig` — its flat `startPlayback()` (from
//   the start, always), `playPlayback()` (start or carry on), `stopPlayback(behavior?)` per `whenStopped`,
//   `pausePlayback()` / `resumePlayback()`, `seek(totalMs)` (the seek rule), `leaveView(behavior)` / `returnToView()`
//   (the visibility gate's edges), `onNaturalFinish()` when the engine's clock reaches an end (the playback's finish,
//   then the timeline's `whenFinished` — or the end of a return leg); it owns the states the
//   engines cannot report (paused · finished · returning) and tells the playback events (`PxPlaybackListeners`);
//   `executorConfigOf(view)` reads that config from the runtime view
//   (a `PxApiExtrasConfig`); `ensurePlayExecutor(api, cfg, raf)` reuses the one an engine attached;
//   `composeApiExtras(api, cfg, raf)` completes an engine's primitives (a `PxApiExtrasTarget`) with `timeline`
//   (`PxApiExtras`) — the five buttons, the seeks, the state reads and every per-iteration and
//   at-speed read over the engine's ONE clock (`getTotalTime()` / `setTotalTime()`); the result is a
//   `PxComposedAnimationPlayerApi`. `PxEngineAnimationPlayerApi` is what an engine constructs — the primitives
//   (`play` / `pause` are the clock on / off). `forwardPlaybackControls(target, write)` builds the forwarding
//   `timeline` every wrapper hands out (`PxPlaybackWrite` names each write call).
//
// ○ The props side (from `/engine`): `resolvePlaybackWorld(iterations)` says what `playback` drives — a
//   POSE on a one-shot document (`PxPlaybackWorld.oneShot`) or a PLAYBACK on a looping one;
//   `resolveDeclarativePlayback(args: PxDeclarativeArgs)` turns a change of the `playback` prop
//   (`PxDeclarativeProps`, a `PxPlayback` position) into the buttons to press (`PxDeclarativeAction`: `startPlayback` ·
//   `stopPlayback` · `pausePlayback` · `resumePlayback`); `applyDeclarativeAction(api: PxDeclarativeTarget, action)` presses one
//   on `player.timeline` or a component's forwarder.
//
// ○ The document side (from `/engine`): `applyPlaybackOverride(doc, { timelineOptions, actions })`
//   folds a mount's override into the file's — the first timeline's timing merged, a flow's settings given to
//   every flow the file has, the `actions` list SET
//   as a whole when given (`withActions(doc, actions)`);
//   `withControlMode(doc, mode)` then applies the control mode — `withStaticPicture(doc)` for `static`,
//   `withoutTriggerDriver(doc)` (an EMPTY triggers block) for the other modes that switch the file's triggers
//   off, the document as it is for `actions`; `triggerActionFor(triggers, state, event, whenFinished)`
//   is the state rule every wiring reads an event through; `fillModeOf(whenIdle, whenFinished)`
//   is the `PxFillMode` (`animation-fill-mode`) those two settings spell, for CSS and the WAAPI engine — see
//   [Playback settings & triggers](../library/playback-and-triggers.md#for-player-authors--the-same-rules-exported).

// ● Per-instance playback override, shared by every player. `patch` is a
//   recursive partial of the document's `animator` block; objects merge key by key,
//   values replace, and a key left out changes nothing (there is no delete — to get
//   a default, set it). Pure — the document is not modified; the result shares every
//   untouched subtree by reference. Warnings say what could not be applied
//   (e.g. clock-only keys aimed at a scroll timeline).
function applyAnimatorConfig(
    doc: PxDocument,
    patch: PxAnimatorConfigPatch,
): { doc: PxDocument; warnings: Array<string> };

// ○ The same merge one level down, on the config object itself.
function mergeAnimatorConfig(
    base: PxAnimatorConfig | undefined,
    patch: PxAnimatorConfigPatch,
): PxAnimatorConfigMergeResult;

// ○ The schema version this build reads, parsed — see Versioning, below.
//   `formatWireVersion(PX_WIRE_VERSION)` gives the "a.b.c" string back.
const PX_WIRE_VERSION: PxWireVersion;
function readWireVersion(doc: unknown): PxWireVersion | undefined;          // animator.version (or meta.animator.version)
function convertWireDocument(doc: unknown): PxWireConversionResult;     // up to this schema; never refuses, never mutates
function downgradeWireDocument(doc: unknown, target: PxWireVersion): PxWireDowngradeResult;   // all or nothing

// ○ Deep-clone a document with fresh ids and internal references rewritten — for a renderer
//   of your own; every player already does this for each render.
function generateNewIds(doc: PxDocument): PxDocument;

// ○ (from `/engine`) Playback on a non-DOM target: implement the adapter, get the frame-loop engine.
function createAdapterSvgAnimationPlayer(
    doc: PxDocument,
    adapter: PxPlatformAdapter,
    callbacks?: PxEngineCallbacks,
): PxComposedAnimationPlayerApi;   // the engine's primitives + `timeline` and `flow` — a page uses these two

interface PxPlatformAdapter {
    isConnected(): boolean;                                     // is the target still mounted
    setAttribute(id: string, attrName: string, value: string): void;
    release?(): void;                                           // put back every attribute it set, as it found it — also what
                                                                //   `whenIdle: 'static'` rests on; without it, the first frame
}

// ● (from `/engine`) Decides who controls a player, from the props or options you gave it. The web
//   player, the pre-rendered builds, React, Vue and React Native all call this, so they always
//   decide the same way. The first match wins:
//     1. `showAsStatic` set                    → `static`: the picture as drawn — no triggers, no
//        scroll, every playback call ignored (PX1506)
//     2. `showAtProgress` or `showAtTime` set  → `fixedTime`: you control the position
//     3. `playback` set                   → `playback`: you hold the playback's position ('off' · 'on' ·
//        'paused'; a change of position presses one button — flow.start / pause / resume / stop)
//     4. `disableActions` set (or `actions: null`) → `manual`: no triggers, your code
//        presses the buttons
//     5. otherwise                        → `actions`: the document's own triggers, or the
//        `actions` list you passed
//   If you set props from more than one line (JavaScript — TypeScript's `PxControlProps` takes
//   one family at a time), the result includes a ready-made warning to show (PX1501; also for
//   `showAtProgress` beside `showAtTime` — `showAtProgress` wins). `playerRef` never changes the
//   result: it is a handle for calling methods, not an instruction. It reads `PxAnyControlProps`:
//   every control prop, in any mix (`PxCommonControlProps` is the three every player takes).
function resolveControlMode(props: PxAnyControlProps): PxResolvedControlMode;

// ● (from `/engine`) True when that mode has to take the document's own triggers over — every mode
//   except `actions`, the default: the player gives the document an EMPTY triggers list
//   (`withoutTriggerDriver`), and for `static` the picture as drawn (`withStaticPicture`).
function controlModeTakesOverTrigger(mode: PxControlMode): boolean;
```

### Everything else this package exports

Names marked **`/engine`** come from `@pixodesk/svg-animator-core/engine`: the engine wiring the
players share — the time contract, the component control rules, the runtime form and the platform
adapter. You need it only to build a player; everything else is on the main entry.

<!-- px-check exports @pixodesk/svg-animator-core -->
| Group | Identifiers | Audience · what it is for |
|---|---|---|
| Wire types | `PxDocument`, `PxDocumentJson` (the shape a JSON import has), `toPxDocument(doc)` (○), `PxNode`, `PxSvgNode`, `PxAnimatorConfig`, `PxTimeline`, `PxActions`, `PxTriggerEvents`, `PxElementAnimation`, `PxPropertyAnimation`, `PxKeyframe`, `PxLoop`, `PxBinding`, `PxDefinitions`, `PxEffects`, `PxTransformParts`, `PxBezierPath`, `PxGlyph`, `PxGlyphFont`, `PxAnimationDefinition`, `PxScrollMomentWire`, `PxScrollLastMomentWire`, `PxHoldOnScreen`, `PxVec2`, `PxTransformValue`, `PxEasing`, `PxStepEasing` | ● the shapes in [Schema at a glance](#schema-at-a-glance) |
| Player API types | `PxAnimationPlayerApi<TRoot>`, `PxTimelineControls`, `PxEngineAnimationPlayerApi<TRoot>` (○), `PxEngineCallbacks`, `PxPlatformAdapter` | ● platform-neutral; the web fixes `TRoot` to `Element`; `PxTimelineControls` is `player.timeline` — everything a page does to the animation. **`/engine`**: `PxEngineAnimationPlayerApi`, `PxPlatformAdapter`. `PxEngineCallbacks` is what an engine takes — the lifecycle on top of `PxDiagnosticsConfig` |
| Variables | `PxVariableType`, `PxVariableDefinition`, `PxVariableValue`, `PxPredefinedVariable`, `PxVariablesApi`, `PxVariablesOptions`, `isBindingText(raw)`, `isVariableName(name)`, `variableValueFits(type, value)`, `variableTakes(definition, value)` | ● declared variables and their values — [Variables](#variables). `PxVariablesApi` is `player.variables` and the handle's `variables`; `PxVariablesOptions` the `variables` · `variant` · `cssVariables` options and props — [Variables guide](../library/variables.md); the four checks — [Variables in a tool of your own](#variables-in-a-tool-of-your-own) |
| Variable engine | `PxVariablesRuntime`, `PxVariableChanges`, `applyVariablesProp(api, prev, next)`, `PxVariableBinding`, `PxVariableBindingParseResult`, `PxVariableReader`, `PxFormulaNode`, `PxFormulaNumber`, `PxFormulaVariable`, `PxFormulaNegate`, `PxFormulaBinary`, `PxFormulaConstant`, `PxFormulaCall`, `PxFormulaOperator`, `PxFormulaProblem`, `PxFormulaSpan`, `formulaTokens(text)`, `PxFormulaToken`, `PxFormulaTokenKind`, `PX_FORMULA_FUNCTIONS`, `PxFormulaFunction`, `PxFormulaParam`, `PxFormulaFunctionName`, `formulaFunctionOf(name)`, `formulaFunctionForms(fn)`, `formulaFunctionParamAt(fn, index)`, `formulaFunctionTakes(fn, count)`, `PX_RANDOM_BASE_VARIABLE`, `renameInBinding(text, from, to)`, `isVariableReadName(name)`, `isPredefinedVariableName(name)`, `collectBindingSites(root)`, `PxBindingSite` | ○ **`/engine`** · one player's values and the binding grammar — [Variables in a tool of your own](#variables-in-a-tool-of-your-own), [For player authors](../library/variables.md#for-player-authors) |
| The page | `PX_VARIABLE_ATTR_PREFIX`, `variableValueFromText(type, text)` (○), `variableValueText(type, value)` (○), `PxTellPage`, `PxToldVariable` (○) | ● a variable and the page around the animation — the attribute `data-px-var--<name>` and its text both ways, `tellPage`'s word; **`/engine`**: `PxToldVariable`, one entry of `runtime.toldVariables()` — [The page and its variables](../library/variables.md#the-page-and-its-variables) |
| Variable plumbing | `resolveVariableBindings`, `PxResolveBindingsOptions`, `PX_VARIABLE_NODE_MARK`, `PX_SHOW_ONE_CHILD_POSITION_MARK`, `isShowOneChildPositionSite`, `isKeyframeSite` (○), `isPerFrameVariable`, `isTimelineSettingSite` (○), `isTimelineCurrentTimeSite`, `timelineIndexOfSite`, `drivenPlayheadMs`, `drivenSmoothingMs`, `PX_TIMELINE_FORMULA_KEYS`, `PX_FLOW_FORMULA_KEYS`, `PX_CSS_DELIVERABLE_PROPERTIES`, `PX_PREDEFINED_VARIABLES`, `PX_PREDEFINED_PREFIX`, `PX_RANDOM_BASE_DEFAULT`, `PxPredefinedDefinition`, `predefinedVariableOf`, `viewBoxCenterOf`, `nodeKeyOf`, `bindingPlaceOf`, `nodeAtPath`, `isDirectWriteSite`, `cssDeliverableKey`, `cssVarValue`, `firstKeyframeValue`, `isAnimatedVariableValue`, `isVariableValue`, `variableDefaultFits`, `bindingUsesFunctions`, `domAttributeOf`, `PX_TRANSFORM_PART_MARK`, `transformByPartOf`, `isDirectWriteTransformPartSite`, `transformPartWrapperKey`, `transformPartWrapperKeys`, `transformByPartWrapperTransform`, `TransformPart` | ▪ what the players and the editor share to write a binding's value in, deliver it as CSS, and write it straight to a rendered element — a bound `transformBy` part to its own wrapper; `bindingUsesFunctions` — whether a value calls a function or reads `pi`; a timeline's `currentTime` — its site, the timeline it is in, where its playhead stands and its smoothing |
| Component contract | `PxAnimationPlayerHandle`, `PxAnimationPlayerCallbacks`, `PxPlaybackListeners` (○), `PxCommonControlProps`, `PxControlProps`, `PxPlayback`, `PxControlMode`, `PxResolvedControlMode`, `resolveControlMode(props)`, `controlModeTakesOverTrigger(mode)`, `resolveDeclarativePlayback(args)` (○), `PxDeclarativeAction` (○), `PxDeclarativeProps` (○), `PxDeclarativeArgs` (○), `PxDeclarativeTarget` (○), `applyDeclarativeAction(api, action)` (○), `resolvePlaybackWorld(iterations)` (○), `PxPlaybackWorld` (○), `prepareDocumentForRender(doc)` (▪), `renderPxTree(node, factory)` (▪), `PxElementFactory` (▪), `PxElementSpec` (▪) | ● what the React / Vue / React Native components share: the imperative handle (`timeline.start()`, `timeline.stop()`, `timeline.pause()`, `timeline.resume()` …), the callback set (`PxPlaybackListeners` is its playback subset — the buttons' events and the finish, what the executor tells), the props that pick a mode and the one rule that picks it — [the API at a glance](../library/README.md#the-api-at-a-glance). `PxCommonControlProps` is the three control options EVERY player takes — `showAsStatic` · `disableActions` · `actions` (none of them: the file's own triggers drive); `PxControlProps` is a union — ONE driver family at a time compiles (`showAsStatic` · `showAtProgress` · `showAtTime` · `playback` · `disableActions` · `actions`); `resolveControlMode` reads `PxAnyControlProps` — every control prop in any mix — so a JavaScript caller still gets its PX1501 warning, and answers a `PxResolvedControlMode` (the `PxControlMode` — `static` · `fixedTime` · `playback` · `manual` · `actions` — and the warnings). `PxPlayback` is what the `playback` prop accepts (`off` · `on` · `paused` — the positions a host can ask for; `PxPlaybackState` is what the player reports); `resolveDeclarativePlayback` turns a change of position into the buttons to press (`PxDeclarativeAction`). **`/engine`**: `PxControlProps`, `PxControlMode`, `PxResolvedControlMode`, `resolveControlMode`, `controlModeTakesOverTrigger` and the ○ names. `renderPxTree` is THE renderer of every DOM player: it makes each decision about a document — tags, attribute names and values, sanitization, styles, text — and a player supplies only a `PxElementFactory`, "create an element from this finished `PxElementSpec`" (a DOM node, a React element, a Vue vnode). `prepareDocumentForRender` is the document it is given: materialized, then fresh ids |
| Engine rules | `resolveTimelineEngine(engine)`, `isNativeForced(engine)`, `mayUseNativeScrollTimeline(engine)` | ○ **`/engine`** · how a `timeline.engine` resolves to an engine / to the browser's ScrollTimeline — the players' own decision helpers |
| Playback defaults | `PX_PLAYBACK_DEFAULTS`, `resolveTriggers(triggers)`, `PxResolvedTriggers`, `triggerEventList(events)`, `resolveActions(view, whenFinished)`, `PxResolvedActions`, `resolveGate(view)`, `PxResolvedGate` | ○ what an absent key means (`stopPlaybackBehavior` `jumpToStart` · `whenFinished` `hold` · `outOfViewBehavior` `pause`, `whenIdle` 'static', threshold 0.5, debounce 150 ms — and no `flow.start`: an absent trigger block names no event) — the one table every player reads. `resolveTriggers` groups the actions by playback action, each an array of the events it may name (`triggerEventList` normalises one entry or several), derives `flow.resume` unless an action names it (`derivedResume`), lists the state rules, and reads an absent list and an empty one both as nothing; `resolveActions` defaults `whenStopped`, `whenOutOfView` and `whenFinished` (`{ stopPlayback, outOfView, whenFinished }`); `resolveGate` defaults the gate (`whenOutOfView`, threshold, debounce). **`/engine`**: `resolveTriggers`, `PxResolvedTriggers`, `triggerEventList`, `resolveActions`, `PxResolvedActions`, `resolveGate`, `PxResolvedGate` |
| Trigger lists | `PxTriggerList`, `allowedTriggerEvents(list)`, `counterpartTriggerEvent(event)`, `derivedResume(startPlayback, stopPlayback, pausePlayback)`, `triggerIssues(triggers)`, `PxTriggerIssueKind`, `PxTriggerIssue` | ○ the playback actions by name (`flow.start` · `flow.play` · `flow.stop` · `flow.pause` · `flow.resume`); the events each may name (the schema is built from it); the event that undoes another (`hoverIn` ↔ `hoverOut`, `click` → `click`); the derived resume; every problem with the actions as a `PxTriggerIssue` (`eventNotAllowed` · `collision` · `resumeExtra` · `resumeMissing`) — [Which events each action may name](../library/playback-and-triggers.md#which-events-each-action-may-name). **`/engine`**: the four functions and `PxTriggerIssue` |
| State rule | `PxPlaybackState`, `PxTriggerAction`, `triggerActionFor(triggers, state, event, whenFinished)`, `triggerListsEvent(triggers, event)` | ○ the playback's state (`PxPlaybackState`: off · playing · paused · finished · returning · destroyed) picks the lists an event is read from, first match wins (`whenFinished` orders them while finished), and the answer is a button — `flow.start`, `flow.play`, `flow.stop`, `flow.pause` or `flow.resume`; `triggerListsEvent` says which listeners to attach — [Triggers](../library/playback-and-triggers.md#triggers--when-it-plays). **`/engine`**: the two functions |
| Play executor | `PxPlayExecutor`, `createPlayExecutor(api, cfg, raf)`, `ensurePlayExecutor(api, cfg, raf)`, `executorConfigOf(view)`, `PxPlayTarget`, `PxPlayExecutorConfig`, `composeApiExtras(api, cfg, raf)`, `PxApiExtrasConfig`, `PxApiExtrasTarget`, `PxApiExtras`, `fillModeOf(whenIdle, whenFinished)` | ○ the ONE performer of every button — the triggers, the `playback` prop, the visibility gate and the api's `timeline.start()` / `timeline.play()` / `timeline.stop()` / `timeline.pause()` / `timeline.resume()` all call it — and the composed api members built on it; `fillModeOf` is the `animation-fill-mode` the two wire settings spell, for CSS and the WAAPI engine — see the signature block above. **`/engine`**: all but `PxPlayExecutor` |
| Time contract | `seekCeilingMs`, `progressSpanMs`, `clampSeekMs`, `timeToProgress`, `progressToTimeMs`, `isValidPlaybackRate`, `PX_RATE_REJECTED`, `createRunClock`, `isReversedIteration`, `iterationTimeOf` + | ○ **`/engine`** · the one meaning of time, seeking and rate that every engine implements — see `PxAnimationPlayerApi` |
| Diagnostics | `createDiagnostics(config?, prefix?)` (▪) → `PxDiagnostics`, `PxDiagnosticCode`, `PxDiagnosticKind` + `PxDiagnostic`, `PxDiagnosticsConfig` | ● the one channel every player reports through: `onWarning` / `onError` with a `code` saying what happened and a `kind` saying who can act, falling back to the console — see `PxEngineCallbacks`. The text is not shipped: `PxDiagnosticCode` is a number, described on the [codes page](../diagnostics.md) |
| Enum values | `PxEasingType`, `PxTimelineEngineSetting`, `PxTimelineEngine`, `PxGradientType`, `PxUnits`, `PxGradientSpreadMethod`, `PxLoopRepeatAt`, `PxLoopDirection`, `PxStrokeTrimSubPaths`, `PxCloneOmit` (`clone.omit` → `'translate'`), `PxMaskType`, `PxPathOverflow`, `PxLengthAdjust`, `PxTextPathMethod`, `PxTextPathSpacing`, `PxPlaybackDirection`, `PxTriggerEvent`, `PxStopPlaybackBehavior`, `PxWhenFinished`, `PxOutOfViewBehavior`, `PxWhenIdle`, `PxFillMode`, `PxScrollFollows`, `PxScrollMoment`, `PxScrollLine`, `PxScrollAxis`, `PxHoldAt`, `PxAlongPathMode`, `PX_TRANSFORM_PART_KEYS` | ● named values instead of bare strings — each is a const namespace AND the type derived from it, so `PxTriggerEvent.click` and `event: PxTriggerEvent` come from one import. `PxFillMode` is the one that is not a wire key: the engines' `animation-fill-mode`, derived from `whenIdle` and `whenFinished` by `fillModeOf` |
| Scroll words | `PX_SCROLL_MOMENT_ORDER`, `followsElement(follows)`, `scrollLineShare(line, fallback)` | ○ the seven moment words in scroll order (two words in the wrong order are a validation warning); whether a `follows` word follows an element (the `…DomElement` words) or a scrolled amount (the `…Scroll` words); a line of an exact place as a share from the start edge (`top` / `left` 0, `center` 0.5, `bottom` / `right` 1) — [Following the scroll](../library/playback-and-triggers.md#following-the-scroll) |
| Browser spelling | `cssPlaybackDirection(direction)`, `cssRangeOfMoment(moment, fallback)`, `PxCssPlaybackDirection`, `PxCssRangeName` | ▪ a camelCase format value spelled the way CSS / Web Animations take it (`alternateReverse` → `'alternate-reverse'`; a moment as a view-timeline range, `fullyIn` → `entry 100%`, or none when the browser cannot say it), where a player or the editor's CSS export hands it to the browser |
| Schema version | `PX_WIRE_VERSION`, `PX_WIRE_BASELINE_VERSION`, `PX_WIRE_STEPS`, `PX_WIRE_VERSION_KEY`, `PxWireVersionRelation`, `parseWireVersion`, `formatWireVersion`, `readWireVersion`, `compareWireVersion`, `wireVersionAdvice`, `convertWireDocument`, `downgradeWireDocument`, `applyWireSteps`, `schemaChangeRef`, + `PxWireVersion`, `PxWireVersionStep`, `PxWireConversionResult`, `PxWireStepKind`, `PxSchemaChangeCode`, `PxWireConversionOptions` | ○ read, compare and convert a document's `animator.version` — [Versioning](#versioning). `PX_WIRE_SCHEMA_VERSION` (▪) is the string behind `PX_WIRE_VERSION`, on `/internal`; `upTimelineAndElementWords` (▪ `/internal`) brings a document stamped 1.28 in its first spelling over to the amended one, for a writer's own files |
| Schema release | `schemaFieldUniverse`, `diffFieldUniverse`, `planSchemaRelease`, `releaseLogProblems` | ▪ the field inventory and bump rule behind `scripts/schema-release.mjs` |
| Diagnostics | `diagnoseDocument(doc)` → (`{ problems }`), `reportDocumentDiagnostics(doc, where, diag?)`, `PX_UNKNOWN_KEY_ERROR`, `PX_VALIDATION_ROOT_SEGMENT` | ▪ the load-time check every player runs; call `validateDocument` instead |
| Validation | `isPxDocument`, `validateDocument(doc, options?)` → `PxValidationResult` | ● the shallow guard, and THE one deep check: `{ valid, errors, findings }`. `isValidPxDocument`, `validateNodeEffects`, `validateDeprecatedTransformChannels`, `validateEasingRefs`, `validateVersionStamp` (▪) are on `/internal`; `validatePathCommands` and `unsupportedPathCommandsOf` (▪, `/internal`) are the load-time PX1117 check |
| Document accessors | `getAnimatorConfig`, `getChildren`, `getBindings`, `getDefinitions` | ○ read a document without knowing its internals. `legacyAnimatorOf` (▪) is the raw config at the pre-rendered SVG's `meta.animator` address — unchecked: cast it with `PxAnimatorConfigSchema` |
| Flows and actions | `PxTimelineHandle`, `PxFlowMoveOptions`, `PxFlowStep`, `PxTimelineSegment`, `PxFlowStepRef`, `PxFlowEntryRef`, `PxTimelineSegmentRef`, `PxTimelineAction`, `PxPlaySegmentActionArgs`, `PxFlow`, `PxStream`, `PxFlowSettings`, `PxStepTransition`, `PxTransitionStart`, `PxSameAttribute`, `PxTransitionStepState`, `PxNextStepStart`, `PxIfInterrupted`, `PxJumpTransition`, `PxShowEffect`, `PxShowOneChildEffect`, `PxFlowAction`, `PxActionEntry`, `PxActionName`, `PxActionArgs`, `PxFlowPlaybackActionArgs`, `PxGoToActionArgs`, `PxFlowStepActionArgs`, `PxActionWhen`, `PxActionEvent`, `PxStepEvent`, `PxFlatAction` (○), `PxFlowStepView` (○), `PxTimelineTrack`, `PxFlowHandle`, `PxStreamHandle`, `PxPlaybackButtons`, `PxFlowControls`, `PxFlowStepProps`, `PxRunListProps`, `PX_DEFAULT_ID`, `PX_DEFAULT_TIMELINE`, `PxTriggerEventEntry`, `PxTriggerEventObject`, `PxTriggerEventFilter`, `PxVariableAction`, `PxVariableSetActionArgs` | ● several timelines, flows, their streams and steps, and the entries that move them ([Flows](../library/playback-and-triggers.md#flows--named-steps-of-the-animation)) — the wire types (a step and its `segment`, a stream, a flow and its six settings, how one step hands over to the next — its `starts`, `sameAttribute`, `previousStep` / `nextStep`, `nextStepStartsAt` and `ifInterrupted` words —, how a jump is made, the `show` and `showOneChild` effects, one entry of `actions`, its `name`, its `with` by name, its `when`, its trigger's event — a page event or a step's moment, `flowStep.started` · `flowStep.finished` — one `byTimeline` entry), the flat views the engines read (`PxFlatAction` — one action per trigger, `PxFlowStepView` — a step with its `segment` laid flat), the handles `player.getFlow(name)`, its `getStream(name)` and `player.getTimeline(name)` (the five buttons, `PxPlaybackButtons`; a go-to takes the step's name, then `{ transition }`), the components' `flowSteps`, `flow` and `timelines` props, `default` — the name the engines give the step of a timeline no step names, `""` — theirs for the timeline with no name; an event in core's helpers: a word or `{ event, element, selector, with }` |
| Flows and actions — schemas | `PxFlowStepSchema`, `PxTimelineSegmentSchema`, `PxFlowStepRefSchema`, `PxFlowEntryRefSchema`, `PxTimelineSegmentRefSchema`, `PxPlaySegmentActionArgsSchema`, `PxFlowSchema`, `PxStreamSchema`, `PxFlowSettingsSchema`, `PxStepTransitionSchema`, `PxJumpTransitionSchema`, `PxActionEntrySchema`, `PxFlowPlaybackActionArgsSchema`, `PxGoToActionArgsSchema`, `PxFlowStepActionArgsSchema`, `PxActionWhenSchema`, `PxTimelineTrackSchema`, `PxTriggerEventObjectSchema`, `PxTriggerEventFilterSchema`, `PxVariableSetActionArgsSchema` | ○ the schemas of the types above — one entry is a member per action, stating its `with` and the events its triggers may name; a trigger that does not fit is dropped, an entry naming no action is dropped whole |
| Flows and actions — engine | `/engine`: `flatActionsOf`, `actionEntryOf`, `flatConditionsOf`, `conditionEntryOf`, `isConditionTrue`, `PxFlatCondition`, `PxConditionSources`, `flowStepViewsOf`, `initialFlowStepsOf`, `PX_ACTION_NAMES`, `isPlaybackAction`, `isFlowAction`, `flowStepMoveOf`, `PxFlowPastEnd`, `flowStepIndexAfter`, `PxFlowStepMove`, `actionEventEntry`, `actionEntriesOf`, `actionsOfEntries`, `flowStepReferenceIssues`, `PxFlowStepReferenceIssue`, `duplicateFlowStepIds`, `PxFlowTrigger`, `PxSegmentTrigger`, `forwardFlowControls`, `shouldWireOwnTriggers`, `timelineIssues`, `PxTimelineIssue`, `PxTimelineIssueKind`, `PX_ALL_TRIGGER_EVENTS`, `PX_STEP_EVENTS`, `PX_ACTION_EVENTS`, `isStepEvent`, `isPageEvent`, `isPageEventAction`, `actionSpecOf`, `fromStepOf`, `isTriggerEvents`, `triggerKeys`, `triggerKeyOf`, `triggerSpecOf`, `triggerEventOf`, `PxTriggerEventSpec`, `stepEndSetsOf`, `PxStepEndSet`, `PxVariableSetTrigger`, `variableSetValueOf` | ○ the `actions` list laid flat — one action per trigger — and one action back as an entry; the steps with their `segment` laid flat, and where each stream starts; every action name and the split between the playback actions and the moves; a next or previous action's move and the step it lands on (none past an end without wrapping); an action's event as an entry and back; the pointers that name no step (PX1114), the step names a flow uses twice (PX1115); the forwarding `flow` a wrapper hands out; whether an engine wires its own triggers (not a flow's step: its stream does); the timeline checks (PX1116); the page events, a step's moments and every event an action may name, an action's spec (its `from` and `behavior` part of its key) and the step it is limited to; the resolved triggers' entry keys and what each listens for — [For player authors](../library/playback-and-triggers.md#for-player-authors--the-same-rules-exported) |
| Flows — internal | `isTimelineStream`, `timelineStreamsOf`, `PxStepStream`, `leadUnitOf`, `flowEntryKey`, `flowEntryOfKey`, `flowEntryKeyOfRef`, `flowsPlayedIn`, `isFlowPlayedAround`, `areUnitsNeverTogether`, `PxStreamPresence`, `PxFlowRuntime`, `PxFlowSwitchControls`, `PxFlowPending`, `PxShowInTarget`, `PxShowNow`, `showInTargetsOf`, `isShownIn`, `showNowOf`, `flowNameOfUnit`, `PxShowOneOfTarget`, `showOneOfTargetsOf`, `shownOptionOf`, `PxUnit`, `PxUnitPlan`, `PxPlannedStep`, `PxAttributeClaim`, `PxRunLists`, `planUnits`, `stepDocumentOf`, `unitConfigOf`, `routeActions`, `PxRoutedActions`, `PxUnheardReason`, `PxActionOwner`, `actionOwnerOf`, `isPlayersAction`, `attributeOwnersOf`, `switchStepsOf`, `stepIterationsOf`, `stepDirectionOf`, `unknownRunNames`, `createFlowPlayback`, `flowPlaybacksOf`, `isOneTimelineFlow`, `isClocked`, `PxFlowPlayback`, `PxPlaybackPresser`, `PxFlowEar`, `wireMoves`, `PxTriggerWiringOptions`, `createFlowSwitch`, `PxFlowSwitch`, `PxFlowSwitchOptions`, `PxFlowSwitchStep`, `PxFlowStepEnd`, `PxFlowStepPlayer`, `PxFlowStepInfo`, `PxFlowLegKind`, `PxFlowLegEvents`, `PxFlowWindowRequest`, `PxFlowWindowSource`, `stepsOfWindowSource`, `shouldBlendFinish`, `flowWindowDocumentOf`, `PxWindowSource`, `PxWindowSpec`, `timelineWindowsOf`, and a change's timing and mix as pure pieces — `flowBlendMsOf`, `flowStartsOf`, `flowEndStartsOf`, `shouldStartFromProgress`, `progressOf`, `flowChangeStartOf`, `flowEndStartMsOf`, `flowNextStartMsOf`, `flowLeavingRateOf`, `flowEnteringRateOf`, `flowWindowSidesOf`, `PxStepPlaybackNow`, `PxStepPass`, `PxWindowSide`, `PxFlowWindowSides`, `playbackToLocalMs`, `PxPlaybackPass`, `windowWeightOf`, `windowValueOf`, `pathShapesMatch`, `pathsMixable`, `blendColors`, `blendPaths`, `switchAtHalf`, `interpolateTransformParts`, `interpolateNum`, `interpolateVec`, `interpolateColor`, `PxChannelLerp` (**`/engine`**); `/internal`: `flowStepKey`, `flowStepOfKey`, `describeFlowStepKey`, `materialKey`, `flowStepKeysOf`, `flowStepKeyOfRef`, `flowStepRefsOf`, `timelineByName`, `segmentByName`, `playedFlowOf`, `lonePlayedTimelineOf`, `writesFlow`, `streamsOfFlow`, `streamKey`, `flowSettingsOf`, `flowsWithSettings`, `ownFlowOf`, `PX_FLOW_SETTING_KEYS`, `timelinesOf`, `PxTimelineInfo`, `createFlowLever`, `PxFlowLever`, `PxFlowHolder`, `createRunLever`, `PxRunLever`, `upTimelinesStatesAndActions`, `upFlowWords`, `actionTargetOf`, `PxActionTarget` | ▪ what an entry's `with` gives each of its actions; what the file plays when the page says nothing — its flow (`playedFlowOf`), or the timeline of a file that writes none (`lonePlayedTimelineOf`); a flow's settings read and written; the plan of a file (a unit per stream of the flow that plays, or per timeline that plays by itself), one step's document (a segment's step repeats only as it says — `stepIterationsOf` / `stepDirectionOf`), the clash rule, what a unit's triggers are wired from; the flow switch that keeps one leg live (a step's ways on at its end, `PxFlowStepEnd`, each with its condition) — a step's ordinary playback, or the window of a change mixed in advance into one short document of its own (`flowWindowDocumentOf`; `PxFlowLegKind`), a jump's blend too (`shouldBlendFinish`: a finish that jumps back); the steps each side of a window shows (`stepsOfWindowSource` — what `show` reads, and what fades); the change's timing (when its window starts, what each side plays in it) and its mix at one moment as pure pieces — the switch builds its windows from them, a tool that draws a transition can use the same; every timeline's window by id; the levers a component's `flowSteps` and `flow` / `timelines` props hold the player with; the steps that bring a document stamped 1.28 in the spelling of 2026-11-15, and of 2026-11-20, over |
| One rule for every platform | `wireTriggers`, `wirePlayerActions`, `reportTriggerProblems`, `stepsViewOf`, `PxActionHost`, `PxPlaySegmentRequest`, `PxStepsView` · `createVisibilityGate`, `isGated`, `PxGateHost`, `PxVisibilityGate`, `PxVisibilityMeter` · `createUnitSwitch`, `wireUnits`, `flowStepInfoOf`, `PxUnitAtWork`, `PxUnitSwitchOptions`, `PxUnitWiringOptions` · `createFlowHandles`, `PxFlowsAtWork`, `PxStreamAtWork` · `createDrivenPlayheads`, `PxDrivenPlayheads` | ▪ what the web player and React Native's do alike: which action an event sets off, whether it may run where it is, the steps of a stream, the page's flow handles, a timeline a variable moves. A platform brings a step's playback, how an event is heard and how visibility is measured |
| Timeline shape | `nestAnimatorTimeline`, `PxAnimatorRuntimeConfig`, `defaultTimelineOf(view)`, `isOnDefaultTimeline(step)` | ○ the runtime view (`PxAnimatorRuntimeConfig`, what `getAnimatorConfig` returns) → the default timeline as an entry of `timelines` again; `defaultTimelineOf` is the timeline with no name, `isOnDefaultTimeline` whether a step is a part of it (**`/engine`**: the two). The other direction, `resolveAnimatorTimeline` (▪), is on `/internal`: read the view through `getAnimatorConfig` / `prepareDocument` |
| Preparing | `prepareDocument`, `documentStage`, `PxDocStage`, + `PxPrepareOptions`, `PxPreparedDocument` | ○ the one lowering pipeline, current → checked → resolved → plain, stamped on the result — [Preparing a document](#preparing-a-document). `carryPrep` (▪) re-stamps a doc a player derived from a prepared one; `reportDocumentProblems` (▪) turns what `checked` repaired into a player's warnings (`effectsShape` inside `effects`, else `documentRepaired`) |
| Playback override | `PxPlaybackOverride`, `PxTimelineOptions`, `PxTimelineTiming`, `PxRecursivePartial`, `PxAnimatorConfigPatch`, `PxAnimatorConfigMergeResult` | ● the `timelineOptions` and `actions` overrides as every player takes them — `PxTimelineOptions`, a `PxRecursivePartial` (every key optional at every depth, arrays replaced whole, no delete) of `PxTimelineTiming` (the timeline's keys, and a flow's settings — `delay`, `whenStopped`, `whenOutOfView` …), merged over the file's — and the companion types of the two merge functions above — [Overriding from a player](../library/playback-and-triggers.md#overriding-from-a-player) |
| Override plumbing | `applyPlaybackOverride(doc, override)`, `PxPlaybackOverrideInput`, `PxPlaybackOverrideResult`, `withActions(doc, actions)`, `PxActionsInput` (the list a player takes instead of the file's: the same entries as the file, the resume derived when no entry names it), `takeFollowedOut(options, isFollowed)` (▪), `PxFollowedTakenOut` (▪) | ○ **`/engine`** · the one implementation of `{ timelineOptions, actions }` every player calls — the timing merged, then the `actions` list SET as a whole when given — and the SET itself, which an empty list and a replacement need and a merge cannot say. `takeFollowedOut` (on `/internal`) takes what page code handed over in a scroll timeline's `timelineOptions.follows` (an element, a ref) out before the merge — documents stay JSON, `follows: 'pageDomElement'` stands in its place — and answers a `PxFollowedTakenOut` |
| Control-mode patches | `withControlMode(doc, mode)`, `withoutTriggerDriver(doc)`, `withStaticPicture(doc)` | ○ **`/engine`** · the document as a control mode plays it, applied after the override so nothing re-arms what the mode switched off: `withControlMode` picks — `static` → `withStaticPicture` (the triggers emptied and `whenIdle: 'static'`, the picture as drawn; a scroll-driven document as it is), the other modes that take the triggers over → `withoutTriggerDriver` (an EMPTY block — nothing starts it; a scroll-driven document is spared), `actions` → the document as it is. The web player and the pre-rendered builds call `withControlMode`; the components apply their own pose rules beside it |
| Compiled animation | `PxCompiledAnimation`, `PxCompiledKeyframe`, `PxAnyPropertyAnimation`, `isCompiledAnimation(entry)`, `PxCompiledAnimationSchema`, `PxAnyPropertyAnimationSchema`, `PxRgba`, `PxRgbaSchema`, `PxCubicBezier`, `PxCubicBezierSchema`, `PxEasingSchema`, `PxStepEasingSchema`, `PxPathValue` | ○ the format's low layer — [Compiled animation](#compiled-animation--the-low-layer). `compileAnimation`, `compileAnimationDefinition`, `compileAnimationsInTree`, `PxCompileContext` (▪) lower authored entries to it; `toAuthoredAnimation`, `authorCompiledAnimations` (▪) read it back as the authored form (the editor's read path); `anyPropertyAnimationSchemaOf` (▪) builds the entry union around a widened authored schema (the editor's); `PxNormalizedPathValueSchema` (▪) casts a compiled `d` value (`{paths}`) |
| Runtime channels | `PxNormalizedBinding`, `PxRuntimeAnimation`, `PxValueKind` | ○ **`/engine`** · what `normalizeBindings` hands the engines: compiled animations in window ms — see [Materializing a document](#materializing-a-document). `channelKindOf` (▪) is the one place a property's value kind is decided; `mapChannelKeyframes` (▪) runs keyframe work with the blend of the channel's kind (`PxChannelLerp` ▪); `movesAlongPath` (▪) says whether a compiled `transform` is a motion path the frame loop evaluates |
| Schema toolkit | `px`, `schemaKeys`, `describeSchema` — plus one schema value per wire type: `PxDocumentSchema`, `PxNodeSchema`, `PxNodeBaseSchema`, `PxSvgNodeRootSchema`, `PxAnimatorConfigSchema`, `PxTimelineSchema`, `PxTimeTimelineSchema`, `PxActionsSchema` (the actions list), `PxWhenFinishedSchema` (the timeline's when-finished enum), `PxElementAnimationSchema`, `PxPropertyAnimationSchema`, `PxKeyframeSchema`, `PxKeyframeValueSchema`, `PxAttrValueSchema`, `PxTransformPartsSchema`, `PxBezierPathSchema`, `PxLoopSchema`, `PxDefinitionsSchema`, `PxVariableDefinitionSchema`, `PxEffectsSchema`, `PxClipPathEffectSchema`, `PxCloneEffectSchema`, `PxRepeaterEffectSchema`, `PxRetimeEffectSchema`, `PxMaskedByEffectSchema`, `PxTransformByEffectSchema`, `PxTextEffectSchema`, `PxShowEffectSchema`, `PxShowWhenSchema`, `PxShowOneChildEffectSchema`, `PxShowOneChildWhenSchema`, `PxBindingSchema` (a pre-rendered file's binding), `PxTextPathEffectSchema`, `PxStrokeTrimEffectSchema`, `PxFillGradientEffectSchema`, `PxGradientStopSchema`, `PxScrollTimelineSchema` (the scroll member), `PxScrollMomentSchema`, `PxScrollPlaceSchema`, `PxScrollScrolledSchema`, `PxScrollScrolledBySchema`, `PxScrollLastMomentSchema`, `PxScrollLineSchema`, `PxHoldOnScreenSchema`, `PxTransformValueSchema` | ○ the validator the format is written in |
| Pipeline stages | `normalizeBindings` (○), `calcAnimationValues` (○), `materializeMotionPathInPropAnim`, `mergeStaticTransformIntoAnimDef` | ▪ stages of `materializeAllInTree`; call the pipeline instead. **`/engine`**: `normalizeBindings`, `calcAnimationValues`. `calcAnimationValues(channels, ms, segments?)` takes an optional motion-path segment table (`createMotionPathSegments`, `MotionPathSegments` ▪) that its owner — an animator, one pass — keeps, so each curve segment is built once; there is no module-level cache |
| Effect harness | `diffInEffect` | ▪ the editor's "equal in effect" comparison |
| Text & paths | `materializeGlyphText`, `layoutGlyphTextChars`, `createPathSampler`, `extendedPathForBrowser`, `materializeGlyphTextAlongPath` | ▪ glyph-text and text-on-path materialization |
| Node props | `toDomProps` (○), `sanitizeAttributeValue`, `PX_CSS_ONLY_STYLE_PROPS`, `PX_DISALLOWED_SVG_TAGS_LOWER` | ▪ shared normalization and sanitization rules. **`/engine`**: `toDomProps` |
| Scroll math | `isScrollTimeline`, `scrollDefaultMoments`, `scrollMomentFor`, `scrollMomentU`, `scrollViewProgress`, `scrollOffsetProgress`, `scrollResolveAxis`, `scrollTotalDurationMs`, `scrollSmoothedStep`, `scrollRepeatPx`, `scrollProgressOfPasses`, `clampShare`, `PxScrollSettings`, `PxScrollMomentSettings` | ▪ the scroll timeline's internals: the default moments, a moment's place on the element's way across the screen, the progress either way, one step of the smoothing; `PxScrollSettings` is a scroll timeline's keys in the runtime view (`PxScrollMomentSettings` one moment), what `getAnimatorConfig` hands the players |
| Maths & strings | `cubicBezier`, `subdivideCubicBezier`, `bezierToSvgPath`, `splitEasing`, `reverseEasing`, `clamp`, `toRGBA`, `parseColor`, `composeTransformParts`, `camelCaseToKebabWordIfNeeded`, `kebabToCamelCaseWord`, `PX_COLOR_ATTR_NAMES`, `PX_STYLE_ATTR_NAMES`, `PX_PCT_BASED_ATTR_NAMES`, `PX_TRANSFORM_FN_NAMES`, `deepClone`, `deepEquals`, `generateUniqueId`, `PX_DEFAULT_DURATION_MS`, `PX_DEFAULT_ITERATIONS`, `PX_DEFAULT_UNITS_PER_EM`, `PX_LOOP_JUMP_SHIFT_MS` | ▪ helpers shared with the editor |
| Schema toolkit types | `PxSchema`, `PxAnySchema`, `PxSchemaDesc`, `PxInfer`, `PxValidationContext`, `PxValidationFinding`, `PxValidationFindingKind`, `PxRemoveIndex` | ○ the types you build a schema with — see the toolkit above. `PxAnySchema` is "a schema of some value" (lists, constraints, `describeSchema`). `findings` on the context is the structured twin of `errors`: a `kind` (unknown key, type mismatch, invalid value, missing value, union mismatch) and a `path` per line, for code that must branch on what went wrong rather than read it |
| Companion types | `PxMaterializeAllOptions`, `PxGlyphCharBox`, `PxAnimatable`, `GlyphTextNode`, `GlyphFactory`, `GlyphPathProps`, `GlyphPaint`, `GlyphMotion`, `GlyphVisibility`, `GlyphFontsInput` | ▪ argument and result shapes of the functions above. The glyph materializer reads a `GlyphTextNode` (layout typed, paint carried as the caller's own type) and builds through the caller's `GlyphFactory` |
| Attribute names | `PX_ANIM_ATTR_NAME`, `PX_DOCUMENT_ATTR_NAME`, `PX_TEXT_CONTENT_ATTR` | ▪ reserved keys — see [Nodes](#nodes) |

**Changed.** Names an older version exported, with the schema version that came with the new one: `PxDocumentInput` is
`PxDocumentJson` (1.21); `PxPatch` is `PxRecursivePartial`, `PxTimelinePatch` is `PxTimelineOptions` (1.22);
`playStateToLevels` and `PxPlayStateRequest` are `resolveDeclarativePlayback` and `PxPlayback` (1.24); `PxActionsPatch`,
then `PxActionsOptions`, is `PxActionsInput` (1.26); `withActionTriggers` is `withActions` (1.29); `PxActionTriggersInput`
is `PxActionsInput`, and `PxActionObject` with its `PxActionObjectSchema` is gone (1.33). More on the [troubleshooting page](../library/troubleshooting.md#typescript).

### Versioning

Two numbers, unrelated to each other:

<!-- px-check off the two version numbers, prose -->
| Number | Lives in | Moves when |
|---|---|---|
| **Package version** | every `@pixodesk/svg-animator-*` package | every release. All packages are released in lockstep; a player depends on the matching core version, so upgrading a player upgrades the core with it |
| **Schema version** | `animator.version` in the document | the file format changes — not on every release |

#### Schema version — `animator.version`

A string `"a.b.c"`:

<!-- px-check off version parts, prose -->
| Part | Meaning |
|---|---|
| `a` | format generation. Nothing converts across a change of `a` |
| `b` | player schema revision. A player at `a.b` reads files of the same `a` and any `b` up to its own |
| `c` | editor extension — covers `meta.*` only. The player ignores it |

This release reads schema **`1.58`** (`PX_WIRE_VERSION`, parsed; `formatWireVersion` gives the
string back). The editor stamps every file it saves with the schema it wrote; the player never writes
the stamp.

- **Not a gate.** A version gap on its own never refuses a file or warns. The stamp decides one thing: a file
  stamped with an older version is [converted](#converting-a-document) as it is read. What plays is then checked against
  the schema the player ships, whatever the stamp says.
- **Absent means unknown.** An unstamped file is not assumed to be old, and nothing is converted
  on a guess.

`readWireVersion(doc)` reads the stamp from `animator.version`, or from `meta.animator.version`
where the animator block is carried under `meta`. `parseWireVersion` and `formatWireVersion`
convert between the `"a.b.c"` string and its parts, `compareWireVersion` compares two stamps, and
`wireVersionAdvice` words a gap the way `advice` below does.

#### Converting a document

A file stamped with an older version is brought up to date when it is read, one step at a
time (`PX_WIRE_STEPS` lists them). What an older file says and today's format has no word for is dropped — the
step to 1.54 drops the most ([what it drops](#timelines-segments-and-flows)). The way back is short, because a newer version can say
things an older one could not: a file of today's version can be written down to **1.54**, and no further. Each step says why the format moved with a number, `step.code` — printed `PXS<n>` by
`schemaChangeRef(code)`, with a link to [the schema changes page](../schema-changes.md), where the
words are (`PxSchemaChangeCode`).

```ts
import { convertWireDocument, downgradeWireDocument, parseWireVersion } from '@pixodesk/svg-animator-core';

// Up to this player's schema. Never refuses, never throws, never mutates `json`.
const { doc, from, relation, applied, advice } = convertWireDocument(json);

// Down to an older schema — all or nothing.
const target = parseWireVersion('1.56');   // an enum becomes a string; '1.53' is refused: the 1.54 step has no way back
const down = target && downgradeWireDocument(json, target);
if (down && !down.ok) console.warn(down.reason);
```

- `relation` is one of `unstamped` · `same` · `older` · `newer` · `otherGeneration`
  (`PxWireVersionRelation`).
- `advice` is set only when the version explains a gap, e.g. *"This file is written for schema
  1.60.0, this player reads 1.58.0. Update the player to open it fully."*
- Up-conversion works on a copy. A step that fails returns the original document, never a
  half-converted one.
- Down-conversion refuses (`ok: false`, with a `reason` naming the steps that block it) unless
  every step on the way back can be undone — and when the file says something the older version cannot: a step that plays a
  flow has no 1.55 spelling, a way out of Entry no 1.54 one. It also refuses an unstamped document.
- Neither direction touches `meta.*` — that part belongs to the editor.

From the command line, in a checkout of this repository. The script reads the built core, so run
`pnpm --filter @pixodesk/svg-animator-core build` first:

```sh
node scripts/upgrade-document.mjs animation.json                 # writes animation.upgraded.json
node scripts/upgrade-document.mjs animation.json --out new.json
node scripts/upgrade-document.mjs animation.json --in-place
node scripts/upgrade-document.mjs animation.json --to 1.56       # down-convert
```

It prints the file's schema and each step applied, and writes nothing when there is nothing to
convert. It takes JSON documents only: a pre-rendered SVG is an export, so re-export it from the
editor.

[Contents](../../README.md#documentation) · [Library documentation](../library/README.md) · [Pre-rendered SVG documentation](https://pixodesk.com/docs/svga/prerendered-svg)
