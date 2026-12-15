#!/usr/bin/env node
/* Principal moon phase names against USNO, 2026 and 2027.
 *   node tools/check-moon-phases.cjs
 * USNO times are Universal Time, from
 * https://aa.usno.navy.mil/api/moon/phases/year?year=2026 and ?year=2027.
 * Each phase is named on the America/New_York date that holds its instant.
 * The fixture is tools/fixtures/usno-moon-phases-2026-2027.json.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.resolve(__dirname, '..');
const ctx = { window: {}, Math, Date, Intl };
vm.runInNewContext(fs.readFileSync(path.join(root, 'js/astro.js'), 'utf8'), ctx);
const A = ctx.window.NightBiteAstro;
const phases = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/usno-moon-phases-2026-2027.json'), 'utf8'));
const names = { 'New Moon': 'New', 'First Quarter': 'First quarter', 'Full Moon': 'Full', 'Last Quarter': 'Last quarter' };

function etParts(ms) {
  const p = {};
  new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(ms)).forEach(x => { p[x.type] = x.value; });
  return p;
}
function noonEt(y, m, d) {
  let guess = Date.UTC(y, m - 1, d, 17, 0);
  for (let i = 0; i < 6; i++) {
    const p = etParts(guess);
    const want = Date.UTC(y, m - 1, d, 12, 0);
    const got = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
    guess += want - got;
  }
  return guess;
}

let fails = 0;
for (const p of phases) {
  const [hh, mm] = p.time.split(':').map(Number);
  const usno = Date.UTC(p.year, p.month - 1, p.day, hh, mm);
  const ep = etParts(usno);
  const mt = A.moonTonight(new Date(noonEt(+ep.year, +ep.month, +ep.day)));
  const ok = mt.name === names[p.phase];
  if (!ok) {
    fails++;
    console.log('FAIL ' + p.phase + ' ' + p.year + '-' + p.month + '-' + p.day + ' ' + p.time + ' UT, ET date ' + ep.year + '-' + ep.month + '-' + ep.day + ', named ' + mt.name);
  }
}
console.log((fails ? 'FAIL' : 'PASS') + ' check-moon-phases: ' + (phases.length - fails) + ' of ' + phases.length + ' USNO phases named on the USNO ET date');
process.exit(fails ? 1 : 0);
