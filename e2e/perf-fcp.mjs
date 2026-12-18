/* Compare actual first-screen chrome and ready home against an exact baseline. */
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
process.env.PLAYWRIGHT_BROWSERS_PATH ||= process.env.HOME + '/workspace/pw-browsers';
const baseline = process.argv[2];
if (!baseline) throw new Error('Usage: node e2e/perf-fcp.mjs baseline-www');
const servers = [];
async function serve(dir) {
  const proc = spawn('python3', ['-u', '-m', 'http.server', '0', '--bind', '127.0.0.1', '--directory', dir]);
  servers.push(proc); proc.stderr.on('data', () => {});
  return await new Promise((resolve, reject) => {
    proc.on('error', reject);
    proc.stdout.on('data', d => { const m = /port (\d+)/.exec(String(d)); if (m) resolve('http://127.0.0.1:' + m[1] + '/index.html'); });
  });
}
const { chromium } = await import('playwright');
const browser = await chromium.launch();
try {
  const urls = [await serve(baseline), await serve('www')];
  for (const theme of ['xuanmo', 'suzhou', 'nixiao']) for (const scale of [0.9, 1.3]) {
    const results = [];
    for (const url of urls) {
      const ctx = await browser.newContext({ viewport: { width: 360, height: 800 } });
      const page = await ctx.newPage(); const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      let release; const gate = new Promise(r => release = r);
      await page.addInitScript(({ theme, scale }) => {
        localStorage.setItem('nd_onboarded', '1'); localStorage.setItem('nd_motion_v1', 'still'); localStorage.setItem('nd_theme_v1', theme);
        localStorage.setItem('nd_font_scale', String(scale));
      }, { theme, scale });
      await page.route('**/startup.js', async r => { await gate; await r.continue(); });
      await page.goto(url, { waitUntil: 'commit' });
      await page.waitForFunction(() => document.querySelector('#mainnav .nav-ico') && [...document.styleSheets].filter(s => s.href).length === 6);
      await page.evaluate(() => { const s = document.createElement('style'); s.textContent = '*,*::before,*::after{animation:none!important;transition:none!important}'; document.head.appendChild(s); });
      await page.evaluate(() => document.fonts.ready);
      const snapshot = () => page.evaluate(() => {
        const props = ['display', 'position', 'height', 'width', 'padding', 'margin', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'color', 'backgroundColor', 'borderRadius', 'gap', 'alignItems'];
        return [...document.querySelectorAll('html,body,#app,#topbar,#topbar *,#mainnav,#mainnav *,#view,#view *')].map(e => {
          const s = getComputedStyle(e), r = e.getBoundingClientRect();
          return { tag: e.tagName, id: e.id, rect: [r.x, r.y, r.width, r.height], style: Object.fromEntries(props.map(p => [p, s[p]])) };
        });
      });
      const chrome = await snapshot(); release();
      await page.waitForFunction(() => document.getElementById('view').children.length > 0);
      await page.evaluate(() => document.fonts.ready);
      results.push({ chrome, home: await page.locator('#view').textContent(), nodes: await page.locator('#view *').count(), readyGeometry: await snapshot() });
      assert.deepEqual(errors, []); await ctx.close();
    }
    assert.deepEqual(results[1], results[0], theme + ' ' + scale + ' baseline/final visual chrome and genuine home');
    console.log('PASS baseline/final', theme, scale);
  }
} finally { await browser.close(); servers.forEach(p => p.kill()); }
console.log('perf-fcp e2e: 6 baseline/final first-paint and ready-home geometry/style/content cases passed');
