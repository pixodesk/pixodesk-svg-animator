# Get started — React

The [React](https://github.com/pixodesk/pixodesk-svg-animator/blob/main/docs/library/get-started.md#react) section of the *Get started with the player library* guide as a project of its own: `src/components/Hero.jsx` renders `src/components/animation.json`, the file next to it, with `<SvgAnimationPlayer document={animation} />`.

```bash
npm install
npm run dev      # then open the URL it prints
```

Plain JavaScript, the same code as the guide. In TypeScript the JSON import needs no cast, only
`"resolveJsonModule": true` in `tsconfig.json` — see [Installing the players › TypeScript](https://github.com/pixodesk/pixodesk-svg-animator/blob/main/docs/library/installation.md#typescript).
