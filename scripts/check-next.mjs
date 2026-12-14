import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fixture = join(root, '.artifacts/next-consumer');
const output = join(root, '.artifacts/next-review');
const npmCLI = process.env.npm_execpath;
assert(npmCLI, 'Run via npm run test:next');
mkdirSync(output, { recursive: true });
cpSync(join(root, 'sandbox/next-app'), fixture, { recursive: true });
const env = { ...process.env, NEXT_TELEMETRY_DISABLED: '1' };
const npm = (...args) => [npmCLI, ...args];
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
let browser;
let server;
const report = { results: [], errors: [] };

async function command(args, cwd, label) {
  console.log(label);
  const child = spawn(process.execPath, args, { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (data) => { log += data; });
  child.stderr.on('data', (data) => { log += data; });
  const code = await new Promise((done, reject) => { child.on('error', reject); child.on('exit', done); });
  writeFileSync(join(output, `${label.replaceAll(/[^a-z0-9]+/gi, '-').toLowerCase()}.log`), log);
  assert.equal(code, 0, `${label} failed (exit ${code}):\n${log.slice(-12000)}`);
  return log;
}
async function check(mode, name, fn) {
  try {
    await fn();
    report.results.push({ mode, name, passed: true });
    console.log(`PASS [${mode}] ${name}`);
  } catch (error) {
    report.results.push({ mode, name, passed: false, error: error.message });
    throw error;
  }
}
async function stopServer() {
  if (!server) return;
  const child = server;
  server = undefined;
  if (child.exitCode !== null) return;
  // Only terminate the process tree spawned by this runner (Next dev owns workers).
  if (process.platform === 'win32') {
    try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch {}
  } else child.kill('SIGTERM');
  if (child.exitCode === null) await new Promise((done) => child.once('exit', done));
}
async function startServer(mode, nextCLI) {
  const port = await new Promise((done, reject) => {
    const probe = createServer();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address(); probe.close(() => done(port));
    });
  });
  const url = `http://127.0.0.1:${port}`;
  console.log(`Starting Next ${mode}: ${url}`);
  let log = '';
  server = spawn(process.execPath, [nextCLI, mode === 'production' ? 'start' : 'dev', '--hostname', '127.0.0.1', '--port', String(port)],
    { cwd: fixture, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const save = (data) => { log += data; writeFileSync(join(output, `${mode}-server.log`), log); };
  server.stdout.on('data', save); server.stderr.on('data', save);
  server.on('error', (error) => { log += String(error); });
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    assert(server.exitCode === null, `Next ${mode} exited:\n${log}`);
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (response.status < 500) return url;
    } catch {}
    await pause(250);
  }
  throw new Error(`Next ${mode} did not become ready:\n${log.slice(-12000)}`);
}

