#!/usr/bin/env node
/* Log page, several tabs (js/log.js): a tab redraws when another tab changes the log, a write never uses a stale copy, and
 * the store-moved marker stops old code from writing.
 *   node tools/check-log-tabs.cjs <base> [outDir]
 * Two pages of one browser context are two tabs that share localStorage, so a change in one fires a storage event in the
 * other. A hook on localStorage can also play "the other tab" right before one of this page's writes (sessionStorage
 * nb-race = "list" | "trash"), which is how the gap between the trash write and the list write is tested.
 *  1. Another tab adds, removes or changes the trash: this tab redraws its list and trash count, and shows a short note.
 *     An open Clear question, Empty the trash question, import dry run or undo toast is closed, with the note saying so.
 *  2. Nothing is written from a stale copy: another tab adds a trip between this tab's read and its write, for add, remove,
 *     Clear, restore and import. This tab's write is refused with a note; the other tab's trip is still there.
 *  3. Store-moved marker (nightbite-log-store-moved): when set, add, remove, Clear, restore, empty, import and Start a new
 *     log refuse and say to reload; nothing is written. A note at the top says to reload. Without the marker all works.
 *  4. Rollback: if the list write fails after the trash copy, the trash goes back only if it still holds what we wrote.
 *  5. Loading writes nothing, including the marker.
 * Prints PASS/FAIL lines; exit 1 on any FAIL. Analytics blocked (tools/no-analytics.cjs). Its own browser profile.
 */
const fs = require('fs'), path = require('path'), os = require('os');
const PW = require(path.join(__dirname, 'playwright-path.cjs'));
const { chromium } = require(PW);
const na = require(path.join(__dirname, 'no-analytics.cjs'));
const B = (process.argv[2] || 'http://127.0.0.1:8642/night-bite-preview/').replace(/\/?$/, '/');
const OUT = process.argv[3] || fs.mkdtempSync(path.join(os.tmpdir(), 'nb-logtabs-'));
fs.mkdirSync(OUT, { recursive: true });
let fails = 0, passes = 0;
function ok(name, cond, info) {
  if (cond) passes++; else fails++;
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (info !== undefined && !cond ? ' :: ' + JSON.stringify(info).slice(0, 500) : ''));
}
const LK = 'nightbite-log-v1', TK = 'nightbite-log-trash-v1', MK = 'nightbite-log-store-moved';
const T = (id, o) => Object.assign({ id, sample: false, lake: 'hoover', date: '2026-10-30', location: 'Sunbury Road ramp', bait: 'Cut shad', species: 'Channel catfish', disposition: 'Released', notes: 'Wind out of the south' }, o || {});
const T1 = () => T('user-1'), T2 = () => T('user-2', { species: 'Black crappie', bait: 'Jig', date: '2026-11-01' }), T3 = () => T('user-3', { species: 'Walleye', bait: 'Minnow', date: '2026-11-03' });
const OTHER = () => T('user-other', { species: 'Bluegill', bait: 'Worm', date: '2026-11-05' });
const tr = (e, at) => Object.assign({}, e, { trashedAt: at || '2026-11-02T12:00:00.000Z' });
const file = entries => JSON.stringify({ app: 'the-night-bite', kind: 'trip-log', version: 1, entries });

