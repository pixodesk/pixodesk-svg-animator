/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

// What the file plays when the page says nothing (1.47) — ONE thing, `playByDefault`: a story, a flow or a timeline; not
// written, the first story with something in it, the first flow with steps, the first timeline (`playByDefaultOf`).

import { describe, expect, it } from 'vitest';
import type { PxAnimatorConfig, PxDocument } from '../format/PxAnimatorTypes';
import { PX_DEFAULT_TIMELINE, playByDefaultOf } from '../format/PxAnimatorConstants';
import { planUnits } from './PxUnits';

/** Two flows (one with no steps), a story, two named timelines. */
function animator(extra: Partial<PxAnimatorConfig> = {}): PxAnimatorConfig {
    return {
        timelines: [{ name: 'moon', outTime: 1000 }, { name: 'sun', outTime: 500 }],
        flows: [{ name: 'empty' }, { name: 'day', steps: [{ name: 'rise', timeline: 'sun' }] }],
        ...extra,
    };
}
const doc = (a: PxAnimatorConfig): PxDocument => ({ type: 'svg', viewBox: '0 0 10 10', animator: a, children: [] });
const playing = (a: PxAnimatorConfig): Array<string> => (planUnits(doc(a))?.units ?? []).map(u => u.flow ?? 'timeline ' + (u.steps[0]?.id ?? ''));

describe('playByDefault — the one thing the file plays (1.47)', () => {
    it('the choice is obeyed — a story, a flow, a timeline; a chosen flow with no steps plays nothing', () => {
        // `night` stands first — the fall-back would take it: the choice is what decides
        const story = animator({ playByDefault: { story: 'all' }, stories: [{ name: 'night', timelines: ['sun'] }, { name: 'all', flows: ['day'], timelines: ['moon'] }] });
        expect(playByDefaultOf(story)).toEqual({ story: 'all' });
        expect(playing(story)).toEqual(['day', 'timeline moon']);
        expect(playing(animator({ playByDefault: { timeline: 'moon' } }))).toEqual(['timeline moon']);
        expect(playing(animator({ playByDefault: { flow: 'day' } }))).toEqual(['day']);
        expect(playing(animator({ playByDefault: { flow: 'empty' } }))).toEqual([]);
    });

    it('not written: the first story with something in it — else the first flow with steps — else the first timeline', () => {
        const stories = animator({ stories: [{ name: 'hollow', flows: ['empty'] }, { name: 'night', timelines: ['moon'] }] });
        expect(playByDefaultOf(stories)).toEqual({ story: 'night' });
        expect(playByDefaultOf(animator())).toEqual({ flow: 'day' });
        expect(playByDefaultOf(animator({ flows: [{ name: 'empty' }] }))).toEqual({ timeline: 'moon' });
        // the timeline with no name, and a file that writes no timelines: one clock timeline
        expect(playByDefaultOf({ timelines: [{ outTime: 100 }] })).toEqual({ timeline: PX_DEFAULT_TIMELINE });
        expect(playByDefaultOf({})).toEqual({ timeline: PX_DEFAULT_TIMELINE });
    });

    it('a choice that names nothing the file has reads as not written', () => {
        expect(playByDefaultOf(animator({ playByDefault: { story: 'gone' } }))).toEqual({ flow: 'day' });
        expect(playByDefaultOf(animator({ playByDefault: { timeline: 'mars' } }))).toEqual({ flow: 'day' });
    });

    it('the page\'s request replaces the choice — a story by name, or lists', () => {
        const a = animator({ playByDefault: { flow: 'day' }, stories: [{ name: 'night', timelines: ['moon', 'sun'] }] });
        expect((planUnits(doc(a), { story: 'night' })?.units ?? []).map(u => u.steps[0]?.id)).toEqual(['moon', 'sun']);
        expect((planUnits(doc(a), { timelines: ['sun'] })?.units ?? []).map(u => u.steps[0]?.id)).toEqual(['sun']);
    });
});

describe('a timeline its currentTime moves (1.53)', () => {
    const docOf = (timelines: Array<Record<string, unknown>>, flows?: Array<Record<string, unknown>>): PxDocument => {
        const json: unknown = JSON.parse(JSON.stringify({ type: 'svg', viewBox: '0 0 10 10', animator: { timelines, ...(flows ? { flows } : {}) }, children: [] }));
        return json as PxDocument;
    };

    it('plays by default only when no clock timeline is there — and always runs, in its own unit with no clock', () => {
        const animator = { timelines: [{ name: 'bar', currentTime: 400 }, { name: 'spin' }] };
        expect(playByDefaultOf(animator)).toEqual({ timeline: 'spin' });
        const plan = planUnits(docOf(animator.timelines));
        expect(plan?.units.map(u => [plan.timelines[u.steps[0].timeline].name, u.driven])).toEqual([['spin', false], ['bar', true]]);
    });

    it('alone: it still goes through a unit (never the one-timeline path, whose triggers would start it)', () => {
        const plan = planUnits(docOf([{ currentTime: 400 }]));
        expect(plan?.units).toHaveLength(1);
        expect(plan?.units[0].driven).toBe(true);
        expect(plan?.units[0].steps).toHaveLength(1);
    });

    it('a flow\'s step on it is not read — the flow plays its other steps', () => {
        const plan = planUnits(docOf([{ name: 'bar', currentTime: 400 }, { name: 'spin' }],
            [{ name: 'F', steps: [{ name: 'a', timeline: 'bar' }, { name: 'b', timeline: 'spin' }] }]));
        const flow = plan?.units.find(u => u.flow === 'F');
        expect(flow?.steps.map(s => s.step.name)).toEqual(['b']);
    });
});
