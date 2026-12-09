#!/usr/bin/env node
/* Log photos (js/log-photos.js, js/log.js): photos stay on this device in IndexedDB, small and without camera details.
 *   node tools/check-log-photos.cjs <base> [outDir] [--only store|form|trash|backup]
 * Each case runs in its own browser context at 390 wide.
 *  store: the photo store. Loading the Log, reading photos and listing them never creates the database. A 4000x3000 JPEG
 *     with EXIF (orientation 6, a GPS marker) becomes a JPEG of at most 1600 px on its longest side, turned upright, with no
 *     EXIF left, plus a 400 px thumbnail. A see-through PNG becomes a JPEG. A text file and a broken JPEG are refused with a
 *     reason. Saving reads back; get and remove work; a full storage refuses the save and leaves nothing half saved. Photos
 *     in a backup file are checked against their sums.
 * Prints PASS/FAIL lines; exit 1 on any FAIL. Analytics blocked (tools/no-analytics.cjs). Its own browser profile.
 */
const fs = require('fs'), path = require('path'), os = require('os');
const PW = require(path.join(__dirname, 'playwright-path.cjs'));
const { chromium } = require(PW);
const na = require(path.join(__dirname, 'no-analytics.cjs'));
const POS = process.argv.slice(2).filter((x, i, l) => !x.startsWith('--') && l[i - 1] !== '--only');
const B = (POS[0] || 'http://127.0.0.1:8642/night-bite-preview/').replace(/\/?$/, '/');
const OUT = POS[1] || fs.mkdtempSync(path.join(os.tmpdir(), 'nb-logphotos-'));
const oi = process.argv.indexOf('--only'), ONLY = oi > 0 ? process.argv[oi + 1] : null;
fs.mkdirSync(OUT, { recursive: true });
let fails = 0, passes = 0;
function ok(name, cond, info) {
  if (cond) passes++; else fails++;
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (info !== undefined && !cond ? ' :: ' + JSON.stringify(info).slice(0, 500) : ''));
}
const LK = 'nightbite-log-v1', TK = 'nightbite-log-trash-v1', PDB = 'nightbite-log-photos';
const T = (id, o) => Object.assign({ id, sample: false, lake: 'hoover', date: '2026-10-30', location: 'Sunbury Road ramp', bait: 'Cut shad', species: 'Channel catfish', disposition: 'Released', notes: 'Wind out of the south' }, o || {});

const INIT = ({ list, trash }) => {
  if (!sessionStorage.getItem('nb-seeded')) {
    sessionStorage.setItem('nb-seeded', '1');
    if (list) localStorage.setItem('nightbite-log-v1', JSON.stringify(list));
    if (trash) localStorage.setItem('nightbite-log-trash-v1', JSON.stringify(trash));
  }
  const P = Storage.prototype, set = P.setItem, rem = P.removeItem;
  window.__w = [];
  P.setItem = function (k, v) { if (this === window.localStorage && /^nightbite-log/.test(String(k))) window.__w.push(['set', String(k)]); return set.call(this, k, v); };
  P.removeItem = function (k) { if (this === window.localStorage && /^nightbite-log/.test(String(k))) window.__w.push(['remove', String(k)]); return rem.call(this, k); };
  // every IndexedDB open is recorded, so a test can tell whether the page opened (or created) the photo database
  const o = IDBFactory.prototype.open;
  window.__idb = [];
  IDBFactory.prototype.open = function (name, v) { window.__idb.push(String(name)); return o.apply(this, arguments); };
};

// in the page: make a JPEG (w x h) with an EXIF block (orientation, then a GPS marker string) right after the start marker
const MAKE = () => {
  window.__makeJpeg = async (w, h, orient, marker) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = '#c33'; g.fillRect(0, 0, w, h); g.fillStyle = '#33c'; g.fillRect(0, 0, Math.round(w / 2), Math.round(h / 4));
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
    const src = new Uint8Array(await b.arrayBuffer());
    const enc = new TextEncoder();
    const tiff = [0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orient || 1, 0, 0, 0, 0, 0, 0];
    const body = [...enc.encode('Exif\0\0'), ...tiff, ...enc.encode(marker || 'GPSLatitude=40.1234N')];
    const len = body.length + 2;
    const app1 = [0xff, 0xe1, len >> 8, len & 255, ...body];
    const out = new Uint8Array(src.length + app1.length);
    out.set(src.subarray(0, 2), 0); out.set(app1, 2); out.set(src.subarray(2), 2 + app1.length);
    return new File([out], 'IMG_0001.JPG', { type: 'image/jpeg' });
  };
  window.__hasText = (buf, s) => { const t = new TextDecoder('latin1').decode(new Uint8Array(buf)); return t.indexOf(s) >= 0; };
  window.__dbs = async () => (indexedDB.databases ? (await indexedDB.databases()).map(d => d.name) : null);
};

