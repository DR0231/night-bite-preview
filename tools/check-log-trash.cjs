#!/usr/bin/env node
/* Log page trash, undo, date and ids (js/log.js): a removed trip is never gone until the user empties the trash.
 *   node tools/check-log-trash.cjs <base> [outDir]
 * Each case runs in its own browser context at 390 wide. A spy on localStorage records the order of writes and can make
 * writes to one key fail (sessionStorage nb-failkey = part of the key). Cases:
 *  1. Date and ids: at 11:30 PM in New York (04:30 UTC next day) the form's date is today's local date. Two trips saved in
 *     the same millisecond get different ids (user-<time>-<random>).
 *  2. Remove: the trash copy is written first, then the trip leaves the list; nightbite-log-v1 stays a plain list; an undo
 *     toast shows outside #log-list and survives a redraw; Undo brings the trip back; the trash shows its count.
 *  3. If the trash can't be written nothing is removed. If the list write fails after the trash copy, the trash goes
 *     back as it was and the trip stays.
 *  4. Clear: asks first, says it covers every water and offers a backup; Cancel changes nothing; it moves every trip on
 *     every water to the trash; Undo brings them all back; a failing trash write clears nothing.
 *  5. Trash view: restore one, restore all (list is written before the trash), an id clash keeps both trips, a failed
 *     trash write after the list write leaves the trip in both places and a second restore tidies up, a failed list write
 *     leaves everything as it was. Empty the trash asks first, offers a backup, and keeps the trash when cancelled or when
 *     the write fails. Trash older than any "auto-clear" window is still there after a reload.
 *  6. Backups carry the trash as its own list; Save a backup works when only the trash has trips; opening that file on a
 *     fresh browser gives both lists; opening it again adds nothing; a trip in the file that is in the trash here comes
 *     back out of the trash (never in both); a trashed trip already in the list is skipped.
 *  7. Undo this import moves its trips to the trash; opening the file again brings them back from the trash.
 *  8. Found in review: a stale "Empty the trash?" question is refused; the copy made by "Start a new trash" can be saved even
 *     when the trash is empty; trips with no id can be removed, cleared and restored; Undo after another tab emptied the
 *     trash says so; a no-id trip in both of a file's lists is one trip; double taps can't hit a button that just moved
 *     under the finger; Undo this import says the file's trash trips stay in the trash.
 *  9. Trash text that can't be read is kept, offered as a download, blocks removing, and "Start a new trash" copies it
 *     first. Loading the page writes nothing to either key.
 * Prints PASS/FAIL lines; exit 1 on any FAIL. Analytics blocked (tools/no-analytics.cjs). Its own browser profile.
 */
const fs = require('fs'), path = require('path'), os = require('os');
const PW = require(path.join(__dirname, 'playwright-path.cjs'));
const { chromium } = require(PW);
const na = require(path.join(__dirname, 'no-analytics.cjs'));
const B = (process.argv[2] || 'http://127.0.0.1:8642/night-bite-preview/').replace(/\/?$/, '/');
const OUT = process.argv[3] || fs.mkdtempSync(path.join(os.tmpdir(), 'nb-logtrash-'));
fs.mkdirSync(OUT, { recursive: true });
let fails = 0, passes = 0;
function ok(name, cond, info) {
  if (cond) passes++; else fails++;
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (info !== undefined && !cond ? ' :: ' + JSON.stringify(info).slice(0, 500) : ''));
}
const LK = 'nightbite-log-v1', TK = 'nightbite-log-trash-v1';
const T = (id, o) => Object.assign({ id, sample: false, lake: 'hoover', date: '2026-10-30', location: 'Sunbury Road ramp', bait: 'Cut shad', species: 'Channel catfish', disposition: 'Released', notes: 'Wind out of the south' }, o || {});
const T1 = () => T('user-1'), T2 = () => T('user-2', { species: 'Black crappie', bait: 'Jig', date: '2026-11-01' }), T3 = () => T('user-3', { species: 'Walleye', lake: 'erie-west', bait: 'Minnow' });
const tr = (e, at) => Object.assign({}, e, { trashedAt: at || '2026-11-02T12:00:00.000Z' });
const file = (entries, extra) => JSON.stringify(Object.assign({ app: 'the-night-bite', kind: 'trip-log', version: 1, entries }, extra || {}));

