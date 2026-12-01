/**
 * API pública del motor POLIS-0.
 *
 * El motor es puro y determinista: sin DOM, sin red, sin relojes, sin
 * Math.random. Todo lo que ocurre depende solo de (config, seed).
 */
import type { WorldConfig } from './types';
import { DEFAULT_CONFIG, mergeConfig, type DeepPartial } from './config/defaults';
import { createWorld as createWorldRaw, type World } from './world/state';

export * from './types';
export { DEFAULT_CONFIG, mergeConfig, configHash } from './config/defaults';
export type { DeepPartial } from './config/defaults';
export type { World } from './world/state';
export { step, stepN } from './step';
export { stateHash } from './hash';
export { inspectAgent } from './inspect';
export type { AgentInspection } from './inspect';
export { wealthOf, bundleValue, ageOf } from './agents/body';
export { FEATURE_NAMES, FEATURE_COUNT } from './agents/features';
export { PRESETS, presetById } from './config/presets';
export type { EnvironmentPreset } from './config/presets';

/** Crea un mundo a partir de la configuración por defecto más un parche opcional. */
export function createWorld(patch?: DeepPartial<WorldConfig>): World {
  return createWorldRaw(mergeConfig(DEFAULT_CONFIG, patch));
}

/** Tipo de solo lectura profunda: lo que la telemetría recibe del motor. */
export type DeepReadonly<T> = T extends (infer R)[]
  ? ReadonlyArray<DeepReadonly<R>>
  : T extends Float64Array | Int32Array | Uint8Array | Float32Array
    ? Readonly<T>
    : T extends Map<infer K, infer V>
      ? ReadonlyMap<K, DeepReadonly<V>>
      : T extends object
        ? { readonly [P in keyof T]: DeepReadonly<T[P]> }
        : T;

/** Vista de solo lectura del mundo para la capa de telemetría. */
export type WorldView = DeepReadonly<World>;

export function view(world: World): WorldView {
  return world as WorldView;
}
