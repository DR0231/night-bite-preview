#!/usr/bin/env node
/* Log Slice 8 (search filters and the Stats tab).
 *   node tools/check-log-stats.cjs <base> [outDir]
 * 390 wide, a fresh browser context per part, sources stubbed to 503.
 *  Search: the existing find bar gains a month, kept or released, and recorded conditions filter; text still matches
 *  notes, species, spot and bait. The new choices are remembered in the existing nightbite-log-view-v1 key.
 *  Stats tab beside Logbook, Trips and Gear: counts from saved entries only (no samples, no trash); catches use the
 *  quick catch count; fishing trips and trips with no fish are counted apart from catches; breakdowns by species, water,
 *  month, year and month, time of day, moon, water temp, level vs full pool, pressure, lures, tackle box items and spots;
 *  lake and month filter (Hoover in October); every row shows catches and trips; under 10 catches says too few; pending
 *  or not recorded conditions are left out and the number left out is shown; 2,000 entries stay quick; nothing is sent.
 * Prints PASS/FAIL lines; exit 1 on any FAIL. Stops itself after 150 s.
 */
const fs = require('fs'), path = require('path'), os = require('os');
const na = require(path.join(__dirname, 'no-analytics.cjs'));
const { chromium } = require(require(path.join(__dirname, 'playwright-path.cjs')));
const POS = process.argv.slice(2).filter(x => !x.startsWith('--'));
const B = (POS[0] || 'http://127.0.0.1:8642/night-bite-preview/').replace(/\/?$/, '/');
const OUT = POS[1] || fs.mkdtempSync(path.join(os.tmpdir(), 'nb-logstats-'));
fs.mkdirSync(OUT, { recursive: true });
let fails = 0, passes = 0;
const ok = (n, c, i) => { if (c) passes++; else fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || i === undefined ? '' : ' :: ' + JSON.stringify(i).slice(0, 700))); };
const errs = [];
setTimeout(() => { console.log('FAIL timed out after 150 s'); process.exit(1); }, 150000).unref();

const ok1 = (v, extra) => Object.assign({ s: 'ok', v }, extra || {});
const C = (o) => Object.assign({ v: 1, lake: 'hoover', timeKnown: true, status: 'ok' }, o);
// fixture: Hoover in October 2025 and 2026, plus other months and Alum Creek
const F = [];
const add = (id, o) => F.push(Object.assign({ id, sample: false, lake: 'hoover', location: 'Sunbury Road ramp', bait: '', species: 'Saugeye', disposition: 'Released', notes: '' }, o));
// trip A: Oct 3 2026, 3 catches (one with count 2), evening, waning gibbous, 60s water, near full, mid pressure
add('a1', { date: '2026-10-03', tripId: 'trip-A', caughtAt: '2026-10-03T19:10:00-04:00', count: 2, bait: 'Jig and grub', lureId: 'lure-jig', species: 'Saugeye',
  conditions: C({ at: '2026-10-03T19:10:00-04:00', waterTemp: ok1(64.2), vsFull: ok1(-0.1), pressure: ok1(30.05), moon: { s: 'ok', name: 'Waning gibbous', lit: 70 } }) });
add('a2', { date: '2026-10-03', tripId: 'trip-A', caughtAt: '2026-10-03T20:30:00-04:00', bait: 'Jig and grub', lureId: 'lure-jig', species: 'Walleye', disposition: 'Kept (1)',
  conditions: C({ at: '2026-10-03T20:30:00-04:00', waterTemp: ok1(63.9), vsFull: ok1(-0.1), pressure: { s: 'pending' }, moon: { s: 'ok', name: 'Waning gibbous', lit: 70 } }) });
