#!/usr/bin/env node
/* Log species picker on Add a trip (Slice 1b): this water's fish first, then the other Ohio species the site knows,
 * Other last; typing in the search filters the list; keyboard and labels; old saved species values still show.
 *   node tools/check-log-species.cjs <base> [outDir]
 * 390 wide, a fresh browser context per part. Prints PASS/FAIL lines; exit 1 on any FAIL. Analytics blocked.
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
const KEY = 'nightbite-log-v1';
const T = (id, o) => Object.assign({ id, sample: false, lake: 'hoover', date: '2026-10-30', location: 'Sunbury Road ramp', bait: 'Cut shad', species: 'Channel catfish', disposition: 'Released', notes: '' }, o || {});
const openForm = p => p.evaluate(() => { document.getElementById('trip-form').closest('details').open = true; });
const visOpts = p => p.$$eval('.species-pick-panel .species-opt', bs => bs.filter(b => !b.hidden && !b.parentNode.hidden).map(b => b.textContent));
const texts = (p, sel) => p.$$eval(sel, bs => bs.map(b => b.textContent));

(async () => {
  const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: na.args() });
  async function open(lake, list) {
    const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    await na.block(ctx);
    await ctx.addInitScript(require('./log-idb-store.cjs'));   // Slice 2+: trips and trash live in IndexedDB
    if (list) await ctx.addInitScript(([k, v]) => { try { if (!localStorage.getItem('nb-seeded')) { localStorage.setItem(k, v); localStorage.setItem('nb-seeded', '1'); } } catch (e) {} }, [KEY, JSON.stringify(list)]);
    const p = await ctx.newPage();
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(B + 'log.html?lake=' + lake, { waitUntil: 'load' });
    await p.waitForSelector('#species-pick', { state: 'attached' });
    await openForm(p);
    return { ctx, p, errs };
  }
  const lakes = await (async () => {
    const ctx = await br.newContext(); const p = await ctx.newPage();
    await p.goto(B + 'log.html', { waitUntil: 'load' });
    const r = await p.evaluate(() => { const N = window.NightBiteLakes; return { names: N.speciesNames, all: Object.fromEntries(Object.keys(N.all).map(k => [k, N.all[k].species])) }; });
    await ctx.close(); return r;
  })();
  const NAMES = lakes.names;
  const ohio = [...new Set(Object.values(NAMES).concat(['Trout']))].sort((a, b) => a.localeCompare(b, 'en'));

  for (const lake of ['hoover', 'alum', 'punderson']) {
    const { ctx, p, errs } = await open(lake);
    const want = (lakes.all[lake] || []).map(k => NAMES[k]);
    const first = await texts(p, '#species-lake-list .species-opt');
    const rest = await texts(p, '#species-all-list .species-opt');
    const other = await texts(p, '#species-other-list .species-opt');
    const dom = await p.$$eval('.species-pick-panel .species-opt', bs => bs.map(b => b.textContent));
    ok(lake + ': this water\'s species come first, in the water\'s own order', first.join('|') === want.join('|'), { first, want });
    const wantRest = ohio.filter(n => !want.includes(n));
    ok(lake + ': below them, the other Ohio species the site knows, A to Z', rest.join('|') === wantRest.join('|'), { rest, wantRest });
    ok(lake + ': Other is last, and alone at the end', other.join() === 'Other' && dom[dom.length - 1] === 'Other', { other, last: dom[dom.length - 1] });
    const sel = await p.$$eval('#species option', os => os.map(o => o.textContent).slice(1));
    ok(lake + ': the form field holds the same order', sel.join('|') === want.concat(wantRest, ['Other']).join('|'), sel);
    const offered = first.concat(rest);
    ok(lake + ': every Ohio species is offered once', new Set(offered).size === ohio.length && ohio.every(n => offered.includes(n)), { ohio, offered });
    ok(lake + ': no page errors', !errs.length, errs);
    await ctx.close();
  }

  {
    const { ctx, p, errs } = await open('hoover');
    ok('picker button is labelled by the Species label and its value', (await p.getAttribute('#species-pick-btn', 'aria-labelledby')) === 'species-label species-pick-val' && (await p.textContent('#species-pick-val')) === 'Choose…');
    ok('search box has a label', await p.evaluate(() => !!document.querySelector('label[for="species-search"]')));
    ok('panel starts closed', !(await p.isVisible('#species-pick-panel')) && (await p.getAttribute('#species-pick-btn', 'aria-expanded')) === 'false');
    await p.click('#species-pick-btn');
    ok('tap opens the panel', await p.isVisible('#species-pick-panel') && (await p.getAttribute('#species-pick-btn', 'aria-expanded')) === 'true');
    const small = await p.$$eval('.species-pick-panel .species-opt, #species-pick-btn, #species-search', bs => bs.filter(b => b.getBoundingClientRect().height < 44).map(b => b.textContent || b.id));
    ok('buttons and the search box are at least 44px tall', small.length === 0, small);
    await p.fill('#species-search', 'MUSK');
    let v = await visOpts(p);
    ok('typing MUSK leaves Muskellunge, then Other', v.join('|') === 'Muskellunge|Other', v);
    await p.fill('#species-search', 'sun');
    v = await visOpts(p);
    ok('typing sun finds Bluegill / sunfish in this water\'s list', v.join('|') === 'Bluegill / sunfish|Other', v);
    await p.fill('#species-search', 'bass');
    v = await visOpts(p);
    ok('typing bass finds every bass, Other last', v.length > 3 && v.every(n => /bass/i.test(n) || n === 'Other') && v[v.length - 1] === 'Other', v);
    await p.fill('#species-search', 'zzz');
    v = await visOpts(p);
    ok('no match: a note says so and Other is still there', v.join() === 'Other' && await p.isVisible('#species-none'), v);
    await p.fill('#species-search', '  yellow  ');
    v = await visOpts(p);
    ok('spaces around the search do not matter', v.join('|') === 'Yellow perch|Other', v);
    await p.press('#species-search', 'Enter');
    ok('Enter in the search picks the only match', (await p.inputValue('#species')) === 'Yellow perch' && (await p.textContent('#species-pick-val')) === 'Yellow perch' && !(await p.isVisible('#species-pick-panel')));
    await p.click('#species-pick-btn');
    ok('reopening marks the chosen one', (await p.getAttribute('[data-species="Yellow perch"]', 'aria-pressed')) === 'true');
    await p.fill('#species-search', '');
    await p.focus('#species-search'); await p.keyboard.press('ArrowDown');
    const f1 = await p.evaluate(() => document.activeElement.getAttribute('data-species'));
    await p.keyboard.press('ArrowDown');
    const f2 = await p.evaluate(() => document.activeElement.getAttribute('data-species'));
    ok('ArrowDown from the search moves through the list', !!f1 && !!f2 && f1 !== f2, { f1, f2 });
    await p.keyboard.press('Enter');
    ok('Enter on an option picks it', (await p.inputValue('#species')) === f2 && !(await p.isVisible('#species-pick-panel')) && (await p.evaluate(() => document.activeElement.id)) === 'species-pick-btn', f2);
    await p.focus('#species-pick-btn'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('Escape');
    ok('Escape closes and puts focus back on the button', !(await p.isVisible('#species-pick-panel')) && (await p.evaluate(() => document.activeElement.id)) === 'species-pick-btn');
    await p.fill('#date', '2026-12-10'); await p.selectOption('#location', { index: 1 }); await p.fill('#bait', 'Jig'); await p.selectOption('#disposition', 'Released');
    await p.click('#species-pick-btn'); await p.click('#species-all-list [data-species="Trout"]');
    await p.click('#trip-form button[type=submit]'); await p.waitForTimeout(400);
    const saved = (await p.evaluate(k => window.__nbLogStore.list(k), KEY) || []);
    ok('a trip saved with Trout keeps Trout', saved.some(e => e.species === 'Trout'), saved.map(e => e.species));
    ok('after saving, the picker is back to Choose…', (await p.textContent('#species-pick-val')) === 'Choose…' && (await p.inputValue('#species')) === '');
    await openForm(p);
    await p.fill('#date', '2026-12-10'); await p.selectOption('#location', { index: 1 }); await p.fill('#bait', 'Jig'); await p.selectOption('#disposition', 'Released');
    await p.click('#trip-form button[type=submit]'); await p.waitForTimeout(300);
    ok('saving with no species is stopped and focus goes to the picker button', (await p.evaluate(() => document.activeElement.id)) === 'species-pick-btn' && (await p.evaluate(k => window.__nbLogStore.list(k), KEY) || []).length === saved.length);
    ok('no sideways scroll with the picker open at 390', await p.evaluate(() => { document.getElementById('species-pick-btn').click(); return document.documentElement.scrollWidth <= window.innerWidth; }));
    ok('no page errors', !errs.length, errs);
    await ctx.close();
  }

  {
    const old = [T('user-1', { species: 'Gar' }), T('user-2', { species: 'Bluegill', date: '2026-10-29' }), T('user-3', { species: 'Bowfin', date: '2026-10-28' }), T('user-4', { species: 'Catfish', date: '2026-10-27' })];
    const { ctx, p, errs } = await open('hoover', old);
    const cards = await p.$$eval('#log-list h3', hs => hs.map(h => h.textContent));
    ok('old trips with older species names still show those names', ['Gar', 'Bluegill', 'Bowfin', 'Catfish'].every(n => cards.includes(n)), cards);
    const kept = (await p.evaluate(k => window.__nbLogStore.list(k), KEY) || []);
    ok('loading does not rewrite old species values', ['Gar', 'Bluegill', 'Bowfin', 'Catfish'].every(n => kept.some(e => e.species === n)), kept.map(e => e.species));
    const fo = await p.$$eval('#log-find-species option', os => os.map(o => o.textContent));
    ok('the trip filter still lists the older species names', ['Gar', 'Bowfin'].every(n => fo.includes(n)), fo);
    ok('no page errors', !errs.length, errs);
    await ctx.close();
  }

  {
    const ctx = await br.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
    const p = await ctx.newPage();
    await p.goto(B + 'log.html', { waitUntil: 'load' });
    ok('without JavaScript the plain species select stays', await p.evaluate(() => { const s = document.getElementById('species'); return getComputedStyle(s).display !== 'none' && getComputedStyle(s).opacity !== '0' && s.options.length > 5; }));
    await ctx.close();
  }


  // Slice 1b polish: the message when saving with no species, Escape on the picker button, the no match note, Other in other languages
  {
    const { ctx, p, errs } = await open('hoover');
    ok('the picker button does not claim a menu popup', !(await p.evaluate(() => document.getElementById('species-pick-btn').hasAttribute('aria-haspopup'))));
    ok('the no match note is a polite live region that stays in the page', await p.evaluate(() => { const n = document.getElementById('species-none'); return n.getAttribute('aria-live') === 'polite' && !n.hidden && n.textContent === ''; }));
    ok('no message before saving', (await p.textContent('#species-err')) === '');
    await p.fill('#date', '2026-12-10'); await p.selectOption('#location', { index: 1 }); await p.fill('#bait', 'Jig'); await p.selectOption('#disposition', 'Released');
    await p.click('#trip-form button[type=submit]'); await p.waitForTimeout(300);
    const e1 = await p.evaluate(async () => { const e = document.getElementById('species-err'); return { t: e.textContent, vis: e.offsetHeight > 0, role: e.getAttribute('role'), desc: document.getElementById('species-pick-btn').getAttribute('aria-describedby'), n: ((await window.__nbLogStore.list('nightbite-log-v1')) || []).length }; });
    ok('saving with no species shows "Choose a species" under the picker, as an alert tied to the button', e1.t === 'Choose a species' && e1.vis && e1.role === 'alert' && e1.desc === 'species-err' && e1.n === 0, e1);
    await p.focus('#species-pick-btn'); await p.keyboard.press('ArrowDown');
    const opened = await p.evaluate(() => !document.getElementById('species-pick-panel').hidden);
    await p.focus('#species-pick-btn'); await p.keyboard.press('Escape');
    ok('Escape on the picker button closes the open panel', opened && await p.evaluate(() => document.getElementById('species-pick-panel').hidden));
    await p.click('#species-pick-btn'); await p.fill('#species-search', 'zzzz');
    ok('no match: the note text appears in the live region', (await p.textContent('#species-none')) === 'No species match that search.');
    await p.fill('#species-search', '');
    ok('the note clears when there is a match again', (await p.textContent('#species-none')) === '');
    ok('Other has no English language or direction tag', await p.evaluate(() => { const b = document.querySelector('#species-other-list .species-opt'); return !b.hasAttribute('lang') && !b.hasAttribute('dir'); }));
    await p.click('#species-other-list .species-opt'); await p.waitForTimeout(200);
    const e2 = await p.evaluate(() => ({ t: document.getElementById('species-err').textContent, desc: document.getElementById('species-pick-btn').getAttribute('aria-describedby'), v: document.getElementById('species').value }));
    ok('picking a species clears the message', e2.v === 'Other' && e2.t === '' && e2.desc === null, e2);
    ok('no page errors', !errs.length, errs);
    await ctx.close();
  }

  {
    const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await na.block(ctx);
    await ctx.addInitScript(require('./log-idb-store.cjs'));   // Slice 2+: trips and trash live in IndexedDB
    await ctx.addInitScript(() => { try { localStorage.setItem('nb-lang', 'ar'); localStorage.setItem('nightbite-log-v1', JSON.stringify([{ id: 'user-g1', sample: false, lake: 'hoover', date: '2026-12-01', location: 'Sunbury Road ramp', bait: 'Cut shad', species: 'Saugeye', disposition: 'Released', notes: '', girth: 13.5 }])); } catch (e) {} });
    const p = await ctx.newPage();
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(B + 'log.html?lake=hoover', { waitUntil: 'networkidle' }); await p.waitForTimeout(800);
    await openForm(p);
    ok('ar: the card girth is translated', /محيط/.test(await p.textContent('.trip-girth')), await p.textContent('.trip-girth'));
    await p.click('#species-pick-btn');
    const o = await p.evaluate(() => { const b = document.querySelector('#species-other-list .species-opt'); return { t: b.textContent, lang: b.getAttribute('lang'), dir: b.getAttribute('dir'), rtl: document.documentElement.dir }; });
    ok('ar: Other is translated and reads right to left (no lang=en, no dir=ltr)', o.rtl === 'rtl' && o.t !== 'Other' && o.lang !== 'en' && o.dir !== 'ltr', o);
    await p.keyboard.press('Escape');
    await p.fill('#date', '2026-12-10'); await p.selectOption('#location', { index: 1 }); await p.fill('#bait', 'Jig'); await p.selectOption('#disposition', { index: 1 });
    await p.click('#trip-form button[type=submit]'); await p.waitForTimeout(300);
    const ea = await p.textContent('#species-err');
    ok('ar: the no species message is translated', ea && ea !== 'Choose a species' && /[\u0600-\u06ff]/.test(ea), ea);
    ok('no page errors', !errs.length, errs);
    await ctx.close();
  }

  await br.close();
  console.log('check-log-species: ' + passes + ' pass, ' + fails + ' fail');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL crashed :: ' + e.message); process.exit(1); });
