import {
  type Venue,
  type Zone,
  type Ratings,
  OUTSIDE,
  SENSES,
  SENSE_LABEL,
  TIMES,
  TIME_LABEL,
  WALL,
  cellAt,
  sampleVenue,
} from './venue';
import { encodeVenue } from './share';

export type Brush = string; // a zone id, WALL or OUTSIDE

export interface EditorApi {
  getVenue(): Venue;
  setVenue(v: Venue, why: string): void;
  announce(msg: string): void;
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export class Editor {
  brush: Brush = WALL;
  selected = '';
  private confirmTimer = 0;

  constructor(private host: HTMLElement, private api: EditorApi) {
    host.addEventListener('click', (e) => this.onClick(e));
    host.addEventListener('change', (e) => this.onChange(e));
    host.addEventListener('input', (e) => this.onInput(e));
  }

  paint(x: number, y: number) {
    const v = this.api.getVenue();
    if (cellAt(v, x, y) === this.brush) return;
    const rows = v.rows.slice();
    rows[y] = rows[y].slice(0, x) + this.brush + rows[y].slice(x + 1);
    this.api.setVenue({ ...v, rows, sample: false }, 'paint');
  }

  render() {
    const v = this.api.getVenue();
    if (!this.selected || !v.zones.some((z) => z.id === this.selected)) this.selected = v.zones[0]?.id ?? '';
    const zone = v.zones.find((z) => z.id === this.selected);
    const brushes: { id: string; label: string; cls: string }[] = [
      { id: WALL, label: 'Wall', cls: 'sw-wall' },
      { id: OUTSIDE, label: 'Erase (outside)', cls: 'sw-outside' },
      ...v.zones.map((z) => ({ id: z.id, label: z.name, cls: 'sw-zone' })),
    ];
    this.host.innerHTML = `
      <section class="block">
        <h2>Edit map</h2>
        <p class="hint">Paint the floor plan, then rate each zone. Click or drag on the map, or focus the map and use arrow keys with Space.</p>
        <label class="field">
          <span class="field-label">Venue name</span>
          <input type="text" id="ed-name" value="${esc(v.name)}" maxlength="60" autocomplete="off">
        </label>
      </section>

      <section class="block" aria-labelledby="brush-heading">
        <h2 id="brush-heading">Brush</h2>
        <div class="brushes" role="radiogroup" aria-labelledby="brush-heading">
          ${brushes
            .map(
              (b) => `<label class="brush">
                <input type="radio" name="brush" value="${esc(b.id)}" ${this.brush === b.id ? 'checked' : ''}>
                <span class="swatch ${b.cls}" aria-hidden="true"></span><span>${esc(b.label)}</span></label>`,
            )
            .join('')}
        </div>
        <button type="button" class="btn btn-quiet btn-small" data-act="add-zone">
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>Add a zone</span>
        </button>
      </section>

      ${
        zone
          ? `<section class="block" aria-labelledby="zone-heading">
        <div class="block-head">
          <h2 id="zone-heading">Zone details</h2>
          <label class="field field-inline">
            <span class="visually-hidden">Zone to edit</span>
            <select id="ed-zone">${v.zones.map((z) => `<option value="${esc(z.id)}" ${z.id === zone.id ? 'selected' : ''}>${esc(z.name)}</option>`).join('')}</select>
          </label>
        </div>
        <label class="field">
          <span class="field-label">Name</span>
          <input type="text" id="ed-zname" value="${esc(zone.name)}" maxlength="40" autocomplete="off">
        </label>
        <label class="check">
          <input type="checkbox" id="ed-retreat" ${zone.retreat ? 'checked' : ''}>
          <span>This is a quiet space people can go to</span>
        </label>
        <table class="ratings">
          <caption>Ratings from 0 (none) to 4 (very strong)</caption>
          <thead><tr><th scope="col">Time</th>${SENSES.map((s) => `<th scope="col">${SENSE_LABEL[s]}</th>`).join('')}</tr></thead>
          <tbody>
            ${TIMES.map(
              (t) => `<tr><th scope="row">${TIME_LABEL[t]}</th>${SENSES.map(
                (s, i) => `<td><select data-rate="${t}:${i}" aria-label="${TIME_LABEL[t]} ${SENSE_LABEL[s].toLowerCase()}">
                  ${[0, 1, 2, 3, 4].map((n) => `<option ${zone.ratings[t][i] === n ? 'selected' : ''}>${n}</option>`).join('')}
                </select></td>`,
              ).join('')}</tr>`,
            ).join('')}
          </tbody>
        </table>
      </section>`
          : ''
      }

      <section class="block" aria-labelledby="share-heading">
        <h2 id="share-heading">Share</h2>
        <p class="hint">The whole map is stored inside the link. Nothing is uploaded.</p>
        <div class="row">
          <button type="button" class="btn btn-primary" data-act="copy">
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>
            <span>Copy share link</span>
          </button>
          <button type="button" class="btn btn-quiet" data-act="print">
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9V4h10v5M7 17H5v-6h14v6h-2M7 14h10v6H7z"/></svg>
            <span>Print sensory guide</span>
          </button>
        </div>
        <label class="field" id="link-field" hidden>
          <span class="field-label">Share link</span>
          <input type="text" id="ed-link" readonly>
        </label>
      </section>

      <section class="block danger" aria-labelledby="danger-heading">
        <h2 id="danger-heading">Start over</h2>
        <div class="row">
          ${zone ? `<button type="button" class="btn btn-danger btn-small" data-act="delete-zone" data-confirm="Delete ${esc(zone.name)}? Click again">Delete this zone</button>` : ''}
          <button type="button" class="btn btn-danger btn-small" data-act="blank" data-confirm="Clear everything? Click again">Blank map</button>
          <button type="button" class="btn btn-danger btn-small" data-act="sample" data-confirm="Replace with the sample? Click again">Load sample</button>
        </div>
      </section>`;
  }

  private updateZone(fn: (z: Zone) => Zone, why: string) {
    const v = this.api.getVenue();
    this.api.setVenue({ ...v, sample: false, zones: v.zones.map((z) => (z.id === this.selected ? fn(z) : z)) }, why);
  }

  private onInput(e: Event) {
    const t = e.target as HTMLInputElement;
    if (t.id === 'ed-name') {
      const v = this.api.getVenue();
      this.api.setVenue({ ...v, sample: false, name: t.value || 'Untitled venue' }, 'name');
    } else if (t.id === 'ed-zname') {
      const name = t.value || 'Unnamed zone';
      this.updateZone((z) => ({ ...z, name, short: undefined }), 'zone-name');
      const sel = CSS.escape(this.selected);
      const lab = this.host.querySelector(`input[name="brush"][value="${sel}"]`)?.parentElement?.lastElementChild;
      if (lab) lab.textContent = name;
      const opt = this.host.querySelector<HTMLOptionElement>(`#ed-zone option[value="${sel}"]`);
      if (opt) opt.textContent = name;
    }
  }

  private onChange(e: Event) {
    const t = e.target as HTMLInputElement | HTMLSelectElement;
    if (t.getAttribute('name') === 'brush') {
      this.brush = t.value;
      if (t.value !== WALL && t.value !== OUTSIDE) {
        this.selected = t.value;
        this.render();
        (this.host.querySelector(`input[name="brush"][value="${CSS.escape(t.value)}"]`) as HTMLElement | null)?.focus();
      }
    } else if (t.id === 'ed-zone') {
      this.selected = t.value;
      this.render();
      (this.host.querySelector('#ed-zone') as HTMLElement | null)?.focus();
    } else if (t.id === 'ed-retreat') {
      this.updateZone((z) => ({ ...z, retreat: (t as HTMLInputElement).checked }), 'retreat');
    } else if (t.dataset.rate) {
      const [time, i] = t.dataset.rate.split(':');
      this.updateZone((z) => {
        const ratings = { ...z.ratings };
        const r = [...ratings[time as keyof Zone['ratings']]] as Ratings;
        r[Number(i)] = Number(t.value);
        ratings[time as keyof Zone['ratings']] = r;
        return { ...z, ratings };
      }, 'rating');
    }
  }

  private needsConfirm(b: HTMLButtonElement): boolean {
    if (b.dataset.armed === '1') return false;
    const label = b.textContent;
    b.dataset.armed = '1';
    b.dataset.label = label ?? '';
    b.textContent = b.dataset.confirm ?? 'Click again to confirm';
    clearTimeout(this.confirmTimer);
    this.confirmTimer = window.setTimeout(() => {
      b.dataset.armed = '';
      b.textContent = b.dataset.label ?? '';
    }, 4000);
    return true;
  }

  private async onClick(e: Event) {
    const b = (e.target as HTMLElement).closest('button[data-act]') as HTMLButtonElement | null;
    if (!b) return;
    const v = this.api.getVenue();
    switch (b.dataset.act) {
      case 'add-zone': {
        const used = new Set(v.zones.map((z) => z.id));
        const id = [...LETTERS].find((c) => !used.has(c));
        if (!id) return this.api.announce('This map already has the most zones it can hold.');
        const zero: Ratings = [0, 0, 0, 0];
        const n = v.zones.length + 1;
        const z: Zone = { id, name: `Zone ${n}`, retreat: false, ratings: { morning: [...zero], midday: [...zero], afternoon: [...zero], evening: [...zero] } as Zone['ratings'] };
        this.selected = id;
        this.brush = id;
        this.api.setVenue({ ...v, sample: false, zones: [...v.zones, z] }, 'add-zone');
        this.api.announce(`Added Zone ${n}. The brush now paints it.`);
        (this.host.querySelector('#ed-zname') as HTMLInputElement | null)?.focus();
        break;
      }
      case 'copy': {
        const code = await encodeVenue(v);
        const url = `${location.origin}${location.pathname}#map=${code}`;
        const field = this.host.querySelector<HTMLElement>('#link-field')!;
        const input = this.host.querySelector<HTMLInputElement>('#ed-link')!;
        field.hidden = false;
        input.value = url;
        let copied = false;
        try {
          await navigator.clipboard.writeText(url);
          copied = true;
        } catch {
          input.select();
        }
        const label = b.querySelector('span');
        if (label) {
          label.textContent = copied ? 'Link copied' : 'Select and copy the link below';
          setTimeout(() => (label.textContent = 'Copy share link'), 2500);
        }
        this.api.announce(copied ? 'Share link copied. The map is inside the link.' : 'Copying was blocked. The link is in the box below, selected.');
        break;
      }
      case 'print':
        window.print();
        break;
      case 'delete-zone': {
        if (this.needsConfirm(b)) return;
        const id = this.selected;
        const rows = v.rows.map((r) => r.split(id).join(OUTSIDE));
        this.api.setVenue({ ...v, sample: false, rows, zones: v.zones.filter((z) => z.id !== id) }, 'delete-zone');
        this.api.announce('Zone deleted. Its cells are now outside the building.');
        break;
      }
      case 'blank': {
        if (this.needsConfirm(b)) return;
        const W = v.rows[0].length;
        const H = v.rows.length;
        const rows = Array.from({ length: H }, (_, y) =>
          Array.from({ length: W }, (_, x) => (y === 0 || x === 0 || y === H - 1 || x === W - 1 ? WALL : OUTSIDE)).join(''),
        );
        const zero: Ratings = [0, 0, 0, 0];
        this.selected = 'A';
        this.brush = 'A';
        this.api.setVenue(
          { v: 1, name: 'Untitled venue', cell: 1.5, rows, zones: [{ id: 'A', name: 'Zone 1', retreat: false, ratings: { morning: [...zero], midday: [...zero], afternoon: [...zero], evening: [...zero] } as Zone['ratings'] }] },
          'blank',
        );
        this.api.announce('Blank map ready. Paint Zone 1 on the grid.');
        break;
      }
      case 'sample': {
        if (this.needsConfirm(b)) return;
        this.api.setVenue(sampleVenue(), 'sample');
        this.api.announce('Sample venue loaded.');
        break;
      }
    }
  }
}
