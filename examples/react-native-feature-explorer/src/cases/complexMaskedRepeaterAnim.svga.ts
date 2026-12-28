/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

import type { SvgaCaseJson } from '../caseTypes';

export const complexMaskedRepeaterAnim: SvgaCaseJson = {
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
            "fill": "#3380e6",
            "height": 36,
            "stroke": "none",
            "transform": "translate(44,100)",
            "width": 18,
            "effects": {
                "repeater": {
                    "copies": 6,
                    "translate": [
                        22,
                        0
                    ]
                },
                "maskedBy": {
                    "maskType": "alpha",
                    "sourceElement": "_px_38bqgqr7"
                }
            },
            "meta": {
                "label": "rep-target"
            }
        },
        {
            "type": "ellipse",
            "id": "_px_38bqgqr7",
            "fill": "#ffffff",
            "rx": 65,
            "ry": 30,
            "stroke": "none",
            "animate": {
                "transform": {
                    "keyframes": [
                        {
                            "time": 0,
                            "value": {
                                "translate": [
                                    0,
                                    0
                                ]
                            }
                        },
                        {
                            "time": 1000,
                            "value": {
                                "translate": [
                                    40,
                                    0
                                ]
                            }
                        }
                    ]
                }
            },
            "meta": {
                "label": "mask-row"
            }
        }
    ]
};
