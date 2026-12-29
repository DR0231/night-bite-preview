/* Log Slice 4 photos (js/log-photos.js, js/log-zip.js, js/log.js): kept originals, location removal, gallery, EXIF
 * suggestions, originals in backups, the space meter, and a 500 photo library with a restore.
 *   node tools/check-log-photo-originals.cjs <base> [outDir] [--no-500]
 * The 500 photo case takes about 30 seconds; --no-500 skips it.
 * Test photos are made here with Pillow (python3): a 1600x1200 JPEG at Twin Bridges ramp with a date and GPS, one with
 * no EXIF, one taken far away, one about 2 km from Twin Bridges ramp, and one between Cowan's West End ramp and South
 * Shore Marina (about 110 m apart).
 * Checks: defaults (space saver, originals off, "Remove location when I save" off); EXIF date and spot fill in only an
 * untouched default date and an empty spot, and never change what the user picked (offer buttons instead); a photo more
 * than 1 km from any named spot suggests none; two spots nearly equally close are offered, not filled in; a kept original
 * keeps its location unless removal is on, and then loses the location but keeps the date; settings are remembered; the
 * larger view offers the original; the gallery lists every photo; the .zip (manifest still version 2) and the JSON backup
 * carry originals and restore them; a v184 style .zip without originals restores; a damaged original is left out and its
 * photo still comes in; the space meter shows measured photo storage and no made-up estimate when the API is missing,
 * and warns at 80%; 500 photos: gallery, .zip and restore on a fresh phone with checksums.
 * Prints PASS/FAIL lines; exit 1 on any FAIL. Analytics blocked (tools/no-analytics.cjs). Its own browser profile.
 */

