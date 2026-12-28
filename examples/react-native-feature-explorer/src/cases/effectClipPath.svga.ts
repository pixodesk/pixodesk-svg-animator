/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

import type { SvgaCaseJson } from '../caseTypes';

export const effectClipPath: SvgaCaseJson = {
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
            "fill": "#007fff",
            "rx": 28.9258,
            "ry": 28.9258,
            "stroke": "none",
            "transform": "translate(38.9305,72.8326)",
            "effects": {
                "clipPath": {
                    "pathData": "M43.4051,-2.1987L43.4051,36.4967L-1.3509,36.4967L-1.3509,-2.1987L43.4051,-2.1987z"
                }
            }
        },
        {
            "type": "path",
            "d": "M0,-28.9258C15.9753,-28.9258,28.9258,-15.9753,28.9258,0C28.9258,15.9753,15.9753,28.9258,0,28.9258C-15.9753,28.9258,-28.9258,15.9753,-28.9258,0C-28.9258,-15.9753,-15.9753,-28.9258,0,-28.9258z",
            "fill": "#007fff",
            "stroke": "none",
            "transform": "translate(138.9258,72.8326)",
            "effects": {
                "clipPath": {
                    "pathData": "M43.4051,-2.1987L43.4051,36.4966L-1.3509,36.4966L-1.3509,-2.1987L43.4051,-2.1987z",
                    "animate": {
                        "keyframes": [
                            {
                                "time": 0,
                                "value": {
                                    "pathData": "M43.4051,-2.1987L43.4051,36.4966L-1.3509,36.4966L-1.3509,-2.1987L43.4051,-2.1987z"
                                }
                            },
                            {
                                "time": 1000,
                                "value": {
                                    "pathData": "M43.4051,-2.1987L43.4051,36.4966L-1.3509,36.4966L-48.9258,-42.8326L43.4051,-2.1987z"
                                }
                            }
                        ]
                    }
                }
            }
        }
    ]
};
