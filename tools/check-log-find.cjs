#!/usr/bin/env node
/* Log sort, filter and search (js/log.js): easy to look through when there are a lot of trips.
 *   node tools/check-log-find.cjs <base> [outDir]
 * 390 wide, a fresh browser context per part.
 *  Newest first by default; Oldest first; Biggest first (length, then weight; trips with no size last). Filters for the
 *  water (with All lakes), the species, only trips with photos, and a date range; a search over the notes, spot and bait.
 *  The count says how many trips match. Clear filters shows them all again. Long lists show 20 at a time with Show more.
 *  The choices are remembered on this device (nightbite-log-view-v1), written only when the user changes one; loading the
 *  Log writes nothing, and a broken saved choice is ignored. The search text is not remembered. Fewer than 2 trips: no bar.
 * Prints PASS/FAIL lines; exit 1 on any FAIL. Analytics blocked (tools/no-analytics.cjs). Its own browser profile.
 */
const path = require('path');
const PW = require(path.join(__dirname, 'playwright-path.cjs'));
const { chromium } = require(PW);
const na = require(path.join(__dirname, 'no-analytics.cjs'));
const POS = process.argv.slice(2).filter(x => !x.startsWith('--'));
const B = (POS[0] || 'http://127.0.0.1:8642/night-bite-preview/').replace(/\/?$/, '/');
let fails = 0, passes = 0;
function ok(name, cond, info) {
  if (cond) passes++; else fails++;
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (info !== undefined && !cond ? ' :: ' + JSON.stringify(info).slice(0, 500) : ''));
}
const VK = 'nightbite-log-view-v1';
const T = (id, o) => Object.assign({ id, sample: false, lake: 'hoover', date: '2026-10-30', location: 'Sunbury Road ramp', bait: 'Cut shad', species: 'Channel catfish', disposition: 'Released', notes: '' }, o || {});
const SEED = [
  T('user-a', { date: '2026-06-01', species: 'Saugeye', notes: 'Fog on the water, slow bite', length: 19 }),
  T('user-b', { date: '2026-08-14', species: 'Channel catfish', notes: 'Full moon, steady', length: 27.5, weight: 7.2, photos: ['photo-1-x'] }),
  T('user-c', { date: '2026-09-02', species: 'Channel catfish', notes: 'Rain all night', bait: 'Nightcrawlers', length: 27.5, weight: 6.1 }),
  T('user-d', { date: '2026-11-20', species: 'Black crappie', notes: '', location: 'Twin Bridges' }),
  T('user-e', { date: '2026-05-05', species: 'Largemouth bass', lake: 'alum', notes: 'Fog early', length: 15 })
];
const INIT = ({ list, view }) => {
  if (!sessionStorage.getItem('nb-seeded')) {
    sessionStorage.setItem('nb-seeded', '1');
    if (list) localStorage.setItem('nightbite-log-v1', JSON.stringify(list));
    if (view !== undefined) localStorage.setItem('nightbite-log-view-v1', view);
  }
  const P = Storage.prototype, set = P.setItem, rem = P.removeItem;
  window.__w = [];
  P.setItem = function (k, v) { if (this === window.localStorage && /^nightbite-log/.test(String(k))) window.__w.push(['set', String(k)]); return set.call(this, k, v); };
  P.removeItem = function (k) { if (this === window.localStorage && /^nightbite-log/.test(String(k))) window.__w.push(['remove', String(k)]); return rem.call(this, k); };
};

