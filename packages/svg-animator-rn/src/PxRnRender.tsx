// @px-area render
/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

import { PX_DEFAULT_TIMELINE, type PxDefinitions, type PxNode } from '@pixodesk/svg-animator-core';
import { isShownIn, shownOptionOf, toDomProps, type PxShowNow } from '@pixodesk/svg-animator-core/engine';
import { flowStepKeysOf, materialKey } from '@pixodesk/svg-animator-core/internal';
import { sanitizeAttributeValue, PX_DISALLOWED_SVG_TAGS_LOWER, PX_TEXT_CONTENT_ATTR } from '@pixodesk/svg-animator-core/internal';
import { createElement, type ReactElement, type ReactNode } from 'react';
import { RN_SVG_COMPONENTS, type RnSvgComponent, type RnSvgProps } from './PxRnTypeMap';
import { toRnPropName, toRnPropValue } from './PxRnPropNames';

/** @internal */
export interface RenderRnNodeOptions {
    /** Collects non-fatal issues (unsupported tags, dropped attrs). */
    warnings?: Array<string>;
    /** The flow steps current now — an element whose `effects.show` (1.33) names none of them is not drawn. Absent:
     *  every element is drawn. */
    currentFlowSteps?: PxShowNow;
    /** Ids hidden by a `showOneChild` group above (1.33) — drawn with opacity 0 and no pointer events (1.42: not drawn until
     *  then — a change of the index unmounted and mounted views). */
    hiddenIds?: ReadonlySet<string>;
    /** `definitions` from the document, used to resolve named `style` presets. */
    defs?: PxDefinitions;
    /**
     * Wraps the created element for animated nodes: receives the resolved
     * component + static props and returns the element to mount (the animator
     * substitutes an Animated component wired to its tracks). Return undefined
     * to keep the plain static element.
     *
     * `key` is handed over SEPARATELY and is deliberately absent from `props`:
     * React 19 warns when a props object containing `key` is spread into JSX,
     * and implementations of this hook do exactly that.
     */
    decorate?: (
        node: PxNode,
        Component: RnSvgComponent,
        props: RnSvgProps,
        children: ReactNode,
        key: string | number | undefined
    ) => ReactElement | undefined;
}

/**
 * Converts core-normalized wire props into react-native-svg props: RN prop
 * naming, sanitization (same security rules as the web renderer), numeric
 * coercion where possible.
 * @internal
 */
export function toRnProps(props: Record<string, unknown>, warnings?: Array<string>, tag?: string): RnSvgProps {
    const normalized = toDomProps(props);
    const out: RnSvgProps = {};
    for (const key of Object.keys(normalized)) {
        const sanitized = sanitizeAttributeValue(key, normalized[key]);
        if (sanitized === undefined) continue;
        const rnKey = toRnPropName(key);
        if (!rnKey) continue;
        out[rnKey] = toRnPropValue(rnKey, String(sanitized), tag);
    }
    return out;
}

// @px-importance important
/**
 * Renders a (materialized) PxNode tree to react-native-svg elements.
 * Mirrors the web `renderNode` contract: unsupported/dangerous tags are
 * skipped with a warning, never a crash.
 * @internal
 */
export function renderRnNode(node: PxNode, opts: RenderRnNodeOptions = {}, key?: string | number): ReactElement | null {
    if (!node) return null;

    const { type, children, style, animate, meta, effects, ...props } = node;
    const tag = String(type || 'g');
    // `show` (1.33): not drawn while none of its steps is current — the web's `display: none` (`showOneChild` hides by opacity, below)
    if (effects?.show && opts.currentFlowSteps && !isShownIn({ flowSteps: flowStepKeysOf(effects.show.when.flowSteps),
        // a pointer that leaves its timeline out: the timeline with no name (1.36)
        materials: (effects.show.when.timelineSegments ?? []).map(r => materialKey(r.timeline ?? PX_DEFAULT_TIMELINE, r.segment)) }, opts.currentFlowSteps)) return null;
    // a `showOneChild` group's hidden child (1.42): drawn, transparent and not hit — switching it is a prop change, no mount
    const oneOfHidden = typeof node.id === 'string' && !!opts.hiddenIds?.has(node.id);
    const oneOf = effects?.showOneChild;
    if (oneOf?.options) {
        // a keyframed position (1.42) is the children's own opacity animation by now; 1 is the last option (1.44)
        const position = oneOf.when?.position;
        const shown = shownOptionOf(typeof position === 'number' ? position : undefined, oneOf.options.length);
        const hidden = new Set(opts.hiddenIds ?? []);
        oneOf.options.forEach((o, i) => { if (i !== shown) hidden.add(o.element.startsWith('#') ? o.element.slice(1) : o.element); });
        opts = { ...opts, hiddenIds: hidden };
    }

    // ESCAPE KEY (S2): elements whose SVG `type` ATTRIBUTE collides with the reserved
    // `type` node-tag key carry it under `domType` — `feColorMatrix` (matrix/saturate/…),
    // `feTurbulence` (fractalNoise/turbulence), `feFunc*` (identity/table/…).
    // Restore it as a real prop, mirroring the web renderer.
    const domType: string | undefined = props.domType;
    if (domType !== undefined) delete props.domType;

    if (PX_DISALLOWED_SVG_TAGS_LOWER.has(tag.toLowerCase())) {
        opts.warnings?.push('tag blocked (dangerous): ' + tag);
        return null;
    }

    const Component = RN_SVG_COMPONENTS[tag];
    if (!Component) {
        opts.warnings?.push('tag not supported in react-native-svg mapping: ' + tag);
        return null;
    }

    // NB: `key` is never written into this object — see `decorate` above.
    const rnProps = toRnProps(props, opts.warnings, tag);
    if (domType !== undefined) rnProps.type = domType;
    if (oneOfHidden) {
        rnProps.opacity = 0;
        rnProps.pointerEvents = 'none';
    }

    // `node.style` — an inline record of declarations. react-native-svg has no CSS, so
    // they are applied as ordinary props (the same names, e.g. `fill`, `strokeWidth`).
    // Explicit attributes on the node win over the style block.
    const resolved = style;
    if (resolved) {
        for (const [k, v] of Object.entries(resolved)) {
            const rnKey = toRnPropName(k);
            if (!rnKey || rnKey in rnProps) continue;
            const sanitized = sanitizeAttributeValue(rnKey, String(v));
            if (sanitized === undefined) continue;
            rnProps[rnKey] = toRnPropValue(rnKey, String(sanitized), tag);
        }
    }

    // Text content: wire nodes carry it in `textContent` — the one key.
    const textContent: string | undefined = props[PX_TEXT_CONTENT_ATTR];

    let childElements: ReactNode = undefined;
    if (Array.isArray(children) && children.length > 0) {
        childElements = children
            .map((ch: PxNode, i: number) => {
                // One malformed child should cost that child, not the whole tree.
                try {
                    return renderRnNode(ch, opts, i);
                } catch (e) {
                    opts.warnings?.push('child failed to render: ' + (e instanceof Error ? e.message : String(e)));
                    return null;
                }
            })
            .filter(Boolean);
    } else if (textContent !== undefined) {
        childElements = String(textContent);
    }

    const decorated = opts.decorate?.(node, Component, rnProps, childElements, key);
    if (decorated !== undefined) return decorated;

    // `createElement` takes `key` in its config object — that path does NOT
    // trigger React's JSX-spread warning.
    return createElement(
        Component,
        key !== undefined ? { ...rnProps, key } : rnProps,
        childElements
    );
}
