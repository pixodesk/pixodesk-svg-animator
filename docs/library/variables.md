# Variables

[← Playback settings & triggers](./playback-and-triggers.md) · [Contents](../../README.md#documentation) · Next: [Minification →](./minification.md)

A file can declare **variables** — named, typed values such as a colour, a size or a choice of a few words — and
bind static values to them. The file draws its defaults on its own; your page changes them while it runs: from
code, by picking a named **variant**, or from its **stylesheet**. A change never restarts, seeks or pauses the
animation (the two exceptions are in the [limits](#accepted-limits)).

`card.json` — a ball that rolls to and fro while its colour, its size and the cloud above it come from variables:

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
      "opacity": "=weather == 'rain' ? 1 : 0" }
  ]
}
```

- `bg` and `size` are bound as they are: `"=bg"`, `"=size"`.
- `weather` is an **enum**: it takes only the values it lists. A formula turns the word into a number — the cloud
  shows when it is `rain`.
- The words of a text cannot come from a variable: `textContent` is always drawn as written. Draw one text per
  wording, and let a variable pick which one shows — [`showOneChild`](#what-else-a-variable-decides).

How to declare variables and write bindings — `"=name"`, `"=size / 2"`, where they may
stand, what validation checks — is on the [JSON format page](../format/README.md#variables).

## Giving values

Every player takes the same three options or props — `PxVariablesOptions` — and hands out the same
`variables` API:

<!-- px-check off the three options, prose — their types are checked in the signature block below -->
| Option / prop | What it does | Players |
|---|---|---|
| `variables` | values by name; they win over the file | all |
| `variant` | a named set of defaults from the file's `definitions.variableVariants` | all |
| `cssVariables` | delivers variables as CSS custom properties, so the page's stylesheet can set them — [below](#css-custom-properties--cssvariables) | web player, React, Vue |

### Web player

```js
import { createSvgAnimationPlayer } from '@pixodesk/svg-animator-web';

const player = createSvgAnimationPlayer({
  document: '/card.json',
  container: '#card',
  variables: { bg: '#ef4444', weather: 'rain' },   // applied before the first paint
  variant: 'dark',                                 // a named set of defaults from the file
});

player.variables.set('size', 60);                                   // drawn on the next frame
player.variables.setVariables({ bg: '#10b981', weather: 'sun' });   // two at once, one frame; the others stay
player.variables.get('bg');                                         // '#10b981'
player.variables.reset('bg');                                       // back to what the file says; reset() for all
player.variables.setVariant('rainy');                               // null: back to the defaults
```

`createSvgAnimationPlayersFromPage(options)` takes the same three options, for every player it creates. Each tag may
give its own values in its HTML — `data-px-var--<name>`, read once when its player is made, by the variable's
type (see [The page and its variables](#the-page-and-its-variables)):

```html
<div data-px-document="/sea.json" data-px-var--accent="#6ee7b7" data-px-var--size="4"></div>
```

### `player.variables`

<!-- px-check signature pkg=core -->
```typescript
// A variable's value: a number, a string (a colour, text, an image URL, path data), a boolean,
// or a list of numbers (a vector, a number list).
type PxVariableValue = number | string | boolean | Array<number>;

// The options of every player, the props of every component (React Native: no `cssVariables`).
interface PxVariablesOptions {
    variables?: Readonly<Record<string, PxVariableValue>>;   // values by name — they win over the file; a
                                                             //   predefined one too: { 'player.pointer': [50, 50] }
    variant?: string | null;                                 // a set from `definitions.variableVariants`; null: none
    cssVariables?: boolean | Readonly<Record<string, string>>;   // deliver as CSS custom properties — below
    onVariableChange?: (name: string, value: PxVariableValue, previous: PxVariableValue | undefined) => void;
                                                             // the file's own `variable.set`, and an animated
                                                             //   `tellPage` variable — below
}

