#!/usr/bin/env node
/* Log Slice 9 (lake tie-ins and Share a trip prefill).
 *   node tools/check-log-tie-ins.cjs <base> [outDir]
 * 390 wide, sources stubbed. Checks: lake page "Your history here" from the local log (trips, last visit, best month,
 * top lure), only the button when there is no log, lake pages never create the IndexedDB database or write storage,
 * "Log a catch here" and "Log with these conditions" open the quick Catch with that lake, Share a trip prefills only
 * the public form fields (no notes, photos, conditions), shows what will be sent, sends nothing until the user submits,
 * and no request carries log content or entry ids.
 * Prints PASS/FAIL lines; exit 1 on any FAIL. Stops itself after 150 s.
 */
const fs = require('fs'), path = require('path'), os = require('os');
const na = require(path.join(__dirname, 'no-analytics.cjs'));
const { chromium } = require(require(path.join(__dirname, 'playwright-path.cjs')));
const POS = process.argv.slice(2).filter(x => !x.startsWith('--'));
const B = (POS[0] || 'http://127.0.0.1:8642/night-bite-preview/').replace(/\/?$/, '/');
const OUT = POS[1] || fs.mkdtempSync(path.join(os.tmpdir(), 'nb-tieins-'));
fs.mkdirSync(OUT, { recursive: true });
let fails = 0, passes = 0;
const ok = (n, c, i) => { if (c) passes++; else fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || i === undefined ? '' : ' :: ' + JSON.stringify(i).slice(0, 700))); };
const errs = [];
setTimeout(() => { console.log('FAIL timed out after 150 s'); process.exit(1); }, 150000).unref();

const T = (id, o) => Object.assign({ id, sample: false, lake: 'alum', date: '2026-10-03', location: 'Main ramp', bait: 'Jig and grub', species: 'Largemouth bass', disposition: 'Released', notes: '' }, o);
const SEED = [
  T('user-tie-a1', { tripId: 'trip-A', count: 2, caughtAt: '2026-10-03T20:10:00-04:00', notes: 'SECRETNOTE fog at the point' }),
  T('user-tie-a2', { tripId: 'trip-A', date: '2026-10-03', bait: 'Jig and grub' }),
  T('user-tie-b1', { tripId: 'trip-B', date: '2026-10-20', bait: 'Crankbait', disposition: 'Kept (1)' }),
  T('user-tie-c1', { tripId: 'trip-C', date: '2026-09-02', bait: 'Jig and grub' }),
  T('user-tie-n1', { tripId: 'trip-N', date: '2026-11-05', noFish: true, disposition: 'No fish', species: '', bait: '' }),
  T('user-tie-h1', { lake: 'hoover', tripId: 'trip-H', date: '2026-10-08', bait: 'Cut shad', species: 'Saugeye', location: 'Sunbury Road ramp' }),
  T('sample-x', { sample: true, bait: 'Sample lure' })
];
const WORDS = ['SECRETNOTE', 'user-tie-', 'trip-A', 'Jig and grub', 'nightbite-log-v1'];

