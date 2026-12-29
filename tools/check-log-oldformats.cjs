#!/usr/bin/env node
/* Old Log formats (tools/fixtures/log-old, from the git history of js/log.js): every old stored-log shape still loads,
 * and every old backup file still opens, without losing a real trip.
 *   node tools/check-log-oldformats.cjs <base> [outDir]
 * For each stored-log fixture: put it in nightbite-log-v1, open the Log, and check that every non-sample trip in it is
 * shown, that the saved text is not rewritten on load, and that saving a new trip keeps every old trip in storage.
 * For each backup fixture: open it with "Open a backup" and Add, and check that every non-sample trip in the file
 * (entries and trash) is on the phone afterwards, in the log or in the trash.
 * Sample (sample:true) trips are demo rows that every version from Oct 2026 on filtered out on purpose; they are not
 * counted as trips.
 * Prints PASS/FAIL lines; exit 1 on any FAIL. Analytics blocked (tools/no-analytics.cjs).
 */
const fs = require('fs'), path = require('path'), os = require('os');
const PW = require(path.join(__dirname, 'playwright-path.cjs'));
const { chromium } = require(PW);
const na = require(path.join(__dirname, 'no-analytics.cjs'));
const B = (process.argv[2] || 'http://127.0.0.1:8642/night-bite-preview/').replace(/\/?$/, '/');
const OUT = process.argv[3] || fs.mkdtempSync(path.join(os.tmpdir(), 'nb-logold-'));
fs.mkdirSync(OUT, { recursive: true });
const FIX = path.join(__dirname, 'fixtures', 'log-old');
let fails = 0, passes = 0;
function ok(name, cond, info) {
  if (cond) passes++; else fails++;
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (info !== undefined && !cond ? ' :: ' + JSON.stringify(info).slice(0, 600) : ''));
}
const KEY = 'nightbite-log-v1', TK = 'nightbite-log-trash-v1';
const stored = fs.readdirSync(FIX).filter(f => f.startsWith('stored-') && f.endsWith('.json')).sort();
const backups = fs.readdirSync(FIX).filter(f => f.startsWith('backup-') && f.endsWith('.json')).sort();
const tripsOf = arr => (arr || []).filter(e => e && typeof e === 'object' && !e.sample);
function fileTrips(text) {
  const d = JSON.parse(text);
  const list = Array.isArray(d) ? d : d.entries;
  const trash = !Array.isArray(d) && Array.isArray(d.trash) ? d.trash : [];
  return { list: tripsOf(list), trash: tripsOf(trash) };
}
// a trip is "there" when its date and notes match (notes are unique per fixture trip)
const has = (pool, t) => pool.some(e => e && e.date === t.date && (e.notes || '') === (t.notes || ''));

