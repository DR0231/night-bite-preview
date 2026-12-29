#!/usr/bin/env node
/* Log fish size (Slice 1b step C): optional length, weight and girth on Add a trip; the "Biggest fish" framing is gone;
 * a "How to measure" toggle with ODNR's length method; the card shows the girth; Biggest first still sorts by length,
 * then weight; trips saved with the old length and weight still load, show, back up and come back from a backup.
 *   node tools/check-log-size.cjs <base> [outDir]
 * 390 wide, a fresh browser context per part. Prints PASS/FAIL lines; exit 1 on any FAIL. Analytics blocked.
 */
const fs = require('fs'), path = require('path'), os = require('os');
const PW = require(path.join(__dirname, 'playwright-path.cjs'));
const { chromium } = require(PW);
const na = require(path.join(__dirname, 'no-analytics.cjs'));
const POS = process.argv.slice(2).filter(x => !x.startsWith('--'));
const B = (POS[0] || 'http://127.0.0.1:8642/night-bite-preview/').replace(/\/?$/, '/');
const OUT = POS[1] || fs.mkdtempSync(path.join(os.tmpdir(), 'nb-logsize-'));
fs.mkdirSync(OUT, { recursive: true });
let fails = 0, passes = 0;
function ok(name, cond, info) {
  if (cond) passes++; else fails++;
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (info !== undefined && !cond ? ' :: ' + JSON.stringify(info).slice(0, 500) : ''));
}
const KEY = 'nightbite-log-v1';
const T = (id, o) => Object.assign({ id, sample: false, lake: 'hoover', date: '2026-10-30', location: 'Sunbury Road ramp', bait: 'Cut shad', species: 'Channel catfish', disposition: 'Released', notes: '' }, o || {});
// trips saved before girth existed: length and weight as numbers, as text, and missing
const OLD = [
  T('user-a', { date: '2026-06-01', species: 'Saugeye', length: 19 }),
  T('user-b', { date: '2026-08-14', length: 27.5, weight: 7.2 }),
  T('user-c', { date: '2026-09-02', length: '27.5', weight: '6.1' }),
  T('user-d', { date: '2026-09-20' })
];
const INIT = ({ list }) => {
  if (!sessionStorage.getItem('nb-seeded')) { sessionStorage.setItem('nb-seeded', '1'); if (list) localStorage.setItem('nightbite-log-v1', JSON.stringify(list)); }
  const P = Storage.prototype, set = P.setItem;
  window.__w = [];
  P.setItem = function (k, v) { if (this === window.localStorage && /^nightbite-log/.test(String(k))) window.__w.push(['set', String(k)]); return set.call(this, k, v); };
};

