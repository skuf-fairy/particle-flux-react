import { createRef, StrictMode, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { flushSync } from 'react-dom';
import { ParticleEmitter, useParticleEmitter } from 'particle-flux-react';
import type { ParticleEmitterHandle, ParticleEmitterProps } from 'particle-flux-react';
import type { ParticleEmitterConfig, ViewParticle } from 'particle-flux';
import './style.css';

type Result = { name: string; passed: boolean; detail: string };
declare global { interface Window { consumerReview?: { done: boolean; results: Result[] } } }
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const point = { shape: { type: 'Point' as const, x: 80, y: 60 } };
const config: ParticleEmitterConfig = {
  emitterConfig: { autoStart: false, particlesPerWave: 4 },
  particleConfig: { lifeTime: { value: 5000 }, spawnShape: point },
};
const defaults: ParticleEmitterProps = { config, width: 240, height: 140, particle: { shape: 'square', width: 12, tint: '#59e0a7' } };
function assert(ok: unknown, detail: string): asserts ok { if (!ok) throw new Error(detail); }
async function until(check: () => boolean, detail: string, timeout = 2000) {
  const start = performance.now();
  while (!check() && performance.now() - start < timeout) await sleep(20);
  assert(check(), detail);
}
function pixels(canvas: HTMLCanvasElement) {
  const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
  let count = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i]) count++;
  return count;
}