const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process'), crypto = require('crypto');
const na = require(path.join(__dirname, 'no-analytics.cjs'));
const { chromium } = require(require(path.join(__dirname, 'playwright-path.cjs')));
const POS = process.argv.slice(2).filter(x => !x.startsWith('--'));
const B = (POS[0] || 'http://127.0.0.1:8642/night-bite-preview/').replace(/\/?$/, '/');
const STRIP_PY = `import zipfile, json, sys
src, dst = sys.argv[1], sys.argv[2]
zi = zipfile.ZipFile(src); zo = zipfile.ZipFile(dst, 'w', zipfile.ZIP_STORED)
m = json.loads(zi.read('manifest.json'))
for p in m['photos']: p.pop('original', None)
for n in zi.namelist():
    if n.startswith('photos/originals/'): continue
    zo.writestr(n, json.dumps(m, indent=1) if n == 'manifest.json' else zi.read(n))
zo.close()
`;
const DAMAGE_PY = `import zipfile, sys
src, dst = sys.argv[1], sys.argv[2]
zi = zipfile.ZipFile(src); zo = zipfile.ZipFile(dst, 'w', zipfile.ZIP_STORED)
for n in zi.namelist():
    b = zi.read(n)
    if n.startswith('photos/originals/'): b = b[:-10] + b'0123456789'
    zo.writestr(n, b)
zo.close()
`;
const MKFX_PY = "from PIL import Image\nimport sys\nout = sys.argv[1]\ndef mk(name, dt, gps):\n    im = Image.new('RGB', (1600, 1200))\n    px = im.load()\n    for y in range(1200):\n        for x in range(1600):\n            px[x, y] = ((x * 7) % 256, (y * 5) % 256, (x + y) % 256)\n    kw = {}\n    if dt or gps:\n        ex = Image.Exif(); ex[0x0112] = 1\n        if dt: ex.get_ifd(0x8769)[0x9003] = dt\n        if gps:\n            g = ex.get_ifd(0x8825)\n            def dms(v):\n                v = abs(v); d = int(v); m = int((v - d) * 60); s = round((v - d - m / 60) * 3600 * 10000) / 10000\n                return (float(d), float(m), float(s))\n            lat, lng = gps\n            g[1] = 'N' if lat >= 0 else 'S'; g[2] = dms(lat); g[3] = 'E' if lng >= 0 else 'W'; g[4] = dms(lng)\n        kw['exif'] = ex.tobytes()\n    im.save(out + '/' + name, 'JPEG', quality=90, **kw)\nmk('twin-bridges.jpg', '2026:10:17 21:05:00', (40.17504, -82.8606))\nmk('noexif.jpg', None, None)\nmk('far.jpg', '2026:09:02 06:30:00', (41.5, -81.7))\nmk('near-2km.jpg', '2026:10:18 20:00:00', (40.1930256, -82.8606))\nmk('cowan-tie.jpg', '2026:10:18 20:00:00', (39.385125, -83.91555))\n";
const FX = fs.mkdtempSync(path.join(os.tmpdir(), 'nb-logorig-fx-'));
cp.execFileSync('python3', ['-c', MKFX_PY, FX]);
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'nb-logorig-'));
const NO500 = process.argv.includes('--no-500');
let fails = 0, passes = 0;
const ok = (n, c, i) => { if (c) passes++; else fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || i === undefined ? '' : ' :: ' + JSON.stringify(i).slice(0, 600))); };
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const errs = [];
async function open(b, page) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', acceptDownloads: true, timezoneId: 'America/New_York' });
  await na.block(ctx);
  await ctx.addInitScript(require(path.join(__dirname, 'log-idb-store.cjs')));
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(B + (page || 'log'), { waitUntil: 'networkidle' });
  await p.waitForTimeout(800);
  return { ctx, p };
}
async function fill(p, notes) {
  await p.evaluate(() => { document.getElementById('add-private').open = true; });
  await p.fill('#bait', 'Jig'); await p.selectOption('#species', 'Black crappie'); await p.selectOption('#disposition', 'Released');
  if (notes) await p.fill('#notes', notes);
}
async function addPhotos(p, files, n) {
  await p.setInputFiles('#log-photo-input', files);
  await p.waitForFunction(n => document.querySelectorAll('#log-photo-pending figure').length >= n, n, { timeout: 20000 });
  await p.waitForTimeout(1500);
}
async function save(p) { await p.click('#trip-form button[type=submit]'); await p.waitForTimeout(1500); }
const trips = p => p.evaluate(async () => JSON.parse((await window.__nbLogStore.raw('nightbite-log-v1')) || '[]'));
const photoRecs = p => p.evaluate(() => new Promise(res => {
  function hasExif(buf) { return new TextDecoder('latin1').decode(new Uint8Array(buf)).includes('Exif'); }
  function hasGps(buf) { const x = NightBiteLogPhotos.readExif(buf); return !!(x && x.gps); }
  const r = indexedDB.open('nightbite-log-photos', 1); r.onerror = () => res([]);
  r.onsuccess = () => { try { const q = r.result.transaction('photos').objectStore('photos').getAll(); q.onsuccess = () => res(q.result.map(x => ({ id: x.id, w: x.w, orig: x.orig ? x.orig.byteLength : 0, stripped: !!x.origStripped, origHasGps: x.orig ? hasGps(x.orig) : false, fullExif: hasExif(x.full), exifSaved: 'exif' in x }))); } catch (e) { res([]); } };
}));
async function setPref(p, id, on) {
  await p.evaluate(() => { document.getElementById('add-private').open = true; document.getElementById('log-photo-settings').open = true; });
  const c = p.locator('#' + id);
  if ((await c.isChecked()) !== on) await c.click();
}
async function dl(p, sel, name) {
  await p.evaluate(() => { document.getElementById('log-backup').open = true; });
  const [d] = await Promise.all([p.waitForEvent('download', { timeout: 120000 }), p.click(sel)]);
  const f = path.join(OUT, name); await d.saveAs(f); return f;
}
function unzip(f, dir) { fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); cp.execFileSync('python3', ['-c', 'import zipfile,sys;zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])', f, dir]); }
async function importFile(p, f) {
  await p.evaluate(() => { document.getElementById('log-backup').open = true; document.getElementById('log-io-status').hidden = true; });
  await p.setInputFiles('#log-import', f);
  await p.waitForTimeout(2500);
  const btn = p.locator('#log-io-actions button', { hasText: /^Add/ });
  if (await btn.count()) { await btn.first().click(); await p.waitForTimeout(3000); }
  return p.textContent('#log-io-status');
}
const sideScroll = p => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const formState = p => p.evaluate(() => ({ date: document.getElementById('date').value, spot: document.getElementById('location').value, hints: document.getElementById('log-photo-hints').textContent, hidden: document.getElementById('log-photo-hints').hidden, btns: [...document.querySelectorAll('#log-photo-hints button')].map(x => x.textContent) }));

