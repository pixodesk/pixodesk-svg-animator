# Flows and variables in one example

[← React Native](./react-native.md) · [Contents](../../README.md#documentation) · Next: [Playback settings & triggers →](./playback-and-triggers.md)

Some animations play by themselves: a loader, a logo. Others have **states**, and **values that your app knows**: a like
button rests, lifts under the pointer, beats when it is clicked, and wears your brand's colour. This page builds that
button from start to end. The two reference pages behind it are
[Playback settings & triggers](./playback-and-triggers.md) and [Variables](./variables.md).

## The four words

```mermaid
%%{init: {'theme':'base', 'flowchart':{'nodeSpacing': 40, 'rankSpacing': 55, 'curve': 'basis'}}}%%
flowchart LR
    Events["the pointer, a click,<br/>a key, the scroll"]
    Code["your code"]
    Flow["<b>Flow</b><br/>which step it is at"]
    Timeline["<b>Timeline</b><br/>keyframes, cut<br/>into segments"]
    Variables["<b>Variables</b><br/>values by name"]
    Picture["the picture"]

    Events -- actions --> Flow
    Code -- "goTo('liked')" --> Flow
    Flow -- plays a part of --> Timeline --> Picture
    Code -- "set('accent', …)" --> Variables -- formulas --> Picture
```

- A **timeline** holds the movement. Its named parts are **segments**.
- A **flow** says when each part plays. Its **steps** take turns; an **action** moves it from one step to another.
- A **variable** is a named value. A **formula** such as `"=size / 20"` turns it into what is drawn.
- Need two things to play at once, each with steps of its own? Give the flow two **streams**.

## The file

Point at the heart, then click it. Click again to take the like back.

```json px-player
{
  "type": "svg", "viewBox": "0 0 200 200",
  "animator": {
    "timelines": [ { "name": "heart", "outTime": 800, "segments": [
      { "name": "rest",  "inTime": 0,   "outTime": 0 },
      { "name": "hover", "inTime": 100, "outTime": 100 },
      { "name": "liked", "inTime": 200, "outTime": 800 } ] } ],
    "flows": [ { "name": "like", "whenIdle": "firstFrame", "streams": [ { "name": "heart", "steps": [
      { "name": "rest",  "timeline": "heart", "segment": "rest" },
      { "name": "hover", "timeline": "heart", "segment": "hover" },
      { "name": "liked", "timeline": "heart", "segment": "liked" } ] } ] } ],
    "actions": [
      { "name": "flow.start", "triggers": [ { "event": "load" } ] },
      { "name": "flow.goTo", "with": { "flow": "like", "step": "hover", "transition": { "duration": 150 } },
        "triggers": [ { "event": "hoverIn" } ],  "when": { "flowStep": { "flow": "like", "step": "rest" } } },
      { "name": "flow.goTo", "with": { "flow": "like", "step": "rest", "transition": { "duration": 150 } },
        "triggers": [ { "event": "hoverOut" } ], "when": { "flowStep": { "flow": "like", "step": "hover" } } },
      { "name": "flow.goTo", "with": { "flow": "like", "step": "liked" },
        "triggers": [ { "event": "click" } ],    "when": { "flowStep": { "flow": "like", "step": "hover" } } },
      { "name": "flow.goTo", "with": { "flow": "like", "step": "rest", "transition": { "duration": 200 } },
        "triggers": [ { "event": "click" } ],    "when": { "flowStep": { "flow": "like", "step": "liked" } } }
    ],
    "definitions": { "variables": {
      "accent": { "type": "color", "defaultValue": "#ef4444" },
      "size":   { "type": "number", "defaultValue": 80 } } }
  },
  "children": [
    { "type": "circle", "cx": 100, "cy": 100, "r": "=size", "fill": "none", "stroke": "=accent", "strokeWidth": "=size / 20",
      "animate": { "opacity": { "keyframes": [
        { "time": 200, "value": 0 }, { "time": 350, "value": 0.8 }, { "time": 800, "value": 0 } ] } } },
    { "type": "g",
      "animate": { "transform": { "keyframes": [
        { "time": 0,   "value": { "translate": [100, 100], "scale": [1, 1] } },
        { "time": 100, "value": { "translate": [100, 100], "scale": [1.12, 1.12] } },
        { "time": 200, "value": { "translate": [100, 100], "scale": [1.12, 1.12] } },
        { "time": 400, "value": { "translate": [100, 100], "scale": [1.35, 1.35] } },
        { "time": 800, "value": { "translate": [100, 100], "scale": [1, 1] } } ] } },
      "children": [
        { "type": "path", "fill": "#cbd5e1", "d": "M0 46 C-62 6 -50 -42 -22 -42 C-8 -42 0 -32 0 -24 C0 -32 8 -42 22 -42 C50 -42 62 6 0 46 Z" },
        { "type": "path", "fill": "=accent", "d": "M0 46 C-62 6 -50 -42 -22 -42 C-8 -42 0 -32 0 -24 C0 -32 8 -42 22 -42 C50 -42 62 6 0 46 Z",
          "animate": { "opacity": { "keyframes": [ { "time": 200, "value": 0 }, { "time": 400, "value": 1 } ] } } }
      ] }
  ]
}
```

The flow as a graph. In the editor you draw it just so, and the editor writes the JSON:

```mermaid
%%{init: {'theme':'base', 'flowchart':{'nodeSpacing': 60, 'rankSpacing': 80, 'curve': 'basis'}}}%%
flowchart LR
    Entry(["Entry"]) -- load --> rest["<b>rest</b>"]
    rest -- hover in --> hover["<b>hover</b>"]
    hover -- hover out --> rest
    hover -- click --> liked["<b>liked</b>"]
    liked -- click --> rest
```

How to read it:

- `rest` and `hover` are **points**: segments with no length, which hold one frame. The `transition` between them makes
  the movement, 150 ms long.
- `liked` is a segment of 600 ms: the beat. It plays once and stays on its last frame.
- Each action names the step it starts from in `when.flowStep`, so the same click likes at one step and takes the like
  back at another.
- `accent` colours the heart and the ring. `size` sets the ring's radius, and a formula makes the stroke a twentieth of it.

## On your page

React — the colour is a prop like any other, and the callback tells you what the visitor did:

```tsx
import { SvgAnimationPlayer } from '@pixodesk/svg-animator-react';
import like from './like.json';

export function LikeButton({ brand, onLike }: { brand: string; onLike: (liked: boolean) => void }) {
  return (
    <SvgAnimationPlayer
      document={like}
      variables={{ accent: brand }}
      onFlowStepChange={(step, previous) => {
        if (step === 'liked') onLike(true);
        if (previous === 'liked') onLike(false);
      }}
    />
  );
}
```

Vue:

```vue
<script setup lang="ts">
import { SvgAnimationPlayer } from '@pixodesk/svg-animator-vue';
import like from './like.json';
defineProps<{ brand: string }>();
const emit = defineEmits<{ step: [name: string] }>();
</script>

<template>
  <SvgAnimationPlayer :document="like" :variables="{ accent: brand }"
    @flow-step-change="(step) => emit('step', step)" />
</template>
```

Plain JavaScript:

```js
import { createSvgAnimationPlayer } from '@pixodesk/svg-animator-web';
import like from './like.json';

const player = createSvgAnimationPlayer({
    document: like,
    container: '#like',
    variables: { accent: '#7c3aed' },
    onFlowStepChange: (step, previous) => console.log(previous, '→', step),
});
```

Plain HTML, with no script of your own — the value stands on the tag:

```html
<div data-px-document="/like.json" data-px-var--accent="#7c3aed" style="width: 200px; height: 200px"></div>

<script src="/js/pixodesk-svg-animator.umd.min.js"></script>
<script>Pixodesk.SvgAnimator.createSvgAnimationPlayersFromPage();</script>
```

React Native takes the same file and the same props; it has no transitions between steps yet, so a step changes at once.

## From your code

Nothing above needs code to move the heart. When your app is the one that knows, it has the same two levers:

```js
player.flow.goTo('liked');                    // the server says it is already liked
player.flow.get();                            // 'liked'
player.variables.set('accent', '#0ea5e9');    // drawn on the next frame, nothing restarts
player.variables.setVariables({ accent: '#0ea5e9', size: 70 });   // several in one frame
```

In React, your state can hold the step for you. While the prop is given, the step follows it:

```tsx
<SvgAnimationPlayer document={like} flowSteps={[{ flow: 'like', step: liked ? 'liked' : 'rest' }]} />
```

> **Bind a value that changes while the flow plays to a plain attribute**, as `fill` and `r` here. A variable in a
> keyframe or in an effect's settings works too, but each change builds the player again, and a flow is then back at its
> first step ([the limits](./variables.md#accepted-limits)).

## Where to go from here

<!-- px-check off links to the reference, prose -->
| You want | Read |
|---|---|
| one step to follow another by itself, or a loop that ends when your data is there | [Moving between steps](./playback-and-triggers.md#moving-between-steps) · [`when.condition`](./playback-and-triggers.md#only-at-one-step--whenflowstep) |
| two things playing side by side | [Streams](./playback-and-triggers.md#streams--what-plays-at-the-same-time) |
| a softer hand-over between two steps | [Transitions between steps](./playback-and-triggers.md#transitions-between-steps) |
| something shown only at some steps | [`show`](./playback-and-triggers.md#content-shown-only-in-some-steps--show) |
| the animation to follow the scroll | [Following the scroll](./playback-and-triggers.md#following-the-scroll) |
| a part of it to follow the scroll, or a variable, while the rest plays | [A timeline by itself](./playback-and-triggers.md#a-timeline-by-itself--moved-by-the-scrolling-or-a-variable) |
| a dark theme, or your brand's colours from CSS | [Variants](./variables.md#variants) · [CSS custom properties](./variables.md#css-custom-properties--cssvariables) |
| more than arithmetic in a formula | [Functions](../format/README.md#functions) |
| to draw the flow instead of writing it | the editor's [Flows](https://pixodesk.com/docs/svga/editor/flows) and [Variables](https://pixodesk.com/docs/svga/editor/variables) |
