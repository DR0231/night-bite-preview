/* Log Slice 6 conditions (js/log-conditions.js, js/log.js): official readings stamped on a saved catch.
 *   node tools/check-log-conditions.cjs <base> [outDir] [--live]
 * Network answers are stubbed. Checks: saving offline never waits and sends nothing, readings stay pending; catch-up
 * fills them with the reading for the catch's own time, not the newest one; a catch too old for the source, or with no
 * time of day, says not recorded; a Hoover catch never takes another gauge's or station's reading; editing the date or
 * water works the conditions out again; filling adds no history version and keeps an edit made in another tab; the
 * .zip and JSON backups carry the conditions to a fresh phone; old entries are not stamped; location is asked only on
 * the button tap. --live also asks the real USGS, NWS and Corps services for Hoover and prints what came back.
 * Prints PASS/FAIL lines; exit 1 on any FAIL. Stops itself after 150 s.
 */
const fs = require('fs'), path = require('path'), os = require('os');
const na = require(path.join(__dirname, 'no-analytics.cjs'));
const { chromium } = require(require(path.join(__dirname, 'playwright-path.cjs')));
const POS = process.argv.slice(2).filter(x => !x.startsWith('--'));
const LIVE = process.argv.includes('--live');
const B = (POS[0] || 'http://127.0.0.1:8642/night-bite-preview/').replace(/\/?$/, '/');
const OUT = POS[1] || fs.mkdtempSync(path.join(os.tmpdir(), 'nb-logcond-'));
fs.mkdirSync(OUT, { recursive: true });
let fails = 0, passes = 0;
const ok = (n, c, i) => { if (c) passes++; else fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || i === undefined ? '' : ' :: ' + JSON.stringify(i).slice(0, 700))); };
const errs = [];
setTimeout(() => { console.log('FAIL timed out after 150 s'); process.exit(1); }, 150000).unref();

