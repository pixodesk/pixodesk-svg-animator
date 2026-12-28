/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// react-native for a test: what `SvgAnimator.tsx` takes from it. Nothing is laid out: a view says it stands on the screen.

import { createElement, useImperativeHandle, type ReactElement, type ReactNode, type Ref } from 'react';

export const Platform = { OS: 'ios' };
export const Dimensions = { get: (): { width: number; height: number } => ({ width: 400, height: 800 }) };
type Measured = (x: number, y: number, width: number, height: number) => void;
export function View({ children, ref }: { children?: ReactNode; ref?: Ref<{ measureInWindow(tell: Measured): void }> }): ReactElement {
    useImperativeHandle(ref, () => ({ measureInWindow: tell => tell(0, 0, 100, 100) }));
    return createElement('div', null, children);
}
/** A tap is a click on what it holds. */
export const Pressable = ({ children, onPress }: { children?: ReactNode; onPress?: () => void }): ReactElement =>
    createElement('div', { onClick: onPress }, children);
