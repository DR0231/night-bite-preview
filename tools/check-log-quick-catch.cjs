/* Log Slice 5 quick catch and trips (js/log.js, log.html): the Catch button, species chips, undo, fishing trips and
 * trips with no fish, the Trips tab.
 *   node tools/check-log-quick-catch.cjs <base> [outDir]
 * Checks: the Catch button is at the top of the Log; two taps (Catch, then a species chip) save a catch with count 1 and
 * the remembered kept or released default, with the water and spot of the last entry and the time now; saving works with
 * the network off and sends no request; it works in Red Light Mode with big touch targets; the count and kept or released
 * can be changed right after saving, and kept or released is remembered for the next catch; Undo for a few seconds moves
 * the catch to the trash; Add details opens the existing Edit form, and saving details clears "Add details"; catches join
 * the open "Fishing now" trip, End trip closes it and the next catch starts a new one; a trip with no fish can be logged;
 * old entries without a trip are left as they were and shown grouped by water and day; Logbook and Trips tabs switch and
 * keep the existing ids; trips survive edit, trash and restore, and a .zip and JSON backup round trip to a fresh phone;
 * a v185 style reader still finds every entry in the .zip.
 * Prints PASS/FAIL lines; exit 1 on any FAIL. Analytics blocked (tools/no-analytics.cjs). Its own browser profile.
 */
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');
const na = require(path.join(__dirname, 'no-analytics.cjs'));
const { chromium } = require(require(path.join(__dirname, 'playwright-path.cjs')));
const POS = process.argv.slice(2).filter(x => !x.startsWith('--'));
const B = (POS[0] || 'http://127.0.0.1:8642/night-bite-preview/').replace(/\/?$/, '/');
const OUT = POS[1] || fs.mkdtempSync(path.join(os.tmpdir(), 'nb-logquick-'));
fs.mkdirSync(OUT, { recursive: true });
let fails = 0, passes = 0;
const ok = (n, c, i) => { if (c) passes++; else fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || i === undefined ? '' : ' :: ' + JSON.stringify(i).slice(0, 600))); };
const errs = [];

async function open(b, opts) {
  opts = opts || {};
  const ctx = await b.newContext(Object.assign({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: opts.sw ? 'allow' : 'block', acceptDownloads: true, timezoneId: 'America/New_York' }, opts.ctx || {}));
  await na.block(ctx);
  await ctx.addInitScript(require(path.join(__dirname, 'log-idb-store.cjs')));
  if (opts.red) await ctx.addInitScript(() => { try { localStorage.setItem('nb-a11y', JSON.stringify({ light: 'red' })); } catch (e) {} });
  if (opts.seed) await ctx.addInitScript(seed => { try { if (!localStorage.getItem('nb-quick-seeded')) { localStorage.setItem('nb-quick-seeded', '1'); } } catch (e) {} }, opts.seed);
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(B + 'log', { waitUntil: 'networkidle' });
  await p.waitForTimeout(800);
  return { ctx, p };
}
const trips = p => p.evaluate(async () => JSON.parse((await window.__nbLogStore.raw('nightbite-log-v1')) || '[]'));
const trash = p => p.evaluate(async () => JSON.parse((await window.__nbLogStore.raw('nightbite-log-trash-v1')) || '[]'));
async function quick(p, species) {
  await p.click('#log-catch');
  await p.waitForTimeout(200);
  const chip = p.locator('#log-quick-chips button[data-species="' + species + '"]');
  if (await chip.count()) await chip.first().click();
  else { await p.evaluate(() => { document.getElementById('log-quick-more').open = true; }); await p.locator('#log-quick-chips-more button[data-species="' + species + '"]').first().click(); }
  await p.waitForTimeout(700);
}
async function dl(p, sel, name) {
  await p.evaluate(() => { document.getElementById('log-backup').open = true; });
  const [d] = await Promise.all([p.waitForEvent('download', { timeout: 120000 }), p.click(sel)]);
  const f = path.join(OUT, name); await d.saveAs(f); return f;
}
async function importFile(p, f) {
  await p.evaluate(() => { document.getElementById('log-backup').open = true; document.getElementById('log-io-status').hidden = true; });
  await p.setInputFiles('#log-import', f);
  await p.waitForTimeout(2500);
  const btn = p.locator('#log-io-actions button', { hasText: /^Add/ });
  if (await btn.count()) { await btn.first().click(); await p.waitForTimeout(3000); }
  return p.textContent('#log-io-status');
}
async function formTrip(p, o) {
  await p.evaluate(() => { document.getElementById('add-private').open = true; });
  if (o.date) await p.fill('#date', o.date);
  if (o.spot) await p.selectOption('#location', o.spot);
  await p.fill('#bait', o.bait || 'Jig'); await p.selectOption('#species', o.species || 'Black crappie'); await p.selectOption('#disposition', o.disp || 'Released');
  await p.click('#trip-form button[type=submit]'); await p.waitForTimeout(1200);
}
const box = (p, sel) => p.locator(sel).first().boundingBox();

