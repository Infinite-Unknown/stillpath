import {
  type Venue,
  type TimeOfDay,
  type Weights,
  type Zone,
  SENSES,
  SENSE_LABEL,
  cellAt,
  exposure,
  height,
  isWalkable,
  level,
  width,
  zoneById,
  zoneGeometry,
} from './venue';

export type Mode = 'shortest' | 'calmest';

export interface Route {
  mode: Mode;
  cells: [number, number][];
  steps: number;
  metres: number;
  seconds: number;
  /** sum of squared per-cell exposure: intense stretches count more than mild ones */
  load: number;
  /** highest zone level passed through (0-4) */
  peak: number;
  /** metres spent in zones at level 3 or 4 */
  highMetres: number;
  zones: string[]; // zone ids in order, consecutive duplicates removed
}

// How strongly the calm route avoids load. Step cost = 1 + K * e^2.
const K = 14;
// A tiny cost per turn keeps lines straight, like a transit diagram.
const TURN = 0.02;
const WALK_SPEED = 1.0; // metres per second, an unhurried pace

const DIRS: [number, number][] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

export function cellCostFn(v: Venue, t: TimeOfDay, w: Weights, mode: Mode) {
  const cache = new Map<string, number>();
  for (const z of v.zones) {
    const e = exposure(z, t, w);
    cache.set(z.id, mode === 'shortest' ? 1 : 1 + K * e * e);
  }
  return (x: number, y: number) => cache.get(cellAt(v, x, y)) ?? Infinity;
}

/** Binary heap keyed by f. */
class Heap {
  private a: { k: number; f: number }[] = [];
  get size() {
    return this.a.length;
  }
  push(k: number, f: number) {
    const a = this.a;
    a.push({ k, f });
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].f <= a[i].f) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): number {
    const a = this.a;
    const top = a[0];
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l].f < a[m].f) m = l;
        if (r < a.length && a[r].f < a[m].f) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top.k;
  }
}

/**
 * Dijkstra / A* over (cell, heading) states. Returns the cell path or null.
 * If `to` is null, runs to exhaustion and returns the distance field (per cell, best heading).
 */
function search(
  v: Venue,
  from: [number, number],
  to: [number, number] | null,
  cost: (x: number, y: number) => number,
): { path: [number, number][] | null; dist: Float64Array } {
  const W = width(v);
  const H = height(v);
  const N = W * H * 4;
  const g = new Float64Array(N).fill(Infinity);
  const prev = new Int32Array(N).fill(-1);
  const heap = new Heap();
  const h = (x: number, y: number) => (to ? Math.abs(x - to[0]) + Math.abs(y - to[1]) : 0);
  for (let d = 0; d < 4; d++) {
    const s = (from[1] * W + from[0]) * 4 + d;
    g[s] = 0;
    heap.push(s, h(from[0], from[1]));
  }
  let goal = -1;
  while (heap.size) {
    const s = heap.pop();
    const d = s & 3;
    const c = s >> 2;
    const x = c % W;
    const y = (c / W) | 0;
    if (to && x === to[0] && y === to[1]) {
      goal = s;
      break;
    }
    const gs = g[s];
    for (let nd = 0; nd < 4; nd++) {
      const nx = x + DIRS[nd][0];
      const ny = y + DIRS[nd][1];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || !isWalkable(v, nx, ny)) continue;
      const step = cost(nx, ny) + (nd === d ? 0 : TURN);
      const ns = (ny * W + nx) * 4 + nd;
      const ng = gs + step;
      if (ng < g[ns] - 1e-9) {
        g[ns] = ng;
        prev[ns] = s;
        heap.push(ns, ng + h(nx, ny));
      }
    }
  }
  const dist = new Float64Array(W * H).fill(Infinity);
  for (let i = 0; i < W * H; i++)
    for (let d = 0; d < 4; d++) dist[i] = Math.min(dist[i], g[i * 4 + d]);
  if (!to) return { path: null, dist };
  if (goal < 0) return { path: null, dist };
  const path: [number, number][] = [];
  for (let s = goal; s >= 0; s = prev[s]) {
    const c = s >> 2;
    const p: [number, number] = [c % W, (c / W) | 0];
    const last = path[path.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) path.push(p);
  }
  return { path: path.reverse(), dist };
}

export function findRoute(
  v: Venue,
  fromZone: string,
  toZone: string,
  t: TimeOfDay,
  w: Weights,
  mode: Mode,
): Route | null {
  const geom = zoneGeometry(v);
  const a = geom.get(fromZone);
  const b = geom.get(toZone);
  if (!a || !b) return null;
  const { path } = search(v, a.anchor, b.anchor, cellCostFn(v, t, w, mode));
  if (!path) return null;
  return describe(v, path, t, w, mode);
}

export function describe(
  v: Venue,
  cells: [number, number][],
  t: TimeOfDay,
  w: Weights,
  mode: Mode,
): Route {
  let load = 0;
  let peak = 0;
  let highCells = 0;
  const zones: string[] = [];
  cells.forEach(([x, y], i) => {
    const id = cellAt(v, x, y);
    const z = zoneById(v, id)!;
    const e = exposure(z, t, w);
    if (i > 0) load += e * e;
    peak = Math.max(peak, level(e));
    if (i > 0 && level(e) >= 3) highCells++;
    if (zones[zones.length - 1] !== id) zones.push(id);
  });
  const steps = cells.length - 1;
  const metres = steps * v.cell;
  return { mode, cells, steps, metres, seconds: metres / WALK_SPEED, load, peak, highMetres: Math.round(highCells * v.cell), zones };
}