const INIT = ({ list, trash, moved, rawList }) => {
  if (!sessionStorage.getItem('nb-seeded')) {
    sessionStorage.setItem('nb-seeded', '1');
    if (rawList != null) localStorage.setItem('nightbite-log-v1', rawList); else if (list) localStorage.setItem('nightbite-log-v1', JSON.stringify(list));
    if (trash) localStorage.setItem('nightbite-log-trash-v1', JSON.stringify(trash));
    if (moved) { localStorage.setItem('nightbite-log-store-moved', moved); window.__nbNoIdb = true; }
  }
  // "moved" means the trips were moved to IndexedDB but this page can't open it: only then is the localStorage copy stale
  if (window.__nbNoIdb || sessionStorage.getItem('nb-no-idb') === '1') { sessionStorage.setItem('nb-no-idb', '1'); try { Object.defineProperty(window, 'indexedDB', { get() { throw new DOMException('no', 'SecurityError'); } }); } catch (e) {} }
  const P = Storage.prototype, set = P.setItem, rem = P.removeItem, clr = P.clear, get = P.getItem;
  window.__w = [];
  const OTHER = { id: 'user-other', sample: false, lake: 'hoover', date: '2026-11-05', location: 'Sunbury Road ramp', bait: 'Worm', species: 'Bluegill', disposition: 'Released', notes: 'Wind out of the south' };
  const race = k => {
    const r = sessionStorage.getItem('nb-race');
    if (!r) return;
    const want = r === 'list' ? 'nightbite-log-v1' : 'nightbite-log-trash-v1';
    if (k !== want) return;
    const n = (+sessionStorage.getItem('nb-racen') || 0) + 1;
    sessionStorage.setItem('nb-racen', String(n));
    if (n < 2) return;   // the first read is the one the change is worked out from; the next is the check before writing
    sessionStorage.removeItem('nb-race');
    const a = JSON.parse(P.getItem.call(localStorage, k) || '[]');
    a.push(r === 'list' ? OTHER : Object.assign({}, OTHER, { trashedAt: '2026-11-06T00:00:00.000Z' }));
    P.setItem.call(localStorage, k, JSON.stringify(a));   // "the other tab" writes, just before this page writes the same key
  };
  const idbGet = IDBObjectStore.prototype.get;
  IDBObjectStore.prototype.get = function (key) {
    const req = idbGet.apply(this, arguments);
    const r = sessionStorage.getItem('nb-race');
    const want = r === 'list' ? 'trips' : 'trash';
    if (this.name === 'kv' && r && key === want && this.transaction.mode === 'readwrite') {
      sessionStorage.removeItem('nb-race');
      const store = this;
      // runs before the page's own handler: the other tab's write lands, and this read sees it
      req.addEventListener('success', () => {
        const cur = req.result && req.result.text !== undefined ? req.result.text : '[]';
        let a; try { a = JSON.parse(cur || '[]'); } catch (e) { a = []; }
        a.push(r === 'list' ? OTHER : Object.assign({}, OTHER, { trashedAt: '2026-11-06T00:00:00.000Z' }));
        const text = JSON.stringify(a);
        store.put({ text }, key);
        Object.defineProperty(req, 'result', { value: { text }, configurable: true });
      });
    }
    return req;
  };
  P.getItem = function (k) {
    // "the other tab" writes just before this page reads the key to check it (compare and swap), so the check sees the new text
    if (this === window.localStorage) race(String(k));
    return get.call(this, k);
  };
  P.setItem = function (k, v) {
    if (this === window.localStorage && /^nightbite-log/.test(String(k))) window.__w.push(['set', String(k)]);
    return set.call(this, k, v);
  };
  P.removeItem = function (k) { if (this === window.localStorage && /^nightbite-log/.test(String(k))) window.__w.push(['remove', String(k)]); return rem.call(this, k); };
  P.clear = function () { if (this === window.localStorage) window.__w.push(['clear', '']); return clr.call(this); };
};

