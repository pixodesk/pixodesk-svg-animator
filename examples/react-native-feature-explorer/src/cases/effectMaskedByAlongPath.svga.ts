/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

import type { SvgaCaseJson } from '../caseTypes';

export const effectMaskedByAlongPath: SvgaCaseJson = {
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
            "type": "ellipse",
            "id": "_px_38bqgqq9",
            "fill": "#f2c740",
            "rx": 44,
            "ry": 34,
            "stroke": "none",
            "transform": "translate(100,100)",
            "meta": {
                "label": "mask-ellipse"
            }
        },
        {
            "type": "rect",
            "fill": "#3380e6",
            "height": 90,
            "stroke": "none",
            "transform": "translate(-28,0)",
            "width": 110,
            "animate": {
                "transform": {
                    "keyframes": [
                        {
                            "time": 0,
                            "value": {
                                "translate": [
                                    -28,
                                    0
                                ]
                            }
                        },
                        {
                            "time": 500,
                            "value": {
                                "translate": [
                                    0,
                                    30
                                ]
                            },
                            "tangentOut": [
                                23.3383,
                                -0.2364
                            ],
                            "tangentIn": [
                                -23.3383,
                                0.2364
                            ]
                        },
                        {
                            "time": 1000,
                            "value": {
                                "translate": [
                                    28,
                                    0
                                ]
                            }
                        }
                    ]
                }
            },
            "effects": {
                "maskedBy": {
                    "maskType": "alpha",
                    "sourceElement": "_px_38bqgqq9"
                }
            },
            "meta": {
                "label": "masked-target"
            }
        }
    ]
};