add('a3', { date: '2026-10-03', tripId: 'trip-A', caughtAt: '2026-10-03T22:15:00-04:00', bait: 'Nightcrawlers', species: 'Channel catfish', location: 'Oxbow Road ramp', notes: 'fog rolling in',
  conditions: C({ at: '2026-10-03T22:15:00-04:00', waterTemp: { s: 'none' }, vsFull: { s: 'none' }, pressure: ok1(29.7), moon: { s: 'ok', name: 'Waning gibbous', lit: 68 } }) });
// trip B: Oct 10 2026, no fish
add('b1', { date: '2026-10-10', tripId: 'trip-B', noFish: true, disposition: 'No fish', species: '', notes: 'windy, nothing' });
// older entries, Oct 2025, grouped by day: 4 catches on Oct 12, 2 on Oct 18
for (let i = 0; i < 4; i++) add('o' + i, { date: '2025-10-12', bait: 'Jig and grub', species: 'Saugeye',
  conditions: C({ at: null, timeKnown: false, waterTemp: ok1(66), vsFull: ok1(-0.6), pressure: ok1(30.3), moon: { s: 'ok', name: 'Waning gibbous', lit: 60 } }) });
for (let i = 0; i < 2; i++) add('p' + i, { date: '2025-10-18', bait: 'Crankbait', species: 'Largemouth bass', location: 'Twin Bridges',
  conditions: C({ at: null, timeKnown: false, waterTemp: ok1(58.5), vsFull: ok1(-1.4), pressure: ok1(30.1), moon: { s: 'ok', name: 'Waning crescent', lit: 10 } }) });
// Hoover November and September
add('n1', { date: '2026-11-02', bait: 'Jig and grub', species: 'Saugeye' });
add('s1', { date: '2026-09-20', bait: 'Spinnerbait', species: 'Largemouth bass', photos: ['photo-1-x'] });
// Alum Creek October
add('c1', { date: '2026-10-05', lake: 'alum', location: 'Main ramp', bait: 'Crankbait', species: 'Largemouth bass' });
// sample and a trashed entry must not count
add('sample-1', { date: '2026-10-04', sample: true, bait: 'Sample lure', species: 'Saugeye', count: 9 });
const TRASH = [{ id: 'trash-1', sample: false, lake: 'hoover', date: '2026-10-06', location: 'Sunbury Road ramp', bait: 'Trash lure', species: 'Saugeye', disposition: 'Released', notes: '' }];
const TACKLE = JSON.stringify({ v: 1, items: [{ id: 'lure-jig', name: 'Jig', type: 'jig', color: 'white', size: '1/4 oz', rod: '', addedAt: '2026-10-01T00:00:00Z' }], gone: {} });

const INIT = ({ list, trash, tackle }) => {
  if (!sessionStorage.getItem('nb-seeded8')) {
    sessionStorage.setItem('nb-seeded8', '1');
    if (list) localStorage.setItem('nightbite-log-v1', JSON.stringify(list));
    if (trash) localStorage.setItem('nightbite-log-trash-v1', JSON.stringify(trash));
  }
};
async function seedTackle(p, text) {
  await p.evaluate(text => new Promise((res, rej) => {
    const q = indexedDB.open('nightbite-log');
    q.onsuccess = () => { const db = q.result, tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put({ text }, 'nightbite-log-tackle-v1'); tx.oncomplete = () => { db.close(); res(); }; tx.onabort = () => rej(tx.error); };
    q.onerror = () => rej(q.error);
  }), text);
}

