/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

import type { SvgaCaseJson } from '../caseTypes';

export const elemFilterColorMatrix: SvgaCaseJson = {
    "type": "svg",
    "fill": "none",
    "viewBox": "0 0 200 200",
    "animator": {
        "timelines": [
            {
                "outTime": 1000,
                "iterationDirection": "normal",
                "whenOutOfView": "continue"
            }
        ],
        "actions": [
            {
                "name": "timeline.start",
                "triggers": [
                    {
                        "event": "load"
                    }
                ]
            }
        ]
    }
};
