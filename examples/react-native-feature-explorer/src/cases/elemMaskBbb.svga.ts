/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

import type { SvgaCaseJson } from '../caseTypes';

export const elemMaskBbb: SvgaCaseJson = {
    "type": "svg",
    "fill": "none",
    "viewBox": "0 0 200 200",
    "animator": {
        "definitions": {
            "fonts": {
                "Roboto-Regular": {
                    "fontFamily": "Roboto-Regular",
                    "ascent": 927.734375,
                    "unitsPerEm": 1000,
                    "glyphs": {
                        "A": {
                            "width": 652.34375,
                            "pathData": "M542.97 0L475.10-185.55L177.25-185.55L110.35 0L13.67 0L285.16-710.94L367.19-710.94L639.16 0L542.97 0ZM326.17-595.21L205.57-262.70L447.27-262.70L326.17-595.21Z"
                        },
                        "p": {
                            "width": 561.03515625,
                            "pathData": "M514.65-266.60L514.65-258.30Q514.65-137.70 459.47-63.96Q404.30 9.77 310.06 9.77L310.06 9.77Q213.87 9.77 158.69-51.27L158.69-51.27L158.69 203.13L68.36 203.13L68.36-528.32L150.88-528.32L155.27-469.73Q210.45-538.09 308.59-538.09L308.59-538.09Q403.81-538.09 459.23-466.31Q514.65-394.53 514.65-266.60L514.65-266.60ZM424.32-268.55L424.32-268.55Q424.32-357.91 386.23-409.67Q348.14-461.43 281.74-461.43L281.74-461.43Q199.71-461.43 158.69-388.67L158.69-388.67L158.69-136.23Q199.22-63.96 282.71-63.96L282.71-63.96Q347.66-63.96 385.99-115.48Q424.32-166.99 424.32-268.55Z"
                        },
                        "l": {
                            "width": 242.67578125,
                            "pathData": "M166.50-750L166.50 0L76.17 0L76.17-750L166.50-750Z"
                        },
                        "e": {
                            "width": 529.78515625,
                            "pathData": "M287.60 9.77L287.60 9.77Q180.18 9.77 112.79-60.79Q45.41-131.35 45.41-249.51L45.41-249.51L45.41-266.11Q45.41-344.73 75.44-406.49Q105.47-468.26 159.42-503.17Q213.38-538.09 276.37-538.09L276.37-538.09Q379.39-538.09 436.52-470.21Q493.65-402.34 493.65-275.88L493.65-275.88L493.65-238.28L135.74-238.28Q137.70-160.16 181.40-112.06Q225.10-63.96 292.48-63.96L292.48-63.96Q340.33-63.96 373.54-83.50Q406.74-103.03 431.64-135.25L431.64-135.25L486.82-92.29Q420.41 9.77 287.60 9.77ZM276.37-463.87L276.37-463.87Q221.68-463.87 184.57-424.07Q147.46-384.28 138.67-312.50L138.67-312.50L403.32-312.50L403.32-319.34Q399.41-388.18 366.21-426.03Q333.01-463.87 276.37-463.87Z"
                        }
                    },
                    "fontStyle": ""
                }
            }
        },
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
            "type": "defs",
            "children": [
                {
                    "type": "mask",
                    "id": "_px_38o5lpmc",
                    "maskType": "alpha",
                    "children": [
                        {
                            "type": "text",
                            "transform": "translate(-17.438,10.205)",
                            "xml:space": "preserve",
                            "style": {
                                "white-space": "pre"
                            },
                            "meta": {
                                "appliedEffects": {
                                    "text": {
                                        "fontSource": "browser"
                                    }
                                }
                            },
                            "children": [
                                {
                                    "type": "tspan",
                                    "fill": "#3366b3",
                                    "fontFamily": "Courier",
                                    "fontSize": "47px",
                                    "textContent": "Apple",
                                    "xml:space": "preserve",
                                    "style": {
                                        "white-space": "pre"
                                    },
                                    "children": [
                                        {
                                            "type": "tspan",
                                            "fill": "#3366b3",
                                            "fontFamily": "Courier",
                                            "fontSize": "47px",
                                            "textContent": "Apple",
                                            "xml:space": "preserve",
                                            "style": {
                                                "white-space": "pre"
                                            }
                                        }
                                    ]
                                }
                            ]
                        }
                    ]
                }
            ]
        },
        {
            "type": "ellipse",
            "fill": "#ff0000",
            "mask": "url(#_px_38o5lpmc)",
            "rx": 43.0891,
            "ry": 39.4397,
            "stroke": "none",
            "transform": "translate(88.5912,83.2166)"
        }
    ]
};
