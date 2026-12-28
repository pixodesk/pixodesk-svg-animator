/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

// The React Native component beside the React component: the same file, the same props, the same presses — and the same is seen: the
// state, the time, the frame the box shows, the step, the speed, and which callbacks were told.
//
//   - no expected values here: the React component says them. What each one IS expected to do: `webParity.test.tsx`
//   - `lateMs` — how much later a phone may see it: the screen is measured every 200 ms
//   - `warnsOnPhone` — what a phone cannot do, and says so
//   - to add a case: a situation below — a file, props, what is done; `look()` compares

import { DRAWN_FRAME } from '../src/PxRnTracks';
import { SvgAnimationPlayer as RnPlayer, type SvgAnimationPlayerProps as RnProps } from '../src/SvgAnimator';
import { PxDiagnosticCode, type PxAnimationPlayerHandle, type PxDocumentJson } from '@pixodesk/svg-animator-core';
import { SvgAnimationPlayer as WebPlayer, type SvgAnimationPlayerProps as WebProps } from '@pixodesk/svg-animator-react';
import { act, createElement, createRef, StrictMode, type ReactElement, type RefObject } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppState, setVisible } from './standIns/reactNative';
import { shown } from './standIns/reactNativeSvg';
import { derivedValues, reset } from './standIns/reanimated';

type Animator = NonNullable<PxDocumentJson['animator']>;
/** The props both components take. */
type Props = Pick<RnProps & WebProps, 'playback' | 'showAtTime' | 'showAtProgress' | 'showAsStatic' | 'flowSteps' | 'flow' | 'timelines' | 'actions' | 'disableActions' | 'timelineOptions'>;

interface Situation {
    readonly name: string;
    readonly animator: Animator;
    readonly props?: Props;
    readonly strict?: boolean;
    /** The share on the screen as it mounts — 1 when it says none. */
    readonly visible?: number;
    readonly lateMs?: number;
    readonly warnsOnPhone?: ReadonlyArray<PxDiagnosticCode>;
    readonly play: (stage: Stage) => void;
}

interface Stage {
    press(action: (player: PxAnimationPlayerHandle) => void): void;
    set(props: Props): void;
    renderAgain(): void;
    tap(): void;
    wait(ms: number): void;
    /** The share of the picture that is on the screen. */
    visible(share: number): void;
    background(isInBackground: boolean): void;
    look(): void;
    /** Waits, then looks. */
    after(ms: number): void;
}

// ── the files ────────────────────────────────────────────────────────────────────────────────

/** One pass of every timeline that says no other, ms. */
const DUR = 400;
type Json = Record<string, unknown>;

const timeline = (more: Json = {}): Json => ({ outTime: DUR, engine: 'js', ...more });
/** A flow of one stream: no delay, played wherever it is — unless it says so. */
const flow = (stream: Json, name = 'flow'): Json => ({ name, streams: [{ name: 'stream', delay: 0, whenOutOfView: 'continue', ...stream }] });
const on = (event: string, name: string, more: Json = {}): Json => ({ name, with: { flow: 'flow' }, triggers: [{ event }], ...more });
const atStepA = { flowStep: { flow: 'flow', step: 'A' } };
const autoplay = on('load', 'flow.start');
const playPause = [on('click', 'flow.play'), on('click', 'flow.pause')];
const variableN = (defaultValue: number): Json => ({ definitions: { variables: { n: { type: 'number', defaultValue } } } });

