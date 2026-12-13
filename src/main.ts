import '@fontsource/atkinson-hyperlegible-next/400.css';
import '@fontsource/atkinson-hyperlegible-next/600.css';
import '@fontsource/atkinson-hyperlegible-next/700.css';
import '@fontsource/opendyslexic/400.css';
import '@fontsource/opendyslexic/700.css';
import './styles.css';

import {
  type Venue,
  type TimeOfDay,
  type Weights,
  type Sense,
  LEVEL_WORD,
  SENSES,
  SENSE_LABEL,
  TIMES,
  TIME_HOURS,
  TIME_LABEL,
  exposure,
  level,
  sampleVenue,
  validateVenue,
  zoneById,
  zoneGeometry,
} from './venue';
import { type Route, compare, findRoute, nearestQuiet, routeSteps } from './route';
import { FloorMap, motionOK } from './map';
import { mountComfort } from './comfort';
import { Editor } from './editor';
import { decodeVenue, mapCodeFromHash } from './share';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;

const SENSE_ICON: Record<Sense, string> = {
  sound: '<path d="M4 9v6h4l5 4V5L8 9H4Z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
  light: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>',
  crowd: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.4"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0M14.5 14.6A4.5 4.5 0 0 1 21 18.5"/>',
  smell: '<path d="M7 20c-2-3 2-5 0-8s2-5 0-8M12 20c-2-3 2-5 0-8s2-5 0-8M17 20c-2-3 2-5 0-8s2-5 0-8"/>',
};
const AMOUNT = ['Not at all', 'A little', 'Somewhat', 'A lot', 'Very much'];

const PROFILE_KEY = 'stillpath.profile';
const VENUE_KEY = 'stillpath.venue';

interface Profile {
  weights: Weights;
  time: TimeOfDay;
  from: string;
  to: string;
}

function timeNow(): TimeOfDay {
  const h = new Date().getHours();
  if (h < 11) return 'morning';
  if (h < 14) return 'midday';
  if (h < 17) return 'afternoon';
  return 'evening';
}

function loadProfile(): Profile {
  const base: Profile = { weights: { sound: 2, light: 2, crowd: 2, smell: 2 }, time: timeNow(), from: 'E', to: 'L' };
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      return { ...base, ...p, weights: { ...base.weights, ...p.weights } };
    }
  } catch {
    /* ignore */
  }
  return base;
}

function saveProfile() {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    /* ignore */
  }
}

let venue: Venue = sampleVenue();
const profile = loadProfile();
let editing = false;
let cursor: [number, number] | null = [1, 1];
let calm: Route | null = null;
let short: Route | null = null;
let sortKey: 'name' | 'load' | Sense = 'load';
let sortAsc = true;

const map = new FloorMap($('#map-wrap'), {
  onPick(zone, as) {
    if (as === 'from') profile.from = zone;
    else profile.to = zone;
    if (profile.from === profile.to) {
      // Picking the start as the destination: keep them apart.
      const other = venue.zones.find((z) => z.id !== zone);
      if (as === 'to' && other) profile.from = profile.from === zone ? other.id : profile.from;
    }
    saveProfile();
    update({ announce: true });
  },
  onPaint(x, y) {
    editor.paint(x, y);
  },
  onCursor(x, y) {
    cursor = [x, y];
    update();
  },
});

const editor = new Editor($('#edit-panel'), {
  getVenue: () => venue,
  setVenue(v, why) {
    venue = v;
    try {
      localStorage.setItem(VENUE_KEY, JSON.stringify(v));
    } catch {
      /* ignore */
    }
    ensureEndpoints();
    if (['add-zone', 'delete-zone', 'blank', 'sample'].includes(why)) editor.render();
    renderVenueHead();
    fillSelects();
    update();
  },
  announce,
});

function announce(msg: string) {
  const live = $('#live');
  live.textContent = '';
  // A fresh text node makes screen readers read repeated messages too.
  requestAnimationFrame(() => (live.textContent = msg));
}

function showBanner(msg: string, kind: 'info' | 'error' = 'info') {
  const b = $('#banner');
  b.className = `banner banner-${kind}`;
  b.innerHTML = `<span>${msg}</span><button type="button" class="btn btn-quiet btn-small" id="banner-close">Dismiss</button>`;
  b.hidden = false;
  $('#banner-close').addEventListener('click', () => (b.hidden = true));
}

