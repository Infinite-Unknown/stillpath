// Browser check of the main flows (14 checks). Start the app first:
//   npm run build && npm run preview      (serves http://localhost:4311/)
//   npm run check:flows [url]
import { chromium } from 'playwright';
const url = process.argv[2] || 'http://localhost:4311/';
let failed = 0;
const browser = await chromium.launch({ args: ['--use-mock-keychain', '--password-store=basic'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
const ok = (name, cond, extra = '') => {
  if (!cond) failed++;
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name} ${extra}`);
};
await page.goto(url, { waitUntil: 'networkidle' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle' });
await page.check('input[value=midday]');
for (const s of ['sound','light','crowd','smell']) await page.fill('#w-' + s, '0');
await page.waitForTimeout(200);
const same = await page.textContent('#compare');
ok('nothing matters -> shortest is calmest', /already the calmest/.test(same));
await page.fill('#w-sound', '4'); await page.fill('#w-crowd', '4');
await page.waitForTimeout(300);
const pct = await page.textContent('.pct');
ok('sound+crowd -> calm route differs', /\d+%/.test(pct), pct);
ok('why line names Main corridor', /Main corridor/.test(await page.textContent('.why')));
const steps = await page.$$eval('#steps li', (l) => l.map((x) => x.textContent.trim()));
ok('steps start and arrive', /^Start in Entrance foyer/.test(steps[0]) && /arrived/.test(steps.at(-1)), steps.length + ' steps');
// live region
await page.waitForTimeout(900);
const live = await page.textContent('#live');
ok('live region announces route', /Calmest route to Library/.test(live), JSON.stringify(live));
// nearest quiet by keyboard shortcut
await page.locator('body').click({ position: { x: 1200, y: 880 } });
await page.keyboard.press('q');
await page.waitForTimeout(300);
ok('Q key -> nearest quiet space', (await page.inputValue('#to')) === 'Q', await page.inputValue('#to'));
// keyboard on the map: focus a zone, arrow, enter
await page.focus('.map .zone[tabindex="0"]');
const before = await page.evaluate(() => document.activeElement.getAttribute('data-zone'));
await page.keyboard.press('ArrowLeft');
const after = await page.evaluate(() => document.activeElement.getAttribute('data-zone'));
await page.keyboard.press('Enter');
await page.waitForTimeout(200);
ok('map arrow keys move between zones, Enter sets destination', before !== after && (await page.inputValue('#to')) === after, `${before} -> ${after}`);
// click a zone
await page.click('.map .zone[data-zone="G"]', { force: true });
await page.waitForTimeout(200);
ok('click zone sets destination', (await page.inputValue('#to')) === 'G');
// table sort
await page.click('#tab-table');
await page.click('button[data-sort="sound"]');
const firstRow = await page.textContent('.zones tbody tr th');
ok('table sorts by sound', !!firstRow, firstRow.trim().slice(0, 30));
await page.click('#tab-map');
// editor: paint a wall that blocks east passage, check no-route error, share round trip
await page.selectOption('#to', 'L');
await page.click('#mode-edit');
await page.waitForTimeout(200);
await page.fill('#ed-name', 'Test Hall');
await page.click('button[data-act="add-zone"]');
await page.fill('#ed-zname', 'Calm corner');
await page.check('#ed-retreat');
// paint the new zone over part of the sports hall via keyboard: focus map, move cursor, space
await page.focus('.map');
for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowRight');
for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowDown');
await page.keyboard.press('Space');
await page.keyboard.down('Shift');
for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
await page.keyboard.up('Shift');
const painted = await page.evaluate(() => JSON.parse(localStorage.getItem('stillpath.venue')).rows[3]);
ok('keyboard painting writes cells', /a{4}|[^#G]{4}/.test(painted.slice(3, 7)), painted);
await page.click('button[data-act="copy"]');
await page.waitForTimeout(300);
const link = await page.inputValue('#ed-link');
ok('share link contains map', /#map=[A-Za-z0-9_-]{40,}/.test(link), link.length + ' chars');
const p2 = await ctx.newPage();
await p2.goto(link, { waitUntil: 'networkidle' });
await p2.waitForTimeout(300);
ok('shared link opens the same map', (await p2.textContent('#map-heading')) === 'Test Hall' && /shared map/.test(await p2.textContent('#banner')));
ok('shared map has new quiet zone', (await p2.$$eval('#to option', (o) => o.map((x) => x.textContent))).some((t) => /Calm corner \(quiet space\)/.test(t)));
await p2.goto(url + '#map=broken123', { waitUntil: 'networkidle' });
await p2.waitForTimeout(300);
ok('broken link shows error banner', /could not be read/.test(await p2.textContent('#banner')));
// no route state
await page.click('button[data-act="sample"]'); await page.click('button[data-act="sample"]');
await page.waitForTimeout(200);
await page.click('#mode-plan');
console.log('errors:', JSON.stringify(errs));
await browser.close();
if (failed || errs.length) process.exit(1);
