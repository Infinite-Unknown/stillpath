// Venue model: a grid floor plan where each walkable cell belongs to a zone,
// and each zone carries sensory ratings (0-4) for four times of day.

export const SENSES = ['sound', 'light', 'crowd', 'smell'] as const;
export type Sense = (typeof SENSES)[number];

export const SENSE_LABEL: Record<Sense, string> = {
  sound: 'Sound',
  light: 'Light',
  crowd: 'Crowds',
  smell: 'Smell',
};

export const TIMES = ['morning', 'midday', 'afternoon', 'evening'] as const;
export type TimeOfDay = (typeof TIMES)[number];

export const TIME_LABEL: Record<TimeOfDay, string> = {
  morning: 'Morning',
  midday: 'Midday',
  afternoon: 'Afternoon',
  evening: 'Evening',
};

export const TIME_HOURS: Record<TimeOfDay, string> = {
  morning: '8 - 11',
  midday: '11 - 2',
  afternoon: '2 - 5',
  evening: '5 - 8',
};

/** [sound, light, crowd, smell], each 0-4 */
export type Ratings = [number, number, number, number];

export interface Zone {
  id: string; // single character used in the grid
  name: string;
  short?: string;
  retreat: boolean; // a quiet space someone can go to
  note?: string;
  ratings: Record<TimeOfDay, Ratings>;
}

export interface Venue {
  v: 1;
  name: string;
  sample?: boolean;
  /** metres per grid cell */
  cell: number;
  rows: string[];
  zones: Zone[];
}

export const WALL = '#';
export const OUTSIDE = '.';

export type Weights = Record<Sense, number>;

export function width(v: Venue): number {
  return v.rows[0]?.length ?? 0;
}
export function height(v: Venue): number {
  return v.rows.length;
}

export function cellAt(v: Venue, x: number, y: number): string {
  const row = v.rows[y];
  if (!row || x < 0 || x >= row.length) return OUTSIDE;
  return row[x];
}

export function isWalkable(v: Venue, x: number, y: number): boolean {
  const c = cellAt(v, x, y);
  return c !== WALL && c !== OUTSIDE && v.zones.some((z) => z.id === c);
}

export function zoneById(v: Venue, id: string): Zone | undefined {
  return v.zones.find((z) => z.id === id);
}

/** Sensory load of a zone for this person at this time, 0..1 */
export function exposure(z: Zone, t: TimeOfDay, w: Weights): number {
  const r = z.ratings[t];
  let num = 0;
  let den = 0;
  SENSES.forEach((s, i) => {
    num += w[s] * r[i];
    den += w[s] * 4;
  });
  return den === 0 ? 0 : num / den;
}

/** Load level 0-4 used for colour, pattern and words */
export function level(e: number): number {
  return Math.max(0, Math.min(4, Math.round(e * 4)));
}

export const LEVEL_WORD = ['Calm', 'Low', 'Medium', 'High', 'Very high'];

export interface ZoneGeom {
  id: string;
  cells: [number, number][];
  /** walkable cell closest to the zone's centre: where routes start and end */
  anchor: [number, number];
  /** label position in cell units */
  cx: number;
  cy: number;
  /** bounding box in cells */
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Interior cells (excluding doorway cells in wall rows) give a better centre. */
export function zoneGeometry(v: Venue): Map<string, ZoneGeom> {
  const out = new Map<string, ZoneGeom>();
  const H = height(v);
  const W = width(v);
  for (const z of v.zones) {
    const cells: [number, number][] = [];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) if (cellAt(v, x, y) === z.id) cells.push([x, y]);
    if (!cells.length) continue;
    // Count same-zone neighbours to tell rooms from doorways.
    const core = cells.filter(([x, y]) => {
      let n = 0;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ])
        if (cellAt(v, x + dx, y + dy) === z.id) n++;
      return n >= 3;
    });
    const base = core.length ? core : cells;
    let sx = 0;
    let sy = 0;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [x, y] of base) {
      sx += x;
      sy += y;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
    const cx = sx / base.length + 0.5;
    const cy = sy / base.length + 0.5;
    // Routes end a little below the label in rooms tall enough, so the marker never covers the name.
    const tall = maxY - minY >= 4;
    const ay = tall ? cy + 2 : cy;
    let best = base[0];
    let bd = Infinity;
    for (const c of base) {
      const d = (c[0] + 0.5 - cx) ** 2 + (c[1] + 0.5 - ay) ** 2;
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    out.set(z.id, { id: z.id, cells, anchor: best, cx, cy, minX, minY, maxX, maxY });
  }
  return out;
}

