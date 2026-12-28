// @px-area control
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// How a PAGE measures what the visibility gate needs — the rule itself is core's (`PxVisibilityGate.ts`), one for every platform.
//
//   - an `IntersectionObserver` on the root element; none (jsdom, SSR, an old engine): no meter, the gate stays open
//   - a hidden TAB reads 0: `IntersectionObserver` never fires for one, so `visibilitychange` tells the last share again

import type { PxResolvedGate } from '@pixodesk/svg-animator-core/engine';
import { createVisibilityGate as createGate, type PxGateHost, type PxVisibilityGate, type PxVisibilityMeter } from '@pixodesk/svg-animator-core/internal';

export type { PxGateHost, PxVisibilityGate };

/** Granular steps, so the callback fires often enough to notice the threshold being crossed.
 *  Registering only the raw threshold would mean no callback at all for some geometries. */
const THRESHOLD_STEPS: Array<number> = Array.from({ length: 21 }, (_, i) => i / 20);

/**
 * Visible share of the graphic, normalized for a target TALLER than the viewport.
 *
 * `intersectionRatio` is measured against the TARGET's own size, so a target twice the height of
 * the viewport can never exceed 0.5 and a 0.5 threshold would be unsatisfiable — the animation
 * would never play at all. Dividing by what could possibly be visible removes that cap.
 */
function effectiveRatio(entry: IntersectionObserverEntry): number {
    const target = entry.boundingClientRect;
    const visible = entry.intersectionRect;
    // Simplified entries (tests, older engines) may omit the rects — fall back to the browser's
    // own ratio rather than inventing one.
    if (!target?.height || !visible) return entry.intersectionRatio;
    // Use the SMALLER of `rootBounds` and the live viewport. `rootBounds` can be null (implicit
    // root in some embeddings) and can also report a box LARGER than the actual viewport, which
    // would reinstate the very cap this normalization exists to remove. `intersectionRect` is
    // already clipped to the real viewport, so the denominator must be too.
    const live = typeof window !== 'undefined' && window.innerHeight ? window.innerHeight : Infinity;
    const declared = entry.rootBounds?.height ?? Infinity;
    const viewport = Math.min(live, declared);
    const denom = Math.min(target.height, Number.isFinite(viewport) ? viewport : target.height);
    return denom > 0 ? visible.height / denom : entry.intersectionRatio;
}

/** The page's meter over `root` — none when nothing can measure. @internal */
export function pageVisibilityMeter(root: Element): PxVisibilityMeter | undefined {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    return measured => {
        /** The most recent measurement, kept so `visibilitychange` can tell it again without one. */
        let lastRatio = 0;
        const hasDocument = typeof document !== 'undefined';
        const tell = (): void => measured(hasDocument && document.visibilityState === 'hidden' ? 0 : lastRatio);

        const observer = new IntersectionObserver(entries => {
            const last = entries[entries.length - 1];
            if (!last) return;
            lastRatio = last.isIntersecting ? effectiveRatio(last) : 0;
            tell();
        }, { threshold: THRESHOLD_STEPS });
        observer.observe(root);
        if (hasDocument) document.addEventListener('visibilitychange', tell);

        return () => {
            observer.disconnect();
            if (hasDocument) document.removeEventListener('visibilitychange', tell);
        };
    };
}

/** The gate of a picture on the page — core's rule over the page's measuring of `root`. @internal */
export function createVisibilityGate(root: Element, gate: PxResolvedGate, host: PxGateHost): PxVisibilityGate {
    return createGate(gate, host, pageVisibilityMeter(root));
}
