/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

// The React Native player beside the web player: every scene is played by both, and both must show what it says.
//
//   - the React Native component is the real one, on stand-ins for react-native, Reanimated and react-native-svg (`standIns/`)
//   - the clock is a fake one, so a scene takes no time and always reads the same
//   - to add a case: a scene below — what is pressed, and after how many ms which state, picture and time are seen

import { DRAWN_FRAME } from '../src/PxRnTracks';
import { SvgAnimationPlayer } from '../src/SvgAnimator';
import type { PxAnimationPlayerHandle, PxDocumentJson, PxInfer, PxFlowSettings, PxTimeTimelineSchema } from '@pixodesk/svg-animator-core';
import { createSvgAnimationPlayer } from '@pixodesk/svg-animator-web';
import { act, createElement, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { derivedValues, reset } from './standIns/reanimated';

type Timeline = Partial<PxInfer<typeof PxTimeTimelineSchema>>;
type Player = Pick<PxAnimationPlayerHandle, 'timeline' | 'flow'>;

/** One pass of every timeline that says no other, and the delay of every scene that says one. */
const DUR = 400;
const DELAY = 300;
/** The web player draws once a frame and goes on to a next step a frame or two later: so much may a picture lag. */
const TWO_FRAMES = 35;
/** The box as it is drawn — no frame of the animation shows this opacity. At rest, and through the delay, the picture is `drawn`
 *  (`whenIdle: static`). */
const DRAWN = 0.05;
type Picture = number | 'drawn';
const opacityAt = (ms: number): number => 0.1 + 0.8 * ms / DUR;

interface Scene {
    readonly name: string;
    /** The flow's settings; its `delay` is {@link DELAY} unless it says one. */
    readonly settings?: Partial<PxFlowSettings>;
    readonly timeline?: Timeline;
    /** A second step `B`, on this timeline. */
    readonly stepB?: Timeline;
    /** Step `A` goes on to `B` at its end. */
    readonly goesOn?: boolean;
    /** The step the flow begins at; the first when it says none. */
    readonly entry?: string;
    /** The flow starts by itself. */
    readonly autoplay?: boolean;
    /** What a tap does, each an action of the flow. */
    readonly onTap?: ReadonlyArray<string>;
    readonly play: (stage: Stage) => void;
}

/** What a scene does: press something, let time pass, look. */
interface Stage {
    press(action: (player: Player) => void): void;
    /** After `ms` more: the state, the frame shown (content ms, or `drawn`) and the time read; the time is the frame's unless it is told. */
    after(ms: number, state: string, picture: Picture, time?: number): void;
    step(name: string): void;
    /** A click on the picture, a tap on a phone. */
    tap(): void;
    /** The component renders again with the same props — nothing on the web player, which is no component. */
    renderAgain(): void;
    /** The same scene in a new document. */
    replaceDocument(timeline: Timeline): void;
}

// ── the scenes ───────────────────────────────────────────────────────────────────────────────

const noDelay = { delay: 0 };
const back = { whenStopped: 'animateToStart' } as const;

const SCENES: Array<Scene> = [
    // the delay
    {
        name: 'the delay is waited by every start, the time stands at 0 meanwhile',
        play: ({ press, after }) => {
            press(p => p.timeline.start());
            after(150, 'playing', 'drawn');
            after(350, 'playing', 200);
            after(250, 'finished', DUR);
            press(p => p.timeline.start());
            after(150, 'playing', 'drawn');
            after(350, 'playing', 200);
        },
    },
    {
        name: 'the delay is waited at the speed',
        timeline: { playbackSpeed: 2 },
        play: ({ press, after }) => {
            press(p => p.timeline.start());
            after(100, 'playing', 'drawn');
            after(100, 'playing', 100);
        },
    },
    {
        name: 'a new speed waits what is left of the delay',
        play: ({ press, after }) => {
            press(p => p.timeline.start());
            after(100, 'playing', 'drawn');
            press(p => p.timeline.setSpeed(2));
            after(150, 'playing', 100);
        },
    },
    {
        name: 'a pause in the delay keeps what is left of it',
        play: ({ press, after }) => {
            press(p => p.timeline.start());
            after(100, 'playing', 'drawn');
            press(p => p.timeline.pause());
            after(500, 'paused', 'drawn');
            press(p => p.timeline.resume());
            after(100, 'playing', 'drawn');
            after(200, 'playing', 100);
        },
    },
    {
        name: 'a seek ends the delay, also one to 0',
        play: ({ press, after }) => {
            press(p => p.timeline.start());
            after(100, 'playing', 'drawn');
            press(p => p.timeline.setCurrentTime(0));
            after(100, 'playing', 100);
            press(p => p.timeline.setCurrentTime(0));
            after(100, 'playing', 100);
        },
    },
    {
        name: 'a resume after a seek waits no delay, a start does',
        play: ({ press, after }) => {
            press(p => p.timeline.setCurrentTime(0));
            after(50, 'paused', 0);
            press(p => p.timeline.resume());
            after(100, 'playing', 100);
            press(p => p.timeline.start());
            after(150, 'playing', 'drawn');
            after(250, 'playing', 100);
        },
    },
    {
        name: 'a stop that plays back, in the delay: nothing to play back, the next start waits it all',
        settings: back,
        play: ({ press, after }) => {
            press(p => p.timeline.start());
            after(100, 'playing', 'drawn');
            press(p => p.timeline.stop());
            after(50, 'off', 'drawn');
            after(300, 'off', 'drawn');
            press(p => p.timeline.start());
            after(200, 'playing', 'drawn');
            after(200, 'playing', 100);
        },
    },
    {
        name: 'the same on an endless timeline',
        settings: back,
        timeline: { iterations: 'infinite' },
        play: ({ press, after }) => {
            press(p => p.timeline.start());
            after(100, 'playing', 'drawn');
            press(p => p.timeline.stop());
            after(50, 'off', 'drawn');
            after(500, 'off', 'drawn');
        },
    },
    {
        name: 'a play right after that stop goes on waiting',
        settings: back,
        play: ({ press, after }) => {
            press(p => p.timeline.start());
            after(100, 'playing', 'drawn');
            press(p => { p.timeline.stop(); p.timeline.play(); });
            after(100, 'playing', 'drawn');
            after(200, 'playing', 100);
        },
    },
    {
        name: 'a negative delay skips ahead, at the first start only',
        settings: { delay: -100 },
        play: ({ press, after }) => {
            after(50, 'off', 100);
            press(p => p.timeline.start());
            after(100, 'playing', 200);
            press(p => p.timeline.stop());
            after(50, 'off', 'drawn');
            press(p => p.timeline.start());
            after(100, 'playing', 100);
        },
    },
    {
        name: 'a flow that starts by itself waits the delay',
        autoplay: true,
        play: ({ after }) => {
            after(200, 'playing', 'drawn');
            after(300, 'playing', 200);
            after(300, 'finished', DUR);
        },
    },
    {
        name: 'a flow that starts by itself skips a negative delay',
        autoplay: true,
        settings: { delay: -100 },
        play: ({ after }) => {
            after(100, 'playing', 200);
            after(300, 'finished', DUR);
        },
    },
    {
        name: 'a flow of two steps starts by itself',
        autoplay: true,
        stepB: {},
        play: ({ after }) => {
            after(200, 'playing', 'drawn');
            after(300, 'playing', 200);
        },
    },

    {
        name: 'a flow starts at its Entry step',
        autoplay: true,
        stepB: {},
        entry: 'B',
        settings: noDelay,
        play: ({ after, step }) => {
            step('B');
            after(100, 'playing', 100);
            step('B');
        },
    },

    // taps
    {
        name: 'a tap plays, the next one pauses, the next one plays on',
        settings: noDelay,
        onTap: ['flow.play', 'flow.pause'],
        play: ({ tap, after }) => {
            tap();
            after(100, 'playing', 100);
            tap();
            after(100, 'paused', 100);
            tap();
            after(100, 'playing', 200);
        },
    },
    {
        name: 'the same in a flow of two steps',
        settings: noDelay,
        stepB: {},
        onTap: ['flow.play', 'flow.pause'],
        play: ({ tap, after }) => {
            tap();
            after(100, 'playing', 100);
            tap();
            after(100, 'paused', 100);
            tap();
            after(100, 'playing', 200);
        },
    },
    {
        name: 'taps, the component rendering again in between',
        settings: noDelay,
        onTap: ['flow.play', 'flow.pause'],
        play: ({ tap, renderAgain, after }) => {
            tap();
            renderAgain();
            after(100, 'playing', 100);
            tap();
            renderAgain();
            after(100, 'paused', 100);
            tap();
            after(100, 'playing', 200);
        },
    },
    {
        name: 'a tap moves to the next step, and no further than the last',
        settings: noDelay,
        stepB: {},
        onTap: ['flow.next'],
        play: ({ press, tap, after, step }) => {
            press(p => p.timeline.start());
            after(200, 'playing', 200);
            tap();
            after(100, 'playing', 100);
            step('B');
            tap();
            after(100, 'playing', 200);
            step('B');
        },
    },

    {
        name: 'a stop that plays back, at once after the start: nothing to play back',
        settings: { ...noDelay, ...back },
        play: ({ press, after }) => {
            press(p => { p.timeline.start(); p.timeline.stop(); });
            after(50, 'off', 'drawn');
            after(200, 'off', 'drawn');
        },
    },

    // to the ends and back
    {
        name: 'a stop that plays back, and a start after it',
        settings: back,
        play: ({ press, after }) => {
            press(p => p.timeline.start());
            after(500, 'playing', 200);
            press(p => p.timeline.stop());
            after(100, 'returning', 100);
            after(150, 'off', 'drawn');
            press(p => p.timeline.start());
            after(400, 'playing', 100);
        },
    },
    {
        name: 'a finish that plays back',
        settings: noDelay,
        timeline: { whenFinished: 'animateToStart' },
        play: ({ press, after }) => {
            press(p => p.timeline.start());
            after(300, 'playing', 300);
            after(200, 'finished', 300);
            after(200, 'finished', 100);
            after(200, 'finished', 'drawn');
        },
    },
    {
        name: 'three passes and a finish that plays back through them',
        settings: noDelay,
        timeline: { iterations: 3, whenFinished: 'animateToStart' },
        play: ({ press, after }) => {
            press(p => p.timeline.start());
            after(500, 'playing', 100, 500);
            after(800, 'finished', 300, 1100);
            after(1300, 'finished', 'drawn');
        },
    },
    {
        name: 'a start at a negative speed plays from the end, with no delay',
        play: ({ press, after }) => {
            press(p => { p.timeline.setSpeed(-1); p.timeline.start(); });
            after(100, 'playing', 300);
            after(200, 'playing', 100);
            after(200, 'finished', 0);
        },
    },
    {
        name: 'the speed turned round on the way ends at 0',
        play: ({ press, after }) => {
            press(p => p.timeline.start());
            after(500, 'playing', 200);
            press(p => p.timeline.setSpeed(-1));
            after(100, 'playing', 100);
            after(150, 'finished', 0);
        },
    },
    {
        name: 'a resume at the last frame begins again, the delay too',
        play: ({ press, after }) => {
            press(p => p.timeline.setCurrentTime(DUR));
            after(50, 'paused', DUR);
            press(p => p.timeline.resume());
            after(150, 'playing', 'drawn');
            after(250, 'playing', 100);
        },
    },
    {
        name: 'a stop that plays on to the end of the pass',
        settings: { whenStopped: 'animateToEnd' },
        timeline: { iterations: 'infinite' },
        play: ({ press, after }) => {
            press(p => p.timeline.start());
            after(400, 'playing', 100);
            press(p => p.timeline.stop());
            after(100, 'playing', 200);
            after(250, 'finished', DUR);
        },
    },

    // from step to step
    ...[{ length: 'as long', outTime: DUR }, { length: 'longer', outTime: 2 * DUR }].map(({ length, outTime }): Scene => ({
        name: 'a step that goes on to the next one (' + length + ') plays it from its start, with no delay',
        stepB: { outTime },
        goesOn: true,
        play: ({ press, after, step }) => {
            press(p => p.timeline.start());
            after(500, 'playing', 200);
            step('A');
            after(350, 'playing', 150);
            step('B');
            after(150, 'playing', 300);
        },
    })),
    {
        name: 'a stop that plays back is no end of the step: the flow stays',
        settings: back,
        stepB: {},
        goesOn: true,
        play: ({ press, after, step }) => {
            press(p => p.timeline.start());
            after(100, 'playing', 'drawn');
            press(p => p.timeline.stop());
            after(450, 'off', 'drawn');
            step('A');
            press(p => p.timeline.start());
            after(500, 'playing', 200);
            press(p => p.timeline.stop());
            after(300, 'off', 'drawn');
            step('A');
        },
    },
    ...[{ when: 'before the first start', ms: 0 }, { when: 'in the delay', ms: 100 }, { when: 'in the pass', ms: 500 }].map(({ when, ms }): Scene => ({
        name: 'the page moves to the next step ' + when + ': at once, a start there waits the delay',
        stepB: {},
        play: ({ press, after, step }) => {
            if (ms) { press(p => p.timeline.start()); after(ms, 'playing', ms > DELAY ? ms - DELAY : 'drawn'); }
            press(p => p.flow?.next());
            after(100, 'playing', 100);
            step('B');
            press(p => p.timeline.start());
            after(150, 'playing', 'drawn');
            after(250, 'playing', 100);
        },
    })),
    {
        name: 'the page goes to the step that plays: from its start, at once',
        stepB: {},
        play: ({ press, after, step }) => {
            press(p => p.timeline.start());
            after(500, 'playing', 200);
            press(p => p.flow?.goTo('A'));
            after(100, 'playing', 100);
            step('A');
        },
    },

    // a new document
    ...[{ when: 'in the delay', ms: 100, was: 'drawn' as const, state: 'playing' }, { when: 'in the pass', ms: 500, was: 200, state: 'playing' }, { when: 'after the end', ms: 750, was: DUR, state: 'finished' }].map(({ when, ms, was, state }): Scene => ({
        name: 'a document replaced ' + when + ' begins at its own start',
        play: ({ press, after, replaceDocument }) => {
            press(p => p.timeline.start());
            after(ms, state, was);
            replaceDocument({ outTime: 2 * DUR });
            after(50, 'off', 'drawn');
            press(p => p.timeline.start());
            after(150, 'playing', 'drawn');
            after(250, 'playing', 100);
        },
    })),

    // several passes
    {
        name: 'three passes',
        settings: noDelay,
        timeline: { iterations: 3 },
        play: ({ press, after }) => {
            press(p => p.timeline.start());
            after(100, 'playing', 100);
            after(400, 'playing', 100, 500);
            after(400, 'playing', 100, 900);
            after(400, 'finished', DUR, 3 * DUR);
        },
    },
    {
        name: 'a resume in the second pass: the third is whole',
        settings: noDelay,
        timeline: { iterations: 3 },
        play: ({ press, after }) => {
            press(p => p.timeline.start());
            after(500, 'playing', 100, 500);
            press(p => { p.timeline.pause(); p.timeline.resume(); });
            after(200, 'playing', 300, 700);
            after(200, 'playing', 100, 900);
            after(350, 'finished', DUR, 3 * DUR);
        },
    },
    {
        name: 'a seek into a pass of an endless timeline: the next ones are whole',
        settings: noDelay,
        timeline: { iterations: 'infinite' },
        play: ({ press, after }) => {
            press(p => p.timeline.start());
            after(200, 'playing', 200);
            press(p => p.timeline.setCurrentTime(100));
            after(200, 'playing', 300);
            after(200, 'playing', 100, 500);
        },
    },
    {
        name: 'there and back rests where it ends: at the first frame',
        settings: noDelay,
        timeline: { iterations: 2, iterationDirection: 'alternate' },
        play: ({ press, after }) => {
            press(p => p.timeline.start());
            after(300, 'playing', 300);
            after(200, 'playing', 300, 500);
            after(350, 'finished', 0, 2 * DUR);
        },
    },
    {
        name: 'a resume in the pass back of there and back',
        settings: noDelay,
        timeline: { iterations: 4, iterationDirection: 'alternate' },
        play: ({ press, after }) => {
            press(p => p.timeline.start());
            after(500, 'playing', 300, 500);
            press(p => p.timeline.pause());
            after(100, 'paused', 300, 500);
            press(p => p.timeline.resume());
            after(200, 'playing', 100, 700);
            after(200, 'playing', 100, 900);
            after(200, 'playing', 300, 1100);
        },
    },
    {
        name: 'there and back, the back first',
        settings: noDelay,
        timeline: { iterations: 2, iterationDirection: 'alternateReverse' },
        play: ({ press, after }) => {
            press(p => p.timeline.start());
            after(100, 'playing', 300, 100);
            after(400, 'playing', 100, 500);
            after(350, 'finished', DUR, 2 * DUR);
        },
    },
    {
        name: 'a reversed pass rests at the first frame, and a start plays it again',
        settings: noDelay,
        timeline: { iterationDirection: 'reverse' },
        play: ({ press, after }) => {
            press(p => p.timeline.start());
            after(100, 'playing', 300, 100);
            after(350, 'finished', 0, DUR);
            press(p => p.timeline.start());
            after(100, 'playing', 300, 100);
        },
    },
    {
        name: 'a reversed pass turned round goes back to where it began',
        settings: noDelay,
        timeline: { iterationDirection: 'reverse' },
        play: ({ press, after }) => {
            press(p => p.timeline.start());
            after(200, 'playing', 200, 200);
            press(p => p.timeline.setSpeed(-1));
            after(100, 'playing', 300, 100);
        },
    },
    {
        name: 'a new speed in the second of three passes',
        settings: noDelay,
        timeline: { iterations: 3 },
        play: ({ press, after }) => {
            press(p => p.timeline.start());
            after(500, 'playing', 100, 500);
            press(p => p.timeline.setSpeed(2));
            after(100, 'playing', 300, 700);
            after(100, 'playing', 100, 900);
            after(200, 'finished', DUR, 3 * DUR);
        },
    },
    {
        name: 'an endless timeline turned round plays back to its start',
        settings: noDelay,
        timeline: { iterations: 'infinite' },
        play: ({ press, after }) => {
            press(p => p.timeline.start());
            after(500, 'playing', 100, 500);
            press(p => p.timeline.setSpeed(-1));
            after(200, 'playing', 300, 300);
            after(350, 'finished', 0);
        },
    },
    {
        name: 'a seek to the end while it plays is the end',
        settings: noDelay,
        play: ({ press, after }) => {
            press(p => p.timeline.start());
            after(100, 'playing', 100);
            press(p => p.timeline.setCurrentTime(DUR));
            after(50, 'finished', DUR);
        },
    },
    {
        name: 'a pause, the component renders again, a resume',
        settings: noDelay,
        play: ({ press, renderAgain, after }) => {
            press(p => p.timeline.start());
            after(100, 'playing', 100);
            press(p => p.timeline.pause());
            renderAgain();
            after(100, 'paused', 100);
            press(p => p.timeline.resume());
            after(100, 'playing', 200);
        },
    },
    {
        name: 'a seek in a reversed pass shows its frame',
        settings: noDelay,
        timeline: { iterationDirection: 'reverse' },
        play: ({ press, after }) => {
            press(p => p.timeline.setCurrentTime(100));
            after(50, 'paused', 100, 300);
        },
    },
    // a flow of several steps (1.54)
    {
        name: 'a stop at the second step: the flow is back at the first, at rest, at once; a start plays from there',
        settings: { ...noDelay, ...back },
        stepB: {},
        goesOn: true,
        play: ({ press, after, step }) => {
            press(p => p.timeline.start());
            after(500, 'playing', 100);
            step('B');
            press(p => p.timeline.stop());
            step('A');
            after(50, 'off', 'drawn', 0);
            press(p => p.timeline.start());
            after(100, 'playing', 100);
            step('A');
        },
    },
    {
        name: 'a start at the second step plays from the first',
        settings: noDelay,
        stepB: {},
        goesOn: true,
        play: ({ press, after, step }) => {
            press(p => p.timeline.start());
            after(500, 'playing', 100);
            press(p => p.timeline.start());
            step('A');
            after(100, 'playing', 100);
        },
    },
];

function documentOf({ settings, timeline, stepB, goesOn, entry, autoplay, onTap = [] }: Scene, changed: Timeline = {}): PxDocumentJson {
    const actions = [
        ...(autoplay ? [{ name: 'flow.start', triggers: [{ event: 'load' }] }] : []),
        ...onTap.map(name => ({ name, with: { flow: 'flow' }, triggers: [{ event: 'click' }] })),
        ...(goesOn ? [{ name: 'flow.next', with: { flow: 'flow' }, triggers: [{ event: 'flowStep.finished' }], when: { flowStep: { flow: 'flow', step: 'A' } } }] : []),
    ];
    const first: Timeline = { outTime: DUR, ...timeline, ...changed };
    const second: Timeline = { outTime: DUR, ...stepB };
    const keyframesOf = ({ outTime = DUR }: Timeline) => [{ time: 0, value: opacityAt(0) }, { time: outTime, value: opacityAt(outTime) }];
    return {
        type: 'svg',
        viewBox: '0 0 10 10',
        animator: {
            // one timeline has no name, as the editor writes it
            timelines: stepB ? [{ ...first, name: 'a', engine: 'js' }, { ...second, name: 'b', engine: 'js' }] : [{ ...first, engine: 'js' }],
            flows: [{
                name: 'flow',
                delay: DELAY,
                whenOutOfView: 'continue',
                ...settings,
                streams: [{
                    name: 'stream', ...(entry ? { initialStep: entry } : {}),
                    steps: stepB ? [{ name: 'A', timeline: 'a' }, { name: 'B', timeline: 'b' }] : [{ name: 'A' }],
                }],
            }],
            ...(actions.length ? { actions } : {}),
        },
        children: [{
            type: 'rect', id: 'box', width: 10, height: 10, opacity: DRAWN,
            animate: {
                opacity: stepB
                    ? { byTimeline: [{ timeline: 'a', keyframes: keyframesOf(first) }, { timeline: 'b', keyframes: keyframesOf(second) }] }
                    : { keyframes: keyframesOf(first) },
            },
        }],
    };
}

// ── the two players ──────────────────────────────────────────────────────────────────────────

/** A player on the page: the scene's document in it, and the frame it shows, content ms. */
interface Mounted {
    player(): Player;
    picture(): Picture;
    show(document_: PxDocumentJson): void;
    renderAgain(): void;
    destroy(): void;
}
type Mount = (container: Element, said: Array<string>) => Mounted;

const mountReactNative: Mount = (container, said) => {
    reset();
    const playerRef = createRef<PxAnimationPlayerHandle>();
    const root = createRoot(container);
    const tell = (d: { message: string }): void => { said.push(d.message); };
    let shown: PxDocumentJson | undefined;
    const render = (): void => { if (shown) root.render(createElement(SvgAnimationPlayer, { document: shown, playerRef, onWarning: tell, onError: tell })); };
    return {
        player: () => {
            if (!playerRef.current) throw new Error('no player: ' + said.join(' / '));
            return playerRef.current;
        },
        picture: () => derivedValues[0].value === DRAWN_FRAME ? 'drawn' : derivedValues[0].value,
        show: document_ => { shown = document_; render(); },
        renderAgain: render,
        destroy: () => root.unmount(),
    };
};

const mountWeb: Mount = (container, said) => {
    let player: ReturnType<typeof createSvgAnimationPlayer> | undefined;
    const tell = (d: { message: string }): void => { said.push(d.message); };
    const destroy = (): void => { player?.destroy(); container.innerHTML = ''; };
    return {
        player: () => {
            if (!player) throw new Error('no player');
            return player;
        },
        picture: () => {
            const opacity = Number(container.querySelector('rect')?.getAttribute('opacity'));
            return opacity === DRAWN ? 'drawn' : (opacity - opacityAt(0)) / (opacityAt(DUR) - opacityAt(0)) * DUR;
        },
        renderAgain: () => {},
        show: document_ => { destroy(); player = createSvgAnimationPlayer({ document: document_, container, onWarning: tell, onError: tell }); },
        destroy,
    };
};

/** React applies a change when an `act` ends: time passes in steps, so a change comes when it does in an app. */
const SLICE_MS = 10;
const pass = (ms: number): void => {
    for (let left = ms; left > 0; left -= SLICE_MS) act(() => { vi.advanceTimersByTime(Math.min(SLICE_MS, left)); });
};

const innermost = (e: Element): Element => e.firstElementChild ? innermost(e.firstElementChild) : e;

function playScene(scene: Scene, mount: Mount): void {
    const said: Array<string> = [];
    const container = document.body.appendChild(document.createElement('div'));   // the web player ends once it is off the page
    const mounted = mount(container, said);
    act(() => mounted.show(documentOf(scene)));
    let at = 0;
    try {
        scene.play({
            press: action => act(() => action(mounted.player())),
            after: (ms, state, picture, time = picture === 'drawn' ? 0 : picture) => {
                pass(ms);
                at += ms;
                const seen = { state: mounted.player().timeline.getState(), picture: mounted.picture(), time: mounted.player().timeline.getTotalTime() ?? 0 };
                const told = `at ${at} ms: ${seen.state}, picture ${typeof seen.picture === 'number' ? Math.round(seen.picture) : seen.picture}, time ${Math.round(seen.time)} — expected ${state}, ${picture}, ${time}`;
                expect(seen.state, told).toBe(state);
                if (typeof seen.picture === 'number' && typeof picture === 'number') expect(Math.abs(seen.picture - picture), told).toBeLessThanOrEqual(TWO_FRAMES);
                else expect(seen.picture, told).toBe(picture);
                expect(Math.abs(seen.time - time), told).toBeLessThanOrEqual(TWO_FRAMES);
            },
            step: name => expect(mounted.player().flow?.get()).toBe(name),
            tap: () => act(() => { innermost(container).dispatchEvent(new MouseEvent('click', { bubbles: true })); }),
            renderAgain: () => act(() => mounted.renderAgain()),
            replaceDocument: timeline => act(() => mounted.show(documentOf(scene, timeline))),
        });
        expect(said).toEqual([]);
    } finally {
        act(() => mounted.destroy());
        container.remove();
    }
}

// ── the runs ─────────────────────────────────────────────────────────────────────────────────

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'requestAnimationFrame', 'cancelAnimationFrame'] });
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('the web player', () => {
    for (const scene of SCENES) it(scene.name, () => playScene(scene, mountWeb));
});

describe('the React Native player', () => {
    for (const scene of SCENES) it(scene.name, () => playScene(scene, mountReactNative));
});
