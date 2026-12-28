/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// react-native-svg for a test: the elements the scenes draw — the picture is read off the playhead, not off these.

import { createElement, type ReactElement, type ReactNode } from 'react';

const Element = ({ children }: { children?: ReactNode }): ReactElement => createElement('span', null, children);

export const Svg = Element;
export const Rect = Element;