async function run(host: HTMLElement, publish: (result: Result) => void) {
  window.consumerReview = { done: false, results: [] };
  let root = createRoot(host);
  const mount = (node: ReactNode) => flushSync(() => root.render(node));
  const fresh = () => { flushSync(() => root.unmount()); root = createRoot(host); };
  const ready = async (ref: { current: ParticleEmitterHandle | null }) => {
    await until(() => !!ref.current, 'Ref не появился');
    // User interactions happen after passive initialization. Mount-time commands
    // intentionally have their own checks below, without this settling delay.
    await sleep(50);
  };
  const scene = (ref: ReturnType<typeof createRef<ParticleEmitterHandle>>, props: Partial<ParticleEmitterProps> = {}) =>
    <ParticleEmitter {...defaults} {...props} ref={ref} />;
  const test = async (name: string, action: () => Promise<string>) => {
    fresh();
    let result: Result;
    try { result = { name, passed: true, detail: await action() }; }
    catch (error) { result = { name, passed: false, detail: String(error instanceof Error ? error.message : error) }; }
    finally { flushSync(() => root.unmount()); root = createRoot(host); }
    window.consumerReview!.results.push(result); publish(result);
  };

  await test('Burst из обработчика + Canvas pixels', async () => {
    const ref = createRef<ParticleEmitterHandle>();
    mount(<>{scene(ref)}<button onClick={() => { ref.current!.emitOnce(12); ref.current!.pause(); }}>Burst</button></>);
    await ready(ref); host.querySelector('button')!.click();
    assert(ref.current!.getParticlesCount() === 12, 'Ожидалось 12 частиц');
    assert(pixels(host.querySelector('canvas')!) > 0, 'Canvas пуст');
    return '12 частиц, реальные непрозрачные пиксели';
  });
  for (const strict of [false, true]) {
    await test(`Burst из родительского useEffect([])${strict ? ' / StrictMode' : ''}`, async () => {
      const ref = createRef<ParticleEmitterHandle>(); let seen = false;
      function Consumer() {
        useEffect(() => { seen = !!ref.current; ref.current?.emitOnce(12); }, []);
        return scene(ref);
      }
      mount(strict ? <StrictMode><Consumer /></StrictMode> : <Consumer />); await ready(ref);
      assert(ref.current!.getParticlesCount() === 12,
        `В useEffect ref=${seen ? 'handle' : 'null'}; после инициализации частиц: ${ref.current!.getParticlesCount()} вместо 12`);
      return 'Первоначальная команда выполнена';
    });
  }
  await test('Burst из callback ref', async () => {
    const ref = createRef<ParticleEmitterHandle>();
    const callback = (value: ParticleEmitterHandle | null) => { ref.current = value; value?.emitOnce(12); };
    mount(<ParticleEmitter {...defaults} ref={callback} />); await ready(ref);
    assert(ref.current!.getParticlesCount() === 12, `Handle передан, но команда потеряна; частиц: ${ref.current!.getParticlesCount()}`);
    return 'Команда при получении handle выполнена';
  });
  await test('SSR-разметка → hydration → burst', async () => {
    flushSync(() => root.unmount());
    const ref = createRef<ParticleEmitterHandle>(); const errors: unknown[] = [];
    host.innerHTML = renderToString(scene(ref));
    root = hydrateRoot(host, scene(ref), { onRecoverableError: (error) => { errors.push(error); } });
    await ready(ref); ref.current!.emitOnce(5); ref.current!.pause();
    assert(errors.length === 0 && ref.current!.getParticlesCount() === 5 && pixels(host.querySelector('canvas')!) > 0,
      `Hydration: ${errors.length} ошибок`);
    return 'Без hydration mismatch, 5 частиц после гидратации';
  });
  await test('Точечный источник из README: все рождения в spawnPosition', async () => {
    const ref = createRef<ParticleEmitterHandle>(); let visible = 0;
    mount(scene(ref, { width: 600, height: 384, seed: 42,
      config: { ...config, particleConfig: { lifeTime: { value: 5000 }, spawnPosition: { x: 200, y: 250 },
        spawnShape: { shape: { type: 'Point', x: 0, y: 0 } } } },
      onParticleBirth: (event) => {
        const { x, y } = event.particle.view;
        if (x === 200 && y === 250) visible++;
      },
    }));
    await ready(ref); ref.current!.emitOnce(500); ref.current!.pause();
    assert(visible === 500, `В точке (200,250) родились только ${visible}/500 частиц`);
    return '500/500 частиц родились в (200,250), внутри Canvas';
  });
  await test('Автоэмиссия, pause/resume, stopEmission', async () => {
    const ref = createRef<ParticleEmitterHandle>();
    mount(scene(ref, { config: { emitterConfig: { spawnInterval: 30 }, particleConfig: { spawnShape: point, lifeTime: { value: 250 } } } }));
    await ready(ref); await until(() => ref.current!.getParticlesCount() >= 3, 'Нет автоэмиссии');
    ref.current!.pause(); const count = ref.current!.getParticlesCount(); await sleep(90);
    assert(ref.current!.getParticlesCount() === count, 'Пауза не удержала состояние');
    ref.current!.stopEmission(); ref.current!.resume();
    await until(() => !ref.current!.isPlaying(), 'Drain не завершился');
    assert(ref.current!.getParticlesCount() === 0, 'После drain остались частицы');
    return 'Пауза стабильна, оставшиеся частицы завершились';
  });
  await test('Обновление config и appearance без потери живых частиц', async () => {
    const ref = createRef<ParticleEmitterHandle>(); mount(scene(ref)); await ready(ref);
    ref.current!.emitOnce(2); ref.current!.pause(); const handle = ref.current!;
    mount(scene(ref, { config: { ...config, particleConfig: { ...config.particleConfig, spawnPosition: { x: 30, y: 0 } } }, particle: { shape: 'square', tint: '#fe9f60' } }));
    await sleep(30); ref.current!.emitOnce(3); ref.current!.pause();
    assert(ref.current === handle && handle.getParticlesCount() === 5, 'Handle или живые частицы потеряны');
    return 'Handle сохранён, 2 старых + 3 новых частицы';
  });
  await test('Responsive %, calc(), DPR, display:none → visible', async () => {
    const ref = createRef<ParticleEmitterHandle>();
    const render = (width: number, hidden = false) => mount(<div style={{ width, height: 160, display: hidden ? 'none' : 'block' }}>{scene(ref, { width: 'calc(100% - 20px)', height: '100%', pixelRatio: 2 })}</div>);
    render(340); await ready(ref); const handle = ref.current!; const canvas = host.querySelector('canvas')!;
    await until(() => canvas.width === 640 && canvas.height === 320, `Начальный буфер ${canvas.width}×${canvas.height}`);
    handle.emitOnce(2); handle.pause(); render(220);
    await until(() => canvas.width === 400, 'Не сработал resize родителя');
    render(220, true); await until(() => canvas.width === 0, 'Hidden не обнулился');
    render(340); await until(() => canvas.width === 640, 'Не восстановился размер');
    assert(ref.current === handle && handle.getParticlesCount() === 2 && !handle.isPlaying(), 'Сброшено состояние');
    return 'CSS-буфер 320×160 → 200×160 → 0 → 320×160, DPR=2';
  });
  await test('Изображения: intrinsic size, mask, ошибка загрузки', async () => {
    const image = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><path fill="red" d="M0 0h40v20H0z"/></svg>');
    for (const particle of [{ image }, { image, imageMode: 'mask' as const, tint: '#00ff00' }, { image: '/missing-review-image.svg' }]) {
      fresh(); const ref = createRef<ParticleEmitterHandle>(); mount(scene(ref, { particle })); await ready(ref);
      ref.current!.emitOnce(); ref.current!.pause();
      const canvas = host.querySelector('canvas')!;
      await until(() => pixels(canvas) > 0, 'После загрузки/fallback Canvas пуст');
      const p = canvas.getContext('2d')!.getImageData(80, 60, 1, 1).data;
      if (particle.imageMode === 'mask') assert(p[1] > 200 && p[0] < 30, 'Mask не применил зелёный tint');
      if (particle.image === image && !particle.imageMode) assert(pixels(canvas) === 800, `Intrinsic 40×20: ${pixels(canvas)} пикселей`);
    }
    return 'SVG 40×20, зелёная маска, fallback после 404';
  });
  await test('Seed + restart воспроизводят координаты', async () => {
    const ref = createRef<ParticleEmitterHandle>(); const coords: string[] = [];
    mount(scene(ref, { seed: 42, config: { ...config, particleConfig: { lifeTime: { value: 5000 } } }, onParticleBirth: (e) => { coords.push(`${e.particle.view.x},${e.particle.view.y}`); } }));
    await ready(ref); ref.current!.emitOnce(10); ref.current!.pause(); const first = coords.splice(0);
    ref.current!.restart(); ref.current!.emitOnce(10); ref.current!.pause();
    assert(JSON.stringify(coords) === JSON.stringify(first), 'Seed не воспроизвёл координаты');
    return '10 координат совпали после restart';
  });
  await test('Актуальные callbacks без перезапуска', async () => {
    const ref = createRef<ParticleEmitterHandle>(); let old = 0, next = 0;
    mount(scene(ref, { onParticleBirth: () => { old++; } })); await ready(ref);
    ref.current!.emitOnce(2); ref.current!.pause();
    mount(scene(ref, { onParticleBirth: () => { next++; } })); await sleep(30);
    ref.current!.emitOnce(3); ref.current!.pause();
    assert(old === 2 && next === 3 && ref.current!.getParticlesCount() === 5, `${old}/${next}, потеря частиц`);
    return '2 события старому callback, 3 новому';
  });
  await test('Собственный адаптер + useEffect + cleanup / StrictMode', async () => {
    const views = new Set<ViewParticle>(); let handle: ParticleEmitterHandle | undefined;
    function Consumer() {
      const adapter = useMemo(() => ({
        viewContainer: { addChild(v: ViewParticle) { views.add(v); }, removeChild(v: ViewParticle) { views.delete(v); } },
        viewFactory: (): ViewParticle => ({ x: 0, y: 0, scale: { x: 1, y: 1 }, alpha: 1, angle: 0, tint: '#fff', visible: false, destroyed: false, width: 8, height: 8 }),
      }), []);
      handle = useParticleEmitter({ ...adapter, config });
      useEffect(() => { handle!.emitOnce(7); handle!.pause(); }, []);
      return null;
    }
    mount(<StrictMode><Consumer /></StrictMode>); await until(() => !!handle, 'Нет handle');
    assert(handle!.getParticlesCount() === 7 && views.size === 7, 'Hook не выполнил burst');
    fresh(); assert(Number(views.size) === 0, 'Адаптер не очистился');
    handle!.emitOnce(); assert(handle!.getParticlesCount() === 0, 'Handle ожил после unmount');
    return '7 views, после unmount — 0; сохранённый handle безопасен';
  });
  await test('StrictMode: Canvas cleanup и безопасный сохранённый handle', async () => {
    const ref = createRef<ParticleEmitterHandle>(); mount(<StrictMode>{scene(ref)}</StrictMode>); await ready(ref);
    const saved = ref.current!; const canvas = host.querySelector('canvas')!;
    saved.emitOnce(3); saved.pause(); assert(pixels(canvas) > 0, 'Нет пикселей до unmount');
    fresh(); saved.play(); saved.emitOnce();
    assert(ref.current === null && saved.getParticlesCount() === 0 && pixels(canvas) === 0, 'Ресурсы остались после unmount');
    return 'Canvas очищен, ref=null, команды безопасны';
  });
  flushSync(() => root.unmount()); window.consumerReview.done = true;
}

