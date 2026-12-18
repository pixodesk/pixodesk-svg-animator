/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// Pure-JSON in/out tests for the TRANSFORMATION effect (`transformationEffect.ts`).
// One `<g>` wrapper per part; nesting outer→inner is
//   translate → +origin → rotate → scale → -origin → skew → element.
// Static parts emit `transform: { value: { <part>: v } }`; animated parts emit
// `animate.transform.keyframes`. Origin is emitted as +origin/-origin *translate*
// wrappers sandwiching rotate+scale. Bare-array `scale` is in EDITOR units
// (150 = 150%) and converts to 1.0-units (1.5); skew is static-only.

import { describe, expect, it } from 'vitest';
import { PxValueKind } from '../../format/PxAnimatorConstants';
import { PxTransformValueWrapperSchema, type PxCompiledAnimation, type PxNode, type PxTransformByEffect, type PxTransformParts } from '../../format/PxAnimatorTypes';
import { collectByType, compiledEntry, entryOf, materialize, materializeEngine, noEffectsRemain, normalizeGeneratedIds, PxTimelineEngine, transformKfTimes } from '../effectTestKit';
import { PX_TRANSFORM_PART_MARK, PX_VARIABLE_NODE_MARK } from '../../variables/PxVariableBindings';

const rect = (): PxNode => ({ type: 'rect', id: 'r', width: 100, height: 50 });
const wrap = (transformBy: PxTransformByEffect): PxNode =>
    ({ type: 'svg', children: [{ ...rect(), effects: { transformBy } }] });

/** Static `{value:{part:…}}` records carried by `<g>` wrappers. */
const staticParts = (out: PxNode): Array<PxTransformParts> =>
    collectByType(out, 'g').map(g => PxTransformValueWrapperSchema.castOrNull(g.transform)?.value).filter(parts => parts !== undefined);
/** String transforms (skew). */
const stringTransforms = (out: PxNode): Array<string> =>
    collectByType(out, 'g').map(g => g.transform).filter(t => typeof t === 'string');
/** The first animated `<g>`'s compiled `transform` entry (full pipeline) — throws unless it is the transform kind. */
const compiledTransform = (out: PxNode): Extract<PxCompiledAnimation, { kind: typeof PxValueKind.transform }> => {
    const entry = compiledEntry(collectByType(out, 'g').find(g => entryOf(g, 'transform')), 'transform');
    if (entry.kind !== PxValueKind.transform) throw new Error('no transform-kind `transform` entry');
    return entry;
};