// `player.variables`, and `variables` on every component handle.
interface PxVariablesApi {
    get(name: string): PxVariableValue | undefined;   // the current value — declared or predefined; undefined: unknown
    set(name: string, value: PxVariableValue): void;  // one value, drawn on the next frame
    setVariables(values: Readonly<Record<string, PxVariableValue>>): void;   // the named ones, in one frame;
                                                      //   the others stay
    getAll(): Record<string, PxVariableValue>;        // every declared variable's current value
    getKeys(): Array<string>;                         // the declared names, in the file's order
    reset(name?: string): void;                       // back to what the file says — one, or (no name) all
    getDefinitions(): Record<string, PxVariableDefinition>;   // each declared variable as the file declares it: type,
                                                      //   defaultValue, values (an enum's), description,
                                                      //   defaultSource, tellPage
    setVariant(name: string | null): void;            // show a named set of defaults; null: back to the defaults
    getVariant(): string | null;                      // the variant shown, or null
    getVariantKeys(): Array<string>;                  // the variants the file has
}
```

- `get()` and `getAll()` answer at once; the picture follows on the next frame.
- A value that does not fit the variable's type is ignored with a warning
  ([PX1703](../diagnostics.md#variables)); so is a value an enum does not list
  ([PX1707](../diagnostics.md#variables)), a name the file does not declare and the player does not provide
  ([PX1701](../diagnostics.md#variables)), and a variant the file does not have ([PX1704](../diagnostics.md#variables)).
- A predefined variable is a variable: `get`, `set` and `reset` it by its name (`'player.pointer'`).
  `getAll()` and `getKeys()` list the declared ones only.
- `reset()` keeps the chosen variant: the value goes back to what the file says under it.
- With a URL, writes made before the document has loaded wait, as playback calls do; reads answer empty
  until then (`getVariant()` answers the option). After `destroy()` a write is ignored with a warning
  ([PX1504](../diagnostics.md)).
- Variables are not playback: they work in every control mode — `playback`, `showAtProgress` and
  `showAsStatic` included.

### React

```tsx
import { useRef } from 'react';
import { SvgAnimationPlayer, type PxAnimationPlayerHandle } from '@pixodesk/svg-animator-react';
import card from './card.json';

export function Card({ accent, weather }: { accent: string; weather: 'sun' | 'rain' }) {
  const playerRef = useRef<PxAnimationPlayerHandle>(null);
  return (
    <>
      <SvgAnimationPlayer document={card} variables={{ bg: accent, weather }} variant="dark" playerRef={playerRef} />
      <button onClick={() => playerRef.current?.variables.set('size', 60)}>Bigger</button>
    </>
  );
}
```

- `variables` says what your app gives right now: a changed value is set, a name that leaves the prop goes back
  to what the file says. The compare is per name, so a parent that re-renders sixty times a second costs one
  `setVariables` call per render — no React render of the SVG, no new player, the playback keeps its state and
  time. `variant` switches the same way.
- The first render already carries the values — server rendering included — so the defaults never flash.
- `cssVariables` is read when the player is built; changing it builds the player again.
- `playerRef.current.variables` is the same `PxVariablesApi` the web player hands out.

### Vue

```vue
<script setup lang="ts">
import { ref } from 'vue';
import { SvgAnimationPlayer, type PxAnimationPlayerHandle } from '@pixodesk/svg-animator-vue';
import card from './card.json';
const player = ref<PxAnimationPlayerHandle | null>(null);
const weather = ref('sun');
</script>

<template>
  <SvgAnimationPlayer :document="card" :variables="{ weather }" variant="dark" ref="player" />
  <select v-model="weather"><option>sun</option><option>rain</option></select>
  <button @click="player?.variables.set('size', 60)">Bigger</button>
