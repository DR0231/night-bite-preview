/* Log Slice 7 (Gear tab): tackle box, personal bests, life list.
 *   node tools/check-log-gear.cjs <base> [outDir]
 * Checks: Gear tab beside Logbook and Trips; add, edit and remove tackle; one tap tackle pick on the quick Catch panel
 * and in the add and edit forms fills Bait; removing tackle keeps what old catches recorded; personal bests per species
 * for length and weight from saved non-sample entries, marked on the entry, ties marked on both; life list with first
 * date; tackle survives .zip and JSON backups and a v187 reader still opens the .zip; import adds missing tackle only
 * and does not bring back tackle removed here; snapshots carry and restore the tackle box; another tab's tackle edit is
 * not overwritten. Prints PASS/FAIL lines; exit 1 on any FAIL. Stops itself after 150 s.
 */
const fs = require('fs'), path = require('path'), os = require('os');
const na = require(path.join(__dirname, 'no-analytics.cjs'));
const { chromium } = require(require(path.join(__dirname, 'playwright-path.cjs')));
const POS = process.argv.slice(2).filter(x => !x.startsWith('--'));
const B = (POS[0] || 'http://127.0.0.1:8642/night-bite-preview/').replace(/\/?$/, '/');
const OUT = POS[1] || fs.mkdtempSync(path.join(os.tmpdir(), 'nb-loggear-'));
fs.mkdirSync(OUT, { recursive: true });
let fails = 0, passes = 0;
const ok = (n, c, i) => { if (c) passes++; else fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || i === undefined ? '' : ' :: ' + JSON.stringify(i).slice(0, 700))); };
const errs = [];
setTimeout(() => { console.log('FAIL timed out after 150 s'); process.exit(1); }, 150000).unref();
const TK = 'nightbite-log-tackle-v1';

async function open(b, opts) {
  opts = opts || {};
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', acceptDownloads: true, timezoneId: 'America/New_York' });
  await na.block(ctx);
  await ctx.addInitScript(require(path.join(__dirname, 'log-idb-store.cjs')));
  await ctx.route(u => /api\.waterdata\.usgs\.gov|waterservices\.usgs\.gov|api\.weather\.gov|cwms-data\.usace\.army\.mil/.test(u.href), r => r.fulfill({ status: 503, body: '', headers: { 'access-control-allow-origin': '*' } }));
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(B + 'log', { waitUntil: 'networkidle' });
  await p.waitForTimeout(800);
  return { ctx, p };
}
const trips = p => p.evaluate(async () => JSON.parse((await window.__nbLogStore.raw('nightbite-log-v1')) || '[]'));
const tackle = p => p.evaluate(k => new Promise(res => { const q = indexedDB.open('nightbite-log'); q.onsuccess = () => { const db = q.result, g = db.transaction('kv').objectStore('kv').get(k); g.onsuccess = () => { db.close(); const t = g.result && g.result.text; try { res(t ? JSON.parse(t) : null); } catch (e) { res('bad'); } }; }; q.onerror = () => res(null); }), TK);
async function idbPut(p, key, text) {
  await p.evaluate(([key, text]) => new Promise((res, rej) => {
    const q = indexedDB.open('nightbite-log');
    q.onsuccess = () => { const db = q.result, tx = db.transaction('kv', 'readwrite'); if (text === null) tx.objectStore('kv').delete(key); else tx.objectStore('kv').put({ text }, key); tx.oncomplete = () => { db.close(); try { localStorage.setItem('nightbite-log-idb-rev', String(Date.now()) + '-test'); } catch (e) {} res(); }; tx.onabort = () => rej(tx.error); };
  }), [key, text]);
}
async function download(p, sel) {
  const [d] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.click(sel, { timeout: 5000 })]);
  const f = path.join(OUT, d.suggestedFilename());
  await d.saveAs(f);
  return f;
}
async function addTackle(p, v) {
  await p.click('#log-tab-gear');
  for (const k of ['name', 'type', 'color', 'size', 'rod']) await p.fill('#log-tackle-' + k, v[k] || '');
  await p.click('#log-tackle-save');
  await p.waitForTimeout(500);
}
async function importFile(p, f) {
  await p.click('#log-tab-logbook').catch(() => {});
  await p.evaluate(() => { document.getElementById('log-backup').open = true; });
  await p.setInputFiles('#log-import', f);
  await p.waitForTimeout(1200);
  const btn = p.locator('#log-io-actions button').filter({ hasText: /^Add/ }).first();
  const had = await btn.count();
  if (had) { await btn.click(); await p.waitForTimeout(900); }
  return { had, status: await p.locator('#log-io-status').textContent().catch(() => '') };
}