describe('transformationEffect — wrappers, static & animated parts', () => {

    it('case 1 — static translate → single <g transform:{value:{translate}}>', () => {
        const out = materialize(wrap({ translate: [40, 20] }));
        expect(normalizeGeneratedIds(out)).toMatchInlineSnapshot(`
          "{
            "type": "svg",
            "children": [
              {
                "id": "r",
                "transform": {
                  "value": {
                    "translate": [
                      40,
                      20
                    ]
                  }
                },
                "type": "g",
                "children": [
                  {
                    "height": 50,
                    "type": "rect",
                    "width": 100
                  }
                ]
              }
            ]
          }"
        `);
        expect(staticParts(out)).toContainEqual({ translate: [40, 20] });
        expect(collectByType(out, 'rect')).toHaveLength(1);
        expect(noEffectsRemain(out)).toBe(true);
    });

    it('case 2 — static scale is a FACTOR on the wire (1.5 = 150%), passed through as-is', () => {
        const out = materialize(wrap({ scale: [1.5, 1.5] }));
        expect(normalizeGeneratedIds(out)).toMatchInlineSnapshot(`
          "{
            "type": "svg",
            "children": [
              {
                "id": "r",
                "transform": {
                  "value": {
                    "scale": [
                      1.5,
                      1.5
                    ]
                  }
                },
                "type": "g",
                "children": [
                  {
                    "height": 50,
                    "type": "rect",
                    "width": 100
                  }
                ]
              }
            ]
          }"
        `);
        expect(staticParts(out)).toContainEqual({ scale: [1.5, 1.5] }); // NOT [150,150]
        expect(noEffectsRemain(out)).toBe(true);
    });

    // Skew is a SCALAR (skewX degrees) since the parts-record slot landed — the old
    // PxVec2 `skewX()skewY()` string form never matched what the editor writes and is gone
    // (see skew-support.plan.md; user-approved order/semantics unification).
    it('case 3 — static skew → standard parts-record wrapper (scalar skewX)', () => {
        const out = materialize(wrap({ skew: 10 }));
        expect(normalizeGeneratedIds(out)).toMatchInlineSnapshot(`
          "{
            "type": "svg",
            "children": [
              {
                "id": "r",
                "transform": {
                  "value": {
                    "skew": 10
                  }
                },
                "type": "g",
                "children": [
                  {
                    "height": 50,
                    "type": "rect",
                    "width": 100
                  }
                ]
              }
            ]
          }"
        `);
        expect(staticParts(out)).toContainEqual({ skew: 10 });
        expect(noEffectsRemain(out)).toBe(true);
    });

    it('case 4 — static rotate + origin → +origin / rotate / -origin sandwich', () => {
        const out = materialize(wrap({ rotate: 45, origin: [50, 25] }));
        expect(normalizeGeneratedIds(out)).toMatchInlineSnapshot(`
          "{
            "type": "svg",
            "children": [
              {
                "id": "r",
                "transform": {
                  "value": {
                    "translate": [
                      50,
                      25
                    ]
                  }
                },
                "type": "g",
                "children": [
                  {
                    "transform": {
                      "value": {
                        "rotate": 45
                      }
                    },
                    "type": "g",
                    "children": [
                      {
                        "transform": {
                          "value": {
                            "translate": [
                              -50,
                              -25
                            ]
                          }
                        },
                        "type": "g",
                        "children": [
                          {
                            "height": 50,
                            "type": "rect",
                            "width": 100
                          }
                        ]
                      }
                    ]
                  }
                ]
              }
            ]
          }"
        `);
        // origin emitted as plain translate wrappers: +[50,25] outside, -[50,25] inside
        expect(staticParts(out)).toContainEqual({ translate: [50, 25] });
        expect(staticParts(out)).toContainEqual({ translate: [-50, -25] });
        expect(staticParts(out)).toContainEqual({ rotate: 45 });
        expect(noEffectsRemain(out)).toBe(true);
    });

    it('case 5 — animated translate → wrapper carries animate.transform.keyframes', () => {
        const out = materialize(wrap({
            translate: { keyframes: [{ time: 0, value: [0, 0] }, { time: 1000, value: [100, 0] }] },
        }));
        expect(normalizeGeneratedIds(out)).toMatchInlineSnapshot(`
          "{
            "type": "svg",
            "children": [
              {
                "animate": "{\\"transform\\":{\\"keyframes\\":[{\\"value\\":{\\"translate\\":[0,0]},\\"time\\":0},{\\"value\\":{\\"translate\\":[100,0]},\\"time\\":1000}]}}",
                "id": "r",
                "type": "g",
                "children": [
                  {
                    "height": 50,
                    "type": "rect",
                    "width": 100
                  }
                ]
              }
            ]
          }"
        `);
        expect(transformKfTimes(out)).toEqual([[0, 1000]]);
        expect(noEffectsRemain(out)).toBe(true);
    });

    it('case 6 — animated rotate + static origin → rotate kfs pivot inside origin sandwich', () => {
        const out = materialize(wrap({
            rotate: { keyframes: [{ time: 0, value: 0 }, { time: 1000, value: 90 }] },
            origin: [50, 25],
        }));
        expect(normalizeGeneratedIds(out)).toMatchInlineSnapshot(`
          "{
            "type": "svg",
            "children": [
              {
                "id": "r",
                "transform": {
                  "value": {
                    "translate": [
                      50,
                      25
                    ]
                  }
                },
                "type": "g",
                "children": [
                  {
                    "animate": "{\\"transform\\":{\\"keyframes\\":[{\\"value\\":{\\"rotate\\":0},\\"time\\":0},{\\"value\\":{\\"rotate\\":90},\\"time\\":1000}]}}",
                    "type": "g",
                    "children": [
                      {
                        "transform": {
                          "value": {
                            "translate": [
                              -50,
                              -25
                            ]
                          }
                        },
                        "type": "g",
                        "children": [
                          {
                            "height": 50,
                            "type": "rect",
                            "width": 100
                          }
                        ]
                      }
                    ]
                  }
                ]
              }
            ]
          }"
        `);
        expect(transformKfTimes(out)).toEqual([[0, 1000]]);              // the rotate wrapper animates
        expect(staticParts(out)).toContainEqual({ translate: [50, 25] }); // origin sandwich is static
        expect(staticParts(out)).toContainEqual({ translate: [-50, -25] });
        expect(noEffectsRemain(out)).toBe(true);
    });

    // ── Engine difference (full pipeline `materializeAllInTree`) ──────────────
    // The effect pass itself is engine-agnostic; the WAAPI-vs-frames difference
    // is the waapi-only MOTION-PATH flatten. An autoOrient translate (curved,
    // with tangent handles) is the transformation case that exercises it.
    const AUTO_ORIENT: PxTransformByEffect = {
        translate: {
            autoOrient: true,
            keyframes: [
                { time: 0, value: [0, 0], tangentOut: [60, 0] },
                { time: 1000, value: [120, 120], tangentIn: [0, -60] },
            ],
        },
    };

    it('case 7 — autoOrient translate, FRAMES engine → parametric kept (tangents/autoOrient survive)', () => {
        const out = materializeEngine(wrap(AUTO_ORIENT), PxTimelineEngine.js);
        expect(normalizeGeneratedIds(out)).toMatchInlineSnapshot(`
          "{
            "type": "svg",
            "children": [
              {
                "animate": "{\\"transform\\":{\\"kind\\":\\"transform\\",\\"keyframes\\":[{\\"time\\":0,\\"value\\":{\\"translate\\":[0,0]},\\"tangentOut\\":[60,0]},{\\"time\\":1000,\\"value\\":{\\"translate\\":[120,120]},\\"tangentIn\\":[0,-60]}],\\"autoOrient\\":true}}",
                "id": "r",
                "transform": "translate(0,0)rotate(0)",
                "type": "g",
                "children": [
                  {
                    "height": 50,
                    "type": "rect",
                    "width": 100
                  }
                ]
              }
            ]
          }"
        `);
        // frames keeps the raw motion-path form — autoOrient flag + only the 2 authored kfs
        const animated = compiledTransform(out);
        expect(animated.autoOrient).toBe(true);
        expect(animated.keyframes).toHaveLength(2);
    });

    it('case 8 — autoOrient translate, WAAPI engine → motion-path FLATTENED (sampled, rotate baked, no autoOrient)', () => {
        const framesOut = materializeEngine(wrap(AUTO_ORIENT), PxTimelineEngine.js);
        const out = materializeEngine(wrap(AUTO_ORIENT), PxTimelineEngine.native);
        expect(normalizeGeneratedIds(out)).toMatchInlineSnapshot(`
          "{
            "type": "svg",
            "children": [
              {
                "animate": "{\\"transform\\":{\\"kind\\":\\"transform\\",\\"keyframes\\":[{\\"time\\":0,\\"value\\":{\\"translate\\":[0,0],\\"rotate\\":0}},{\\"time\\":30.273579205331064,\\"value\\":{\\"translate\\":[5.6231689453125,0.1739501953125],\\"rotate\\":3.524028583874214}},{\\"time\\":60.600241825328006,\\"value\\":{\\"translate\\":[11.2353515625,0.6884765625],\\"rotate\\":6.931356798315828}},{\\"time\\":91.02273763233231,\\"value\\":{\\"translate\\":[16.8255615234375,1.5325927734375],\\"rotate\\":10.220376123953532}},{\\"time\\":121.57390795927078,\\"value\\":{\\"translate\\":[22.3828125,2.6953125],\\"rotate\\":13.392497753751098}},{\\"time\\":152.27739409843252,\\"value\\":{\\"translate\\":[27.8961181640625,4.1656494140625],\\"rotate\\":16.451622636657152}},{\\"time\\":183.14841561022726,\\"value\\":{\\"translate\\":[33.3544921875,5.9326171875],\\"rotate\\":19.403625737855755}},{\\"time\\":214.19458317526022,\\"value\\":{\\"translate\\":[38.7469482421875,7.9852294921875],\\"rotate\\":22.255887893373735}},{\\"time\\":245.41671860049752,\\"value\\":{\\"translate\\":[44.0625,10.3125],\\"rotate\\":25.016893478100023}},{\\"time\\":276.8117273152399,\\"value\\":{\\"translate\\":[49.2901611328125,12.9034423828125],\\"rotate\\":27.69590038078042}},{\\"time\\":308.36682191529303,\\"value\\":{\\"translate\\":[54.4189453125,15.7470703125],\\"rotate\\":30.30268072048809}},{\\"time\\":340.0670585706286,\\"value\\":{\\"translate\\":[59.4378662109375,18.8323974609375],\\"rotate\\":32.847325870977365}},{\\"time\\":371.8937880405679,\\"value\\":{\\"translate\\":[64.3359375,22.1484375],\\"rotate\\":35.34010692155767}},{\\"time\\":435.8376294849879,\\"value\\":{\\"translate\\":[73.7255859375,29.4287109375],\\"rotate\\":40.211533449686414}},{\\"time\\":499.99999999999966,\\"value\\":{\\"translate\\":[82.5,37.5],\\"rotate\\":45}},{\\"time\\":564.1623705150116,\\"value\\":{\\"translate\\":[90.5712890625,46.2744140625],\\"rotate\\":49.78846655031359}},{\\"time\\":628.1062119594317,\\"value\\":{\\"translate\\":[97.8515625,55.6640625],\\"rotate\\":54.65989307844234}},{\\"time\\":659.9329414293709,\\"value\\":{\\"translate\\":[101.1676025390625,60.5621337890625],\\"rotate\\":57.15267412902264}},{\\"time\\":691.6331780847065,\\"value\\":{\\"translate\\":[104.2529296875,65.5810546875],\\"rotate\\":59.697319279511916}},{\\"time\\":723.1882726847598,\\"value\\":{\\"translate\\":[107.0965576171875,70.7098388671875],\\"rotate\\":62.304099619219585}},{\\"time\\":754.5832813995023,\\"value\\":{\\"translate\\":[109.6875,75.9375],\\"rotate\\":64.98310652189998}},{\\"time\\":785.8054168247395,\\"value\\":{\\"translate\\":[112.0147705078125,81.2530517578125],\\"rotate\\":67.74411210662628}},{\\"time\\":816.8515843897725,\\"value\\":{\\"translate\\":[114.0673828125,86.6455078125],\\"rotate\\":70.59637426214424}},{\\"time\\":847.722605901567,\\"value\\":{\\"translate\\":[115.8343505859375,92.1038818359375],\\"rotate\\":73.54837736334285}},{\\"time\\":878.4260920407289,\\"value\\":{\\"translate\\":[117.3046875,97.6171875],\\"rotate\\":76.6075022462489}},{\\"time\\":908.9772623676675,\\"value\\":{\\"translate\\":[118.4674072265625,103.1744384765625],\\"rotate\\":79.77962387604647}},{\\"time\\":939.3997581746719,\\"value\\":{\\"translate\\":[119.3115234375,108.7646484375],\\"rotate\\":83.06864320168418}},{\\"time\\":969.726420794669,\\"value\\":{\\"translate\\":[119.8260498046875,114.3768310546875],\\"rotate\\":86.47597141612579}},{\\"time\\":1000,\\"value\\":{\\"translate\\":[120,120],\\"rotate\\":90}}]}}",
                "id": "r",
                "transform": "translate(0,0)rotate(0)",
                "type": "g",
                "children": [
                  {
                    "height": 50,
                    "type": "rect",
                    "width": 100
                  }
                ]
              }
            ]
          }"
        `);
        const animated = compiledTransform(out);
        // waapi flattens to the SHORT kf form (`kfs` with `t`/`v` aliases): autoOrient
        // consumed, many SAMPLED kfs, each value carries a baked `rotate` (path tangent).
        const kfs = animated.keyframes;
        expect(animated.autoOrient).toBeUndefined();
        expect(kfs.length).toBeGreaterThan(2);
        expect(kfs.some(k => typeof k.value.rotate === 'number')).toBe(true);
        // and the two engines genuinely diverge
        expect(JSON.stringify(out)).not.toEqual(JSON.stringify(framesOut));
    });
});


