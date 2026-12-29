#!/usr/bin/env node
/* Log page storage safety (js/log.js): saved text that can't be read is never treated as "no trips" and never written
 * over, loading the page writes nothing, and a failed write says so and changes nothing.
 *   node tools/check-log-store.cjs <base> [outDir]
 * Each case runs in its own browser context at 390 wide with a spy on localStorage writes (set, remove, clear).
 *  1. Loading writes nothing to nightbite-log*, and the saved text stays byte for byte the same, for: nothing saved,
 *     a good list (with an old entry that has no lake and a SAMPLE entry), text that isn't JSON, JSON that isn't a list,
 *     a list with a junk item, and broken text that contains "sample":true (the old purge-on-load wiped that to []).
 *  2. Unreadable text: a note explains it, the trip list and the "No trips saved yet" line are hidden, adding a trip,
 *     removing, Clear my trips and opening a backup all leave the saved text untouched and say why.
 *     The form keeps what was typed. "Save the unreadable text" downloads exactly the saved text.
 *  3. Start a new log copies the old text to a nightbite-log-unreadable-* key and reads it back before it resets the
 *     log; if the copy can't be written nothing changes. The kept copy can be saved as a file and new trips save.
 *  4. A write the browser refuses (storage full) is reported, changes nothing and keeps the form filled, for add and remove.
 *  5. Storage the browser won't let the page read ("blocked"): a note says so, no "No trips" line, no crash.
 *  6. A good list still saves one new trip and exports it.
 * Prints PASS/FAIL lines; exit 1 on any FAIL. Analytics blocked (tools/no-analytics.cjs). Its own browser profile.
 */
const fs = require('fs'), path = require('path'), os = require('os');
const PW = require(path.join(__dirname, 'playwright-path.cjs'));
const { chromium } = require(PW);
const na = require(path.join(__dirname, 'no-analytics.cjs'));
const B = (process.argv[2] || 'http://127.0.0.1:8642/night-bite-preview/').replace(/\/?$/, '/');
const OUT = process.argv[3] || fs.mkdtempSync(path.join(os.tmpdir(), 'nb-logstore-'));
fs.mkdirSync(OUT, { recursive: true });
let fails = 0, passes = 0;
function ok(name, cond, info) {
  if (cond) passes++; else fails++;
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (info !== undefined && !cond ? ' :: ' + JSON.stringify(info).slice(0, 400) : ''));
}
const KEY = 'nightbite-log-v1';
const GOOD = [{ id: 'user-1', sample: false, lake: 'hoover', date: '2026-10-30', location: 'Sunbury Road ramp', bait: 'Cut shad', species: 'Channel catfish', disposition: 'Released', notes: 'Wind out of the south' }];
const OLDNOLAKE = { id: 'user-2', sample: false, date: '2024-06-01', location: 'Redbank', bait: 'Nightcrawlers', species: 'Channel catfish', disposition: 'Released', notes: 'Old format trip' };
const SAMPLE = { id: 'sample-1', sample: true, lake: 'hoover', date: '2026-01-01', species: 'Example', location: 'x', bait: 'x', notes: '' };
const CASES = {
  none: null,
  good: JSON.stringify(GOOD.concat([OLDNOLAKE, SAMPLE])),
  notjson: '{not json at all',
  notlist: '{"entries": [1, 2, 3]}',
  junkitem: '[null, {"date":"2026-01-01","species":"Black crappie","lake":"hoover"}]',
  brokensample: '[{"sample":true,"date":"2026-01-01","spec'
};
const SPY = ({ seed }) => {
  if (seed !== null && !sessionStorage.getItem('nb-seeded')) { sessionStorage.setItem('nb-seeded', '1'); localStorage.setItem('nightbite-log-v1', seed); }
  const P = Storage.prototype, set = P.setItem, rem = P.removeItem, clr = P.clear, get = P.getItem;
  const mine = k => /^nightbite-log/.test(String(k));
  window.__w = [];
  P.setItem = function (k, v) {
    if (this === window.localStorage) {
      window.__w.push(['set', String(k)]);
      if (mine(k) && sessionStorage.getItem('nb-fail') === '1') throw new DOMException('full', 'QuotaExceededError');
    }
    return set.call(this, k, v);
  };
  P.removeItem = function (k) { if (this === window.localStorage) window.__w.push(['remove', String(k)]); return rem.call(this, k); };
  P.clear = function () { if (this === window.localStorage) window.__w.push(['clear', '']); return clr.call(this); };
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function () {
    if (this.name === 'kv' && sessionStorage.getItem('nb-fail') === '1' && arguments[1] !== 'history') throw new DOMException('full', 'QuotaExceededError');
    return put.apply(this, arguments);
  };
  P.getItem = function (k) {
    if (this === window.localStorage && mine(k) && sessionStorage.getItem('nb-block') === '1') throw new DOMException('no', 'SecurityError');
    return get.call(this, k);
  };
};
const mineWrites = w => w.filter(x => x[0] === 'clear' || (/^nightbite-log/.test(x[1]) && x[1] !== 'nightbite-log-store-moved'));   // the one-time move marker is expected