(async () => {
  const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: na.args() });
  async function ctxNew(seed) {
    const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', timezoneId: 'America/New_York' });
    await na.block(ctx);
    await ctx.addInitScript(require(path.join(__dirname, 'log-idb-store.cjs')));
    if (seed) await ctx.addInitScript(list => { if (!sessionStorage.getItem('nb-tie-seed')) { sessionStorage.setItem('nb-tie-seed', '1'); localStorage.setItem('nightbite-log-v1', JSON.stringify(list)); } }, seed);
    const reqs = [];
    ctx.on('request', r => { let body = ''; try { body = r.postData() || ''; } catch (e) {} reqs.push(r.method() + ' ' + r.url() + ' ' + body); });
    await ctx.route(u => /workers\.dev|api\.waterdata\.usgs\.gov|api\.weather\.gov|cwms-data/.test(u.href), r => r.fulfill({ status: 503, body: '{}', headers: { 'access-control-allow-origin': '*' } }));
    return { ctx, reqs };
  }
  const dbs = p => p.evaluate(() => indexedDB.databases().then(d => d.map(x => x.name).sort().join(',')));
  const lsKeys = p => p.evaluate(() => Object.keys(localStorage).sort().join(','));
  const leak = reqs => reqs.filter(r => WORDS.some(w => r.includes(w)) || WORDS.some(w => { try { return decodeURIComponent(r).includes(w); } catch (e) { return false; } }));

  // migrate the seed into IndexedDB by opening the Log once
  async function migrated(seed) {
    const c = await ctxNew(seed);
    const p = await c.ctx.newPage();
    p.on('pageerror', e => errs.push(e.message));
    await p.goto(B + 'log', { waitUntil: 'networkidle' });
    await p.waitForTimeout(1200);
    await p.close();
    return c;
  }

  // ---- lake page, no log at all
  try {
    const { ctx, reqs } = await ctxNew(null);
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
    await p.goto(B + 'alum/', { waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
    ok('no log: lake page shows the Log a catch here button', await p.isVisible('#nb-history .nb-history-log'));
    ok('no log: no history text', !(await p.isVisible('#nb-history .nb-history-body')));
    ok('no log: the button sits under the tonight actions, outside the hidden history', (await p.locator('#nb-history > .nb-history-actions .nb-history-log').count()) === 1 && (await p.locator('.nb-log-conditions').count()) === 0);
    const d = await dbs(p);
    ok('no log: lake page does not create the nightbite-log database', !d.split(',').includes('nightbite-log'), d);
    const k = await lsKeys(p);
    ok('no log: lake page writes no log storage', !k.split(',').some(x => /^nightbite-log/.test(x)), k);
    ok('no log: no request carries log content', leak(reqs).length === 0, leak(reqs));
    await ctx.close();
  } catch (e) { ok('no log: ran without crashing', false, e.message.split('\n')[0]); }

  // ---- browser without indexedDB.databases(): opening must not create the database
  try {
    const { ctx } = await ctxNew(null);
    await ctx.addInitScript(() => { try { Object.defineProperty(IDBFactory.prototype, 'databases', { value: undefined, configurable: true }); } catch (e) {} });
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
    await p.goto(B + 'alum/', { waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
    const st = await p.evaluate(() => new Promise(res => { const r = indexedDB.open('nightbite-log'); let up = false; r.onupgradeneeded = () => { up = true; }; r.onsuccess = () => { const db = r.result; const stores = [...db.objectStoreNames]; db.close(); res({ missingType: typeof indexedDB.databases, created: up, stores }); }; r.onerror = () => res({ error: true }); }));
    ok('no databases(): lake page did not create nightbite-log', st.created === true && st.missingType === 'undefined', st);
    ok('no databases(): only the button shows', await p.isVisible('#nb-history .nb-history-log') && !(await p.isVisible('#nb-history .nb-history-body')));
    await ctx.close();
  } catch (e) { ok('no databases(): ran without crashing', false, e.message.split('\n')[0]); }

  // ---- lake page with a log
  try {
    const { ctx, reqs } = await migrated(SEED);
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
    const before = null;
    await p.goto(B + 'alum/', { waitUntil: 'networkidle' }); await p.waitForTimeout(800);
    const lsBefore = await lsKeys(p);
    await p.waitForTimeout(1200);
    const txt = (await p.locator('#nb-history').innerText()).replace(/\s+/g, ' ');
    // Alum trips: A (2 entries), B, C, N = 4 trips; catches 2+1+1+1 = 5; last Nov 5; October 4 catches; jig and grub 3
    ok('history strip shows for this lake', /Your history here/.test(txt), txt);
    ok('trips and catches for this lake only', /4 fishing trips, 5 catches/.test(txt), txt);
    ok('last visit', /Last visit Nov 5, 2026/i.test(txt), txt);
    ok('best month', /Best month October, 4 catches/i.test(txt), txt);
    ok('top lure', /Top lure or bait Jig and grub, 4 catches/i.test(txt), txt);
    ok('under 10 catches says too few', /too few to call a pattern/.test(txt), txt);
    ok('sample entries not counted', !/Sample lure/.test(txt));
    ok('reading the log writes no storage on the lake page', (await lsKeys(p)) === lsBefore, [lsBefore, await lsKeys(p)]);
    const href = await p.getAttribute('#nb-history .nb-history-log', 'href');
    ok('Log a catch here points at the Log with this lake, no entry id', /^log\?lake=alum#catch$/.test(href), href);
    ok('the second tonight button is gone', (await p.locator('.nb-log-conditions').count()) === 0 && !(await p.content()).includes('Log with these conditions'));
    ok('one Log a catch here button, inside the history strip when there is history', (await p.locator('a[data-nb-log]').count()) === 1 && (await p.locator('#nb-history .nb-history-body .nb-history-log').count()) === 1);
    const dl = await p.evaluate(() => [...document.querySelectorAll('#nb-history .nb-history-dl dt')].map(d => d.textContent + '=' + d.nextElementSibling.textContent));
    ok('strip labels and values are separate', dl.length === 4 && dl[1] === 'Last visit=Nov 5, 2026' && dl[2] === 'Best month=October, 4 catches', dl);
    await p.locator('#nb-history').scrollIntoViewIfNeeded();
    await p.screenshot({ path: path.join(OUT, 'history-alum.png') });
    ok('lake page requests carry no log content', leak(reqs).length === 0, leak(reqs));

    // hoover page shows hoover only
    await p.goto(B + 'hoover/', { waitUntil: 'networkidle' }); await p.waitForTimeout(1800);
    const th = (await p.locator('#nb-history').innerText()).replace(/\s+/g, ' ');
    ok('Hoover page shows only Hoover history', /1 fishing trip, 1 catch/.test(th) && /Cut shad/.test(th), th);

    // follow Log a catch here
    await p.goto(B + 'alum/', { waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
    await p.click('#nb-history .nb-history-log'); await p.waitForLoadState('networkidle'); await p.waitForTimeout(1500);
    const q = await p.evaluate(() => ({ panel: !document.getElementById('log-catch-panel').hidden, lake: document.getElementById('log-quick-lake').value, url: location.href }));
    ok('Log a catch here opens quick Catch with Alum Creek set', q.panel && q.lake === 'alum', q);
    ok('the #catch hash is cleared and no entry id is in the URL', !/user-tie|#catch/.test(q.url), q.url);
    await ctx.close();
  } catch (e) { ok('with log: ran without crashing', false, e.message.split('\n')[0]); }

  // ---- share a trip
  try {
    const { ctx, reqs } = await migrated(SEED);
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
    await p.goto(B + 'log?lake=alum', { waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
    const btn = p.locator('#log-list article[data-id="user-tie-b1"] [data-share-trip]');
    ok('saved entries have a Share a trip button', (await btn.count()) === 1);
    const posts = [];
    p.on('request', r => { if (r.method() !== 'GET') posts.push(r.url()); });
    await btn.click(); await p.waitForTimeout(600);
    const f = await p.evaluate(() => ({ open: document.getElementById('add-trip').open, date: document.getElementById('c-date').value, species: document.getElementById('c-species').value,
      bait: document.getElementById('c-bait').value, keep: document.getElementById('c-keep').value, notes: document.getElementById('c-notes').value, time: document.getElementById('c-time').value,
      prev: document.getElementById('log-share-preview').hidden ? null : document.getElementById('log-share-preview').innerText }));
    ok('Share a trip opens the public form filled with date, species, bait and kept or released', f.open && f.date === '2026-10-20' && f.species === 'Largemouth bass' && f.bait === 'Crankbait' && f.keep === 'Kept (1)', f);
    ok('private notes are not copied', f.notes === '', f.notes);
    ok('preview shows exactly what will be sent', f.prev && /What will be sent/.test(f.prev) && /Crankbait/.test(f.prev) && /Kept \(1\)/.test(f.prev) && /Alum Creek/.test(f.prev) && !/SECRETNOTE/.test(f.prev), f.prev);
    ok('nothing is sent by opening Share a trip', posts.length === 0, posts);
    await p.fill('#c-bait', 'Crankbait, blue'); await p.waitForTimeout(300);
    ok('preview follows edits in the form', /Crankbait, blue/.test(await p.locator('#log-share-preview').innerText()));
    await p.locator('#log-share-preview').scrollIntoViewIfNeeded();
    await p.screenshot({ path: path.join(OUT, 'share-preview.png') });
    // notes on another entry
    await p.click('#log-list article[data-id="user-tie-a1"] [data-share-trip]'); await p.waitForTimeout(500);
    ok('an entry with private notes still leaves Notes empty', (await p.inputValue('#c-notes')) === '' && !/SECRETNOTE/.test(await p.locator('#log-share-preview').innerText()));
    ok('time window from the catch time', (await p.inputValue("#c-time")) === "Dawn / dusk", await p.inputValue('#c-time'));
    ok('share requests carry no log content or ids', leak(reqs).length === 0, leak(reqs));
    await ctx.close();
  } catch (e) { ok('share: ran without crashing', false, e.message.split('\n')[0]); }

  ok('no page errors', !errs.length, errs);
  await br.close();
  console.log('check-log-tie-ins: ' + passes + ' pass, ' + fails + ' fail');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL crashed :: ' + e.message); process.exit(1); });