(async () => {
  const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: na.args() });
  const errs = [];
  async function tabs(o, n) {
    const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', acceptDownloads: true, timezoneId: 'America/New_York' });
    await na.block(ctx);
    await ctx.addInitScript(require('./log-idb-store.cjs'));   // Slice 2+: trips and trash live in IndexedDB
    const pages = [];
    for (let i = 0; i < (n || 2); i++) {
      const p = await ctx.newPage();
      p.on('pageerror', e => errs.push(e.message));
      await p.addInitScript(INIT, o || {});
      await p.goto(B + 'log', { waitUntil: 'networkidle' });
      pages.push(p);
    }
    return { ctx, a: pages[0], b: pages[1] };
  }
  const get = (p, k) => p.evaluate(k => { if (k === 'nightbite-log-v1' || k === 'nightbite-log-trash-v1') return window.__nbLogStore.list(k); const t = localStorage.getItem(k); return t === null ? null : JSON.parse(t); }, k);
  const raw = (p, k) => p.evaluate(k => (k === 'nightbite-log-v1' || k === 'nightbite-log-trash-v1') ? window.__nbLogStore.raw(k) : localStorage.getItem(k), k);
  const writes = p => p.evaluate(() => window.__w.map(x => x[0] + ':' + x[1]));
  const clearW = p => p.evaluate(() => { window.__w.length = 0; });
  const status = (p, id) => p.evaluate(i => { const e = document.getElementById(i || 'log-save-status'); return !e || e.hidden ? '' : e.textContent; }, id);
  const shown = (p, id) => p.evaluate(i => { const e = document.getElementById(i); return !!e && !e.hidden; }, id);
  const ids = a => (a || []).map(e => e.id);
  const cards = p => p.$$eval('#log-list .paper-card', a => a.map(c => c.getAttribute('data-id')));
  const openAll = p => p.evaluate(() => { for (const id of ['log-backup', 'log-trash', 'add-private']) { const d = document.getElementById(id); if (d) d.open = true; } });
  // another tab changes a key directly (fires storage events in the other tabs)
  const otherTab = (p, k, list) => p.evaluate(([k, l]) => window.__nbLogStore.write(k, JSON.stringify(l)), [k, list]);   // the other tab writes IndexedDB and pings
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function runCase(name, fn) { try { await fn(); } catch (e) { ok(name + ': ran without crashing', false, e.message.split('\n')[0]); } }
  async function addTrip(p, sp) {
    await openAll(p);
    await p.selectOption('#location', 'Twin Bridges ramp'); await p.fill('#bait', 'Jig'); await p.selectOption('#species', sp); await p.selectOption('#disposition', 'Released');
    await p.click('#trip-form button[type=submit]');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
  }

  await runCase('redraw', async () => {
    const { ctx, a, b } = await tabs({ list: [T1(), T2()] });
    await otherTab(b, LK, [T1(), T2(), OTHER()]);
    await wait(300);
    ok('tab A shows the trip tab B added, without a reload', (await cards(a)).includes('user-other'), await cards(a));
    ok('tab A shows a short note that the log changed in another tab', /changed in another tab/.test(await status(a)), await status(a));
    await otherTab(b, TK, [tr(T3())]);
    await wait(300);
    ok('tab A shows the trash tab B filled', await a.textContent('#log-trash-sum') === 'Trash (1)', await a.textContent('#log-trash-sum'));
    await ctx.close();
  });

  await runCase('open states', async () => {
    const { ctx, a, b } = await tabs({ list: [T1(), T2()], trash: [tr(T3())] });
    await openAll(a);
    await a.click('#clear-user-entries');
    await a.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('Clear question is open in tab A', await shown(a, 'log-ask-clear'));
    await otherTab(b, LK, [T1(), T2(), OTHER()]);
    await wait(300);
    ok('Clear question closes when another tab changes the log', !(await shown(a, 'log-ask-clear')));
    ok('the note says the open question was closed', /closed/.test(await status(a)), await status(a));
    await openAll(a);
    await a.click('#log-trash-actions button:has-text("Empty the trash")');
    await a.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('Empty the trash question is open', await shown(a, 'log-ask-trash'));
    await otherTab(b, TK, [tr(T3()), tr(OTHER())]);
    await wait(300);
    ok('Empty the trash question closes when another tab changes the trash', !(await shown(a, 'log-ask-trash')));
    // undo toast
    await a.click('#log-list article[data-id="user-1"] [data-delete]');
    await a.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('undo toast shows in tab A', await shown(a, 'log-toast'));
    await wait(300);
    await otherTab(b, LK, [T2()]);
    await wait(300);
    ok('the undo toast closes when another tab changes the log', !(await shown(a, 'log-toast')));
    await ctx.close();

    const d = await tabs({ list: [T1()] });
    const f = path.join(OUT, 'x.json'); fs.writeFileSync(f, file([T2(), T3()]));
    await openAll(d.a);
    await d.a.setInputFiles('#log-import', f);
    await d.a.waitForSelector('#log-io-actions button:has-text("Add 2 trips")', { timeout: 5000 });
    await otherTab(d.b, LK, [T1(), OTHER()]);
    await wait(300);
    ok('the import dry run closes when another tab changes the log', !(await shown(d.a, 'log-io-actions')) && (await d.a.$('#log-io-actions button')) === null);
    ok('the dry run text is cleared too', (await status(d.a, 'log-io-status')) === '' || !/Nothing is saved until/.test(await status(d.a, 'log-io-status')), await status(d.a, 'log-io-status'));
    await d.ctx.close();
  });

  await runCase('stale writes', async () => {
    // add
    let h = await tabs({ list: [T1()] }, 1);
    await h.a.evaluate(() => sessionStorage.setItem('nb-race', 'list'));
    await addTrip(h.a, 'Black crappie');
    let l = await get(h.a, LK);
    ok('add: another tab wrote just before; this tab refuses, keeps the form, and the other trip is still there', ids(l).join() === 'user-1,user-other' && /changed/.test(await status(h.a)), { l: ids(l), s: await status(h.a) });
    await h.ctx.close();

    // remove: between the trash write and the list write
    h = await tabs({ list: [T1(), T2()] }, 1);
    await h.a.evaluate(() => sessionStorage.setItem('nb-race', 'list'));
    await h.a.click('#log-list article[data-id="user-1"] [data-delete]');
    await h.a.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    l = await get(h.a, LK); const t = await get(h.a, TK);
    ok('remove: another tab added a trip between the trash write and the list write; nothing of the other tab is lost', ids(l).includes('user-other') && ids(l).includes('user-1') && ids(l).includes('user-2'), { l: ids(l), t: ids(t) });
    ok('remove: the trash copy is taken back (the trip is still in the log, so nothing is doubled) and it says so', (t || []).length === 0 && /another tab/.test(await status(h.a)) && /wasn't removed/.test(await status(h.a)), { t: ids(t), s: await status(h.a) });
    await h.ctx.close();

    // Clear: the question is tied to the list it was asked about
    h = await tabs({ list: [T1(), T2()] });
    await openAll(h.a);
    await h.a.click('#clear-user-entries');
    await h.a.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await otherTab(h.b, LK, [T1(), T2(), OTHER()]);
    await wait(300);
    const stillOpen = await shown(h.a, 'log-ask-clear');
    if (stillOpen) await h.a.click('#log-ask-clear button:has-text("Move them")');
    await h.a.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    l = await get(h.a, LK);
    ok('Clear: a trip added by another tab after the question is not cleared', ids(l).includes('user-other') && l.length === 3, { l: ids(l), stillOpen });
    await h.ctx.close();

    // restore
    h = await tabs({ list: [T1()], trash: [tr(T2())] }, 1);
    await openAll(h.a);
    await h.a.evaluate(() => sessionStorage.setItem('nb-race', 'list'));
    await h.a.click('#log-trash-actions button:has-text("Restore all")');
    await h.a.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    l = await get(h.a, LK); const t2 = await get(h.a, TK);
    ok('restore: another tab wrote just before; nothing brought back, nothing lost, it says so', ids(l).join() === 'user-1,user-other' && ids(t2).join() === 'user-2' && /changed/.test(await status(h.a)), { l: ids(l), t: ids(t2), s: await status(h.a) });
    await h.ctx.close();

    // import through NightBiteLogIO
    h = await tabs({ list: [T1()] }, 1);
    await h.a.evaluate(() => sessionStorage.setItem('nb-race', 'list'));
    const r = await h.a.evaluate(f => window.NightBiteLogIO.importText(f), file([T3()]));
    l = await get(h.a, LK);
    ok('import: another tab wrote just before; nothing added, the other trip stays, it says so', r.error && /changed/.test(r.error) && ids(l).join() === 'user-1,user-other', { r, l: ids(l) });
    await h.ctx.close();
  });

  await runCase('marker', async () => {
    const h = await tabs({ list: [T1(), T2()], trash: [tr(T3())], moved: 'indexeddb' }, 1);
    const p = h.a;
    const before = [await raw(p, LK), await raw(p, TK)];
    ok('a note at the top says to reload', /new place/.test(await p.textContent('#log-guard')) && await shown(p, 'log-guard'), await p.textContent('#log-guard'));
    await clearW(p);
    await addTrip(p, 'Black crappie');
    ok('add refused, form kept, says to reload', await raw(p, LK) === before[0] && /reload/i.test(await status(p)) && (await p.inputValue('#bait')) === 'Jig', await status(p));
    await p.click('#log-list article[data-id="user-1"] [data-delete]');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('remove refused', await raw(p, LK) === before[0] && await raw(p, TK) === before[1] && /reload/i.test(await status(p)), await status(p));
    await openAll(p);
    await p.click('#clear-user-entries');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    if (await shown(p, 'log-ask-clear')) await p.click('#log-ask-clear button:has-text("Move them")');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('Clear refused', await raw(p, LK) === before[0] && await raw(p, TK) === before[1], { s: await status(p) });
    await p.click('#log-trash-actions button:has-text("Restore all")');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('restore refused', await raw(p, LK) === before[0] && await raw(p, TK) === before[1] && /reload/i.test(await status(p)), await status(p));
    await p.click('#log-trash-actions button:has-text("Empty the trash")');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await p.click('#log-ask-trash button:has-text("Empty the trash")');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('empty the trash refused', await raw(p, TK) === before[1] && /reload/i.test(await status(p)), await status(p));
    const r = await p.evaluate(f => window.NightBiteLogIO.importText(f), file([OTHER()]));
    ok('import refused, says to reload', r.error && /reload/i.test(r.error) && await raw(p, LK) === before[0], r);
    ok('nothing was written to any log key', (await writes(p)).length === 0, await writes(p));
    await h.ctx.close();

    const u = await tabs({ rawList: '{broken', moved: 'indexeddb' }, 1);
    await openAll(u.a);
    await u.a.click('#log-guard button:has-text("Start a new log")');
    await u.a.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await u.a.click('#log-ask-new-log button:has-text("Start a new log")');
    await u.a.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    const keys = await u.a.evaluate(() => Object.keys(localStorage).filter(k => /^nightbite-log-unreadable-/.test(k)));
    ok('Start a new log refused while the marker is set', await raw(u.a, LK) === '{broken' && keys.length === 0 && /reload/i.test(await status(u.a)), { keys, s: await status(u.a) });
    await u.ctx.close();

    const n = await tabs({ list: [T1()] }, 1);
    await n.a.click('#log-list article[data-id="user-1"] [data-delete]');
    await n.a.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('without the marker, Remove still works', (await get(n.a, LK)).length === 0 && (await get(n.a, TK)).length === 1 && !(await shown(n.a, 'log-guard')));
    await n.ctx.close();
  });

  await runCase('rollback', async () => {
    // the list write fails after the trash copy; meanwhile "the other tab" adds to the trash? -> we test the plain case still restores
    const h = await tabs({ list: [T1(), T2()] }, 1);
    const before = await raw(h.a, LK);
    await h.a.evaluate(() => { const P = Storage.prototype, s = P.setItem; P.setItem = function (k, v) { if (this === localStorage && k === 'nightbite-log-v1') throw new DOMException('full', 'QuotaExceededError'); return s.call(this, k, v); };
      const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v, key) { if (this.name === 'kv' && key === 'trips') throw new DOMException('full', 'QuotaExceededError'); return put.apply(this, arguments); }; });
    await h.a.click('#log-list article[data-id="user-1"] [data-delete]');
    await h.a.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('list write fails after the trash copy: trash goes back, trip stays', await raw(h.a, LK) === before && (await get(h.a, TK) || []).length === 0, { t: await raw(h.a, TK) });
    await h.ctx.close();
  });


  await runCase('review fixes', async () => {
    // Start a new log / trash: in-page question, refused when another tab changed the text after the question
    const g = await tabs({ rawList: '{broken' });
    let nativeDialog = false;
    g.a.on('dialog', d => { nativeDialog = true; d.accept().catch(() => {}); });
    await g.a.click('#log-guard button:has-text("Start a new log")');
    await g.a.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('Start a new log asks in the page (no native dialog)', !nativeDialog && await shown(g.a, 'log-ask-new-log'));
    await g.b.evaluate(k => window.__nbLogStore.write(k, '[]'), LK);      // the other tab started a new log
    await g.b.evaluate(k => window.__nbLogStore.write(k, JSON.stringify([{ id: 'user-T', sample: false, lake: 'hoover', date: '2026-11-05', location: 'x', bait: 'Worm', species: 'Bluegill', disposition: 'Released', notes: '' }])), LK);
    await wait(300);
    if (await shown(g.a, 'log-ask-new-log')) await g.a.click('#log-ask-new-log button:has-text("Start a new log")');
    await g.a.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    const l = await get(g.a, LK);
    ok('Start a new log does not reset a log another tab has since written', Array.isArray(l) && l.length === 1 && l[0].id === 'user-T', l);
    await g.ctx.close();

    // duplicate trash copies of one trip are restored once
    const d = await tabs({ list: [], trash: [tr(T1(), '2026-11-02T12:00:00.000Z'), tr(T1(), '2026-11-04T12:00:00.000Z')] }, 1);
    await openAll(d.a);
    await d.a.click('#log-trash-actions button:has-text("Restore all")');
    await d.a.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('two trash copies of one trip come back as one trip', (await get(d.a, LK)).length === 1 && (await get(d.a, TK)).length === 0, { l: await get(d.a, LK), t: await get(d.a, TK) });
    await d.ctx.close();

    // dry run, then this tab removes the trip the file has: Add must not bring it back silently
    const r = await tabs({ list: [T1()] }, 1);
    const f = path.join(OUT, 'same.json'); fs.writeFileSync(f, file([T2()]));
    await openAll(r.a);
    await r.a.setInputFiles('#log-import', f);
    await r.a.waitForSelector('#log-io-actions button:has-text("Add 1 trip")', { timeout: 5000 }).catch(() => {});
    const dryBefore = await r.a.$$eval('#log-io-actions button', b => b.map(x => x.textContent));
    await r.a.click('#log-list article[data-id="user-1"] [data-delete]');
    await r.a.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    const btns = await r.a.$$eval('#log-io-actions button', b => b.map(x => x.textContent));
    ok('a dry run was open, and after this tab changes the log it is closed', dryBefore.length > 0 && btns.length === 0, { dryBefore, btns });
    await r.ctx.close();
  });

  await runCase('load', async () => {
    const h = await tabs({ list: [T1()], trash: [tr(T2())], moved: 'indexeddb' }, 1);
    ok('loading writes nothing, marker included', (await writes(h.a)).length === 0, await writes(h.a));
    await h.ctx.close();
  });

  ok('no page errors (the simulated storage-full refusal aside)', !errs.filter(e => e !== 'full').length, errs);
  await br.close();
  console.log(`check-log-tabs: ${passes} pass, ${fails} fail`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL crashed :: ' + e.message); process.exit(1); });
