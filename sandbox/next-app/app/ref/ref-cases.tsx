'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ParticleEmitter } from 'particle-flux-react';
import type { ParticleEmitterHandle } from 'particle-flux-react';
import type { ParticleEmitterConfig } from 'particle-flux';

const config: ParticleEmitterConfig = {
  emitterConfig: { autoStart: false },
  particleConfig: { lifeTime: { value: 5000 }, spawnShape: { shape: { type: 'Point', x: 80, y: 60 } } },
};

function RefCase({ mode }: { mode: 'effect' | 'callback' | 'click' }) {
  const ref = useRef<ParticleEmitterHandle | null>(null);
  const saved = useRef<ParticleEmitterHandle | null>(null);
  const [mounted, setMounted] = useState(true);
  const [hydrated, setHydrated] = useState(false);
  const [count, setCount] = useState(0);
  const burst = useCallback((handle: ParticleEmitterHandle | null) => {
    handle?.emitOnce(12); handle?.pause();
  }, []);
  const callbackRef = useCallback((handle: ParticleEmitterHandle | null) => {
    ref.current = handle;
    if (handle) { saved.current = handle; burst(handle); }
  }, [burst]);

  useEffect(() => {
    saved.current = ref.current;
    // This is the consumer's first mount effect, without a timer or onReady.
    if (mode === 'effect') burst(ref.current);
    setHydrated(true);
    const timer = setInterval(() => setCount(ref.current?.getParticlesCount() ?? 0), 30);
    return () => clearInterval(timer);
  }, [mode, burst]);
  useEffect(() => {
    if (mounted) return;
    saved.current?.emitOnce(12);
    saved.current?.play();
    setCount(saved.current?.getParticlesCount() ?? 0);
  }, [mounted]);

  return <section data-case={mode} data-hydrated={hydrated}>
    <h2>{mode === 'effect' ? 'useEffect([]) → ref' : mode === 'callback' ? 'Callback ref' : 'Click → ref'}</h2>
    <p>Частиц: <output data-count>{count}</output></p>
    <div className="controls"><button disabled={!mounted} onClick={() => burst(ref.current)}>Burst ×12</button>
      <button disabled={!mounted} onClick={() => { saved.current = ref.current; setMounted(false); }}>Unmount</button></div>
    {mounted && <ParticleEmitter ref={mode === 'callback' ? callbackRef : ref} width={240} height={140} pixelRatio={1}
      config={config} particle={{ shape: 'square', width: 12, tint: '#59e0a7' }} />}
  </section>;
}

export function RefCases() {
  return <>{(['effect', 'callback', 'click'] as const).map((mode) => <RefCase key={mode} mode={mode} />)}</>;
}