/** A file as an editor saves it: JSON, typed by nobody. */
const animatorOf = (json: Json): Animator => {
    const document_: PxDocumentJson = JSON.parse(JSON.stringify({ type: 'svg', animator: json }));
    return document_.animator ?? {};
};
const one = (stream: Json = {}, time: Json = {}, more: Json = {}): Animator => animatorOf({ timelines: [timeline(time)], flows: [flow({ steps: [{ name: 'A' }], ...stream })], ...more });
/** Two steps, A and B, each on its own timeline. */
const two = (stream: Json = {}, more: Json = {}, timeB: Json = {}): Animator => animatorOf({
    timelines: [timeline({ name: 'a' }), timeline({ name: 'b', ...timeB })],
    flows: [flow({ steps: [{ name: 'A', timeline: 'a' }, { name: 'B', timeline: 'b' }], ...stream })], ...more,
});
const twoFlows = (): Animator => animatorOf({
    timelines: [timeline({ name: 'a' }), timeline({ name: 'b', outTime: 2 * DUR })],
    flows: [flow({ steps: [{ name: 'A', timeline: 'a' }] }), flow({ steps: [{ name: 'B', timeline: 'b' }] }, 'other')],
    actions: [{ name: 'flow.start', triggers: [{ event: 'load' }] }],
});
const long = { outTime: 5 * DUR };
/** On screen it plays, off screen it pauses; seen at once. */
const gated = { whenOutOfView: 'pause', inViewDebounce: 0 };

function documentOf(animator: Animator): PxDocumentJson {
    const timelines = animator.timelines ?? [];
    const keyframesOf = (outTime: number = DUR) => [{ time: 0, value: opacityAt(0) }, { time: outTime, value: opacityAt(outTime) }];
    return {
        type: 'svg', viewBox: '0 0 10 10', animator,
        children: [{
            type: 'rect', id: 'box', width: 10, height: 10, opacity: DRAWN,
            animate: {
                opacity: timelines.length > 1
                    ? { byTimeline: timelines.map(t => ({ timeline: t.name ?? '', keyframes: keyframesOf(t.outTime) })) }
                    : { keyframes: keyframesOf(timelines[0]?.outTime) },
            },
        }],
    };
}

/** The box as it is drawn — no frame shows this opacity. */
const DRAWN = 0.05;
const opacityAt = (ms: number): number => 0.1 + 0.8 * ms / DUR;
const frameOf = (opacity: number): number | string => opacity === DRAWN ? 'drawn' : (opacity - opacityAt(0)) / (opacityAt(DUR) - opacityAt(0)) * DUR;

// ── the situations ───────────────────────────────────────────────────────────────────────────

const start = (p: PxAnimationPlayerHandle): void => p.timeline.start();
const stop = (p: PxAnimationPlayerHandle): void => p.timeline.stop();
const pause = (p: PxAnimationPlayerHandle): void => p.timeline.pause();
const resume = (p: PxAnimationPlayerHandle): void => p.timeline.resume();
const next = (p: PxAnimationPlayerHandle): void => p.flow.next();
const setN = (value: number) => (p: PxAnimationPlayerHandle): void => p.variables.set('n', value);
const back = { whenStopped: 'animateToStart' };