const INIT = ({ list, trash, rawList, rawTrash, freeze }) => {
  if (!sessionStorage.getItem('nb-seeded')) {
    sessionStorage.setItem('nb-seeded', '1');
    if (rawList != null) localStorage.setItem('nightbite-log-v1', rawList); else if (list) localStorage.setItem('nightbite-log-v1', JSON.stringify(list));
    if (rawTrash != null) localStorage.setItem('nightbite-log-trash-v1', rawTrash); else if (trash) localStorage.setItem('nightbite-log-trash-v1', JSON.stringify(trash));
  }
  if (freeze) {   // a fixed "now"
    const RD = Date, FIXED = RD.parse(freeze);
    class FD extends RD { constructor(...a) { if (a.length === 0) super(FIXED); else super(...a); } static now() { return FIXED; } }
    window.Date = FD;
  }
  const P = Storage.prototype, set = P.setItem, rem = P.removeItem, clr = P.clear;
  window.__w = [];
  P.setItem = function (k, v) {
    if (this === window.localStorage && /^nightbite-log/.test(String(k))) {
      window.__w.push(['set', String(k)]);
      const f = sessionStorage.getItem('nb-failkey');
      if (f && String(k).indexOf(f) >= 0) throw new DOMException('full', 'QuotaExceededError');
    }
    return set.call(this, k, v);
  };
  P.removeItem = function (k) { if (this === window.localStorage && /^nightbite-log/.test(String(k))) window.__w.push(['remove', String(k)]); return rem.call(this, k); };
  // Slice 2+: trips and trash are written to IndexedDB (store kv, keys trips / trash). Record those writes under the old key names.
  const idbPut = IDBObjectStore.prototype.put;
  const KEYOF = { trips: 'nightbite-log-v1', trash: 'nightbite-log-trash-v1' };
  IDBObjectStore.prototype.put = function (v, key) {
    if (this.name === 'kv' && KEYOF[key]) {
      window.__w.push(['set', KEYOF[key]]);
      const f = sessionStorage.getItem('nb-failkey');
      if (f && KEYOF[key].indexOf(f) >= 0) throw new DOMException('full', 'QuotaExceededError');
    }
    return idbPut.apply(this, arguments);
  };
  P.clear = function () { if (this === window.localStorage) window.__w.push(['clear', '']); return clr.call(this); };
};

