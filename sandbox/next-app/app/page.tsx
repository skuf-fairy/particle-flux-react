import { ParticleEmitter } from 'particle-flux-react';

// Deliberately a Server Component: the library must declare its client boundary.
export default function Page() {
  return <>
    <h1>Server Component → ParticleEmitter</h1>
    <p data-testid="server-content">Эта разметка и пустой Canvas приходят с сервера до запуска JavaScript.</p>
    <section data-testid="server-emitter">
      <ParticleEmitter width={320} height={180} seed={42} particle={{ shape: 'square', width: 10, tint: '#59e0a7' }}
        config={{ emitterConfig: { spawnInterval: 100, maxParticles: 30 }, particleConfig: {
          lifeTime: { value: 1000 }, spawnShape: { shape: { type: 'Point', x: 80, y: 120 } },
          direction: { angle: -90 }, speed: { keys: [{ lifePercent: 0, value: 60 }] },
        } }} />
    </section>
  </>;
}