</template>
```

The props are `variables`, `variant` and `cssVariables` (`:css-variables` in a template), with the React
rules: a watcher hands a changed value to the player, a name that leaves the prop goes back to the file's,
nothing is rendered again. The template ref's `variables` always reaches the current player — a new `document`
or `cssVariables` builds a new one.

### React Native

```tsx
<SvgAnimationPlayer document={card} variables={{ bg: accent }} variant="dark" playerRef={playerRef} />
```

`variables`, `variant` and `playerRef.current.variables` work as in React, with three differences:

- no `cssVariables` — there is no stylesheet;
- a change compiles the document again with the new values on the next frame — the playback goes on, paused stays
  paused (the web writes only the bound attributes). A timeline moved by a variable (`currentTime`) only moves;
- the player's own variables (`player.pointer`, `player.timeline.…`, `player.prefers.…`, `player.place`) are not
  fed yet: they read their defaults unless your code gives them a value. `player.random` works as on the web.

## Who wins

For each variable, the first that has a value:

<!-- px-check off precedence, prose -->
| Order | The value from |
|---|---|
| 1 | your code — the `variables` option or prop, `set()`, `setVariables()`; and the file's own `variable.set` ([below](#the-file-sets-a-variable--variableset)) — the later of the two, except for a variable a component's prop holds |
| 2 | the declaration's `defaultSource`, once the player has a value for it (the pointer has moved) |
| 3 | the chosen variant |
| 4 | the declaration's `defaultValue` |

A predefined variable used directly: your code, then the player's live value, then its predefined default.
With `cssVariables` on, the page's stylesheet comes before all of them —
[below](#css-custom-properties--cssvariables).

## The file sets a variable — `variable.set`

An entry of `actions` may set a variable itself — on a click on a button drawn in the picture, at a step's end, by a
condition. The value is plain, or a formula worked out each time it acts (a `random()` rolls again each time):

```json
{ "name": "variable.set", "with": { "variable": "fish", "value": "right" }, "triggers": [{ "event": "click", "element": "#right" }] },
{ "name": "variable.set", "with": { "variable": "roll", "value": "=random(1, 6, 1)" }, "triggers": [{ "event": "click" }] },
{ "name": "variable.set", "with": { "variable": "fish", "value": "stay" },
  "triggers": [{ "event": "flowStep.finished" }], "when": { "flowStep": { "flow": "fish", "step": "right" } } }
```

<!-- px-check off rules of an action, prose -->
| Rule | |
|---|---|
| when it acts | as any entry: its triggers, its `when` — on one event it acts before the moves of that event; at a step's end before the step's ways on are read |
| a value of the wrong type, a word an enum does not list, a name the file does not declare | not set — PX1703 / PX1707 / PX1701 |
| what it changes | what your code's `set()` would — bound values on the next frame, conditions after it |

**Who owns a variable.** A component's `variables` prop holds the variables it names: the prop's value IS the
player's, always. The file's own `variable.set` on one of them is not applied — `onVariableChange(name, value,
previous)` asks your app instead; set your state, and the prop brings the value in. A variable the prop does not name
is the file's: it is set, and `onVariableChange` tells you. The web player holds none.

```tsx
const [fish, setFish] = useState('stay');

<SvgAnimationPlayer document={animation} variables={{ fish }}
    onVariableChange={(name, value) => { if (name === 'fish') setFish(String(value)); }} />
```

A held variable with no `onVariableChange` stays as the prop says — the picture's own control does nothing (PX1706, told
once). Vue emits it: `@variable-change`. `onVariableChange` is never called for your own `variables` or `set()`.

## Variants

A variant is a named set of defaults in the file (`definitions.variableVariants`). Pick one with `variant`; a
value from your code still wins over it:

```jsx
<SvgAnimationPlayer document={card} />                                            // blue ball, no cloud
<SvgAnimationPlayer document={card} variant="dark" />                             // dark ball, no cloud
<SvgAnimationPlayer document={card} variant="rainy" variables={{ bg: '#ff0' }} /> // yellow ball under a cloud
```

```js
player.variables.setVariant('rainy');
player.variables.getVariant();       // 'rainy'
player.variables.getVariantKeys();   // ['dark', 'rainy']
player.variables.setVariant(null);   // back to the defaults
```

Switching never builds a new player: every variable whose default changed is drawn on the next frame — except where
a keyframe names a variable (below). One variant at a time. What they are for: light and dark, a size or a density, a
language (the variable picks which drawn text shows), a campaign, an A/B pair.

An animated attribute follows a variant when its keyframes name the variables — a palette for an animated colour:

```json
{ "type": "rect", "width": 10, "height": 10,
  "animate": { "fill": { "keyframes": [ { "time": 0, "value": "=brand" }, { "time": 1000, "value": "=accent" } ] } } }
