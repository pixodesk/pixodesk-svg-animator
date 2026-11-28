// @px-area engine
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// SHOW IN ON THE WEB (1.31) — `effects.showIn`, core's rule (`PxShowIn.ts`) on the rendered picture: an element is hidden
// by the shared hider (`PxHideWeb.ts` — the same way as `showOneOf`), at once. Applied when the player binds and on every
// change of step.

import type { PxDocument } from '@pixodesk/svg-animator-core';
import { isShownIn, showInTargetsOf, type PxShowNow } from '@pixodesk/svg-animator-core/engine';
import { getSelector } from './PxAnimatorFrameLoop';
import { PxHideReason, type PxHider } from './PxHideWeb';

/** The `showIn` elements of one player. */
export interface PxShowInWeb {
    /** Shows and hides them for the steps current now. */
    update(): void;
}

/** The `show` elements of `doc` (the document the picture was rendered from), applied now — undefined when it has none.
 *  `now`: what holds now — the steps whose parts play, the material they play (core `showNowOf`). */
export function createShowInWeb(doc: PxDocument, root: () => Element | null, now: () => PxShowNow, hider: PxHider): PxShowInWeb | undefined {
    const targets = showInTargetsOf(doc);
    if (!targets.length) return undefined;
    const update = (): void => {
        const r = root();
        if (!r) return;
        const holds = now();
        for (const target of targets) {
            const shown = isShownIn(target, holds);
            r.querySelectorAll(getSelector(target.id)).forEach(el => hider.set(el, PxHideReason.showIn, !shown));
        }
    };
    update();
    return { update };
}