(async () => {
  const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: na.args() });
  const errs = [];
  async function open(o) {
    const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', acceptDownloads: true, timezoneId: 'America/New_York' });
    await na.block(ctx);
    await ctx.addInitScript(require('./log-idb-store.cjs'));   // Slice 2+: trips and trash live in IndexedDB
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(INIT, o || {});
    await p.goto(B + 'log', { waitUntil: 'networkidle' });
    await p.waitForTimeout(300);
    return { ctx, p };
  }
  const getL = p => p.evaluate(async k => ((await window.__nbLogStore.list(k)) || []), KEY);
  const ids = p => p.evaluate(() => [...document.querySelectorAll('#log-list article[data-id]')].map(a => a.getAttribute('data-id').replace('user-', '')).join(''));
  const size = (p, id) => p.evaluate(id => (document.querySelector('#log-list article[data-id="' + id + '"] .trip-size') || {}).textContent || '', id);
  async function fillForm(p, o) {
    await p.evaluate(() => { document.getElementById('trip-form').closest('details').open = true; });
    await p.fill('#date', o.date || '2026-12-10');
    await p.selectOption('#location', { index: 1 });
    await p.fill('#bait', 'Cut shad');
    await p.selectOption('#species', 'Channel catfish');
    await p.selectOption('#disposition', 'Released');
    if (o.length) await p.fill('#length', o.length);
    if (o.weight) await p.fill('#weight', o.weight);
    if (o.girth) await p.fill('#girth', o.girth);
  }
  const save = async p => { await p.click('#trip-form button[type=submit]'); await p.waitForTimeout(750); };   // IndexedDB writes finish asynchronously

  try {
    // form
    {
      const { ctx, p } = await open({ list: OLD });
      await p.evaluate(() => { document.getElementById('trip-form').closest('details').open = true; });
      const f = await p.evaluate(() => {
        const g = document.getElementById('size-label').closest('[role=group]');
        const inp = id => { const e = document.getElementById(id); return e && { type: e.type, req: e.required, min: e.min, max: e.max, step: e.step, label: (document.querySelector('label[for=' + id + ']') || {}).textContent }; };
        const d = g.querySelector('details.log-measure');
        return { label: document.getElementById('size-label').textContent, biggest: /biggest/i.test(document.getElementById('trip-form').textContent),
          length: inp('length'), weight: inp('weight'), girth: inp('girth'), inGroup: ['length', 'weight', 'girth'].every(id => g.contains(document.getElementById(id))),
          toggle: d && d.querySelector('summary').textContent, open: d && d.open, text: d && d.textContent.replace(/\s+/g, ' ').trim(),
          href: d && d.querySelector('a') && d.querySelector('a').href, sortBig: !!document.querySelector('#log-find-sort option[value=big]'),
          sortBigText: (document.querySelector('#log-find-sort option[value=big]') || {}).textContent, wide: document.documentElement.scrollWidth };
      });
      ok('the size group is labelled "Fish size, if you measured it"; no "biggest" wording in the form', f.label === 'Fish size, if you measured it' && !f.biggest, f);
      ok('length, weight and girth are in the size group, all number boxes, none required', f.inGroup && ['length', 'weight', 'girth'].every(k => f[k] && f[k].type === 'number' && !f[k].req), f);
      ok('girth is in inches, like length', f.girth && f.girth.label === 'Girth, inches' && f.girth.min === f.length.min && f.girth.max === f.length.max && f.girth.step === f.length.step, f.girth);
      ok('How to measure is a closed toggle under the boxes', f.toggle === 'How to measure' && f.open === false, f);
      ok('the note gives ODNR\'s total length method and says ODNR gives no girth method', /measure total length the way ODNR does/.test(f.text) && /mouth closed/.test(f.text) && /ODNR does not give a way to measure girth/.test(f.text), f.text);
      ok('the note links ODNR\'s How To Measure a Fish page', f.href === 'https://ohiodnr.gov/discover-and-learn/education-training/wild-ohio-harvest-community/getting-started-fishing', f.href);
      ok('the note has no em dash or spaced dash', !/\u2014| - | \u2013 /.test(f.text), f.text);
      ok('Biggest first is still a sort option', f.sortBig && f.sortBigText === 'Biggest first', f);
      ok('nothing is wider than the phone (390 px)', f.wide <= 390, f.wide);
      await p.click('details.log-measure summary');
      await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
      ok('tapping How to measure opens it', await p.evaluate(() => document.querySelector('details.log-measure').open && document.querySelector('details.log-measure a').offsetHeight > 0));

      // saving
      await fillForm(p, { length: '22.25', weight: '4.1', girth: '13.5' }); await save(p);
      let l = await getL(p), t = l[l.length - 1];
      ok('Add a trip saves length, weight and girth as numbers', t.length === 22.25 && t.weight === 4.1 && t.girth === 13.5, t);
      const nid = t.id;
      ok('the card shows 22.25 in · 4.1 lb · 13.5 in girth', (await size(p, nid)) === '22.25 in · 4.1 lb · 13.5 in girth', await size(p, nid));
      await fillForm(p, { girth: '12' }); await save(p);
      l = await getL(p); t = l[l.length - 1];
      ok('girth alone is saved, with no length or weight', t.girth === 12 && !('length' in t) && !('weight' in t), t);
      ok('the card shows the girth alone', (await size(p, t.id)) === '12 in girth', await size(p, t.id));
      await fillForm(p, {}); await save(p);
      l = await getL(p); t = l[l.length - 1];
      ok('all left empty, no size is saved', !('length' in t) && !('weight' in t) && !('girth' in t), t);
      await fillForm(p, { girth: '-3' }); await save(p);
      l = await getL(p); t = l[l.length - 1];
      ok('a girth that is not above 0 is not saved', !('girth' in t), t);
      await ctx.close();
    }
    // old trips, sort, backup and import
    {
      const { ctx, p } = await open({ list: OLD });
      ok('loading old trips writes nothing', (await p.evaluate(() => window.__w.filter(x => x[1] !== 'nightbite-log-store-moved').length)) === 0);
      ok('old trip with length and weight shows 27.5 in · 7.2 lb, as before', (await size(p, 'user-b')) === '27.5 in · 7.2 lb', await size(p, 'user-b'));
      ok('old trip with length only shows 19 in', (await size(p, 'user-a')) === '19 in', await size(p, 'user-a'));
      ok('old trip with no size shows none', (await size(p, 'user-d')) === '', await size(p, 'user-d'));
      await p.selectOption('#log-find-sort', 'big');
      ok('Biggest first on old trips: by length, then weight; no size last', (await ids(p)) === 'bcad', await ids(p));
      // Biggest first ignores girth: it sorts by length, then weight, then newest date. A girth only trip counts as no size,
      // so it sorts with the trips with no size, by date (the girth only trip is dated 2026-12-11, d is 2026-09-20)
      await fillForm(p, { date: '2026-12-11', girth: '30' }); await save(p);
      await fillForm(p, { date: '2026-12-12', length: '30', girth: '10' }); await save(p);
      const l = await getL(p);
      const gOnly = l.find(e => e.girth === 30 && !e.length).id.replace('user-', ''), big = l.find(e => e.length === 30).id.replace('user-', '');
      await p.selectOption('#log-find-sort', 'new'); await p.selectOption('#log-find-sort', 'big');
      const order = await ids(p);
      ok('Biggest first with girth: by length, then weight; a girth only trip sorts with the no size trips, by date', order === big + 'bca' + gOnly + 'd', { order, big, gOnly });

      await p.click('#log-backup summary');
      await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
      const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }), p.click('#log-export-json')]);
      const file = path.join(OUT, dl.suggestedFilename()); await dl.saveAs(file);
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      const ob = data.entries.find(e => e.id === 'user-b'), oc = data.entries.find(e => e.id === 'user-c');
      ok('the backup carries the old length and weight unchanged, and the new girth', ob && ob.length === 27.5 && ob.weight === 7.2 && !('girth' in ob) && oc && oc.length === '27.5' && data.entries.some(e => e.girth === 13.5 || e.girth === 30), { ob, oc });
      const n0 = data.entries.length;
      await p.click('#clear-user-entries');
      await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
      await p.click('#log-ask-clear button:has-text("Move them to the trash")');
      await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
      await p.setInputFiles('#log-import', file);
      await p.click('#log-io-actions button:has-text("Add")', { timeout: 5000 });
      await p.waitForTimeout(450);   // IndexedDB writes finish asynchronously
      await p.waitForFunction(() => !document.getElementById('log-io-status').hidden && /Added|No new/.test(document.getElementById('log-io-status').textContent), null, { timeout: 5000 });
      const back = await getL(p);
      const bb = back.find(e => e.id === 'user-b');
      ok('opening the backup brings every trip back, old sizes unchanged', back.length === n0 && bb && bb.length === 27.5 && bb.weight === 7.2, { n: back.length, n0, bb });
      ok('the girth comes back from the backup', back.some(e => e.girth === 10 && e.length === 30) && back.some(e => e.girth === 30 && !e.length), back.map(e => [e.id, e.length, e.weight, e.girth]));
      ok('old trips show their size after the import', (await size(p, 'user-b')) === '27.5 in · 7.2 lb', await size(p, 'user-b'));
      await ctx.close();
    }
  } catch (e) { ok('test ran without an error', false, String(e && e.stack || e)); }
  ok('no page errors', !errs.length, errs);
  await br.close();
  console.log(passes + ' pass, ' + fails + ' fail');
  process.exit(fails ? 1 : 0);
})();