const SITUATIONS: Record<string, Array<Situation>> = {
    'the playback prop': [
        { name: 'on, paused, on', animator: one(), props: { playback: 'on' }, play: s => { s.after(100); s.set({ playback: 'paused' }); s.after(100); s.set({ playback: 'on' }); s.after(100); } },
        { name: 'paused first, then on', animator: one(), props: { playback: 'paused' }, play: s => { s.after(100); s.set({ playback: 'on' }); s.after(100); } },
        { name: 'off, on, off that plays back, on', animator: one(back), props: { playback: 'off' }, play: s => {
            s.after(50); s.set({ playback: 'on' }); s.after(200); s.set({ playback: 'off' }); s.after(100); s.after(150); s.set({ playback: 'on' }); s.after(100);
        } },
        { name: 'on to the end, off, on', animator: one(), props: { playback: 'on' }, play: s => { s.after(450); s.set({ playback: 'off' }); s.after(50); s.set({ playback: 'on' }); s.after(100); } },
        { name: 'on with a delay, rendered again in it', animator: one({ delay: 200 }), props: { playback: 'on' }, play: s => { s.wait(100); s.renderAgain(); s.after(200); } },
        { name: 'a call of the page beside it', animator: one(), props: { playback: 'on' }, play: s => { s.wait(100); s.press(pause); s.after(100); } },
        { name: 'on, out of view and back', animator: one(gated, long), props: { playback: 'on' }, lateMs: 200, play: s => { s.after(300); s.visible(0); s.after(400); s.visible(1); s.after(400); } },
        { name: 'on, in strict mode', animator: one(), props: { playback: 'on' }, strict: true, play: s => s.after(100) },
    ],
    'the frame a prop shows': [
        { name: 'showAtTime', animator: one({}, { iterations: 2, iterationDirection: 'alternate' }), props: { showAtTime: 100 }, play: s => { s.after(30); s.set({ showAtTime: 300 }); s.after(30); } },
        { name: 'showAtProgress in the pass back', animator: one({}, { iterations: 2, iterationDirection: 'alternate' }), props: { showAtProgress: 1.25 }, play: s => { s.after(30); s.set({ showAtProgress: 0.5 }); s.after(30); } },
        { name: 'showAsStatic', animator: one({}, {}, { actions: [autoplay] }), props: { showAsStatic: true }, play: s => { s.after(100); s.press(start); s.after(100); } },
        { name: 'showAtTime taken away', animator: one({}, {}, { actions: [autoplay] }), props: { showAtTime: 100 }, play: s => { s.after(30); s.set({ showAtTime: undefined }); s.after(100); } },
        { name: 'showAtTime in strict mode', animator: one(), props: { showAtTime: 100 }, strict: true, play: s => s.after(100) },
    ],
    'at rest': [
        { name: 'before a start', animator: one(), play: s => s.after(10) },
        { name: 'before a start, whenIdle firstFrame', animator: one({ whenIdle: 'firstFrame' }), play: s => s.after(10) },
        { name: 'in the delay', animator: one({ delay: 200 }), play: s => { s.press(start); s.after(100); } },
        { name: 'in the delay, whenIdle firstFrame', animator: one({ delay: 200, whenIdle: 'firstFrame' }), play: s => { s.press(start); s.after(100); } },
        { name: 'after a stop', animator: one(), play: s => { s.press(start); s.wait(100); s.press(stop); s.after(50); } },
        { name: 'after a finish that jumps to the start', animator: one({}, { whenFinished: 'jumpToStart' }), play: s => { s.press(start); s.after(450); } },
        { name: 'a reversed timeline, whenIdle firstFrame', animator: one({ whenIdle: 'firstFrame' }, { iterationDirection: 'reverse' }), play: s => { s.after(10); s.press(start); s.after(100); } },
    ],
    'rendered again': [
        { name: 'after a pause', animator: one(), play: s => { s.press(start); s.wait(100); s.press(pause); s.renderAgain(); s.after(50); s.press(resume); s.after(100); } },
        { name: 'the page\'s speed over the file\'s', animator: one({}, { playbackSpeed: 2 }), play: s => { s.press(p => { p.timeline.setSpeed(1); p.timeline.start(); }); s.wait(100); s.renderAgain(); s.after(100); } },
        { name: 'on the way back, the file\'s speed 2', animator: one(back, { playbackSpeed: 2, outTime: 800 }), play: s => { s.press(start); s.wait(300); s.press(stop); s.wait(100); s.renderAgain(); s.after(100); s.after(300); } },
        { name: 'finished, then taps', animator: one({}, {}, { actions: [on('click', 'flow.start'), on('click', 'flow.stop')] }), play: s => { s.tap(); s.after(450); s.renderAgain(); s.tap(); s.after(100); s.tap(); s.after(100); } },
        { name: 'between the taps', animator: one({}, {}, { actions: playPause }), play: s => { s.tap(); s.renderAgain(); s.after(100); s.tap(); s.renderAgain(); s.after(100); s.tap(); s.after(100); } },
        { name: 'a tap pauses what the page started', animator: one({}, {}, { actions: playPause }), play: s => { s.press(start); s.wait(100); s.renderAgain(); s.tap(); s.after(100); s.press(resume); s.after(100); } },
        { name: 'other timelineOptions on the way back', animator: one(back, { outTime: 800 }), play: s => { s.press(start); s.wait(400); s.press(stop); s.wait(100); s.set({ timelineOptions: { iterations: 2 } }); s.after(50); s.press(start); s.after(100); } },
        { name: 'other timelineOptions while it plays', animator: one(), props: { timelineOptions: { iterations: 2 } }, play: s => { s.press(start); s.wait(100); s.set({ timelineOptions: { iterations: 3 } }); s.after(100); } },
    ],
    'a variable changes': [
        { name: 'while it plays', animator: one({}, {}, variableN(1)), play: s => { s.press(start); s.wait(100); s.press(setN(2)); s.after(100); } },
        { name: 'while it is paused', animator: one({}, {}, variableN(1)), play: s => { s.press(start); s.wait(100); s.press(pause); s.press(setN(2)); s.after(100); s.press(resume); s.after(100); } },
        { name: 'when it is finished', animator: one({}, {}, variableN(1)), play: s => { s.press(start); s.wait(450); s.press(setN(2)); s.after(100); } },
        { name: 'on the way back', animator: one(back, { outTime: 800 }, variableN(1)), play: s => { s.press(start); s.wait(600); s.press(stop); s.wait(100); s.press(setN(2)); s.after(100); s.after(500); s.press(start); s.after(100); } },
        { name: 'and moves a timeline (currentTime)', animator: animatorOf({ timelines: [timeline({ currentTime: '=n * 100' })], ...variableN(1) }), play: s => { s.after(50); s.press(setN(3)); s.after(50); s.press(start); s.after(50); } },
        { name: 'and moves a timeline, smoothed', animator: animatorOf({ timelines: [timeline({ currentTime: '=n * 100', smoothing: 200 })], ...variableN(1) }), play: s => { s.wait(20); s.press(setN(3)); s.after(100); s.after(1500); } },
        { name: 'a delay that is a formula', animator: one({ delay: '=100 + 100' }), play: s => { s.press(start); s.after(100); s.after(200); } },
    ],
    'the actions of the file': [
        { name: 'variable.set on a tap', animator: one({}, {}, { ...variableN(1), actions: [{ name: 'variable.set', with: { variable: 'n', value: 5 }, triggers: [{ event: 'click' }] }] }), play: s => { s.tap(); s.after(50); } },
        { name: 'a tap while a condition holds', animator: one({}, {}, { ...variableN(0), actions: [on('click', 'flow.start', { when: { condition: '=n >= 1' } })] }), play: s => { s.tap(); s.after(100); s.press(setN(1)); s.tap(); s.after(100); } },
        { name: 'no trigger: when its condition turns true', animator: one({}, {}, { ...variableN(0), actions: [{ name: 'flow.start', with: { flow: 'flow' }, when: { condition: '=n >= 1' } }] }), play: s => { s.after(50); s.press(setN(1)); s.after(100); } },
        { name: 'pointerDown and pointerUp', animator: one({}, {}, { actions: [on('pointerDown', 'flow.start'), on('pointerUp', 'flow.stop')] }), play: s => { s.tap(); s.after(100); } },
        { name: 'a stop on a tap with its own manner', animator: one({}, { outTime: 800 }, { actions: [on('load', 'flow.start'), on('click', 'flow.stop', { with: { flow: 'flow', whenStopped: 'animateToStart' } })] }), play: s => { s.wait(300); s.tap(); s.after(100); } },
        { name: 'as a step starts', animator: two({}, { actions: [on('flowStep.started', 'flow.pause', { when: { flowStep: { flow: 'flow', step: 'B' } } })] }), play: s => { s.press(start); s.wait(100); s.press(next); s.after(100); } },
        { name: 'the actions prop in their place', animator: one({}, {}, { actions: [autoplay] }), props: { actions: [] }, play: s => s.after(100) },
        { name: 'disableActions', animator: one({}, {}, { actions: [autoplay] }), props: { disableActions: true }, play: s => s.after(100) },
        { name: 'load, in strict mode', animator: one({}, {}, { actions: [autoplay] }), strict: true, play: s => s.after(100) },
        { name: 'a key, which a phone does not have', animator: one({}, {}, { actions: [on('keyDown', 'flow.start')] }), warnsOnPhone: [PxDiagnosticCode.rnNotPossible], play: s => s.after(50) },
        { name: 'a hover, which a phone does not have', animator: one({}, {}, { actions: [on('hoverIn', 'flow.start'), on('hoverOut', 'flow.stop')] }), warnsOnPhone: [PxDiagnosticCode.rnNotPossible], play: s => s.after(50) },
        { name: 'a tap on one element, which a phone does not hear', animator: one({}, {}, { actions: [{ ...autoplay, triggers: [{ event: 'click', element: '#nope' }] }] }), warnsOnPhone: [PxDiagnosticCode.rnNotPossible], play: s => s.wait(50) },
    ],
    'the steps of a flow': [
        { name: 'at B: a stop, a start', animator: two(), play: s => { s.press(start); s.wait(100); s.press(next); s.after(100); s.press(stop); s.after(50); s.press(start); s.after(100); } },
        { name: 'to the end of B, a start', animator: two({}, { actions: [on('flowStep.finished', 'flow.next', { when: atStepA })] }), play: s => { s.press(start); s.after(850); s.press(start); s.after(100); } },
        { name: 'the way on waits for a condition', animator: two({}, { ...variableN(0), actions: [on('flowStep.finished', 'flow.next', { when: { ...atStepA, condition: '=n >= 1' } })] }), play: s => { s.press(start); s.after(450); s.press(setN(1)); s.after(100); } },
        { name: 'a tap that counts at A only', animator: two({}, { actions: [on('click', 'flow.goTo', { with: { flow: 'flow', step: 'B' }, when: atStepA })] }), play: s => { s.press(start); s.wait(100); s.tap(); s.after(100); s.tap(); s.after(100); } },
        { name: 'round and round', animator: two(), play: s => {
            s.press(p => p.flow.previous()); s.after(50); s.press(p => p.flow.nextOrEntry()); s.after(50); s.press(p => p.flow.nextOrEntry()); s.after(50); s.press(p => p.flow.previousOrLast()); s.after(50);
        } },
        { name: 'a step that is not there', animator: two(), play: s => { s.press(start); s.wait(100); s.press(p => p.flow.goTo('Nope')); s.after(100); } },
        { name: 'paused, then on to B', animator: two(), play: s => { s.press(start); s.wait(100); s.press(pause); s.press(next); s.after(100); } },
        { name: 'to B before any start, a stop', animator: two(), play: s => { s.press(next); s.after(100); s.press(stop); s.after(50); } },
        { name: 'steps on two segments of one timeline', animator: animatorOf({
            timelines: [timeline({ name: 'a', outTime: 1200, segments: [{ name: 'x', inTime: 0, outTime: 400 }, { name: 'y', inTime: 400, outTime: 1200 }] })],
            flows: [flow({ steps: [{ name: 'A', timeline: 'a', segment: 'x' }, { name: 'B', timeline: 'a', segment: 'y' }] })], actions: [on('flowStep.finished', 'flow.next', { when: atStepA })],
        }), play: s => { s.press(start); s.after(300); s.after(300); s.after(700); } },
        { name: 'at B a stop that plays back, a start', animator: two(back), play: s => { s.press(start); s.wait(100); s.press(next); s.wait(200); s.press(stop); s.after(100); s.after(200); s.press(start); s.after(100); } },
        { name: 'a speed of the page goes along', animator: two(), play: s => { s.press(p => { p.timeline.setSpeed(2); p.timeline.start(); }); s.wait(50); s.press(next); s.after(100); } },
        { name: 'taps start and stop it at B', animator: two({}, { actions: [on('click', 'flow.start'), on('click', 'flow.stop')] }), play: s => { s.press(next); s.wait(100); s.tap(); s.after(50); s.tap(); s.after(100); } },
        { name: 'a flow of one step goes to it', animator: one(), play: s => { s.press(start); s.wait(200); s.press(p => p.flow.goTo('A')); s.after(100); } },
        { name: 'a change that waits for the end of the pass', animator: two({}, { actions: [on('click', 'flow.next', { with: { flow: 'flow', transition: { duration: 0, starts: 'whenPreviousStepEnds' } } })] }), play: s => { s.press(start); s.wait(100); s.tap(); s.after(150); s.after(250); } },
        { name: 'B begins where A is', animator: two({}, { actions: [on('click', 'flow.next', { with: { flow: 'flow', transition: { duration: 0, nextStepStartsAt: 'previousStepProgress' } } })] }, { outTime: 800 }), play: s => { s.press(start); s.wait(200); s.tap(); s.after(100); } },
        { name: 'flowSteps holds B', animator: two({}, { actions: [autoplay] }), props: { flowSteps: [{ flow: 'flow', step: 'B' }] }, play: s => s.after(100) },
        { name: 'flowSteps holds A, then B, then lets go', animator: two({}, { actions: [on('click', 'flow.next')] }), props: { flowSteps: [{ flow: 'flow', step: 'A' }] }, play: s => {
            s.after(50); s.tap(); s.after(50); s.set({ flowSteps: [{ flow: 'flow', step: 'B' }] }); s.after(100); s.set({ flowSteps: undefined }); s.after(50);
        } },
    ],
    'what runs': [
        { name: 'the flow prop names the second flow', animator: twoFlows(), props: { flow: 'other' }, play: s => s.after(500) },
        { name: 'the flow prop changes while it plays', animator: twoFlows(), props: { flow: 'flow' }, play: s => { s.after(100); s.set({ flow: 'other' }); s.after(200); } },
        { name: 'the timelines prop', animator: twoFlows(), props: { timelines: ['b'] }, play: s => s.after(500) },
    ],
    'in and out of view': [
        { name: 'out and in', animator: one(gated, long, { actions: [autoplay] }), lateMs: 200, play: s => { s.after(300); s.visible(0); s.after(400); s.visible(1); s.after(400); } },
        { name: 'out as it mounts', animator: one(gated, long, { actions: [autoplay] }), visible: 0, lateMs: 200, play: s => { s.after(300); s.visible(1); s.after(400); } },
        { name: 'a little of it stays', animator: one(gated, long, { actions: [autoplay] }), visible: 0.6, lateMs: 200, play: s => { s.after(300); s.visible(0.3); s.after(400); s.visible(0); s.after(400); } },
        { name: 'too little of it as it mounts', animator: one(gated, long, { actions: [autoplay] }), visible: 0.3, play: s => s.after(300) },
        { name: 'inViewDebounce', animator: one({ whenOutOfView: 'pause' }, long, { actions: [autoplay] }), visible: 0, lateMs: 200, play: s => { s.wait(200); s.visible(1); s.after(100); s.after(450); } },
        { name: 'whenOutOfView stop', animator: one({ whenOutOfView: 'stop', inViewDebounce: 0 }, long, { actions: [autoplay] }), lateMs: 200, play: s => { s.after(300); s.visible(0); s.after(400); s.visible(1); s.after(400); } },
        { name: 'started by the page out of view', animator: one(gated, long), visible: 0, play: s => { s.wait(250); s.press(start); s.after(400); } },
        { name: 'started by the page, out and in', animator: one(gated, long), lateMs: 200, play: s => { s.wait(250); s.press(start); s.wait(250); s.visible(0); s.after(400); s.visible(1); s.after(400); } },
        { name: 'at a longer step B, out and in', animator: two(gated, { actions: [autoplay] }, { outTime: 1200 }), lateMs: 200, play: s => { s.wait(250); s.press(next); s.after(450); s.visible(0); s.after(400); s.visible(1); s.after(400); } },
        { name: 'the page hidden, the app in the background', animator: one(gated, long, { actions: [autoplay] }), play: s => { s.after(300); s.background(true); s.after(400); s.background(false); s.after(400); } },
    ],
    'stops and reads': [
        { name: 'jumpToEnd', animator: one({ whenStopped: 'jumpToEnd' }), play: s => { s.press(start); s.wait(100); s.press(stop); s.after(50); } },
        { name: 'animateToEndAndBack', animator: one({ whenStopped: 'animateToEndAndBack' }), play: s => { s.press(start); s.wait(100); s.press(stop); s.after(200); s.after(200); s.after(200); s.after(250); } },
        { name: 'endless, plays back in the second pass', animator: one(back, { iterations: 'infinite' }), play: s => { s.press(start); s.wait(600); s.press(stop); s.after(100); s.after(200); s.after(400); } },
        { name: 'endless there and back, on to the end of the pass', animator: one({ whenStopped: 'animateToEnd' }, { iterations: 'infinite', iterationDirection: 'alternate' }), play: s => { s.press(start); s.wait(600); s.press(stop); s.after(100); s.after(200); } },
        { name: 'progress in the pass back', animator: one({}, { iterations: 2, iterationDirection: 'alternate' }), play: s => { s.press(start); s.after(500); s.press(p => p.timeline.setCurrentProgress(1.5)); s.after(100); } },
        { name: 'setDurationAtSpeed', animator: one(), play: s => { s.press(p => { p.timeline.setDurationAtSpeed(200); p.timeline.start(); }); s.after(100); } },
        { name: 'iterations that end inside a pass', animator: one({}, { iterations: 1.5 }), play: s => { s.press(start); s.after(500); s.after(400); } },
        { name: 'every button once', animator: one(), play: s => { s.press(start); s.wait(50); s.press(pause); s.press(resume); s.wait(50); s.press(stop); s.press(start); s.after(450); } },
    ],
};

