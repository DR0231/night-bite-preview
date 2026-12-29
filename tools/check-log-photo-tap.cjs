#!/usr/bin/env node
/* Log photos, phone tap (Slice 1b step D): a tap on "Add photos" at phone size opens the photo picker, and a picked photo
 * shows before saving and is saved with the trip.
 *   node tools/check-log-photo-tap.cjs <base> [outDir]
 * Why: Add photos used to be a <button> that called input.click() on a file input hidden with the hidden attribute.
 * Safari on iPhone only opens the picker when the tap itself lands on the file input or on a <label> tied to it, so the
 * button did nothing there. It is now a <label for="log-photo-input">, with the input kept in the layout but unseen.
 * Runs in Chromium (Pixel 7 emulation) and, when Playwright's WebKit can start on this machine, in WebKit (iPhone 13 and
 * Pixel 7 emulation). Taps use touchscreen.tap, a real touch. The tap must open the picker without any script calling
 * input.click(): the check fails if HTMLInputElement.prototype.click runs while the tap is handled.
 * Local http only: WebKit here has no TLS, and the page's CSP upgrades http scripts to https, so for WebKit the test drops
 * "upgrade-insecure-requests" from the page it serves (nothing else changes).
 * Prints PASS/FAIL lines; exit 1 on any FAIL. Analytics blocked (tools/no-analytics.cjs).
 */