(async () => {
  const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: na.args() });
  const errs = [];
  async function open(seed, flags) {
    const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', acceptDownloads: true });
    await na.block(ctx);
    await ctx.addInitScript(require('./log-idb-store.cjs'));   // Slice 2+: trips and trash live in IndexedDB
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(SPY, { seed });
    if (flags) await p.addInitScript(f => { for (const k in f) if (!sessionStorage.getItem('nb-seeded')) sessionStorage.setItem(k, f[k]); }, flags);
    if (flags && flags['nb-block'] === '1') await p.addInitScript(() => { try { Object.defineProperty(window, 'indexedDB', { get() { throw new DOMException('no', 'SecurityError'); } }); } catch (e) {} });   // blocked: neither storage opens
    await p.goto(B + 'log', { waitUntil: 'networkidle' });
    return { ctx, p };
  }
  const stored = p => p.evaluate(async k => { try { return await window.__nbLogStore.raw(k); } catch (e) { return 'THROWS'; } }, KEY);
  const writes = p => p.evaluate(() => window.__w.slice());
  const reset = p => p.evaluate(() => { window.__w = []; });
  const say = (p, id) => p.evaluate(i => { const e = document.getElementById(i); return e && !e.hidden ? e.textContent.trim() : null; }, id);
  const vis = (p, id) => p.evaluate(i => { const e = document.getElementById(i); return !!e && !e.hidden && !!e.offsetParent; }, id);
  const openFold = (p, id) => p.evaluate(i => { document.getElementById(i).open = true; }, id);
  const addTrip = async (p, bait) => {
    await openFold(p, 'add-private');
    await p.fill('#date', '2026-11-02'); await p.selectOption('#location', 'Twin Bridges ramp'); await p.fill('#bait', bait);
    await p.selectOption('#species', 'Black crappie'); await p.selectOption('#disposition', 'Released'); await p.fill('#notes', 'New one');
    await p.click('#trip-form button[type=submit]');
    await p.waitForTimeout(500);   // IndexedDB writes finish asynchronously
  };
  // click a button that downloads, return the file's text (null when nothing downloads)
  const download = async (p, sel, tag) => {
    try {
      const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 3000 }), p.click(sel, { timeout: 3000 })]);
      const f = path.join(OUT, tag + '-' + dl.suggestedFilename()); await dl.saveAs(f);
      return fs.readFileSync(f, 'utf8');
    } catch (e) { return null; }
  };
  const backupFile = path.join(OUT, 'good-backup.json');
  fs.writeFileSync(backupFile, JSON.stringify({ app: 'the-night-bite', kind: 'trip-log', version: 1, entries: GOOD }));

  // 1. loading writes nothing and leaves the saved text alone
  for (const name of Object.keys(CASES)) {
    const { ctx, p } = await open(CASES[name]);
    const w = mineWrites(await writes(p)), now = await stored(p);
    ok('load [' + name + ']: nothing written to the log keys', w.length === 0, w);
    ok('load [' + name + ']: saved text byte for byte the same', now === CASES[name], { now, was: CASES[name] });
    await ctx.close();
  }

  // 2. unreadable text
  for (const name of ['notjson', 'notlist', 'junkitem', 'brokensample']) {
    const raw = CASES[name], { ctx, p } = await open(raw);
    ok('unreadable [' + name + ']: note shown, says can\'t be read', await vis(p, 'log-guard') && /can't be read/.test(await say(p, 'log-guard') || ''), await say(p, 'log-guard'));
    ok('unreadable [' + name + ']: no "No trips saved" line and no list', !(await vis(p, 'log-empty')) && !(await vis(p, 'log-list')));
    await reset(p);
    await addTrip(p, 'Minnows');
    ok('unreadable [' + name + ']: adding a trip is refused, says so', /wasn't saved/.test(await say(p, 'log-save-status') || ''), await say(p, 'log-save-status'));
    ok('unreadable [' + name + ']: the form keeps what was typed', (await p.inputValue('#bait')) === 'Minnows');
    await openFold(p, 'log-backup');
    p.once('dialog', d => d.accept());
    await p.click('#clear-user-entries');
    ok('unreadable [' + name + ']: Clear my trips changes nothing, says so', /Nothing was cleared/.test(await say(p, 'log-save-status') || ''), await say(p, 'log-save-status'));
    await p.setInputFiles('#log-import', backupFile);
    await p.waitForFunction(() => !document.getElementById('log-io-status').hidden, null, { timeout: 5000 }).catch(() => {});
    ok('unreadable [' + name + ']: opening a backup is refused, says why', /can't be read/.test(await say(p, 'log-io-status') || ''), await say(p, 'log-io-status'));
    await p.click('#log-export');
    ok('unreadable [' + name + ']: Save a backup points to the unreadable text', /can't be read/.test(await say(p, 'log-io-status') || ''), await say(p, 'log-io-status'));
    ok('unreadable [' + name + ']: saved text still byte for byte the same after all of that', (await stored(p)) === raw, await stored(p));
    ok('unreadable [' + name + ']: no write to the log keys at all', mineWrites(await writes(p)).length === 0, await writes(p));
    const got = await download(p, '#log-guard button:has-text("Save the unreadable text")', name);
    ok('unreadable [' + name + ']: "Save the unreadable text" downloads exactly the saved text', got === raw, got);
    await ctx.close();
  }

  // 3. start a new log
  {
    const raw = CASES.brokensample, { ctx, p } = await open(raw);
    await p.evaluate(() => sessionStorage.setItem('nb-fail', '1'));
    await p.click('#log-guard button:has-text("Start a new log")');
    await p.click('#log-ask-new-log button:has-text("Start a new log")');
    ok('new log with no room for the copy: nothing changes, says so', (await stored(p)) === raw && /couldn't be copied/.test(await say(p, 'log-save-status') || ''), { now: await stored(p), say: await say(p, 'log-save-status') });
    await p.evaluate(() => sessionStorage.removeItem('nb-fail'));
    await p.click('#log-guard button:has-text("Start a new log")');
    await p.click('#log-ask-new-log button:has-text("Start a new log")');
    await p.waitForTimeout(600);
    const keys = await p.evaluate(() => Object.keys(localStorage).filter(k => k.indexOf('nightbite-log-unreadable-') === 0));
    const copy = keys.length ? await p.evaluate(k => localStorage.getItem(k), keys[0]) : null;
    ok('new log: the old text is kept under its own key, same bytes', keys.length === 1 && copy === raw, { keys, copy });
    ok('new log: the log is now an empty list, "No trips" line shows', (await stored(p)) === '[]' && await vis(p, 'log-empty'), await stored(p));
    ok('new log: a note still offers the kept copy', await vis(p, 'log-guard') && /kept on this phone/.test(await say(p, 'log-guard') || ''), await say(p, 'log-guard'));
    const got2 = await download(p, '#log-guard button:has-text("Save the unreadable copy")', 'copy');
    ok('new log: "Save the unreadable copy" downloads the old bytes', got2 === raw, got2);
    await addTrip(p, 'Minnows');
    const after = JSON.parse(await stored(p) || 'null');
    ok('new log: a new trip saves', Array.isArray(after) && after.length === 1 && after[0].bait === 'Minnows', after);
    await ctx.close();
  }

  // 4. the browser refuses a write
  {
    const raw = JSON.stringify(GOOD), { ctx, p } = await open(raw);
    ok('good list: no note, trip shown', !(await vis(p, 'log-guard')) && (await p.$$eval('#log-list .paper-card', a => a.length)) === 1);
    await p.evaluate(() => sessionStorage.setItem('nb-fail', '1'));
    await addTrip(p, 'Jig');
    ok('storage full: add says it wasn\'t saved', /wasn't saved/.test(await say(p, 'log-save-status') || ''), await say(p, 'log-save-status'));
    ok('storage full: saved text unchanged, form keeps the answers', (await stored(p)) === raw && (await p.inputValue('#bait')) === 'Jig');
    await p.click('#log-list [data-delete]');
    await p.waitForTimeout(600);
    ok('storage full: remove says it wasn\'t removed, trip still there', /wasn't removed/.test(await say(p, 'log-save-status') || '') && (await stored(p)) === raw && (await p.$$eval('#log-list .paper-card', a => a.length)) === 1, await say(p, 'log-save-status'));
    await ctx.close();
  }

  // 5. blocked storage
  {
    const { ctx, p } = await open(null, { 'nb-block': '1' });
    ok('blocked: note says this browser won\'t save trips', await vis(p, 'log-guard') && /won't save trips/.test(await say(p, 'log-guard') || ''), await say(p, 'log-guard'));
    ok('blocked: no "No trips saved" line', !(await vis(p, 'log-empty')));
    await addTrip(p, 'Jig');
    ok('blocked: adding says it wasn\'t saved', /wasn't saved/.test(await say(p, 'log-save-status') || ''), await say(p, 'log-save-status'));
    await ctx.close();
  }

  // 6. a good list still works
  {
    const { ctx, p } = await open(null);
    await addTrip(p, 'Cut shad');
    const list = JSON.parse(await stored(p) || 'null');
    ok('empty phone: a trip saves as one entry, form cleared, list shows it', Array.isArray(list) && list.length === 1 && list[0].bait === 'Cut shad' && (await p.inputValue('#bait')) === '' && (await p.$$eval('#log-list .paper-card', a => a.length)) === 1, list);
    await ctx.close();
  }

  ok('no page errors (the simulated storage-full refusals aside)', !errs.filter(e => e !== 'full').length, errs);
  await br.close();
  console.log(`check-log-store: ${passes} pass, ${fails} fail`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL crashed :: ' + e.message); process.exit(1); });
