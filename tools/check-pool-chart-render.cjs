// Fail when a lake pool-card chart has no per-lake sizing rule, or renders at a
// different aspect ratio than its image, or makes the page scroll sideways.
// Usage: node tools/check-pool-chart-render.cjs
// Starts tools/serve.py on a free port. Checks every registry lake at 320, 390 and 1280.
const { chromium } = require(require('./playwright-path.cjs'));
const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const R = require('./registry.cjs');
const WIDTHS = [320, 390, 1280];
const TOL = 0.02;

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
    s.on('error', reject);
  });
}

function sizedLakes(css) {
  const found = new Set();
  const re = /\.pool-chart img\[data-for="([^"]+)"\]\s*\{/g;
  let m;
  while ((m = re.exec(css))) found.add(m[1]);
  return found;
}

(async () => {
  const cssSrc = path.join(ROOT, '.github', 'build-inputs', 'src', 'css', 'styles.css');
  const css = fs.readFileSync(fs.existsSync(cssSrc) ? cssSrc : path.join(ROOT, 'css', 'styles.css'), 'utf8');
  const sized = sizedLakes(css);
  const lakes = R.order().filter(l => fs.existsSync(path.join(ROOT, 'assets', l + '-pool-chart.png')));
  let fails = 0;
  for (const lake of lakes) {
    if (!sized.has(lake)) {
      console.log('FAIL ' + lake + ': pool chart has no sizing rule');
      fails++;
    }
  }
  const port = await freePort();
  const server = spawn('python3', [path.join(ROOT, 'tools', 'serve.py'), '--port', String(port)], { cwd: ROOT, stdio: 'ignore' });
  const base = 'http://127.0.0.1:' + port + '/night-bite-preview/';
  for (let i = 0; i < 50; i++) {
    try {
      await new Promise((res, rej) => {
        const s = net.connect(port, '127.0.0.1', () => { s.end(); res(); });
        s.on('error', rej);
      });
      break;
    } catch (e) {
      await new Promise(r => setTimeout(r, 100));
    }
  }
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  try {
    for (const w of WIDTHS) {
      const page = await browser.newPage({ viewport: { width: w, height: 900 } });
      for (const lake of lakes) {
        const url = base + R.home(lake).replace(/^\//, '');
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        const img = page.locator('.pool-chart img').first();
        if (await img.count() === 0) {
          console.log('FAIL ' + lake + ' at ' + w + ': no pool chart image');
          fails++;
          continue;
        }
        await img.evaluate(el => el.complete ? null : new Promise(r => { el.onload = r; el.onerror = r; }));
        const info = await img.evaluate(el => {
          const r = el.getBoundingClientRect();
          return {
            w: r.width, h: r.height,
            nw: el.naturalWidth, nh: el.naturalHeight,
            scroll: document.documentElement.scrollWidth,
            client: document.documentElement.clientWidth,
          };
        });
        if (!info.nw || !info.nh || !info.h) {
          console.log('FAIL ' + lake + ' at ' + w + ': chart image did not load');
          fails++;
          continue;
        }
        const ratio = info.w / info.h;
        const nat = info.nw / info.nh;
        if (Math.abs(ratio - nat) / nat > TOL) {
          console.log('FAIL ' + lake + ' at ' + w + ': rendered ' + Math.round(info.w) + 'x' + Math.round(info.h) + ' ratio ' + ratio.toFixed(3) + ', image ' + info.nw + 'x' + info.nh + ' ratio ' + nat.toFixed(3));
          fails++;
        }
        if (info.scroll > info.client + 1) {
          console.log('FAIL ' + lake + ' at ' + w + ': sideways scroll ' + info.scroll + ' > ' + info.client);
          fails++;
        }
      }
      await page.close();
    }
  } finally {
    await browser.close();
    server.kill();
  }
  if (fails) {
    console.log('FAILED: pool chart sizing, ' + fails + ' problem(s)');
    process.exit(1);
  }
  console.log('OK: ' + lakes.length + ' pool card charts have a sizing rule and keep their aspect ratio at 320, 390 and 1280');
})().catch(e => { console.error(e); process.exit(1); });
