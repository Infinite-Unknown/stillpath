import { describe, expect, it } from 'vitest';
import { sampleVenue } from '../src/venue';
import { decodeVenue, encodeVenue, mapCodeFromHash } from '../src/share';

describe('share link', () => {
  it('round-trips a venue through the link code', async () => {
    const v = sampleVenue();
    v.zones[0].name = 'Front door';
    const code = await encodeVenue(v);
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(code.length).toBeLessThan(2000);
    const back = await decodeVenue(code);
    expect(back.rows).toEqual(v.rows);
    expect(back.zones[0].name).toBe('Front door');
    expect(back.sample).toBeUndefined();
  });

  it('rejects a damaged code with a readable error', async () => {
    const code = await encodeVenue(sampleVenue());
    await expect(decodeVenue(code.slice(0, 40))).rejects.toThrow();
    await expect(decodeVenue('hello')).rejects.toThrow();
  });

  it('reads the code from the hash', () => {
    expect(mapCodeFromHash('#map=abc_-1')).toBe('abc_-1');
    expect(mapCodeFromHash('#other')).toBeNull();
  });
});
