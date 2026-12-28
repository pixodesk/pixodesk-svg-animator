/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// A step's moments (1.50): `flowStep.started` and `flowStep.finished` — every action may name them; the repair keeps them.

import { describe, expect, it } from 'vitest';
import type { PxDocument } from './PxAnimatorTypes';
import { PX_ACTION_NAMES, PX_STEP_EVENTS, PxStepEvent, isPageEvent, isStepEvent, flatActionsOf } from './PxAnimatorConstants';
import { prepareDocument } from '../pipeline/PxPrepareDocument';
import { PxDocStage } from './PxDocStage';
import { untyped } from '../effects/effectTestKit';

describe('a step\'s moments (1.50)', () => {
    it('two events, neither a page event', () => {
        expect(PX_STEP_EVENTS).toEqual(['flowStep.started', 'flowStep.finished']);
        expect(PX_STEP_EVENTS.every(isStepEvent)).toBe(true);
        expect(PX_STEP_EVENTS.some(isPageEvent)).toBe(false);
        expect(isStepEvent('click')).toBe(false);
    });

    it('every action keeps a trigger on a step\'s start and on its end', () => {
        for (const event of [PxStepEvent.started, PxStepEvent.finished]) {
            const actions = PX_ACTION_NAMES.map(name => ({ name, triggers: [{ event }], when: { flowStep: { flow: 'f', step: 'a' } } }));
            const doc = untyped<PxDocument>({ type: 'svg', viewBox: '0 0 10 10',
                animator: { timelines: [{ outTime: 1000 }], flows: [{ name: 'f', streams: [{ name: 'Stream1', steps: [{ name: 'a' }] }] }], actions } });
            const checked = prepareDocument(doc, { stage: PxDocStage.checked, onProblems: () => {} });
            const kept = (checked.animator?.actions ?? []).map(e => (e.triggers ?? []).map(t => t.event).join());
            expect(kept).toEqual(PX_ACTION_NAMES.map(() => event));
            expect(flatActionsOf(checked.animator?.actions).length).toBe(PX_ACTION_NAMES.length);
        }
    });
});