(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: na.args() });
  const TB = path.join(FX, 'twin-bridges.jpg'), NOEX = path.join(FX, 'noexif.jpg'), FAR = path.join(FX, 'far.jpg'), NEAR2 = path.join(FX, 'near-2km.jpg'), TIE = path.join(FX, 'cowan-tie.jpg');
  const tbBytes = fs.readFileSync(TB);

  const a = await open(b);
  await a.p.evaluate(() => { document.getElementById('add-private').open = true; });
  const defs = await a.p.evaluate(() => ({ o: document.getElementById('log-photo-originals').checked, p: document.getElementById('log-photo-remove-place').checked, rowHidden: document.getElementById('log-photo-place-row').hidden, gal: document.getElementById('log-gallery').hidden }));
  ok('defaults: originals off, "Remove location when I save" off, its row hidden until originals are on', !defs.o && !defs.p && defs.rowHidden, defs);
  const lbl = await a.p.evaluate(() => document.getElementById('log-photo-place-row').textContent);
  ok('the switch reads "Remove location when I save"', /Remove location when I save/.test(lbl) && !/Keep the photo/.test(lbl), lbl);
  ok('gallery hidden while there are no photos', defs.gal, defs);
  await fill(a.p, 'slice4 default');
  await addPhotos(a.p, [TB], 1);
  const sug = await formState(a.p);
  ok('EXIF date fills the date while it is still today\'s default', sug.date === '2026-10-17', sug);
  ok('EXIF place fills the empty spot with the nearest named spot (Twin Bridges ramp)', sug.spot === 'Twin Bridges ramp', sug);
  ok('filled-in hints say so and say to change it if wrong', /Date filled in from the photo/.test(sug.hints) && /Spot filled in from the photo: Twin Bridges ramp/.test(sug.hints) && /Change it if that's wrong/.test(sug.hints), sug.hints);
  await save(a.p);
  let t = await trips(a.p), recs = await photoRecs(a.p);
  ok('default save: trip has the photo date and spot, photo is 1600 px, no original kept, no EXIF in the saved copy', t.length === 1 && t[0].date === '2026-10-17' && t[0].location === 'Twin Bridges ramp' && recs.length === 1 && recs[0].orig === 0 && recs[0].w === 1600 && !recs[0].fullExif && !recs[0].exifSaved, { t, recs });

  await fill(a.p, 'slice4 typed');
  await a.p.fill('#date', '2026-10-01');
  await a.p.selectOption('#location', 'Red Bank ramp');
  await addPhotos(a.p, [TB], 1);
  let s2 = await formState(a.p);
  ok('a date and spot the user picked stay as they are', s2.date === '2026-10-01' && s2.spot === 'Red Bank ramp', s2);
  ok('instead, buttons offer the photo\'s date and spot', s2.btns.includes('Use this date') && s2.btns.includes('Use this spot') && /nearest to Twin Bridges ramp/.test(s2.hints), s2);
  await a.p.locator('#log-photo-hints button', { hasText: 'Use this spot' }).click();
  await a.p.locator('#log-photo-hints button', { hasText: 'Use this date' }).click();
  s2 = await formState(a.p);
  ok('tapping the offer uses the photo\'s date and spot', s2.date === '2026-10-17' && s2.spot === 'Twin Bridges ramp', s2);
  await save(a.p);

  await fill(a.p, 'slice4 far');
  await addPhotos(a.p, [FAR], 1);
  const far = await formState(a.p);
  ok('a photo taken far from this water suggests no spot, but its date is still used', far.spot === '' && !/nearest/.test(far.hints) && far.date === '2026-09-02', far);
  await a.p.selectOption('#location', 'Oxbow Road ramp');
  await save(a.p);
  await fill(a.p, 'slice4 noexif');
  await addPhotos(a.p, [NOEX], 1);
  const ne = await formState(a.p);
  ok('a photo with no EXIF suggests nothing', ne.spot === '' && ne.hidden, ne);
  await a.p.selectOption('#location', 'Oxbow Road ramp');
  await save(a.p);

  await setPref(a.p, 'log-photo-originals', true);
  const rowShown = await a.p.evaluate(() => !document.getElementById('log-photo-place-row').hidden);
  ok('turning on originals shows the "Remove location when I save" switch', rowShown);
  await fill(a.p, 'slice4 original stripped');
  await addPhotos(a.p, [TB], 1);
  await save(a.p);
  recs = await photoRecs(a.p);
  let orig = recs.find(r => r.orig > 0);
  ok('keep originals on, removal off: the original is kept byte for byte, with its location, saved copy still clean', recs.filter(r => r.orig > 0).length === 1 && orig && orig.orig === tbBytes.length && orig.origHasGps && !orig.stripped && recs.every(r => !r.fullExif), { recs, tb: tbBytes.length });

  await setPref(a.p, 'log-photo-remove-place', true);
  await fill(a.p, 'slice4 original with place');
  await addPhotos(a.p, [TB], 1);
  await save(a.p);
  recs = await photoRecs(a.p);
  const withPlace = recs.filter(r => r.orig > 0);
  const strippedOnes = withPlace.filter(r => r.stripped);
  ok('removal on: the new original is kept, same size, location taken out, and marked as removed', withPlace.length === 2 && strippedOnes.length === 1 && !strippedOnes[0].origHasGps && strippedOnes[0].orig === tbBytes.length, withPlace);
  const stExif = strippedOnes.length ? await a.p.evaluate(async id => { const m = await NightBiteLogPhotos.get([id]); const x = NightBiteLogPhotos.readExif(m.get(id).orig); return x && x.takenAt; }, strippedOnes[0].id) : null;
  ok('the original with its location removed still has its date', stExif === '2026-10-17T21:05', stExif);
  orig = strippedOnes[0] || orig;
  await a.p.reload({ waitUntil: 'networkidle' }); await a.p.waitForTimeout(800);
  const afterReload = await a.p.evaluate(() => [document.getElementById('log-photo-originals').checked, document.getElementById('log-photo-remove-place').checked]);
  ok('photo settings are remembered after a reload', afterReload[0] === true && afterReload[1] === true, afterReload);

  if (orig) {
    await a.p.locator('.trip-photo[data-photo="' + orig.id + '"]').first().click();
    await a.p.waitForTimeout(800);
    const vw = await a.p.evaluate(() => ({ note: document.getElementById('log-viewer-orig').hidden ? '' : document.getElementById('log-viewer-orig').textContent, save: !document.getElementById('log-viewer-orig-save').hidden, dl: document.getElementById('log-viewer-orig-save').getAttribute('download') }));
    ok('the larger view says the original is kept and offers Save the original', /original is kept/.test(vw.note) && /location taken out/.test(vw.note) && vw.save && /-original\.jpg$/.test(vw.dl), vw);
    await a.p.click('#log-viewer-close'); await a.p.waitForTimeout(300);
  }

  t = await trips(a.p);
  const totalPhotos = t.reduce((n, e) => n + (e.photos || []).length, 0);
  await a.p.evaluate(() => { document.getElementById('log-gallery').open = true; });
  await a.p.waitForTimeout(1200);
  const gal = await a.p.evaluate(() => ({ sum: document.getElementById('log-gallery-sum').textContent, n: document.querySelectorAll('#log-gallery-grid .trip-photo').length, imgs: [...document.querySelectorAll('#log-gallery-grid img')].filter(i => i.src.startsWith('data:')).length, hidden: document.getElementById('log-gallery').hidden }));
  ok('gallery lists every photo on the trips, with thumbnails', !gal.hidden && gal.n === totalPhotos && gal.imgs === totalPhotos && gal.sum.includes(totalPhotos + ' photos'), { gal, totalPhotos });
  await a.p.locator('#log-gallery-grid .trip-photo').first().click(); await a.p.waitForTimeout(600);
  const gv = await a.p.evaluate(() => document.getElementById('log-photo-viewer').open);
  ok('a gallery photo opens the larger view', gv);
  await a.p.click('#log-viewer-close');
  ok('no sideways scroll at 390 px with the gallery open', (await sideScroll(a.p)) <= 0);

  const z = await dl(a.p, '#log-export', 'slice4.zip');
  unzip(z, path.join(OUT, 'x'));
  const man = JSON.parse(fs.readFileSync(path.join(OUT, 'x/manifest.json'), 'utf8'));
  const mo = man.photos.filter(p => p.original);
  ok('zip manifest version stays 2 and lists 2 originals under photos/originals/', man.version === 2 && mo.length === 2 && mo.every(p => /^photos\/originals\//.test(p.original.file) && fs.existsSync(path.join(OUT, 'x', p.original.file))), man.photos);
  ok('each original\'s SHA-256 matches the manifest', mo.length > 0 && mo.every(p => sha(fs.readFileSync(path.join(OUT, 'x', p.original.file))) === p.original.sha256), mo);
  const keptFile = mo.find(p => !p.original.stripped);
  ok('the original kept with its location is byte for byte the picked file', !!keptFile && sha(fs.readFileSync(path.join(OUT, 'x', keptFile.original.file))) === sha(tbBytes));
  const j = await dl(a.p, '#log-export-json', 'slice4.json');
  const jd = JSON.parse(fs.readFileSync(j, 'utf8'));
  ok('the JSON backup carries the originals too', Object.values(jd.photos || {}).filter(x => x.orig && x.origSum).length === 2);

  const c = await open(b);
  const msg = await importFile(c.p, z);
  const ct = await trips(c.p), cr = await photoRecs(c.p);
  ok('restore with photos: all trips and photos come back', ct.length === t.length && cr.length === recs.length, { msg, ct: ct.length, t: t.length, cr: cr.length, recs: recs.length });
  ok('restore brings the originals back, with the same sizes and location state', cr.filter(r => r.orig > 0).length === 2 && cr.filter(r => r.orig > 0).every(r => r.orig === tbBytes.length) && cr.some(r => r.origHasGps) && cr.some(r => r.orig > 0 && !r.origHasGps), cr);
  const c2 = await open(b);
  await importFile(c2.p, j);
  const c2r = await photoRecs(c2.p);
  ok('restoring the JSON backup brings the originals back too', c2r.filter(r => r.orig > 0).length === 2, c2r);

  const v184 = path.join(OUT, 'v184-style.zip');
  cp.execFileSync('python3', ['-c', STRIP_PY, z, v184]);
  const d = await open(b);
  await importFile(d.p, v184);
  const dr = await photoRecs(d.p);
  ok('a v184 style .zip without originals still restores every photo', dr.length === recs.length && dr.every(r => r.orig === 0), { dr: dr.length, recs: recs.length });

  const dmg = path.join(OUT, 'damaged-orig.zip');
  cp.execFileSync('python3', ['-c', DAMAGE_PY, z, dmg]);
  const e = await open(b);
  await importFile(e.p, dmg);
  const er = await photoRecs(e.p);
  ok('a damaged original is left out and its photo still comes in', er.length === recs.length && er.every(r => r.orig === 0), { er: er.length });

  // ---- tight spot radius and ties
  await fill(a.p, 'slice4 2km');
  await addPhotos(a.p, [NEAR2], 1);
  const n2 = await formState(a.p);
  ok('a photo about 2 km from the nearest named spot suggests no spot', n2.spot === '' && !/nearest|near /.test(n2.hints), n2);
  await a.p.selectOption('#location', 'Oxbow Road ramp');
  await save(a.p);
  const cw = await open(b, 'log?lake=cowan');
  await fill(cw.p, 'slice4 tie');
  await addPhotos(cw.p, [TIE], 1);
  const tie = await formState(cw.p);
  ok('two spots nearly equally close: the spot is not filled in, both are named, and a button offers one', tie.spot === '' && /taken near/.test(tie.hints) && /West End ramp/.test(tie.hints) && /South Shore Marina/.test(tie.hints) && tie.btns.some(x => /^Use /.test(x)), tie);
  await cw.ctx.close();

  // ---- space meter
  await a.p.evaluate(() => { document.getElementById('add-private').open = true; document.getElementById('log-photo-settings').open = true; });
  await a.p.waitForTimeout(1200);
  const meter = await a.p.evaluate(() => { const el = document.getElementById('log-photo-space'); return { hidden: el.hidden, text: el.textContent, warn: el.classList.contains('is-warn') }; });
  ok('space meter shows photo storage used and the browser estimate', !meter.hidden && /Photos use [\d.]+ [KM]B on this phone/.test(meter.text) && /This site uses/.test(meter.text) && /the browser allows \(\d+%\)/.test(meter.text), meter);
  const nm = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await na.block(nm);
  await nm.addInitScript(() => { try { Object.defineProperty(Navigator.prototype, 'storage', { get: () => undefined }); } catch (e) {} });
  const np = await nm.newPage(); await np.goto(B + 'log', { waitUntil: 'networkidle' });
  await np.evaluate(() => { document.getElementById('add-private').open = true; document.getElementById('log-photo-settings').open = true; });
  await np.waitForTimeout(1200);
  const nmeter = await np.evaluate(() => ({ has: !!(navigator.storage && navigator.storage.estimate), text: document.getElementById('log-photo-space').textContent }));
  ok('without the storage estimate, the meter shows no estimate and no percentage', !nmeter.has && !/This site uses|%/.test(nmeter.text), nmeter);
  await nm.close();
  const wm = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await na.block(wm);
  await wm.addInitScript(() => { try { navigator.storage.estimate = async () => ({ usage: 85, quota: 100 }); } catch (e) {} });
  const wp = await wm.newPage(); await wp.goto(B + 'log', { waitUntil: 'networkidle' });
  await wp.evaluate(() => { document.getElementById('add-private').open = true; document.getElementById('log-photo-settings').open = true; });
  await wp.waitForTimeout(1200);
  const wmeter = await wp.evaluate(() => { const el = document.getElementById('log-photo-space'); return { text: el.textContent, warn: el.classList.contains('is-warn') }; });
  ok('at 80% or more of the estimate, the meter warns', /\(85%\)/.test(wmeter.text) && /getting full/.test(wmeter.text) && wmeter.warn, wmeter);
  await wm.close();

  const f = NO500 ? null : await open(b);
  if (f) {
  await fill(f.p, 'seed'); await f.p.selectOption('#location', 'Oxbow Road ramp'); await save(f.p);
  const t0 = Date.now();
  const made = await f.p.evaluate(async () => {
    const PH = NightBiteLogPhotos;
    const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const g = c.getContext('2d');
    const ids = [];
    for (let i = 0; i < 500; i++) {
      g.fillStyle = 'rgb(' + (i % 256) + ',' + (i * 3 % 256) + ',90)'; g.fillRect(0, 0, 1200, 900);
      g.fillStyle = '#fff'; g.font = '80px sans-serif'; g.fillText(String(i), 40, 200);
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.8));
      const rec = await PH.prepare(new File([blob], 'p' + i + '.jpg', { type: 'image/jpeg' }), null, i % 10 === 0 ? { keepOriginal: true, stripLocation: true } : {});
      await PH.put([rec]); ids.push(rec.id);
    }
    const db = await new Promise((res, rej) => { const r = indexedDB.open('nightbite-log'); r.onsuccess = () => res(r.result); r.onerror = rej; });
    const cur = await new Promise(res => { const q = db.transaction('kv').objectStore('kv').get('trips'); q.onsuccess = () => res(q.result); });
    const list = JSON.parse(cur.text);
    for (let k = 0; k < ids.length; k += 6) {
      list.push({ id: 'bulk-' + k, sample: false, lake: 'hoover', date: '2026-10-' + String(1 + (k % 27)).padStart(2, '0'), location: 'Oxbow Road ramp', bait: 'Jig', species: 'Walleye', disposition: 'Released', notes: 'bulk ' + k, photos: ids.slice(k, k + 6) });
    }
    await new Promise((res, rej) => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put({ text: JSON.stringify(list) }, 'trips'); tx.oncomplete = res; tx.onerror = rej; });
    return { ids: ids.length, trips: list.length };
  });
  const tMake = Date.now() - t0;
  ok('500 photos saved to the photo store', made.ids === 500, made);
  const t1 = Date.now();
  await f.p.reload({ waitUntil: 'networkidle' }); await f.p.waitForTimeout(1000);
  await f.p.evaluate(() => { document.getElementById('log-gallery').open = true; });
  await f.p.waitForTimeout(2500);
  let g1 = await f.p.evaluate(() => ({ sum: document.getElementById('log-gallery-sum').textContent, n: document.querySelectorAll('#log-gallery-grid .trip-photo').length, more: !document.getElementById('log-gallery-more').hidden }));
  ok('500 photo library: gallery shows the first 60 and offers more', /50[01] photos/.test(g1.sum) && g1.n === 60 && g1.more, g1);
  for (let k = 0; k < 12; k++) {
    const more = f.p.locator('#log-gallery-more');
    if (!(await more.isVisible())) break;
    await more.click(); await f.p.waitForTimeout(700);
  }
  await f.p.waitForTimeout(1500);
  const g2 = await f.p.evaluate(() => ({ n: document.querySelectorAll('#log-gallery-grid .trip-photo').length, imgs: [...document.querySelectorAll('#log-gallery-grid img')].filter(i => i.src.startsWith('data:')).length, missing: document.querySelectorAll('#log-gallery-grid .is-missing').length }));
  const ft = await trips(f.p);
  const want = ft.reduce((n, e) => n + (e.photos || []).length, 0);
  ok('500 photo library: Show more reaches every photo, all thumbnails drawn', g2.n === want && g2.imgs === want && g2.missing === 0, { g2, want });
  ok('500 photo library: no sideways scroll at 390 px', (await sideScroll(f.p)) <= 0);
  const tGal = Date.now() - t1;
  const t2 = Date.now();
  const bz = await dl(f.p, '#log-export', 'bulk.zip');
  const tZip = Date.now() - t2;
  unzip(bz, path.join(OUT, 'bx'));
  const bm = JSON.parse(fs.readFileSync(path.join(OUT, 'bx/manifest.json'), 'utf8'));
  ok('500 photo library: the .zip holds every photo, plus the kept originals', bm.counts.photos === want && bm.photos.filter(p => p.original).length === 50 && bm.counts.photosMissing === 0, { c: bm.counts, orig: bm.photos.filter(p => p.original).length, want });
  const h = await open(b);
  const t3 = Date.now();
  const rmsg = await importFile(h.p, bz);
  await h.p.waitForTimeout(3000);
  const tRestore = Date.now() - t3;
  const hr = await photoRecs(h.p), ht = await trips(h.p);
  ok('500 photo library: restore on a fresh phone brings back every trip and photo', hr.length === want && ht.length === ft.length, { rmsg, hr: hr.length, want, ht: ht.length, ft: ft.length });
  ok('500 photo library: restore brings back the 50 kept originals', hr.filter(r => r.orig > 0).length === 50, hr.filter(r => r.orig > 0).length);
  const sumsOk = await h.p.evaluate(async () => { const ids = await NightBiteLogPhotos.allIds(); const m = await NightBiteLogPhotos.get(ids); let bad = 0; m.forEach(r => { if (NightBiteLogPhotos.sumOf(r.full) !== r.sum) bad++; if (r.orig && NightBiteLogPhotos.sumOf(r.orig) !== r.origSum) bad++; }); return bad; });
  ok('500 photo library: every restored photo and original matches its checksum', sumsOk === 0, sumsOk);
  console.log('timing ms: make 500 photos ' + tMake + ' | reload + gallery ' + tGal + ' | zip ' + tZip + ' | restore ' + tRestore + ' | zip bytes ' + fs.statSync(bz).size);
  } else console.log('500 photo case skipped (--no-500)');

  ok('no page errors', errs.length === 0, errs);
  await b.close();
  console.log('check-log-photo-originals: ' + passes + ' pass, ' + fails + ' fail');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('CRASH', e); process.exit(1); });
