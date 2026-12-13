// Route loader (G15). Every *.routes.js under server/learning/** is loaded in sorted order; its exported mount(router, deps) is called
// only when its feature is on. Feature = the folder (programs, vision, exchange) or the module's own `export const feature`; learner/ is
// 'programs' unless the module says otherwise. admin/ is skipped here (mounted through the admin routes). A feature that is off mounts
// nothing, so its paths fall through to the app's 404 {"error":"NOT_FOUND"}.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { featureState } from './gate.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FOLDER_FEATURE = { programs: 'programs', learner: 'programs', vision: 'vision', exchange: 'exchange' };

/** All route files, sorted by relative path (forward slashes). */
export function routeFiles(root = HERE) {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (!['tools', 'content', 'repo', 'admin', 'node_modules'].includes(e.name)) walk(p); }
      else if (e.name.endsWith('.routes.js')) out.push(p);
    }
  };
  walk(root);
  return out.map((p) => path.relative(root, p).split(path.sep).join('/')).sort();
}

/** Mounts what is on. Returns { mounted: [file], skipped: [{ file, reason }] }. */
export async function mountRoutes(router, deps, root = HERE) {
  const mounted = []; const skipped = [];
  for (const rel of routeFiles(root)) {
    const folderFeature = FOLDER_FEATURE[rel.split('/')[0]] || 'programs';
    let mod;
    try { mod = await import(pathToFileURL(path.join(root, rel)).href); } catch (e) {
      // a broken route file: skipped quietly when its feature is off, loud (and fatal) when the feature is on. Only the error name and first line are logged.
      const why = `${e?.name || 'Error'}: ${String(e?.message || '').split('\n')[0].slice(0, 160)}`;
      if (featureState(folderFeature).on) { console.error(`learning: cannot load ${rel} (${folderFeature} is on): ${why}`); throw e; }
      console.log(`learning: ${rel} skipped, it did not load and ${folderFeature} is off (${why})`);
      skipped.push({ file: rel, reason: 'LOAD_FAILED_FEATURE_OFF' });
      continue;
    }
    const feature = typeof mod.feature === 'string' ? mod.feature : folderFeature;
    const st = featureState(feature);
    if (!st.on) { skipped.push({ file: rel, reason: st.reason }); continue; }
    if (typeof mod.mount !== 'function') throw new Error(`learning: ${rel} has no mount(router, deps)`);
    mod.mount(router, deps);
    mounted.push(rel);
  }
  return { mounted, skipped };
}
