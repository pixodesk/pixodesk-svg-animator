/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

import { describe, expect, it } from 'vitest';
import { visibleShare } from './PxRnVisibility';

describe('how much of a view is on the screen', () => {
    const screen = { width: 400, height: 800 };
    it.each([
        ['all of it', 0, 100, 1],
        ['half of it, at the bottom', 0, 750, 0.5],
        ['a fifth of it, at the top', 0, -80, 0.2],
        ['none, below', 0, 800, 0],
        ['none, above', 0, -100, 0],
        ['none, a page to the right', 400, 100, 0],
        ['none, a page to the left', -100, 100, 0],
    ])('%s', (_what, x, y, share) => expect(visibleShare(x, y, 100, 100, screen)).toBeCloseTo(share, 6));

    it('a view taller than the screen that fills it is all there', () => {
        expect(visibleShare(0, -300, 400, 2000, screen)).toBe(1);
        expect(visibleShare(0, 400, 400, 2000, screen)).toBe(0.5);
    });
});
