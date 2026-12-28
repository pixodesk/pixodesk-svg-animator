import type { PxActions, PxDocument, PxTimelineOptions } from '@pixodesk/svg-animator-web';

/**
 * A framework-agnostic handle over a mounted animation player.
 *
 * The Web (`@pixodesk/svg-animator-web`), React (`@pixodesk/svg-animator-react`)
 * and Vue (`@pixodesk/svg-animator-vue`) packages all expose the same imperative
 * surface, `player.timeline` (`start` / `play` / `pause` / `stop` / `getCurrentTime` /
 * `setCurrentTime` / `setSpeed`). Each adapter wraps one of them behind this interface so the
 * UI can drive any of them uniformly.
 */
export interface PlayerHandle {
  /** Plays from the start, in every state — a restart while playing or paused (`timeline.start()`). */
  start(): void;
  /** Start or carry on: resumes a pause, does nothing while playing, otherwise starts (`timeline.play()`). */
  play(): void;
  /** Freezes the playback at the current frame (`timeline.pause()`). */
  pause(): void;
  /** Ends the playback as the document's stop action says — back to the rest pose by default (`timeline.stop()`). */
  stop(): void;
  /** Whether the animation is currently running. */
  isPlaying(): boolean;
  /** The frame on screen: ms inside the current iteration (0..duration), or null if unavailable. */
  getCurrentTime(): number | null;
  /** Seeks inside the current iteration, ms — while not playing, the playback is then paused at that frame. */
  setCurrentTime(ms: number): void;
  /** Changes the play speed (1 = normal, 2 = double, negative = backwards). Wired for the Web player only in this UI. */
  setSpeed?(speed: number): void;
  /** Tears down the player and removes it from the DOM. */
  destroy(): void;
}

export type PlayerKind = 'web' | 'react' | 'vue';

/**
 * Loop choice for the preview UI.
 * - `auto`    — use whatever `iterations` the JSON document declares.
 * - `loop`    — force endless looping (`iterations: 'infinite'`).
 * - `no-loop` — force a single play, overriding the document (`iterations: 1`).
 */
export type LoopMode = 'auto' | 'loop' | 'no-loop';

/** Per-mount options applied as overrides on top of the document — the same two every player takes. */
export interface PlayerOptions {
  /**
   * A merge over what the document says: the Loop picker's `iterations` over its first timeline, and the visibility gate
   * (`whenOutOfView`, `inViewThreshold`, `inViewDebounce`) of custom triggers over its streams.
   * When omitted, the values declared in the document are used unchanged.
   */
  timelineOptions?: PxTimelineOptions;
  /**
   * What starts, plays, stops and pauses it:
   *  - `undefined`  → programmatic (the UI transport owns start; default);
   *  - `'file'`     → use the document's own `animator.actions` unchanged;
   *  - `PxActions`  → these entries instead of the document's — the WHOLE list.
   */
  actions?: 'file' | PxActions;
}

/** One control family at a time — a union, so it spreads into a component's one-family `PxControlProps` too. */
export type PlayerControlOptions =
  | { disableActions: true }
  | { actions: PxActions }
  | Record<never, never>;

/**
 * The control options every player takes (`PxCommonControlProps`), from the {@link PlayerOptions.actions}
 * choice. Shared by all three player adapters so "Use trigger" behaves identically everywhere:
 *  - default (no `actions`)  → `disableActions`: the document's own actions are switched off and
 *    the transport buttons own start — nothing starts it by itself;
 *  - `'file'`                → none: the document's own actions drive (every player's default);
 *  - a list of entries       → `actions`: those entries, as a whole, instead of the document's.
 */
export function controlOptionsFor(opts?: PlayerOptions): PlayerControlOptions {
  const actions = opts?.actions;
  return actions === undefined ? { disableActions: true } : actions === 'file' ? {} : { actions };
}

/** Translates a {@link LoopMode} into an `iterations` override (or `undefined` for `auto`). */
export function loopModeToIterations(mode: LoopMode): number | 'infinite' | undefined {
  switch (mode) {
    case 'loop':
      return 'infinite';
    case 'no-loop':
      return 1;
    case 'auto':
    default:
      return undefined;
  }
}

/** Factory signature shared by all three player adapters. */
export type PlayerFactory = (
  container: HTMLElement,
  doc: PxDocument,
  opts?: PlayerOptions,
) => PlayerHandle;
