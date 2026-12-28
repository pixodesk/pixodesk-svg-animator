/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// react-native for a test: what `SvgAnimator.tsx` takes from it. Nothing is laid out: a view of 100 px says it
// stands where the test puts it on the screen of 800.

import { createElement, useImperativeHandle, type ReactElement, type ReactNode, type Ref } from 'react';

export const Platform = { OS: 'ios' };
const SCREEN_HEIGHT = 800;

/** The app — a test puts it in the background. */
export const AppState = {
    currentState: 'active',
    listeners: new Set<() => void>(),
    addEventListener(_event: string, listener: () => void): { remove(): void } {
        AppState.listeners.add(listener);
        return { remove: () => { AppState.listeners.delete(listener); } };
    },
};
export const Dimensions = { get: (): { width: number; height: number } => ({ width: 400, height: SCREEN_HEIGHT }) };
const place = { y: 0 };
/** The share of every view that is on the screen, 0 – 1. */
export const setVisible = (share: number): void => { place.y = SCREEN_HEIGHT - 100 * share; };

type Measured = (x: number, y: number, width: number, height: number) => void;
export function View({ children, ref }: { children?: ReactNode; ref?: Ref<{ measureInWindow(tell: Measured): void }> }): ReactElement {
    useImperativeHandle(ref, () => ({ measureInWindow: tell => tell(0, place.y, 100, 100) }));
    return createElement('div', null, children);
}
/** A touch is the pointer's press and release, and a click, on what it holds. */
export const Pressable = ({ children, onPress, onPressIn, onPressOut }: { children?: ReactNode; onPress?: () => void; onPressIn?: () => void; onPressOut?: () => void }): ReactElement =>
    createElement('div', { onClick: onPress, onPointerDown: onPressIn, onPointerUp: onPressOut }, children);
