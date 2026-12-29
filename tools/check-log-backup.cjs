#!/usr/bin/env node
/* Log backup status, "Test my backup" and persist() (js/log.js).
 *   node tools/check-log-backup.cjs <base> [outDir]
 * Each case runs in its own browser context at 390 wide. Cases:
 *  1. "Save a backup" says the file was created, never "Saved": the page can't know the file reached the disk. It records
 *     "file created" in its own small key (nightbite-log-backup-v1) and does not mark the backup as checked.
 *  2. The status line counts trips (log and trash) that are not in a checked backup, not days. Before any test it says
 *     none is checked yet.
 *  3. "Test my backup" lets the user pick a file and says whether every current trip, including the trash, is in it. It
 *     saves no trips. A passing test marks the backup as checked; a failing one does not, and names how many are missing.
 *     A file that isn't a backup is refused. Copies count: two identical trips need two in the file.
 *  4. Trips added or removed after a passing test change the count. The checked record survives a reload.
 *  5. An unreadable status key is never overwritten and is reported; the trips are untouched.
 *  6. persist(): nothing is asked on page load. After the first saved trip (or a tap on the button) the browser is asked,
 *     and the answer is shown plainly (kept / not kept / can't say), never as a guarantee.
 * Prints PASS/FAIL lines; exit 1 on any FAIL. Analytics blocked (tools/no-analytics.cjs). Its own browser profile.
 */
const fs = require('fs'), path = require('path'), os = require('os');
const PW = require(path.join(__dirname, 'playwright-path.cjs'));
const { chromium } = require(PW);
const na = require(path.join(__dirname, 'no-analytics.cjs'));
const B = (process.argv[2] || 'http://127.0.0.1:8642/night-bite-preview/').replace(/\/?$/, '/');
const OUT = process.argv[3] || fs.mkdtempSync(path.join(os.tmpdir(), 'nb-logbackup-'));
fs.mkdirSync(OUT, { recursive: true });
let fails = 0, passes = 0;
function ok(name, cond, info) {
  if (cond) passes++; else fails++;
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (info !== undefined && !cond ? ' :: ' + JSON.stringify(info).slice(0, 500) : ''));
}
const LK = 'nightbite-log-v1', TK = 'nightbite-log-trash-v1', BK = 'nightbite-log-backup-v1';
const T = (id, o) => Object.assign({ id, sample: false, lake: 'hoover', date: '2026-10-30', location: 'Sunbury Road ramp', bait: 'Cut shad', species: 'Channel catfish', disposition: 'Released', notes: 'Wind out of the south' }, o || {});
const T1 = () => T('user-1'), T2 = () => T('user-2', { species: 'Black crappie', bait: 'Jig', date: '2026-11-01' }), T3 = () => T('user-3', { species: 'Walleye', bait: 'Minnow', date: '2026-11-03' });
const tr = (e, at) => Object.assign({}, e, { trashedAt: at || '2026-11-02T12:00:00.000Z' });
const file = (entries, extra) => JSON.stringify(Object.assign({ app: 'the-night-bite', kind: 'trip-log', version: 1, entries }, extra || {}));

const INIT = ({ list, trash, backup, rawBackup, persist, moved }) => {
  if (!sessionStorage.getItem('nb-seeded')) {
    sessionStorage.setItem('nb-seeded', '1');
    if (list) localStorage.setItem('nightbite-log-v1', JSON.stringify(list));
    if (moved) { localStorage.setItem('nightbite-log-store-moved', '1'); window.__nbNoIdb = true; }
  // "moved" means the trips were moved to IndexedDB but this page can't open it: only then is the localStorage copy stale
  if (window.__nbNoIdb || sessionStorage.getItem('nb-no-idb') === '1') { sessionStorage.setItem('nb-no-idb', '1'); try { Object.defineProperty(window, 'indexedDB', { get() { throw new DOMException('no', 'SecurityError'); } }); } catch (e) {} }
    if (trash) localStorage.setItem('nightbite-log-trash-v1', JSON.stringify(trash));
    if (rawBackup != null) localStorage.setItem('nightbite-log-backup-v1', rawBackup); else if (backup) localStorage.setItem('nightbite-log-backup-v1', JSON.stringify(backup));
  }
  // fake the Storage API's persist / persisted so the answer is known
  window.__persistCalls = 0;
  const mode = persist || 'none';
  try {
    Object.defineProperty(navigator, 'storage', { configurable: true, value: {
      persist: () => { window.__persistCalls++; return mode === 'reject' ? Promise.reject(new Error('no')) : Promise.resolve(mode === 'granted'); },
      persisted: () => Promise.resolve(mode === 'granted')
    } });
  } catch (e) { /* ignore */ }
  const P = Storage.prototype, set = P.setItem;
  window.__w = [];
  P.setItem = function (k, v) { if (this === window.localStorage && /^nightbite-log/.test(String(k))) window.__w.push(['set', String(k)]); return set.call(this, k, v); };
};