// ── the two components ───────────────────────────────────────────────────────────────────────

/** What is seen at one look. */
interface Seen {
    readonly state: string;
    readonly timeMs: number;
    readonly frame: number | string;
    readonly progress: number;
    readonly speed: number;
    readonly durationMs: number | null;
    readonly step: string | undefined;
    readonly n: unknown;
    /** The callbacks told since the last look, each once. */
    readonly told: ReadonlyArray<string>;
    readonly warned: ReadonlyArray<PxDiagnosticCode>;
}

type Component = (props: { animator: Animator; props: Props; playerRef: RefObject<PxAnimationPlayerHandle | null>; tell(name: string): void; warn(code: PxDiagnosticCode): void }) => ReactElement;

const callbacksOf = (tell: (name: string) => void, warn: (code: PxDiagnosticCode) => void) => ({
    onReady: () => tell('ready'), onPlaybackStart: () => tell('start'), onPlaybackStop: () => tell('stop'), onPlaybackPause: () => tell('pause'), onPlaybackResume: () => tell('resume'),
    onPlaybackFinish: () => tell('finish'), onDestroy: () => tell('destroy'), onFlowStepChange: (step: string, previous: string) => tell(previous + ' → ' + step),
    onWarning: (d: { code: PxDiagnosticCode }) => warn(d.code), onError: (d: { code: PxDiagnosticCode }) => warn(d.code),
});
const ReactNative: Component = ({ animator, props, playerRef, tell, warn }) => createElement(RnPlayer, { ...callbacksOf(tell, warn), document: documentOf(animator), playerRef, ...props } as RnProps);
const Web: Component = ({ animator, props, playerRef, tell, warn }) => createElement(WebPlayer, { ...callbacksOf(tell, warn), document: documentOf(animator), playerRef, ...props } as WebProps);

