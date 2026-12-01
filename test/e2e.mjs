// End-to-end smoke test in headless Chromium (needs Playwright).  Run: node test/e2e.mjs [--shots dir]
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const shotDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotDir) fs.mkdirSync(shotDir, { recursive: true });

const PORT = 5199;
const server = spawn('node', ['server.js'], { cwd: root, env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));

let failures = 0;
const check = (cond, msg) => { if (cond) console.log('  ok  ', msg); else { console.log('  FAIL', msg); failures++; } };

// A fake Mandarin voice so the audio + listening paths can be exercised headlessly.
const speechMock = () => {
  window.__spoken = [];
  const voice = { lang: 'zh-CN', name: 'Mock Xiaoxiao Online (Natural)', localService: true };
  window.SpeechSynthesisUtterance = function (t) { this.text = t; };
  Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => [voice], addEventListener() {}, cancel() {}, speak(u) { window.__spoken.push(u.text); } }, configurable: true });
};

async function solve(page) {
  // Looks at the current question, answers it correctly, returns the facet or null.
  const plan = await page.evaluate(async () => {
    const H = window.__HT; const q = document.querySelector('.qcard .q'); if (!q) return null;
    const facet = q.querySelector('.q-facet').textContent;
    if (document.querySelector('.qcard .answer')) {
      const c = H.CH.find((x) => x.h === q.querySelector('.prompt-hz').textContent);
      return facet.includes('Pronunciation') ? { type: 'type', text: c.num } : { type: 'type', text: c.readings[0].en[0].replace(/[()]/g, '') };
    }
    if (document.querySelector('.hz-opts')) {
      const gloss = q.querySelector('.prompt-en').textContent;
      const c = H.CH.find((x) => x.gloss === gloss);
      const idx = [...document.querySelectorAll('.hz-opts .opt-h')].findIndex((e) => e.textContent === c.h);
      return { type: 'click', index: idx, sel: '.hz-opts .opt' };
    }
    if (document.querySelector('.py-opts')) {
      await new Promise((r) => setTimeout(r, 300)); // the question plays its audio after 150 ms
      const c = H.CH.find((x) => x.h === window.__spoken[window.__spoken.length - 1]);
      const idx = [...document.querySelectorAll('.py-opts .opt-py')].findIndex((e) => e.textContent === c.py);
      return { type: 'click', index: idx, sel: '.py-opts .opt' };
    }
    return null;
  });
  if (!plan) return null;
  if (plan.type === 'type') { await page.fill('.answer', plan.text); await page.keyboard.press('Enter'); }
  else await page.locator(plan.sel).nth(plan.index).click();
  return plan;
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1000, height: 900 } });
await ctx.addInitScript(speechMock);
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
const shot = async (name) => { if (shotDir) await page.screenshot({ path: path.join(shotDir, name + '.png') }); };

await page.goto(`http://localhost:${PORT}/`);
await page.waitForSelector('.today');
console.log('Home');
const defaults = await page.evaluate(() => window.__HT.Store.state.settings);
check(defaults.newPerDay === 8 && defaults.facets.listen === false && defaults.facets.py && defaults.facets.mean && defaults.facets.rev, 'defaults: 8 new/day, 3 card types, listening is opt-in');
await page.evaluate(() => { window.__HT.Store.state.settings.facets.listen = true; window.__HT.renderHome(); }); // exercise the listening cards too
check((await page.textContent('.today')).includes('to review now'), 'dashboard renders');
check(await page.locator('.hint', { hasText: 'Next up: 的' }).count() === 1, 'next-up shows rank 1 (的)');
await shot('01-home');

console.log('Lesson: study 5 characters');
await page.click('text=Learn new characters');
await page.waitForSelector('.study');
check((await page.textContent('.study .back-hz')).startsWith('的'), 'first lesson card is 的');
check(await page.locator('.study .stroke-svg').count() === 1, 'stroke-order SVG rendered');
check(await page.locator('.study .reading').count() >= 2, 'multiple readings shown for 的');
await page.waitForTimeout(900);
await shot('02-study');
for (let i = 0; i < 4; i++) { await page.keyboard.press('Enter'); await page.waitForTimeout(80); }
check((await page.textContent('.sess-count')) === 'Lesson', 'on lesson card 5');
await shot('03-study-last');
await page.keyboard.press('Enter');
await page.waitForSelector('.qcard');
check((await page.textContent('.sess-count')).startsWith('Quiz'), 'quiz started');

