# Get started — Plain HTML — with a bundler

The [Plain HTML — with a bundler](https://github.com/pixodesk/pixodesk-svg-animator/blob/main/docs/library/get-started.md#with-a-bundler-vite-webpack) section of the *Get started with the player library* guide as a project of its own: `src/main.js` imports `src/animation.json`, the file next to it, and calls `createSvgAnimationPlayer({ document, container })`; Vite bundles the two.

```bash
npm install
npm run dev      # then open the URL it prints
```

Plain JavaScript, the same code as the guide. In TypeScript the JSON import needs no cast, only
`"resolveJsonModule": true` in `tsconfig.json` — see [Installing the players › TypeScript](https://github.com/pixodesk/pixodesk-svg-animator/blob/main/docs/library/installation.md#typescript).