const r = (s: number, l: number, c: number, o: number): Ratings => [s, l, c, o];

/** A fictional sample venue. Ratings are illustrative estimates, not measurements. */
export function sampleVenue(): Venue {
  return {
    v: 1,
    name: 'Maple Hall College, ground floor',
    sample: true,
    cell: 1.5,
    rows: [
      '########################################',
      '#GGGGGGGGG#HHHHHHHHH#FFFFFFFFF#LLLLLLLL#',
      '#GGGGGGGGG#HHHHHHHHH#FFFFFFFFF#LLLLLLLL#',
      '#GGGGGGGGG#HHHHHHHHH#FFFFFFFFF#LLLLLLLL#',
      '#GGGGGGGGG#HHHHHHHHH#FFFFFFFFF#LLLLLLLL#',
      '#GGGGGGGGG#HHHHHHHHH#FFFFFFFFF#LLLLLLLL#',
      '#GGGGGGGGG#HHHHHHHHH#FFFFFFFFF#LLLLLLLL#',
      '#GGGGGGGGG#HHHHHHHHH#FFFFFFFFF#LLLLLLLL#',
      '#GGGGGGGGG#HHHHHHHHH#FFFFFFFFF#LLLLLLLL#',
      '#####C#########C########CC#######C###C##',
      '#CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC#',
      '#CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC#',
      '##T######A#######OOOOOO##############PP#',
      '#TTTT#AAAAAAA#OOOOOOOOOOOO#QQQQQ#SSS#PP#',
      '#TTTT#AAAAAAA#OOOOOOOOOOOO#QQQQQ#SSS#PP#',
      '#TTTT#AAAAAAA#OOOOOOOOOOOO#QQQQQ#SSS#PP#',
      '#TTTT#AAAAAAA#OOOOOOOOOOOO#QQQQQ#SSS#PP#',
      '#TTTT#AAAAAAA#OOOOOOOOOOOO#QQQQQ#SSS#PP#',
      '#TTTT#AAAAAAA#OOOOOOOOOOOO#QQQQQ#SSS#PP#',
      '##################OOOO#######B####B##PP#',
      '#BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB#',
      '#BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB#',
      '######B###########EEEE##########B#######',
      '#RRRRRRRRRRRR#EEEEEEEEEEEE#VVVVVVVVVVVV#',
      '#RRRRRRRRRRRR#EEEEEEEEEEEE#VVVVVVVVVVVV#',
      '########################################',
    ],
    zones: [
      {
        id: 'E',
        name: 'Entrance foyer',
        short: 'Entrance',
        retreat: false,
        ratings: {
          morning: r(3, 3, 3, 1),
          midday: r(2, 3, 2, 1),
          afternoon: r(2, 3, 2, 1),
          evening: r(1, 2, 1, 0),
        },
      },
      {
        id: 'B',
        name: 'South corridor',
        retreat: false,
        ratings: {
          morning: r(1, 2, 1, 0),
          midday: r(1, 2, 1, 0),
          afternoon: r(1, 2, 2, 0),
          evening: r(0, 1, 0, 0),
        },
      },
      {
        id: 'C',
        name: 'Main corridor',
        retreat: false,
        note: 'Busiest at lesson changeovers.',
        ratings: {
          morning: r(3, 3, 3, 1),
          midday: r(4, 3, 4, 3),
          afternoon: r(3, 3, 3, 1),
          evening: r(1, 2, 1, 0),
        },
      },
      {
        id: 'F',
        name: 'Cafeteria',
        retreat: false,
        note: 'Loudest and busiest over lunch.',
        ratings: {
          morning: r(2, 3, 1, 2),
          midday: r(4, 3, 4, 4),
          afternoon: r(2, 3, 1, 2),
          evening: r(1, 3, 0, 1),
        },
      },
      {
        id: 'L',
        name: 'Library',
        retreat: false,
        note: 'Quiet, but bright overhead lights.',
        ratings: {
          morning: r(1, 3, 1, 0),
          midday: r(1, 3, 2, 0),
          afternoon: r(1, 3, 2, 0),
          evening: r(0, 3, 0, 0),
        },
      },
      {
        id: 'G',
        name: 'Sports hall',
        short: 'Sports',
        retreat: false,
        note: 'Echoes. Whistles in the afternoon.',
        ratings: {
          morning: r(2, 3, 1, 1),
          midday: r(3, 3, 2, 1),
          afternoon: r(4, 3, 3, 2),
          evening: r(3, 3, 2, 1),
        },
      },
      {
        id: 'H',
        name: 'Lecture hall',
        short: 'Lecture',
        retreat: false,
        ratings: {
          morning: r(2, 2, 3, 0),
          midday: r(1, 2, 1, 0),
          afternoon: r(2, 2, 3, 0),
          evening: r(0, 1, 0, 0),
        },
      },
      {
        id: 'T',
        name: 'Toilets',
        retreat: false,
        note: 'Hand dryers are loud.',
        ratings: {
          morning: r(3, 3, 1, 2),
          midday: r(3, 3, 2, 2),
          afternoon: r(3, 3, 1, 2),
          evening: r(2, 3, 0, 1),
        },
      },
      {
        id: 'A',
        name: 'Art studio',
        short: 'Art',
        retreat: false,
        note: 'Paint and solvent smells.',
        ratings: {
          morning: r(1, 2, 1, 3),
          midday: r(1, 2, 1, 3),
          afternoon: r(2, 2, 2, 3),
          evening: r(0, 1, 0, 2),
        },
      },
      {
        id: 'O',
        name: 'Garden courtyard',
        short: 'Courtyard',
        retreat: true,
        note: 'Open air. Bright sun around midday.',
        ratings: {
          morning: r(1, 2, 1, 0),
          midday: r(2, 4, 2, 1),
          afternoon: r(1, 3, 1, 0),
          evening: r(0, 1, 0, 0),
        },
      },
      {
        id: 'Q',
        name: 'Quiet room',
        short: 'Quiet room',
        retreat: true,
        note: 'Dimmable lights, soft seating. Open all day.',
        ratings: {
          morning: r(0, 1, 0, 0),
          midday: r(0, 1, 1, 0),
          afternoon: r(0, 1, 0, 0),
          evening: r(0, 1, 0, 0),
        },
      },
      {
        id: 'S',
        name: 'Science lab',
        short: 'Lab',
        retreat: false,
        ratings: {
          morning: r(2, 3, 1, 2),
          midday: r(1, 3, 1, 1),
          afternoon: r(2, 3, 2, 3),
          evening: r(0, 2, 0, 1),
        },
      },
      {
        id: 'P',
        name: 'East passage',
        short: 'East',
        retreat: false,
        note: 'Busy when the science lab lets out in the afternoon.',
        ratings: {
          morning: r(1, 1, 1, 0),
          midday: r(1, 1, 1, 0),
          afternoon: r(3, 1, 4, 1),
          evening: r(0, 1, 0, 0),
        },
      },
      {
        id: 'R',
        name: 'Reception',
        retreat: false,
        ratings: {
          morning: r(2, 3, 2, 0),
          midday: r(2, 3, 2, 0),
          afternoon: r(1, 3, 1, 0),
          evening: r(1, 2, 0, 0),
        },
      },
      {
        id: 'V',
        name: 'Student services',
        short: 'Services',
        retreat: false,
        ratings: {
          morning: r(1, 2, 2, 0),
          midday: r(2, 2, 2, 0),
          afternoon: r(1, 2, 1, 0),
          evening: r(0, 2, 0, 0),
        },
      },
    ],
  };
}

