/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// react-native-svg for a test: the elements the scenes draw. What the last `Rect` shows — its own props, the animated ones over
// them — is read by `shown()`.

import { createElement, type ReactElement, type ReactNode } from 'react';

const Element = ({ children }: { children?: ReactNode }): ReactElement => createElement('span', null, children);

export const Svg = Element;

interface RectProps { readonly animatedProps?: { read(): Record<string, unknown> }; readonly [prop: string]: unknown }
let last: RectProps = {};
export const shown = (): Record<string, unknown> => ({ ...last, ...last.animatedProps?.read() });
export function Rect(props: RectProps): ReactElement {
    last = props;
    return createElement('span');
}
