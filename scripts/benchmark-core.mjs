import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpus, platform, release } from 'node:os';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

const require = createRequire(import.meta.url);
const { ParticleEmitter } = require('particle-flux');
const version = require('particle-flux/package.json').version;
const scenarios = [
  { name: 'steady-1000', count: 1000 },
  { name: 'steady-10000', count: 10000 },
  { name: 'steady-20000', count: 20000 },
  { name: 'animated-10000', count: 10000, animated: true },
  { name: 'churn-10000', count: 10000, churn: true },
];
const warmupFrames = 240;
const measuredFrames = 600;
const repetitions = 7;
const deltaMS = 1000 / 60;
const percentile = (values, fraction) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * fraction) - 1];

function measure(scenario) {
  const attached = new Set();
  const viewContainer = { addChild: (v) => attached.add(v), removeChild: (v) => attached.delete(v) };
  const viewFactory = () => ({ x: 0, y: 0, scale: { x: 1, y: 1 }, alpha: 1,
    tint: '#ffffff', angle: 0, destroyed: false, visible: false, width: 8, height: 8 });
  const transition = (start, end) => ({ keys: [{ lifePercent: 0, value: start }, { lifePercent: 100, value: end }] });
  const ticker = { FPS: 60, deltaMS, elapsedDelta: 1, started: false,
    start() {}, stop() {}, setCallback() {} };
  const emitter = new ParticleEmitter(viewContainer, viewFactory, {
    emitterConfig: { autoStart: false, maxParticles: scenario.count,
      spawnInterval: scenario.churn ? deltaMS : 1e9,
      particlesPerWave: scenario.churn ? Math.ceil(scenario.count / 60) : scenario.count },
    particleConfig: {
      lifeTime: { value: scenario.churn ? 1000 : scenario.animated ? 1e6 : Infinity },
      spawnShape: { shape: { type: 'Rectangle', x: 0, y: 0, width: 800, height: 500 } },
      direction: { minAngle: 0, maxAngle: 360 },
      speed: transition(12, scenario.animated ? 90 : 12),
      ...(scenario.animated ? { alpha: transition(1, 0), scale: transition(1, 0.1),
        rotation: transition(0, 180), color: transition('#9effcb', '#769dff'), gravity: transition(0, 5.4) } : {}),
    },
  }, { seed: 42, autoUpdate: false, ticker });
  emitter.play();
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
  assert(minParticles >= scenario.count * (scenario.churn ? 0.95 : 1));
  const particles = emitter.getParticles();
  // Compare simulation output across versions as well as timing.
  const checksum = particles.reduce((sum, p) => sum + p.view.x + p.view.y + p.view.alpha + p.age, 0);
  const result = { meanMS: timings.reduce((a, b) => a + b, 0) / timings.length,
    p50MS: percentile(timings, 0.5), p95MS: percentile(timings, 0.95), minParticles, maxParticles, checksum };
  emitter.destroy();
  assert.equal(attached.size, 0);
  return result;
}

if (process.argv[2] === '--worker') {
  console.log(JSON.stringify(measure(scenarios.find((s) => s.name === process.argv[3]))));
} else {
  const output = process.argv[2];
  if (!output) throw new Error('Usage: node scripts/benchmark-core.mjs <output.json>');
  const results = [];
  for (const scenario of scenarios) {
    const runs = [];
    for (let i = 0; i < repetitions; i++) {
      const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--worker', scenario.name], { encoding: 'utf8' });
      if (child.status !== 0) throw new Error(child.stderr || child.stdout);
      runs.push(JSON.parse(child.stdout));
    }
    const result = { ...scenario, medianMeanMS: percentile(runs.map((r) => r.meanMS), 0.5),
      medianP95MS: percentile(runs.map((r) => r.p95MS), 0.5), runs };
    results.push(result);
    console.log(`${version} ${scenario.name}: mean ${result.medianMeanMS.toFixed(3)} ms, p95 ${result.medianP95MS.toFixed(3)} ms`);
  }
  const report = { version, recordedAt: new Date().toISOString(), node: process.version,
    os: `${platform()} ${release()}`, cpu: cpus()[0].model, logicalCPUs: cpus().length,
    warmupFrames, measuredFrames, repetitions, deltaMS, results };
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
}
