#!/usr/bin/env node
/* Log Slice 10 (js/log-more.js, js/log-csv.js): folder auto-backup and CSV import.
 *   node tools/check-log-folder-csv.cjs <base> [outDir]
 * The directory picker is stubbed with a folder in the browser's own private file system (OPFS), so no dialog opens.
 * Cases: off by default; unsupported browser message; pick a folder and write a verified Night Bite Log File; a save
 * writes again after the debounce; only its own older files are removed and other files stay; off switch; permission
 * revoked shows Reconnect folder; missing folder is said plainly; the backup chip counts a folder backup.
 * CSV: BOM, quoted commas and newlines; column guesses; cm and kg become in and lb; preview before add; snapshot first;
 * the same CSV twice adds nothing the second time; coordinates are not saved; unmatched water uses the default; caps.
 * Internal timeout. Prints PASS/FAIL; exit 1 on any FAIL. */
const fs = require('fs'), path = require('path'), os = require('os');
const { chromium } = require(require(path.join(__dirname, 'playwright-path.cjs')));
const na = require(path.join(__dirname, 'no-analytics.cjs'));
const B = (process.argv[2] || 'http://127.0.0.1:8710/night-bite-preview/').replace(/\/?$/, '/');
const OUT = process.argv[3] || fs.mkdtempSync(path.join(os.tmpdir(), 'nb-logfoldercsv-'));
fs.mkdirSync(OUT, { recursive: true });
let fails = 0, passes = 0;
function ok(name, cond, info) {
  if (cond) passes++; else fails++;
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (info !== undefined && !cond ? ' :: ' + JSON.stringify(info).slice(0, 600) : ''));
}
const LIMIT = setTimeout(() => { console.log('FAIL internal timeout'); process.exit(1); }, 240000);
const KEY = 'nightbite-log-v1';
const trip = (id, o) => Object.assign({ id, sample: false, lake: 'hoover', date: '2026-10-30', location: 'Sunbury Road ramp', bait: 'Cut shad', species: 'Channel catfish', disposition: 'Released', notes: '' }, o || {});

// stub: showDirectoryPicker returns a subfolder of OPFS; permission is controlled by window.__perm
const STUB = () => {
  window.__perm = 'granted';
  window.__picks = 0;
  if (window.FileSystemHandle && FileSystemHandle.prototype.queryPermission) {
    const oq = FileSystemHandle.prototype.queryPermission, orq = FileSystemHandle.prototype.requestPermission;
    FileSystemHandle.prototype.queryPermission = async function (o) { return window.__perm !== 'granted' ? window.__perm : oq.call(this, o); };
    FileSystemHandle.prototype.requestPermission = async function (o) { window.__permAsked = (window.__permAsked || 0) + 1; return window.__perm !== 'granted' ? window.__perm : orq.call(this, o); };
  }
  window.showDirectoryPicker = async () => {
    window.__picks++;
    const root = await navigator.storage.getDirectory();
    const d = await root.getDirectoryHandle('nb-backup-test', { create: true });
    d.queryPermission = async () => window.__perm;
    d.requestPermission = async () => { window.__permAsked = (window.__permAsked || 0) + 1; return window.__perm; };
    return d;
  };
};
const NOFS = () => { try { delete window.showDirectoryPicker; } catch (e) {} window.showDirectoryPicker = undefined; };

async function opfsList(p) {
  return p.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    let d; try { d = await root.getDirectoryHandle('nb-backup-test'); } catch (e) { return []; }
    const out = [];
    for await (const [n, h] of d.entries()) { const f = h.kind === 'file' ? await h.getFile() : null; out.push([n, f ? f.size : -1]); }
    return out.sort();
  });
}
async function opfsCheck(p, name) {
  return p.evaluate(async (n) => {
    const root = await navigator.storage.getDirectory();
    const d = await root.getDirectoryHandle('nb-backup-test');
    const f = await (await d.getFileHandle(n)).getFile();
    try { const z = await window.NightBiteLogFile.read(f); return { ok: true, entries: z.data && z.data.entries ? z.data.entries.length : (z.data || []).length }; }
    catch (e) { return { ok: false, why: String(e && (e.reason || e.message)) }; }
  }, name);
}

