import { describe, expect, it } from 'vitest';
import { sampleVenue, TIMES, type Weights } from '../src/venue';
import { compare, findRoute, nearestQuiet, routeSteps } from '../src/route';

const v = sampleVenue();
const ids = v.zones.map((z) => z.id);

describe('routing on the sample venue', () => {
  it('finds a route between every pair of zones', () => {
    const w: Weights = { sound: 2, light: 2, crowd: 2, smell: 2 };
    for (const a of ids) for (const b of ids) {
      if (a === b) continue;
      const r = findRoute(v, a, b, 'midday', w, 'shortest');
      expect(r, `${a}->${b}`).not.toBeNull();
    }
  });

  it('calmest route never carries more load than the shortest, for any slider setting', () => {
    const pairs = [['E', 'L'], ['E', 'Q'], ['R', 'G'], ['V', 'A'], ['T', 'S']];
    let checked = 0;
    for (const t of TIMES)
      for (let s = 0; s <= 4; s++)
        for (let l = 0; l <= 4; l += 2)
          for (let c = 0; c <= 4; c += 2)
            for (let o = 0; o <= 4; o += 4) {
              const w = { sound: s, light: l, crowd: c, smell: o };
              for (const [a, b] of pairs) {
                const short = findRoute(v, a, b, t, w, 'shortest')!;
                const calm = findRoute(v, a, b, t, w, 'calmest')!;
                expect(calm.load).toBeLessThanOrEqual(short.load + 1e-9);
                expect(calm.steps).toBeGreaterThanOrEqual(short.steps);
                checked++;
              }
            }
    expect(checked).toBeGreaterThan(1000);
  });

  it('bends away from the main corridor at midday when sound and crowds matter', () => {
    const w = { sound: 4, light: 1, crowd: 4, smell: 1 };
    const short = findRoute(v, 'E', 'L', 'midday', w, 'shortest')!;
    const calm = findRoute(v, 'E', 'L', 'midday', w, 'calmest')!;
    expect(short.zones).toContain('O');
    expect(calm.zones).toContain('P');
    const cmp = compare(v, short, calm, 'midday', w);
    expect(cmp.same).toBe(false);
    expect(cmp.calmerPct).toBeGreaterThan(20);
    expect(cmp.avoided.map((a) => a.zone.id)).toContain('C');
  });

  it('changes the route with the time of day', () => {
    const w = { sound: 4, light: 2, crowd: 4, smell: 2 };
    const midday = findRoute(v, 'E', 'L', 'midday', w, 'calmest')!;
    const afternoon = findRoute(v, 'E', 'L', 'afternoon', w, 'calmest')!;
    expect(midday.zones).toContain('P');
    expect(afternoon.zones).not.toContain('P');
    expect(afternoon.zones).toContain('O');
  });

  it('uses the shortest route when nothing matters', () => {
    const w = { sound: 0, light: 0, crowd: 0, smell: 0 };
    const short = findRoute(v, 'E', 'L', 'midday', w, 'shortest')!;
    const calm = findRoute(v, 'E', 'L', 'midday', w, 'calmest')!;
    expect(calm.steps).toBe(short.steps);
  });

  it('finds the quiet room as the nearest quiet space from the entrance at midday', () => {
    const w = { sound: 3, light: 3, crowd: 3, smell: 1 };
    expect(nearestQuiet(v, 'E', 'midday', w)).toBe('Q');
  });

  it('writes steps that start and arrive', () => {
    const w = { sound: 4, light: 1, crowd: 4, smell: 1 };
    const calm = findRoute(v, 'E', 'L', 'midday', w, 'calmest')!;
    const steps = routeSteps(v, calm, 'midday', w);
    expect(steps[0].text).toMatch(/^Start in Entrance foyer/);
    expect(steps[steps.length - 1].text).toMatch(/Library\. You have arrived\.$/);
  });
});
