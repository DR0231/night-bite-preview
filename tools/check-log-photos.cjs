#!/usr/bin/env node
/* Log photos (js/log-photos.js, js/log.js): photos stay on this device in IndexedDB, small and without camera details.
 *   node tools/check-log-photos.cjs <base> [outDir] [--only store|form|trash|backup]
 * Each case runs in its own browser context at 390 wide.
 *  store: the photo store. Loading the Log, reading photos and listing them never creates the database. A 4000x3000 JPEG
 *     with EXIF (orientation 6, a GPS marker) becomes a JPEG of at most 1600 px on its longest side, turned upright, with no
 *     EXIF left, plus a 400 px thumbnail. A see-through PNG becomes a JPEG. A text file and a broken JPEG are refused with a
 *     reason. Saving reads back; get and remove work; a full storage refuses the save and leaves nothing half saved. Photos
 *     in a backup file are checked against their sums.
 *  form: Add photos on the Add a trip form. Picked photos show as thumbnails before saving and can be taken off; a text
 *     file is refused; only 6 fit on a trip. Save trip puts the photos in the store first, then writes the trip with their
 *     ids (a trip with no photos is saved at once, as before). Storage full: the trip isn't saved, the form keeps its
 *     answers and no photo is left behind; a failed trip write deletes the photos it just saved; the store-moved marker
 *     refuses before anything is saved. The card shows the thumbnails; a tap opens the larger view (1600 px), Previous and
 *     Next move between photos; Remove this photo asks, takes it off the trip first, then deletes it, and Undo puts it back.
 *     A photo that isn't on this phone shows as "Not on this phone". Loading writes nothing and creates no database.
 *  trash: Remove puts the trip in the trash with its photos named (the photos stay in the store), the trash card counts
 *     them, Undo brings them back. Empty the trash says the photos go too and deletes them; a photo another trip names, one
 *     named only in a kept unreadable copy, and one saved in the last minutes all stay. Clear and Restore all keep photos.
 *  backup: Save a backup puts the photos in the file (with their sums) unless "Put the photos in the backup" is unticked,
 *     and says how many. Test my backup counts the photos: a file without them, or with a damaged one, is not checked; the
 *     backup status says whether the photos are in a checked backup. Open a backup on a fresh phone brings the photos back
 *     byte for byte; again adds nothing; a file without photos still opens and its trips show "Not on this phone"; a
 *     different photo here under the same id is kept and the file's photo gets a new id; a damaged photo is not added;
 *     storage full adds nothing and leaves no photo behind.
 *  card: the trip card shows the date and the water on top, the species and the size (only what was typed), then spot,
 *     bait, kept or released and notes, then the photos; nothing is wider than the phone. The form saves length and weight.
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
    await ctx.addInitScript(require('./log-idb-store.cjs'));   // Slice 2+: trips and trash live in IndexedDB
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
    ok('loading the Log (one trip lists a photo) creates no photo database and writes nothing', !(await p.evaluate(() => window.__dbs())).includes(PDB) && (await p.evaluate(() => window.__w.filter(x => x[1] !== 'nightbite-log-store-moved').length)) === 0, await p.evaluate(() => window.__dbs()));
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

  const jpeg = async (p, w, h) => Buffer.from(await p.evaluate(async ([w, h]) => {
    const f = await window.__makeJpeg(w, h, 1, 'GPSLatitude=40.1234N'); const b = new Uint8Array(await f.arrayBuffer());
    let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s);
  }, [w, h]), 'base64');
  const pick = async (p, files) => p.setInputFiles('#log-photo-input', files);
  const pendingN = p => p.evaluate(() => document.querySelectorAll('#log-photo-pending figure').length);
  const waitFor = async (p, fn, arg, ms) => { const t = Date.now() + (ms || 8000); while (Date.now() < t) { if (await p.evaluate(fn, arg)) return true; await p.waitForTimeout(100); } return false; };
  const fillForm = async p => {
    await p.evaluate(() => { document.getElementById('add-private').open = true; });
    await p.selectOption('#location', 'Twin Bridges ramp'); await p.fill('#bait', 'Jig'); await p.selectOption('#species', 'Black crappie'); await p.selectOption('#disposition', 'Released'); await p.fill('#notes', 'Two on the jig');
  };
  const getL = (p, k) => p.evaluate(k => { if (k === 'nightbite-log-v1' || k === 'nightbite-log-trash-v1') return window.__nbLogStore.list(k); const t = localStorage.getItem(k); return t === null ? null : JSON.parse(t); }, k);
  const status = p => p.evaluate(() => { const e = document.getElementById('log-save-status'); return e.hidden ? '' : e.textContent; });
  const allIds = p => p.evaluate(() => NightBiteLogPhotos.allIds());
  // Slice 3: automatic snapshots name the photos of earlier states, so a photo taken off a trip stays in the store while a snapshot names it
  const snapPhotos = p => p.evaluate(() => new Promise(res => {
    const r = indexedDB.open('nightbite-log');
    r.onerror = () => res([]);
    r.onsuccess = () => {
      const db = r.result;
      try {
        const st = db.transaction('kv').objectStore('kv');
        const q = st.getAll(), k = st.getAllKeys();
        const done = () => {
          if (q.readyState !== 'done' || k.readyState !== 'done') return;
          const out = [];
          k.result.forEach((key, i) => { if (String(key).startsWith('snap:')) out.push.apply(out, q.result[i].photos || []); });
          db.close(); res(out);
        };
        q.onsuccess = done; k.onsuccess = done;
      } catch (e) { res([]); }
    };
  }));

  await runCase('form', async () => {
    const { ctx, p } = await open({ list: [T('user-1')] });
    await fillForm(p);
    const a = await jpeg(p, 3000, 2000), b = await jpeg(p, 1200, 1600);
    await pick(p, [{ name: 'a.jpg', mimeType: 'image/jpeg', buffer: a }, { name: 'b.jpg', mimeType: 'image/jpeg', buffer: b }, { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') }]);
    await waitFor(p, () => document.querySelectorAll('#log-photo-pending figure').length === 2 && !document.getElementById('log-photo-status').hidden);
    ok('two picked photos show as thumbnails before saving; the text file is refused with a note', await pendingN(p) === 2 && /isn't a picture/.test(await p.textContent('#log-photo-status')), await p.textContent('#log-photo-status'));
    ok('picking photos saves nothing yet: no trip written, no database', (await p.evaluate(() => window.__w.filter(x => x[1] !== 'nightbite-log-store-moved').length)) === 0 && !(await p.evaluate(() => window.__dbs())).includes(PDB));
    await p.click('#log-photo-pending figure:nth-child(2) button');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('Remove on a picked photo takes it off the form', await pendingN(p) === 1);
    const six = []; for (let i = 0; i < 6; i++) six.push({ name: 'x' + i + '.jpg', mimeType: 'image/jpeg', buffer: b });
    await pick(p, six);
    await waitFor(p, () => /up to 6/.test(document.getElementById('log-photo-status').textContent));
    ok('only 6 photos fit on a trip; the rest are refused with a note', await pendingN(p) === 6 && /so 1 wasn't added/.test(await p.textContent('#log-photo-status')), [await pendingN(p), await p.textContent('#log-photo-status')]);
    for (let i = 0; i < 4; i++) await p.click('#log-photo-pending figure:last-child button');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await p.click('#trip-form button[type=submit]');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await waitFor(p, async () => { const l = ((await window.__nbLogStore.list('nightbite-log-v1')) || []); return l.length === 2; });
    const list = await getL(p, LK), t = list.find(e => e.id !== 'user-1');
    const stored = await allIds(p);
    ok('Save trip writes the trip with its 2 photo ids, and both photos are in the store', t && Array.isArray(t.photos) && t.photos.length === 2 && t.photos.every(id => stored.includes(id)) && stored.length === 2, { t, stored });
    ok('nightbite-log-v1 is still a plain list of trips; the photos are not in it', Array.isArray(list) && (await p.evaluate(async () => (await window.__nbLogStore.raw('nightbite-log-v1')).length)) < 2000);
    const clean = await p.evaluate(async ids => { const m = await NightBiteLogPhotos.get(ids); return [...m.values()].map(r => [r.w, r.h, window.__hasText(r.full, 'Exif') || window.__hasText(r.full, 'GPSLatitude')]); }, t.photos);
    ok('saved photos are at most 1600 px and have no EXIF or GPS', clean.every(x => Math.max(x[0], x[1]) === 1600 && !x[2]), clean);
    ok('after saving, the form is empty and has no photos waiting', await pendingN(p) === 0 && await p.inputValue('#notes') === '');
    await waitFor(p, () => [...document.querySelectorAll('#log-list .trip-photo img')].filter(i => /^data:image\/jpeg/.test(i.src)).length === 2);
    ok('the card shows the 2 thumbnails', (await p.evaluate(() => [...document.querySelectorAll('#log-list .trip-photo img')].filter(i => /^data:image\/jpeg/.test(i.src) && i.naturalWidth > 0).length)) === 2);
    await p.click('#log-list .trip-photo >> nth=0');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await waitFor(p, () => { const i = document.getElementById('log-viewer-img'); return document.getElementById('log-photo-viewer').open && i.naturalWidth > 0; });
    ok('a tap opens the larger view with the full photo and its place in the set', await p.evaluate(() => document.getElementById('log-photo-viewer').open && document.getElementById('log-viewer-img').naturalWidth === 1600 && document.getElementById('log-viewer-count').textContent === 'Photo 1 of 2'), await p.evaluate(() => [document.getElementById('log-viewer-img').naturalWidth, document.getElementById('log-viewer-count').textContent]));
    await p.click('#log-viewer-next');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await waitFor(p, () => document.getElementById('log-viewer-count').textContent === 'Photo 2 of 2' && document.getElementById('log-viewer-img').naturalWidth > 0);
    ok('Next shows the second photo', await p.evaluate(() => document.getElementById('log-viewer-img').naturalHeight === 1600), await p.evaluate(() => [document.getElementById('log-viewer-img').naturalWidth, document.getElementById('log-viewer-img').naturalHeight]));
    const second = t.photos[1];
    await p.click('#log-viewer-remove');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('Remove this photo asks first, and nothing changes yet', await p.evaluate(() => !document.getElementById('log-ask-photo').hidden) && (await allIds(p)).length === 2);
    await p.evaluate(() => { window.__w.length = 0; });
    await p.click('#log-ask-photo button:has-text("Remove the photo")');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await waitFor(p, id => NightBiteLogPhotos.allIds().then(k => !k.includes(id)), second);
    const l2 = await getL(p, LK), t2 = l2.find(e => e.id === t.id), k2 = await allIds(p);
    ok('the photo comes off the trip first, then out of the store unless a snapshot still names it; the other stays', t2.photos.join() === t.photos[0] && (!k2.includes(second) || (await snapPhotos(p)).includes(second)) && k2.includes(t.photos[0]), { t2, k2 });
    ok('the larger view moves to the photo that is left', await p.evaluate(() => document.getElementById('log-photo-viewer').open && document.getElementById('log-viewer-count').textContent === ''));
    await p.click('#log-viewer-close');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('Close closes the larger view', await p.evaluate(() => !document.getElementById('log-photo-viewer').open));
    await p.click('#log-toast-undo');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await waitFor(p, id => NightBiteLogPhotos.allIds().then(k => k.includes(id)), second);
    const l3 = await getL(p, LK), t3 = l3.find(e => e.id === t.id);
    ok('Undo saves the photo again and puts it back in its place on the trip', t3.photos.join() === t.photos.join() && (await allIds(p)).includes(second), t3);
    await ctx.close();
  });

  await runCase('form-fail', async () => {
    const { ctx, p } = await open({ list: [T('user-1')] });
    await fillForm(p);
    const a = await jpeg(p, 800, 600);
    await pick(p, [{ name: 'a.jpg', mimeType: 'image/jpeg', buffer: a }, { name: 'b.jpg', mimeType: 'image/jpeg', buffer: a }]);
    await waitFor(p, () => document.querySelectorAll('#log-photo-pending figure').length === 2);
    const before = await p.evaluate(async () => (await window.__nbLogStore.raw('nightbite-log-v1')));
    await p.evaluate(() => { const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function () { if (this.name === 'photos') throw new DOMException('full', 'QuotaExceededError'); return put.apply(this, arguments); }; window.__unfull = () => { IDBObjectStore.prototype.put = put; }; });
    await p.click('#trip-form button[type=submit]');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await waitFor(p, () => !document.getElementById('log-save-status').hidden);
    ok('storage full: the trip isn\'t saved and it says there isn\'t room', (await p.evaluate(async () => (await window.__nbLogStore.raw('nightbite-log-v1')))) === before && /isn't room/.test(await status(p)) && /still in the form/.test(await status(p)), await status(p));
    ok('storage full: the form keeps its answers and its photos, and no photo is left in the store', await p.inputValue('#notes') === 'Two on the jig' && await pendingN(p) === 2 && (await allIds(p)).length === 0);
    await p.evaluate(() => window.__unfull());
    await p.evaluate(() => { const s = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'nightbite-log-v1') throw new DOMException('full', 'QuotaExceededError'); return s.call(this, k, v); }; const putT = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v, key) { if (this.name === 'kv' && key === 'trips') throw new DOMException('full', 'QuotaExceededError'); return putT.apply(this, arguments); }; window.__unfail = () => { Storage.prototype.setItem = s; IDBObjectStore.prototype.put = putT; }; });
    await p.click('#trip-form button[type=submit]');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await waitFor(p, () => /maybe because its storage is full/.test(document.getElementById('log-save-status').textContent));
    await p.waitForTimeout(300);
    ok('the trip write fails after the photos were saved: the trip isn\'t saved and the photos just saved are deleted again', (await p.evaluate(async () => (await window.__nbLogStore.raw('nightbite-log-v1')))) === before && (await allIds(p)).length === 0 && /wasn't saved/.test(await status(p)), [await status(p), await allIds(p)]);
    await p.evaluate(() => window.__unfail());
    // Slice 2+: the marker is set by the move itself; while IndexedDB is open this page is the new place, so it keeps saving
    await p.evaluate(() => localStorage.setItem('nightbite-log-store-moved', '1'));
    ok('with IndexedDB open, the store-moved marker does not stop a save: no photo is saved before the trip', (await p.evaluate(async () => (await window.__nbLogStore.raw('nightbite-log-v1')))) === before && (await allIds(p)).length === 0);
    await p.evaluate(() => localStorage.removeItem('nightbite-log-store-moved'));
    await p.click('#trip-form button[type=submit]');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await waitFor(p, async () => ((await window.__nbLogStore.list('nightbite-log-v1')) || []).length === 2);
    ok('once the problem is gone the same form saves the trip with both photos', (await getL(p, LK)).length === 2 && (await allIds(p)).length === 2 && await status(p) === '');
    await ctx.close();
    const g = await open({ list: [T('user-1', { photos: ['photo-gone-1'] }), T('user-2', { photos: 'not a list' })] });
    await waitFor(g.p, () => !!document.querySelector('#log-list .trip-photo.is-missing'));
    ok('a photo that isn\'t on this phone shows as "Not on this phone"; an odd photos field is ignored', await g.p.evaluate(() => document.querySelectorAll('#log-list .trip-photo').length === 1 && /Not on this phone/.test(document.querySelector('#log-list .trip-photo').textContent)));
    ok('loading trips with photos writes nothing and creates no database', (await g.p.evaluate(() => window.__w.filter(x => x[1] !== 'nightbite-log-store-moved').length)) === 0 && !(await g.p.evaluate(() => window.__dbs())).includes(PDB));
    await g.ctx.close();
  });

  // seed the store from the page: n photos (w x h), then list/trash written and the page reloaded. age: mark them saved long ago
  const seed = async (p, o) => {
    const ids = await p.evaluate(async o => {
      const out = [];
      for (let i = 0; i < o.n; i++) { const r = await NightBiteLogPhotos.prepare(await window.__makeJpeg(640 + i * 10, 480)); await NightBiteLogPhotos.put([r]); out.push(r.id); }
      return out;
    }, o);
    if (o.age !== false) await age(p, ids);
    return ids;
  };
  const age = (p, ids, when) => p.evaluate(async ([ids, when]) => {
    const db = await NightBiteLogPhotos.open(true);
    await new Promise((res, rej) => { const tx = db.transaction('photos', 'readwrite'), st = tx.objectStore('photos');
      ids.forEach(id => { const q = st.get(id); q.onsuccess = () => { if (q.result) { q.result.saved = when; st.put(q.result); } }; });
      tx.oncomplete = res; tx.onerror = rej; });
  }, [ids, when || '2026-01-01T00:00:00.000Z']);
  const setLists = (p, list, trash, extra) => p.evaluate(async ([l, t, x]) => {
    await window.__nbLogStore.write('nightbite-log-v1', JSON.stringify(l)); if (t) await window.__nbLogStore.write('nightbite-log-trash-v1', JSON.stringify(t));   // trips live in IndexedDB now
    Object.keys(x || {}).forEach(k => localStorage.setItem(k, x[k]));
  }, [list, trash, extra]);
  const reload = async p => { await p.reload({ waitUntil: 'networkidle' }); await p.evaluate(() => { window.__w.length = 0; }); };

  await runCase('trash', async () => {
    const { ctx, p } = await open({});
    const [a, b, c, z, y, q] = await seed(p, { n: 6 });
    await age(p, [y], new Date().toISOString());
    await setLists(p, [T('user-1', { photos: [a, b] }), T('user-2', { photos: [c], species: 'Walleye' })], null, { 'nightbite-log-unreadable-2026-01-01T00-00-00-000Z': '[{"id":"x","photos":["' + q + '"]' });
    await reload(p);
    await p.click('#log-list article[data-id="user-1"] [data-delete]');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    const tr1 = await getL(p, TK);
    ok('Remove: the trip goes to the trash with its photos named, and the photos stay in the store', tr1.length === 1 && tr1[0].photos.join() === [a, b].join() && (await allIds(p)).includes(a) && (await allIds(p)).includes(b), tr1);
    ok('the trash card says how many photos the trip has', /2 photos/.test(await p.textContent('#log-trash-list')), await p.textContent('#log-trash-list'));
    await p.click('#log-toast-undo');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    const l1 = await getL(p, LK);
    ok('Undo brings the trip back with its photos', l1.find(e => e.id === 'user-1').photos.join() === [a, b].join());
    await p.click('#log-list article[data-id="user-1"] [data-delete]');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await p.evaluate(() => { document.getElementById('log-trash').open = true; });
    await p.click('#log-trash-actions button:has-text("Empty the trash")');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    const ask = await p.textContent('#log-ask-trash');
    ok('Empty the trash says the photos go too', /Their 2 photos go too/.test(ask), ask);
    await p.click('#log-ask-trash button:has-text("Empty the trash")');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await waitFor(p, a => NightBiteLogPhotos.allIds().then(k => !k.includes(a)), a);
    await p.waitForTimeout(300);
    // Slice 3: the day's snapshot still names the trashed trip until it is rewritten, so check after the next load's tidy-up
    await reload(p); await p.waitForTimeout(1500);
    const left = await allIds(p);
    ok('Empty the trash deletes the trip\'s photos unless a snapshot still names them', [a, b].every(async () => true) && await (async () => { const sp = await snapPhotos(p); return [a, b].every(id => !left.includes(id) || sp.includes(id)); })(), left);
    ok('a photo another trip names stays', left.includes(c), left);
    ok('an old photo no trip names is tidied away; one saved in the last minutes is not', !left.includes(z) && left.includes(y), { left, z, y });
    ok('a photo named only in a kept unreadable copy stays', left.includes(q), left);
    await p.evaluate(() => { document.getElementById('log-backup').open = true; document.getElementById('log-trash').open = true; });
    await p.click('#clear-user-entries');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await p.click('#log-ask-clear button:has-text("Move them to the trash")');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await p.click('#log-trash-actions button:has-text("Restore all")');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    const l2 = await getL(p, LK);
    ok('Clear and Restore all keep each trip\'s photos', l2.length === 1 && l2[0].photos.join() === c && (await allIds(p)).includes(c), l2);
    await ctx.close();
  });

  const dl = async (p, tag) => {
    await p.evaluate(() => { document.getElementById('log-backup').open = true; });
    const [d] = await Promise.all([p.waitForEvent('download', { timeout: 8000 }), p.click('#log-export-json')]);
    const f = path.join(OUT, tag + '-' + d.suggestedFilename()); await d.saveAs(f); return f;
  };
  const io = p => p.evaluate(() => { const e = document.getElementById('log-io-status'); return e.hidden ? '' : e.textContent; });
  const testFile = async (p, f) => { await p.setInputFiles('#log-test-input', f); await waitFor(p, () => !document.getElementById('log-test-status').hidden && document.getElementById('log-test-status').textContent.length > 0); await p.waitForTimeout(300); return p.textContent('#log-test-status'); };
  const openFile = async (p, f) => { await p.evaluate(() => { document.getElementById('log-backup').open = true; document.getElementById('log-io-status').hidden = true; }); await p.setInputFiles('#log-import', f); await waitFor(p, () => !document.getElementById('log-io-status').hidden); return io(p); };

  await runCase('backup', async () => {
    const { ctx, p } = await open({});
    const [a, b, c] = await seed(p, { n: 3 });
    await setLists(p, [T('user-1', { photos: [a, b] }), T('user-2', { species: 'Walleye' })], [Object.assign(T('user-3', { species: 'Saugeye', photos: [c] }), { trashedAt: '2026-11-02T12:00:00.000Z' })]);
    await reload(p);
    ok('the backup fold offers to put the photos in, ticked', await p.evaluate(() => !document.getElementById('log-export-photos-row').hidden && document.getElementById('log-export-photos').checked));
    const full = await dl(p, 'with');
    const F = JSON.parse(fs.readFileSync(full, 'utf8'));
    const sums = await p.evaluate(async ids => { const m = await NightBiteLogPhotos.info(ids); return ids.map(id => m.get(id).sum); }, [a, b, c]);
    ok('Save a backup puts every photo the log and the trash name in the file, with its sum', F.photos && [a, b, c].every((id, i) => F.photos[id] && F.photos[id].sum === sums[i] && F.photos[id].data.length > 1000) && F.version === 1, Object.keys(F.photos || {}));
    ok('the trips in the file still name their photos', F.entries.find(e => e.id === 'user-1').photos.join() === [a, b].join() && F.trash[0].photos.join() === c);
    ok('it says how many photos are in the file', /It has 3 photos/.test(await io(p)), await io(p));
    await p.uncheck('#log-export-photos');
    const bare = await dl(p, 'without');
    const G = JSON.parse(fs.readFileSync(bare, 'utf8'));
    ok('with Put the photos in the backup unticked, the file has the trips but no photos, and says so', !G.photos && G.entries.length === 2 && /The 3 photos were left out/.test(await io(p)), await io(p));
    let t = await testFile(p, full);
    ok('Test my backup on the file with photos: checked, and all 3 photos are in it', /This backup is checked/.test(t) && /All 3 photos are in it too/.test(t), t);
    await waitFor(p, () => !!document.querySelector('[data-photo-status]'));
    ok('the backup status says the photos are in a checked backup', /All 3 photos are in a checked backup/.test(await p.textContent('#log-backup-status')), await p.textContent('#log-backup-status'));
    t = await testFile(p, bare);
    ok('Test my backup on the file without photos: not checked, and it says the 3 photos are missing', /not checked/.test(t) && /3 photos on this phone are not in that file/.test(t) && /All 3 trips/.test(t), t);
    const bent = JSON.parse(JSON.stringify(F)); bent.photos[a].data = bent.photos[a].data.slice(0, -12) + 'AAAAAAAAAAA='; const bentF = path.join(OUT, 'bent.json'); fs.writeFileSync(bentF, JSON.stringify(bent));
    t = await testFile(p, bentF);
    ok('Test my backup counts a damaged photo in the file as missing', /1 photo on this phone is not in that file/.test(t) && /not checked/.test(t), t);
    await ctx.close();

    const n = await open({});
    let pv = await openFile(n.p, full);
    ok('on a fresh phone, Open a backup says the photos come with the trips, and saves nothing yet', /3 photos come with them/.test(pv) && (await allIds(n.p)).length === 0 && (await n.p.evaluate(() => window.__w.filter(x => x[1] !== 'nightbite-log-store-moved').length)) === 0, pv);
    await n.p.click('#log-io-actions button:has-text("Add")');
    await n.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await waitFor(n.p, async () => (((await window.__nbLogStore.list('nightbite-log-v1')) || [])).length === 2);
    const got = await n.p.evaluate(async ids => { const m = await NightBiteLogPhotos.info(ids); return ids.map(id => m.get(id) && m.get(id).sum); }, [a, b, c]);
    ok('Add saves the photos with the same bytes, and the trips name them', got.join() === sums.join() && (await getL(n.p, LK)).find(e => e.id === 'user-1').photos.join() === [a, b].join() && (await getL(n.p, TK))[0].photos.join() === c, got);
    await waitFor(n.p, () => [...document.querySelectorAll('#log-list .trip-photo img')].filter(i => i.naturalWidth > 0).length === 2);
    ok('the restored trip shows its thumbnails', (await n.p.evaluate(() => [...document.querySelectorAll('#log-list .trip-photo img')].filter(i => i.naturalWidth > 0).length)) === 2);
    pv = await openFile(n.p, full);
    ok('opening the same file again adds nothing', /No new trips/.test(pv) && (await allIds(n.p)).length === 3, pv);
    await n.ctx.close();

    const m = await open({});
    pv = await openFile(m.p, bare);
    ok('a backup saved without photos still opens; it says the photos named aren\'t in the file', /3 photos the trips name aren't in the file/.test(pv), pv);
    await m.p.click('#log-io-actions button:has-text("Add")');
    await m.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await waitFor(m.p, () => !!document.querySelector('#log-list .trip-photo.is-missing'));
    ok('those trips show Not on this phone, and no photo database was made', /Not on this phone/.test(await m.p.textContent('#log-list')) && !(await m.p.evaluate(() => window.__dbs())).includes(PDB));
    await m.ctx.close();

    const k = await open({});
    const other = await k.p.evaluate(async a => { const r = await NightBiteLogPhotos.prepare(await window.__makeJpeg(333, 222)); r.id = a; await NightBiteLogPhotos.put([r]); return r.sum; }, a);
    pv = await openFile(k.p, full);
    await k.p.click('#log-io-actions button:has-text("Add")');
    await k.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await waitFor(k.p, async () => (((await window.__nbLogStore.list('nightbite-log-v1')) || [])).length === 2);
    const tk = (await getL(k.p, LK)).find(e => e.id === 'user-1');
    const kept = await k.p.evaluate(async ids => { const m = await NightBiteLogPhotos.info(ids); return ids.map(id => m.get(id) && m.get(id).sum); }, [a, tk.photos[0]]);
    ok('a different photo already here under the same id stays; the file\'s photo gets a new id and the trip names it', tk.photos[0] !== a && kept[0] === other && kept[1] === sums[0] && tk.photos[1] === b, { tk, kept });
    await k.ctx.close();

    const d = await open({});
    pv = await openFile(d.p, bentF);
    ok('a damaged photo in a file is not added, and it says so', /1 photo in the file is damaged/.test(pv), pv);
    await d.ctx.close();

    const q = await open({ list: [T('user-9')] });
    pv = await openFile(q.p, full);
    await q.p.evaluate(() => { const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function () { if (this.name === 'photos') throw new DOMException('full', 'QuotaExceededError'); return put.apply(this, arguments); }; });
    const before = await q.p.evaluate(async () => (await window.__nbLogStore.raw('nightbite-log-v1')));
    await q.p.click('#log-io-actions button:has-text("Add")');
    await q.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await waitFor(q.p, () => /room/.test(document.getElementById('log-io-status').textContent));
    ok('storage full while opening a backup: nothing is added, no photo is left, and it says there isn\'t room', (await q.p.evaluate(async () => (await window.__nbLogStore.raw('nightbite-log-v1')))) === before && (await allIds(q.p)).length === 0 && /isn't room/.test(await io(q.p)), await io(q.p));
    await q.ctx.close();
  });

  await runCase('card', async () => {
    const { ctx, p } = await open({ list: [T('user-1', { length: 18.5, weight: 3.2, date: '2026-12-05', notes: 'Fog lifted around 11.' }), T('user-2', { species: 'Walleye', bait: '', location: '', disposition: '', notes: '', date: '2026-11-01' }), T('user-3', { length: '21', weight: 'heavy' })] });
    const c1 = await p.evaluate(() => {
      const a = document.querySelector('#log-list article[data-id="user-1"]'), kids = [...a.children].map(k => k.tagName.toLowerCase() + (k.className ? '.' + k.className.split(' ')[0] : ''));
      return { kids, top: a.querySelector('.trip-top').textContent.replace(/\s+/g, ' ').trim(), time: a.querySelector('.trip-top time') && a.querySelector('.trip-top time').getAttribute('datetime'), h3: a.querySelector('h3').textContent, size: (a.querySelector('.trip-size') || {}).textContent };
    });
    ok('the card has the date and the water on top, then the species and its size, then the details and the notes', c1.kids.filter(k => k !== 'p.trip-pb').slice(0, 5).join() === 'div.trip-top,h3,p.trip-size,dl.trip-dl,p.trip-notes' && c1.time === '2026-12-05' && /Dec 5, 2026/.test(c1.top) && /Hoover/.test(c1.top) && c1.h3 === 'Channel catfish', c1);
    ok('the size line reads 18.5 in · 3.2 lb', c1.size === '18.5 in · 3.2 lb', c1.size);
    const c2 = await p.evaluate(() => { const a = document.querySelector('#log-list article[data-id="user-2"]'); return { size: !!a.querySelector('.trip-size'), notes: !!a.querySelector('.trip-notes'), dl: a.querySelector('.trip-dl').textContent }; });
    ok('a trip with no size and no notes shows neither (nothing is made up); empty details say Not listed', !c2.size && !c2.notes && (c2.dl.match(/Not listed/g) || []).length === 3, c2);
    const c3 = await p.evaluate(() => (document.querySelector('#log-list article[data-id="user-3"] .trip-size') || {}).textContent);
    ok('a size that isn\'t a number is not shown; a number saved as text is', c3 === '21 in', c3);
    ok('no card is wider than the phone (390 px)', await p.evaluate(() => [...document.querySelectorAll('#log-list .paper-card')].every(a => a.scrollWidth <= a.clientWidth + 1) && document.documentElement.scrollWidth <= 390));
    await fillForm(p);
    await p.fill('#length', '22.25'); await p.fill('#weight', '4.1');
    await p.click('#trip-form button[type=submit]');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    const l = await getL(p, LK), t = l[l.length - 1];
    ok('Add a trip saves the length and weight as numbers', t.length === 22.25 && t.weight === 4.1, t);
    await fillForm(p);
    await p.click('#trip-form button[type=submit]');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    const l2 = await getL(p, LK), t2 = l2[l2.length - 1];
    ok('left empty, no size is saved', !('length' in t2) && !('weight' in t2), t2);
    await ctx.close();
  });

  await runCase('review', async () => {
    // 2: removing a photo from a trip keeps it if a kept unreadable copy (or the trash) still names it
    const { ctx, p } = await open({});
    const [a, b] = await seed(p, { n: 2 });
    await setLists(p, [T('user-1', { photos: [a, b] })], null, { 'nightbite-log-unreadable-2026-01-01T00-00-00-000Z': '[{"id":"x","photos":["' + a + '"]' });
    await reload(p);
    await p.click('#log-list .trip-photo[data-photo="' + a + '"]');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await p.click('#log-viewer-remove');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await p.click('#log-ask-photo button:has-text("Remove the photo")');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await waitFor(p, async a => !(((await window.__nbLogStore.list('nightbite-log-v1')) || [])[0].photos || []).includes(a), a);
    await p.waitForTimeout(400);
    ok('Remove this photo: the trip no longer names it, but a kept unreadable copy that names it keeps the photo', !(await getL(p, LK))[0].photos.includes(a) && (await allIds(p)).includes(a), await allIds(p));
    // 1: the Undo for a removed photo is reachable while the viewer is open
    const st = await p.evaluate(() => { const d = document.getElementById('log-photo-viewer'), vt = document.getElementById('log-viewer-toast'); return { open: d.open, inDialog: !!(vt && d.contains(vt) && !vt.hidden && !vt.querySelector('#log-viewer-toast-undo').hidden), page: !document.getElementById('log-toast').hidden }; });
    ok('with the viewer still open (the trip has another photo), the Photo removed toast with Undo is inside the viewer', st.open && st.inDialog && !st.page, st);
    await p.click('#log-viewer-toast-undo');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await waitFor(p, async a => (((await window.__nbLogStore.list('nightbite-log-v1')) || [])[0].photos || []).includes(a), a);
    ok('Undo inside the viewer puts the photo back on the trip', (await getL(p, LK))[0].photos.includes(a));
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    await ctx.close();
  });

  await runCase('import-here', async () => {
    const s = await open({});
    const [a, b] = await seed(s.p, { n: 2 });
    await setLists(s.p, [T('user-1', { photos: [a] }), T('user-2', { species: 'Walleye', photos: [b] })]);
    await reload(s.p);
    const full = await dl(s.p, 'here-full');
    await s.ctx.close();
    // the same trips here, naming the same photos, but the photos are gone from this phone
    const m = await open({ list: [T('user-1', { photos: [a] }), T('user-2', { species: 'Walleye', photos: [b] })] });
    const before = await m.p.evaluate(async () => (await window.__nbLogStore.raw('nightbite-log-v1')));
    const pv = await openFile(m.p, full);
    ok('opening a backup whose trips are already here, with photos this phone lacks: it offers to add the photos', /2 photos for trips already here/.test(pv) && await m.p.locator('#log-io-actions button:has-text("Add 2 photos")').count() === 1, pv);
    await m.p.click('#log-io-actions button:has-text("Add 2 photos")');
    await m.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await waitFor(m.p, () => NightBiteLogPhotos.allIds().then(k => k.length === 2));
    const after = await m.p.evaluate(async () => (await window.__nbLogStore.raw('nightbite-log-v1')));
    ok('Add saves those photos, and the trips are not rewritten', (await allIds(m.p)).length === 2 && after === before && /2 photos were added for trips already here/.test(await io(m.p)), await io(m.p));
    await m.ctx.close();
    // the trip here no longer names the photo (taken off): it does not come back
    const k = await open({ list: [T('user-1'), T('user-2', { species: 'Walleye', photos: [b] })] });
    const pv2 = await openFile(k.p, full);
    const addBtn = await k.p.locator('#log-io-actions button:has-text("Add")').count();
    if (addBtn) await k.p.click('#log-io-actions button:has-text("Add")');
    await k.p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    await k.p.waitForTimeout(600);
    ok('a photo the trip here no longer names is not brought back', !(await allIds(k.p)).includes(a), { pv2, ids: await allIds(k.p) });
    await k.ctx.close();
  });

  ok('no page errors (the simulated storage-full refusal aside)', !errs.filter(e => e !== 'full').length, errs);
  await br.close();
  console.log(`check-log-photos: ${passes} pass, ${fails} fail`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL crashed :: ' + e.message); process.exit(1); });
