// Adaptive Learning (blueprint docs/features/adaptive-learning.md, contract docs/features/adaptive-learning-CONTRACT.md).
// mountLearning(app, deps) is called once from server/index.js. With every switch off it mounts only GET /api/features and registers nothing else.
// A feature that is on but has no MySQL configured is not mounted: one log line, GET /api/features says MYSQL_NOT_CONFIGURED, its paths answer 404.
import express from 'express';
import { guardRoutes, list, obj, text } from '../safe.js';
import { limit, requireAuth } from '../auth.js';
import { registerEraser } from '../erase.js';
import { registerExporter } from '../account.js';
import { mysqlConfigured } from '../db/config.js';
import { FEATURES, anySwitchOn } from './config.js';
import { adultsOnly, featureState, featuresBody } from './gate.js';
import { mountRoutes } from './loader.js';
import { eraseLearning, exportLearning } from './erase.js';
import * as llm from './llm.js';

let registered = false;
/**
 * deps from the server: { daily, refundUse, track, ... } (usage middleware, events). Returns { mounted, skipped }.
 * Routes are added to one guarded router at /api, before the 404 catch-all of server/index.js.
 */
export async function mountLearning(app, deps = {}) {
  // always: the tiny public answer the app reads to know which parts exist (no sign-in, 60 per minute per address)
  app.get('/api/features', limit('features', 60), (_req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json(featuresBody()); });

  if (mysqlConfigured() && !registered) {
    registered = true;
    registerEraser('learning', eraseLearning);
    registerExporter('learning', exportLearning);
  }
  const result = { mounted: [], skipped: [] };
  if (!anySwitchOn()) return result;
  for (const f of FEATURES) {
    const st = featureState(f);
    if (!st.on && st.reason !== 'OFF_BY_SWITCH') console.log(`learning: ${f} is switched on but not started (${st.reason})`);
  }
  const router = guardRoutes(express.Router());
  const shared = { auth: requireAuth(true), adultsOnly, limit, text, obj, list, llm, ...deps };
  const r = await mountRoutes(router, shared);
  if (r.mounted.length) app.use('/api', router);
  return r;
}
