/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

import type { SvgaCaseJson } from '../caseTypes';

export const animLoopSegmentCount: SvgaCaseJson = {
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
            "fill": "#3399e6",
            "rx": 28,
            "ry": 28,
            "stroke": "none",
            "transform": "translate(150,100)",
            "animate": {
                "opacity": {
                    "loop": {
                        "segmentCount": 2
                    },
                    "keyframes": [
                        {
                            "time": 0,
                            "value": 1
                        },
                        {
                            "time": 200,
                            "value": 0
                        },
                        {
                            "time": 400,
                            "value": 1
                        },
                        {
                            "time": 600,
                            "value": 0
                        }
                    ]
                }
            }
        },
        {
            "type": "ellipse",
            "fill": "#e66633",
            "rx": 28,
            "ry": 28,
            "stroke": "none",
            "transform": "translate(50,100)",
            "animate": {
                "opacity": {
                    "loop": {
                        "segmentCount": 1
                    },
                    "keyframes": [
                        {
                            "time": 0,
                            "value": 1
                        },
                        {
                            "time": 200,
                            "value": 0
                        },
                        {
                            "time": 400,
                            "value": 1
                        },
                        {
                            "time": 600,
                            "value": 0
                        }
                    ]
                }
            }
        }
    ]
};
