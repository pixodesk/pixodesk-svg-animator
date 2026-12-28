// @px-area control
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// How a phone's screen measures what the visibility gate needs — the rule itself is core's, one for every platform.
//
//   - there is no IntersectionObserver: the view is measured against the window every `MEASURE_EVERY_MS`
//   - an app in the BACKGROUND reads 0, as a hidden tab does on the web

import type { PxVisibilityMeter } from '@pixodesk/svg-animator-core/internal';
import { AppState, Dimensions, type View } from 'react-native';

/** A native measure is cheap; a graphic scrolled into view starts within this time (and the file's `inViewDebounce`). */
const MEASURE_EVERY_MS = 200;

/** Visible share of a view, 0 – 1: of its height — of the window's for a view taller than it — and 0 when it is off to a side
 *  (the pages of a horizontal list). As the web's `effectiveRatio`. @internal */
export function visibleShare(x: number, y: number, width: number, height: number, window: { readonly width: number; readonly height: number }): number {
    if (x + width <= 0 || x >= window.width) return 0;
    const visible = Math.min(y + height, window.height) - Math.max(y, 0);
    return Math.max(visible, 0) / Math.min(height, window.height);
}

/** The meter over the component's own view. @internal */
export function screenVisibilityMeter(view: () => View | null): PxVisibilityMeter {
    return measured => {
        let isStopped = false;
        let last: number | undefined;
        /** A change only, as an IntersectionObserver tells it. */
        const tell = (share: number): void => {
            if (share === last) return;
            last = share;
            measured(share);
        };
        const measure = (): void => {
            if (AppState.currentState === 'background') { tell(0); return; }
            view()?.measureInWindow((x, y, width, height) => {
                // not laid out yet: nothing to say
                if (isStopped || !height) return;
                tell(visibleShare(x, y, width, height, Dimensions.get('window')));
            });
        };
        measure();
        const timer = setInterval(measure, MEASURE_EVERY_MS);
        const appState = AppState.addEventListener('change', measure);
        return () => {
            isStopped = true;
            clearInterval(timer);
            appState.remove();
        };
    };
}
