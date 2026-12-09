// @px-area engine
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// HIDING ON THE WEB — `showIn` (1.31) hides an element by its own inline `display: none`; `showOneOf` (1.32) by opacity 0 and no
// pointer events (1.42 — the same as its keyframed index, which animates the children's opacity: a sprite's frames stay in the
// layout and in any engine's hands). No wrapper. One hider per player — it remembers why each element is hidden.

/** Why an element is hidden. */
export enum PxHideReason {
    showIn = 'showIn',
    showOneOf = 'showOneOf',
}

/** What hides the element for `showIn`: its own inline style. */
const HIDDEN = 'none';
/** What hides a `showOneOf` child (1.42). */
const TRANSPARENT = '0';

/** One player's hider. */
export interface PxHider {
    /** Hides `el` for `reason` (or stops hiding it for that reason). */
    set(el: Element, reason: PxHideReason, hidden: boolean): void;
}

export function createHider(): PxHider {
    const reasons = new Map<Element, Set<PxHideReason>>();
    return {
        set: (el, reason, hidden) => {
            if (!(el instanceof HTMLElement || el instanceof SVGElement)) return;
            const mine = reasons.get(el) ?? new Set<PxHideReason>();
            if (hidden) mine.add(reason); else mine.delete(reason);
            if (mine.size) reasons.set(el, mine); else reasons.delete(el);
            el.style.display = mine.has(PxHideReason.showIn) ? HIDDEN : '';
            const oneOf = mine.has(PxHideReason.showOneOf);
            el.style.opacity = oneOf ? TRANSPARENT : '';
            el.style.pointerEvents = oneOf ? HIDDEN : '';
        },
    };
}
