#!/usr/bin/env node
/* Log backup files (js/log.js): opening a backup never loses a real trip, and what you save is what comes back.
 *   node tools/check-log-import.cjs <base> [outDir]
 * Each case runs in its own browser context at 390 wide, with its own saved trips. Cases:
 *  1. Skipped only when the id AND the content match. Same id with different content: both kept, the new one gets a new
 *     id made from its own content. Same content with another id (a look-alike): kept, with the original id and a note.
 *  2. Copies inside one file are never dropped; copies already here are matched one for one. Opening the same file
 *     again adds nothing, even after a new id was made.
 *  3. A trip with no id gets an id made from its content: the same in two browsers, and the second open adds nothing.
 *  4. Waters this page doesn't list are kept under their own name, never shown as Hoover; a trip with no lake is a Hoover
 *     trip (old format). Extra fields are kept and exported. "__proto__" and ids like "toString" do no harm.
 *  5. A leading BOM is ignored. Fields that contain "|" are not mixed up. Text that is too long is shortened and said so.
 *  6. One size limit both ways: a log bigger than the old import limit exports and opens again; a file over the limit
 *     or with too many trips is refused. A backup marked version 2 is refused, nothing saved; a bad version is refused.
 *  7. In the page: opening a file only shows what it would do (nothing saved) until Add; Cancel saves nothing; Add saves
 *     and offers "Undo this import", which removes only those trips and survives a redraw. A refused file saves nothing.
 *  8. Backup file names carry the time, so two backups never share a name. Export then open in a new browser returns
 *     every trip with its id and extra fields.
 * Prints PASS/FAIL lines; exit 1 on any FAIL. Analytics blocked (tools/no-analytics.cjs). Its own browser profile.
 */
const fs = require('fs'), path = require('path'), os = require('os');
const PW = require(path.join(__dirname, 'playwright-path.cjs'));
const { chromium } = require(PW);
const na = require(path.join(__dirname, 'no-analytics.cjs'));
const B = (process.argv[2] || 'http://127.0.0.1:8642/night-bite-preview/').replace(/\/?$/, '/');
const OUT = process.argv[3] || fs.mkdtempSync(path.join(os.tmpdir(), 'nb-logimport-'));
fs.mkdirSync(OUT, { recursive: true });
let fails = 0, passes = 0;
function ok(name, cond, info) {
  if (cond) passes++; else fails++;
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (info !== undefined && !cond ? ' :: ' + JSON.stringify(info).slice(0, 500) : ''));
}
const KEY = 'nightbite-log-v1';
const T = (id, o) => Object.assign({ id, sample: false, lake: 'hoover', date: '2026-10-30', location: 'Sunbury Road ramp', bait: 'Cut shad', species: 'Channel catfish', disposition: 'Released', notes: 'Wind out of the south' }, o || {});
const A = o => T('user-100', o), Bt = o => T('user-100', Object.assign({ species: 'Black crappie', bait: 'Jig' }, o || {}));
const file = (entries, extra) => JSON.stringify(Object.assign({ app: 'the-night-bite', kind: 'trip-log', version: 1, entries }, extra || {}));
const SEED = seed => ({ seed });
const INIT = ({ seed }) => { if (seed && !sessionStorage.getItem('nb-seeded')) { sessionStorage.setItem('nb-seeded', '1'); localStorage.setItem('nightbite-log-v1', JSON.stringify(seed)); } };

