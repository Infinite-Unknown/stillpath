// Comfort settings change how the app itself looks and moves. Saved on this device only.

export interface Comfort {
  size: '100' | '115' | '130' | '150';
  font: 'atkinson' | 'dyslexic' | 'system';
  spacing: 'normal' | 'wide';
  motion: 'system' | 'off' | 'on';
  colour: 'standard' | 'soft' | 'contrast';
}

const KEY = 'stillpath.comfort';
const DEFAULTS: Comfort = { size: '100', font: 'atkinson', spacing: 'normal', motion: 'system', colour: 'standard' };

type Opt<K extends keyof Comfort> = { value: Comfort[K]; label: string; hint?: string };
const GROUPS: { key: keyof Comfort; label: string; hint: string; options: Opt<keyof Comfort>[] }[] = [
  {
    key: 'size',
    label: 'Text size',
    hint: 'Makes all text and controls larger.',
    options: [
      { value: '100', label: 'Default' },
      { value: '115', label: 'Large' },
      { value: '130', label: 'Larger' },
      { value: '150', label: 'Largest' },
    ],
  },
  {
    key: 'font',
    label: 'Font',
    hint: 'Pick the letters that are easiest for you to read.',
    options: [
      { value: 'atkinson', label: 'Hyperlegible' },
      { value: 'dyslexic', label: 'OpenDyslexic' },
      { value: 'system', label: 'Your device font' },
    ],
  },
  {
    key: 'spacing',
    label: 'Spacing',
    hint: 'More room between letters, words and lines.',
    options: [
      { value: 'normal', label: 'Normal' },
      { value: 'wide', label: 'Wide' },
    ],
  },
  {
    key: 'motion',
    label: 'Motion',
    hint: 'Animations on the map and buttons.',
    options: [
      { value: 'system', label: 'Follow device' },
      { value: 'off', label: 'Off' },
      { value: 'on', label: 'On' },
    ],
  },
  {
    key: 'colour',
    label: 'Colour',
    hint: 'Softer colours, or stronger contrast. Patterns always show the load.',
    options: [
      { value: 'standard', label: 'Standard' },
      { value: 'soft', label: 'Soft' },
      { value: 'contrast', label: 'High contrast' },
    ],
  },
];

export function loadComfort(): Comfort {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    /* storage blocked: use defaults */
  }
  return { ...DEFAULTS };
}

export function applyComfort(c: Comfort) {
  const d = document.documentElement;
  d.dataset.font = c.font;
  d.dataset.spacing = c.spacing;
  d.dataset.motion = c.motion;
  d.dataset.colour = c.colour;
  d.style.setProperty('--text-scale', String(Number(c.size) / 100));
  const meta = document.querySelector('meta[name="theme-color"]');
  meta?.setAttribute('content', c.colour === 'contrast' ? '#FFFFFF' : '#EEF0EC');
}

export function mountComfort(host: HTMLElement, onChange: (c: Comfort) => void) {
  let c = loadComfort();
  applyComfort(c);
  host.innerHTML = `
    <div class="sheet-head">
      <h2 id="comfort-heading">Comfort settings</h2>
      <button type="button" class="btn btn-icon" popovertarget="comfort" popovertargetaction="hide" aria-label="Close comfort settings">
        <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
      </button>
    </div>
    <p class="hint">These change how Stillpath looks and moves. Saved on this device.</p>
    <form class="comfort-form" id="comfort-form"></form>
    <button type="button" class="btn btn-quiet btn-small" id="comfort-reset">Reset to defaults</button>`;
  const form = host.querySelector<HTMLFormElement>('#comfort-form')!;
  const draw = () => {
    form.innerHTML = GROUPS.map(
      (g) => `
      <fieldset class="opt-group">
        <legend>${g.label}</legend>
        <p class="hint" id="h-${g.key}">${g.hint}</p>
        <div class="seg seg-wrap">
          ${g.options
            .map(
              (o) => `<label class="seg-item ${g.key === 'font' ? `font-sample-${o.value}` : ''}">
                <input type="radio" name="${g.key}" value="${o.value}" ${c[g.key] === o.value ? 'checked' : ''} aria-describedby="h-${g.key}">
                <span>${o.label}</span></label>`,
            )
            .join('')}
        </div>
      </fieldset>`,
    ).join('');
  };
  draw();
  form.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    c = { ...c, [t.name]: t.value } as Comfort;
    try {
      localStorage.setItem(KEY, JSON.stringify(c));
    } catch {
      /* ignore */
    }
    applyComfort(c);
    onChange(c);
  });
  host.querySelector('#comfort-reset')!.addEventListener('click', () => {
    c = { ...DEFAULTS };
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
    applyComfort(c);
    draw();
    onChange(c);
  });
  // Return focus to the opener when the sheet closes.
  host.addEventListener('toggle', (e) => {
    const ev = e as ToggleEvent;
    if (ev.newState === 'open') {
      const btn = document.getElementById('comfort-btn');
      btn?.setAttribute('aria-expanded', 'true');
      (form.querySelector('input:checked') as HTMLElement | null)?.focus();
    } else {
      const btn = document.getElementById('comfort-btn');
      btn?.setAttribute('aria-expanded', 'false');
      btn?.focus();
    }
  });
}
