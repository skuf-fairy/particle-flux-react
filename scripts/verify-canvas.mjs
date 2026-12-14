import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require('../.artifacts/benchmark-tools/node_modules/playwright');
// Run against Vite dev; the reference is a saved copy of the old renderer with
// its relative imports pointing at ../src. No reference code is shipped.
const reference = process.argv[2];
if (!reference) throw new Error('Usage: node scripts/verify-canvas.mjs <reference.ts> [Vite dev URL]');
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage();
  await page.goto(process.argv[3] ?? 'http://127.0.0.1:5173');
  const report = await page.evaluate(async ({ referenceURL, currentURL }) => {
    const before = await import(referenceURL);
    const after = await import(currentURL);
    document.body.replaceChildren();
    const cases = [];
    const images = [];
    const createElement = document.createElement.bind(document);
    document.createElement = (name, options) => {
      const element = createElement(name, options);
      if (name === 'img') images.push(element);
      return element;
    };
    const photo = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="red"/><circle cx="20" cy="10" r="9" fill="blue"/></svg>');
    for (const ratio of [1, 1.5, 2]) {
      const imageStart = images.length;
      const pairs = [];
      for (const module of [before, after]) {
        const canvas = document.createElement('canvas'); document.body.append(canvas);
        const renderer = module.createCanvasRenderer(canvas, 320, 240, ratio);
        const views = [];
        for (let i = 0; i < 80; i++) {
          const appearance = i % 4 === 0 ? { shape: 'square', tint: '#09f', width: 14, height: 9 }
            : i % 4 === 1 ? { image: photo, width: 24, height: 24 }
            : i % 4 === 2 ? { tint: i % 3 ? '#9effcb' : '#f08', width: 13, height: 17 }
            : { image: photo, imageMode: 'mask', tint: '#ff08cc', width: 17, height: 23 };
          const view = renderer.createView(appearance);
          Object.assign(view, { x: 10.25 + (i * 17) % 290, y: 12.5 + (i * 23) % 210,
            alpha: i === 2 ? NaN : i === 3 ? 1.5 : (i % 4 + 1) / 4, angle: i % 3 ? 0 : 37, visible: true });
          view.scale.x = i % 5 ? 1 : -1.2; view.scale.y = i % 7 ? 1 : 0.7;
          views.push(view);
        }
        pairs.push({ canvas, renderer, views });
      }
      await Promise.all(images.slice(imageStart).map((image) => image.complete && image.naturalWidth ? Promise.resolve()
        : new Promise((done, reject) => { image.addEventListener('load', done, { once: true });
          image.addEventListener('error', reject, { once: true }); })));
      for (const stage of ['initial', 'recolor', 'resize', 'hidden', 'removed']) {
        const buffers = [];
        for (const { canvas, renderer, views } of pairs) {
          if (stage === 'recolor') views.forEach((v, i) => { v.tint = i % 2 ? '#f90' : '#809'; v.width += 2; });
          if (stage === 'resize') renderer.resize(320, 240, ratio * 1.25);
          if (stage === 'hidden') views.forEach((v, i) => { if (i % 3 === 0) v.visible = false; });
          if (stage === 'removed') views.forEach((v, i) => { if (i % 2 === 0) renderer.viewContainer.removeChild(v); });
          renderer.animation.render();
          buffers.push(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data);
        }
        let changedChannels = 0, maxDifference = 0, maxPremultipliedDifference = 0;
        for (let i = 0; i < buffers[0].length; i++) {
          const delta = Math.abs(buffers[0][i] - buffers[1][i]);
          if (delta) changedChannels++;
          maxDifference = Math.max(maxDifference, delta);
          const alphaIndex = i - i % 4 + 3;
          const premultipliedDelta = i % 4 === 3 ? delta : Math.abs(
            buffers[0][i] * buffers[0][alphaIndex] / 255 - buffers[1][i] * buffers[1][alphaIndex] / 255);
          maxPremultipliedDifference = Math.max(maxPremultipliedDifference, premultipliedDelta);
        }
        cases.push({ ratio, stage, changedChannels, totalChannels: buffers[0].length, maxDifference, maxPremultipliedDifference });
      }
      pairs.forEach(({ renderer }) => renderer.destroy());
    }
    return cases;
  }, { referenceURL: `/@fs/${resolve(reference).replaceAll('\\', '/')}`,
    currentURL: `/@fs/${resolve('src/canvasRenderer.ts').replaceAll('\\', '/')}` });
  mkdirSync('.artifacts', { recursive: true });
  writeFileSync('.artifacts/canvas-visual-comparison.json', `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  for (const result of report) assert(result.changedChannels === 0,
    `Visual mismatch: ${JSON.stringify(result)}`);
} finally { await browser.close(); }