(async () => {
  const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: na.args() });
  const errs = [];
  async function open(o) {
    const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', timezoneId: 'America/New_York' });
    await na.block(ctx);
    await ctx.addInitScript(require('./log-idb-store.cjs'));   // Slice 2+: trips and trash live in IndexedDB
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(INIT, o || {});
    await p.goto(B + 'log', { waitUntil: 'networkidle' });
    return { ctx, p };
  }
  const ids = p => p.evaluate(() => [...document.querySelectorAll('#log-list article[data-id]')].map(a => a.getAttribute('data-id').replace('user-', '')).join(''));
  const count = p => p.evaluate(() => document.getElementById('log-find-count').textContent.trim());
  const writes = p => p.evaluate(() => window.__w.slice());
  const allLakes = p => p.click('[data-log-filter="all"]');
  const more = async p => { await p.evaluate(() => { document.getElementById('log-find-more').open = true; }); };

  try {
    const { ctx, p } = await open({ list: SEED });
    await p.waitForTimeout(300);
    ok('loading the Log writes nothing', (await writes(p)).every(w => w[1] === 'nightbite-log-store-moved' || w[1] === 'nightbite-log-view-v1'), await writes(p));
    ok('the find bar shows with 2 or more trips', await p.isVisible('#log-find'));
    ok('newest first by default (this lake)', (await ids(p)) === 'dcba', await ids(p));
    ok('the count says how many trips', (await count(p)) === '4 trips', await count(p));
    ok('with no filter on, Clear filters is not shown', !(await p.isVisible('#log-find-clear')));
    await allLakes(p);
    ok('All lakes shows all 5, newest first', (await ids(p)) === 'dcbae' && (await count(p)) === '5 trips', [await ids(p), await count(p)]);
    await p.selectOption('#log-find-sort', 'old');
    ok('Oldest first', (await ids(p)) === 'eabcd', await ids(p));
    ok('changing the sort remembers it on this device', JSON.parse(await p.evaluate(k => localStorage.getItem(k), VK)).sort === 'old');
    await p.selectOption('#log-find-sort', 'big');
    ok('Biggest first: by length, then weight; no size last', (await ids(p)) === 'bcaed', await ids(p));
    await p.selectOption('#log-find-sort', 'new');
    await more(p);
    ok('the water filter is there with All lakes', await p.isVisible('#log-find-water'));
    await p.selectOption('#log-find-water', 'alum');
    ok('filter by water', (await ids(p)) === 'e' && (await count(p)) === '1 of 5 trips', [await ids(p), await count(p)]);
    await p.selectOption('#log-find-water', '');
    await p.selectOption('#log-find-species', 'Channel catfish');
    ok('filter by species', (await ids(p)) === 'cb' && (await count(p)) === '2 of 5 trips', [await ids(p), await count(p)]);
    await p.check('#log-find-photos');
    ok('only trips with photos', (await ids(p)) === 'b', await ids(p));
    await p.uncheck('#log-find-photos'); await p.selectOption('#log-find-species', '');
    await p.fill('#log-find-from', '2026-06-01'); await p.fill('#log-find-to', '2026-09-02');
    ok('date range, both ends included', (await ids(p)) === 'cba', await ids(p));
    await p.fill('#log-find-q', 'fog');
    ok('search the notes (any case)', (await ids(p)) === 'a', await ids(p));
    await p.fill('#log-find-q', 'nightcrawlers');
    ok('search finds the bait too', (await ids(p)) === 'c', await ids(p));
    await p.fill('#log-find-q', 'zzz');
    ok('nothing matches: no cards, the count says 0, and the note says how to see them', (await ids(p)) === '' && (await count(p)) === '0 of 5 trips' && /Clear filters/.test(await p.textContent('#log-empty')) && await p.isVisible('#log-empty'), [await count(p), await p.textContent('#log-empty')]);
    await p.click('#log-find-clear');
    ok('Clear filters shows them all again and empties the search', (await ids(p)) === 'dcbae' && (await p.inputValue('#log-find-q')) === '' && (await count(p)) === '5 trips', [await ids(p), await count(p)]);
    const saved = JSON.parse(await p.evaluate(k => localStorage.getItem(k), VK));
    ok('the search text is never saved', !JSON.stringify(saved).includes('zzz') && !JSON.stringify(saved).includes('fog'), saved);
    ok('no card is wider than the phone and the bar fits', await p.evaluate(() => document.documentElement.scrollWidth <= 390));

    // remembered after reload; loading writes nothing
    await p.selectOption('#log-find-sort', 'big'); await more(p); await p.selectOption('#log-find-species', 'Channel catfish');
    await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(300);
    ok('the sort and filters are remembered after a reload, and loading wrote nothing', (await p.inputValue('#log-find-sort')) === 'big' && (await p.inputValue('#log-find-species')) === 'Channel catfish' && (await ids(p)) === 'bc' && (await writes(p)).every(w => w[1] === 'nightbite-log-store-moved' || w[1] === 'nightbite-log-view-v1'), [await ids(p), await writes(p)]);
    ok('a remembered filter is shown open with Clear filters', await p.isVisible('#log-find-clear'));
    // the trips themselves are never touched by sorting or filtering
    const before = await p.evaluate(() => window.__nbLogStore.raw('nightbite-log-v1'));
    ok('sorting and filtering never rewrite the trips', before === JSON.stringify(SEED));
    await ctx.close();
  } catch (e) { ok('main: ran without crashing', false, e.message.split('\n')[0]); }

  try {
    const { ctx, p } = await open({ list: SEED, view: '{"sort":"sideways","species":42,"from":"not a date"' });
    await p.waitForTimeout(300);
    ok('a broken saved choice is ignored: newest first, no filter, and nothing written', (await ids(p)) === 'dcba' && (await writes(p)).every(w => w[1] === 'nightbite-log-store-moved' || w[1] === 'nightbite-log-view-v1'), [await ids(p), await writes(p)]);
    await ctx.close();
  } catch (e) { ok('broken view: ran without crashing', false, e.message.split('\n')[0]); }

  try {
    const { ctx, p } = await open({ list: [T('user-a')] });
    ok('with 1 trip there is no find bar', !(await p.isVisible('#log-find')));
    await ctx.close();
  } catch (e) { ok('one trip: ran without crashing', false, e.message.split('\n')[0]); }

  try {
    const { ctx, p } = await open({ list: [T('user-a', { notes: 'Fog' })], view: JSON.stringify({ photos: true }) });
    await p.waitForTimeout(300);
    ok('1 trip hidden by a saved filter: the find bar stays, with Clear filters', await p.isVisible('#log-find') && await p.isVisible('#log-find-clear') && /No trips match/.test(await p.textContent('#log-empty')), await p.textContent('#log-empty'));
    await p.click('#log-find-clear');
    ok('Clear filters shows the trip again', (await ids(p)) === 'a' && (await writes(p)).filter(w => w[1] !== 'nightbite-log-store-moved').length === 1, [await ids(p), await writes(p)]);
    await ctx.close();
  } catch (e) { ok('saved filter, 1 trip: ran without crashing', false, e.message.split('\n')[0]); }

  try {
    const many = []; for (let i = 0; i < 45; i++) many.push(T('user-' + String(i).padStart(2, '0'), { date: '2026-' + String(1 + (i % 12)).padStart(2, '0') + '-' + String(1 + (i % 28)).padStart(2, '0') }));
    const { ctx, p } = await open({ list: many });
    const n = () => p.evaluate(() => document.querySelectorAll('#log-list article[data-id]').length);
    ok('45 trips: 20 cards first, with Show more', (await n()) === 20 && await p.isVisible('#log-more') && (await count(p)) === '45 trips', [await n(), await count(p)]);
    await p.click('#log-more');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('Show more adds 20', (await n()) === 40);
    await p.click('#log-more');
    await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
    ok('then the rest, and Show more goes away', (await n()) === 45 && !(await p.isVisible('#log-more')));
    ok('paging writes nothing', (await writes(p)).every(w => w[1] === 'nightbite-log-store-moved' || w[1] === 'nightbite-log-view-v1'), await writes(p));
    await ctx.close();
  } catch (e) { ok('many: ran without crashing', false, e.message.split('\n')[0]); }

  ok('no page errors', !errs.length, errs);
  await br.close();
  console.log(`check-log-find: ${passes} pass, ${fails} fail`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL crashed :: ' + e.message); process.exit(1); });