(async () => {
  const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: na.args() });
  const errs = [];
  async function open(seedRaw) {
    const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', acceptDownloads: true });
    await na.block(ctx);
    await ctx.addInitScript(require('./log-idb-store.cjs'));   // Slice 2+: trips and trash live in IndexedDB
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message));
    if (seedRaw !== undefined) await p.addInitScript(([k, raw]) => {
      if (!sessionStorage.getItem('nb-seeded')) { sessionStorage.setItem('nb-seeded', '1'); localStorage.setItem(k, raw); }
    }, [KEY, seedRaw]);
    await p.goto(B + 'log', { waitUntil: 'networkidle' });
    return { ctx, p };
  }
  const rawOf = (p, k) => p.evaluate(k => (k === 'nightbite-log-v1' || k === 'nightbite-log-trash-v1') ? window.__nbLogStore.raw(k) : localStorage.getItem(k), k);
  const listOf = async (p, k) => { const t = await rawOf(p, k); try { return JSON.parse(t || '[]'); } catch (e) { return null; } };

  ok('fixtures found: stored-log shapes and backup files', stored.length >= 4 && backups.length >= 2, { stored, backups });

  for (const f of stored) {
    const raw = fs.readFileSync(path.join(FIX, f), 'utf8');
    const want = tripsOf(JSON.parse(raw));
    try {
      const { ctx, p } = await open(raw);
      await p.click('[data-log-filter="all"]');
      const shownText = await p.evaluate(() => document.getElementById('log-list').textContent);
      const missing = want.filter(t => !shownText.includes(t.notes));
      ok(f + ': every old trip is shown after loading (' + want.length + ')', missing.length === 0, missing);
      ok(f + ': loading does not rewrite the saved text', (await rawOf(p, KEY)) === raw);
      // save a new trip through the form, then check the old trips are still in storage
      await p.evaluate(() => { for (const id of ['add-private']) { const d = document.getElementById(id); if (d) d.open = true; } });
      await p.selectOption('#location', 'Twin Bridges ramp'); await p.fill('#bait', 'Jig'); await p.fill('#trip-form [name="notes"]', 'New trip after the update'); await p.selectOption('#species', 'Largemouth bass'); await p.selectOption('#disposition', 'Released');
      await p.click('#trip-form button[type=submit]');
      await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
      await p.waitForTimeout(500);
      const after = await listOf(p, KEY);
      const lost = want.filter(t => !has(after || [], t));
      const added = (after || []).some(e => e.notes === 'New trip after the update');
      ok(f + ': after saving a new trip, every old trip is still saved' + (added ? '' : ' (new trip was not saved)'), added && lost.length === 0, { added, lost, after });
      await ctx.close();
    } catch (e) { ok(f + ': ran without crashing', false, e.message.split('\n')[0]); }
  }

  for (const f of backups) {
    const text = fs.readFileSync(path.join(FIX, f), 'utf8');
    const { list, trash } = fileTrips(text);
    try {
      const { ctx, p } = await open();
      await p.evaluate(() => { const d = document.getElementById('log-backup'); if (d) d.open = true; });
      await p.setInputFiles('#log-import', path.join(FIX, f));
      const add = p.locator('#log-io-actions button:has-text("Add")');
      await add.first().waitFor({ timeout: 5000 });
      await add.first().click();
      await p.waitForTimeout(500);
      const log = (await listOf(p, KEY)) || [], tr = (await listOf(p, TK)) || [];
      const lostList = list.filter(t => !has(log, t) && !has(tr, t));
      const lostTrash = trash.filter(t => !has(tr, t));
      ok(f + ': every trip in the file is on the phone after Open a backup (' + list.length + ' in the list)', lostList.length === 0, { lostList, log });
      if (trash.length) ok(f + ': every trip in the file\'s trash is in the trash here (' + trash.length + ')', lostTrash.length === 0, { lostTrash, tr });
      await ctx.close();
    } catch (e) { ok(f + ': ran without crashing', false, e.message.split('\n')[0]); }
  }
  // an OLD log.html (from a cache) with the NEW js/log.js: the places for failures, questions, undo and trash are missing, so
  // nothing that changes trips may be wired. The trips still show, the page says to reload, and nothing is written.
  try {
    const raw = fs.readFileSync(path.join(FIX, 'stored-32edfa9b-user-with-lake.json'), 'utf8');
    const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    await na.block(ctx);
    await ctx.addInitScript(require('./log-idb-store.cjs'));   // Slice 2+: trips and trash live in IndexedDB
    await ctx.route(/\/log(\.html)?(\?.*)?$/, async route => {
      const res = await route.fetch(); let html = await res.text();
      html = html.replace(/<div class="log-toast"[\s\S]*?<\/div>/, '').replace(/<details[^>]*id="log-trash"[\s\S]*?<\/details>/, '').replace(/ id="log-save-status"/, '');
      await route.fulfill({ response: res, body: html });
    });
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(([k, r]) => { if (!sessionStorage.getItem('nb-seeded')) { sessionStorage.setItem('nb-seeded', '1'); localStorage.setItem(k, r); } window.__w = []; const P = Storage.prototype, st = P.setItem, rm = P.removeItem; P.setItem = function (a, b) { if (this === window.localStorage) window.__w.push(a); return st.call(this, a, b); }; P.removeItem = function (a) { if (this === window.localStorage) window.__w.push(a); return rm.call(this, a); }; }, [KEY, raw]);
    await p.goto(B + 'log', { waitUntil: 'networkidle' });
    await p.click('[data-log-filter="all"]');
    const want = tripsOf(JSON.parse(raw));
    const shown = await p.evaluate(() => document.getElementById('log-list').textContent);
    ok('old markup + new script: every trip is still shown', want.every(t => shown.includes(t.notes)), want.length);
    ok('old markup + new script: no Remove buttons, Clear and Open a backup are off, the page says to reload', await p.evaluate(() => !document.querySelector('#log-list [data-delete]') && document.getElementById('clear-user-entries').disabled && document.getElementById('log-import-btn').disabled && /out of date\. Reload/.test(document.getElementById('my-trips').textContent)));
    await p.evaluate(() => { const d = document.getElementById('add-private'); if (d) d.open = true; });
    await p.locator('#trip-form').evaluate(f => f.requestSubmit && f.requestSubmit());
    await p.waitForTimeout(500);
    ok('old markup + new script: nothing is written, the saved text is untouched', (await p.evaluate(() => window.__w.filter(k => /^nightbite-log/.test(k) && k !== 'nightbite-log-store-moved'))).length === 0 && (await rawOf(p, KEY)) === raw, await p.evaluate(() => window.__w));
    await ctx.close();
  } catch (e) { ok('old markup + new script: ran without crashing', false, e.message.split('\n')[0]); }
  ok('no page errors', errs.length === 0, errs);
  await br.close();
  console.log(`check-log-oldformats: ${passes} pass, ${fails} fail`);
  process.exit(fails ? 1 : 0);
})();