(async () => {
  const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: na.args() });
  const errs = [];
  async function open(o) {
    o = o || {};
    const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', acceptDownloads: true, timezoneId: 'America/New_York' });
    await na.block(ctx);
    await ctx.addInitScript(require('./log-idb-store.cjs'));   // Slice 2+: trips and trash live in IndexedDB
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(INIT, o);
    await p.goto(B + 'log', { waitUntil: 'networkidle' });
    return { ctx, p };
  }
  const get = (p, k) => p.evaluate(k => { if (k === 'nightbite-log-v1' || k === 'nightbite-log-trash-v1') return window.__nbLogStore.list(k); const t = localStorage.getItem(k); return t === null ? null : JSON.parse(t); }, k);
  const raw = (p, k) => p.evaluate(k => (k === 'nightbite-log-v1' || k === 'nightbite-log-trash-v1') ? window.__nbLogStore.raw(k) : localStorage.getItem(k), k);
  const writes = p => p.evaluate(() => window.__w.map(x => x[0] + ':' + x[1]));
  const clearW = p => p.evaluate(() => { window.__w.length = 0; });
  const fail = (p, k) => p.evaluate(k => { if (k) sessionStorage.setItem('nb-failkey', k); else sessionStorage.removeItem('nb-failkey'); }, k);
  const status = p => p.evaluate(() => { const e = document.getElementById('log-save-status'); return e.hidden ? '' : e.textContent; });
  const toast = p => p.evaluate(() => { const e = document.getElementById('log-toast'); return e.hidden ? '' : e.textContent.replace(/\s+/g, ' ').trim(); });
  const ids = a => (a || []).map(e => e.id);
  const strip = a => (a || []).map(e => { const o = Object.assign({}, e); delete o.trashedAt; return o; });
  const openAll = p => p.evaluate(() => { for (const id of ['log-backup', 'log-trash', 'add-private']) { const d = document.getElementById(id); if (d) d.open = true; } });
  async function dl(p, sel, tag) {
    try {
      const [d] = await Promise.all([p.waitForEvent('download', { timeout: 3000 }), p.click(sel, { timeout: 3000 })]);
      const f = path.join(OUT, tag + '-' + d.suggestedFilename()); await d.saveAs(f); return fs.readFileSync(f, 'utf8');
    } catch (e) { return null; }
  }
  async function runCase(name, fn) { try { await fn(); } catch (e) { ok(name + ': ran without crashing', false, e.message.split('\n')[0]); } }

  await runCase('date and ids', async () => {
    const { ctx, p } = await open({ freeze: '2026-11-10T04:30:00Z' });
    await openAll(p);
    ok('at 11:30 PM in New York the form date is today there, not tomorrow', await p.inputValue('#date') === '2026-11-09', await p.inputValue('#date'));
    for (const sp of ['Channel catfish', 'Black crappie']) {
      await p.selectOption('#location', 'Twin Bridges ramp'); await p.fill('#bait', 'Jig'); await p.selectOption('#species', sp); await p.selectOption('#disposition', 'Released');
      await p.click('#trip-form button[type=submit]');
      await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    }
    const list = await get(p, LK);
    ok('two trips saved in the same millisecond have different ids', list.length === 2 && list[0].id !== list[1].id, ids(list));
    ok('new ids are user-<time>-<random>', list.every(e => /^user-\d+-[a-z0-9]{1,8}$/.test(e.id)), ids(list));
    ok('the form date after a save is still the local date', await p.inputValue('#date') === '2026-11-09');
    await ctx.close();
  });

  await runCase('remove', async () => {
    const { ctx, p } = await open({ list: [T1(), T2(), T3()] });
    await clearW(p);
    await p.click('#log-list article[data-id="user-1"] [data-delete]');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    const w = await writes(p), list = await get(p, LK), trash = await get(p, TK);
    ok('Remove: the trash is written first, then the list', w.indexOf('set:' + TK) >= 0 && w.indexOf('set:' + TK) < w.indexOf('set:' + LK), w);
    ok('Remove: the trip is in the trash with a time, and gone from the list', ids(list).join() === 'user-2,user-3' && trash && trash.length === 1 && trash[0].id === 'user-1' && typeof trash[0].trashedAt === 'string' && JSON.stringify(strip(trash)[0]) === JSON.stringify(T1()), { list: ids(list), trash });
    ok('nightbite-log-v1 is still a plain list of trips', Array.isArray(list) && list.every(e => e && typeof e === 'object' && !Array.isArray(e)));
    const tt = await toast(p);
    ok('an undo toast shows, outside the trip list', /removed/i.test(tt) && /Undo/.test(tt) && await p.evaluate(() => !document.getElementById('log-toast').closest('#log-list')), tt);
    ok('the trash shows its count', await p.textContent('#log-trash-sum') === 'Trash (1)' && await p.evaluate(() => !document.getElementById('log-trash').hidden), await p.textContent('#log-trash-sum'));
    await p.evaluate(() => document.dispatchEvent(new Event('nb-lang'))); await p.click('[data-log-filter="all"]'); await p.click('[data-log-filter="lake"]');
    ok('the toast survives a redraw of the list', /Undo/.test(await toast(p)), await toast(p));
    await p.click('#log-toast-undo');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    const list2 = await get(p, LK), trash2 = await get(p, TK);
    ok('Undo brings the trip back and empties the trash', ids(list2).sort().join() === 'user-1,user-2,user-3' && trash2.length === 0 && await p.evaluate(() => document.getElementById('log-trash').hidden), { list2: ids(list2), trash2 });
    await ctx.close();
  });

  await runCase('remove fails', async () => {
    const seed = [T1(), T2()];
    const { ctx, p } = await open({ list: seed });
    const before = await raw(p, LK);
    await fail(p, 'trash');
    await p.click('#log-list article[data-id="user-1"] [data-delete]');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('trash write fails: nothing removed, said so, no toast', await raw(p, LK) === before && await raw(p, TK) === null && /wasn't removed/.test(await status(p)) && await toast(p) === '' && await p.$('#log-list article[data-id="user-1"]') !== null, { s: await status(p) });
    await fail(p, null);
    await fail(p, 'log-v1');
    await p.click('#log-list article[data-id="user-2"] [data-delete]');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('list write fails after the trash copy: the trash goes back as it was, the trip stays', await raw(p, LK) === before && await raw(p, TK) === null && /wasn't removed/.test(await status(p)), { trash: await raw(p, TK), s: await status(p) });
    await ctx.close();
  });

  await runCase('clear', async () => {
    const { ctx, p } = await open({ list: [T1(), T2(), T3()] });
    await openAll(p);
    const before = await raw(p, LK);
    await p.click('#clear-user-entries');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    const ask = await p.evaluate(() => { const a = document.getElementById('log-ask-clear'); return a.hidden ? '' : a.innerText.replace(/\s+/g, ' '); });
    ok('Clear asks first and says it covers every water and how many trips', /every water/.test(ask) && /3 trips/.test(ask) && /trash/.test(ask), ask);
    const btns = await p.$$eval('#log-ask-clear button', b => b.map(x => x.textContent));
    ok('the question offers a backup first, the move, and Cancel', btns.join('|') === 'Save a backup first|Move them to the trash|Cancel', btns);
    ok('nothing has changed yet', await raw(p, LK) === before && await raw(p, TK) === null);
    const f = await dl(p, '#log-ask-clear button:has-text("Save a backup first")', 'clear');
    let fj = null; try { fj = JSON.parse(f); } catch (e) { /* null */ }
    ok('Save a backup first downloads all three trips and keeps the question open', fj && fj.entries.length === 3 && await p.evaluate(() => !document.getElementById('log-ask-clear').hidden), f && f.slice(0, 80));
    await p.click('#log-ask-clear button:has-text("Cancel")');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('Cancel changes nothing', await raw(p, LK) === before && await p.evaluate(() => document.getElementById('log-ask-clear').hidden));
    await fail(p, 'trash');
    await p.click('#clear-user-entries'); await p.click('#log-ask-clear button:has-text("Move them")');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('trash write fails: nothing cleared, said so', await raw(p, LK) === before && await raw(p, TK) === null && /Nothing was cleared/.test(await status(p)), await status(p));
    await fail(p, null);
    await p.click('#clear-user-entries'); await p.click('#log-ask-clear button:has-text("Move them")');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    const list = await get(p, LK), trash = await get(p, TK);
    ok('Clear moves every trip on every water to the trash (including the one not shown)', list.length === 0 && trash.length === 3 && ids(trash).sort().join() === 'user-1,user-2,user-3', { list, ids: ids(trash) });
    ok('the toast says 3 trips moved to the trash', /3 trips moved to the trash/.test(await toast(p)), await toast(p));
    await p.click('#log-toast-undo');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    const back = await get(p, LK);
    ok('Undo brings all three back exactly as they were', JSON.stringify(back.map(e => e.id).sort()) === '["user-1","user-2","user-3"]' && JSON.stringify(back.slice().sort((a, b) => a.id < b.id ? -1 : 1)) === JSON.stringify([T1(), T2(), T3()]) && (await get(p, TK)).length === 0, back);
    await ctx.close();
  });

  await runCase('trash view', async () => {
    const A = T1(), tA = tr(T2()), tB = tr(T3()), tC = tr(T('user-4', { species: 'Bluegill' }));
    const { ctx, p } = await open({ list: [A], trash: [tA, tB, tC] });
    await openAll(p);
    ok('trash count shown, three cards, Restore all and Empty the trash', await p.textContent('#log-trash-sum') === 'Trash (3)' && (await p.$$('#log-trash-list article')).length === 3 && (await p.$$eval('#log-trash-actions button', b => b.map(x => x.textContent))).join('|') === 'Restore all|Empty the trash');
    await clearW(p);
    await p.click('#log-trash-list article:has-text("Black crappie") button:has-text("Restore")');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    const w = await writes(p);
    ok('Restore writes the list first, the trash second', w.indexOf('set:' + LK) >= 0 && w.indexOf('set:' + LK) < w.indexOf('set:' + TK), w);
    ok('restoring one: it is in the list unchanged and out of the trash', ids(await get(p, LK)).join() === 'user-1,user-2' && ids(await get(p, TK)).join() === 'user-3,user-4' && JSON.stringify((await get(p, LK))[1]) === JSON.stringify(T2()));
    await p.click('#log-trash-actions button:has-text("Restore all")');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('Restore all: everything is back and the trash is hidden', ids(await get(p, LK)).join() === 'user-1,user-2,user-3,user-4' && (await get(p, TK)).length === 0 && await p.evaluate(() => document.getElementById('log-trash').hidden));
    await ctx.close();

    const c = await open({ list: [T('user-1', { species: 'Other fish' })], trash: [tr(T1())] });
    await openAll(c.p);
    await c.p.click('#log-trash-list button:has-text("Restore")');
    await c.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    const l = await get(c.p, LK);
    ok('an id clash on restore keeps both trips', l.length === 2 && new Set(ids(l)).size === 2 && l.some(e => e.species === 'Other fish') && l.some(e => e.species === 'Channel catfish'), l);
    await c.ctx.close();

    const d = await open({ list: [], trash: [tr(T1()), tr(T2())] });
    await openAll(d.p);
    const listBefore = await raw(d.p, LK), trBefore = await raw(d.p, TK);
    await fail(d.p, 'log-v1');
    await d.p.click('#log-trash-actions button:has-text("Restore all")');
    await d.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('list write fails: nothing brought back, trash untouched, said so', await raw(d.p, LK) === listBefore && await raw(d.p, TK) === trBefore && /Nothing was brought back/.test(await status(d.p)), await status(d.p));
    await fail(d.p, 'trash');
    await d.p.click('#log-trash-actions button:has-text("Restore all")');
    await d.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('trash write fails after the list write: the trips are in both places, none lost, and it says so', ids(await get(d.p, LK)).length === 2 && (await get(d.p, TK)).length === 2 && /both places/.test(await toast(d.p)), { l: ids(await get(d.p, LK)), t: ids(await get(d.p, TK)), toast: await toast(d.p) });
    await fail(d.p, null);
    await d.p.click('#log-trash-actions button:has-text("Restore all")');
    await d.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('restoring again does not double the trips and clears the leftovers', ids(await get(d.p, LK)).length === 2 && (await get(d.p, TK)).length === 0, { l: ids(await get(d.p, LK)), t: await get(d.p, TK) });
    await d.ctx.close();

    const e = await open({ list: [A], trash: [tr(T2(), '2024-01-01T00:00:00.000Z'), tr(T3(), '2024-01-02T00:00:00.000Z')] });
    ok('old trash is still there after a reload: nothing clears it by itself', (await get(e.p, TK)).length === 2 && await e.p.textContent('#log-trash-sum') === 'Trash (2)');
    await openAll(e.p);
    await e.p.click('#log-trash-actions button:has-text("Empty the trash")');
    await e.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    const ask = await e.p.evaluate(() => { const a = document.getElementById('log-ask-trash'); return a.hidden ? '' : a.innerText.replace(/\s+/g, ' '); });
    ok('Empty the trash asks first, with the count', /2 trips/.test(ask) && /gone for good/.test(ask) && (await get(e.p, TK)).length === 2, ask);
    const f = await dl(e.p, '#log-ask-trash button:has-text("Save a backup first")', 'empty');
    let fj = null; try { fj = JSON.parse(f); } catch (x) { /* null */ }
    ok('Save a backup first includes the trash', fj && fj.entries.length === 1 && fj.trash && fj.trash.length === 2, f && f.slice(0, 60));
    await e.p.click('#log-ask-trash button:has-text("Cancel")');
    await e.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('Cancel keeps the trash', (await get(e.p, TK)).length === 2);
    await e.p.click('#log-trash-actions button:has-text("Empty the trash")');
    await e.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await fail(e.p, 'trash');
    await e.p.click('#log-ask-trash button:has-text("Empty the trash")');
    await e.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('a failed write keeps the trash and says so', (await get(e.p, TK)).length === 2 && /wasn't emptied/.test(await status(e.p)), await status(e.p));
    await fail(e.p, null);
    await e.p.click('#log-trash-actions button:has-text("Empty the trash")');
    await e.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await e.p.click('#log-ask-trash button:has-text("Empty the trash")');
    await e.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('Empty the trash empties it and hides the view', (await get(e.p, TK)).length === 0 && await e.p.evaluate(() => document.getElementById('log-trash').hidden) && ids(await get(e.p, LK)).join() === 'user-1');
    await e.ctx.close();
  });

  await runCase('backup with trash', async () => {
    const { ctx, p } = await open({ list: [], trash: [tr(T1()), tr(T2())] });
    await openAll(p);
    const f = await dl(p, '#log-export-json', 'only-trash');
    let fj = null; try { fj = JSON.parse(f); } catch (x) { /* null */ }
    ok('Save a backup works when only the trash has trips', fj && fj.entries.length === 0 && fj.trash && fj.trash.length === 2 && fj.version === 1, f && f.slice(0, 80));
    ok('the status line says what was saved', /2 trips from the trash/.test(await p.textContent('#log-io-status')), await p.textContent('#log-io-status'));
    await ctx.close();

    const mixed = file([T1()], { trash: [tr(T2()), tr(T3())] });
    const o = await open({});
    const imp = (pg, text) => pg.evaluate(async t => { const r = await window.NightBiteLogIO.importText(t); return { r, l: ((await window.__nbLogStore.list('nightbite-log-v1')) || []), t: JSON.parse((await window.__nbLogStore.raw('nightbite-log-trash-v1')) || '[]') }; }, text);
    const a = await imp(o.p, mixed);
    ok('opening the file on a fresh browser fills both lists', a.l.length === 1 && a.t.length === 2 && ids(a.t).sort().join() === 'user-2,user-3' && a.t.every(e => typeof e.trashedAt === 'string'), { l: ids(a.l), t: ids(a.t) });
    const b = await imp(o.p, mixed);
    ok('opening it again adds nothing', b.r.changes === 0 && b.l.length === 1 && b.t.length === 2, b.r);
    await o.ctx.close();

    const q = await open({ list: [T1()], trash: [tr(T2())] });
    const c = await imp(q.p, file([T1(), T2()], { trash: [tr(T1()), tr(T3())] }));
    ok('a file trip that is in the trash here comes back out of it, never in both', ids(c.l).sort().join() === 'user-1,user-2' && ids(c.t).join() === 'user-3' && c.r.restored === 1, { l: ids(c.l), t: ids(c.t), r: c.r });
    ok('a trashed trip that is already in the list is skipped, a new one goes to the trash', c.r.trashAdded === 1 && c.r.dupes >= 2, c.r);
    await q.ctx.close();

    const r1 = await open({ list: [T1(), T2()], trash: [tr(T3())] });
    await r1.p.evaluate(() => { document.getElementById('log-backup').open = true; });
    const f2 = await dl(r1.p, '#log-export-json', 'rt');
    await r1.ctx.close();
    const r2 = await open({});
    const d = await imp(r2.p, f2);
    ok('export then open in a new browser: both lists, same ids and fields', ids(d.l).join() === 'user-1,user-2' && ids(d.t).join() === 'user-3' && JSON.stringify(strip(d.t)) === JSON.stringify([T3()]), { l: ids(d.l), t: ids(d.t) });
    await r2.ctx.close();
  });

  await runCase('undo import', async () => {
    const { ctx, p } = await open({ list: [T1()] });
    const f = path.join(OUT, 'imp.json'); fs.writeFileSync(f, file([T2(), T3()]));
    await openAll(p);
    await p.setInputFiles('#log-import', f);
    await p.click('#log-io-actions button:has-text("Add 2 trips")', { timeout: 5000 });
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await clearW(p);
    await p.click('#log-io-actions button:has-text("Undo this import")', { timeout: 5000 });
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    const w = await writes(p);
    ok('Undo this import goes through the trash: trash written first', w.indexOf('set:' + TK) >= 0 && w.indexOf('set:' + TK) < w.indexOf('set:' + LK), w);
    ok('the imported trips are in the trash, the old one stays', ids(await get(p, LK)).join() === 'user-1' && ids(await get(p, TK)).sort().join() === 'user-2,user-3' && /in the trash/.test(await p.textContent('#log-io-status')), { s: await p.textContent('#log-io-status') });
    await p.setInputFiles('#log-import', []); await p.setInputFiles('#log-import', f);
    await p.click('#log-io-actions button:has-text("Add 2 trips")', { timeout: 5000 });
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('opening the file again brings them back from the trash, once', ids(await get(p, LK)).sort().join() === 'user-1,user-2,user-3' && (await get(p, TK)).length === 0 && /back in the log/.test(await p.textContent('#log-io-status')), { s: await p.textContent('#log-io-status') });
    await ctx.close();
  });


  await runCase('review fixes', async () => {
    const { ctx, p } = await open({ list: [T1()], trash: [tr(T2())] });
    await openAll(p);
    await p.click('#log-trash-actions button:has-text("Empty the trash")');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await p.evaluate(async ([k, t]) => { const a = ((await window.__nbLogStore.list(k)) || []); a.push(t); await window.__nbLogStore.write(k, JSON.stringify(a)); }, [TK, tr(T3())]);   // "another tab" adds to the trash
    await p.click('#log-ask-trash button:has-text("Empty the trash")');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('a question that is out of date empties nothing', (await get(p, TK)).length === 2 && /changed/.test(await status(p)), await status(p));
    await ctx.close();

    const g = await open({ list: [T1()], rawTrash: '{broken' });
    await openAll(g.p);
    await g.p.click('#log-trash-actions button:has-text("Start a new trash")');
    await g.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await g.p.click('#log-ask-new-trash button:has-text("Start a new trash")');
    await g.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    const got = await dl(g.p, '#log-trash-actions button:has-text("Save the unreadable trash copy")', 'copy');
    ok('after Start a new trash, the kept copy can still be saved (trash is empty)', got === '{broken' && await g.p.evaluate(() => !document.getElementById('log-trash').hidden), got);
    await g.ctx.close();

    const N1 = () => { const e = T('x', { species: 'Gar' }); delete e.id; return e; }, N2 = () => { const e = T('x', { species: 'Carp', bait: 'Corn' }); delete e.id; return e; };
    const n = await open({ list: [N1(), N2(), T1()] });
    await openAll(n.p);
    await n.p.click('#clear-user-entries'); await n.p.click('#log-ask-clear button:has-text("Move them")');
    await n.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('Clear works for trips with no id', (await get(n.p, LK)).length === 0 && (await get(n.p, TK)).length === 3, { l: await get(n.p, LK), t: (await get(n.p, TK) || []).length });
    await n.p.click('#log-trash-actions button:has-text("Restore all")');
    await n.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('Restore all works for trips with no id, none lost', (await get(n.p, LK)).length === 3 && (await get(n.p, TK)).length === 0, { l: (await get(n.p, LK) || []).length });
    await n.p.click('#log-list article:has-text("Gar") [data-delete]');
    await n.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('Remove works for a trip with no id', (await get(n.p, LK)).length === 2 && (await get(n.p, TK)).length === 1, { l: (await get(n.p, LK) || []).length });
    ok('right after a Remove the Remove buttons are held for a moment (no second tap on the next card)', await n.p.evaluate(() => { const b = document.querySelectorAll('#log-list [data-delete]'); return b.length > 0 && Array.prototype.every.call(b, x => x.disabled); }));
    await n.ctx.close();

    // no id, or the same id twice, and word for word the same: each trip is still its own trip (review: Remove took them all
    // and Restore brought one back, so a trip was in neither list)
    const D1 = () => { const e = T('x', { species: 'Gar' }); delete e.id; return e; };
    const m = await open({ list: [D1(), D1(), T1()] });
    await openAll(m.p);
    const m0 = await m.p.evaluate(k => localStorage.getItem(k), LK);
    ok('load: ids for no-id trips are made in memory only, nothing is written', m0 === JSON.stringify([D1(), D1(), T1()]), m0);
    await m.p.locator('#log-list article:has-text("Gar") [data-delete]').first().click();
    await m.p.waitForTimeout(450);
    ok('Remove on one of two identical no-id trips moves only that one', (await get(m.p, LK)).length === 2 && (await get(m.p, TK)).length === 1, { l: (await get(m.p, LK) || []).length, t: (await get(m.p, TK) || []).length });
    await m.p.click('#log-toast-undo');
    await m.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('Undo brings it back: both copies in the log, trash empty', (await get(m.p, LK)).length === 3 && (await get(m.p, TK)).length === 0, { l: (await get(m.p, LK) || []).length, t: (await get(m.p, TK) || []).length });
    await m.p.waitForTimeout(1300);
    await m.p.locator('#log-list article:has-text("Gar") [data-delete]').first().click(); await m.p.waitForTimeout(1300);
    await m.p.locator('#log-list article:has-text("Gar") [data-delete]').first().click(); await m.p.waitForTimeout(600);
    ok('both copies in the trash, one trip left in the log', (await get(m.p, LK)).length === 1 && (await get(m.p, TK)).length === 2, { l: (await get(m.p, LK) || []).length, t: (await get(m.p, TK) || []).length });
    await m.p.evaluate(() => { const d = document.getElementById('log-trash'); if (d) d.open = true; });
    await m.p.locator('#log-trash-list button:has-text("Restore")').first().click(); await m.p.waitForTimeout(600);
    await m.p.locator('#log-trash-list button:has-text("Restore")').first().click(); await m.p.waitForTimeout(600);
    ok('Restore one by one brings both identical trips back, none lost', (await get(m.p, LK)).length === 3 && (await get(m.p, TK)).length === 0, { l: (await get(m.p, LK) || []).length, t: (await get(m.p, TK) || []).length });
    ok('every trip has its own id after that', new Set((await get(m.p, LK)).map(e => e.id)).size === 3, (await get(m.p, LK)).map(e => e.id));
    await m.ctx.close();

    const dup = await open({ list: [T('user-9', { species: 'Gar' }), T('user-9', { species: 'Carp', bait: 'Corn' })] });
    await openAll(dup.p);
    await dup.p.locator('#log-list article:has-text("Gar") [data-delete]').first().click();
    await dup.p.waitForTimeout(450);
    const dl_ = await get(dup.p, LK), dt_ = await get(dup.p, TK);
    ok('two trips with the same id: Remove takes only the one tapped', dl_.length === 1 && dl_[0].species === 'Carp' && dt_.length === 1 && dt_[0].species === 'Gar', { dl_: dl_.map(e => e.species), dt_: (dt_ || []).map(e => e.species) });
    await dup.ctx.close();

    const s = await open({ list: [T1(), T2()] });
    await s.p.click('#log-list article[data-id="user-1"] [data-delete]');
    await s.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await s.p.evaluate(k => window.__nbLogStore.write(k, '[]'), TK);   // "another tab" emptied the trash
    await s.p.click('#log-toast-undo');
    await s.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('Undo after the trash was emptied says the trip is not there any more', /aren't in the trash any more/.test(await toast(s.p)) && (await get(s.p, LK)).length === 1, await toast(s.p));
    await s.ctx.close();

    const noid = () => { const e = T('x', { species: 'Gar' }); delete e.id; return e; };
    const o = await open({});
    const a = await o.p.evaluate(async t => { const r = await window.NightBiteLogIO.importText(t); return { r, l: ((await window.__nbLogStore.list('nightbite-log-v1')) || []), t: JSON.parse((await window.__nbLogStore.raw('nightbite-log-trash-v1')) || '[]') }; }, file([noid()], { trash: [noid()] }));
    ok('a no-id trip in both of a file\'s lists is one trip, in the list only', a.l.length === 1 && a.t.length === 0, { l: a.l.length, t: a.t.length });
    await o.ctx.close();

    const u = await open({ list: [T1()] });
    const f = path.join(OUT, 'imp2.json'); fs.writeFileSync(f, file([T2()], { trash: [tr(T3())] }));
    await openAll(u.p);
    await u.p.setInputFiles('#log-import', f);
    const pv = await u.p.textContent('#log-io-status').catch(() => '');
    await u.p.waitForSelector('#log-io-actions button:has-text("Add 1 trip")', { timeout: 5000 });
    ok('the dry run mentions the trashed trip', /1 new trip and 1 trashed trip/.test(await u.p.textContent('#log-io-status')), await u.p.textContent('#log-io-status'));
    await u.p.click('#log-io-actions button:has-text("Add 1 trip")');
    await u.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('right after Add the Undo button is held for a moment (no double tap)', await u.p.evaluate(() => { const b = document.querySelector('#log-io-actions button'); return !!b && b.disabled; }));
    await u.p.click('#log-io-actions button:has-text("Undo this import")');
    await u.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('Undo this import says the file\'s trash trip is still in the trash', /still in your trash/.test(await u.p.textContent('#log-io-status')) && (await get(u.p, TK)).length === 2, await u.p.textContent('#log-io-status'));
    await u.ctx.close();
  });

  await runCase('unreadable trash', async () => {
    const GARBAGE = '{not json';
    const { ctx, p } = await open({ list: [T1(), T2()], rawTrash: GARBAGE });
    await openAll(p);
    ok('loading writes nothing to either key (apart from the one-time copy into IndexedDB)', (await writes(p)).every(w => ['set:nightbite-log-v1', 'set:nightbite-log-trash-v1', 'set:nightbite-log-store-moved'].includes(w)) && (await raw(p, TK)) === GARBAGE, { w: await writes(p), raw: await raw(p, TK) });
    const before = await raw(p, LK);
    ok('the trash note says it can\'t be read', /can't be read/.test(await p.textContent('#log-trash-sum')) && await p.evaluate(() => !document.getElementById('log-trash-note').hidden));
    await p.click('#log-list article[data-id="user-1"] [data-delete]');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('Remove is refused: the list and the trash text are untouched, it says why', await raw(p, LK) === before && await raw(p, TK) === GARBAGE && /trash can't be read/.test(await status(p)), await status(p));
    const got = await dl(p, '#log-trash-actions button:has-text("Save the unreadable text")', 'trash');
    ok('Save the unreadable text downloads exactly the trash text', got === GARBAGE, got);
    await p.click('#log-trash-actions button:has-text("Start a new trash")');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await p.click('#log-ask-new-trash button:has-text("Start a new trash")');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    const copyKey = await p.evaluate(() => { const o = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/^nightbite-log-trash-unreadable-/.test(k)) o.push(k); } return o; });
    ok('Start a new trash copies the old text first, then resets the trash', copyKey.length === 1 && await raw(p, copyKey[0]) === GARBAGE && await raw(p, TK) === '[]', copyKey);
    await p.click('#log-list article[data-id="user-1"] [data-delete]');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('Remove works again afterwards', (await get(p, TK) || []).length === 1 && ids(await get(p, LK)).join() === 'user-2');
    await ctx.close();
    const g = await open({ list: [T1()], trash: [tr(T2())] });
    ok('loading a good list and trash writes nothing (apart from the one-time copy into IndexedDB)', (await writes(g.p)).every(w => ['set:nightbite-log-v1', 'set:nightbite-log-trash-v1', 'set:nightbite-log-store-moved'].includes(w)), await writes(g.p));
    await g.ctx.close();
  });

  ok('no page errors (the simulated storage-full refusals aside)', !errs.filter(e => e !== 'full').length, errs);
  await br.close();
  console.log(`check-log-trash: ${passes} pass, ${fails} fail`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL crashed :: ' + e.message); process.exit(1); });
