/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

import type { SvgaCaseJson } from '../caseTypes';

export const animLoopCycle: SvgaCaseJson = {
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
            "fill": "#ff6633",
            "rx": 32,
            "ry": 32,
            "stroke": "none",
            "transform": "translate(100,100)",
            "animate": {
                "opacity": {
                    "loop": true,
                    "keyframes": [
                        {
                            "time": 0,
                            "value": 1
                        },
                        {
                            "time": 100,
                            "value": 0
                        },
                        {
                            "time": 200,
                            "value": 1
                        }
                    ]
                }
            }
        }
    ]
};
