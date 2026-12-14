import type { ParticleEmitterHandle } from './types';

/** Publishes a stable component ref before the Canvas and core effects are ready. */
export function createDeferredHandle() {
  let target: ParticleEmitterHandle | null = null;
  let active = true;
  let pending: Array<(handle: ParticleEmitterHandle) => void> = [];
  const command = (operation: (handle: ParticleEmitterHandle) => void) => {
    if (!active) return;
    if (target) operation(target);
    else pending.push(operation);
  };
  const handle: ParticleEmitterHandle = {
    play: () => command((e) => e.play()),
    start: () => command((e) => e.start()),
    pause: () => command((e) => e.pause()),
    resume: () => command((e) => e.resume()),
    stop: () => command((e) => e.stop()),
    stopEmission: () => command((e) => e.stopEmission()),
    restart: () => command((e) => e.restart()),
    emitOnce: (count) => command((e) => e.emitOnce(count)),
    emitWave: () => command((e) => e.emitWave()),
    clean: () => command((e) => e.clean()),
    getParticlesCount: () => target?.getParticlesCount() ?? 0,
    isPlaying: () => target?.isPlaying() ?? false,
    isEmitActive: () => target?.isEmitActive() ?? false,
  };
  return {
    handle,
    activate() { active = true; },
    dispose() { active = false; target = null; pending = []; },
    createConnection(controller: ParticleEmitterHandle) {
      let initialCommands: typeof pending | undefined;
      return () => {
        target = controller;
        // StrictMode recreates the core and repeats this setup. Replay only the
        // initial batch for that connection, never subsequent live commands.
        initialCommands ??= pending;
        pending = [];
        for (const operation of initialCommands) {
          if (!active || target !== controller) break;
          operation(controller);
        }
        return () => { if (target === controller) target = null; };
      };
    },
  };
}
