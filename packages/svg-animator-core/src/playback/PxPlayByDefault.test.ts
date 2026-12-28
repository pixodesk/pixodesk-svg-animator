/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// What the file plays when the page says nothing (1.54) — ONE flow: the one `playByDefault` names, else the first with a step
// (`playedFlowOf`); with no flow written, the first timeline (`lonePlayedTimelineOf`).

import { describe, expect, it } from 'vitest';
import type { PxAnimatorConfig, PxDocument } from '../format/PxAnimatorTypes';
import { PX_DEFAULT_TIMELINE, lonePlayedTimelineOf, playedFlowOf } from '../format/PxAnimatorConstants';
import { planUnits } from './PxUnits';

/** Two flows (one with no steps), two named timelines. */
function animator(extra: Partial<PxAnimatorConfig> = {}): PxAnimatorConfig {
    return {
        timelines: [{ name: 'moon', outTime: 1000 }, { name: 'sun', outTime: 500 }],
        flows: [{ name: 'empty' }, { name: 'day', streams: [{ name: 'Stream1', steps: [{ name: 'rise', timeline: 'sun' }] }] }],
        ...extra,
    };
}
const doc = (a: PxAnimatorConfig): PxDocument => ({ type: 'svg', viewBox: '0 0 10 10', animator: a, children: [] });
const playing = (a: PxAnimatorConfig): Array<string> => (planUnits(doc(a))?.units ?? []).map(u => u.flow ?? 'timeline ' + (u.steps[0]?.id ?? ''));

describe('playByDefault — the flow the file plays (1.54; a story, a flow or a timeline from 1.47)', () => {
    it('the choice is obeyed — a chosen flow with no steps plays nothing', () => {
        const night = { name: 'night', streams: [{ name: 'Stream1', steps: [{ name: 'set', timeline: 'moon' }] }] };
        const two = animator({ flows: [{ name: 'day', streams: [{ name: 'Stream1', steps: [{ name: 'rise', timeline: 'sun' }] }] }, night, { name: 'empty' }] });
        // `day` stands first — it would be taken: the choice is what decides
        expect(playedFlowOf({ ...two, playByDefault: 'night' })).toBe('night');
        expect(playing({ ...two, playByDefault: 'night' })).toEqual(['night']);
        expect(playing({ ...two, playByDefault: 'empty' })).toEqual([]);
    });

    it('not written, or naming no flow of the file: the first flow with a step — with no flow written, the first timeline', () => {
        expect(playedFlowOf(animator())).toBe('day');
        expect(playing(animator())).toEqual(['day']);
        expect(playedFlowOf(animator({ playByDefault: 'gone' }))).toBe('day');
        // a flow is written, no step in it: nothing plays — a timeline no step plays does not
        expect(playing(animator({ flows: [{ name: 'empty' }] }))).toEqual([]);
        expect(playing(animator({ flows: [] }))).toEqual(['timeline moon']);
        // the timeline with no name, and a file that writes no timelines: one clock timeline
        expect(lonePlayedTimelineOf({ timelines: [{ outTime: 100 }] })).toBe(PX_DEFAULT_TIMELINE);
        expect(lonePlayedTimelineOf({})).toBe(PX_DEFAULT_TIMELINE);
    });

    // 1.54: `playByDefault` is a flow's name — a story and a timeline are no choice any more; an unknown name is the case above
    it.skip('a choice that names nothing the file has reads as not written', () => {});

    it('the page\'s request replaces the choice — a flow by name, or timelines', () => {
        const a = animator();
        expect((planUnits(doc(a), { flow: 'day' })?.units ?? []).map(u => u.steps[0]?.step.name)).toEqual(['rise']);
        expect((planUnits(doc(a), { timelines: ['moon', 'sun'] })?.units ?? []).map(u => u.steps[0]?.id)).toEqual(['moon', 'sun']);
    });
});

describe('a timeline its currentTime moves (1.53)', () => {
    const docOf = (timelines: Array<Record<string, unknown>>, flows?: Array<Record<string, unknown>>): PxDocument => {
        const json: unknown = JSON.parse(JSON.stringify({ type: 'svg', viewBox: '0 0 10 10', animator: { timelines, ...(flows ? { flows } : {}) }, children: [] }));
        return json as PxDocument;
    };

    it('plays by default only when no clock timeline is there — and always runs, in its own unit with no clock', () => {
        const animator = { timelines: [{ name: 'bar', currentTime: 400 }, { name: 'spin' }] };
        expect(lonePlayedTimelineOf(animator)).toBe('spin');
        const plan = planUnits(docOf(animator.timelines));
        expect(plan?.units.map(u => [plan.timelines[u.steps[0].timeline].name, u.driven])).toEqual([['spin', false], ['bar', true]]);
    });

    it('alone: it still goes through a unit (never the one-timeline path, whose triggers would start it)', () => {
        const plan = planUnits(docOf([{ currentTime: 400 }]));
        expect(plan?.units).toHaveLength(1);
        expect(plan?.units[0].driven).toBe(true);
        expect(plan?.units[0].steps).toHaveLength(1);
    });

    it('its stream\'s one step (1.54): played in a unit of its own; beside other steps it is not read — the stream plays those', () => {
        const step = (name: string, timeline: string) => ({ name, timeline });
        const timelines = [{ name: 'bar', currentTime: 400 }, { name: 'spin' }];
        const mixed = planUnits(docOf(timelines, [{ name: 'F', streams: [{ name: 'one', steps: [step('a', 'bar'), step('b', 'spin')] }] }]));
        expect(mixed?.units.map(u => [u.stream, u.driven, u.steps.map(s => s.step.name)])).toEqual([['one', false, ['b']]]);
        const own = planUnits(docOf(timelines, [{ name: 'F', streams: [{ name: 'one', steps: [step('b', 'spin')] }, { name: 'two', steps: [step('a', 'bar')] }] }]));
        expect(own?.units.map(u => [u.stream, u.driven])).toEqual([['one', false], ['two', true]]);
    });

    it('a flow written and no step on it: it does not run (1.54) — with no flow written it always does', () => {
        const timelines = [{ name: 'bar', currentTime: 400 }, { name: 'spin' }];
        expect(planUnits(docOf(timelines, [{ name: 'F', streams: [{ name: 'one', steps: [{ name: 'b', timeline: 'spin' }] }] }]))?.units.length).toBe(1);
        expect(planUnits(docOf(timelines))?.units.length).toBe(2);
    });
});
