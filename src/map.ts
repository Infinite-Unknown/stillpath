import {
  type Venue,
  type TimeOfDay,
  type Weights,
  type ZoneGeom,
  LEVEL_WORD,
  OUTSIDE,
  WALL,
  cellAt,
  exposure,
  height,
  level,
  width,
  zoneGeometry,
} from './venue';
import type { Route } from './route';

const S = 24; // SVG units per cell
const NS = 'http://www.w3.org/2000/svg';

export interface MapState {
  venue: Venue;
  time: TimeOfDay;
  weights: Weights;
  from: string;
  to: string;
  calm: Route | null;
  short: Route | null;
  editing: boolean;
  cursor: [number, number] | null;
}

export interface MapHandlers {
  onPick(zone: string, as: 'to' | 'from'): void;
  onPaint(x: number, y: number): void;
  onCursor(x: number, y: number): void;
}

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

export function motionOK(): boolean {
  const m = document.documentElement.dataset.motion;
  if (m === 'off') return false;
  if (m === 'on') return true;
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

function cellsPath(cells: [number, number][]): string {
  // Merge horizontal runs to keep the path small.
  const byRow = new Map<number, number[]>();
  for (const [x, y] of cells) (byRow.get(y) ?? byRow.set(y, []).get(y)!).push(x);
  let d = '';
  for (const [y, xs] of byRow) {
    xs.sort((a, b) => a - b);
    let start = xs[0];
    let prev = xs[0];
    for (let i = 1; i <= xs.length; i++) {
      if (i < xs.length && xs[i] === prev + 1) {
        prev = xs[i];
        continue;
      }
      d += `M${start * S} ${y * S}h${(prev - start + 1) * S}v${S}h${-(prev - start + 1) * S}z`;
      if (i < xs.length) start = prev = xs[i];
    }
  }
  return d;
}

/** Outline of a set of cells: only the edges that face another zone or a wall. */
function edgePath(cells: [number, number][]): string {
  const set = new Set(cells.map(([x, y]) => `${x},${y}`));
  let d = '';
  for (const [x, y] of cells) {
    if (!set.has(`${x},${y - 1}`)) d += `M${x * S} ${y * S}h${S}`;
    if (!set.has(`${x},${y + 1}`)) d += `M${x * S} ${(y + 1) * S}h${S}`;
    if (!set.has(`${x - 1},${y}`)) d += `M${x * S} ${y * S}v${S}`;
    if (!set.has(`${x + 1},${y}`)) d += `M${(x + 1) * S} ${y * S}v${S}`;
  }
  return d;
}

/** Route polyline through cell centres, keeping only corners. */
function routePoints(cells: [number, number][]): string {
  const pts: [number, number][] = [];
  for (let i = 0; i < cells.length; i++) {
    const p = cells[i];
    const a = cells[i - 1];
    const b = cells[i + 1];
    if (a && b && (a[0] === p[0]) === (p[0] === b[0]) && (a[1] === p[1]) === (p[1] === b[1])) continue;
    pts.push([p[0] * S + S / 2, p[1] * S + S / 2]);
  }
  return pts.map((p) => p.join(',')).join(' ');
}

const ICON_LEAF = 'M-5 5c0-6 4-10 10-10-1 6-4 10-10 10Z M-5 5l5-5';

export class FloorMap {
  svg: SVGSVGElement;
  private heat: SVGGElement;
  private dots: SVGGElement;
  private walls: SVGPathElement;
  private outlines: SVGPathElement;
  private grid: SVGPathElement;
  private labels: SVGGElement;
  private routes: SVGGElement;
  private marks: SVGGElement;
  private focusRing: SVGPathElement;
  private cursorRect: SVGRectElement;
  private clipCircle: SVGCircleElement;
  private geom = new Map<string, ZoneGeom>();
  private zoneEls = new Map<string, SVGPathElement>();
  private focusId = '';
  private state!: MapState;
  private lastRouteKey = '';
  private painting = false;
  private bloomRaf = 0;

  constructor(host: HTMLElement, private h: MapHandlers) {
    this.svg = el('svg', { class: 'map', role: 'group' });
    const defs = el('defs');
    // Halftone patterns: dot size grows with the load level, so the map never relies on colour alone.
    const radii = [0, 1.05, 1.6, 2.15, 2.75];
    radii.forEach((r, i) => {
      if (!i) return;
      const p = el('pattern', { id: `ht${i}`, width: 7, height: 7, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' });
      p.append(el('circle', { cx: 3.5, cy: 3.5, r, class: 'dot' }));
      defs.append(p);
    });
    const clip = el('clipPath', { id: 'bloom' });
    this.clipCircle = el('circle', { cx: 0, cy: 0, r: 99999 });
    clip.append(this.clipCircle);
    defs.append(clip);
    this.svg.append(defs);
    this.svg.append(el('rect', { class: 'paper', x: 0, y: 0, width: '100%', height: '100%' }));
    const heatWrap = el('g', { 'clip-path': 'url(#bloom)' });
    this.heat = el('g', { class: 'heat' });
    this.dots = el('g', { class: 'dots', 'aria-hidden': 'true' });
    heatWrap.append(this.heat, this.dots);
    this.walls = el('path', { class: 'walls', 'aria-hidden': 'true' });
    this.grid = el('path', { class: 'grid', 'aria-hidden': 'true' });
    this.outlines = el('path', { class: 'outline', 'aria-hidden': 'true', 'stroke-linecap': 'square' });
    this.routes = el('g', { class: 'routes', 'aria-hidden': 'true' });
    this.labels = el('g', { class: 'labels', 'aria-hidden': 'true' });
    this.marks = el('g', { class: 'marks', 'aria-hidden': 'true' });
    this.focusRing = el('path', { class: 'focus-ring', 'aria-hidden': 'true' });
    this.cursorRect = el('rect', { class: 'cursor', width: S, height: S, 'aria-hidden': 'true' });
    this.svg.append(heatWrap, this.walls, this.grid, this.outlines, this.routes, this.labels, this.marks, this.focusRing, this.cursorRect);
    host.append(this.svg);

    this.svg.addEventListener('keydown', (e) => this.onKey(e));
    this.svg.addEventListener('pointerdown', (e) => this.onPointer(e, true));
    this.svg.addEventListener('pointermove', (e) => this.painting && this.onPointer(e, false));
    window.addEventListener('pointerup', () => (this.painting = false));
  }

  /** Cell under a pointer event. */
  private cellFromEvent(e: PointerEvent): [number, number] | null {
    const pt = this.svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const m = this.svg.getScreenCTM();
    if (!m) return null;
    const p = pt.matrixTransform(m.inverse());
    const x = Math.floor(p.x / S);
    const y = Math.floor(p.y / S);
    if (x < 0 || y < 0 || x >= width(this.state.venue) || y >= height(this.state.venue)) return null;
    return [x, y];
  }

  private onPointer(e: PointerEvent, down: boolean) {
    const c = this.cellFromEvent(e);
    if (!c) return;
    if (this.state.editing) {
      if (down) {
        this.painting = true;
        this.svg.setPointerCapture?.(e.pointerId);
      }
      e.preventDefault();
      this.h.onCursor(c[0], c[1]);
      this.h.onPaint(c[0], c[1]);
      return;
    }
    if (!down) return;
    const id = cellAt(this.state.venue, c[0], c[1]);
    if (this.geom.has(id)) this.h.onPick(id, e.shiftKey ? 'from' : 'to');
  }

  private onKey(e: KeyboardEvent) {
    const s = this.state;
    const dirs: Record<string, [number, number]> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
    if (s.editing) {
      const cur = s.cursor ?? [1, 1];
      if (dirs[e.key]) {
        e.preventDefault();
        const nx = Math.max(0, Math.min(width(s.venue) - 1, cur[0] + dirs[e.key][0]));
        const ny = Math.max(0, Math.min(height(s.venue) - 1, cur[1] + dirs[e.key][1]));
        this.h.onCursor(nx, ny);
        if (e.shiftKey) this.h.onPaint(nx, ny);
      } else if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        this.h.onPaint(cur[0], cur[1]);
      }
      return;
    }
    if (dirs[e.key]) {
      e.preventDefault();
      this.moveFocus(dirs[e.key]);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (this.focusId) this.h.onPick(this.focusId, 'to');
    } else if (e.key.toLowerCase() === 's' && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      if (this.focusId) this.h.onPick(this.focusId, 'from');
    }
  }

  private moveFocus([dx, dy]: [number, number]) {
    const cur = this.geom.get(this.focusId) ?? this.geom.get(this.state.to);
    if (!cur) return;
    let best: string | null = null;
    let bd = Infinity;
    for (const g of this.geom.values()) {
      if (g.id === cur.id) continue;
      const vx = g.cx - cur.cx;
      const vy = g.cy - cur.cy;
      const along = vx * dx + vy * dy;
      if (along <= 0.5) continue;
      const across = Math.abs(vx * dy - vy * dx);
      const d = along + across * 2;
      if (d < bd) {
        bd = d;
        best = g.id;
      }
    }
    if (best) this.setFocus(best);
  }

  private setFocus(id: string) {
    this.focusId = id;
    for (const [zid, p] of this.zoneEls) p.setAttribute('tabindex', zid === id ? '0' : '-1');
    const p = this.zoneEls.get(id);
    p?.focus({ preventScroll: true });
    this.drawFocus();
  }

  private drawFocus() {
    const g = this.geom.get(this.focusId);
    const active = document.activeElement && this.zoneEls.get(this.focusId) === document.activeElement;
    if (!g || !active || this.state.editing) {
      this.focusRing.setAttribute('d', '');
      return;
    }
    this.focusRing.setAttribute('d', edgePath(g.cells));
  }

  render(s: MapState, opts: { bloom?: boolean } = {}) {
    const structureChanged = !this.state || this.state.venue !== s.venue || s.editing !== this.state.editing;
    this.state = s;
    const v = s.venue;
    const W = width(v);
    const H = height(v);
    this.svg.setAttribute('viewBox', `0 0 ${W * S} ${H * S}`);
    this.svg.setAttribute(
      'aria-label',
      s.editing
        ? `Map editor grid, ${W} by ${H} cells. Arrow keys move the cursor, Space paints with the chosen brush, Shift plus arrows paints as you move.`
        : `Floor plan of ${v.name}. Arrow keys move between zones. Enter sets the destination, S sets the start. Every zone and the route are also listed as text.`,
    );
    this.svg.classList.toggle('editing', s.editing);
    if (s.editing) {
      this.svg.setAttribute('tabindex', '0');
    } else {
      this.svg.removeAttribute('tabindex');
    }
    if (structureChanged || this.dirtyStructure) this.buildStructure();
    this.dirtyStructure = false;
    this.paintHeat();
    this.drawRoutes();
    this.drawMarks();
    this.drawCursor();
    this.drawFocus();
    if (opts.bloom) this.bloom();
  }

  private dirtyStructure = false;
  /** Call after cells were painted in the editor. */
  markDirty() {
    this.dirtyStructure = true;
  }

  private buildStructure() {
    const v = this.state.venue;
    const W = width(v);
    const H = height(v);
    this.geom = zoneGeometry(v);
    this.heat.replaceChildren();
    this.dots.replaceChildren();
    this.labels.replaceChildren();
    this.zoneEls.clear();
    const wallCells: [number, number][] = [];
    const gridLines: string[] = [];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const c = cellAt(v, x, y);
        if (c === WALL) wallCells.push([x, y]);
      }
    if (this.state.editing) {
      for (let x = 0; x <= W; x++) gridLines.push(`M${x * S} 0V${H * S}`);
      for (let y = 0; y <= H; y++) gridLines.push(`M0 ${y * S}H${W * S}`);
    }
    this.grid.setAttribute('d', gridLines.join(''));
    this.walls.setAttribute('d', cellsPath(wallCells));
    this.outlines.setAttribute('d', edgePath(wallCells));
    // Outside cells in the editor get a faint hatch so they read as "not part of the building".
    for (const z of v.zones) {
      const g = this.geom.get(z.id);
      if (!g) continue;
      const d = cellsPath(g.cells);
      const p = el('path', { d, class: 'zone', 'data-zone': z.id, tabindex: '-1', role: 'button' });
      p.addEventListener('focus', () => {
        this.focusId = z.id;
        for (const [zid, q] of this.zoneEls) q.setAttribute('tabindex', zid === z.id ? '0' : '-1');
        this.drawFocus();
      });
      p.addEventListener('blur', () => requestAnimationFrame(() => this.drawFocus()));
      this.heat.append(p);
      this.zoneEls.set(z.id, p);
      this.dots.append(el('path', { d, class: 'zone-dots', 'data-zone': z.id }));
      // Label
      const boxW = (g.maxX - g.minX + 1) * S;
      const boxH = g.maxY - g.minY + 1;
      // Keep labels clear of the route endpoints: corridors label at their left third, short wide rooms shift right.
      let lx = g.cx;
      if (boxH <= 2 && boxW >= 20 * S) lx = g.minX + (g.maxX - g.minX + 1) * 0.22;
      else if (boxH <= 3 && boxW >= 8 * S) lx = g.cx + 3.2;
      // Narrow, tall zones (a passage one or two cells wide) label along their length so the text stays inside.
      const xs = g.cells.map((c) => c[0]);
      const ys = g.cells.map((c) => c[1]);
      const fullW = Math.max(...xs) - Math.min(...xs) + 1;
      const fullH = Math.max(...ys) - Math.min(...ys) + 1;
      const vertical = fullW <= 2 && fullH >= 4 * fullW;
      let ly = g.cy;
      if (vertical) {
        lx = (Math.min(...xs) + Math.max(...xs) + 1) / 2;
        ly = (Math.min(...ys) + Math.max(...ys) + 1) / 2;
      }
      const lg = el('g', {
        class: 'label',
        transform: `translate(${lx * S} ${ly * S})${vertical ? ' rotate(-90)' : ''}`,
      });
      const name = vertical ? z.name : boxW < 130 ? z.short ?? z.name : z.name;
      const t = el('text', { class: 'zname', y: -4, 'text-anchor': 'middle' });
      t.textContent = name;
      const lv = el('text', { class: 'zlevel', y: 13, 'text-anchor': 'middle', 'data-zone': z.id });
      lg.append(t, lv);
      if (z.retreat) {
        const ic = el('path', { d: ICON_LEAF, class: 'retreat-icon', transform: `translate(0 -24)` });
        lg.append(ic);
      }
      this.labels.append(lg);
    }
    // First zone in tab order is the destination.
    const first = this.geom.has(this.state.to) ? this.state.to : v.zones[0]?.id;
    if (!this.state.editing && first) {
      this.focusId = this.focusId && this.geom.has(this.focusId) ? this.focusId : first;
      for (const [zid, q] of this.zoneEls) q.setAttribute('tabindex', zid === this.focusId ? '0' : '-1');
    } else {
      for (const q of this.zoneEls.values()) q.setAttribute('tabindex', '-1');
    }
  }

  private paintHeat() {
    const s = this.state;
    for (const z of s.venue.zones) {
      const e = exposure(z, s.time, s.weights);
      const lv = level(e);
      const p = this.zoneEls.get(z.id);
      if (!p) continue;
      p.setAttribute('class', `zone lv${lv}`);
      const role = s.from === z.id ? 'Start. ' : s.to === z.id ? 'Destination. ' : '';
      p.setAttribute(
        'aria-label',
        `${z.name}. ${role}Sensory load ${LEVEL_WORD[lv].toLowerCase()}, ${lv} of 4${z.retreat ? '. Quiet space' : ''}.`,
      );
      const dots = this.dots.querySelector(`[data-zone="${z.id}"]`);
      dots?.setAttribute('fill', lv ? `url(#ht${lv})` : 'none');
      const lt = this.labels.querySelector(`.zlevel[data-zone="${z.id}"]`);
      if (lt) lt.textContent = `${LEVEL_WORD[lv]} · ${lv}`;
    }
  }

  private drawRoutes() {
    const s = this.state;
    const key = s.calm ? s.calm.cells.map((c) => c.join(',')).join(';') : '';
    const changed = key !== this.lastRouteKey;
    this.lastRouteKey = key;
    this.routes.replaceChildren();
    if (s.editing || !s.calm || !s.short) return;
    const same = s.calm.cells.length === s.short.cells.length && s.calm.cells.every((c, i) => c[0] === s.short!.cells[i][0] && c[1] === s.short!.cells[i][1]);
    if (!same) {
      this.routes.append(el('polyline', { points: routePoints(s.short.cells), class: 'route-short' }));
    }
    const pts = routePoints(s.calm.cells);
    this.routes.append(el('polyline', { points: pts, class: 'route-casing' }));
    const line = el('polyline', { points: pts, class: 'route-calm' });
    this.routes.append(line);
    if (changed && motionOK()) {
      const len = (line as SVGPolylineElement).getTotalLength();
      line.style.strokeDasharray = `${len}`;
      line.animate(
        [{ strokeDashoffset: len }, { strokeDashoffset: 0 }],
        { duration: 420, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'none' },
      ).onfinish = () => (line.style.strokeDasharray = '');
    }
  }

  private drawMarks() {
    const s = this.state;
    this.marks.replaceChildren();
    if (s.editing) return;
    const a = this.geom.get(s.from);
    const b = this.geom.get(s.to);
    const cells = s.calm?.cells;
    const pa = cells?.[0] ?? a?.anchor;
    const pb = cells?.[cells.length - 1] ?? b?.anchor;
    if (pa) {
      const g = el('g', { class: 'mark mark-start', transform: `translate(${pa[0] * S + S / 2} ${pa[1] * S + S / 2})` });
      g.append(el('circle', { r: 9 }));
      this.marks.append(g);
    }
    if (pb) {
      const g = el('g', { class: 'mark mark-end', transform: `translate(${pb[0] * S + S / 2} ${pb[1] * S + S / 2})` });
      g.append(el('circle', { r: 10 }), el('circle', { r: 3.6, class: 'mark-core' }));
      this.marks.append(g);
    }
  }

  private drawCursor() {
    const c = this.state.cursor;
    if (!this.state.editing || !c) {
      this.cursorRect.setAttribute('visibility', 'hidden');
      return;
    }
    this.cursorRect.setAttribute('visibility', 'visible');
    this.cursorRect.setAttribute('x', String(c[0] * S));
    this.cursorRect.setAttribute('y', String(c[1] * S));
  }

  /** Heat blooms outward from the start point. */
  bloom() {
    cancelAnimationFrame(this.bloomRaf);
    const c = this.clipCircle;
    if (!motionOK()) {
      c.setAttribute('r', '99999');
      return;
    }
    const v = this.state.venue;
    const g = this.geom.get(this.state.from);
    const ox = g ? g.anchor[0] * S + S / 2 : 0;
    const oy = g ? g.anchor[1] * S + S / 2 : 0;
    const maxR = Math.hypot(Math.max(ox, width(v) * S - ox), Math.max(oy, height(v) * S - oy));
    c.setAttribute('cx', String(ox));
    c.setAttribute('cy', String(oy));
    const t0 = performance.now();
    const dur = 620;
    const step = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - t0) / dur));
      c.setAttribute('r', String(maxR * easeOut(t)));
      if (t < 1) this.bloomRaf = requestAnimationFrame(step);
      else c.setAttribute('r', '99999');
    };
    c.setAttribute('r', '0');
    this.bloomRaf = requestAnimationFrame(step);
  }

  /** Bounding box of a zone in client pixels (used by the editor and tests). */
  zoneEl(id: string) {
    return this.zoneEls.get(id);
  }
}

export { S as CELL_UNITS, OUTSIDE };