describe('transformationEffect — id ownership (B4/A1)', () => {

    // An id names the WHOLE transformed unit — the OUTERMOST generated wrapper must
    // own it (same law as repeaterEffect and the editor's heavy render), so a
    // live `<use href>` in the DOM resolves to the full transformed result.
    it('the outermost wrapper takes the element id; the core loses it', () => {
        const out = materialize(wrap({ translate: [30, 30], rotate: 45 }));
        const outermost = out.children?.[0];
        expect(outermost?.type).toBe('g');
        expect(outermost?.id).toBe('r');
        const rects = collectByType(out, 'rect');
        expect(rects).toHaveLength(1);
        expect(rects[0].id).toBeUndefined();
    });

    it('a <use> of a transformed element resolves to the FULL unit (id not on the bare core)', () => {
        const doc: PxNode = {
            type: 'svg',
            children: [
                { ...rect(), effects: { transformBy: { translate: [30, 30], rotate: 45 } } },
                { type: 'use', href: '#r' },
            ],
        };
        const out = materialize(doc);
        // The use stays live and its target id now sits on the wrapper that
        // carries the translate — the browser clones the transformed unit.
        expect(out.children?.[1]).toEqual({ type: 'use', href: '#r' });
        const target = collectByType(out, 'g').find(g => g.id === 'r');
        expect(target).toBeDefined();
        expect(target?.transform).toEqual({ value: { translate: [30, 30] } });
    });

    it('no wrappers generated (empty effect) → the id stays on the element', () => {
        const out = materialize(wrap({}));
        expect(out.children?.[0].type).toBe('rect');
        expect(out.children?.[0].id).toBe('r');
    });
});


