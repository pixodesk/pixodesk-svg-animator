# pixodesk-svg-animator

[![CI](https://github.com/pixodesk/pixodesk-svg-animator/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/pixodesk/pixodesk-svg-animator/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

> 🚧 This project is currently under development.

<img src="boat.svg" width="100%"/>

The official runtime libraries and file formats for playing SVG animations created with the
[Pixodesk SVG Animator](https://pixodesk.com) editor — splash screens, animated backgrounds,
icon animations, loaders.

- **The player** runs the animation on a page or in an app: a library for plain **HTML**,
  **React**, **Vue** or **React Native** (in development) — or none at all, because a
  pre-rendered SVG file plays on its own. Control playback from code, or let the animation
  start itself on load, click or hover — and, unless the file says otherwise, only while it is
  on screen.
- **More than one playback.** A file can hold several [timelines](./docs/library/playback-and-triggers.md#several-timelines-and-bytimeline);
  [flows](./docs/library/playback-and-triggers.md#flows--named-steps-of-the-animation) that move between named steps — idle,
  loading, done — on an event, on a condition or from your code, with
  [streams](./docs/library/playback-and-triggers.md#streams--what-plays-at-the-same-time) for what plays at the same time; and
  timelines that [follow the scroll](./docs/library/playback-and-triggers.md#following-the-scroll).
- **Variables.** A number, a colour, a text, yes or no, one of a list: your app sets [variables](./docs/library/variables.md)
  while the animation plays and hears when the file changes one. Drawing, timing and conditions read them, also through a
  formula; a named variant sets many at once.
- **The format** stays as close to plain SVG as it can. One animation, two shapes:
  **JSON** (the source a player renders and you control from code) and **pre-rendered SVG**
  (a finished `.svg` you embed or inline straight into a page).
- **The editor** — a full-featured vector and animation tool — creates the files in either
  shape and sets their playback defaults.

## Pick your path

- 🏁 [Get started with the player library](./docs/library/get-started.md) — the editor to your app: save a JSON, install one package, render the file
- 🚀 [Play a pre-rendered SVG](https://pixodesk.com/docs/svga/prerendered-svg) — no library, embed or inline the file
- ⚛️ [Use in React](./docs/library/react.md) / [Next.js](./docs/library/nextjs.md) · 💚 [Vue](./docs/library/vue.md) / [Nuxt](./docs/library/nuxt.md) · 🌐 [Plain HTML / vanilla JS](./docs/library/web-player.md)
- 📱 [React Native](./docs/library/react-native.md) 🧪 *(in development)*
- 🤔 [Which format do I need?](https://pixodesk.com/docs/svga/editor/choosing-a-format) — JSON vs pre-rendered SVG, what each can animate
- 📄 [The player JSON format](./docs/format/README.md) — the full reference, the schema at a glance, the core library

## Documentation

- **[Get started with the player library](./docs/library/get-started.md)** — the shortest path, end to end: make the animation, save it as JSON, put the file in your project, install the player, render it — React, Vue, plain HTML, React Native
- **[Library documentation](./docs/library/README.md)** — [the API at a glance](./docs/library/README.md#the-api-at-a-glance), then every player: web, React, Vue, React Native; installation, [flows and variables in one example](./docs/library/flows-and-variables.md), [playback settings, triggers & flows](./docs/library/playback-and-triggers.md), [variables](./docs/library/variables.md)
- **[Player JSON format](./docs/format/README.md)** — the JSON document: reference, [the schema at a glance](./docs/format/README.md#schema-at-a-glance), effects, editor meta, [the core library](./docs/format/README.md#core-library--pixodesksvg-animator-core)
- **API reference** — every export of every package, marked by audience, in signature form: what every player shares in [the API at a glance](./docs/library/README.md#the-api-at-a-glance), each player's own under its guide's *API reference*, document tooling under [the core library](./docs/format/README.md#core-library--pixodesksvg-animator-core). The docs are checked against the packages' types and schemas on every build — [tools/docs-check](./tools/docs-check/README.md)
- **[Pre-rendered SVG](https://pixodesk.com/docs/svga/prerendered-svg)** — the self-contained `.svg` flavors: embedding, static sites & CMS, `data-px-meta`
- **[Editor manual](https://pixodesk.com/docs/svga)** — the full Pixodesk SVG Animator editor documentation, including [choosing a format](https://pixodesk.com/docs/svga/editor/choosing-a-format) and [default playback settings & triggers](https://pixodesk.com/docs/svga/editor/playback-settings)
- **[Troubleshooting & FAQ](./docs/library/troubleshooting.md)**

## Packages

<!-- px-check off the package list, prose -->
| Package | Description |
|---------|-------------|
| **[@pixodesk/svg-animator-core](./packages/svg-animator-core/README.md)** | Platform-neutral core — schema, document types, interpolation, effect materializers and path sampling. No DOM. Shared by every player; you only depend on it directly to inspect or transform documents. |
| **[@pixodesk/svg-animator-web](./packages/svg-animator-web/README.md)** | Web player — renders JSON animations in the browser via the Web Animations API or `requestAnimationFrame`. Ships as ESM, CJS, and UMD. |
| **[@pixodesk/svg-animator-react](./packages/svg-animator-react/README.md)** | React component — SSR-safe wrapper around the web player |
| **[@pixodesk/svg-animator-vue](./packages/svg-animator-vue/README.md)** | Vue component — SSR-safe wrapper around the web player |
| **[@pixodesk/svg-animator-rn](./packages/svg-animator-rn/README.md)** 🧪 | **In development** (experimental) — React Native player built on `react-native-svg` + `react-native-reanimated`. Component API mirrors the React package. See its README for the current feature gaps. |

How they fit together:

```
                    svg-animator-core          (schema · materializers · sampling — no DOM)
                       ↑              ↑
        svg-animator-web        svg-animator-rn 🧪   (react-native-svg + reanimated)
          ↑          ↑
  -react       -vue
```

The same document format feeds every player: the core flattens effects, loops and
motion paths once, and each player renders the result its own way.

## Examples

Examples in [`examples/`](examples/):

<!-- px-check off the example list, prose -->
| Example | Package | Run |
|---------|---------|-----|
| [get-started/*](examples/get-started/) | one self-contained project per section of the [Get started with the player library](./docs/library/get-started.md) guide — React, Vue, plain HTML with and without a bundler, React Native 🧪 — on the published packages, nothing shared | `cd examples/get-started/react && npm install && npm run dev` |
| [docs-examples](examples/docs-examples/) | one page per documented case — web, React, Vue, pre-rendered SVG, static sites — with a browser to step through them; every case is tested on each build | `pnpm example:docs` |
| [preview-player](examples/preview-player/) | web / react / vue side by side | `pnpm example:preview` |
| [react-native-preview-player](examples/react-native-preview-player/) 🧪 | `@pixodesk/svg-animator-rn` | `pnpm example:rn` |
| [react-native-feature-explorer](examples/react-native-feature-explorer/) 🧪 | `@pixodesk/svg-animator-rn` — all 122 feature fixtures | `pnpm example:rn:explorer` |

## License

[MIT](LICENSE) © [Pixodesk](https://pixodesk.com)