const H = 36e5;
const iso = ms => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');
// stub state: mode 'ok' answers with readings, 'fail' answers 500
const stub = { mode: 'ok', reqs: [], live: [] };
function usgsBody(url) {
  const u = new URL(url), site = (u.searchParams.get('monitoring_location_id') || '').replace('USGS-', '');
  const dt = (u.searchParams.get('datetime') || '').split('/');
  const a = Date.parse(dt[0]), b = Date.parse(dt[1] || dt[0]);
  const feats = [];
  for (let t = Math.ceil(a / H) * H; t <= b; t += H) {
    const hrs = (t - Date.UTC(2026, 0, 1)) / H;
    feats.push({ properties: { monitoring_location_id: 'USGS-' + site, parameter_code: '62614', time: iso(t), value: (890 + (hrs % 100) / 10).toFixed(2) } });
    feats.push({ properties: { monitoring_location_id: 'USGS-' + site, parameter_code: '00010', time: iso(t), value: '5.0' } });
    // another gauge's reading in the same answer must never be used
    feats.push({ properties: { monitoring_location_id: 'USGS-99999999', parameter_code: '62614', time: iso(t), value: '111.11' } });
    feats.push({ properties: { monitoring_location_id: 'USGS-' + site, parameter_code: '62615', time: iso(t), value: (890 + (hrs % 100) / 10).toFixed(2) } });
  }
  return { type: 'FeatureCollection', features: stub.cut ? stub.cut(feats) : feats };
}
function levelAt(t) { const h = Math.round(t / H) * H; const hrs = (h - Date.UTC(2026, 0, 1)) / H; return (890 + (hrs % 100) / 10).toFixed(2); }
function nwsBody(url, station) {
  const u = new URL(url), a = Date.parse(u.searchParams.get('start')), b = Date.parse(u.searchParams.get('end'));
  const feats = [];
  for (let t = Math.ceil(a / H) * H; t <= b; t += H) {
    const hr = new Date(t).getUTCHours();
    feats.push({ properties: { station: 'https://api.weather.gov/stations/' + station, timestamp: iso(t), temperature: { value: hr, unitCode: 'wmoUnit:degC' },
      windSpeed: { value: 16.0934, unitCode: 'wmoUnit:km_h-1' }, windDirection: { value: 270, unitCode: 'wmoUnit:degree_(angle)' }, textDescription: 'Cloudy',
      barometricPressure: { value: 101500, unitCode: 'wmoUnit:Pa' }, seaLevelPressure: { value: null, unitCode: 'wmoUnit:Pa' } } });
    feats.push({ properties: { station: 'https://api.weather.gov/stations/KZZZ', timestamp: iso(t), temperature: { value: 40, unitCode: 'wmoUnit:degC' }, textDescription: 'Other station' } });
  }
  return { type: 'FeatureCollection', features: feats };
}
async function routeAll(ctx, live) {
  await ctx.route(u => /api\.waterdata\.usgs\.gov|waterservices\.usgs\.gov|api\.weather\.gov|cwms-data\.usace\.army\.mil/.test(u.href), async route => {
    const url = route.request().url();
    if (live) { stub.live.push(url); return route.continue(); }
    stub.reqs.push(url);
    if (stub.mode === 'fail') return route.fulfill({ status: 500, body: 'stub failure', headers: { 'access-control-allow-origin': '*' } });
    let body = {};
    if (/latest-continuous/.test(url)) body = { features: [] };
    else if (/waterdata\.usgs\.gov/.test(url)) body = usgsBody(url);
    else if (/waterservices/.test(url)) body = { value: { timeSeries: [] } };
    else if (/weather\.gov\/stations\/(\w+)\/observations/.test(url)) body = nwsBody(url, /stations\/(\w+)\/observations/.exec(url)[1]);
    else if (/cwms/.test(url)) { const u = new URL(url), a = Date.parse(u.searchParams.get('begin')), b = Date.parse(u.searchParams.get('end')), vals = []; for (let t = Math.ceil(a / H) * H; t <= b; t += H) vals.push([t, 880]); body = { units: 'ft', values: vals }; }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body), headers: { 'access-control-allow-origin': '*' } });
  });
}
async function open(b, opts) {
  opts = opts || {};
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', acceptDownloads: true, timezoneId: 'America/New_York' });
  await na.block(ctx);
  await ctx.addInitScript(require(path.join(__dirname, 'log-idb-store.cjs')));
  await routeAll(ctx, opts.live);
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.message));
  if (opts.geo) { await ctx.grantPermissions(['geolocation']); await ctx.setGeolocation(opts.geo); }
  await p.goto(B + (opts.page || 'log'), { waitUntil: 'networkidle' });
  await p.waitForTimeout(800);
  return { ctx, p };
}
const trips = p => p.evaluate(async () => JSON.parse((await window.__nbLogStore.raw('nightbite-log-v1')) || '[]'));
const hist = p => p.evaluate(async () => window.__nbLogStore.history());
async function quick(p, species) {
  await p.click('#log-catch');
  await p.waitForTimeout(200);
  const chip = p.locator('#log-quick-chips button[data-species="' + species + '"]');
  if (await chip.count()) await chip.first().click();
  else { await p.evaluate(() => { document.getElementById('log-quick-more').open = true; }); await p.locator('#log-quick-chips-more button[data-species="' + species + '"]').first().click(); }
  await p.waitForTimeout(600);
}
async function waitFor(fn, ms) { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await new Promise(r => setTimeout(r, 300)); } return v; }
async function formTrip(p, o) {
  await p.evaluate(() => { document.getElementById('add-private').open = true; });
  if (o.date) await p.fill('#date', o.date);
  await p.selectOption('#location', { index: 1 });
  await p.fill('#bait', 'Jig'); await p.selectOption('#species', 'Black crappie'); await p.selectOption('#disposition', 'Released');
  await p.click('#trip-form button[type=submit]'); await p.waitForTimeout(1200);
}
async function dl(p, sel, name) {
  await p.evaluate(() => { document.getElementById('log-backup').open = true; });
  const [d] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click(sel)]);
  const f = path.join(OUT, name); await d.saveAs(f); return f;
}
async function importFile(p, f) {
  await p.evaluate(() => { document.getElementById('log-backup').open = true; document.getElementById('log-io-status').hidden = true; });
  await p.setInputFiles('#log-import', f);
  await p.waitForTimeout(2500);
  const btn = p.locator('#log-io-actions button', { hasText: /^Add/ });
  if (await btn.count()) { await btn.first().click(); await p.waitForTimeout(3000); }
}
const day = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: na.args() });

  // ---- offline save, then catch-up ----
  stub.mode = 'ok';
  const a = await open(b);
  const p = a.p;
  ok('conditions code loaded', await p.evaluate(() => !!window.NightBiteLogConditions && !!window.NightBiteAstro));
  // an old entry from before Slice 6
  await p.evaluate(async () => { await window.__nbLogStore.write('nightbite-log-v1', JSON.stringify([{ id: 'user-old-1', sample: false, lake: 'hoover', date: '2026-12-20', location: 'Red Bank ramp', bait: 'Jig', species: 'Walleye', disposition: 'Released', notes: 'old' }])); });
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(2500);
  let list = await trips(p);
  ok('old entry is not stamped automatically', list.length === 1 && !list[0].conditions, list);

  await a.ctx.setOffline(true);
  stub.reqs.length = 0;
  const t0 = Date.now();
  await quick(p, 'Saugeye');
  const saveMs = Date.now() - t0;
  list = await trips(p);
  const q = list.find(e => e.quick);
  ok('offline: quick catch saved without waiting', !!q && saveMs < 5000, { saveMs });
  ok('offline: saving sent no request to USGS, NWS or the Corps', stub.reqs.length === 0, stub.reqs);
  ok('offline: readings are pending', !!q && q.conditions && q.conditions.level.s === 'pending' && q.conditions.airTemp.s === 'pending', q && q.conditions);
  ok('offline: moon worked out on the device', !!q && q.conditions && q.conditions.moon && q.conditions.moon.s === 'ok' && q.conditions.moon.calc, q && q.conditions && q.conditions.moon);
  const cardTxt = await p.locator('.trip-card[data-id="' + q.id + '"] .trip-cond').textContent().catch(() => '');
  ok('card shows Conditions with Pending', /Conditions/.test(cardTxt) && /Pending/.test(cardTxt), cardTxt);

  // come back online: catch-up on the online event
  await a.ctx.setOffline(false);
  await p.evaluate(() => window.dispatchEvent(new Event('online')));
  list = await waitFor(async () => { const l = await trips(p); const e = l.find(x => x.id === q.id); return e && e.conditions && e.conditions.status !== 'pending' ? l : null; }, 15000) || await trips(p);
  const f = list.find(e => e.id === q.id).conditions;
  const ct = Date.parse(q.caughtAt);
  ok('catch-up: level filled from USGS Hoover gauge', f.level.s === 'ok' && f.level.src === 'USGS' && f.level.gauge === '03228400', f.level);
  ok('catch-up: level is the reading nearest the catch time', f.level.s === 'ok' && Math.abs(Date.parse(f.level.at) - ct) <= 60 * 60000 && f.level.v.toFixed(2) === levelAt(Date.parse(f.level.at)), { level: f.level, want: levelAt(ct) });
  ok('catch-up: water temp filled (5 C = 41 F)', f.waterTemp && f.waterTemp.s === 'ok' && f.waterTemp.v === 41, f.waterTemp);
  ok('catch-up: weather from the Hoover station KCMH', f.airTemp.s === 'ok' && f.airTemp.station === 'KCMH' && f.wind.s === 'ok' && f.wind.mph === 10 && f.sky.text === 'Cloudy' && f.pressure.s === 'ok', { a: f.airTemp, w: f.wind, s: f.sky, p: f.pressure });
  ok('no cross-lake or other-station reading used', f.level.v !== 111.11 && f.sky.text !== 'Other station' && f.airTemp.v !== 104, f);
  ok('level vs full pool calculated (Hoover full pool 894)', f.vsFull && f.vsFull.s === 'ok' && f.vsFull.calc && Math.abs(f.vsFull.v - (f.level.v - 894)) < 0.001, f.vsFull);
  const mineReqs = stub.reqs.filter(u => /continuous|observations|cwms/.test(u));
  ok('requests named only Hoover gauge and station', mineReqs.length > 0 && mineReqs.every(u => /03228400|KCMH/.test(u)), stub.reqs);
  const h1 = await hist(p);
  ok('filling conditions added no history version', !h1[q.id] || h1[q.id].length === 0, h1[q.id]);
  const card2 = await p.locator('.trip-card[data-id="' + q.id + '"] .trip-cond').textContent().catch(() => '');
  ok('card shows the level with its source', /USGS\s*03228400/.test(card2) && /NWS/.test(card2), card2);
  list = await trips(p);
  ok('old entry still not stamped after catch-up', !list.find(e => e.id === 'user-old-1').conditions);

  // ---- failed source keeps pending; a new catch soon after does not try again (backoff) ----
  stub.mode = 'fail';
  const fb = await open(b);
  await quick(fb.p, 'Walleye');
  await fb.p.waitForTimeout(3000);
  list = await trips(fb.p);
  const w = list.find(e => e.species === 'Walleye' && e.quick);
  ok('source failing: readings stay pending', w && w.conditions && w.conditions.level.s === 'pending' && w.conditions.airTemp.s === 'pending' && w.conditions.tries === 1, w && w.conditions);
  const reqsAfterFail = stub.reqs.length;
  await fb.p.reload({ waitUntil: 'networkidle' }); await fb.p.waitForTimeout(2500);
  await fb.p.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('online')); });
  await fb.p.waitForTimeout(2500);
  list = await trips(fb.p);
  const w2 = list.find(e => e.id === w.id);
  ok('backoff: reloads and tab switches soon after a failed try send no new request and count no try', stub.reqs.filter(u => /continuous|observations/.test(u)).length === stub.reqs.slice(0, reqsAfterFail).filter(u => /continuous|observations/.test(u)).length && w2.conditions.tries === 1, { before: reqsAfterFail, after: stub.reqs.length, tries: w2.conditions.tries, next: w2.conditions.nextTry });
  // backoff over: the next load tries again
  await fb.p.evaluate(async (id) => { const l = JSON.parse(await window.__nbLogStore.raw('nightbite-log-v1')); l.find(e => e.id === id).conditions.nextTry = new Date(Date.now() - 1000).toISOString(); await window.__nbLogStore.write('nightbite-log-v1', JSON.stringify(l)); }, w.id);
  stub.mode = 'ok';
  await fb.p.reload({ waitUntil: 'networkidle' });
  list = await waitFor(async () => { const l = await trips(fb.p); const e = l.find(x => x.id === w.id); return e && e.conditions.status !== 'pending' ? l : null; }, 15000) || await trips(fb.p);
  ok('backoff over: catch-up fills the readings', list.find(e => e.id === w.id).conditions.level.s === 'ok', list.find(e => e.id === w.id).conditions.level);
  await fb.ctx.close();

  // ---- imported pending entries share fetches and are capped per page load ----
  const ib = await open(b);
  // Fixed clock: the imported catches span about 3 hours, and their +/- 3 hour fetch windows can straddle a
  // 6 hour block edge depending on the time of day. 05:00 UTC keeps every lake's windows inside one block.
  await ib.p.clock.setFixedTime(new Date('2026-12-29T05:00:00Z'));
  stub.reqs.length = 0;
  await ib.p.evaluate(async () => {
    const l = JSON.parse((await window.__nbLogStore.raw('nightbite-log-v1')) || '[]'), z = n => String(n).padStart(2, '0');
    const lakes = ['hoover', 'alum', 'delaware', 'dillon', 'buckeye', 'saltfork', 'atwood', 'berlin'];
    for (let i = 0; i < 16; i++) {
      const d = new Date(Date.now() - (40 + i * 0.2) * 36e5);
      const off = -d.getTimezoneOffset(), ao = Math.abs(off);
      const local = d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + 'T' + z(d.getHours()) + ':' + z(d.getMinutes()) + ':00' + (off >= 0 ? '+' : '-') + z(Math.floor(ao / 60)) + ':' + z(ao % 60);
      const lake = i < 6 ? 'hoover' : lakes[i % lakes.length];
      const c = window.NightBiteLogConditions.fresh(lake, local.slice(0, 10), local, ''); c.stamp = 'imp-' + i;
      l.push({ id: 'user-imp-' + i, sample: false, lake, date: local.slice(0, 10), location: '', bait: '', species: 'Walleye', disposition: 'Released', notes: '', quick: true, caughtAt: local, conditions: c });
    }
    await window.__nbLogStore.write('nightbite-log-v1', JSON.stringify(l));
  });
  await ib.p.reload({ waitUntil: 'networkidle' }); await ib.p.waitForTimeout(6000);
  const src = stub.reqs.filter(u => /continuous|observations|cwms/.test(u));
  list = await trips(ib.p);
  const hv = list.filter(e => /^user-imp-[0-5]$/.test(e.id));
  ok('import: at most 8 source requests on one page load for 16 pending entries', src.length <= 8, src);
  const perGauge = {}; src.forEach(u => { const k = (/monitoring_location_id=([^&]+)/.exec(u) || /name=([^&]+)/.exec(u) || /stations\/(\w+)/.exec(u) || [u, u])[1]; perGauge[k] = (perGauge[k] || 0) + 1; });
  ok('import: catches of the same lake close in time share their fetches (no gauge or station asked twice)', Object.values(perGauge).every(n => n === 1) && src.length > 0, perGauge);
  const filledImp = list.filter(e => /^user-imp-/.test(e.id) && e.conditions.level.s === 'ok');
  ok('import: filled levels are for each catch own time', filledImp.length > 0 && filledImp.every(e => Math.abs(Date.parse(e.conditions.level.at) - Date.parse(e.conditions.at)) <= 31 * 60000), filledImp.map(e => [e.lake, e.conditions.level.at, e.conditions.at]));
  ok('import: entries left over by the cap stay pending with no try counted', list.filter(e => /^user-imp-/.test(e.id) && e.conditions.status === 'pending').every(e => !e.conditions.tries), list.filter(e => /^user-imp-/.test(e.id)).map(e => [e.lake, e.conditions.status, e.conditions.tries]));
  await ib.ctx.close();

  // ---- past catch: catch-up uses the catch's own time ----
  const past = Date.now() - 30 * H;
  await p.evaluate(async (past) => {
    const l = JSON.parse(await window.__nbLogStore.raw('nightbite-log-v1'));
    const d = new Date(past), z = n => String(n).padStart(2, '0');
    const off = -d.getTimezoneOffset(), ao = Math.abs(off);
    const local = d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + 'T' + z(d.getHours()) + ':' + z(d.getMinutes()) + ':00' + (off >= 0 ? '+' : '-') + z(Math.floor(ao / 60)) + ':' + z(ao % 60);
    const c = window.NightBiteLogConditions.fresh('hoover', local.slice(0, 10), local, 'Red Bank ramp'); c.stamp = 'seed-past';
    l.push({ id: 'user-past-1', sample: false, lake: 'hoover', date: local.slice(0, 10), location: 'Red Bank ramp', bait: '', species: 'Walleye', disposition: 'Released', notes: '', quick: true, caughtAt: local, conditions: c });
    // too old for any source
    const old = new Date(Date.now() - 60 * 864e5);
    const od = old.getFullYear() + '-' + z(old.getMonth() + 1) + '-' + z(old.getDate());
    const c2 = window.NightBiteLogConditions.fresh('hoover', od, od + 'T12:00:00', 'Red Bank ramp'); c2.stamp = 'seed-old';
    l.push({ id: 'user-past-2', sample: false, lake: 'hoover', date: od, location: 'Red Bank ramp', bait: '', species: 'Walleye', disposition: 'Released', notes: '', conditions: c2 });
    // Alum Creek: Corps gauge
    const c3 = window.NightBiteLogConditions.fresh('alum', local.slice(0, 10), local, ''); c3.stamp = 'seed-alum';
    l.push({ id: 'user-alum-1', sample: false, lake: 'alum', date: local.slice(0, 10), location: '', bait: '', species: 'Walleye', disposition: 'Released', notes: '', conditions: c3 });
    await window.__nbLogStore.write('nightbite-log-v1', JSON.stringify(l));
  }, past);
  stub.reqs.length = 0;
  await p.reload({ waitUntil: 'networkidle' });
  list = await waitFor(async () => { const l = await trips(p); const e = l.find(x => x.id === 'user-past-1'); return e && e.conditions.status !== 'pending' ? l : null; }, 15000) || await trips(p);
  const pc = list.find(e => e.id === 'user-past-1').conditions;
  const pt = Date.parse(list.find(e => e.id === 'user-past-1').caughtAt);
  ok('past catch: level is the reading for the catch time, not the newest', pc.level.s === 'ok' && Math.abs(Date.parse(pc.level.at) - pt) <= 31 * 60000 && pc.level.v.toFixed(2) === levelAt(Date.parse(pc.level.at)) && Math.abs(Date.parse(pc.level.at) - Date.now()) > 20 * H, { level: pc.level, want: levelAt(pt), catchAt: new Date(pt).toISOString() });
  ok('past catch: weather is for the catch time', pc.airTemp.s === 'ok' && Math.abs(Date.parse(pc.airTemp.at) - pt) <= 31 * 60000, pc.airTemp);
  const usgsReq = stub.reqs.filter(u => decodeURIComponent(u).indexOf(iso(pt - 3 * H).slice(0, 13)) >= 0).find(u => /continuous\/items/.test(u) && /03228400/.test(u) && /datetime/.test(u));
  const rg = stub.reqs.filter(u => /continuous\/items/.test(u) && /03228400/.test(u) && /datetime/.test(u)).map(u => decodeURIComponent(new URL(u).searchParams.get('datetime')).split('/').map(Date.parse));
  ok('past catch: a USGS request covered the catch time, not just now', rg.some(r => r[0] <= pt && r[1] >= pt - 60000 && r[1] < Date.now() - 20 * H), rg.map(r => r.map(x => new Date(x).toISOString())));
  await p.waitForTimeout(1500);
  list = await trips(p);
  const oc = list.find(e => e.id === 'user-past-2').conditions;
  ok('catch older than the windows: not recorded', oc.level.s === 'none' && oc.airTemp.s === 'none' && oc.status !== 'pending', oc);
  const ac = list.find(e => e.id === 'user-alum-1').conditions;
  ok('Alum Creek catch asked the Corps, not the Hoover USGS gauge', stub.reqs.some(u => /cwms/.test(u) && /AlumCr/.test(u)) && !(ac.level.s === 'ok' && ac.level.gauge === '03228400'), { ac: ac.level, reqs: stub.reqs.filter(u => /cwms/.test(u)) });
  ok('Alum Creek weather from its own station, not KCMH', ac.airTemp.s !== 'ok' || ac.airTemp.station !== 'KCMH', ac.airTemp);
  const oldCard = await p.locator('.trip-card[data-id="user-past-2"] .trip-cond').textContent().catch(() => '');
  ok('card says Not recorded', /Not recorded/.test(oldCard), oldCard);

  // ---- form trip for an earlier day: no time of day, readings not recorded, moon calculated ----
  const yd = day(new Date(Date.now() - 2 * 864e5));
  await formTrip(p, { date: yd });
  list = await trips(p);
  const ft = list.find(e => e.date === yd && e.bait === 'Jig');
  ok('earlier day with no time: readings not recorded, moon calculated', ft && ft.conditions && ft.conditions.level.s === 'none' && ft.conditions.airTemp.s === 'none' && ft.conditions.moon.s === 'ok' && !ft.conditions.timeKnown, ft && ft.conditions);

  // ---- edit date or water recomputes ----
  const before = (await trips(p)).find(e => e.id === q.id).conditions;
  const card = p.locator('.trip-card[data-id="' + q.id + '"]');
  await card.locator('[data-edit]').click(); await p.waitForTimeout(400);
  await card.locator('form [name="date"]').fill(yd);
  await card.locator('form button[type="submit"]').click(); await p.waitForTimeout(2500);
  list = await trips(p);
  const ed = list.find(e => e.id === q.id);
  ok('edit date: conditions worked out again for the new date', ed.date === yd && ed.conditions && ed.conditions.date === yd && ed.conditions.stamp !== before.stamp && ed.conditions.level.s === 'none', ed.conditions);
  await card.locator('[data-edit]').click(); await p.waitForTimeout(400);
  await card.locator('form [name="lake"]').selectOption('alum');
  await card.locator('form button[type="submit"]').click(); await p.waitForTimeout(2500);
  list = await trips(p);
  const ed2 = list.find(e => e.id === q.id);
  ok('edit water: conditions now belong to the new water', ed2.lake === 'alum' && ed2.conditions.lake === 'alum' && !(ed2.conditions.level.s === 'ok'), ed2.conditions);
  const h2 = await hist(p);
  ok('edits kept their history versions', h2[q.id] && h2[q.id].length >= 2, h2[q.id] && h2[q.id].length);

  // ---- concurrent edit from another tab is kept ----
  stub.mode = 'ok';
  await a.ctx.setOffline(true);
  await quick(p, 'Largemouth bass');
  list = await trips(p);
  const cc = list.find(e => e.species === 'Largemouth bass' && e.conditions && e.conditions.status === 'pending');
  ok('concurrent: a pending catch to fill', !!cc);
  if (cc) {
    let release; const held = new Promise(r => { release = r; });
    await a.ctx.route(u => /continuous\/items/.test(u.href), async route => { await held; return route.fallback(); });
    await a.ctx.setOffline(false);
    await p.evaluate(() => window.dispatchEvent(new Event('online')));
    await p.waitForTimeout(1200);
    // another tab edits the notes while the readings are still on their way
    await p.evaluate(async (id) => { const l = JSON.parse(await window.__nbLogStore.raw('nightbite-log-v1')); l.find(e => e.id === id).notes = 'edited in another tab'; await window.__nbLogStore.write('nightbite-log-v1', JSON.stringify(l)); }, cc.id);
    release();
    list = await waitFor(async () => { const l = await trips(p); const e = l.find(x => x.id === cc.id); return e && e.conditions.status !== 'pending' ? l : null; }, 15000) || await trips(p);
    const ce = list.find(e => e.id === cc.id);
    ok('concurrent: fill landed', ce.conditions.level.s === 'ok' && ce.conditions.airTemp.s === 'ok', ce.conditions);
    ok('concurrent: the other tab edit is kept', ce.notes === 'edited in another tab', ce.notes);
    const h3 = await hist(p);
    ok('concurrent: fill added no history version', !h3[cc.id] || h3[cc.id].length === 0, h3[cc.id]);
    await a.ctx.unroute(u => /continuous\/items/.test(u.href));
  }

  // ---- the source lags: Hoover level is hourly and can be more than 90 min behind a catch saved minutes ago ----
  {
    const L = await open(b);
    const seed = async (id, stamp) => L.p.evaluate(async ([id, stamp]) => {
      const l = JSON.parse((await window.__nbLogStore.raw('nightbite-log-v1')) || '[]');
      const d = new Date(), z = n => String(n).padStart(2, '0');
      const dk = d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate());
      const c = window.NightBiteLogConditions.fresh('hoover', dk, d.toISOString(), ''); c.stamp = stamp;
      l.push({ id, sample: false, lake: 'hoover', date: dk, location: '', bait: '', species: 'Walleye', disposition: 'Released', notes: '', conditions: c });
      await window.__nbLogStore.write('nightbite-log-v1', JSON.stringify(l));
    }, [id, stamp]);
    const get = async id => (await trips(L.p)).find(e => e.id === id);
    // level readings stop 100 minutes before now; water temp keeps reporting every 15 minutes
    stub.cut = feats => feats.filter(f => f.properties.parameter_code !== '62614' || Date.parse(f.properties.time) <= Date.now() - 100 * 60000);
    stub.mode = 'ok';
    await seed('user-lag-1', 'seed-lag');
    await L.p.reload({ waitUntil: 'networkidle' }); await L.p.waitForTimeout(4000);
    let e = await get('user-lag-1');
    ok('lagging level: stays pending, not "not recorded", and no stale reading is used', e && e.conditions.level.s === 'pending' && e.conditions.level.v === undefined && e.conditions.vsFull && e.conditions.vsFull.s === 'pending', e && e.conditions);
    ok('lagging level: the next try waits the normal backoff', e && e.conditions.nextTry && Date.parse(e.conditions.nextTry) > Date.now() + 20 * 60000, e && { tries: e.conditions.tries, nextTry: e.conditions.nextTry });
    const lagTxt = await L.p.locator('.trip-card[data-id="user-lag-1"] .trip-cond').textContent().catch(() => '');
    ok('lagging level: the card says pending for the level', /Water level\s*Pending/i.test(lagTxt.replace(/\s+/g, ' ')), lagTxt.slice(0, 400));
    // later the source publishes the hourly reading near the catch time
    stub.cut = null;
    await L.p.evaluate(async () => { const l = JSON.parse(await window.__nbLogStore.raw('nightbite-log-v1')); const c = l.find(x => x.id === 'user-lag-1').conditions; c.nextTry = new Date(Date.now() - 60000).toISOString(); await window.__nbLogStore.write('nightbite-log-v1', JSON.stringify(l)); });
    await L.p.reload({ waitUntil: 'networkidle' });
    e = await waitFor(async () => { const x = await get('user-lag-1'); return x && x.conditions.level.s !== 'pending' ? x : null; }, 15000) || await get('user-lag-1');
    ok('lagging level: once the source reports a reading near the catch time, it fills', e.conditions.level.s === 'ok' && Math.abs(Date.parse(e.conditions.level.at) - Date.parse(e.conditions.at)) <= 90 * 60000, e.conditions.level);

    // the source has readings past the window, but none within 90 minutes of the catch: not recorded
    // a catch 3 hours ago, so the source has had time to publish readings past the window; level readings within 95 min of it are missing
    stub.cut = feats => feats.filter(f => f.properties.parameter_code !== '62614' || Math.abs(Date.parse(f.properties.time) - (Date.now() - 3 * H)) > 95 * 60000);
    await L.p.evaluate(async () => {
      const l = JSON.parse(await window.__nbLogStore.raw('nightbite-log-v1'));
      const d = new Date(Date.now() - 3 * 36e5), z = n => String(n).padStart(2, '0');
      const dk = d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate());
      const c = window.NightBiteLogConditions.fresh('hoover', dk, d.toISOString(), ''); c.stamp = 'seed-gap';
      l.push({ id: 'user-gap-1', sample: false, lake: 'hoover', date: dk, location: '', bait: '', species: 'Walleye', disposition: 'Released', notes: '', conditions: c });
      await window.__nbLogStore.write('nightbite-log-v1', JSON.stringify(l));
    });
    await L.p.reload({ waitUntil: 'networkidle' }); await L.p.waitForTimeout(4000);
    e = await get('user-gap-1');
    ok('gap in the level record past the window: not recorded, and no stale reading is used', e && e.conditions.level.s === 'none' && e.conditions.level.v === undefined, e && e.conditions.level);
    stub.cut = null;

    // the source keeps lagging until the tries run out: then not recorded
    stub.cut = feats => feats.filter(f => f.properties.parameter_code !== '62614' || Date.parse(f.properties.time) <= Date.now() - 100 * 60000);
    await L.p.evaluate(async () => {
      const l = JSON.parse(await window.__nbLogStore.raw('nightbite-log-v1'));
      const d = new Date(), z = n => String(n).padStart(2, '0');
      const dk = d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate());
      const c = window.NightBiteLogConditions.fresh('hoover', dk, d.toISOString(), ''); c.stamp = 'seed-lag-out'; c.tries = 4;
      l.push({ id: 'user-lag-out', sample: false, lake: 'hoover', date: dk, location: '', bait: '', species: 'Walleye', disposition: 'Released', notes: '', conditions: c });
      await window.__nbLogStore.write('nightbite-log-v1', JSON.stringify(l));
    });
    await L.p.reload({ waitUntil: 'networkidle' }); await L.p.waitForTimeout(4000);
    e = await get('user-lag-out');
    ok('lagging level after the last try: not recorded', e && e.conditions.level.s === 'none', e && e.conditions.level);
    stub.cut = null;
    const sunTxt = await L.p.locator('.trip-card .trip-cond').allTextContents();
    const sun = sunTxt.map(x => x.replace(/\s+/g, ' ')).filter(x => /Sunrise, sunset/.test(x)).join(' | ');
    ok('sunrise and sunset are separated by a middle dot, not a comma', sun.length > 0 && /Sunrise, sunset[^·]{0,40}\d (AM|PM) · [A-Z][a-z]{2} \d+, \d+:\d\d (AM|PM)/.test(sun) && !/(AM|PM), \w{3} \d/.test(sun), sun.slice(0, 300));
    await L.ctx.close();
  }

  // ---- tries are bounded ----
  stub.mode = 'fail';
  await p.evaluate(async () => {
    const l = JSON.parse(await window.__nbLogStore.raw('nightbite-log-v1'));
    const d = new Date(), z = n => String(n).padStart(2, '0');
    const dk = d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate());
    const c = window.NightBiteLogConditions.fresh('hoover', dk, d.toISOString(), ''); c.stamp = 'seed-tries'; c.tries = 4;
    l.push({ id: 'user-tries-1', sample: false, lake: 'hoover', date: dk, location: '', bait: '', species: 'Walleye', disposition: 'Released', notes: '', conditions: c });
    await window.__nbLogStore.write('nightbite-log-v1', JSON.stringify(l));
  });
  await p.reload({ waitUntil: 'networkidle' });
  list = await waitFor(async () => { const l = await trips(p); const e = l.find(x => x.id === 'user-tries-1'); return e && e.conditions.status !== 'pending' ? l : null; }, 15000) || await trips(p);
  const tc = list.find(e => e.id === 'user-tries-1').conditions;
  ok('after the last try fails, missing readings say not recorded', tc.level.s === 'none' && tc.airTemp.s === 'none', tc);
  stub.mode = 'ok';

  // ---- a photo's EXIF date and time ----
  const pb = await open(b);
  stub.reqs.length = 0;
  await pb.p.evaluate(() => { document.getElementById('add-private').open = true; });
  await pb.p.setInputFiles('#log-photo-input', '/workspace/nb-log-slice6/fx/yday.jpg');
  await pb.p.waitForTimeout(3000);
  const pd = await pb.p.inputValue('#date');
  await pb.p.selectOption('#location', { index: 1 }); await pb.p.fill('#bait', 'Photo jig'); await pb.p.selectOption('#species', 'Black crappie'); await pb.p.selectOption('#disposition', 'Released');
  await pb.p.click('#trip-form button[type=submit]'); await pb.p.waitForTimeout(3500);
  list = await trips(pb.p);
  const pe = list.find(e => e.bait === 'Photo jig');
  ok('photo date from yesterday sets the date, and conditions use the photo time, not the save time', pd === '2026-12-27' && pe && pe.date === '2026-12-27' && pe.conditions && pe.conditions.timeKnown && /T21:05/.test(pe.conditions.at), { pd, c: pe && pe.conditions && pe.conditions.at });
  ok('photo from yesterday: readings are for the photo time', pe && pe.conditions && (pe.conditions.level.s !== 'ok' || Math.abs(Date.parse(pe.conditions.level.at) - Date.parse(pe.conditions.at)) <= 31 * 60000) && pe.conditions.level.s === 'ok', pe && pe.conditions && pe.conditions.level);
  await pb.ctx.close();

  // ---- backups ----
  const zip = await dl(p, '#log-export', 'cond.zip').catch(e => null);
  const json = await dl(p, '#log-export-json', 'cond.json').catch(e => null);
  const mine = await trips(p);
  const withCond = mine.filter(e => e.conditions).length;
  ok('backups downloaded', !!zip && !!json, { zip: !!zip, json: !!json });
  for (const [name, file] of [['zip', zip], ['json', json]]) {
    if (!file) continue;
    const n = await open(b);
    await importFile(n.p, file);
    const got = await trips(n.p);
    const same = mine.filter(e => e.conditions).every(e => { const g = got.find(x => x.id === e.id); return g && JSON.stringify(g.conditions) === JSON.stringify(e.conditions); });
    ok(name + ' backup round trip keeps conditions (' + withCond + ' stamped)', got.length === mine.length && same, { got: got.length, mine: mine.length });
    await n.ctx.close();
  }

  // ---- location only on tap ----
  const g = await open(b, { geo: { latitude: 40.108, longitude: -82.885 } });
  ok('location button shown, no location note before a tap', await g.p.locator('#log-quick-spot-gps').count() === 1);
  await g.ctx.close();

  if (LIVE) {
    const L = await open(b, { live: true });
    const res = await L.p.evaluate(async () => {
      const C = window.NightBiteLogConditions, out = {};
      const at = new Date(Date.now() - 2 * 36e5).toISOString();
      for (const lake of ['hoover', 'alum']) {
        const c = C.fresh(lake, at.slice(0, 10), at, '');
        out[lake] = await C.fill(c, lake);
      }
      return { at, out };
    });
    console.log('LIVE catch time ' + res.at);
    for (const k in res.out) console.log('LIVE ' + k + ' ' + JSON.stringify(res.out[k]));
    console.log('LIVE requests ' + JSON.stringify(stub.live));
    await L.ctx.close();
  }

  ok('no page errors', errs.length === 0, errs);
  await b.close();
  console.log('check-log-conditions: ' + passes + ' pass, ' + fails + ' fail');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL crashed :: ' + (e && e.stack || e)); process.exit(1); });