console.log('Lesson: quiz (answer all correctly, plus one deliberate miss)');
let answered = 0, missedOnce = false, facets = new Set();
for (let guard = 0; guard < 80; guard++) {
  if (await page.locator('.card.center-text').count()) break;
  if (await page.locator('.qcard.answered').count()) { await page.keyboard.press('Enter'); await page.waitForTimeout(40); continue; }
  const facet = await page.textContent('.q-facet');
  facets.add(facet.trim());
  if (!missedOnce && facet.includes('Pronunciation')) { // wrong answer: must be asked again
    missedOnce = true;
    await page.fill('.answer', 'zzz9'); await page.keyboard.press('Enter');
    check(await page.locator('.fb.bad').count() === 1, 'wrong pinyin is marked wrong');
    await shot('04-wrong-feedback');
    continue;
  }
  const p = await solve(page);
  if (p) answered++;
  if (!p) { console.log('  (could not solve question)'); break; }
  await page.waitForTimeout(40);
  if (answered === 3) await shot('05-correct-feedback');
}
await page.waitForSelector('.card.center-text');
check((await page.textContent('.card.center-text')).includes('5 new characters learned'), 'lesson completes with 5 characters');
check(facets.size === 4, 'all four card types appeared: ' + [...facets].join(' | '));
const intro = await page.evaluate(() => Object.keys(window.__HT.Store.state.intro).length);
const nCards = await page.evaluate(() => Object.keys(window.__HT.Store.state.cards).length);
check(intro === 5, '5 characters introduced');
check(nCards >= 15 && nCards <= 20, nCards + ' cards created (3-4 per character)');
await shot('06-lesson-done');

console.log('Review: right after a lesson nothing is due; after ~10 minutes the cards are');
await page.click('text=Home');
await page.waitForSelector('.today');
check((await page.textContent('.today .big')) === '0', 'immediately after the lesson: nothing due (spaced, not massed)');
await page.evaluate(() => { const cs = window.__HT.Store.state.cards; for (const k in cs) cs[k].due -= 11 * 60000; window.__HT.renderHome(); });
check((await page.textContent('.today .big')) === '18', '18 learning cards due after "10 minutes"');
await page.click('text=Review 18 cards');
let reviews = 0;
for (let guard = 0; guard < 120; guard++) {
  if (await page.locator('.card.center-text').count()) break;
  if (await page.locator('.rate').count()) { await page.keyboard.press('Enter'); reviews++; await page.waitForTimeout(40); continue; }
  const p = await solve(page);
  if (!p) break;
  if (reviews === 2) await shot('07-review-answered');
}
await page.waitForSelector('.card.center-text', { timeout: 5000 });
check(reviews >= 15, `reviewed ${reviews} cards`);
await page.click('text=Done');
const afterStates = await page.evaluate(() => Object.values(window.__HT.Store.state.cards).map((c) => c.st));
check(afterStates.every((s) => s === 2), 'cards moved on through the learning steps: ' + JSON.stringify([...new Set(afterStates)]));
await shot('08-home-after');

console.log('Persistence');
await page.reload();
await page.waitForSelector('.today');
const stats = await page.evaluate(() => ({ intro: Object.keys(window.__HT.Store.state.intro).length, n: window.__HT.Store.dayStats(Date.now()).n }));
check(stats.intro === 5 && stats.n >= 15, 'progress survives a reload ' + JSON.stringify(stats));

console.log('Browse + detail + settings + help');
await page.click('text=Browse all characters');
await page.waitForSelector('.grid .cell');
check(await page.locator('.grid .cell').count() === 1000, '1000 cells');
await page.fill('.search', 'water');
await page.waitForTimeout(100);
const waterN = await page.locator('.grid .cell').count();
check(waterN > 0 && waterN < 60, `search "water" -> ${waterN} results`);
await page.fill('.search', 'hao');
await page.waitForTimeout(100);
check(await page.locator('.grid .cell-h', { hasText: '好' }).count() === 1, 'search by pinyin finds 好');
await shot('09-browse');
await page.locator('.grid .cell-h', { hasText: '好' }).click();
await page.waitForSelector('.modal');
check((await page.textContent('.modal')).includes('Learn it now'), 'detail modal for unseen character');
await shot('10-detail');
await page.keyboard.press('Escape');
check(await page.locator('.modal').count() === 0, 'Escape closes the modal');
await page.click('text=← Back');
await page.click('text=⚙ Settings');
await page.waitForSelector('.settings');
await shot('11-settings');
await page.fill('.settings input[type=number] >> nth=0', '15');
await page.dispatchEvent('.settings input[type=number] >> nth=0', 'change');
await page.keyboard.press('Escape');
await page.waitForSelector('.today');
check(await page.evaluate(() => window.__HT.Store.state.settings.newPerDay) === 15, 'settings change is saved');
await page.click('text=How it works');
check((await page.textContent('.modal')).includes('FSRS'), 'help modal');
await page.keyboard.press('Escape');