// transform-parts-mix S2: a part bound to a variable (the resolver noted it on the node in the web player's live mode) —
// its wrapper gets an id and `meta.pxVariableNode`, so a change is written to it without a rebuild
describe('transformationEffect — a bound part\'s wrapper is marked', () => {
    it('each marked wrapper has its own id and key — the origin\'s two halves too', () => {
        const node: PxNode = { ...rect(), meta: { [PX_TRANSFORM_PART_MARK]: { rotate: '0', origin: '0' } }, effects: { transformBy: {
            translate: { keyframes: [{ time: 0, value: [0, 0] }, { time: 1000, value: [100, 0] }] }, rotate: 30, origin: [5, 5],
        } } };
        const out = materialize({ type: 'svg', children: [node] });
        const marked = collectByType(out, 'g').filter(g => g.meta && typeof g.meta === 'object' && PX_VARIABLE_NODE_MARK in g.meta);
        const keys = marked.map(g => (g.meta as { [k: string]: unknown })[PX_VARIABLE_NODE_MARK]);
        expect(keys.sort()).toEqual(['0|origin+', '0|origin-', '0|rotate']);
        const ids = marked.map(g => g.id);
        expect(new Set(ids).size).toBe(3);
    });

    it('an unmarked node: no ids, no meta on its wrappers', () => {
        const out = materialize(wrap({ rotate: 30, origin: [5, 5] }));
        expect(collectByType(out, 'g').some(g => g.meta !== undefined)).toBe(false);
    });
});