const innermost = (e: Element): Element => e.firstElementChild ? innermost(e.firstElementChild) : e;

/** The page's own measuring, as the browser would tell it. */
const observers = new Set<(share: number) => void>();
class IntersectionObserverStandIn {
    private readonly tell: (share: number) => void;
    constructor(callback: (entries: Array<{ isIntersecting: boolean; intersectionRatio: number }>) => void) {
        this.tell = share => callback([{ isIntersecting: share > 0, intersectionRatio: share }]);
    }
    observe(): void { observers.add(this.tell); this.tell(share); }
    disconnect(): void { observers.delete(this.tell); }
}
let share = 1;

/** React applies a change when an `act` ends: time passes in steps, so a change comes when it does in an app. */
const SLICE_MS = 10;

function playSituation(situation: Situation, component: Component): Array<Seen> {
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    const playerRef = createRef<PxAnimationPlayerHandle>();
    const seen: Array<Seen> = [];
    let told = new Set<string>();
    let warned = new Set<PxDiagnosticCode>();
    let props: Props = situation.props ?? {};
    const isPhone = component === ReactNative;
    const setShare = (next: number): void => { share = next; setVisible(next); act(() => { for (const tell of [...observers]) tell(next); }); };
    const render = (): void => act(() => {
        const element = createElement(component, { animator: situation.animator, props, playerRef, tell: name => { told.add(name); }, warn: code => { warned.add(code); } });
        root.render(situation.strict ? createElement(StrictMode, null, element) : element);
    });
    const stage: Stage = {
        press: action => act(() => { if (playerRef.current) action(playerRef.current); }),
        set: changed => { props = { ...props, ...changed }; render(); },
        renderAgain: render,
        tap: () => { for (const type of ['pointerdown', 'pointerup', 'click']) act(() => { innermost(container).dispatchEvent(new MouseEvent(type, { bubbles: true })); }); },
        wait: ms => { for (let left = ms; left > 0; left -= SLICE_MS) act(() => { vi.advanceTimersByTime(Math.min(SLICE_MS, left)); }); },
        visible: setShare,
        background: isInBackground => {
            AppState.currentState = isInBackground ? 'background' : 'active';
            vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(isInBackground ? 'hidden' : 'visible');
            act(() => { for (const listener of [...AppState.listeners]) listener(); document.dispatchEvent(new Event('visibilitychange')); });
        },
        look: () => {
            const player = playerRef.current;
            if (!player) throw new Error('no player');
            const { timeline: t } = player;
            const opacity = Number(isPhone ? shown().opacity : container.querySelector('rect')?.getAttribute('opacity'));
            seen.push({
                state: t.getState(), timeMs: t.getTotalTime() ?? 0, frame: frameOf(opacity), progress: t.getCurrentProgress() ?? 0, speed: t.getSpeed(), durationMs: t.getDuration(),
                step: player.flow.get(), n: player.variables.get('n'), told: [...told].sort(), warned: [...warned].sort(),
            });
            told = new Set();
            warned = new Set();
        },
        after: ms => { stage.wait(ms); stage.look(); },
    };
    try {
        setShare(situation.visible ?? 1);
        render();
        situation.play(stage);
        stage.look();
    } finally {
        act(() => root.unmount());
        container.remove();
    }
    return seen;
}