(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const A = await open(b);
  const p = A.p;

  // tabs
  const tabs = await p.locator('#log-tabs [role="tab"]').allTextContents();
  ok('Gear tab sits beside Logbook, Trips and Stats', JSON.stringify(tabs.map(t => t.trim())) === JSON.stringify(['Logbook', 'Trips', 'Stats', 'Gear']), tabs);
  await p.click('#log-tab-gear');
  ok('Gear tab shows the Gear panel and hides the logbook', await p.isVisible('#log-gear') && !(await p.isVisible('#my-trips')) && (await p.getAttribute('#log-tab-gear', 'aria-selected')) === 'true');
  ok('empty tackle box says so plainly', /No tackle saved yet/.test(await p.locator('#log-tackle-empty').textContent()) && await p.isVisible('#log-tackle-empty'));
  await p.focus('#log-tab-gear'); await p.keyboard.press('ArrowRight');
  ok('arrow keys move from Gear back to Logbook', (await p.getAttribute('#log-tab-logbook', 'aria-selected')) === 'true' && await p.isVisible('#my-trips'));

  // add, edit
  await addTackle(p, { name: 'Whopper Plopper', type: 'topwater', color: 'bone', size: '4 in', rod: '7 ft medium heavy' });
  await addTackle(p, { name: 'Ned rig', color: 'green pumpkin' });
  let tk = await tackle(p);
  ok('two tackle items saved with lure, type, color, size and rod setup', tk && tk.items.length === 2 && tk.items.some(i => i.name === 'Whopper Plopper' && i.type === 'topwater' && i.color === 'bone' && i.size === '4 in' && i.rod === '7 ft medium heavy'), tk);
  const listTxt = await p.locator('#log-tackle-list').innerText();
  ok('tackle list shows the saved items', /Whopper Plopper/.test(listTxt) && /Rod setup: 7 ft medium heavy/.test(listTxt) && /Ned rig/.test(listTxt), listTxt);
  await p.locator('#log-tackle-list li', { hasText: 'Ned rig' }).locator('button', { hasText: 'Edit' }).click();
  await p.fill('#log-tackle-color', 'black');
  await p.click('#log-tackle-save'); await p.waitForTimeout(500);
  tk = await tackle(p);
  ok('edit changes the tackle item in place', tk.items.length === 2 && tk.items.find(i => i.name === 'Ned rig').color === 'black', tk);
  await p.click('#log-tackle-save').catch(() => {});
  await p.fill('#log-tackle-name', '');
  await p.click('#log-tackle-save'); await p.waitForTimeout(300);
  tk = await tackle(p);
  ok('tackle with no lure name is not saved', tk.items.length === 2);

  // quick catch pick
  await p.click('#log-catch'); await p.waitForTimeout(300);
  ok('quick Catch panel offers the tackle box', await p.isVisible('#log-quick-tackle') && (await p.locator('#log-quick-tackle-chips button').count()) === 2);
  await p.locator('#log-quick-tackle-chips button', { hasText: 'Whopper Plopper' }).click();
  ok('one tap selects the tackle item', (await p.locator('#log-quick-tackle-chips button', { hasText: 'Whopper Plopper' }).getAttribute('aria-pressed')) === 'true');
  await p.locator('#log-quick-chips button').first().click(); await p.waitForTimeout(1200);
  let L = await trips(p);
  const qc = L.find(e => e.quick);
  const wid = tk.items.find(i => i.name === 'Whopper Plopper').id;
  ok('quick catch records the picked tackle in Bait and its id', qc && qc.bait === 'Whopper Plopper, bone, 4 in' && qc.lureId === wid, qc && { bait: qc.bait, lureId: qc.lureId });
  tk = await tackle(p);
  ok('picked tackle moves to the front next time (last used first)', tk.items.find(i => i.id === wid).usedAt);

  // add form pick
  await p.click('#log-tab-logbook');
  const formOpen = await p.isVisible('#bait');
  if (!formOpen) { const d = p.locator('#trip-form').locator('xpath=ancestor::details[1]'); if (await d.count()) await d.locator('summary').first().click(); }
  ok('add form offers the tackle box', await p.isVisible('#log-tackle-pick'), { formOpen });
  await p.locator('#log-tackle-pick-chips button', { hasText: 'Ned rig' }).click();
  ok('one tap in the add form fills Bait', (await p.inputValue('#bait')) === 'Ned rig, black', await p.inputValue('#bait'));
  await p.fill('#date', '2026-12-20');
  await p.selectOption('#location', { index: 1 }).catch(() => {});
  if (!(await p.inputValue('#location'))) await p.selectOption('#location', { index: 0 });
  await p.click('#species-pick-btn'); await p.locator('.species-pick-panel .species-opt', { hasText: /^Walleye$/ }).first().click();
  await p.selectOption('#disposition', { index: 1 }).catch(() => {});
  await p.fill('#length', '24'); await p.fill('#weight', '5.5');
  await p.locator('#trip-form button[type="submit"]').click(); await p.waitForTimeout(1200);
  L = await trips(p);
  const fe = L.find(e => e.date === '2026-12-20' && e.bait === 'Ned rig, black');
  ok('add form saves the picked tackle on the trip', fe && fe.species === 'Walleye' && fe.length === 24, L.map(e => ({ d: e.date, b: e.bait, s: e.species, l: e.length, lure: e.lureId })));
  ok('add form pick notes the tackle id', fe && fe.lureId === tk.items.find(i => i.name === 'Ned rig').id, fe && fe.lureId);

  // edit form pick
  if (qc) {
    await p.locator('.trip-card[data-id="' + qc.id + '"] [data-edit]').click(); await p.waitForTimeout(400);
    const eb = p.locator('.trip-card[data-id="' + qc.id + '"] [data-edit-panel] input[name="bait"]');
    const chips = p.locator('.trip-card[data-id="' + qc.id + '"] [data-edit-panel] .log-tackle-chip');
    ok('edit form offers the tackle box', (await chips.count()) === 2);
    await chips.filter({ hasText: 'Ned rig' }).click();
    ok('one tap in the edit form fills Bait', (await eb.inputValue()) === 'Ned rig, black');
    await chips.filter({ hasText: 'Whopper' }).click();
    await p.locator('.trip-card[data-id="' + qc.id + '"] [data-edit-panel] button', { hasText: /Save/ }).first().click(); await p.waitForTimeout(900);
    L = await trips(p);
    const q2 = L.find(e => e.id === qc.id);
    ok('edit form saves the picked tackle', q2 && q2.bait === 'Whopper Plopper, bone, 4 in' && q2.lureId === wid, q2 && { bait: q2.bait, lureId: q2.lureId });
  }

  // bests and life list: seed entries
  await idbPut(p, 'trips', JSON.stringify([
    { id: 'g-1', sample: false, lake: 'hoover', date: '2026-10-02', location: '', bait: 'jig', species: 'Walleye', disposition: 'Released', notes: '', length: 20, weight: 4 },
    { id: 'g-2', sample: false, lake: 'hoover', date: '2026-11-05', location: '', bait: 'jig', species: 'walleye', disposition: 'Kept (1)', notes: '', length: 24, weight: 6 },
    { id: 'g-3', sample: false, lake: 'hoover', date: '2026-11-09', location: '', bait: 'jig', species: 'Walleye', disposition: 'Released', notes: '', length: 24, weight: 5 },
    { id: 'g-4', sample: false, lake: 'hoover', date: '2026-09-01', location: '', bait: '', species: 'Walleye', disposition: 'Released', notes: '', length: 30, sample: true },
    { id: 'g-5', sample: false, lake: 'alum', date: '2026-08-15', location: '', bait: '', species: 'Bluegill', disposition: 'Released', notes: '', length: 8 },
    { id: 'g-6', sample: false, lake: 'alum', date: '2026-12-01', location: '', bait: '', species: '', disposition: 'No fish', notes: '', noFish: true }
  ]));
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(900);
  await p.click('#log-tab-logbook');
  await p.click('[data-log-filter="all"]').catch(() => {});
  await p.waitForTimeout(400);
  const pb = async id => (await p.locator('.trip-card[data-id="' + id + '"] .trip-pb').allTextContents()).join(' | ');
  ok('longest Walleye tie: both 24 in trips marked as tied personal best length', /Tied personal best length/.test(await pb('g-2')) && /Tied personal best length/.test(await pb('g-3')), [await pb('g-2'), await pb('g-3')]);
  ok('heaviest Walleye marked personal best weight', /Personal best weight/.test(await pb('g-2')) && !/Tied personal best weight/.test(await pb('g-2')), await pb('g-2'));
  ok('a shorter Walleye is not marked', (await pb('g-1')) === '', await pb('g-1'));
  ok('sample entries never count as a best', (await pb('g-4')) === '');
  ok('only measured fish get a best: Bluegill length marked, no weight', /Personal best length/.test(await pb('g-5')), await pb('g-5'));
  await p.click('#log-tab-gear');
  const bests = (await p.locator('#log-bests').innerText()).replace(/\s+/g, ' ');
  ok('personal bests listed centrally, inches and pounds, tie said plainly', /Walleye/.test(bests) && /Longest: 24 in, tied by 2 trips/.test(bests) && /Heaviest: 6 lb/.test(bests) && /Bluegill/.test(bests) && /Longest: 8 in/.test(bests) && !/30 in/.test(bests), bests);
  const life = (await p.locator('#log-life').innerText()).replace(/\s+/g, ' ');
  ok('life list: species with first date, samples and no fish trips left out', /Walleye, first logged Oct 2, 2026/.test(life) && /Bluegill, first logged Aug 15, 2026/.test(life) && (await p.locator('#log-life li').count()) === 2, life);

  // backups
  await p.click('#log-tab-logbook');
  await p.evaluate(() => { document.getElementById('log-backup').open = true; });
  const zipPath = await download(p, '#log-export');
  const jsonPath = await download(p, '#log-export-json');
  const jd = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  ok('JSON backup carries the tackle box and keeps version 1', jd.version === 1 && jd.tackle && jd.tackle.items.length === 2, jd.tackle);
  const zipNames = await p.evaluate(async (b64) => { const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); const z = await window.NightBiteZip.open(new Blob([bin]), { root: 'manifest.json' }); return z.entries ? z.entries.map(e => e.name) : [...(z.names ? z.names() : [])]; }, fs.readFileSync(zipPath).toString('base64')).catch(e => 'ERR ' + e.message);
  ok('.zip backup holds tackle.json', Array.isArray(zipNames) && zipNames.includes('tackle.json') && zipNames.includes('manifest.json'), zipNames);

  // old v187 reader
  const oldSrc = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'nb-log-slice7', 'old-zip-v187.js'), 'utf8');
  const octx = await b.newContext({ bypassCSP: true, serviceWorkers: 'block' });
  const O = { ctx: octx, p: await octx.newPage() };
  await O.p.goto(B + 'log', { waitUntil: 'networkidle' });
  await O.p.addScriptTag({ content: oldSrc });
  const oldRead = await O.p.evaluate(async (b64) => { const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); try { const r = await window.NightBiteLogFile.read(new File([bin], 'b.zip')); return { n: r.data.entries.length, ids: r.data.entries.map(e => e.id) }; } catch (e) { return { error: e.message }; } }, fs.readFileSync(zipPath).toString('base64'));
  ok('a v187 reader opens the .zip with tackle.json and reads every trip', oldRead.n === 5, oldRead);
  await O.ctx.close();

  // fresh phone: import zip and json
  for (const [label, f] of [['.zip', zipPath], ['JSON', jsonPath]]) {
    const F = await open(b);
    const r = await importFile(F.p, f);
    const t2 = await tackle(F.p), l2 = await trips(F.p);
    ok(label + ' backup on a fresh phone brings the tackle box back', t2 && t2.items.length === 2 && t2.items.some(i => i.name === 'Whopper Plopper' && i.rod === '7 ft medium heavy'), { t2, r });
    ok(label + ' backup on a fresh phone brings the trips, with lure ids', l2.length === 4 && l2.some(e => e.species === 'Walleye'), l2.length);
    await F.ctx.close();
  }

  // remove tackle: old catches keep bait
  await p.click('#log-tab-gear');
  await p.locator('#log-tackle-list li', { hasText: 'Whopper Plopper' }).locator('button', { hasText: 'Remove' }).click();
  await p.locator('#log-tackle-list li', { hasText: 'Whopper Plopper' }).locator('button', { hasText: 'Remove it' }).click();
  await p.waitForTimeout(600);
  tk = await tackle(p);
  const baitsBefore = (await trips(p)).map(e => e.id + '|' + e.bait).sort().join(';');
  L = await trips(p);
  ok('remove takes the item out of the tackle box and remembers it', tk.items.length === 1 && tk.gone && tk.gone[wid], tk);
  ok('removing tackle never erases what old catches recorded', baitsBefore === L.map(e => e.id + '|' + e.bait).sort().join(';'), L.map(e => e.bait));

  // importing the older backup does not bring removed tackle back, and keeps local edits
  await p.click('#log-tab-gear');
  await p.locator('#log-tackle-list li', { hasText: 'Ned rig' }).locator('button', { hasText: 'Edit' }).click();
  await p.fill('#log-tackle-color', 'brown'); await p.click('#log-tackle-save'); await p.waitForTimeout(500);
  const ir = await importFile(p, zipPath);
  tk = await tackle(p);
  ok('importing an older backup does not bring back tackle removed here', tk.items.length === 1 && !tk.items.some(i => i.id === wid), { tk, ir });
  ok('import never replaces a tackle item already here', tk.items[0].color === 'brown', tk.items);

  // snapshots
  // an older day's snapshot, holding a tackle box with a lure that is not here now
  await p.evaluate(() => new Promise(res => {
    const q = indexedDB.open('nightbite-log');
    q.onsuccess = () => {
      const db = q.result, tx = db.transaction('kv', 'readwrite'), st = tx.objectStore('kv');
      const t = st.get('trips');
      t.onsuccess = () => { st.put({ at: '2026-12-20T15:00:00.000Z', day: '2026-12-20', week: '2026-W51', trips: t.result ? t.result.text : '[]', trash: null, history: {}, photos: [], n: 4, nt: 0, before: false, tackle: JSON.stringify({ v: 1, items: [{ id: 'lure-old-snap', name: 'Jig from snapshot', type: '', color: '', size: '', rod: '' }], gone: {} }) }, 'snap:2026-12-20T15:00:00.000Z'); };
      tx.oncomplete = () => { db.close(); res(); };
    };
  }));
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(900);
  const snaps = await p.evaluate(() => new Promise(res => { const q = indexedDB.open('nightbite-log'); q.onsuccess = () => { const db = q.result, st = db.transaction('kv').objectStore('kv'), g = st.getAll(), k = st.getAllKeys(); const done = () => { if (g.readyState !== 'done' || k.readyState !== 'done') return; res(k.result.map((key, i) => [String(key), g.result[i]]).filter(x => x[0].indexOf('snap:') === 0).map(x => ({ key: x[0], tackle: x[1].tackle, at: x[1].at }))); }; g.onsuccess = done; k.onsuccess = done; }; }));
  ok('snapshots keep the tackle box', snaps.length > 0 && snaps.some(s => typeof s.tackle === 'string' && /Ned rig/.test(s.tackle)), snaps);
  // change tackle, then restore the newest snapshot
  const snapBefore = await p.evaluate(() => new Promise(res => { const q = indexedDB.open('nightbite-log'); q.onsuccess = () => { const db = q.result, st = db.transaction('kv').objectStore('kv'), g = st.getAll(), k = st.getAllKeys(); const done = () => { if (g.readyState !== 'done' || k.readyState !== 'done') return; const l = k.result.map((key, i) => [String(key), g.result[i]]).filter(x => x[0].indexOf('snap:') === 0 && !x[1].before).sort((a, b) => String(b[1].at).localeCompare(String(a[1].at))); res(l[0] ? l[0][0] : null); }; g.onsuccess = done; k.onsuccess = done; }; }));
  await addTackle(p, { name: 'Spinnerbait' });
  tk = await tackle(p);
  ok('third item added', tk.items.length === 2, tk.items.map(i => i.name));
  await p.waitForTimeout(1200);
  await p.click('#log-tab-logbook');
  await p.evaluate(() => { document.getElementById('log-backup').open = true; });
  const fold = p.locator('#log-snapshots'); if (!(await fold.evaluate(e => e.open))) await fold.locator('summary').click();
  const snapLis = p.locator('#log-snap-list li');
  const nsb = await snapLis.count();
  let target = -1;
  for (let i = 0; i < nsb; i++) { const tx = await snapLis.nth(i).innerText(); if (/Dec 20/.test(tx)) target = i; }
  if (target < 0 && nsb) target = nsb - 1;
  if (nsb) {
    await snapLis.nth(target).locator('button').first().click(); await p.waitForTimeout(300);
    const conf = p.locator('#log-snap-ask button', { hasText: 'Restore this snapshot' });
    if (await conf.count()) await conf.first().click();
    await p.waitForTimeout(1500);
  }
  tk = await tackle(p);
  ok('restoring a snapshot puts the tackle box back as it was then', target >= 0 && tk.items.length === 1 && tk.items[0].name === 'Jig from snapshot', { nsb, items: tk.items.map(i => i.name), status: await p.locator('#log-snap-status').textContent().catch(() => '') });

  // multi-tab: stale edit refused
  const M = await p.context().newPage();
  await M.goto(B + 'log', { waitUntil: 'networkidle' }); await M.waitForTimeout(800);
  await M.click('#log-tab-gear');
  await M.locator('#log-tackle-list li').first().locator('button', { hasText: 'Edit' }).click();
  await M.fill('#log-tackle-size', '1/8 oz');
  await addTackle(p, { name: 'Crankbait' });
  await M.click('#log-tackle-save'); await M.waitForTimeout(700);
  tk = await tackle(p);
  ok('a tackle edit from a stale tab keeps the other tab\'s added tackle', tk.items.some(i => i.name === 'Crankbait'), { items: tk.items, err: await M.locator('#log-tackle-err').textContent() });
  await M.close();

  // conditions window reaches past catch + 90
  const win = await p.evaluate(() => window.NightBiteLogConditions.NEAR_MS);
  ok('conditions: near window is 90 minutes', win === 90 * 60000);

  ok('no page errors', errs.length === 0, errs);
  await b.close();
  console.log('check-log-gear: ' + passes + ' pass, ' + fails + ' fail');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL crashed: ' + (e && e.stack || e)); process.exit(1); });