const fs = require('fs'), path = require('path'), os = require('os');
const PW = require(path.join(__dirname, 'playwright-path.cjs'));
const { chromium, webkit, devices } = require(PW);
const na = require(path.join(__dirname, 'no-analytics.cjs'));
const POS = process.argv.slice(2).filter(x => !x.startsWith('--'));
const B = (POS[0] || 'http://127.0.0.1:8642/night-bite-preview/').replace(/\/?$/, '/');
const OUT = POS[1] || fs.mkdtempSync(path.join(os.tmpdir(), 'nb-logphototap-'));
fs.mkdirSync(OUT, { recursive: true });
let fails = 0, passes = 0;
function ok(name, cond, info) {
  if (cond) passes++; else fails++;
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (info !== undefined && !cond ? ' :: ' + JSON.stringify(info).slice(0, 500) : ''));
}
const SPY = () => {
  window.__scriptClicks = 0;
  const c = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function () { if (this.type === 'file') window.__scriptClicks++; return c.apply(this, arguments); };
};
async function makeFiles(br) {
  const p = await br.newPage();
  const b64 = await p.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 4032; c.height = 3024;
    const g = c.getContext('2d');
    for (let y = 0; y < 3024; y += 24) for (let x = 0; x < 4032; x += 24) { g.fillStyle = 'rgb(' + (x * 7 % 255) + ',' + (y * 5 % 255) + ',' + ((x + y) % 255) + ')'; g.fillRect(x, y, 24, 24); }
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.95));
    const u = new Uint8Array(await b.arrayBuffer()); let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  });
  await p.close();
  const big = path.join(OUT, 'big-4032.jpg'); fs.writeFileSync(big, Buffer.from(b64, 'base64'));
  const heic = path.join(OUT, 'IMG_0042.HEIC'); fs.writeFileSync(heic, Buffer.concat([Buffer.from('\0\0\0\x18ftypheic\0\0\0\0mif1heic', 'latin1'), Buffer.alloc(4000, 7)]));
  return { big, heic, bigBytes: fs.statSync(big).size };
}
async function run(eng, br, devName, files) {
  const tag = eng + ' ' + devName;
  const ctx = await br.newContext({ ...devices[devName], viewport: { width: 390, height: 844 }, serviceWorkers: 'block', timezoneId: 'America/New_York' });
  await na.block(ctx);
  await ctx.addInitScript(require('./log-idb-store.cjs'));   // Slice 2+: trips and trash live in IndexedDB
  if (eng === 'webkit' && /^http:/.test(B)) await ctx.route(/\/log(\.html)?(\?.*)?$/, async route => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replace(/ upgrade-insecure-requests/, ''), headers: { ...res.headers(), 'content-type': 'text/html; charset=utf-8' } });
  });
  await ctx.addInitScript(SPY);
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(B + 'log?lake=hoover', { waitUntil: 'networkidle' });
  await p.evaluate(() => { document.getElementById('add-private').open = true; });
  const lib = await p.evaluate(() => typeof window.NightBiteLogPhotos);
  ok(tag + ': the Log scripts ran', lib === 'object', lib);
  await p.locator('#log-photo-btn').scrollIntoViewIfNeeded();
  const m = await p.evaluate(() => {
    const b = document.getElementById('log-photo-btn'), i = document.getElementById('log-photo-input');
    const cs = getComputedStyle(i), r = b.getBoundingClientRect(), q = i.getBoundingClientRect();
    const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { tag: b.tagName, labelFor: b.tagName === 'LABEL' ? b.htmlFor : null, accept: i.accept, capture: i.hasAttribute('capture'), multiple: i.multiple,
      inputDisplay: cs.display, inputVis: cs.visibility, inputBox: [Math.round(q.width), Math.round(q.height)], disabled: !!b.disabled || b.getAttribute('aria-disabled') === 'true',
      h: Math.round(r.height), top: t && (t.id || t.tagName), focusable: b.tabIndex >= 0 };
  });
  ok(tag + ': Add photos is a label tied to the photo input', m.tag === 'LABEL' && m.labelFor === 'log-photo-input', m);
  ok(tag + ': the input takes any picture (accept image/*), has no capture, allows several', m.accept === 'image/*' && !m.capture && m.multiple, m);
  ok(tag + ': the input is not display:none or visibility:hidden, and stays tiny and out of the way', m.inputDisplay !== 'none' && m.inputVis !== 'hidden' && m.inputBox[0] <= 2 && m.inputBox[1] <= 2, m);
  ok(tag + ': the control is on, at least 44 px tall, and nothing covers it', !m.disabled && m.h >= 44 && m.top === 'log-photo-btn', m);

  let fc = null; p.on('filechooser', f => { fc = f; });
  const tapBtn = async () => { fc = null; const b = p.locator('#log-photo-btn'); await b.scrollIntoViewIfNeeded(); const r = await b.boundingBox(); await p.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2); await p.waitForTimeout(1200); return fc; };
  const pend = () => p.evaluate(() => ({ n: document.querySelectorAll('#log-photo-pending img').length, status: document.getElementById('log-photo-status').textContent, scriptClicks: window.__scriptClicks }));
  let c = await tapBtn();
  let s = await pend();
  ok(tag + ': a tap on Add photos opens the picker, with no script click on the input', !!c && s.scriptClicks === 0, { chooser: !!c, s });
  if (c) {
    await c.setFiles([files.big]);
    await p.waitForFunction(() => document.querySelectorAll('#log-photo-pending img').length === 1, null, { timeout: 15000 }).catch(() => {});
    s = await pend();
    ok(tag + ': a large phone JPEG (' + files.bigBytes + ' bytes, 4032x3024) shows as a thumbnail before saving', s.n === 1 && !s.status, s);
  }
  c = await tapBtn();
  ok(tag + ': a second tap opens the picker again', !!c);
  if (c) {
    await c.setFiles([files.heic]);
    await p.waitForFunction(() => /couldn't be read/.test(document.getElementById('log-photo-status').textContent), null, { timeout: 10000 }).catch(() => {});
    s = await pend();
    ok(tag + ': a HEIC photo this browser cannot read says so, and the JPEG stays', s.n === 1 && /1 photo couldn't be read, so it wasn't added\./.test(s.status), s);
  }
  fc = null; await p.focus('#log-photo-btn'); await p.keyboard.press('Enter'); await p.waitForTimeout(1000);
  ok(tag + ': Enter on the focused control opens the picker too', !!fc, { focused: await p.evaluate(() => document.activeElement.id) });

  await p.selectOption('#location', { index: 1 }); await p.fill('#bait', 'Jig'); await p.selectOption('#species', { index: 1 }); await p.selectOption('#disposition', 'Released');
  await p.click('#trip-form button[type=submit]');
  await p.waitForFunction(async () => { try { return ((await window.__nbLogStore.list('nightbite-log-v1')) || []).length >= 1; } catch (e) { return false; } }, null, { timeout: 10000 }).catch(() => {});
  await p.waitForTimeout(800);
  const saved = await p.evaluate(async () => {
    const arr = ((await window.__nbLogStore.list('nightbite-log-v1')) || []);
    const ids = await window.NightBiteLogPhotos.allIds();
    return { trips: arr.length, photos: arr.map(e => (e.photos || []).length), inStore: ids.length, card: document.querySelectorAll('#log-list .trip-photo').length };
  });
  ok(tag + ': Save trip saves the picked photo with the trip, and the card shows it', saved.trips === 1 && saved.photos[0] === 1 && saved.inStore === 1 && saved.card === 1, saved);
  ok(tag + ': no page errors', !errs.length, errs);
  await p.screenshot({ path: path.join(OUT, 'tap-' + eng + '-' + devName.replace(/\s/g, '') + '.png'), fullPage: false });
  await ctx.close();
}
(async () => {
  const cr = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: na.args() });
  const files = await makeFiles(cr);
  await run('chromium', cr, 'Pixel 7', files);
  await cr.close();
  let wk = null;
  try { wk = await webkit.launch(); } catch (e) { console.log('SKIP webkit: Playwright WebKit cannot start here (' + e.message.split('\n')[0] + ')'); }
  if (wk) {
    for (const d of ['iPhone 13', 'Pixel 7']) {
      try { await run('webkit', wk, d, files); } catch (e) { ok('webkit ' + d + ': ran without crashing', false, e.message.split('\n')[0]); }
    }
    await wk.close();
  }
  console.log('check-log-photo-tap: ' + passes + ' pass, ' + fails + ' fail');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL crashed :: ' + e.message); process.exit(1); });