(async () => {
  const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: na.args() });
  const errs = [];
  async function open(o) {
    const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', acceptDownloads: true, timezoneId: 'America/New_York' });
    await na.block(ctx);
    await ctx.addInitScript(require('./log-idb-store.cjs'));   // Slice 2+: trips and trash live in IndexedDB
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(INIT, o || {});
    await p.goto(B + 'log', { waitUntil: 'networkidle' });
    return { ctx, p };
  }
  const get = (p, k) => p.evaluate(k => (k === 'nightbite-log-v1' || k === 'nightbite-log-trash-v1') ? window.__nbLogStore.list(k) : (() => { if (k === 'nightbite-log-v1' || k === 'nightbite-log-trash-v1') return window.__nbLogStore.list(k); const t = localStorage.getItem(k); return t === null ? null : JSON.parse(t); })(), k);
  const raw = (p, k) => p.evaluate(k => (k === 'nightbite-log-v1' || k === 'nightbite-log-trash-v1') ? window.__nbLogStore.raw(k) : localStorage.getItem(k), k);
  const writes = p => p.evaluate(() => window.__w.map(x => x[0] + ':' + x[1]));
  const clearW = p => p.evaluate(() => { window.__w.length = 0; });
  const txt = (p, id) => p.evaluate(i => { const e = document.getElementById(i); return !e || e.hidden ? '' : e.textContent.replace(/\s+/g, ' ').trim(); }, id);
  const openAll = p => p.evaluate(() => { for (const id of ['log-backup', 'log-trash', 'add-private']) { const d = document.getElementById(id); if (d) d.open = true; } });
  async function dl(p, sel, tag) {
    const [d] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }), p.click(sel, { timeout: 5000 })]);
    const f = path.join(OUT, tag + '-' + d.suggestedFilename()); await d.saveAs(f); return f;
  }
  async function addTrip(p, sp) {
    await openAll(p);
    await p.selectOption('#location', 'Twin Bridges ramp'); await p.fill('#bait', 'Jig'); await p.selectOption('#species', sp); await p.selectOption('#disposition', 'Released');
    await p.click('#trip-form button[type=submit]');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
  }
  async function runCase(name, fn) { try { await fn(); } catch (e) { ok(name + ': ran without crashing', false, e.message.split('\n')[0]); } }
  const STATUS = 'log-backup-status';

  await runCase('created', async () => {
    const { ctx, p } = await open({ list: [T1(), T2()] });
    await openAll(p);
    const before = await txt(p, STATUS);
    ok('before any backup, the status says no backup is checked yet, and counts trips not in one', /2 trips/.test(before) && /not in a checked backup|no backup/i.test(before), before);
    const f = await dl(p, '#log-export-json', 'created');
    const io = await txt(p, 'log-io-status');
    ok('Save a backup says the file was created, not that it was saved', /created/i.test(io) && !/\bSaved\b/.test(io), io);
    const st = await get(p, BK);
    ok('the status key records the file as created, and not as checked', st && st.created && typeof st.created.at === 'string' && !st.checked, st);
    const after = await txt(p, STATUS);
    ok('creating a file does not lower the count of trips not in a checked backup', /2 trips/.test(after) && /not checked|not in a checked/i.test(after), after);
    await ctx.close();
  });

  await runCase('test', async () => {
    const { ctx, p } = await open({ list: [T1(), T2()], trash: [tr(T3())] });
    await openAll(p);
    const good = await dl(p, '#log-export-json', 'good');
    const l0 = await raw(p, LK), t0 = await raw(p, TK);
    await clearW(p);
    await p.setInputFiles('#log-test-input', good);
    await p.waitForFunction(() => /checked|missing|not in/i.test(document.getElementById('log-backup-status').textContent + document.getElementById('log-test-status').textContent), null, { timeout: 5000 }).catch(() => {});
    const res = (await txt(p, 'log-test-status')) + ' | ' + (await txt(p, STATUS));
    ok('Test my backup on the backup just made: every trip, trash included, is in it', /all 3 trips|every trip/i.test(res) && /checked/i.test(res), res);
    const st = await get(p, BK);
    ok('a passing test marks the backup as checked', st && st.checked && typeof st.checked.at === 'string', st);
    ok('Test my backup saves no trips', await raw(p, LK) === l0 && await raw(p, TK) === t0, await writes(p));
    const s2 = await txt(p, STATUS);
    ok('after a passing test: 0 trips not in a checked backup', /0 trips|every trip|all .*trips are in a checked backup|no trips are missing/i.test(s2) && !/[1-9]\d* trips? (is|are) not in a checked backup/.test(s2), s2);
    await p.reload({ waitUntil: 'networkidle' }); await openAll(p);
    ok('the checked record survives a reload', /checked/i.test(await txt(p, STATUS)) && (await get(p, BK)).checked, await txt(p, STATUS));
    // add a trip: the count goes up
    await addTrip(p, 'Bluegill / sunfish');
    const s3 = await txt(p, STATUS);
    ok('a trip added after the test is counted as not in a checked backup', /1 trip is not in a checked backup/.test(s3), s3);
    await ctx.close();

    // failing test: a file missing one trip
    const b = await open({ list: [T1(), T2()], trash: [tr(T3())] });
    await openAll(b.p);
    const partial = path.join(OUT, 'partial.json'); fs.writeFileSync(partial, file([T1(), T2()]));
    await b.p.setInputFiles('#log-test-input', partial);
    await b.p.waitForFunction(() => /not in|missing/i.test(document.getElementById('log-test-status').textContent), null, { timeout: 5000 }).catch(() => {});
    const fr = await txt(b.p, 'log-test-status');
    ok('a file without the trashed trip fails the test and says 1 is missing', /1 trip/.test(fr) && /not in|missing/i.test(fr), fr);
    ok('a failing test does not mark the backup as checked', !(await get(b.p, BK) || {}).checked, await get(b.p, BK));
    const junk = path.join(OUT, 'junk.json'); fs.writeFileSync(junk, 'not json');
    await b.p.setInputFiles('#log-test-input', []); await b.p.setInputFiles('#log-test-input', junk);
    await b.p.waitForTimeout(600);
    ok('a file that isn\'t a backup is refused and changes nothing', /isn't a Night Bite backup/.test(await txt(b.p, 'log-test-status')) && !(await get(b.p, BK) || {}).checked, await txt(b.p, 'log-test-status'));
    await b.ctx.close();

    // copies: two identical trips on the phone, one in the file
    const c = await open({ list: [T1(), T1()] });
    await openAll(c.p);
    const one = path.join(OUT, 'one.json'); fs.writeFileSync(one, file([T1()]));
    await c.p.setInputFiles('#log-test-input', one);
    await c.p.waitForFunction(() => /not in|missing/i.test(document.getElementById('log-test-status').textContent), null, { timeout: 5000 }).catch(() => {});
    ok('copies count: two identical trips need two in the file', /1 trip/.test(await txt(c.p, 'log-test-status')), await txt(c.p, 'log-test-status'));
    await c.ctx.close();
  });

  await runCase('removed after test', async () => {
    const { ctx, p } = await open({ list: [T1(), T2()] });
    await openAll(p);
    const good = await dl(p, '#log-export-json', 'good2');
    await p.setInputFiles('#log-test-input', good);
    await p.waitForTimeout(700);
    await p.click('#log-list article[data-id="user-1"] [data-delete]');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    const s = await txt(p, STATUS);
    ok('a trip moved to the trash after the test is still counted as backed up (it is in the file)', /0 trips|every trip|all/i.test(s) && !/[1-9]\d* trips? (is|are) not in a checked backup/.test(s), s);
    await ctx.close();
  });

  await runCase('unreadable status', async () => {
    const { ctx, p } = await open({ list: [T1()], rawBackup: '{broken' });
    await openAll(p);
    ok('loading writes nothing over an unreadable status key', await raw(p, BK) === '{broken' && (await writes(p)).every(w => w === 'set:nightbite-log-store-moved'), await writes(p));
    const s = await txt(p, STATUS);
    ok('the status says it can\'t read its own record, and does not claim a checked backup', /can't be read/i.test(s) && !/checked backup on/i.test(s), s);
    await dl(p, '#log-export-json', 'unread');
    ok('creating a file leaves the unreadable status text alone', await raw(p, BK) === '{broken');
    const good = path.join(OUT, 'good3.json'); fs.writeFileSync(good, file([T1()]));
    await p.setInputFiles('#log-test-input', good);
    await p.waitForTimeout(700);
    ok('a passing test leaves it alone too, and says so', await raw(p, BK) === '{broken' && /can't be read|not recorded/i.test((await txt(p, 'log-test-status')) + (await txt(p, STATUS))), { s: await txt(p, 'log-test-status'), st: await raw(p, BK) });
    await ctx.close();
  });


  await runCase('review fixes', async () => {
    // unreadable trash: a test can't mark the backup checked
    const u = await open({ list: [T1(), T2()] });
    await u.p.evaluate(k => window.__nbLogStore.write(k, '{broken'), TK);   // the trash lives in IndexedDB now
    await u.p.reload({ waitUntil: 'networkidle' });
    await openAll(u.p);
    const f = path.join(OUT, 'r1.json'); fs.writeFileSync(f, file([T1(), T2()]));
    await u.p.setInputFiles('#log-test-input', f);
    await u.p.waitForTimeout(700);
    const m = await txt(u.p, 'log-test-status');
    ok('unreadable trash: the test says it can\'t be checked and does not record checked', /can't be checked/.test(m) && !/This backup is checked/.test(m) && !(await get(u.p, BK) || {}).checked, { m, st: await get(u.p, BK) });
    await u.ctx.close();

    // a newer file version is refused by the test, like Open a backup
    const v = await open({ list: [T1()] });
    await openAll(v.p);
    const nv = path.join(OUT, 'v2.json'); fs.writeFileSync(nv, file([T1()], { version: 2 }));
    await v.p.setInputFiles('#log-test-input', nv);
    await v.p.waitForTimeout(700);
    ok('a backup from a newer version is refused by Test my backup and not recorded', /newer version/.test(await txt(v.p, 'log-test-status')) && !(await get(v.p, BK) || {}).checked, await txt(v.p, 'log-test-status'));
    await v.ctx.close();

    // a trash copy kept from unreadable text is not in any backup
    const k = await open({ list: [T1()] });
    await k.p.evaluate(() => localStorage.setItem('nightbite-log-trash-unreadable-1', '{old trash'));
    await openAll(k.p);
    const kf = path.join(OUT, 'k.json'); fs.writeFileSync(kf, file([T1()]));
    await k.p.setInputFiles('#log-test-input', kf);
    await k.p.waitForTimeout(700);
    const km = (await txt(k.p, 'log-test-status')) + ' | ' + (await txt(k.p, 'log-backup-status'));
    ok('a kept copy of unreadable text: the test does not mark checked, and the status says it is not in any backup', /can't be checked/.test(km) && /not in any backup/.test(km) && !(await get(k.p, BK) || {}).checked, km);
    await k.ctx.close();

    // the status record stays small: it stores a short hash, not the trip text
    const big = await open({ list: [T('user-b', { notes: 'x'.repeat(480) })] });
    await openAll(big.p);
    const bf = path.join(OUT, 'big.json'); fs.writeFileSync(bf, file([T('user-b', { notes: 'x'.repeat(480) })]));
    await big.p.setInputFiles('#log-test-input', bf);
    await big.p.waitForTimeout(700);
    const rec = await raw(big.p, BK);
    ok('the checked record is small (no trip text in it)', rec && rec.length < 200 && !/xxxx/.test(rec), rec && rec.length);
    await big.ctx.close();

    // another tab writes only the backup status key: this tab keeps its Undo this import
    const t = await open({ list: [T1()] });
    const imp = path.join(OUT, 'imp.json'); fs.writeFileSync(imp, file([T2()]));
    await openAll(t.p);
    await t.p.setInputFiles('#log-import', imp);
    await t.p.click('#log-io-actions button:has-text("Add 1 trip")', { timeout: 5000 });
    await t.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await t.p.waitForSelector('#log-io-actions button:has-text("Undo this import")', { timeout: 3000 });
    const page2 = await t.ctx.newPage();
    await page2.goto(B + 'log', { waitUntil: 'networkidle' });
    await page2.evaluate(k => localStorage.setItem(k, JSON.stringify({ v: 1, created: { at: new Date().toISOString(), name: 'x.json' } })), BK);
    await t.p.waitForTimeout(400);
    ok('another tab writing only the backup status keeps Undo this import, and shows no "log changed" note', await t.p.$('#log-io-actions button:has-text("Undo this import")') !== null && !/changed in another tab/.test(await txt(t.p, 'log-save-status')));
    await t.ctx.close();

    // the test result line goes away once the trips change
    const c = await open({ list: [T1()] });
    await openAll(c.p);
    const cf = path.join(OUT, 'c.json'); fs.writeFileSync(cf, file([T1()]));
    await c.p.setInputFiles('#log-test-input', cf);
    await c.p.waitForTimeout(700);
    const shownBefore = /checked/.test(await txt(c.p, 'log-test-status'));
    await c.p.click('#log-list article[data-id="user-1"] [data-delete]');
    await c.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('the test result line is hidden after the trips change', shownBefore && (await txt(c.p, 'log-test-status')) === '', { shownBefore, after: await txt(c.p, 'log-test-status') });
    await c.ctx.close();
  });

  await runCase('persist', async () => {
    const { ctx, p } = await open({ list: [], persist: 'granted' });
    await openAll(p);
    ok('nothing asks the browser to keep storage on page load', (await p.evaluate(() => window.__persistCalls)) === 0);
    await addTrip(p, 'Bluegill / sunfish');
    await p.waitForTimeout(500);
    ok('after the first saved trip the browser is asked once', (await p.evaluate(() => window.__persistCalls)) === 1, await p.evaluate(() => window.__persistCalls));
    const s = await txt(p, 'log-persist');
    ok('granted: says the browser agreed to try to keep the trips, and that it is not a backup', /agreed|will try/i.test(s) && /not a backup/i.test(s), s);
    await addTrip(p, 'Largemouth bass');
    await p.waitForTimeout(400);
    ok('it does not ask again on every save', (await p.evaluate(() => window.__persistCalls)) === 1, await p.evaluate(() => window.__persistCalls));
    await ctx.close();

    const d = await open({ list: [T1()], persist: 'denied' });
    await openAll(d.p);
    await d.p.click('#log-persist-btn');
    await d.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await d.p.waitForTimeout(500);
    const s2 = await txt(d.p, 'log-persist');
    ok('not granted, after a tap: says the browser did not agree, and to keep a backup file', /did not|didn't|not agree/i.test(s2) && /backup/i.test(s2), s2);
    await d.ctx.close();

    const n = await open({ list: [T1()], persist: 'none' });
    await n.p.evaluate(() => { Object.defineProperty(navigator, 'storage', { configurable: true, value: undefined }); });
    await openAll(n.p);
    await n.p.click('#log-persist-btn');
    await n.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await n.p.waitForTimeout(400);
    ok('no Storage API: says it can\'t tell, no crash', /can't tell|cannot tell/i.test(await txt(n.p, 'log-persist')), await txt(n.p, 'log-persist'));
    await n.ctx.close();
  });

  // review: a trip with no id (or an id the file reader would change) must still pass Test my backup on its own backup file
  await runCase('ids', async () => {
    const N = o => { const e = T('x', o); delete e.id; return e; };
    const { ctx, p } = await open({ list: [N({ species: 'Gar' }), N({ species: 'Gar' }), T('user 5!', { species: 'Carp' }), T(101, { species: 'Bowfin', bait: 'Worm' }), T1()] });
    await openAll(p);
    const f = await dl(p, '#log-export-json', 'ids');
    const ids = JSON.parse(fs.readFileSync(f, 'utf8')).entries.map(e => e.id);
    ok('the backup file gives every trip its own id of a shape the file reader keeps', new Set(ids).size === 5 && ids.every(i => typeof i === 'string' && /^[\w-]{1,100}$/.test(i)), ids);
    await clearW(p);
    await p.setInputFiles('#log-test-input', f);
    await p.waitForTimeout(700);
    ok('Test my backup passes on that file (no-id, odd-id and numeric-id trips)', /This backup is checked/.test(await txt(p, 'log-test-status')), await txt(p, 'log-test-status'));
    await ctx.close();

    const q = await open({ list: [T(101, { species: 'Catfish' })] });
    await openAll(q.p);
    const g = file([T('101', { species: 'Bass', bait: 'Jig', date: '2026-11-04' })]);
    const gf = path.join(OUT, 'num.json'); fs.writeFileSync(gf, g);
    await q.p.setInputFiles('#log-import', gf);
    await q.p.locator('#log-io-actions button:has-text("Add")').first().click();
    await q.p.waitForTimeout(500);
    const after = await get(q.p, LK);
    ok('a numeric id 101 and an imported "101" are told apart', new Set(after.map(e => String(e.id))).size === 2, after.map(e => e.id));
    await q.p.locator('#log-list article:has-text("Bass") [data-delete]').first().click();
    await q.p.waitForTimeout(600);
    const l2 = await get(q.p, LK), t2 = await get(q.p, TK);
    ok('Remove on the imported trip leaves the other one in the log', l2.length === 1 && l2[0].species === 'Catfish' && t2.length === 1 && t2[0].species === 'Bass', { l2: l2.map(e => e.species), t2: (t2 || []).map(e => e.species) });
    await q.ctx.close();
  });

  // review: after the store has moved (a later slice), this page must not claim a checked backup, make a file from its stale
  // copy, or record a test
  await runCase('moved', async () => {
    const { ctx, p } = await open({ list: [T1(), T2()], moved: true, backup: { v: 1, checked: { at: '2026-12-08T21:05:00', trips: [['user-1', 'x'], ['user-2', 'y']] } } });
    await openAll(p);
    const st = await txt(p, STATUS);
    ok('moved: the status says the trips are kept in a new place, not "checked"', /new place/.test(st) && !/checked/.test(st), st);
    await clearW(p);
    let got = null;
    try { got = await dl(p, '#log-export-json', 'moved'); } catch (e) { got = null; }
    ok('moved: Save a backup makes no file and says why', got === null && /new place/.test(await txt(p, 'log-io-status')), await txt(p, 'log-io-status'));
    const f = path.join(OUT, 'moved-test.json'); fs.writeFileSync(f, file([T1(), T2()]));
    await p.setInputFiles('#log-test-input', f);
    await p.waitForTimeout(700);
    ok('moved: Test my backup says why and records nothing', /new place/.test(await txt(p, 'log-test-status')) && !(await writes(p)).some(w => /backup-v1/.test(w)), { s: await txt(p, 'log-test-status'), w: await writes(p) });
    await ctx.close();
  });

  ok('no page errors', !errs.length, errs);
  await br.close();
  console.log(`check-log-backup: ${passes} pass, ${fails} fail`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL crashed :: ' + e.message); process.exit(1); });