setTimeout(() => { console.log('FAIL timed out after 120 s'); process.exit(1); }, 120000).unref();
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: na.args() });

  // ---- layout, two taps, grouping ----
  const a = await open(b);
  const p = a.p;
  const lay = await p.evaluate(() => {
    const c = document.getElementById('log-catch'), m = document.getElementById('my-trips');
    return { has: !!c, before: !!(c && m && (c.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING)), top: c ? c.getBoundingClientRect().top + scrollY : -1,
      tabs: [...document.querySelectorAll('#log-tabs [role=tab]')].map(t => t.textContent.trim()), tripsHidden: document.getElementById('log-trips').hidden, mineHidden: document.getElementById('my-trips').hidden,
      ids: ['log-list', 'trip-form', 'log-backup', 'log-trash', 'add-private', 'log-chip'].every(id => !!document.getElementById(id)) };
  });
  const cb = await box(p, '#log-catch');
  ok('Catch button is at the top of the Log, before Your trips, and tall enough for a thumb', lay.has && lay.before && cb && cb.height >= 56, { lay, cb });
  ok('tabs are Logbook, Trips, Stats and Gear, Logbook shows first, existing ids still there', lay.tabs.join('|') === 'Logbook|Trips|Stats|Gear' && lay.tripsHidden && !lay.mineHidden && lay.ids, lay);

  // an older entry from the form, with a spot, so the quick catch takes its water and spot
  await formTrip(p, { spot: 'Twin Bridges ramp', species: 'Walleye' });
  const old0 = await trips(p);
  ok('form entry saved (older style, no trip fields)', old0.length === 1 && !old0[0].tripId, old0);

  await p.click('#log-catch'); await p.waitForTimeout(300);
  const panel = await p.evaluate(() => ({ hidden: document.getElementById('log-catch-panel').hidden, lake: document.getElementById('log-quick-lake').value, spot: document.getElementById('log-quick-spot').value,
    chips: [...document.querySelectorAll('#log-quick-chips button')].map(b => b.textContent), h: Math.min(...[...document.querySelectorAll('#log-quick-chips button')].map(b => b.getBoundingClientRect().height)) }));
  ok('tap 1, Catch: panel opens with the last entry\'s water and spot, species chips at least 48 px tall', !panel.hidden && panel.lake === 'hoover' && panel.spot === 'Twin Bridges ramp' && panel.chips.length > 3 && panel.h >= 48, panel);
  const t0 = Date.now();
  await p.click('#log-quick-chips button[data-species="Saugeye"]'); await p.waitForTimeout(700);
  let L = await trips(p);
  let q = L.find(e => e.quick);
  const todayKey = await p.evaluate(() => { const d = new Date(); const z = n => (n < 10 ? '0' : '') + n; return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); });
  ok('tap 2, a species chip: saved at once, count 1, released by default, last spot, today, time now', !!q && q.species === 'Saugeye' && q.count === 1 && !('fate' in q) && q.disposition === 'Released' && q.location === 'Twin Bridges ramp' && q.lake === 'hoover' && q.date === todayKey && Math.abs(Date.parse(q.caughtAt) - t0) < 60000 && q.needsDetails === true, q);
  const after = await p.evaluate(() => ({ hidden: document.getElementById('log-catch-after').hidden, text: document.getElementById('log-catch-saved').textContent, undo: !document.getElementById('log-catch-undo').hidden, details: !!document.getElementById('log-catch-details'), panel: document.getElementById('log-catch-panel').hidden }));
  ok('after saving: saved note, Undo, Add details, panel closed', !after.hidden && /Saved on this phone/.test(after.text) && /Saugeye/.test(after.text) && after.undo && after.details && after.panel, after);
  const fish = await p.evaluate(() => ({ hidden: document.getElementById('log-fishing').hidden, text: document.getElementById('log-fishing-text').textContent }));
  ok('a "Fishing now" trip starts on the first catch', !fish.hidden && /Fishing now/.test(fish.text) && !!q.tripId, fish);
  const trip1 = q.tripId;

  await p.click('#log-count-plus'); await p.waitForTimeout(500);
  await p.click('#log-fate-kept'); await p.waitForTimeout(500);
  q = (await trips(p)).find(e => e.quick);
  ok('count and kept can be changed right after saving', q.count === 2 && !('fate' in q) && q.disposition === 'Kept (2)', q);
  const cnt = await p.textContent('#log-count');
  ok('the count shown matches', cnt.trim() === '2', cnt);

  await quick(p, 'Walleye');
  L = await trips(p);
  const q2 = L.find(e => e.species === 'Walleye' && e.quick);
  ok('the next catch joins the same fishing trip and remembers kept', !!q2 && q2.tripId === trip1 && !('fate' in q2) && q2.disposition === 'Kept (1)', q2);
  const chips2 = await p.evaluate(() => { document.getElementById('log-catch').click(); return [...document.querySelectorAll('#log-quick-chips button')].map(b => b.textContent).slice(0, 2); });
  ok('last used species are on top of the chips', chips2[0] === 'Walleye' && chips2[1] === 'Saugeye', chips2);
  await p.click('#log-quick-close');

  // undo within a few seconds
  await quick(p, 'Bluegill / sunfish');
  const beforeUndo = (await trips(p)).length;
  await p.click('#log-catch-undo'); await p.waitForTimeout(900);
  L = await trips(p); const T = await trash(p);
  ok('Undo moves the quick catch to the trash', L.length === beforeUndo - 1 && !L.some(e => e.species === 'Bluegill / sunfish') && T.some(e => e.species === 'Bluegill / sunfish' && e.tripId === trip1), { beforeUndo, n: L.length, trash: T.length });
  await quick(p, 'Saugeye');
  await p.waitForTimeout(8600);
  ok('Undo goes away after a few seconds', await p.evaluate(() => document.getElementById('log-catch-undo').hidden));

  // the backup chip stays reachable on the Trips tab
  await p.click('#log-tab-trips'); await p.waitForTimeout(300);
  const chipTrips = await p.evaluate(() => { const c = document.getElementById('log-chip'); const r = c.getBoundingClientRect(); return r.height > 0 && r.width > 0; });
  await p.click('#log-chip'); await p.waitForTimeout(600);
  const chipOpen = await p.evaluate(() => ({ book: !document.getElementById('my-trips').hidden, open: document.getElementById('log-backup').open }));
  ok('the backup chip shows on the Trips tab and opens Backup on the Logbook', chipTrips && chipOpen.book && chipOpen.open, { chipTrips, chipOpen });
  await p.evaluate(() => { document.getElementById('log-backup').open = false; });

  // add details opens the edit form
  await p.click('#log-catch-details'); await p.waitForTimeout(700);
  const ed = await p.evaluate(() => { const f = document.querySelector('#log-list [data-edit-panel]:not([hidden]) form'); return { open: !!f, id: f ? f.closest('.trip-card').getAttribute('data-id') : '', book: !document.getElementById('my-trips').hidden }; });
  const last = (await trips(p)).filter(e => e.species === 'Saugeye' && e.quick).pop();
  ok('Add details opens the existing Edit form for that catch', ed.open && ed.id === last.id && ed.book, ed);
  if (ed.open) {
    const form = p.locator('#log-list [data-edit-panel]:not([hidden]) form');
    await form.locator('[name=bait]').fill('Jig and minnow');
    await form.locator('button[type=submit]').click(); await p.waitForTimeout(1000);
  }
  const edited = (await trips(p)).find(e => e.id === last.id);
  ok('edit keeps the trip fields, and details clear "Add details"', edited && edited.bait === 'Jig and minnow' && edited.tripId === trip1 && edited.quick === true && !edited.needsDetails, edited);

  // trips tab
  await p.click('#log-tab-trips'); await p.waitForTimeout(400);
  const tv = await p.evaluate(() => ({ mine: document.getElementById('my-trips').hidden, trips: document.getElementById('log-trips').hidden, cards: [...document.querySelectorAll('#log-trips-list .log-trip-card')].map(c => c.textContent.replace(/\s+/g, ' ').trim()), sel: document.getElementById('log-tab-trips').getAttribute('aria-selected') }));
  ok('Trips tab shows the fishing trip and the older entry grouped by day, older entry not rewritten', tv.mine && !tv.trips && tv.sel === 'true' && tv.cards.length === 2 && tv.cards.some(t => /Earlier entries, grouped by day/.test(t)) && tv.cards.some(t => /fishing now/.test(t)), tv);
  const oldNow = (await trips(p)).find(e => !e.quick);
  const noCond = e => { const c = Object.assign({}, e); delete c.conditions; return JSON.stringify(c); };   // Slice 6 fills conditions on entries saved from now on
  ok('older entry unchanged', oldNow && noCond(oldNow) === noCond(old0[0]), { oldNow, was: old0[0] });

  // no fish trip
  await p.click('#log-nofish-btn'); await p.waitForTimeout(300);
  await p.fill('#log-nofish-date', '2026-12-20');
  await p.fill('#log-nofish-notes', 'Cold and windy');
  await p.click('#log-nofish-form button[type=submit]'); await p.waitForTimeout(1000);
  const nf = (await trips(p)).find(e => e.noFish);
  ok('a trip with no fish is logged', !!nf && nf.disposition === 'No fish' && nf.date === '2026-12-20' && !!nf.tripId && nf.notes === 'Cold and windy', nf);
  const tv2 = await p.evaluate(() => [...document.querySelectorAll('#log-trips-list .log-trip-card')].map(c => c.textContent.replace(/\s+/g, ' ').trim()));
  ok('the no-fish trip shows on the Trips tab', tv2.some(t => /No fish/.test(t) && /Cold|Dec 20/.test(t)), tv2);

  // end trip
  await p.click('#log-fishing-end'); await p.waitForTimeout(900);
  L = await trips(p);
  const ended = L.filter(e => e.tripId === trip1);
  ok('End trip writes the end time on every catch of that trip', ended.length >= 3 && ended.every(e => !!e.tripEnd) && await p.evaluate(() => document.getElementById('log-fishing').hidden), ended.map(e => e.tripEnd));
  await p.click('#log-tab-logbook');
  await quick(p, 'Crappie'.replace('Crappie', 'Black crappie'));
  const q4 = (await trips(p)).filter(e => e.species === 'Black crappie' && e.quick).pop();
  ok('the next catch after End trip starts a new fishing trip', !!q4 && q4.tripId && q4.tripId !== trip1, q4 && q4.tripId);

  // trash and restore keep trip fields
  const card = p.locator('#log-list .trip-card[data-id="' + q4.id + '"]');
  await card.locator('[data-delete]').click(); await p.waitForTimeout(900);
  const inTrash = (await trash(p)).find(e => e.id === q4.id);
  await p.evaluate(() => { const d = document.getElementById('log-trash'); if (d && d.tagName === 'DETAILS') d.open = true; });
  const rb = p.locator('#log-trash-list button', { hasText: /Restore|Put back/ });
  let restored = null;
  if (await rb.count()) { await rb.first().click(); await p.waitForTimeout(1000); restored = (await trips(p)).find(e => e.id === q4.id); }
  ok('trash keeps the trip fields', !!inTrash && inTrash.tripId === q4.tripId, inTrash);
  ok('restore from the trash brings the trip fields back', !!restored && restored.tripId === q4.tripId && restored.quick === true, restored);

  // backups
  const before = await trips(p);
  const zip = await dl(p, '#log-export', 'quick.zip');
  const json = await dl(p, '#log-export-json', 'quick.json');
  const zd = path.join(OUT, 'zip'); fs.rmSync(zd, { recursive: true, force: true }); fs.mkdirSync(zd);
  cp.execFileSync('python3', ['-c', 'import zipfile,sys;zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])', zip, zd]);
  const man = JSON.parse(fs.readFileSync(path.join(zd, 'manifest.json'), 'utf8'));
  const rows = fs.readFileSync(path.join(zd, 'entries.ndjson'), 'utf8').split('\n').filter(Boolean).map(JSON.parse);
  // what a v185 reader does: every line is a trip row or a history row, and counts match
  const readable = rows.every(r => (r.history === true && typeof r.id === 'string' && Array.isArray(r.versions)) || (r.trip && typeof r.trip === 'object'));
  ok('.zip manifest stays version 2 and every line is a trip or history row an older reader accepts', man.version === 2 && readable && rows.filter(r => r.trip && !r.trash).length === man.counts.entries, { v: man.version, n: rows.length });
  ok('.zip carries the trip fields', rows.some(r => r.trip && r.trip.tripId === trip1 && r.trip.tripEnd) && rows.some(r => r.trip && r.trip.noFish), null);
  const f = await open(b);
  await importFile(f.p, zip);
  const fl = await trips(f.p);
  const key = l => JSON.stringify(l.map(e => JSON.stringify(e)).sort());
  ok('.zip restore on a fresh phone brings every entry back with its trip fields', fl.length === before.length && key(fl) === key(before), { got: fl.length, want: before.length });
  const g = await open(b);
  await importFile(g.p, json);
  const gl = await trips(g.p);
  ok('JSON backup restore on a fresh phone brings every entry back with its trip fields', gl.length === before.length && key(gl) === key(before), { got: gl.length, want: before.length });
  await f.ctx.close(); await g.ctx.close();
  await a.ctx.close();

  // ---- offline ----
  // Load the Log, switch the browser offline, then do the two-tap save and check that saving sends no request.
  // The service worker does not finish installing in this local harness (its install goes redundant), so reloading the
  // page offline from the worker is not checked here.
  let offErr = '', saved = [], reqs = [], o = null;
  try {
    o = await open(b);
    o.p.setDefaultTimeout(15000);
    await o.ctx.setOffline(true);
    o.p.on('request', r => { if (!/^(data|blob):/.test(r.url())) reqs.push(r.url()); });
    await quick(o.p, 'Walleye'); saved = await trips(o.p);
  } catch (e) { offErr = e.message; }
  ok('offline: with the browser offline, two taps save a catch on this phone', !offErr && saved.some(e => e.quick && e.species === 'Walleye'), { offErr, n: saved.length });
  ok('offline: saving sent no request', reqs.length === 0, reqs);
  console.log('NOTE offline reload of the Log from the service worker was not verified in this harness');
  if (o) { try { await o.ctx.setOffline(false); await o.ctx.close(); } catch (e) {} }

  // ---- red light ----
  const r = await open(b, { red: true });
  const rl = await r.p.evaluate(() => document.documentElement.getAttribute('data-light'));
  await quick(r.p, 'Saugeye');
  const rsaved = (await trips(r.p)).some(e => e.quick);
  const sizes = await r.p.evaluate(() => ['#log-catch', '#log-count-plus', '#log-count-minus', '#log-fate-kept', '#log-catch-details'].map(s => { const e = document.querySelector(s); const b = e.getBoundingClientRect(); return [s, Math.round(b.height)]; }));
  const colors = await r.p.evaluate(() => { const e = document.querySelector('#log-quick-chips') ; return getComputedStyle(document.body).backgroundColor; });
  ok('Red Light Mode is on, two taps save, targets stay big', rl === 'red' && rsaved && sizes.every(s => s[1] >= 44), { rl, sizes, colors });
  await r.p.screenshot({ path: path.join(OUT, 'red-light.png') });
  await r.ctx.close();

  ok('no page errors', errs.length === 0, errs);
  await b.close();
  console.log('check-log-quick-catch: ' + passes + ' pass, ' + fails + ' fail');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL crashed :: ' + (e && e.stack || e)); process.exit(1); });