(async () => {
  const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: na.args() });
  const errs = [];
  async function open(seed, init) {
    const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', acceptDownloads: true });
    await na.block(ctx);
    await ctx.addInitScript(require('./log-idb-store.cjs'));
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message));
    if (seed) await p.addInitScript(s => { if (!sessionStorage.getItem('nb-seeded')) { sessionStorage.setItem('nb-seeded', '1'); localStorage.setItem('nightbite-log-v1', JSON.stringify(s)); } }, seed);
    if (init) await p.addInitScript(init);
    await p.goto(B + 'log', { waitUntil: 'networkidle' });
    await p.waitForFunction(() => !!window.NightBiteLogMore && !!document.getElementById('log-folder'), null, { timeout: 15000 });
    return { ctx, p };
  }
  const saved = p => p.evaluate(async k => (await window.__nbLogStore.list(k)) || [], KEY);
  async function addCatch(p) {
    await p.click('#log-catch');
    await p.waitForSelector('#log-quick-chips button', { timeout: 5000 });
    await p.click('#log-quick-chips button');
    await p.waitForTimeout(300);
  }
  async function run(name, fn) { try { await fn(); } catch (e) { ok(name + ': ran without crashing', false, e.message.split('\n')[0]); } }

  await run('folder', async () => {
    const { ctx, p } = await open([trip('user-1')], STUB);
    await p.evaluate(() => { document.getElementById('log-backup').open = true; document.getElementById('log-folder').open = true; });
    let st = await p.textContent('#log-folder-status');
    ok('folder: off by default', /off/.test(st) && (await opfsList(p)).length === 0, st);
    ok('folder: offers Choose a folder', await p.locator('#log-folder-actions button', { hasText: 'Choose a folder' }).count() === 1);
    await p.locator('#log-folder-actions button', { hasText: 'Choose a folder' }).click();
    await p.waitForFunction(() => window.NightBiteLogMore.folder.last, null, { timeout: 20000 }).catch(() => {});
    let files = await opfsList(p);
    ok('folder: choosing a folder writes one Night Bite Log File', files.length === 1 && /^night-bite-log-\d{4}-\d{2}-\d{2}-\d{6}\.zip$/.test(files[0][0]), files);
    if (files.length) { const c = await opfsCheck(p, files[0][0]); ok('folder: the written file reads back and passes its checksums', c.ok && c.entries === 1, c); }
    st = await p.textContent('#log-folder-status');
    ok('folder: status says it is on', /is on/.test(st), st);
    const chip = await p.getAttribute('#log-chip', 'data-state');
    ok('folder: a folder backup counts toward the backup chip', chip === 'green', chip);
    const stored = await p.evaluate(() => new Promise(res => { const r = indexedDB.open('nightbite-log', 1); r.onsuccess = () => { const q = r.result.transaction('kv').objectStore('kv').get('folder-backup-v1'); q.onsuccess = () => res(q.result ? { on: q.result.on, hasHandle: !!q.result.handle, name: q.result.name } : null); }; }));
    ok('folder: the folder handle is kept in IndexedDB', stored && stored.on && stored.hasHandle, stored);

    // another file in the folder must never be touched
    await p.evaluate(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('nb-backup-test'); const w = await (await d.getFileHandle('my-notes.txt', { create: true })).createWritable(); await w.write('keep me'); await w.close();
      const w2 = await (await d.getFileHandle('night-bite-log-2020-01-01-000000.zip', { create: true })).createWritable(); await w2.write('not ours'); await w2.close(); });
    for (let i = 0; i < 6; i++) { await addCatch(p); await p.waitForTimeout(4500); await p.evaluate(() => window.NightBiteLogMore.runFolder(true)); }
    files = await opfsList(p);
    const ours = files.filter(f => /^night-bite-log-/.test(f[0]) && f[0] !== 'night-bite-log-2020-01-01-000000.zip');
    ok('folder: several saves in a few minutes keep only the newest 3 of its own backups', ours.length === 3, files);
    ok('folder: other files in the folder are untouched, even one named like a backup', files.some(f => f[0] === 'my-notes.txt') && files.some(f => f[0] === 'night-bite-log-2020-01-01-000000.zip' && f[1] === 8), files);
    const newest = ours[ours.length - 1];
    if (newest) { const c = await opfsCheck(p, newest[0]); ok('folder: newest backup holds the new catches', c.ok && c.entries >= 7, c); }

    // retention across days: seed older days written by this feature, plus an older day it did not write
    await p.evaluate(async () => {
      const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('nb-backup-test');
      const src = []; for await (const [n, h] of d.entries()) if (/^night-bite-log-2026-12/.test(n) && h.kind === 'file') src.push(n);
      const bytes = await (await (await d.getFileHandle(src.sort().pop())).getFile()).arrayBuffer();
      const names = [];
      for (let day = 10; day <= 19; day++) for (const t of ['080000', '200000']) { const n = 'night-bite-log-2026-12-' + day + '-' + t + '.zip'; const w = await (await d.getFileHandle(n, { create: true })).createWritable(); await w.write(bytes); await w.close(); names.push(n); }
      const rec = await new Promise(res => { const r = indexedDB.open('nightbite-log', 1); r.onsuccess = () => { const q = r.result.transaction('kv').objectStore('kv').get('folder-backup-v1'); q.onsuccess = () => res(q.result); }; });
      rec.files = rec.files.concat(names.filter(n => !n.startsWith('night-bite-log-2026-12-10')));   // day 10 files are not ours
      await new Promise(res => { const r = indexedDB.open('nightbite-log', 1); r.onsuccess = () => { const tx = r.result.transaction('kv', 'readwrite'); tx.objectStore('kv').put(rec, 'folder-backup-v1'); tx.oncomplete = res; }; });
    });
    await p.reload({ waitUntil: 'networkidle' });
    await p.waitForFunction(() => !!window.NightBiteLogMore && !!document.getElementById('log-folder'), null, { timeout: 15000 });
    await p.evaluate(() => { document.getElementById('log-backup').open = true; document.getElementById('log-folder').open = true; });
    await addCatch(p);
    await p.evaluate(() => window.NightBiteLogMore.runFolder(true));
    await p.waitForTimeout(800);
    files = await opfsList(p);
    const names = files.map(f => f[0]);
    const today = names.filter(n => /^night-bite-log-/.test(n) && !/^night-bite-log-2026-12-1\d-/.test(n) && n !== 'night-bite-log-2020-01-01-000000.zip');
    const keptDays = []; for (let day = 10; day <= 19; day++) keptDays.push([day, names.includes('night-bite-log-2026-12-' + day + '-200000.zip'), names.includes('night-bite-log-2026-12-' + day + '-080000.zip')]);
    ok('folder: keeps the newest 3 plus the newest file from each of the 7 most recent earlier days', today.length === 3 && keptDays.slice(3).filter(x => x[1]).length === 7 && keptDays.slice(3).every(x => x[1]) && !keptDays[1][1] && !keptDays[2][1], { today, keptDays, names });
    ok('folder: keeps only the newest file of an earlier day', keptDays.slice(3).every(x => !x[2]), keptDays);
    ok('folder: earlier-day files it did not write are left alone', keptDays[0][1] && keptDays[0][2], keptDays);
    ok('folder: other files still untouched', names.includes('my-notes.txt') && names.includes('night-bite-log-2020-01-01-000000.zip'), names);

    // debounced save
    const before = (await opfsList(p)).length;
    await addCatch(p);
    await p.waitForTimeout(7000);
    const after = await opfsList(p);
    const cnt = await saved(p);
    const lastName = await p.evaluate(() => window.NightBiteLogMore.folder.last && window.NightBiteLogMore.folder.last.name);
    const c2 = lastName ? await opfsCheck(p, lastName) : { ok: false };
    ok('folder: a save writes a backup after the debounce, without blocking the save', cnt.length >= 8 && c2.ok && c2.entries === cnt.length, { before, after: after.length, saved: cnt.length, c2 });

    // permission revoked
    await p.evaluate(() => { window.__perm = 'prompt'; });
    await addCatch(p);
    await p.evaluate(() => window.NightBiteLogMore.runFolder(true));
    st = await p.textContent('#log-folder-status');
    ok('folder: revoked permission asks to reconnect', /needs your OK/.test(st) && await p.locator('#log-folder-actions button', { hasText: 'Reconnect folder' }).count() === 1, st);
    await p.evaluate(() => { window.__perm = 'granted'; });
    await p.locator('#log-folder-actions button', { hasText: 'Reconnect folder' }).click();
    await p.waitForTimeout(1500);
    st = await p.textContent('#log-folder-status');
    ok('folder: one tap reconnects', /is on/.test(st), st);

    // off switch
    await p.locator('#log-folder-actions button', { hasText: 'Turn off folder auto-backup' }).click();
    await p.waitForTimeout(500);
    st = await p.textContent('#log-folder-status');
    const n0 = (await opfsList(p)).map(f => f.join(':')).join('|');
    await addCatch(p);
    await p.waitForTimeout(6000);
    const n1 = (await opfsList(p)).map(f => f.join(':')).join('|');
    ok('folder: off switch stops folder backups', /is off/.test(st) && n0 === n1, { st, n0, n1 });
    await ctx.close();
  });

  await run('missing folder', async () => {
    const { ctx, p } = await open([trip('user-1')], STUB);
    await p.evaluate(() => { document.getElementById('log-backup').open = true; document.getElementById('log-folder').open = true; });
    await p.locator('#log-folder-actions button', { hasText: 'Choose a folder' }).click();
    await p.waitForFunction(() => window.NightBiteLogMore.folder.last, null, { timeout: 20000 }).catch(() => {});
    await p.evaluate(async () => { await (await navigator.storage.getDirectory()).removeEntry('nb-backup-test', { recursive: true }); });
    await p.evaluate(() => window.NightBiteLogMore.runFolder(true));
    await p.waitForTimeout(500);
    const st = await p.textContent('#log-folder-status');
    ok('folder: a missing folder is said plainly', /can't be found/.test(st), st);
    await ctx.close();
  });

  await run('unsupported', async () => {
    const { ctx, p } = await open([trip('user-1')], NOFS);
    const st = await p.textContent('#log-folder-status');
    ok('folder: unsupported browser says so and points to the normal backup', /can't save to a folder/.test(st) && /Save backup/.test(st), st);
    ok('folder: unsupported browser shows no folder buttons', await p.locator('#log-folder-actions button').count() === 0);
    await ctx.close();
  });

  await run('csv', async () => {
    const { ctx, p } = await open([trip('user-1', { species: 'Walleye', date: '2026-10-03', notes: 'from csv' })], STUB);
    await p.evaluate(() => { document.getElementById('log-backup').open = true; document.getElementById('log-csv').open = true; });
    const csv = '\uFEFFDate,Species,Length (cm),Weight (kg),Lure,Lake,Spot,Released,Count,Notes,Latitude,Longitude,Photo\r\n' +
      '2026-10-03,Walleye,60,2.5,Jig,Hoover Reservoir,Sunbury Road ramp,yes,1,"from csv",40.1,-82.8,https://example.com/a.jpg\r\n' +
      '10/05/2026,"Sauger, big",50,1,Crankbait,Alum Creek Lake,,no,2,"line one\nline two",,,\r\n' +
      '2026-10-06,Bluegill,20,0.2,Worm,Mystery Pond,,yes,1,,40.05,-82.80,\r\n' +
      'not a date,Carp,,,,,,,,,\r\n';
    const f = path.join(OUT, 'catches.csv'); fs.writeFileSync(f, csv);
    const reqs = [];
    p.on('request', r => { if (/example\.com/.test(r.url())) reqs.push(r.url()); });
    await p.setInputFiles('#log-csv-file', f);
    await p.waitForSelector('#log-csv-box:not([hidden]) #log-csv-map-date', { timeout: 8000 });
    const guess = await p.evaluate(() => { const g = id => { const s = document.getElementById(id); return s ? s.options[s.selectedIndex].textContent : null; }; return { date: g('log-csv-map-date'), sp: g('log-csv-map-species'), len: g('log-csv-map-length'), wt: g('log-csv-map-weight'), lu: g('log-csv-len-unit'), wu: g('log-csv-wt-unit'), water: g('log-csv-map-water'), rel: g('log-csv-map-released') }; });
    ok('csv: columns and units are guessed from the headers', guess.date === 'Date' && guess.sp === 'Species' && guess.len === 'Length (cm)' && guess.wt === 'Weight (kg)' && guess.lu === 'Centimeters' && guess.wu === 'Kilograms' && guess.water === 'Lake' && guess.rel === 'Released', guess);
    ok('csv: a date that could be month/day or day/month asks which', await p.locator('#log-csv-date-order').count() === 1);
    await p.locator('#log-csv-box button', { hasText: 'Preview' }).click();
    await p.waitForTimeout(400);
    ok('csv: preview waits until the date order is chosen', /Choose which one/.test(await p.textContent('#log-csv-status')) && await p.locator('#log-csv-preview').count() === 0);
    await p.selectOption('#log-csv-date-order', 'MDY');
    const n0 = (await saved(p)).length;
    await p.locator('#log-csv-box button', { hasText: 'Preview' }).click();
    await p.waitForSelector('#log-csv-preview', { timeout: 8000 });
    const prev = await p.textContent('#log-csv-box');
    ok('csv: preview shows converted inches and pounds', /23\.62 in/.test(prev) && /5\.51 lb/.test(prev), prev.slice(0, 800));
    ok('csv: preview says coordinates are not saved and photo links are not downloaded', /Coordinates are not saved/.test(prev) && /Photo links are not downloaded/.test(prev), prev.slice(0, 800));
    ok('csv: preview says the unmatched water goes under the default', /Mystery Pond|isn't on the site/.test(prev) && /Hoover Reservoir/.test(prev), prev.slice(0, 900));
    ok('csv: nothing is saved by the preview', (await saved(p)).length === n0);
    await p.locator('#log-csv-box button', { hasText: /^Add / }).click();
    await p.waitForFunction(() => /Added|No new/.test(document.getElementById('log-csv-status').textContent), null, { timeout: 10000 }).catch(() => {});
    let list = await saved(p);
    const status = await p.textContent('#log-csv-status');
    ok('csv: Add adds the rows through the import path; the look-alike of a trip here is kept', list.length === n0 + 3, { status, n: list.length, list });
    const sauger = list.find(e => /Sauger/.test(e.species));
    ok('csv: quoted comma and newline survive', sauger && sauger.species === 'Sauger, big' && /line one\nline two/.test(sauger.notes) && sauger.lake === 'alum' && sauger.date === '2026-10-05', sauger);
    ok('csv: kept with count 2', sauger && sauger.disposition === 'Kept (2)' && sauger.count === 2, sauger);
    const blue = list.find(e => e.species === 'Bluegill');
    ok('csv: unmatched water uses the default water', blue && blue.lake === 'hoover', blue);
    ok('csv: no coordinates are stored', list.every(e => !JSON.stringify(e).match(/40\.1|-82\.8|latitude|longitude/i)), list);
    ok('csv: photo links are never fetched', reqs.length === 0, reqs);
    ok('csv: the bad date row is left out', !list.some(e => e.species === 'Carp'));
    const snaps = await p.evaluate(() => new Promise(res => { const r = indexedDB.open('nightbite-log', 1); r.onsuccess = () => { const s = r.result.transaction('kv').objectStore('kv'); const q = s.getAllKeys(); q.onsuccess = () => res(q.result.filter(k => /snap/.test(String(k)) && /before/.test(String(k))).length); }; }));
    ok('csv: a snapshot is taken before the import', snaps >= 1, snaps);

    fs.mkdirSync(OUT, { recursive: true });
    fs.copyFileSync(f, path.join(OUT, 'catches-again.csv'));   // same contents, new path, so the change event fires again
    await p.setInputFiles('#log-csv-file', path.join(OUT, 'catches-again.csv'));
    await p.waitForSelector('#log-csv-box:not([hidden]) #log-csv-map-date', { timeout: 8000 });
    if (await p.locator('#log-csv-date-order').count()) await p.selectOption('#log-csv-date-order', 'MDY');
    await p.locator('#log-csv-box button', { hasText: 'Preview' }).click();
    await p.waitForSelector('#log-csv-preview', { timeout: 8000 });
    const prev2 = await p.textContent('#log-csv-box');
    const addBtn = await p.locator('#log-csv-box button', { hasText: /^Add / }).count();
    if (addBtn) await p.locator('#log-csv-box button', { hasText: /^Add / }).click();
    await p.waitForTimeout(1200);
    ok('csv: opening the same CSV again adds nothing', (await saved(p)).length === list.length, { prev2: prev2.slice(0, 500), addBtn, n: (await saved(p)).length });

    // GPS: within 1 km of a named ramp snaps to it; farther away snaps to nothing; coordinates never stored
    const gps = path.join(OUT, 'gps.csv');
    fs.writeFileSync(gps, 'Date,Species,Lake,Latitude,Longitude\n2026-10-07,Crappie,Hoover Reservoir,40.1755,-82.8744\n2026-10-08,Crappie,Hoover Reservoir,40.05,-82.80\n');
    await p.setInputFiles('#log-csv-file', gps);
    await p.waitForSelector('#log-csv-box:not([hidden]) #log-csv-map-date', { timeout: 8000 });
    await p.locator('#log-csv-box button', { hasText: 'Preview' }).click();
    await p.waitForSelector('#log-csv-preview', { timeout: 8000 });
    const gp = await p.textContent('#log-csv-box');
    await p.locator('#log-csv-box button', { hasText: /^Add / }).click();
    await p.waitForTimeout(1500);
    const cr = (await saved(p)).filter(e => e.species === 'Crappie');
    ok('csv: coordinates within 1 km snap to the named ramp, farther ones do not, and none are stored', /1 row got the nearest named spot/.test(gp) && cr.length === 2 && cr.some(e => e.location === 'Sunbury Road ramp') && cr.some(e => !e.location) && cr.every(e => !/40\.|-82\./.test(JSON.stringify(e))), { gp: gp.slice(0, 300), cr });

    // caps
    const big = path.join(OUT, 'many.csv');
    fs.writeFileSync(big, 'Date,Species\n' + Array.from({ length: 20001 }, (_, i) => '2026-10-01,Bass').join('\n'));
    await p.setInputFiles('#log-csv-file', big);
    await p.waitForTimeout(1500);
    ok('csv: too many rows is refused', /too many/.test(await p.textContent('#log-csv-status')), await p.textContent('#log-csv-status'));
    const cut = path.join(OUT, 'cut.csv'); fs.writeFileSync(cut, 'Date,Species,Notes\n2026-10-01,Bass,"never closed\n');
    await p.setInputFiles('#log-csv-file', cut);
    await p.waitForTimeout(800);
    ok('csv: a CSV cut short inside quotes is refused', /cut short/.test(await p.textContent('#log-csv-status')), await p.textContent('#log-csv-status'));
    await ctx.close();
  });

  ok('no page errors', errs.length === 0, errs);
  await br.close();
  clearTimeout(LIMIT);
  console.log(passes + ' pass, ' + fails + ' fail');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL crashed :: ' + e.message); process.exit(1); });