console.log('Export / import');
const exported = await page.evaluate(() => window.__HT.Store.exportJSON());
check(JSON.parse(exported).app === 'hanzi-trainer', 'export produces a backup');
await page.evaluate((txt) => { window.__HT.Store.reset(); window.__HT.Store.importJSON(txt); }, exported);
check(await page.evaluate(() => Object.keys(window.__HT.Store.state.intro).length) === 5, 'import restores progress');

console.log('Mark-as-known + extra lesson');
await page.evaluate(() => window.__HT.renderHome());
await page.click('text=Learn new characters');
await page.waitForSelector('.study');
await page.click('text=I already know this');
await page.waitForSelector('.study');
check((await page.evaluate(() => Object.keys(window.__HT.Store.state.intro).length)) === 6, 'a skipped character is added as known');

console.log('No audio voice => app still works');
const ctx2 = await browser.newContext({ viewport: { width: 420, height: 800 } });
const p2 = await ctx2.newPage();
p2.on('pageerror', (e) => errors.push('pageerror(2): ' + e.message));
await p2.goto(`http://localhost:${PORT}/`);
await p2.waitForSelector('.today');
await p2.evaluate(() => { window.__HT.Store.state.settings.facets.listen = true; });
check((await p2.textContent('.info')).includes('No Mandarin voice'), 'notice shown when no voice is available');
await p2.click('text=Learn new characters');
await p2.waitForSelector('.study');
if (shotDir) await p2.screenshot({ path: path.join(shotDir, '12-mobile-study.png') });
for (let i = 0; i < 5; i++) await p2.keyboard.press('Enter');
await p2.waitForSelector('.qcard');
const f2 = new Set();
for (let guard = 0; guard < 80; guard++) {
  if (await p2.locator('.card.center-text').count()) break;
  if (await p2.locator('.qcard.answered').count()) { await p2.keyboard.press('Enter'); continue; }
  f2.add((await p2.textContent('.q-facet')).trim());
  const plan = await p2.evaluate(() => {
    const H = window.__HT; const q = document.querySelector('.qcard .q');
    if (document.querySelector('.qcard .answer')) { const c = H.CH.find((x) => x.h === q.querySelector('.prompt-hz').textContent); return q.querySelector('.q-facet').textContent.includes('Pronunciation') ? { t: c.num } : { t: c.readings[0].en[0].replace(/[()]/g, '') }; }
    const gloss = q.querySelector('.prompt-en').textContent; const c = H.CH.find((x) => x.gloss === gloss);
    return { i: [...document.querySelectorAll('.hz-opts .opt-h')].findIndex((e) => e.textContent === c.h) };
  });
  if (plan.t !== undefined) { await p2.fill('.answer', plan.t); await p2.keyboard.press('Enter'); } else await p2.locator('.hz-opts .opt').nth(plan.i).click();
}
check(!f2.has('👂 Listening') && f2.size === 3, 'listening cards are skipped without a voice: ' + [...f2].join(' | '));

