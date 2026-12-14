import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
let playwright;
for (const name of [process.env.PLAYWRIGHT_MODULE, 'playwright', '../.artifacts/benchmark-tools/node_modules/playwright'].filter(Boolean)) {
  try { playwright = require(name); break; } catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
}
if (!playwright) throw new Error('Install Playwright locally or set PLAYWRIGHT_MODULE to its absolute path. See sandbox/README.md.');
const browser = await playwright.chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true });
const output = resolve('.artifacts/client-review');
mkdirSync(output, { recursive: true });
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${process.argv[2] || 'http://127.0.0.1:5174/'}?autorun`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.consumerReview?.done, { timeout: 30000 });
  const report = await page.evaluate(() => window.consumerReview);
  report.browserErrors = errors;
  report.browserVersion = browser.version();
  writeFileSync(resolve(output, 'results.json'), `${JSON.stringify(report, null, 2)}\n`);
  await page.waitForTimeout(700);
  await page.screenshot({ path: resolve(output, 'sandbox.png'), fullPage: true });
  for (const result of report.results) console.log(`${result.passed ? 'PASS' : 'FAIL'} ${result.name}: ${result.detail}`);
  console.log(`Report: ${resolve(output, 'results.json')}`);
  if (errors.length || report.results.some((result) => !result.passed)) process.exitCode = 1;
} finally { await browser.close(); }