function ensureEndpoints() {
  const ids = new Set(zoneGeometry(venue).keys());
  const list = venue.zones.filter((z) => ids.has(z.id));
  if (!ids.has(profile.from)) profile.from = list[0]?.id ?? '';
  if (!ids.has(profile.to) || profile.to === profile.from) profile.to = list.find((z) => z.id !== profile.from)?.id ?? '';
}

/* ---------- Controls ---------- */

function buildSliders() {
  $('#sliders').innerHTML = SENSES.map(
    (s) => `
    <div class="slider" data-sense="${s}">
      <div class="slider-top">
        <label for="w-${s}" class="slider-label">
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${SENSE_ICON[s]}</svg>${SENSE_LABEL[s]}
        </label>
        <output id="o-${s}" for="w-${s}" class="slider-out">${AMOUNT[profile.weights[s]]}</output>
      </div>
      <input type="range" id="w-${s}" min="0" max="4" step="1" value="${profile.weights[s]}"
        aria-valuetext="${AMOUNT[profile.weights[s]]}" style="--fill:${profile.weights[s] * 25}%">
    </div>`,
  ).join('');
  let t = 0;
  $('#sliders').addEventListener('input', (e) => {
    const inp = e.target as HTMLInputElement;
    const s = inp.id.slice(2) as Sense;
    const n = Number(inp.value);
    profile.weights[s] = n;
    inp.setAttribute('aria-valuetext', AMOUNT[n]);
    inp.style.setProperty('--fill', `${n * 25}%`);
    $(`#o-${s}`).textContent = AMOUNT[n];
    saveProfile();
    update();
    clearTimeout(t);
    t = window.setTimeout(() => announceRoute(), 700);
  });
}

function buildTimes() {
  $('#times').innerHTML = TIMES.map(
    (t) => `<label class="seg-item">
      <input type="radio" name="time" value="${t}" ${profile.time === t ? 'checked' : ''}>
      <span>${TIME_LABEL[t]}<small>${TIME_HOURS[t]}</small></span></label>`,
  ).join('');
  $('#times').addEventListener('change', (e) => {
    profile.time = (e.target as HTMLInputElement).value as TimeOfDay;
    saveProfile();
    update({ bloom: true, announce: true });
  });
}