async function testApp(mode, url) {
  const errors = [];
  const noJS = await browser.newContext({ javaScriptEnabled: false });
  const staticPage = await noJS.newPage();
  const context = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  await context.addInitScript(() => {
    const request = window.requestAnimationFrame.bind(window);
    const cancel = window.cancelAnimationFrame.bind(window);
    const pending = new Set();
    window.__pendingParticleFrames = pending;
    window.requestAnimationFrame = (callback) => {
      const id = request((time) => { pending.delete(id); callback(time); });
      pending.add(id); return id;
    };
    window.cancelAnimationFrame = (id) => { pending.delete(id); cancel(id); };
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' || /hydrat|did not match|server rendered/i.test(message.text())) errors.push(message.text());
  });
  const count = (name) => page.locator(`[data-case="${name}"] [data-count]`);
  const waitCount = (name, value) => page.waitForFunction(({ name, value }) =>
    document.querySelector(`[data-case="${name}"] [data-count]`)?.textContent === String(value), { name, value });
  const hasPixels = async (selector) => page.locator(selector).evaluate((canvas) => {
    const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    return data.some((value, i) => i % 4 === 3 && value > 0);
  });
  try {
    await check(mode, 'Server Component imports the package; Canvas exists without JavaScript', async () => {
      const response = await staticPage.goto(url);
      assert.equal(response.status(), 200);
      assert.equal(await staticPage.locator('[data-testid="server-emitter"] canvas').count(), 1);
      assert.match(await staticPage.locator('[data-testid="server-content"]').innerText(), /сервера/);
      const html = await response.text();
      assert(html.includes('<canvas'));
      writeFileSync(join(output, `${mode}-ssr.html`), html);
    });
    await check(mode, 'Dynamic SSR renders independently for each request', async () => {
      const first = await staticPage.goto(`${url}/ssr`);
      assert.equal(first.status(), 200);
      const token = await staticPage.locator('[data-testid="request-id"]').innerText();
      const second = await staticPage.reload();
      assert.equal(second.status(), 200);
      assert.notEqual(await staticPage.locator('[data-testid="request-id"]').innerText(), token);
      assert.equal(await staticPage.locator('canvas').count(), 1);
    });
    await check(mode, 'Ref cases SSR contains three empty canvases before hydration', async () => {
      const response = await staticPage.goto(`${url}/ref`);
      assert.equal(response.status(), 200);
      assert.equal(await staticPage.locator('canvas').count(), 3);
      assert.deepEqual(await staticPage.locator('[data-count]').allTextContents(), ['0', '0', '0']);
      assert.equal(await staticPage.locator('[data-hydrated="false"]').count(), 3);
      writeFileSync(join(output, `${mode}-ref-ssr.html`), await response.text());
    });
    await check(mode, 'Direct Server Component import hydrates and starts rendering', async () => {
      await page.goto(`${url}/ssr`);
      await page.waitForFunction(() => {
        const canvas = document.querySelector('canvas');
        return canvas?.width === 320 && canvas.height === 180;
      });
      assert(await hasPixels('canvas'));
    });
    await page.goto(`${url}/ref`);
    await page.waitForFunction(() => document.querySelectorAll('[data-hydrated="true"]').length === 3);
    for (const name of ['effect', 'callback']) {
      await check(mode, `${name} ref emits 12 particles on mount after hydration`, async () => {
        await waitCount(name, 12);
        assert(await hasPixels(`[data-case="${name}"] canvas`));
      });
    }
    await check(mode, 'Click through ref emits 12, then 24 particles', async () => {
      assert.equal(await count('click').innerText(), '0');
      await page.locator('[data-case="click"]').getByRole('button', { name: 'Burst ×12' }).click();
      await waitCount('click', 12);
      assert(await hasPixels('[data-case="click"] canvas'));
      await page.locator('[data-case="click"]').getByRole('button', { name: 'Burst ×12' }).click();
      await waitCount('click', 24);
    });
    await page.screenshot({ path: join(output, `${mode}-hydrated.png`), fullPage: true });
    await check(mode, 'Unmount clears particles; saved ref commands remain safe', async () => {
      for (const name of ['effect', 'callback', 'click']) {
        await page.locator(`[data-case="${name}"]`).getByRole('button', { name: 'Unmount', exact: true }).click();
        await waitCount(name, 0);
      }
      assert.equal(await page.locator('canvas').count(), 0);
      await page.waitForFunction(() => window.__pendingParticleFrames.size === 0);
    });
    await check(mode, 'App Router navigation remounts ref effects without a document reload', async () => {
      await page.evaluate(() => { window.__particleDocumentToken = 'retained'; });
      await page.getByRole('link', { name: 'Other page', exact: true }).click();
      await page.locator('[data-testid="other-page"]').waitFor();
      await page.getByRole('link', { name: 'Ref cases', exact: true }).click();
      await waitCount('effect', 12); await waitCount('callback', 12);
      assert.equal(await page.evaluate(() => window.__particleDocumentToken), 'retained');
      // Navigate away while the emitters are still mounted, checking route cleanup too.
      await page.getByRole('link', { name: 'Other page', exact: true }).click();
      await page.locator('[data-testid="other-page"]').waitFor();
      await page.waitForFunction(() => window.__pendingParticleFrames.size === 0);
      assert.equal(await page.locator('canvas').count(), 0);
    });
    await check(mode, 'No hydration warnings, console errors or uncaught browser errors', async () => {
      assert.deepEqual(errors, []);
    });
  } finally {
    report.errors.push(...errors.map((message) => ({ mode, message })));
    await noJS.close(); await context.close();
  }
}

try {
  const packed = await command(npm('pack', '--ignore-scripts', '--json', '--pack-destination', output), root, 'Pack library');
  const [archive] = JSON.parse(packed);
  const original = join(output, archive.filename);
  const hash = createHash('sha256').update(readFileSync(original)).digest('hex').slice(0, 16);
  const tarball = join(output, `particle-flux-react-${hash}.tgz`);
  renameSync(original, tarball);
  const metadata = JSON.parse(readFileSync(join(fixture, 'package.json'), 'utf8'));
  metadata.dependencies['particle-flux-react'] = `file:${tarball.replaceAll('\\', '/')}`;
  writeFileSync(join(fixture, 'package.json'), `${JSON.stringify(metadata, null, 2)}\n`);
  await command(npm('install', '--no-audit', '--no-fund', '--ignore-scripts', '--package-lock=false'), fixture, 'Install isolated Next consumer');
  const require = createRequire(import.meta.url);
  let playwright;
  for (const name of [process.env.PLAYWRIGHT_MODULE, 'playwright', '../.artifacts/benchmark-tools/node_modules/playwright'].filter(Boolean)) {
    try { playwright = require(name); break; } catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
  }
  assert(playwright, 'Install Playwright as described in sandbox/README.md or set PLAYWRIGHT_MODULE');
  const nextCLI = join(fixture, 'node_modules/next/dist/bin/next');
  report.next = JSON.parse(readFileSync(join(fixture, 'node_modules/next/package.json'), 'utf8')).version;
  report.react = JSON.parse(readFileSync(join(fixture, 'node_modules/react/package.json'), 'utf8')).version;
  await command([nextCLI, 'build'], fixture, 'Next production build');
  browser = await playwright.chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true });
  report.browser = browser.version();
  for (const mode of ['production', 'development']) {
    const url = await startServer(mode, nextCLI);
    try { await testApp(mode, url); } finally { await stopServer(); }
  }
} catch (error) {
  report.failure = error.message;
  console.error(error);
  process.exitCode = 1;
} finally {
  await stopServer();
  await browser?.close();
  writeFileSync(join(output, 'results.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Next integration report: ${join(output, 'results.json')}`);
}