/** The retreat zone with the lowest calm-route cost from a zone. */
export function nearestQuiet(
  v: Venue,
  fromZone: string,
  t: TimeOfDay,
  w: Weights,
): string | null {
  const geom = zoneGeometry(v);
  const a = geom.get(fromZone);
  if (!a) return null;
  const { dist } = search(v, a.anchor, null, cellCostFn(v, t, w, 'calmest'));
  const W = width(v);
  let best: string | null = null;
  let bd = Infinity;
  for (const z of v.zones) {
    if (!z.retreat || z.id === fromZone) continue;
    const gz = geom.get(z.id);
    if (!gz) continue;
    // Cost to arrive plus a little for how calm it is inside.
    const d = dist[gz.anchor[1] * W + gz.anchor[0]] + 30 * exposure(z, t, w);
    if (d < bd) {
      bd = d;
      best = z.id;
    }
  }
  return best;
}

export interface Step {
  text: string;
  zone: string;
  metres: number;
  level: number;
}

const HEADING = ['east', 'south', 'west', 'north'];

function dirIndex(dx: number, dy: number) {
  return DIRS.findIndex(([a, b]) => a === dx && b === dy);
}

/** Turn a cell path into plain-language steps: one per zone passed through. */
export function routeSteps(v: Venue, r: Route, t: TimeOfDay, w: Weights): Step[] {
  const cells = r.cells;
  if (cells.length < 2) return [];
  type Group = { zone: string; dirs: number[] };
  const groups: Group[] = [];
  for (let i = 1; i < cells.length; i++) {
    const [x0, y0] = cells[i - 1];
    const [x1, y1] = cells[i];
    const dir = dirIndex(x1 - x0, y1 - y0);
    const zone = cellAt(v, x1, y1);
    const last = groups[groups.length - 1];
    if (last && last.zone === zone) last.dirs.push(dir);
    else groups.push({ zone, dirs: [dir] });
  }
  const startZone = zoneById(v, cellAt(v, cells[0][0], cells[0][1]))!;
  const lv = (z: Zone) => level(exposure(z, t, w));
  const turnWord = (from: number, to: number) => {
    const d = (to - from + 4) % 4;
    return d === 0 ? '' : d === 1 ? 'Turn right' : d === 3 ? 'Turn left' : 'Turn around';
  };
  const out: Step[] = [
    { text: `Start in ${startZone.name}. Head ${HEADING[groups[0].dirs[0]]}.`, zone: startZone.id, metres: 0, level: lv(startZone) },
  ];
  let heading = groups[0].dirs[0];
  groups.forEach((g, gi) => {
    const z = zoneById(v, g.zone)!;
    const m = Math.round(g.dirs.length * v.cell);
    const turn = turnWord(heading, g.dirs[0]);
    heading = g.dirs[g.dirs.length - 1];
    if (g.zone === startZone.id && gi === 0) return;
    const isLast = gi === groups.length - 1;
    let text: string;
    if (isLast) text = `${turn ? `${turn} and enter` : 'Enter'} ${z.name}. You have arrived.`;
    else if (g.dirs.length <= 3 && g.dirs.every((d) => d === g.dirs[0])) text = `${turn ? `${turn} and cross` : 'Cross'} ${z.name}.`;
    else {
      const bends = g.dirs.some((d, i) => i > 0 && d !== g.dirs[i - 1]);
      text = `${turn ? `${turn} into` : 'Go straight into'} ${z.name}${bends ? ' and follow it' : ''}, ${m} m.`;
    }
    out.push({ text, zone: z.id, metres: m, level: lv(z) });
  });
  return out;
}

export interface Comparison {
  same: boolean;
  calmerPct: number; // how much less sensory load the calm route has
  extraMetres: number;
  extraSeconds: number;
  avoided: { zone: Zone; reasons: string[] }[];
}

/** Compare the calm route with the shortest one and explain the difference in words. */
export function compare(v: Venue, short: Route, calm: Route, t: TimeOfDay, w: Weights): Comparison {
  const same =
    short.cells.length === calm.cells.length &&
    short.cells.every((c, i) => c[0] === calm.cells[i][0] && c[1] === calm.cells[i][1]);
  const calmerPct = short.load > 0 ? Math.max(0, Math.round((1 - calm.load / short.load) * 100)) : 0;
  const count = (r: Route) => {
    const m = new Map<string, number>();
    r.cells.slice(1).forEach(([x, y]) => {
      const id = cellAt(v, x, y);
      m.set(id, (m.get(id) ?? 0) + 1);
    });
    return m;
  };
  const cs = count(short);
  const cc = count(calm);
  const avoided = [...cs.entries()]
    .map(([id, n]) => {
      const zone = zoneById(v, id)!;
      const e = exposure(zone, t, w);
      return { zone, gain: (n - (cc.get(id) ?? 0)) * e * e };
    })
    .filter((x) => x.gain > 0.5)
    .sort((a, b) => b.gain - a.gain)
    .slice(0, 2)
    .map(({ zone }) => {
      const rt = zone.ratings[t];
      const reasons = SENSES.map((s, i) => ({ s, score: rt[i] * w[s], val: rt[i] }))
        .filter((x) => x.val >= 3 && x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 2)
        .map((x) => `${SENSE_LABEL[x.s].toLowerCase()} ${x.val}/4`);
      return { zone, reasons };
    });
  return {
    same,
    calmerPct: same ? 0 : calmerPct,
    extraMetres: Math.round(calm.metres - short.metres),
    extraSeconds: Math.round(calm.seconds - short.seconds),
    avoided: same ? [] : avoided,
  };
}