(async () => {
  const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: na.args() });
  async function open(o) {
    const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', timezoneId: 'America/New_York' });
    await na.block(ctx);
    await ctx.addInitScript(require(path.join(__dirname, 'log-idb-store.cjs')));
    const sent = [];
    await ctx.route(u => /^https?:/.test(u.href) && !u.href.startsWith('http://127.0.0.1'), r => { sent.push(r.request().method() + ' ' + r.request().url()); return r.abort(); });
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(INIT, o || {});
    await p.goto(B + 'log', { waitUntil: 'networkidle' });
    await p.waitForTimeout(900);
    if (o && o.tackle) { await seedTackle(p, o.tackle); await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(900); }
    return { ctx, p, sent };
  }
  const ids = p => p.evaluate(() => [...document.querySelectorAll('#log-list article[data-id]')].map(a => a.getAttribute('data-id')).sort().join(','));
  const allLakes = p => p.click('[data-log-filter="all"]');
  const stat = (p, id) => p.evaluate(id => {
    const s = document.querySelector('#log-stats-body [data-stat="' + id + '"]');
    if (!s) return null;
    return { rows: [...s.querySelectorAll('.log-stat-row')].map(li => ({ key: li.getAttribute('data-key'), label: li.querySelector('.log-stat-label').textContent.trim(), n: li.querySelector('.log-stat-n').textContent.replace(/\s+/g, ' ').trim(), few: !!li.querySelector('.log-stat-few'), bar: li.querySelector('.log-stat-fill').style.width })),
      left: (s.querySelector('.log-stat-left') || {}).textContent || '', text: s.innerText.replace(/\s+/g, ' ') };
  }, id);
  const row = (st, key) => st && st.rows.find(r => r.key === key);

  // ---- tabs and search
  try {
    const { ctx, p } = await open({ list: F, trash: TRASH, tackle: TACKLE });
    const tabs = (await p.locator('#log-tabs [role="tab"]').allTextContents()).map(t => t.trim());
    ok('tabs are Logbook, Trips, Stats, Gear', tabs.join('|') === 'Logbook|Trips|Stats|Gear', tabs);
    await p.click('#log-tab-trips'); await p.focus('#log-tab-trips'); await p.keyboard.press('ArrowRight');
    ok('arrow key from Trips goes to Stats and shows it', (await p.getAttribute('#log-tab-stats', 'aria-selected')) === 'true' && await p.isVisible('#log-stats') && !(await p.isVisible('#my-trips')));
    await p.keyboard.press('ArrowRight');
    ok('arrow key from Stats goes to Gear', (await p.getAttribute('#log-tab-gear', 'aria-selected')) === 'true' && await p.isVisible('#log-gear'));
    for (const w of [320, 360, 390]) {
      await p.setViewportSize({ width: w, height: 800 });
      const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      const small = await p.evaluate(() => [...document.querySelectorAll('#log-tabs [role=tab]')].some(t => t.getBoundingClientRect().height < 44));
      ok('tabs fit at ' + w + ' px with no sideways scroll and 44 px tall', over <= 0 && !small, { over, small });
    }
    await p.setViewportSize({ width: 390, height: 844 });
    await p.click('#log-tab-logbook');
    await allLakes(p);
    await p.evaluate(() => { document.getElementById('log-find-more').open = true; });
    const base = await ids(p);
    ok('All lakes shows every saved fixture entry, not the sample', base.split(',').length === F.filter(e => !e.sample).length && !/sample/.test(base), base);

    await p.fill('#log-find-q', 'walleye'); await p.waitForTimeout(200);
    ok('search text matches species', (await ids(p)) === 'a2', await ids(p));
    await p.fill('#log-find-q', 'fog'); await p.waitForTimeout(200);
    ok('search text matches notes', (await ids(p)) === 'a3', await ids(p));
    await p.fill('#log-find-q', 'oxbow'); await p.waitForTimeout(200);
    ok('search text matches spot', (await ids(p)) === 'a3', await ids(p));
    await p.fill('#log-find-q', 'nightcrawlers'); await p.waitForTimeout(200);
    ok('search text matches bait', (await ids(p)) === 'a3', await ids(p));
    await p.fill('#log-find-q', ''); await p.waitForTimeout(200);

    await p.fill('#log-find-month', '2026-10'); await p.waitForTimeout(250);
    ok('month filter keeps October 2026 only', (await ids(p)) === 'a1,a2,a3,b1,c1', await ids(p));
    await p.selectOption('#log-find-water', 'hoover'); await p.waitForTimeout(250);
    ok('month and water together: Hoover in October 2026', (await ids(p)) === 'a1,a2,a3,b1', await ids(p));
    await p.selectOption('#log-find-fate', 'kept'); await p.waitForTimeout(250);
    ok('kept filter', (await ids(p)) === 'a2', await ids(p));
    await p.selectOption('#log-find-fate', 'released'); await p.waitForTimeout(250);
    ok('released filter leaves out kept and the no fish trip', (await ids(p)) === 'a1,a3', await ids(p));
    await p.selectOption('#log-find-fate', '');
    await p.check('#log-find-cond'); await p.waitForTimeout(250);
    ok('recorded conditions filter leaves out the no fish trip with no readings', (await ids(p)) === 'a1,a2,a3', await ids(p));
    const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('nightbite-log-view-v1') || '{}'));
    ok('new choices remembered in the existing view key', saved.month === '2026-10' && saved.cond === true && saved.water === 'hoover', saved);
    await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(900);
    await allLakes(p).catch(() => {});
    ok('after reload the month and conditions filters still apply', (await ids(p)) === 'a1,a2,a3', await ids(p));
    await p.click('#log-find-clear'); await p.waitForTimeout(250);
    ok('Clear filters clears month, kept or released and conditions too', (await ids(p)) === base && (await p.inputValue('#log-find-month')) === '' && !(await p.isChecked('#log-find-cond')), await ids(p));
    await p.check('#log-find-photos'); await p.waitForTimeout(250);
    ok('photo filter still works', (await ids(p)) === 's1', await ids(p));
    await ctx.close();
  } catch (e) { ok('search: ran without crashing', false, e.message.split('\n')[0]); }

  // ---- stats, all waters
  let ctxAll;
  try {
    const { ctx, p, sent } = await open({ list: F, trash: TRASH, tackle: TACKLE });
    ctxAll = ctx;
    const before = sent.length;
    await p.click('#log-tab-stats'); await p.waitForTimeout(300);
    const sum = (await p.textContent('#log-stats-sum')).replace(/\s+/g, ' ').trim();
    // catches: a1 2 + a2 + a3 + 4 + 2 + n1 + s1 + c1 = 13; trips: A, B, Oct 12 day, Oct 18 day, n1, s1, c1 = 7; no fish 1
    ok('summary counts catches with the count field, fishing trips and no fish trips apart', /^13 catches from 7 fishing trips, 1 with no fish\. 1 kept, 12 released\.$/.test(sum), sum);
    const sp = await stat(p, 'species');
    ok('species: Saugeye 7 catches from 3 trips', row(sp, 'saugeye') && row(sp, 'saugeye').n === '7 catches from 3 trips', sp);
    ok('sample and trashed entries are not counted', !/sample|trash/i.test(await p.locator('#log-stats-body').innerText()));
    const lk = await stat(p, 'lake');
    ok('by water: Hoover and Alum Creek', lk && lk.rows.length === 2 && row(lk, 'hoover').n.startsWith('12 catches'), lk);
    const mo = await stat(p, 'month');
    ok('by month: October across years, all waters', row(mo, '10') && row(mo, '10').n === '11 catches from 4 trips', mo);
    const yr = await stat(p, 'year');
    ok('by year and month: October 2026 and October 2025 apart', row(yr, '2026-10') && row(yr, '2025-10') && row(yr, '2025-10').n === '6 catches from 2 trips', yr);
    await p.screenshot({ path: path.join(OUT, 'stats-all.png'), fullPage: true });

    // ---- Hoover in October
    await p.selectOption('#log-stats-water', 'hoover'); await p.selectOption('#log-stats-month', '10'); await p.waitForTimeout(300);
    const scope = (await p.textContent('#log-stats-scope')).replace(/\s+/g, ' ').trim();
    ok('scope says Hoover in October', /Hoover/.test(scope) && /October/.test(scope), scope);
    const sum2 = (await p.textContent('#log-stats-sum')).replace(/\s+/g, ' ').trim();
    ok('Hoover in October: 10 catches from 4 fishing trips, 1 with no fish', /^10 catches from 4 fishing trips, 1 with no fish\./.test(sum2), sum2);
    ok('water and month sections hidden once filtered', !(await stat(p, 'lake')) && !(await stat(p, 'month')));
    const tm = await stat(p, 'time');
    ok('time of day: evening 3 catches, night 1 catch, and 6 left out with no time', row(tm, 'evening') && row(tm, 'evening').n === '3 catches from 1 trip' && row(tm, 'night') && /^1 catch from 1 trip$/.test(row(tm, 'night').n) && /^6 catches left out: no time of day saved$/.test(tm.left.replace(/\s+/g, ' ')), tm);
    const mn = await stat(p, 'moon');
    ok('moon: waning gibbous 8 catches from 3 trips', row(mn, 'Waning gibbous') && row(mn, 'Waning gibbous').n === '8 catches from 2 trips', mn);
    const wt = await stat(p, 'water temp'.replace(' ', '') && 'watertemp');
    ok('water temp bands, pending or not recorded left out and counted', row(wt, 't2') && row(wt, 't2').n === '7 catches from 2 trips' && row(wt, 't1') && /^2 catches from 1 trip$/.test(row(wt, 't1').n) && /^1 catch left out: water temp pending or not recorded$/.test(wt.left.replace(/\s+/g, ' ')), wt);
    const lv = await stat(p, 'level');
    ok('level vs full pool bands', row(lv, 'l2') && row(lv, 'l2').n === '3 catches from 1 trip' && row(lv, 'l1') && row(lv, 'l0') && /^1 catch left out/.test(lv.left.replace(/\s+/g, ' ')), lv);
    const pr = await stat(p, 'pressure');
    ok('pressure bands, pending left out', row(pr, 'p0') && row(pr, 'p1') && row(pr, 'p2') && /^1 catch left out: pressure pending or not recorded$/.test(pr.left.replace(/\s+/g, ' ')), pr);
    const lu = await stat(p, 'lures');
    ok('top lures: jig and grub 7 catches from 2 trips first', lu && lu.rows[0].key === 'jig and grub' && lu.rows[0].n === '7 catches from 2 trips', lu);
    const tk = await stat(p, 'tackle');
    ok('top tackle box items named from the tackle box', row(tk, 'lure-jig') && /Jig, white, 1\/4 oz/.test(row(tk, 'lure-jig').label) && /^3 catches from 1 trip$/.test(row(tk, 'lure-jig').n), tk);
    const spots = await stat(p, 'spots');
    ok('top spots', spots && spots.rows.some(r => /Sunbury Road ramp/.test(r.label)) && spots.rows.some(r => /Oxbow Road ramp/.test(r.label)), spots);
    const body = (await p.locator('#log-stats').innerText());
    ok('every row under 10 catches says too few to call a pattern', await p.evaluate(() => [...document.querySelectorAll('#log-stats-body .log-stat-row')].every(li => { const n = parseInt(li.querySelector('.log-stat-n').textContent, 10); return (n < 10) === !!li.querySelector('.log-stat-few'); })));
    ok('no cause words', !/because|cause|due to|makes fish|why fish bite more/i.test(body.replace('not why fish bit', '')), body.slice(0, 300));
    ok('units are inches, pounds and °F only', !/°C|\bcm\b|\bkg\b/.test(body));
    ok('no solunar', !/solunar|major period|minor period/i.test(body));
    ok('bars are plain CSS, no chart library or canvas', (await p.locator('#log-stats canvas, #log-stats svg').count()) === 0 && (await p.locator('#log-stats .log-stat-fill').count()) > 0);
    await p.screenshot({ path: path.join(OUT, 'stats-hoover-october.png'), fullPage: true });
    await p.click('#log-stats-gear');
    ok('Gear tab link opens Gear with personal bests and life list', await p.isVisible('#log-gear') && await p.isVisible('#log-bests-h') && await p.isVisible('#log-life-h'));
    ok('stats sent nothing anywhere', sent.length === before, sent.slice(before));
    await ctx.close();
  } catch (e) { ok('stats: ran without crashing', false, e.message.split('\n')[0]); }

  // ---- enough catches to not be too few
  try {
    const big = []; for (let i = 0; i < 12; i++) big.push({ id: 'big-' + i, sample: false, lake: 'hoover', date: '2026-10-' + String(1 + i).padStart(2, '0'), location: 'Sunbury Road ramp', bait: 'Jig', species: 'Saugeye', disposition: 'Released', notes: '' });
    const { ctx, p } = await open({ list: big });
    await p.click('#log-tab-stats'); await p.waitForTimeout(300);
    const sp = await stat(p, 'species');
    ok('12 catches: no too few note', row(sp, 'saugeye') && row(sp, 'saugeye').n === '12 catches from 12 trips' && !row(sp, 'saugeye').few && !(await p.locator('#log-stats-body > .log-stat-few').count()), sp);
    await ctx.close();
  } catch (e) { ok('enough: ran without crashing', false, e.message.split('\n')[0]); }

  // ---- 2,000 entries
  try {
    const many = [];
    for (let i = 0; i < 2000; i++) {
      const m = String(1 + (i % 12)).padStart(2, '0');
      many.push({ id: 'm-' + i, sample: false, lake: i % 3 ? 'hoover' : 'alum', date: (i % 2 ? '2026' : '2025') + '-' + m + '-' + String(1 + (i % 28)).padStart(2, '0'),
        tripId: 'trip-' + Math.floor(i / 3), location: 'Spot ' + (i % 9), bait: 'Lure ' + (i % 7), species: ['Saugeye', 'Walleye', 'Crappie'][i % 3], disposition: i % 4 ? 'Released' : 'Kept (1)', notes: '',
        count: 1 + (i % 2), noFish: i % 11 === 0 || undefined, caughtAt: undefined,
        conditions: C({ waterTemp: i % 5 ? ok1(45 + (i % 40)) : { s: 'pending' }, vsFull: ok1(-2 + (i % 5) * 0.5), pressure: ok1(29.6 + (i % 8) * 0.1), moon: { s: 'ok', name: 'Full', lit: 99 } }) });
    }
    const { ctx, p } = await open({ list: many });
    const t0 = Date.now();
    await p.click('#log-tab-stats'); await p.waitForSelector('#log-stats-body [data-stat]', { timeout: 20000 });
    const dt = Date.now() - t0;
    const ms = await p.getAttribute('#log-stats-body', 'data-ms');
    ok('2,000 entries: Stats draws in under 1.5 s', dt < 1500 && Number(ms) < 1500, { dt, ms });
    const t1 = Date.now();
    await p.selectOption('#log-stats-month', '10'); await p.waitForTimeout(50);
    const dt2 = Date.now() - t1;
    ok('2,000 entries: month filter redraws quickly', dt2 < 1500, dt2);
    console.log('INFO 2,000 entries: open ' + dt + ' ms (render ' + ms + ' ms), filter ' + dt2 + ' ms');
    await ctx.close();
  } catch (e) { ok('many: ran without crashing', false, e.message.split('\n')[0]); }

  // ---- empty
  try {
    const { ctx, p } = await open({});
    await p.click('#log-tab-stats'); await p.waitForTimeout(300);
    ok('empty log: Stats says so plainly', await p.isVisible('#log-stats-empty'));
    await ctx.close();
  } catch (e) { ok('empty: ran without crashing', false, e.message.split('\n')[0]); }

  ok('no page errors', !errs.length, errs);
  await br.close();
  console.log('check-log-stats: ' + passes + ' pass, ' + fails + ' fail');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL crashed :: ' + e.message); process.exit(1); });