function fillSelects() {
  const geomIds = new Set(zoneGeometry(venue).keys());
  const opts = venue.zones
    .filter((z) => geomIds.has(z.id))
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((z) => `<option value="${z.id}">${escapeHtml(z.name)}${z.retreat ? ' (quiet space)' : ''}</option>`)
    .join('');
  const from = $<HTMLSelectElement>('#from');
  const to = $<HTMLSelectElement>('#to');
  from.innerHTML = opts;
  to.innerHTML = opts;
  from.value = profile.from;
  to.value = profile.to;
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function renderVenueHead() {
  $('#map-heading').textContent = venue.name;
  $('#sample-tag').hidden = !venue.sample;
}

/* ---------- Route + results ---------- */

function computeRoutes() {
  calm = null;
  short = null;
  if (!profile.from || !profile.to || profile.from === profile.to) return;
  short = findRoute(venue, profile.from, profile.to, profile.time, profile.weights, 'shortest');
  calm = findRoute(venue, profile.from, profile.to, profile.time, profile.weights, 'calmest');
}

function fmtTime(sec: number) {
  if (sec < 60) return `${Math.max(1, Math.round(sec))} s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return s ? `${m} min ${s} s` : `${m} min`;
}

let prevPct: number | null = null;

function renderCompare() {
  const host = $('#compare');
  const to = zoneById(venue, profile.to);
  const from = zoneById(venue, profile.from);
  if (!from || !to || profile.from === profile.to) {
    host.innerHTML = `<div class="empty"><p><strong>Pick where you are and where you want to go.</strong></p><p class="hint">Use the menus above, or click a zone on the map.</p></div>`;
    return;
  }
  if (!calm || !short) {
    host.innerHTML = `<div class="empty empty-error" role="alert"><p><strong>No way through from ${escapeHtml(from.name)} to ${escapeHtml(to.name)}.</strong></p><p class="hint">The zones are not connected. In Edit map, paint a doorway between them.</p></div>`;
    return;
  }
  const cmp = compare(venue, short, calm, profile.time, profile.weights);
  const max = Math.max(short.load, calm.load, 0.0001);
  const row = (r: Route, label: string, cls: string) => `
    <div class="cmp-row ${cls}">
      <div class="cmp-name"><span class="key-line ${cls}" aria-hidden="true"></span>${label}</div>
      <dl class="cmp-figs">
        <div><dt>Distance</dt><dd>${Math.round(r.metres)} m</dd></div>
        <div><dt>Walk</dt><dd>${fmtTime(r.seconds)}</dd></div>
        <div><dt>In high load</dt><dd>${r.highMetres} m</dd></div>
      </dl>
      <div class="bar" role="img" aria-label="Sensory load ${Math.round((r.load / max) * 100)} percent of the larger route"><span style="--w:${(r.load / max) * 100}%"></span></div>
    </div>`;
  let headline: string;
  if (cmp.same) {
    headline = `<p class="headline"><strong>The shortest route is already the calmest.</strong></p>`;
  } else {
    const extra = cmp.extraMetres > 0 ? `${cmp.extraMetres} m longer, about ${fmtTime(cmp.extraSeconds)} more` : 'same distance';
    headline = `<p class="headline"><strong class="pct" data-pct="${cmp.calmerPct}">${cmp.calmerPct}%</strong> <span>less sensory load,</span> <span class="extra">${extra}.</span></p>`;
  }
  const why = cmp.avoided.length
    ? `<p class="why">Avoids ${cmp.avoided
        .map((a) => `<strong>${escapeHtml(a.zone.name)}</strong>${a.reasons.length ? ` (${a.reasons.join(', ')})` : ''}`)
        .join(' and ')} ${TIME_LABEL[profile.time].toLowerCase() === 'midday' ? 'at midday' : `in the ${TIME_LABEL[profile.time].toLowerCase()}`}.</p>`
    : '';
  host.innerHTML = `
    <div class="cmp" data-same="${cmp.same}">
      ${headline}
      ${why}
      ${row(calm, 'Calmest route', 'calm')}
      ${cmp.same ? '' : row(short, 'Shortest route', 'short')}
    </div>`;
  // Count the percentage up when it changes.
  const pctEl = host.querySelector<HTMLElement>('.pct');
  if (pctEl && prevPct !== null && prevPct !== cmp.calmerPct && motionOK()) {
    const a = prevPct;
    const b = cmp.calmerPct;
    const t0 = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / 280);
      pctEl.textContent = `${Math.round(a + (b - a) * (1 - Math.pow(1 - t, 3)))}%`;
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    pctEl.classList.add('pulse');
  }
  prevPct = cmp.same ? 0 : cmp.calmerPct;
}

function routeSentence(): string {
  const to = zoneById(venue, profile.to);
  if (!to) return '';
  if (!calm || !short) return `No route to ${to.name}.`;
  const cmp = compare(venue, short, calm, profile.time, profile.weights);
  if (cmp.same) return `Route to ${to.name}: ${Math.round(calm.metres)} metres. The shortest route is already the calmest.`;
  const av = cmp.avoided.map((a) => a.zone.name).join(' and ');
  return `Calmest route to ${to.name}: ${cmp.calmerPct} percent less sensory load, ${cmp.extraMetres} metres longer.${av ? ` Avoids ${av}.` : ''}`;
}

function announceRoute() {
  announce(routeSentence());
}

function renderSteps() {
  const ol = $('#steps');
  if (!calm) {
    ol.innerHTML = `<li class="step-empty">Steps appear here once there is a route.</li>`;
    $('#speak').hidden = true;
    return;
  }
  const steps = routeSteps(venue, calm, profile.time, profile.weights);
  ol.innerHTML = steps
    .map(
      (s) => `<li><span class="step-text">${escapeHtml(s.text)}</span><span class="chip lv${s.level}"><span class="visually-hidden">Sensory load </span>${LEVEL_WORD[s.level]}</span></li>`,
    )
    .join('');
  $('#speak').hidden = !('speechSynthesis' in window);
}

function renderTable() {
  const host = $('#table-wrap');
  const rows = venue.zones
    .filter((z) => zoneGeometry(venue).has(z.id))
    .map((z) => ({ z, e: exposure(z, profile.time, profile.weights), r: z.ratings[profile.time] }));
  rows.sort((a, b) => {
    let d = 0;
    if (sortKey === 'name') d = a.z.name.localeCompare(b.z.name);
    else if (sortKey === 'load') d = a.e - b.e;
    else d = a.r[SENSES.indexOf(sortKey)] - b.r[SENSES.indexOf(sortKey)];
    return sortAsc ? d : -d;
  });
  const th = (key: typeof sortKey, label: string) => {
    const active = sortKey === key;
    const aria = active ? (sortAsc ? 'ascending' : 'descending') : 'none';
    return `<th scope="col" aria-sort="${aria}"><button type="button" class="sort" data-sort="${key}">${label}<svg class="icon sort-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${active ? (sortAsc ? 'M7 14l5-5 5 5' : 'M7 10l5 5 5-5') : 'M8 10l4-4 4 4M8 14l4 4 4-4'}"/></svg></button></th>`;
  };
  host.innerHTML = `
    <table class="zones">
      <caption>Every zone at ${TIME_LABEL[profile.time].toLowerCase()}, weighted by your answers. Ratings run from 0 (none) to 4 (very strong).</caption>
      <thead><tr>${th('name', 'Zone')}${th('load', 'Your load')}${SENSES.map((s) => th(s, SENSE_LABEL[s])).join('')}<th scope="col">Route</th></tr></thead>
      <tbody>
        ${rows
          .map(({ z, e, r }) => {
            const lv = level(e);
            return `<tr>
              <th scope="row">${escapeHtml(z.name)}${z.retreat ? ' <span class="tag tag-quiet">Quiet space</span>' : ''}${z.note ? `<span class="note">${escapeHtml(z.note)}</span>` : ''}</th>
              <td><span class="chip lv${lv}">${LEVEL_WORD[lv]} · ${lv}</span></td>
              ${r.map((n) => `<td class="num">${n}</td>`).join('')}
              <td><button type="button" class="btn btn-quiet btn-small" data-go="${z.id}" ${z.id === profile.from ? 'disabled' : ''}>Go here<span class="visually-hidden">: ${escapeHtml(z.name)}</span></button></td>
            </tr>`;
          })
          .join('')}
      </tbody>
    </table>`;
}

function renderDest() {
  const host = $('#dest');
  const z = zoneById(venue, profile.to);
  if (!z || editing) {
    host.hidden = true;
    return;
  }
  host.hidden = false;
  const r = z.ratings[profile.time];
  const lv = level(exposure(z, profile.time, profile.weights));
  host.innerHTML = `
    <div class="dest-head">
      <h2>${escapeHtml(z.name)}</h2>
      <span class="chip lv${lv}"><span class="visually-hidden">Sensory load for you: </span>${LEVEL_WORD[lv]} · ${lv}</span>
      ${z.retreat ? '<span class="tag tag-quiet">Quiet space</span>' : ''}
    </div>
    <p class="hint">${z.note ? escapeHtml(z.note) + ' ' : ''}Ratings at ${TIME_LABEL[profile.time].toLowerCase()}, from 0 to 4.</p>
    <ul class="meters">
      ${SENSES.map(
        (s, i) => `<li><svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${SENSE_ICON[s]}</svg><span class="meter-name">${SENSE_LABEL[s]}</span>
        <span class="meter" aria-hidden="true">${[1, 2, 3, 4].map((n) => `<span class="${n <= r[i] ? 'on' : ''}"></span>`).join('')}</span>
        <span class="meter-num">${r[i]}<span class="visually-hidden"> of 4</span></span></li>`,
      ).join('')}
    </ul>`;
}

function renderLegend() {
  $('#legend').innerHTML = `
    <span class="legend-title">Sensory load for you</span>
    <ol class="legend-scale" aria-label="Load levels from calm to very high">
      ${LEVEL_WORD.map((w, i) => `<li><span class="legend-swatch lv${i}" aria-hidden="true"><svg viewBox="0 0 28 18"><rect width="28" height="18" class="sw-bg"/>${i ? `<rect width="28" height="18" fill="url(#ht${i})"/>` : ''}</svg></span>${w}</li>`).join('')}
    </ol>
    <span class="legend-lines">
      <span><span class="key-line calm" aria-hidden="true"></span>Calmest</span>
      <span><span class="key-line short" aria-hidden="true"></span>Shortest</span>
      <span><svg class="icon leaf" viewBox="-7 -7 14 14" aria-hidden="true"><path d="M-5 5c0-6 4-10 10-10-1 6-4 10-10 10Z M-5 5l5-5"/></svg>Quiet space</span>
    </span>
    <span class="legend-hint">Click a zone to go there. Shift-click to start there.</span>
    <span class="legend-hint-touch">Tap a zone to go there. Swipe the map sideways to see the whole floor.</span>`;
}

function update(opts: { bloom?: boolean; announce?: boolean } = {}) {
  if (!editing) computeRoutes();
  map.render({ venue, time: profile.time, weights: profile.weights, from: profile.from, to: profile.to, calm, short, editing, cursor }, opts);
  $<HTMLSelectElement>('#from').value = profile.from;
  $<HTMLSelectElement>('#to').value = profile.to;
  if (!editing) {
    renderCompare();
    renderSteps();
    renderDest();
    if (!$('#view-table').hidden) renderTable();
  }
  if (opts.announce) announceRoute();
  if (!editing && calm) keepRouteInView();
  markMapEdges();
}

/** On narrow screens the map scrolls sideways: fade the edge that has more map behind it. */
function markMapEdges() {
  const sc = document.querySelector<HTMLElement>('.map-scroll');
  if (!sc) return;
  const scrolls = sc.scrollWidth > sc.clientWidth + 4;
  sc.toggleAttribute('data-scrolls', scrolls);
  sc.toggleAttribute('data-more-left', scrolls && sc.scrollLeft > 4);
  sc.toggleAttribute('data-more-right', scrolls && sc.scrollLeft < sc.scrollWidth - sc.clientWidth - 4);
}
document.querySelector('.map-scroll')?.addEventListener('scroll', markMapEdges, { passive: true });
window.addEventListener('resize', markMapEdges);

/** On narrow screens the map scrolls sideways: keep the route in view. */
function keepRouteInView() {
  const sc = document.querySelector<HTMLElement>('.map-scroll');
  if (!sc || sc.scrollWidth <= sc.clientWidth + 4 || !calm) return;
  const W = venue.rows[0].length;
  const xs = calm.cells.map((c) => c[0]);
  const mid = (Math.min(...xs) + Math.max(...xs) + 1) / 2 / W;
  sc.scrollLeft = mid * sc.scrollWidth - sc.clientWidth / 2;
}

/* ---------- Wiring ---------- */

function setMode(edit: boolean) {
  editing = edit;
  $('#mode-plan').setAttribute('aria-pressed', String(!edit));
  $('#mode-edit').setAttribute('aria-pressed', String(edit));
  $('#plan-panel').hidden = edit;
  $('#edit-panel').hidden = !edit;
  document.body.classList.toggle('is-editing', edit);
  if (edit) {
    $('#dest').hidden = true;
    selectTab('map');
    editor.render();
  }
  update({ bloom: !edit });
  announce(edit ? 'Editing the map. Use the brush list, then paint on the map.' : 'Planning a route.');
}

function selectTab(which: 'map' | 'table') {
  const isMap = which === 'map';
  $('#tab-map').setAttribute('aria-selected', String(isMap));
  $('#tab-table').setAttribute('aria-selected', String(!isMap));
  $('#tab-map').tabIndex = isMap ? 0 : -1;
  $('#tab-table').tabIndex = isMap ? -1 : 0;
  $('#view-map').hidden = !isMap;
  $('#view-table').hidden = isMap;
  if (!isMap) renderTable();
}

function speak() {
  const btn = $('#speak');
  const synth = window.speechSynthesis;
  if (synth.speaking) {
    synth.cancel();
    return;
  }
  const text = [...document.querySelectorAll('#steps .step-text')].map((n) => n.textContent).join(' ');
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 0.95;
  const label = btn.querySelector('span')!;
  u.onstart = () => (label.textContent = 'Stop reading');
  u.onend = u.onerror = () => (label.textContent = 'Read aloud');
  synth.speak(u);
}

async function boot() {
  mountComfort($('#comfort'), () => update());
  const code = mapCodeFromHash(location.hash);
  let loadedShared = false;
  if (code) {
    try {
      venue = await decodeVenue(code);
      loadedShared = true;
    } catch (err) {
      showBanner(`This link's map could not be read (${(err as Error).message}). Showing the sample venue instead.`, 'error');
    }
  } else {
    try {
      const raw = localStorage.getItem(VENUE_KEY);
      if (raw) venue = validateVenue(JSON.parse(raw));
    } catch {
      venue = sampleVenue();
    }
  }
  if (loadedShared) {
    showBanner(`Opened a shared map: <strong>${escapeHtml(venue.name)}</strong>. It came inside the link; nothing was downloaded from a server.`);
    history.replaceState(null, '', location.pathname);
    try {
      localStorage.setItem(VENUE_KEY, JSON.stringify(venue));
    } catch {
      /* ignore */
    }
  }
  ensureEndpoints();
  buildSliders();
  buildTimes();
  fillSelects();
  renderVenueHead();
  renderLegend();

  $('#from').addEventListener('change', (e) => {
    profile.from = (e.target as HTMLSelectElement).value;
    if (profile.from === profile.to) profile.to = venue.zones.find((z) => z.id !== profile.from)?.id ?? '';
    saveProfile();
    update({ bloom: true, announce: true });
  });
  $('#to').addEventListener('change', (e) => {
    profile.to = (e.target as HTMLSelectElement).value;
    if (profile.from === profile.to) profile.from = venue.zones.find((z) => z.id !== profile.to)?.id ?? '';
    saveProfile();
    update({ announce: true });
  });
  $('#swap').addEventListener('click', () => {
    [profile.from, profile.to] = [profile.to, profile.from];
    saveProfile();
    update({ bloom: true, announce: true });
  });
  const goQuiet = () => {
    const q = nearestQuiet(venue, profile.from, profile.time, profile.weights);
    if (!q) {
      announce('No quiet space is marked on this map yet.');
      showBanner('No quiet space is marked on this map yet. In Edit map, tick "This is a quiet space" on a zone.');
      return;
    }
    profile.to = q;
    saveProfile();
    update({ announce: true });
    const z = zoneById(venue, q)!;
    announce(`Nearest quiet space: ${z.name}. ${routeSentence()}`);
  };
  $('#quiet-btn').addEventListener('click', goQuiet);
  document.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if (e.metaKey || e.ctrlKey || e.altKey || editing) return;
    if (t.matches('input[type="text"], textarea, select')) return;
    if (e.key === 'q' || e.key === 'Q') {
      e.preventDefault();
      goQuiet();
      $('#quiet-btn').classList.add('flash');
      setTimeout(() => $('#quiet-btn').classList.remove('flash'), 400);
    }
  });
  $('#mode-plan').addEventListener('click', () => editing && setMode(false));
  $('#mode-edit').addEventListener('click', () => !editing && setMode(true));
  $('#tab-map').addEventListener('click', () => selectTab('map'));
  $('#tab-table').addEventListener('click', () => selectTab('table'));
  document.querySelector('.tabs')!.addEventListener('keydown', (e) => {
    const k = (e as KeyboardEvent).key;
    if (k === 'ArrowRight' || k === 'ArrowLeft') {
      const toTable = $('#tab-map').getAttribute('aria-selected') === 'true';
      selectTab(toTable ? 'table' : 'map');
      $(toTable ? '#tab-table' : '#tab-map').focus();
    }
  });
  $('#table-wrap').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
    if (!b) return;
    if (b.dataset.sort) {
      const k = b.dataset.sort as typeof sortKey;
      if (sortKey === k) sortAsc = !sortAsc;
      else {
        sortKey = k;
        sortAsc = true;
      }
      renderTable();
      ($(`button[data-sort="${k}"]`) as HTMLElement).focus();
    } else if (b.dataset.go) {
      profile.to = b.dataset.go;
      saveProfile();
      update({ announce: true });
      renderTable();
    }
  });
  $('#speak').addEventListener('click', speak);
  window.addEventListener('beforeprint', () => renderTable());
  // Pasting a different share link into the address bar loads that map.
  window.addEventListener('hashchange', () => {
    if (mapCodeFromHash(location.hash)) location.reload();
  });
  update({ bloom: true });
}

boot();
