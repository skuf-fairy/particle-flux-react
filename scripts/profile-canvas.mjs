import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('../.artifacts/benchmark-tools/node_modules/playwright');
const output = process.argv[2];
if (!output) throw new Error('Usage: node scripts/profile-canvas.mjs <output.json> [preview URL]');
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1400 }, deviceScaleFactor: 1 });
  await page.addInitScript(() => {
    const calls = {};
    for (const name of ['save', 'restore', 'translate', 'rotate', 'scale', 'setTransform', 'drawImage', 'clearRect']) {
      const original = CanvasRenderingContext2D.prototype[name];
      CanvasRenderingContext2D.prototype[name] = function (...args) {
        const stats = window.canvasProfile;
        if (stats?.enabled && this.canvas.dataset.profileMain) stats.calls[name] = (stats.calls[name] || 0) + 1;
        return original.apply(this, args);
      };
    }
    window.canvasProfile = { calls, enabled: false };
  });
  await page.goto(process.argv[3] ?? 'http://127.0.0.1:4173');
  await page.getByLabel('Частиц в тесте', { exact: true }).selectOption('20000');
  await page.getByRole('button', { name: 'Запустить замер', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Измерение' }).waitFor();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.start');
  await page.evaluate(() => {
    document.querySelector('.particle-layer canvas').dataset.profileMain = 'true';
    window.canvasProfile.enabled = true;
  });
  await page.getByRole('status').filter({ hasText: 'Замер завершён' }).waitFor({ timeout: 60000 });
  const { profile } = await cdp.send('Profiler.stop');
  const calls = await page.evaluate(() => { window.canvasProfile.enabled = false; return window.canvasProfile.calls; });
  const totalSamples = profile.nodes.reduce((sum, node) => sum + (node.hitCount || 0), 0);
  const topFunctions = profile.nodes.filter((node) => node.hitCount).sort((a, b) => b.hitCount - a.hitCount).slice(0, 20)
    .map((node) => ({ name: node.callFrame.functionName, url: node.callFrame.url,
      line: node.callFrame.lineNumber + 1, samples: node.hitCount, selfPercent: 100 * node.hitCount / totalSamples }));
  const result = { browser: await browser.version(), calls, totalSamples, topFunctions };
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, `${JSON.stringify(result, null, 2)}\n`);
  mkdirSync('.artifacts', { recursive: true });
  writeFileSync(join('.artifacts', `${basename(output)}.cpuprofile`), JSON.stringify(profile));
  console.log(JSON.stringify(result, null, 2));
} finally { await browser.close(); }
