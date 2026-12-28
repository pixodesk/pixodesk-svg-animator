/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

import type { SvgaCaseJson } from '../caseTypes';

export const effectCloneContentRef: SvgaCaseJson = {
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
            "type": "use",
            "href": "#_px_38brsug8",
            "transform": "translate(150,100)",
            "effects": {
                "clone": {
                    "omit": "translate",
                    "sourceElement": "_px_38bqgqon"
                }
            },
            "meta": {
                "label": "use-content"
            }
        },
        {
            "type": "ellipse",
            "id": "_px_38bqgqon",
            "fill": "#4d80e6",
            "rx": 22,
            "ry": 16,
            "stroke": "none",
            "transform": "translate(50,100)",
            "meta": {
                "label": "source"
            }
        }
    ]
};