(async () => {
  const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: na.args() });
  const errs = [];
  async function open(o) {
    o = o || {};
    const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', acceptDownloads: true, timezoneId: 'America/New_York' });
    await na.block(ctx);
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(INIT, o);
    await p.addInitScript(MAKE);
    await p.goto(B + 'log', { waitUntil: 'networkidle' });
    return { ctx, p };
  }
  async function runCase(name, fn) {
    if (ONLY && ONLY !== name) return;
    try { await fn(); } catch (e) { ok(name + ': ran without crashing', false, e.message.split('\n')[0]); }
  }

  await runCase('store', async () => {
    const { ctx, p } = await open({ list: [T('user-1'), T('user-2', { photos: ['photo-missing-1'] })] });
    ok('the photo module is on the Log page', await p.evaluate(() => !!window.NightBiteLogPhotos && window.NightBiteLogPhotos.supported()));
    await p.waitForTimeout(400);
    ok('loading the Log (one trip lists a photo) creates no photo database and writes nothing', !(await p.evaluate(() => window.__dbs())).includes(PDB) && (await p.evaluate(() => window.__w.length)) === 0, await p.evaluate(() => window.__dbs()));
    const got = await p.evaluate(async () => { const m = await NightBiteLogPhotos.get(['photo-a']); const k = await NightBiteLogPhotos.allIds(); return [m.size, k.length]; });
    ok('reading and listing photos when there are none finds none and still creates no database', got[0] === 0 && got[1] === 0 && !(await p.evaluate(() => window.__dbs())).includes(PDB), got);

    const r = await p.evaluate(async () => {
      const f = await window.__makeJpeg(4000, 3000, 1, 'GPSLatitude=40.1234N');
      const hadExif = window.__hasText(await f.arrayBuffer(), 'Exif') && window.__hasText(await f.arrayBuffer(), 'GPSLatitude');
      const rec = await NightBiteLogPhotos.prepare(f);
      return { hadExif, id: rec.id, type: rec.type, w: rec.w, h: rec.h, tw: rec.tw, th: rec.th, bytes: rec.bytes, n: rec.full.byteLength,
        exif: window.__hasText(rec.full, 'Exif') || window.__hasText(rec.thumb, 'Exif'), gps: window.__hasText(rec.full, 'GPSLatitude'),
        soi: new Uint8Array(rec.full)[0] === 0xff && new Uint8Array(rec.full)[1] === 0xd8, sumOk: rec.sum === NightBiteLogPhotos.sumOf(rec.full) };
    });
    ok('the test photo really had EXIF and a GPS marker', r.hadExif, r);
    ok('a 4000x3000 photo is saved as a JPEG of 1600x1200 with a 400x300 thumbnail', r.type === 'image/jpeg' && r.w === 1600 && r.h === 1200 && r.tw === 400 && r.th === 300 && r.soi, r);
    ok('no EXIF and no GPS are left in the saved photo or the thumbnail', !r.exif && !r.gps, r);
    ok('the record has a photo id, its size and a matching sum', /^photo-\d+-[a-z0-9]+$/.test(r.id) && r.bytes === r.n && r.sumOk, r);
    const rot = await p.evaluate(async () => { const rec = await NightBiteLogPhotos.prepare(await window.__makeJpeg(400, 200, 6)); return [rec.w, rec.h, window.__hasText(rec.full, 'Exif')]; });
    ok('a photo marked "turn 90°" in EXIF comes out upright (400x200 -> 200x400), without EXIF', rot[0] === 200 && rot[1] === 400 && !rot[2], rot);
    const png = await p.evaluate(async () => {
      const c = document.createElement('canvas'); c.width = 300; c.height = 200; const g = c.getContext('2d'); g.fillStyle = 'rgba(0,0,0,0)'; g.fillRect(0, 0, 300, 200); g.fillStyle = '#0a0'; g.fillRect(0, 0, 100, 100);
      const b = await new Promise(r => c.toBlob(r, 'image/png'));
      const rec = await NightBiteLogPhotos.prepare(new File([b], 'clip.png', { type: 'image/png' }));
      return [rec.type, rec.w, rec.h];
    });
    ok('a see-through PNG is saved as a JPEG at its own size', png[0] === 'image/jpeg' && png[1] === 300 && png[2] === 200, png);
    const bad = await p.evaluate(async () => {
      const why = async f => { try { await NightBiteLogPhotos.prepare(f); return 'saved'; } catch (e) { return e.reason; } };
      return [await why(new File(['hello'], 'notes.txt', { type: 'text/plain' })), await why(new File([new Uint8Array([0xff, 0xd8, 1, 2, 3])], 'broken.jpg', { type: 'image/jpeg' }))];
    });
    ok('a text file is refused as not a picture, a broken JPEG as unreadable', bad[0] === 'notimage' && bad[1] === 'unreadable', bad);

    const rt = await p.evaluate(async () => {
      const a = await NightBiteLogPhotos.prepare(await window.__makeJpeg(800, 600)), b = await NightBiteLogPhotos.prepare(await window.__makeJpeg(600, 800));
      await NightBiteLogPhotos.put([a, b]);
      const m = await NightBiteLogPhotos.get([a.id, b.id, 'photo-nope']);
      const ids1 = (await NightBiteLogPhotos.allIds()).sort();
      await NightBiteLogPhotos.remove([a.id]);
      const ids2 = await NightBiteLogPhotos.allIds();
      return { size: m.size, same: m.get(a.id).sum === a.sum && m.get(b.id).full.byteLength === b.full.byteLength, ids1: ids1.length, ids2, b: b.id, dbs: await window.__dbs() };
    });
    ok('saving photos creates the database; they read back the same', rt.size === 2 && rt.same && rt.ids1 === 2 && rt.dbs.includes(PDB), rt);
    ok('remove deletes just that photo', rt.ids2.length === 1 && rt.ids2[0] === rt.b, rt);
    const full = await p.evaluate(async () => {
      const a = await NightBiteLogPhotos.prepare(await window.__makeJpeg(300, 300)), b = await NightBiteLogPhotos.prepare(await window.__makeJpeg(300, 300));
      const before = (await NightBiteLogPhotos.allIds()).length;
      const put = IDBObjectStore.prototype.put; let n = 0;
      IDBObjectStore.prototype.put = function () { if (++n === 2) throw new DOMException('full', 'QuotaExceededError'); return put.apply(this, arguments); };
      let why = 'saved'; try { await NightBiteLogPhotos.put([a, b]); } catch (e) { why = e.reason; }
      IDBObjectStore.prototype.put = put;
      return { why, before, after: (await NightBiteLogPhotos.allIds()).length };
    });
    ok('when storage is full the save is refused as "full" and neither photo is half saved', full.why === 'full' && full.after === full.before, full);

    const file = await p.evaluate(async () => {
      const a = await NightBiteLogPhotos.prepare(await window.__makeJpeg(640, 480));
      const enc = NightBiteLogPhotos.encode(a), back = NightBiteLogPhotos.decodeFromFile(a.id, JSON.parse(JSON.stringify(enc)));
      const bent = Object.assign({}, enc, { data: enc.data.slice(0, -8) + 'AAAAAAA=' });
      return { same: !!back && back.sum === a.sum && back.full.byteLength === a.full.byteLength && back.w === 640 && back.thumb.byteLength === a.thumb.byteLength,
        bent: NightBiteLogPhotos.decodeFromFile(a.id, bent), badId: NightBiteLogPhotos.decodeFromFile('../x', enc), sum: NightBiteLogPhotos.fileSum(enc) === a.sum, bentSum: NightBiteLogPhotos.fileSum(bent) };
    });
    ok('a photo goes into a backup file and comes back byte for byte', file.same && file.sum, file);
    ok('a photo whose bytes don\'t match its sum, or with an odd id, is refused', file.bent === null && file.badId === null && file.bentSum === '', file);
    await ctx.close();
  });

  ok('no page errors', !errs.length, errs);
  await br.close();
  console.log(`check-log-photos: ${passes} pass, ${fails} fail`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL crashed :: ' + e.message); process.exit(1); });
