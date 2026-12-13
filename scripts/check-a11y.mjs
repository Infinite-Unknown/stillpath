// axe-core audit (WCAG 2.0/2.1/2.2 A and AA + best practice) in six states:
// plan, zone table, editor, comfort settings, soft colours, high contrast. Start the app first:
//   npm run build && npm run preview      (serves http://localhost:4311/)
//   npm run check:a11y [url]
import { createRequire } from 'module';
import fs from 'fs';
import { chromium } from 'playwright';
const require = createRequire(import.meta.url);
const axeSrc = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const url = process.argv[2] || 'http://localhost:4311/';
let total = 0;
const browser = await chromium.launch({ args: ['--use-mock-keychain', '--password-store=basic'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
await page.goto(url, { waitUntil: 'networkidle' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle' });
async function audit(label) {
  await page.addScriptTag({ content: axeSrc });
  const r = await page.evaluate(async () => {
    const res = await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] });
    return res.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, help: v.help, t: v.nodes.slice(0, 3).map((n) => n.target.join(' ')) }));
  });
  total += r.length;
  console.log(`== ${label}: ${r.length} violations`);
  for (const v of r) console.log(`  [${v.impact}] ${v.id} x${v.n}: ${v.help} :: ${v.t.join(' | ')}`);
}
await audit('plan');
await page.click('#tab-table'); await page.waitForTimeout(200); await audit('table');
await page.click('#tab-map'); await page.click('#mode-edit'); await page.waitForTimeout(300); await audit('edit');
await page.click('#mode-plan'); await page.click('#comfort-btn'); await page.waitForTimeout(300); await audit('comfort');
for (const c of ['soft', 'contrast']) { await page.check(`input[name=colour][value=${c}]`); await page.waitForTimeout(200); await audit('colour ' + c); }
await page.check('input[name=colour][value=standard]');
console.log('errors:', JSON.stringify(errs));
await browser.close();
if (total || errs.length) process.exit(1);
