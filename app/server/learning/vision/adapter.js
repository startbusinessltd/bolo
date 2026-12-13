// The vision provider seam. NO vision model is chosen (decision D-07): with nothing configured the state is PENDING and the feature says so.
// A provider is one file, server/learning/vision/adapters/<name>.js, that exports
//     { name, analyze(buffer, { lang, explain }) -> Promise<{ ok, safety:'ok'|'adult'|'child'|'violence'|'person'|'document' (required), objects:[{ name, meanings:{hi:"..."}, box:[ymin,xmin,ymax,xmax] (0-1000), confidence (0-1), parts?:[string], example?:string }], scene?, detail? }> }
// and VISION_PROVIDER=<name> selects it. An adapter may export ready() -> false while its settings are missing (state PENDING, NOT_CONFIGURED). Or code can call registerAdapter(adapter) (a later provider can also live elsewhere). The feature
// (routes, usage, screen) never changes when a provider is added. The only other adapter is the TEST stub below: BOLO_TEST_VISION=stub
// with NODE_ENV not "production". It is never loaded in production.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import fs from 'node:fs';
import { visionProvider } from '../config.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const registry = new Map();
const NAME = /^[a-z0-9][a-z0-9-]{0,30}$/;
const valid = (a) => a && typeof a.name === 'string' && typeof a.analyze === 'function';

/** Adds an adapter to the registry. Returns true when it was accepted. */
export function registerAdapter(adapter) {
  if (!valid(adapter) || !NAME.test(adapter.name)) return false;
  registry.set(adapter.name, adapter);
  return true;
}
export const unregisterAdapter = (name) => registry.delete(name);
export const registeredAdapters = () => [...registry.keys()];

/** The test hook is on only outside production. */
export const stubOn = () => process.env.BOLO_TEST_VISION === 'stub' && process.env.NODE_ENV !== 'production';

const asState = (a) => (typeof a.ready === 'function' && !a.ready() ? { state: 'PENDING', reason: 'NOT_CONFIGURED' } : { state: 'READY', adapter: a });

/**
 * -> { state: 'READY', adapter } or { state: 'PENDING', reason: 'NO_PROVIDER' | 'NO_ADAPTER' | 'NOT_CONFIGURED' }.
 * Read at every call, so a provider added by the environment or the registry is seen without a restart of this module.
 */
export async function resolveAdapter() {
  if (stubOn()) {
    const m = await import('./stub-adapter.js');
    return { state: 'READY', adapter: m.default };
  }
  const name = visionProvider();
  if (name === 'pending') return { state: 'PENDING', reason: 'NO_PROVIDER' };
  if (registry.has(name)) return asState(registry.get(name));
  if (!NAME.test(name)) return { state: 'PENDING', reason: 'NO_ADAPTER' };
  const file = path.join(HERE, 'adapters', `${name}.js`);
  if (!fs.existsSync(file)) return { state: 'PENDING', reason: 'NO_ADAPTER' };
  try {
    const mod = await import(pathToFileURL(file).href);
    const a = mod.default || mod.adapter || mod;
    if (!valid(a)) return { state: 'PENDING', reason: 'NO_ADAPTER' };
    registry.set(name, a);
    return asState(a);
  } catch (e) {
    console.error('vision: adapter could not be loaded', String(e?.code || e?.name || 'error').slice(0, 40));
    return { state: 'PENDING', reason: 'NO_ADAPTER' };
  }
}