/** Basic structural check for venues loaded from a link. Throws a readable error. */
export function validateVenue(x: unknown): Venue {
  const v = x as Venue;
  if (!v || typeof v !== 'object') throw new Error('not a map');
  if (v.v !== 1) throw new Error('unknown map version');
  if (!Array.isArray(v.rows) || v.rows.length < 3 || v.rows.length > 80) throw new Error('bad grid');
  const w = v.rows[0].length;
  if (w < 3 || w > 120 || v.rows.some((row) => typeof row !== 'string' || row.length !== w))
    throw new Error('bad grid');
  if (!Array.isArray(v.zones) || v.zones.length > 40) throw new Error('bad zones');
  for (const z of v.zones) {
    if (typeof z.id !== 'string' || z.id.length !== 1 || z.id === WALL || z.id === OUTSIDE)
      throw new Error('bad zone id');
    if (typeof z.name !== 'string') throw new Error('bad zone name');
    z.name = z.name.slice(0, 40);
    for (const t of TIMES) {
      const rt = z.ratings?.[t];
      if (!Array.isArray(rt) || rt.length !== 4 || rt.some((n) => !Number.isInteger(n) || n < 0 || n > 4))
        throw new Error('bad ratings');
    }
    z.retreat = !!z.retreat;
  }
  if (typeof v.name !== 'string') v.name = 'Shared venue';
  v.name = v.name.slice(0, 60);
  if (typeof v.cell !== 'number' || v.cell <= 0 || v.cell > 10) v.cell = 1.5;
  return v;
}