console.log('Phone + PWA');
const mctx = await browser.newContext({ ...require('playwright').devices['iPhone 13'] });
await mctx.addInitScript(speechMock);
const mp = await mctx.newPage();
mp.on('pageerror', (e) => errors.push('pageerror(mobile): ' + e.message));
mp.on('console', (m) => { if (m.type() === 'error') errors.push('console(mobile): ' + m.text()); });
await mp.goto(`http://localhost:${PORT}/`);
await mp.waitForSelector('.today');
if (shotDir) await mp.screenshot({ path: path.join(shotDir, '30-phone-home.png') });
const manifest = await mp.evaluate(async () => (await fetch('manifest.webmanifest')).json());
check(manifest.display === 'standalone' && manifest.start_url === './' && manifest.name === 'Hanzi Trainer', 'web manifest is served and standalone');
const iconStatus = await mp.evaluate(async (icons) => Promise.all(icons.map(async (i) => { const r = await fetch(i.src); const b = await r.blob(); return [i.src, r.status, b.type, b.size > 1000]; })), manifest.icons);
check(iconStatus.every((x) => x[1] === 200 && x[2] === 'image/png' && x[3]) && manifest.icons.some((i) => i.purpose === 'maskable') && manifest.icons.some((i) => i.sizes === '512x512'), 'icons (192, 512, maskable) are served');
check(await mp.evaluate(() => !!document.querySelector('link[rel=manifest]') && !!document.querySelector('link[rel=apple-touch-icon]') && !!document.querySelector('meta[name=theme-color]')), 'page links manifest, apple-touch-icon and theme-color');
check(await mp.evaluate(() => document.querySelector('meta[name=viewport]').content.includes('viewport-fit=cover')), 'viewport covers notches');
const scope = await mp.evaluate(async () => { const r = await navigator.serviceWorker.ready; return r.scope; });
check(scope === `http://localhost:${PORT}/`, 'service worker registered, scope ' + scope);
await mp.waitForFunction(async () => (await caches.keys()).length > 0 && (await (await caches.open((await caches.keys())[0])).keys()).length >= 10);
const cached = await mp.evaluate(async () => { const c = await caches.open((await caches.keys())[0]); return (await c.keys()).map((r) => new URL(r.url).pathname); });
check(['/data/characters.js', '/data/strokes.js', '/js/app.js', '/style.css', '/index.html'].every((f) => cached.includes(f)), `${cached.length} files precached`);
await mp.reload(); await mp.waitForSelector('.today');
await mctx.setOffline(true);
await mp.reload();
await mp.waitForSelector('.today');
check(await mp.evaluate(() => window.__HT.CH.length) === 1000, 'app loads fully OFFLINE (1000 characters)');
// lesson study works offline incl. stroke data
await mp.click('text=Learn new characters');
await mp.waitForSelector('.study .stroke-svg');
check(true, 'offline lesson renders with stroke-order graphics');
await mctx.setOffline(false);
await mp.click('text=✕ End');
await mp.waitForSelector('.today');

// tone keys on touch screens
await mp.evaluate(() => {
  const H = window.__HT, now = Date.now();
  for (let id = 1; id <= 12; id++) { H.Store.state.intro[id] = now - 5 * 86400000;
    for (const f of ['py', 'mean', 'rev']) { let c = FSRS.rate(FSRS.newCard(), 3, now - 5 * 86400000); c = FSRS.rate(c, 3, now - 5 * 86400000 + 660000); c.due = now - 1000; H.Store.state.cards[id + ':' + f] = c; } }
  H.renderHome();
});
await mp.click('text=/Review \\d+ cards/');
for (let i = 0; i < 40; i++) { await mp.waitForSelector('.q'); if ((await mp.textContent('.q-facet')).includes('Pronunciation')) break; await mp.click("text=I don't know"); await mp.locator('.rate-btn.def').click(); }
check(await mp.locator('.tone-row').isVisible(), 'tone keys are visible on a touch screen');
await mp.locator('.answer').fill('nv');
await mp.locator('.tone-btn.t3').click();
check(await mp.inputValue('.answer') === 'nv3' && (await mp.textContent('.preview')) === 'nǚ', 'tone key appends the tone and the preview shows nǚ');
await mp.locator('.tone-btn.t4').click();
check(await mp.inputValue('.answer') === 'nv4', 'a second tone key replaces the tone');
await mp.locator('.answer').fill('');
await mp.locator('.tone-btn.tu').click();
check(await mp.inputValue('.answer') === 'ü', '"ü" key inserts ü');
check(await mp.evaluate(() => document.activeElement === document.querySelector('.answer')), 'input keeps focus (keyboard stays open)');
check(await mp.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.answer')).fontSize) >= 16), 'input font >= 16px (no iOS zoom)');
check(await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'no horizontal overflow on the phone');
if (shotDir) await mp.screenshot({ path: path.join(shotDir, '31-phone-question.png') });
await mp.locator('.answer').fill('zz'); await mp.keyboard.press('Enter');
await mp.waitForSelector('.rate');
check(await mp.evaluate(() => { const r = document.querySelector('.rate').getBoundingClientRect(); return r.bottom <= window.innerHeight + 1; }), 'rating buttons are on screen without scrolling (sticky)');
if (shotDir) await mp.screenshot({ path: path.join(shotDir, '32-phone-answer.png') });
await mp.close();

await browser.close();
server.kill();
console.log('\nBrowser errors:', errors.length ? errors : 'none');
if (errors.length) failures++;
console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL E2E CHECKS PASSED');
process.exit(failures ? 1 : 0);