/** The web player draws once a frame, and goes on to a next step a frame or two later. */
const TWO_FRAMES = 35;

function expectSame(phone: Seen, web: Seen, lateMs: number, look: string): void {
    const where = look + '\nphone ' + JSON.stringify(phone) + '\nweb   ' + JSON.stringify(web);
    for (const key of ['state', 'speed', 'durationMs', 'step', 'n'] as const) expect(phone[key], key + ', ' + where).toEqual(web[key]);
    expect(phone.told, 'told, ' + where).toEqual(web.told);
    const allowed = TWO_FRAMES + lateMs;
    expect(Math.abs(phone.timeMs - web.timeMs), 'time, ' + where).toBeLessThanOrEqual(allowed);
    expect(Math.abs(phone.progress - web.progress), 'progress, ' + where).toBeLessThanOrEqual(allowed / DUR);
    if (typeof phone.frame === 'number' && typeof web.frame === 'number') expect(Math.abs(phone.frame - web.frame), 'frame, ' + where).toBeLessThanOrEqual(allowed);
    else expect(phone.frame, 'frame, ' + where).toEqual(web.frame);
}

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('IntersectionObserver', IntersectionObserverStandIn);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'] });
    AppState.currentState = 'active';
    reset();
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    observers.clear();
});

for (const group of Object.keys(SITUATIONS)) {
    describe(group, () => {
        it.each(SITUATIONS[group])('$name', situation => {
            const web = playSituation(situation, Web);
            const phone = playSituation(situation, ReactNative);
            expect(phone.length).toBe(web.length);
            phone.forEach((seen, i) => expectSame(seen, web[i], situation.lateMs ?? 0, 'look ' + (i + 1)));
            // what is said: the same, and on a phone what it cannot do
            const warnedOf = (looks: Array<Seen>): Array<PxDiagnosticCode> => [...new Set(looks.flatMap(l => l.warned))].sort();
            if (situation.warnsOnPhone) expect(warnedOf(phone)).toEqual(expect.arrayContaining([...situation.warnsOnPhone]));
            else expect(warnedOf(phone)).toEqual(warnedOf(web));
        });
    });
}

it('at rest the elements are given their drawn values, not a frame\'s', () => {
    playSituation({ name: '', animator: one(), play: s => { s.after(10); expect(derivedValues[0].value).toBe(DRAWN_FRAME); } }, ReactNative);
});
