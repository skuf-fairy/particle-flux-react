import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpus, platform, release } from 'node:os';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const modules = {
  '2.1.0': resolve(root, '.artifacts/perf-2.1-v3/core-2.1/node_modules/particle-flux'),
  '3.0.0': resolve(root, 'node_modules/particle-flux'),
};
const scenarios = [10000, 20000].flatMap(count => ['steady', 'visual', 'churn'].map(kind => ({ name: `${kind}-${count}`, kind, count })));
const warmupFrames = 120, measuredFrames = 240, repetitions = 5, deltaMS = 1000 / 60;
const percentile = (values, fraction) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * fraction) - 1];

function measure(version, scenario) {
  const require = createRequire(import.meta.url);
  assert.equal(require(`${modules[version]}/package.json`).version, version);
  const { ParticleEmitter } = require(modules[version]);
  const legacy = version === '2.1.0';
  const attached = new Set();
  const curve = (a, b, speed = false) => legacy
    ? { timelapses: [{ time: 0, value: speed ? a / 60 : a }, { time: 100, value: speed ? b / 60 : b }] }
    : { keys: [{ lifePercent: 0, value: a }, { lifePercent: 100, value: b }] };
  const emitter = new ParticleEmitter({ addChild(v) { attached.add(v); }, removeChild(v) { attached.delete(v); } },
    () => ({ x: 0, y: 0, scale: { x: 1, y: 1 }, alpha: 1, tint: '#ffffff', angle: 0, destroyed: false, visible: false, width: 8, height: 8 }), {
      emitterConfig: { autoStart: false, maxParticles: scenario.count, spawnInterval: scenario.kind === 'churn' ? deltaMS : 1e9,
        [legacy ? 'spawnParticlesPerWave' : 'particlesPerWave']: scenario.kind === 'churn' ? Math.ceil(scenario.count / 60) : scenario.count },
      particleConfig: {
        lifeTime: { value: scenario.kind === 'churn' ? 1000 : scenario.kind === 'visual' ? 60000 : Infinity },
        spawnShape: { shape: { type: 'Rectangle', x: 0, y: 0, width: 800, height: 500 } },
        direction: { minAngle: 0, maxAngle: 360 }, speed: curve(12, 12, true),
        ...(scenario.kind === 'visual' ? { alpha: curve(1, 0), scale: curve(1, 0.1), rotation: curve(0, 180), color: curve('#9effcb', '#769dff') } : {}),
      },
    }, { seed: 42, autoUpdate: false });
  if (legacy) emitter.startEmit(); else emitter.play();
  for (let i = 0; i < warmupFrames; i++) emitter.update(deltaMS);
  const timings = [];
  let minParticles = Infinity, maxParticles = 0;
  for (let i = 0; i < measuredFrames; i++) {
    const start = performance.now();
    emitter.update(deltaMS);
    timings.push(performance.now() - start);
    const count = emitter.getParticlesCount();
    minParticles = Math.min(minParticles, count); maxParticles = Math.max(maxParticles, count);
  }
  assert(maxParticles <= scenario.count);
  assert(minParticles >= scenario.count * (scenario.kind === 'churn' ? 0.95 : 1));
  // Snapshots differ across major versions; query only outside the timed section.
  const particles = emitter.getParticles();
  assert(particles.every(p => Number.isFinite(p.view.x) && Number.isFinite(p.view.y)));
  const checksum = particles.reduce((sum, p) => sum + p.view.x + p.view.y + p.view.alpha + p.age, 0);
  const result = { meanMS: timings.reduce((a, b) => a + b, 0) / timings.length,
    p50MS: percentile(timings, 0.5), p95MS: percentile(timings, 0.95), minParticles, maxParticles, checksum };
  emitter.destroy(); assert.equal(attached.size, 0);
  return result;
}

if (process.argv[2] === '--worker') {
  console.log(JSON.stringify(measure(process.argv[3], scenarios.find(s => s.name === process.argv[4]))));
} else {
  const output = process.argv[2];
  assert(output, 'Usage: node scripts/compare-core.mjs <output.json>');
  const results = [];
  for (const scenario of scenarios) {
    const runs = { '2.1.0': [], '3.0.0': [] };
    for (let repetition = 0; repetition < repetitions; repetition++) {
      // Reverse paired order to reduce systematic warmup/temperature bias. Never run workers concurrently.
      for (const version of repetition % 2 ? ['3.0.0', '2.1.0'] : ['2.1.0', '3.0.0']) {
        const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--worker', version, scenario.name], { encoding: 'utf8' });
        assert.equal(child.status, 0, child.stderr || child.stdout);
        const run = JSON.parse(child.stdout); runs[version].push(run);
        console.log(`${scenario.name} ${version} ${repetition + 1}/${repetitions}: ${run.meanMS.toFixed(3)} ms`);
      }
    }
    const versions = Object.fromEntries(Object.entries(runs).map(([version, values]) => [version, {
      medianMeanMS: percentile(values.map(v => v.meanMS), 0.5), medianP95MS: percentile(values.map(v => v.p95MS), 0.5), runs: values,
    }]));
    results.push({ ...scenario, versions });
  }
  const report = { recordedAt: new Date().toISOString(), node: process.version,
    os: `${platform()} ${release()}`, cpu: cpus()[0].model, logicalCPUs: cpus().length,
    warmupFrames, measuredFrames, repetitions, deltaMS, results };
  mkdirSync(dirname(output), { recursive: true }); writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
}
