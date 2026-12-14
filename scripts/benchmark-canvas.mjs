import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
// Keep the measurement tool outside the library's dependencies.
// npm install --prefix .artifacts/benchmark-tools playwright
const require = createRequire(import.meta.url);
const { chromium } = require('../.artifacts/benchmark-tools/node_modules/playwright');
const version = require('particle-flux/package.json').version;
const output = process.argv[2];
if (!output) throw new Error('Usage: node scripts/benchmark-canvas.mjs <output.json> [preview URL]');
const url = process.argv[3] ?? 'http://127.0.0.1:4173';
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1400 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(url);
  const results = [];
  for (const count of [1000, 10000, 20000]) {
    await page.getByRole('button', { name: 'Очистить результаты', exact: true }).isEnabled().then(async (enabled) => {
      if (enabled) await page.getByRole('button', { name: 'Очистить результаты', exact: true }).click();
    });
    await page.getByLabel('Частиц в тесте', { exact: true }).selectOption(String(count));
    for (let repetition = 0; repetition < 3; repetition++) {
      await page.getByRole('button', { name: 'Запустить замер', exact: true }).click();
      await page.getByRole('status').filter({ hasText: 'Замер завершён' }).waitFor({ timeout: 60000 });
      const cells = await page.locator('.benchmark-table tbody tr').last().locator('th, td').allTextContents();
      const [population, scene, fps, averageMS, p95MS, slowPercent, frames, nodes] = cells;
      assert.equal(Number(population.replace(/\s/g, '')), count);
      const result = { count, repetition: repetition + 1, scene, fps: Number(fps), averageMS: Number(averageMS),
        p95MS: Number(p95MS), slowFramesPercent: Number(slowPercent.replace('%', '')), frames: Number(frames), nodes: Number(nodes) };
      results.push(result);
      console.log(JSON.stringify(result));
    }
  }
  assert.deepEqual(errors, []);
  const report = { version, recordedAt: new Date().toISOString(), browser: await browser.version(), playwright: require('../.artifacts/benchmark-tools/node_modules/playwright/package.json').version,
    headless: true, viewport: { width: 1440, height: 1400 }, deviceScaleFactor: 1,
    warmupMS: 1000, durationMS: 5000, repetitions: 3, results };
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
} finally { await browser.close(); }
