import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, preview } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fixture = join(root, '.artifacts/perf-2.1-v3');
const require = createRequire(import.meta.url);
const { chromium } = require('../.artifacts/benchmark-tools/node_modules/playwright');
const output = process.argv[2];
assert(output, 'Usage: node scripts/compare-canvas.mjs <output.json> [--build-only]');
const versions = ['2.1.0', '3.0.0'];
function options(version) {
  const dir = join(fixture, `demo-${version}`);
  return { configFile: false, root: join(dir, 'demo'), base: './', logLevel: 'warn',
    resolve: { alias: [{ find: /^particle-flux$/, replacement: join(version === '2.1.0'
      ? join(fixture, 'core-2.1/node_modules') : join(root, 'node_modules'), 'particle-flux/lib/index.js') }] },
    build: { outDir: join(dir, 'dist'), emptyOutDir: true },
    preview: { host: '127.0.0.1', port: version === '2.1.0' ? 4174 : 4175, strictPort: true } };
}
if (process.argv.includes('--build-only')) {
  for (const version of versions) {
    const dir = join(fixture, `demo-${version}`);
    mkdirSync(dir, { recursive: true });
    for (const folder of ['src', 'demo']) cpSync(join(root, folder), join(dir, folder), { recursive: true });
    if (version === '2.1.0') {
      const edit = (name, fn) => { const path = join(dir, name); writeFileSync(path, fn(readFileSync(path, 'utf8'))); };
      edit('src/useParticleEmitter.ts', text => text.replace(/\.play\(/g, '.startEmit(').replace(/\.pause\(/g, '.pauseEmit(')
        .replace(/\.resume\(/g, '.resumeEmit(').replace(/\.stop\(/g, '.stopEmit(').replace(/\.isPlaying\(/g, '.isEmitActive('));
      // Undo the stop() rename for the owned ticker; it already uses the shared ITicker contract.
      edit('src/useParticleEmitter.ts', text => text.replace('ticker?.stopEmit()', 'ticker?.stop()'));
      edit('src/renderTicker.ts', text => text.replace('this.callback(this.deltaMS)', 'this.callback(this.elapsedDelta, this.deltaMS)'));
      for (const name of ['demo/App.tsx', 'demo/ResponsiveExample.tsx', 'demo/useCanvasBenchmark.ts']) {
        edit(name, text => text.replace(/\bkeys:/g, 'timelapses:').replace(/\blifePercent:/g, 'time:').replace(/\bparticlesPerWave:/g, 'spawnParticlesPerWave:')
          .replace('speed: 144, spread: 100, gravity: 5.2', 'speed: 2.4, spread: 100, gravity: 0.06')
          .replace('value: settings.speed * 0.6', 'value: settings.speed')
          .replace('randomBetween: { timelapses: [{ time: 0, value: settings.speed * 1.3 }] }', 'randomRange: { min: 0.6, max: 1.3 }')
          .replace('value: 72', 'value: 1.2').replace('value: 12', 'value: 0.2'));
      }
    }
    await build(options(version)); console.log(`Built isolated production demo ${version}`);
  }
} else {
  const servers = [];
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    for (const version of versions) servers.push(await preview(options(version)));
    const results = [], errors = [];
    const context = await browser.newContext({ viewport: { width: 1440, height: 1400 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    for (const count of [10000, 20000]) {
      for (let repetition = 0; repetition < 5; repetition++) {
        for (const version of repetition % 2 ? [...versions].reverse() : versions) {
          await page.goto(`http://127.0.0.1:${version === '2.1.0' ? 4174 : 4175}`);
          await page.getByLabel('Частиц в тесте', { exact: true }).selectOption(String(count));
          await page.getByRole('button', { name: 'Запустить замер', exact: true }).click();
          await page.getByRole('status').filter({ hasText: 'Замер завершён' }).waitFor({ timeout: 60000 });
          const cells = await page.locator('.benchmark-table tbody tr').last().locator('th, td').allTextContents();
          const [population, scene, fps, averageMS, p95MS, slowPercent, frames, nodes] = cells;
          assert.equal(Number(population.replace(/\s/g, '')), count);
          const result = { version, count, repetition: repetition + 1, scene, fps: Number(fps), averageMS: Number(averageMS),
            p95MS: Number(p95MS), slowFramesPercent: Number(slowPercent.replace('%', '')), frames: Number(frames), nodes: Number(nodes) };
          results.push(result); console.log(JSON.stringify(result));
        }
      }
    }
    assert.deepEqual(errors, []);
    const report = { recordedAt: new Date().toISOString(), browser: await browser.version(),
      playwright: require('../.artifacts/benchmark-tools/node_modules/playwright/package.json').version,
      headless: true, viewport: { width: 1440, height: 1400 }, deviceScaleFactor: 1,
      warmupMS: 1000, durationMS: 5000, repetitions: 5, errors, results };
    mkdirSync(dirname(output), { recursive: true }); writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
  } finally {
    await browser.close();
    for (const server of servers) await new Promise(resolve => server.httpServer.close(resolve));
  }
}
