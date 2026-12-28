/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

import type { SvgaCaseJson } from '../caseTypes';

export const effectMaskedByLuminance: SvgaCaseJson = {
    "type": "svg",
    "fill": "none",
    "viewBox": "0 0 200 200",
    "animator": {
        "timelines": [
            {
                "outTime": 1000,
                "iterationDirection": "normal"
            }
        ],
        "flows": [
            {
                "name": "Flow1",
                "streams": [
                    {
                        "name": "Stream1",
                        "whenOutOfView": "continue",
                        "steps": [
                            {
                                "name": "Timeline1"
                            }
                        ]
                    }
                ]
            }
        ],
        "actions": [
            {
                "name": "flow.start",
                "triggers": [
                    {
                        "event": "load"
                    }
                ]
            }
        ]
    },
    "children": [
        {
            "type": "rect",
            "fill": "#33b366",
            "height": 90,
            "stroke": "none",
            "transform": "translate(100,100)",
            "width": 100,
            "effects": {
                "maskedBy": {
                    "maskType": "luminance",
                    "sourceElement": "_px_38bqgqqc"
                }
            },
            "meta": {
                "label": "lum-target"
            }
        },
        {
            "type": "ellipse",
            "id": "_px_38bqgqqc",
            "rx": 50,
            "ry": 50,
            "stroke": "none",
            "transform": "translate(100,100)",
            "effects": {
                "fillGradient": {
                    "type": "radial",
                    "stops": [
                        {
                            "offset": 0,
                            "color": "#ffffff"
                        },
                        {
                            "offset": 1,
                            "color": "#000000"
                        }
                    ],
                    "gradientUnits": "userSpaceOnUse",
                    "spreadMethod": "pad",
                    "center": [
                        0,
                        0
                    ],
                    "radius": 50,
                    "focal": [
                        0,
                        0
                    ]
                }
            },
            "meta": {
                "label": "mask-luminance"
            }
        }
    ]
};