(async () => {
  const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: na.args() });
  const errs = [];
  async function open(seed) {
    const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', acceptDownloads: true });
    await na.block(ctx);
    await ctx.addInitScript(require('./log-idb-store.cjs'));   // Slice 2+: trips and trash live in IndexedDB
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(INIT, SEED(seed));
    await p.goto(B + 'log', { waitUntil: 'networkidle' });
    return { ctx, p };
  }
  // run importText in the page; returns { r, saved } (saved = the parsed log afterwards)
  const imp = (p, text) => p.evaluate(async ([t, k]) => { const r = await window.NightBiteLogIO.importText(t); return { r, saved: (await window.__nbLogStore.list(k)) || [] }; }, [text, KEY]);
  const saved = p => p.evaluate(async k => (await window.__nbLogStore.list(k)) || [], KEY);
  const rawText = p => p.evaluate(k => window.__nbLogStore.raw(k), KEY);
  async function runCase(name, fn) {
    try { await fn(); } catch (e) { ok(name + ': ran without crashing', false, e.message.split('\n')[0]); }
  }

  await runCase('same id', async () => {
    const { ctx, p } = await open([A()]);
    const f = file([Bt()]);
    const a = await imp(p, f);
    ok('same id, different content: both kept, nothing dropped', a.saved.length === 2 && a.r.added === 1, a);
    ok('same id, different content: the trip already here is untouched, the new one has its own id', a.saved[0].id === 'user-100' && a.saved[0].species === 'Channel catfish' && a.saved[1].id !== 'user-100' && a.saved[1].species === 'Black crappie', a.saved);
    ok('the new id is the old id plus a short mark, ids are all different', /^user-100-/.test(a.saved[1].id) && new Set(a.saved.map(e => e.id)).size === 2, a.saved.map(e => e.id));
    const b = await imp(p, f);
    ok('same file again: adds nothing, says already here', b.saved.length === 2 && b.r.added === 0 && b.r.dupes === 1, b);
    const c = await imp(p, file([A()]));
    ok('same id and same content: skipped', c.r.added === 0 && c.r.dupes === 1 && c.saved.length === 2, c);
    await ctx.close();
  });

  await runCase('lookalike', async () => {
    const { ctx, p } = await open([A()]);
    const f = file([T('user-200')]);
    const a = await imp(p, f);
    ok('look-alike (same content, other id): kept with its own id', a.saved.length === 2 && a.saved[1].id === 'user-200' && a.r.added === 1, a);
    ok('look-alike: counted and the note says it was kept', a.r.lookalikes === 1 && /looks like another trip/.test(await p.evaluate(r => window.NightBiteLogIO.summary(r), a.r)), a.r);
    const b = await imp(p, f);
    ok('look-alike file again: adds nothing', b.saved.length === 2 && b.r.added === 0, b);
    await ctx.close();
  });

  await runCase('copies', async () => {
    const { ctx, p } = await open(null);
    const three = file([A(), A(), A()]);
    const a = await imp(p, three);
    ok('three copies in one file into an empty log: all three kept', a.saved.length === 3 && a.r.added === 3, a);
    ok('copies: the first keeps its id, all ids are different', a.saved[0].id === 'user-100' && new Set(a.saved.map(e => e.id)).size === 3, a.saved.map(e => e.id));
    const b = await imp(p, three);
    ok('same file with three copies again: adds nothing', b.saved.length === 3 && b.r.added === 0 && b.r.dupes === 3, b);
    await ctx.close();
    const o = await open([A()]);
    const c = await imp(o.p, three);
    ok('one copy here, three in the file: two are added', c.saved.length === 3 && c.r.added === 2 && c.r.dupes === 1, c);
    await o.ctx.close();
  });

  let ids1;
  await runCase('no id', async () => {
    const noid = [A(), A(), Bt()].map(e => { delete e.id; return e; });
    const f = file(noid);
    const { ctx, p } = await open(null);
    const a = await imp(p, f);
    ids1 = a.saved.map(e => e.id);
    ok('no ids: all three kept, each given an id, all different', a.saved.length === 3 && ids1.every(Boolean) && new Set(ids1).size === 3, a);
    const b = await imp(p, f);
    ok('no ids: the same file again adds nothing', b.saved.length === 3 && b.r.added === 0, b);
    await ctx.close();
    const o = await open(null);
    const c = await imp(o.p, f);
    ok('no ids: another browser gives the same ids', JSON.stringify(c.saved.map(e => e.id)) === JSON.stringify(ids1), { ids1, other: c.saved.map(e => e.id) });
    await o.ctx.close();
  });

  await runCase('lakes and extras', async () => {
    const { ctx, p } = await open(null);
    const weird = Object.assign(T('toString'), { lake: 'erie-west', weather: 'windy', tags: ['a', 'b'], extra: { n: 1 } });
    const nolake = T('user-300'); delete nolake.lake;
    const f = '{"app":"the-night-bite","version":1,"entries":' + JSON.stringify([weird, nolake]).replace(/^\[\{/, '[{"__proto__":{"polluted":1},') + '}';
    const a = await imp(p, f);
    const e1 = a.saved.find(e => e.id === 'toString') || {}, e2 = a.saved.find(e => e.id === 'user-300') || {};
    ok('a water this page does not list is kept as it was', e1.lake === 'erie-west' && a.r.unknownLakes === 1, a);
    ok('a trip with no lake is a Hoover trip', e2.lake === 'hoover', e2);
    ok('extra fields are kept', e1.weather === 'windy' && JSON.stringify(e1.tags) === '["a","b"]' && e1.extra && e1.extra.n === 1, e1);
    ok('an id like toString is kept, "__proto__" in a file pollutes nothing', e1.id === 'toString' && ({}).polluted === undefined && !Object.prototype.hasOwnProperty.call(e1, 'polluted') && await p.evaluate(() => ({}).polluted === undefined), a);
    const exp = await p.evaluate(() => JSON.parse(window.NightBiteLogIO.exportText()).entries.find(e => e.id === 'toString'));
    ok('extra fields and the water are in the export', exp && exp.weather === 'windy' && exp.lake === 'erie-west', exp);
    await p.evaluate(() => { window.NightBiteLogFilter = 'all'; });
    await p.click('[data-log-filter="all"]');
    const card = await p.$$eval('#log-list .paper-card', cs => cs.map(c => c.innerText));
    const erie = card.find(t => /erie-west/i.test(t));
    ok('under All lakes that trip shows its own water name, not Hoover', !!erie && !/Hoover/.test(erie.split('\n').slice(0, 3).join(' ')), card);
    await ctx.close();
  });

  await runCase('parsing', async () => {
    const { ctx, p } = await open(null);
    const a = await imp(p, '\uFEFF' + file([A()]));
    ok('a leading BOM is ignored', !a.r.error && a.saved.length === 1, a);
    await ctx.close();
    const o = await open(null);
    const x = T('user-1', { species: 'Bass', bait: 'jig|red' }), y = T('user-2', { species: 'Bass|jig', bait: 'red' });
    const b = await imp(o.p, file([x, y]));
    ok('fields that contain "|" are not mixed up: two different trips, both added', b.saved.length === 2 && b.r.added === 2, b);
    const long = T('user-3', { notes: 'n'.repeat(600), location: 'L'.repeat(200) });
    const c = await imp(o.p, file([long]));
    const s3 = c.saved.find(e => e.id === 'user-3') || {};
    ok('long text is shortened to the limit and reported', s3.notes && s3.notes.length === 500 && s3.location.length === 120 && c.r.trimmed === 1 && /shortened/.test(await o.p.evaluate(r => window.NightBiteLogIO.summary(r), c.r)), { c: c.r, n: s3.notes && s3.notes.length });
    await o.ctx.close();
  });

  await runCase('limits', async () => {
    const big = [];
    for (let i = 0; i < 6000; i++) big.push(T('user-b' + i, { date: '2025-0' + (1 + (i % 9)) + '-1' + (i % 9), notes: 'trip number ' + i + ' ' + 'x'.repeat(200) }));
    const { ctx, p } = await open(big);
    const text = await p.evaluate(() => window.NightBiteLogIO.exportText());
    const lim = await p.evaluate(() => window.NightBiteLogIO.limits);
    ok('the limits are shared and exposed (chars, trips)', lim && lim.chars > 0 && lim.trips > 0, lim);
    ok('a log with 6000 long trips exports to a file over the old 2 MB limit', text.length > 2000000, text.length);
    await ctx.close();
    const o = await open(null);
    const a = await imp(o.p, text);
    ok('that file opens again: every trip comes back', !a.r.error && a.saved.length === 6000, a.r);
    const l = o.p.evaluate(() => window.NightBiteLogIO.limits);
    const L = await l;
    const tooMany = JSON.stringify({ app: 'the-night-bite', version: 1, entries: new Array(L.trips + 1).fill(null).map((_, i) => T('user-m' + i)) });
    const r1 = await o.p.evaluate(t => window.NightBiteLogIO.importText(t), tooMany);
    const r2 = await o.p.evaluate(n => window.NightBiteLogIO.importText('x'.repeat(n)), L.chars + 1);
    ok('too many trips and a file over the limit are refused', r1.error && r2.error && (await saved(o.p)).length === 6000, { r1, r2 });
    await o.ctx.close();
    const v = await open([A()]);
    const nv = await v.p.evaluate(t => window.NightBiteLogIO.importText(t), file([T('user-9')], { version: 2 }));
    ok('a backup from a newer version is refused with a clear message, nothing saved', nv.error && /newer version/.test(nv.error) && (await saved(v.p)).length === 1, nv);
    const bv = await v.p.evaluate(t => window.NightBiteLogIO.importText(t), file([T('user-9')], { version: 'two' }));
    ok('a bad version is refused, nothing saved', bv.error && (await saved(v.p)).length === 1, bv);
    const ov = await v.p.evaluate(t => window.NightBiteLogIO.importText(t), file([T('user-9')], { version: 1 }));
    ok('version 1 still opens', !ov.error && ov.added === 1, ov);
    await v.ctx.close();
  });


  await runCase('long trip', async () => {
    const long = T('user-L', { notes: 'n'.repeat(600) });
    const { ctx, p } = await open([long]);
    const a = await imp(p, file([long]));
    ok('a trip longer than the limits matches its own shortened copy: nothing added, no look-alike', a.r.added === 0 && a.r.dupes === 1 && a.saved.length === 1, a.r);
    await ctx.close();
  });

  await runCase('dialog', async () => {
    const { ctx, p } = await open([A()]);
    const f1 = path.join(OUT, 'b1.json');
    fs.writeFileSync(f1, file([Bt({ id: 'user-501' }), T('user-502', { species: 'Largemouth bass', bait: 'Spinnerbait' }), A()]));
    const before = await rawText(p);
    await p.click('#log-backup summary');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await p.setInputFiles('#log-import', f1);
    await p.waitForFunction(() => /Nothing is saved until you tap Add/.test(document.getElementById('log-io-status').textContent), null, { timeout: 5000 }).catch(() => {});
    const st = await p.textContent('#log-io-status');
    ok('opening a file shows a dry run first: 2 new, 1 already here, nothing saved yet', /2 new trips/.test(st) && /1 already here/.test(st) && /Nothing is saved until you tap Add/.test(st) && await rawText(p) === before, st);
    const btns = await p.$$eval('#log-io-actions button', b => b.map(x => x.textContent));
    ok('the dry run offers Add 2 trips and Cancel', btns.join('|') === 'Add 2 trips|Cancel', btns);
    await p.click('#log-io-actions button:has-text("Cancel")');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('Cancel saves nothing', await rawText(p) === before && /Nothing was added/.test(await p.textContent('#log-io-status')) && await p.$('#log-io-actions button') === null);
    await p.setInputFiles('#log-import', []); await p.setInputFiles('#log-import', f1);
    await p.waitForSelector('#log-io-actions button:has-text("Add 2 trips")', { timeout: 5000 });
    await p.click('#log-io-actions button:has-text("Add 2 trips")');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    const mid = await saved(p);
    ok('Add saves the 2 new trips and says so', mid.length === 3 && /Added 2 trips/.test(await p.textContent('#log-io-status')), mid.length);
    await p.waitForSelector('#log-io-actions button:has-text("Undo this import")', { timeout: 3000 });
    // a trip of your own, saved after the import, must survive the undo
    await p.evaluate(() => { document.getElementById('add-private').open = true; });
    await p.fill('#date', '2026-11-05'); await p.selectOption('#location', 'Twin Bridges ramp'); await p.fill('#bait', 'Jig');
    await p.selectOption('#species', 'Black crappie'); await p.selectOption('#disposition', 'Released'); await p.click('#trip-form button[type=submit]');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await p.evaluate(() => document.dispatchEvent(new Event('nb-lang')));
    await p.click('[data-log-filter="all"]'); await p.click('[data-log-filter="lake"]');
    ok('Undo this import is still there after the list redraws', await p.$('#log-io-actions button:has-text("Undo this import")') !== null);
    await p.click('#log-io-actions button:has-text("Undo this import")');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    const after = await saved(p);
    ok('Undo moves only the imported trips to the trash; the old one and the new one stay', after.length === 2 && after.some(e => e.id === 'user-100') && after.some(e => e.date === '2026-11-05') && /2 trips are in the trash/.test(await p.textContent('#log-io-status')), after.map(e => e.id));
    const f2 = path.join(OUT, 'b2.json'); fs.writeFileSync(f2, file([T('user-9')], { version: 2 }));
    const keep = await rawText(p);
    await p.setInputFiles('#log-import', []); await p.setInputFiles('#log-import', f2);
    await p.waitForFunction(() => /newer version/.test(document.getElementById('log-io-status').textContent), null, { timeout: 5000 }).catch(() => {});
    ok('a refused file in the page says why and saves nothing', /newer version/.test(await p.textContent('#log-io-status')) && await rawText(p) === keep && await p.$('#log-io-actions button') === null);
    await ctx.close();
  });

  await runCase('export', async () => {
    const seed = [T('user-1', { weather: 'windy' }), T('user-2', { lake: 'erie-west', species: 'Walleye' }), T('user-3', { species: 'Bluegill', bait: 'Worm' })];
    const { ctx, p } = await open(seed);
    await p.click('#log-backup summary');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    const names = [];
    for (let i = 0; i < 2; i++) {
      const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }), p.click('#log-export-json')]);
      names.push(dl.suggestedFilename());
      await dl.saveAs(path.join(OUT, 'exp' + i + '.json'));
      if (!i) await p.waitForTimeout(1100);
    }
    ok('backup names carry the time, so two backups never share a name', names.every(n => /^night-bite-log-\d{4}-\d{2}-\d{2}-\d{6}\.json$/.test(n)) && names[0] !== names[1], names);
    ok('the status line names the file that was saved', new RegExp(names[1].replace(/\./g, '\\.')).test(await p.textContent('#log-io-status')), await p.textContent('#log-io-status'));
    await ctx.close();
    const o = await open(null);
    const text = fs.readFileSync(path.join(OUT, 'exp0.json'), 'utf8');
    const a = await imp(o.p, text);
    ok('export then open in a new browser returns every trip, same ids, extra fields and water', a.saved.length === 3 && JSON.stringify(a.saved) === JSON.stringify(seed.map(e => Object.assign({}, e))) , { saved: a.saved });
    await o.ctx.close();
  });

  ok('no page errors', !errs.length, errs);
  await br.close();
  console.log(`check-log-import: ${passes} pass, ${fails} fail`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL crashed :: ' + e.message); process.exit(1); });