function Playground() {
  const ref = useRef<ParticleEmitterHandle>(null);
  const [width, setWidth] = useState(520);
  const [paused, setPaused] = useState(false);
  return <section><h2>Ручная проверка</h2><p>Непрерывная эмиссия с явной точкой спавна. Resize сохраняет симуляцию.</p>
    <div className="controls"><button onClick={() => setPaused(!paused)}>{paused ? 'Продолжить' : 'Пауза'}</button>
      <button onClick={() => ref.current?.emitOnce(30)}>Burst ×30</button><button onClick={() => ref.current?.clean()}>Очистить</button>
      <label>Ширина <input type="range" min="240" max="700" value={width} onChange={(e) => setWidth(+e.target.value)} /></label></div>
    <div className="preview" style={{ width, maxWidth: '100%' }}><ParticleEmitter ref={ref} width="100%" height={230} paused={paused} seed={42}
      config={{ emitterConfig: { spawnInterval: 40, particlesPerWave: 3, maxParticles: 500 }, particleConfig: {
        spawnShape: { shape: { type: 'Point', x: 120, y: 190 } }, lifeTime: { value: 1500 }, direction: { minAngle: -110, maxAngle: -70 },
        speed: { keys: [{ lifePercent: 0, value: 120 }] }, alpha: { keys: [{ lifePercent: 0, value: 1 }, { lifePercent: 100, value: 0 }] },
      } }} /></div></section>;
}
function App() {
  const host = useRef<HTMLDivElement>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [running, setRunning] = useState(false);
  async function start() {
    setRunning(true); setResults([]);
    try { await run(host.current!, (r) => setResults((all) => [...all, r])); }
    finally { setRunning(false); }
  }
  useEffect(() => {
    if (!new URLSearchParams(location.search).has('autorun')) return;
    const timer = setTimeout(() => { void start(); }, 0);
    return () => clearTimeout(timer);
  }, []);
  return <main><p className="eyebrow">PARTICLE-FLUX-REACT / PUBLIC PACKAGE API</p><h1>Проверка глазами потребителя</h1>
    <p>Импорт из dist: реальные React effects, ResizeObserver, загрузка изображений и Canvas 2D.</p>
    <button disabled={running} onClick={() => void start()}>{running ? 'Проверяю…' : 'Запустить проверки'}</button>
    <p aria-live="polite">{results.filter((r) => r.passed).length} / {results.length} пройдено{running ? ' · выполняется' : ''}</p>
    <div ref={host} className="test-host" />
    <ol>{results.map((r) => <li key={r.name} className={r.passed ? 'pass' : 'fail'}><strong>{r.passed ? 'PASS' : 'FAIL'} · {r.name}</strong><p>{r.detail}</p></li>)}</ol>
    {!running && <Playground />}</main>;
}
createRoot(document.getElementById('root')!).render(<App />);