```

## CSS custom properties — `cssVariables`

Web player, React and Vue. With `cssVariables`, a variable travels as a CSS custom property, so the page's
stylesheet sets it — themes, dark mode, hover, a site's design tokens — with no code:

```jsx
<div className="card">
  <SvgAnimationPlayer document={card} cssVariables />
</div>
```

```css
.card       { --bg: #111827; }                                 /* this card's ball is dark */
.card:hover { --bg: #ef4444; }                                 /* red while the mouse is over the card */
@media (prefers-color-scheme: dark) { .card { --bg: #000; } }  /* follows the system's dark mode */
```

The player draws `<circle r="40" style="fill: var(--bg, #2a7fff)">` and the browser does the rest: hovering the
card recolours the ball with no render and no player call. With no `--bg` on the page, the file's `#2a7fff`
shows.

**Names.** The value is written without the two dashes; a leading `--` is dropped, so `'--brand-primary'` works
too:

<!-- px-check off the name patterns, prose -->
| `cssVariables` | Custom properties |
|---|---|
| `true` | every declared variable under its own name: `bg` → `--bg` |
| `{ '*': 'card-*' }` | every variable by a pattern, `*` standing for the name: `bg` → `--card-bg`, `size` → `--card-size` |
| `{ bg: 'brand-primary' }` | only `bg`, as `--brand-primary`; the others stay code-only |
| `{ '*': 'card-*', bg: 'brand-primary' }` | `bg` as `--brand-primary`, the rest by the pattern — a named entry beats `*` |

**Places.** A bare `=name` that is the whole value — not a formula, not an item of a pair — on one of
these properties, as an attribute or in `style`: `fill`, `stroke`, `opacity`, `fillOpacity`, `strokeOpacity`,
`strokeWidth`, `stopColor`, `stopOpacity`, `color`. Every other place of the same variable gets the value from
code or the file. Only declared variables travel as CSS, never `player.…`.

**Who wins.** The value from code or the file becomes the fallback — `var(--bg, green)` — and `set()` rewrites
it; the stylesheet has the last word:

<!-- px-check off precedence with CSS, prose -->
| The file says `bg: "#2a7fff"`, and | The ball is |
|---|---|
| nothing else | `#2a7fff` — the file's default |
| `variables={{ bg: 'green' }}` | green — your code replaces the file's default |
| that, and `.card { --bg: blue; }` in the stylesheet | blue — the stylesheet beats both |
| that, and `.card:hover { --bg: red; }` | red while hovered |
| the stylesheet rules removed | green again |

To force a value from code whatever the stylesheet says, leave that variable out of `cssVariables`.

- A page tag gets its own values with no new attribute:
  `<div data-px-document="card.json" style="--bg: #111827"></div>`, read with
  `createSvgAnimationPlayersFromPage({ cssVariables: true })`.
- A value set only in the stylesheet is not seen by `get()`, which answers the value from code or the file.
- An SVG + CSS file exported by the editor writes the same `var(--bg, #2a7fff)`, so the same stylesheet themes
  it when it is inlined in the page — with no player at all. Shown through an `<img>` tag, the file is a
  separate document: the page's CSS cannot reach it.

## Predefined variables

The player provides some variables itself, all named `player.…` — the table is on the
[format page](../format/README.md#predefined-variables--player). Use one directly, or as a declaration's
`defaultSource`:

```json
// a dot that follows the pointer
{ "type": "circle", "r": 20, "fill": "=bg", "transform": { "translate": "=player.pointer" } }

// a progress bar with no keyframes
{ "type": "rect", "x": 0, "y": 196, "height": 4, "width": "=player.timeline.iterationProgress * 400" }
```

<!-- px-check off who feeds the predefined variables, prose -->
| Variables | Web player, React, Vue | React Native |
|---|---|---|
| `player.pointer` (`player.pointer[0]` is x, `player.pointer[1]` y) · `player.pointer.over` · `player.pointer.down` | pointer events on the rendered drawing, in `viewBox` coordinates; the last position is kept when the pointer leaves | not yet — the defaults |
| `player.timeline.currentTime` · `player.timeline.currentProgress` · `player.timeline.iterationProgress` | on every frame while it plays | not yet |
| `player.prefers.reducedMotion` · `player.prefers.colorScheme` | the system's media queries, followed live | not yet |
| `player.random` | picked once when the player starts | the same |
| `player.place` | the box's centre on the page — measured at the start, when the fonts are in, when the window or the page resizes, when the box changes size or comes near the screen; never per frame | not yet — `[0, 0]` |

- The player listens only for what the document uses: no pointer listener on a file that never reads
  `player.pointer`.
- Your code can give one a value — `set('player.pointer', [50, 50])` — for every place that uses it;
  `reset('player.pointer')` hands it back to the pointer.

## What else a variable decides

A variable is not only a colour or a size. These places read one to make a choice — which drawing shows, whether
an action acts, where a timeline stands and how it plays:

<!-- px-check off the places a variable decides something, prose -->
| Place | The variable decides | Written |
|---|---|---|
| a group's [`showOneChild`](../format/README.md#showonechild) effect | which one of the group's children is shown — the others are hidden | `"effects": { "showOneChild": { "when": { "position": "=mood" } } }` |
| an action's [`when.condition`](./playback-and-triggers.md#only-at-one-step--whenflowstep) | whether the entry acts on its event — and, for an entry with no triggers, the moment it acts: when the formula turns true | `"when": { "condition": "=progress >= 1" }` |
| a timeline's [`currentTime`](./playback-and-triggers.md#a-timeline-moved-by-a-variable) | where its playhead stands — the variable moves the timeline, not the clock | `"currentTime": "=step * 400"` |
| a timeline's `playbackSpeed`, a flow's `delay` | how fast the timeline plays, how long the flow waits | `"playbackSpeed": "=speed"` |

A face with three mouths, and a button whose loading step ends when the page says so:

```json
{
  "type": "svg", "viewBox": "0 0 200 200",
  "animator": {
    "timelines": [ { "name": "press", "outTime": 1200, "segments": [
      { "name": "loading", "inTime": 0,   "outTime": 800, "iterations": "infinite" },
      { "name": "done",    "inTime": 800, "outTime": 1200 } ] } ],
    "flows": [ { "name": "button", "streams": [ { "name": "main", "steps": [
      { "name": "loading", "timeline": "press", "segment": "loading" },
      { "name": "done",    "timeline": "press", "segment": "done" } ] } ] } ],
    "actions": [
      { "name": "flow.start", "triggers": [ { "event": "load" } ] },
      { "name": "flow.goTo", "with": { "flow": "button", "step": "done" },
        "when": { "flowStep": { "flow": "button", "step": "loading" }, "condition": "=progress >= 1" } }
    ],
    "definitions": { "variables": {
      "mood":     { "type": "number", "defaultValue": 1, "description": "1 calm · 2 happy · 3 surprised — counted from the top mouth" },
      "progress": { "type": "number", "defaultValue": 0 }
    } }
  },
  "children": [
    { "type": "g", "id": "mouth", "effects": { "showOneChild": { "when": { "position": "=mood" } } },
      "children": [
        { "type": "circle", "cx": 100, "cy": 142, "r": 12, "fill": "#111827" },
        { "type": "path", "d": "M70,135Q100,165,130,135", "stroke": "#111827", "fill": "none" },
        { "type": "path", "d": "M70,140L130,140", "stroke": "#111827", "fill": "none" }
      ] }
  ]
}
```

```js
player.variables.set('mood', 2);        // the second mouth from the top (happy) shows, the other two are hidden — at once
player.variables.set('progress', 1);    // the condition turns true: the flow `button` goes on to `done`
```

- **`position`** counts the children as a layer list shows them — `1` the one drawn on top, the LAST in `children`; a
  fraction is rounded down, and a value past either end shows the top or the bottom one. The switch is sharp — no fade
  between the children.
- **A condition is a formula that gives true or false** — `=unlocked`, `=progress >= 1`, comparisons
  joined with `&&` · `||` · `!` ([formulas](../format/README.md#formulas)). Only `true` counts.
  It is checked on the next frame after a variable or the step changes.
- Every player reads both — the web player, React, Vue and React Native — and so does a pre-rendered SVG + JS file.

## How a change is drawn

<!-- px-check off rendering rules, prose -->
| Rule | |
|---|---|
| On the next frame, once | many `set()` calls between two frames cost one write; nothing queues, so a source faster than the screen cannot get ahead |
| Only what is bound | only the places bound to a variable that changed are written; a value set once is written once |
| Never the timeline | a change never seeks, pauses or restarts the animation — an attribute is animated or bound, never both |
| Nothing playing | a change asks for one frame; no loop keeps running |

What a change costs on the web:

<!-- px-check off cost per binding place, prose -->
| Bound to | The player |
|---|---|
| an attribute, a transform part, an item of a pair or a `style` declaration — on a node without `effects` | writes it straight to the rendered element |
| a part of the `transformBy` effect, on a node with no other effect | writes it straight to that part's own wrapper — the other parts keep playing their keyframes |
| a place delivered as CSS | rewrites the fallback in `var(--name, value)` |
| a `player.timeline.…` variable | makes the same writes on every frame while it plays |
| `showOneChild`'s `position`, a `when.condition` | reads it again on the next frame — nothing is built |
| a timeline's `currentTime` | moves that timeline's playhead — nothing is built |
| another player effect's setting, or anything else on a node with `effects` | builds the player again from the new values — the playback state, time and speed kept, no playback callbacks, `load` triggers not fired again |
| a variable whose default is animated, when your code first gives it a value or resets it | the same rebuild — once, not per frame |
| a keyframe's value, a timeline's `playbackSpeed`, a flow's `delay` | the same rebuild — once per change; none of them may read what changes on every frame (`player.pointer…`, `player.timeline.…`) |

So bind values that change all the time — `player.pointer`, `player.timeline.…`, a value your code streams — to
plain attributes, not to effect settings. React Native compiles the document again instead
([above](#react-native)).

## Diagnostics

The mistakes the player reports, once each — the full text is on the
[codes page](../diagnostics.md#variables):

<!-- px-check off diagnostic codes, prose — the codes page is generated from the enum -->
| Code | `kind` | When |
|---|---|---|
| [PX1701](../diagnostics.md#variables) | `document` · `usage` | a binding, or a `set()` call, names a variable that is neither declared nor predefined |
| [PX1702](../diagnostics.md#variables) | `document` | a binding does not parse |
| [PX1703](../diagnostics.md#variables) | `usage` | a value from your code does not fit the variable's type |
| [PX1704](../diagnostics.md#variables) | `usage` | the `variant` asked for is not in the file |
| [PX1705](../diagnostics.md#variables) | `document` | a formula gives no value while the player runs (a wrong kind, a division by zero, an index out of range) — told once per place, never per frame |
| [PX1706](../diagnostics.md#variables) | `usage` | the file's `variable.set` set a variable your component's prop holds, and you pass no `onVariableChange` — told once per variable |
| [PX1707](../diagnostics.md#variables) | `usage` | a value given for an enum — from your code, a tag's attribute or the file's own `variable.set` — is not one of its `values`; ignored |

## The page and its variables

Three ways a variable crosses between the file and the page around it — none needs a script beyond the one that
plays the tags.

**The page gives a value** — the tag's `data-px-var--<name>` attribute, the name in lower case (HTML attribute names
have none), read by the variable's type:

<!-- px-check off the attribute's text by type, prose -->
| Type | Text | Told back as |
|---|---|---|
| number | `"12.5"` | at most three decimals |
| boolean | `"true"` · `"false"` | the same |
| vector · numberList | numbers by spaces or commas — `"12 40"` | a vector as `"12 40"`; a number list is not written |
| color · string | the text as it is | the same |
| enum | one of its values | the same |
| image · path | the text as it is | not written — too long |

An unknown name, or a text that does not fit, is told (PX1701, PX1703; a value an enum does not have — PX1707) and skipped. Read once; later, use
`player.variables.set()`.

**The file tells the page** — a variable declared with `"tellPage": true` (or `"everyFrame"`):

```json
"definitions": { "variables": {
  "reached": { "type": "boolean", "tellPage": true,
               "defaultValue": { "keyframes": [ { "time": 0, "value": false }, { "time": 269, "value": false }, { "time": 270, "value": true } ] } } } }
```

```css
/* the section's title lights the moment its mark is reached — no script */
section:has(> [data-px-var--reached="true"]) h2 { color: #fda4af; }
```

<!-- px-check off how a told variable reaches the page, prose -->
| What | When |
|---|---|
| the attribute `data-px-var--<name>` on the animation's element | from the start; then on every change of its text — whoever changed the value |
| `onVariableChange(name, value, previous)` | when its ANIMATED value changes (and, as for every variable, on the file's own `variable.set`) — never for your own `variables` or `set()` |
| `player.variables.get(name)` | always the value at the playhead — for every animated variable, told or not |

What it costs:

- A file with no told variable runs none of this.
- A told variable is read once a frame, only while its timeline moves — a clock while it plays, a scroll timeline on the
  frames with scrolling, and only while the animation is within a screen of the screen. A read is a lookup in its
  keyframes: no layout, and the drawing stays with the browser.
- `true` tells at most ten times a second — the first change at once, the last value always; `"everyFrame"` every frame
  it changes, for a page that draws with it (a counter, a bar).
- The attributes are written first, all together, then the callbacks.

**The file reads where it stands** — `player.place`, the centre of the animation's box on the page (the table above):
a mark that rides a wave down the page, a phase that depends on the place.

## Accepted limits

<!-- px-check off accepted limits, prose -->
| Limit | |
|---|---|
| The pre-rendered `bind` (an SVG + JS export) | `player.variables` reads the file's declarations and stores values; it draws only a bare `=name` the export delivered as CSS (`var(--name, value)` — it sets `--name` on the root), `showOneChild` and conditions. Any other bound value is fixed at export |
| React Native | a change compiles the document again; no `cssVariables`; the predefined variables are not fed yet |
| A formula is never delivered as CSS | operators and [functions](../format/README.md#functions) are computed by the player; `cssVariables` delivers only a bare `=name` |
| A value that must literally start with `=` | written as a formula giving that text — `"='= 5'"`; `textContent` is always text |
| An animated default bound to an item of a pair or a transform part | shows its first keyframe — only a whole attribute or a whole effect setting animates |
| A rebuild while the playback is finished | comes back paused at the last frame |
| A rebuild in a flow of several steps | the flow is at its first step again — bind what changes while it plays to plain attributes, which never rebuild |
| A keyframe's value under `cssVariables` | the page's stylesheet does not reach it — code and variants do |
| A value set only in the page's CSS | `get()` does not see it |
| One variant at a time | several at once are not planned; a plain string stays valid if they ever are |
| A told variable animated on several timelines | read on its first one — the plain keyframes, else its first `byTimeline` track; its `loop` is not read |
| A formula that reads an animated variable | sees its value when the player was built — only told variables follow the playhead, and only into the attribute, the callback and `get()` |
| `player.place` of a box that moves while on screen with the page's size unchanged (two blocks swap, an animated ancestor) | the old place until the next measuring signal — the player never reads a place per frame |
| `player.place` inside a box that scrolls by itself | its place as that box stood when measured |
| React Native | told variables, `data-px-var--…` and `player.place` are not provided — as the other predefined variables there, except `player.random` |

**Changed.** What an older file or player does not have: variables came with schema 1.27; `=` at the start of a formula
(`var(…)` and `calc(…)` before) with 1.48; `variable.set` with 1.49; a formula as a keyframe's value with 1.51;
`data-px-var--…`, `tellPage`, `player.place` and formulas in `delay` and `playbackSpeed` with 1.52; `currentTime` with
1.53; enums with 1.57.

## For player authors

`PxVariablesRuntime`, from `@pixodesk/svg-animator-core/engine`, is one player's variables with no platform in
it — the web player, the components and React Native each hold one and draw what it says:

- `new PxVariablesRuntime(document, options, diag)` — `options` is the `PxVariablesOptions`, `diag` a
  `PxDiagnostics` or `undefined`; `runtime.api` is the `PxVariablesApi` the player hands out.
- `runtime.resolvedDocument(markDirectWriteNodes)` is the document with each binding's current value written
  in — what a renderer draws.
- `runtime.attach(requestFlush)` asks to be told when there is something to draw, and returns the detach; the
  platform's next frame calls `runtime.takeChanges()` — a `PxVariableChanges`: the `names` whose value changed,
  and `structural` when an animated default switched on or off (build again).
- `runtime.sitesReading(names)` lists the places to write; `runtime.valueOf(name)` reads a value;
  `runtime.setPredefined(name, value)` feeds the platform's live pointer, playback and system values.
- The page: `runtime.toldVariables()` lists the `tellPage` variables — each a `PxToldVariable` (`name`,
  `everyFrame`); `runtime.setAnimatedReader(read)` lets the platform answer an animated default at the playhead
  (`runtime.animatedValueAt(name, timeline, ms)` works it out); `runtime.tellAnimatedChange(name, value, previous)`
  calls `onVariableChange`; `runtime.applyHostTexts(texts)` applies a tag's texts. The attribute is
  `PX_VARIABLE_ATTR_PREFIX` + the name in lower case; `variableValueFromText(type, text)` and
  `variableValueText(type, value)` are its text, both ways.
- Which binding sites rebuild the player on a change, not a direct write: `isKeyframeSite(site)` — a keyframe's value
  — and `isTimelineSettingSite(site)` — a clock timeline's `playbackSpeed` or a flow's `delay`. A timeline's
  `currentTime` is such a site too, but its change only moves the playhead.

`applyVariablesProp(api, prev, next)` is the components' one rule for the `variables` prop: the changed values
in one `setVariables`, a `reset` for each name that left the prop. React, Vue and React Native all call it. The
binding grammar itself — parsing, evaluating, renaming — is on the format page:
[Variables in a tool of your own](../format/README.md#variables-in-a-tool-of-your-own).

### Formulas in an editor of your own

What an input that edits a formula needs is exported from `@pixodesk/svg-animator-core/engine` too:

- `formulaTokens(text)` cuts any text — one that does not parse too — into `PxFormulaToken`s: a `PxFormulaTokenKind`
  and a span each, enough to colour it and to tell what stands before the cursor.
- A mistake comes placed: `PxVariableBinding.parse(text).problem` and the problems of `resultType(typeOf, problems)` are
  `PxFormulaProblem`s — the words, and a `PxFormulaSpan` of the binding text to underline. Every node the parser makes
  carries its span.
- `PX_FORMULA_FUNCTIONS` is the one function table — each `PxFormulaFunction` has its name (`PxFormulaFunctionName`), its
  `PxFormulaParam`s, the kind it gives, a line of help and an example. `formulaFunctionOf(name)` finds one,
  `formulaFunctionForms(fn)` writes its forms, `formulaFunctionParamAt(fn, index)` names the argument at the cursor and
  `formulaFunctionTakes(fn, count)` checks a count.
- In the tree a call is a `PxFormulaCall` and `pi` a `PxFormulaConstant`. Evaluate with the place the binding stands
  (`binding.evaluate(read, place)`): `random()` gives one number per place, from `PX_RANDOM_BASE_VARIABLE`
  (`player.random`).

## Why these names

<!-- px-check off naming rationale, prose -->
| Name | Why |
|---|---|
| `"=name"` in place | one rule for every place — an attribute, an item of a pair, a transform part, an effect setting — where a separate map beside the value would need a new key in every kind of object, and could not name one number of a pair. The default lives once, in the declaration |
| `=…` | as a spreadsheet marks a computed value: one character tells a formula from a plain text. A formula is parsed into a tree and evaluated, never run as code |
| `player.…` | the variables this player provides; a declared name has no dot, so the two can never collide, and new ones can be added without breaking a file |
| `defaultSource` | like `defaultValue`, it is what the file gives when your code gives nothing — a value from code makes it irrelevant, and `reset()` brings it back |
| `variant` / `variableVariants` | fits every use — a theme, a language, a size, an A/B pair; `theme` sounds like colours only, `mode` is taken by the control modes, `preset` by the editor's presets |
| `cssVariables` | what it turns on: the variables travel as CSS custom properties. No block in the file — how a variable travels is decided where the animation runs |

[← Playback settings & triggers](./playback-and-triggers.md) · [Contents](../../README.md#documentation) · Next: [Minification →](./minification.md)
