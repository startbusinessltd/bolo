// The Learning and Exchange admin routes (contract 8.4). admin.js calls mountLearningAdmin(app, { adminGate, maskMobile }) once.
// Every route goes through the existing adminGate (X-Admin-Key, wrong-key limit, no CORS: index.js refuses a preflight for /api/admin).
// The route files load on the first request for these paths, so admin.js stays free of a heavy import chain (and of an import cycle with community.js).
// Learning admin (releases, rules, analytics, audit, learners) needs MySQL. Exchange admin needs the EXCHANGE_ON switch to be on and working.
// With the database missing or the switch off the paths answer 404 {"error":"NOT_FOUND"} with a `reason`, like any other path that is not there.
import express from 'express';
import { guardRoutes } from '../../safe.js';
import { mysqlConfigured } from '../../db/config.js';
import { featureState } from '../gate.js';

const FILES = ['content', 'releases', 'rules', 'analytics', 'learners', 'exchange'];
let built = null;

/** Express guard factory: the learning admin needs MySQL; the exchange admin needs the exchange feature. */
export const learningAdminOn = (_req, res, next) => (mysqlConfigured() ? next() : res.status(404).json({ error: 'NOT_FOUND', reason: 'MYSQL_NOT_CONFIGURED' }));
export const exchangeAdminOn = (_req, res, next) => { const s = featureState('exchange'); return s.on ? next() : res.status(404).json({ error: 'NOT_FOUND', reason: s.reason }); };

export function mountLearningAdmin(app, deps) {
  const load = () => built || (built = (async () => {
    const router = guardRoutes(express.Router());
    const shared = { ...deps, learningAdminOn, exchangeAdminOn };
    for (const f of FILES) (await import(`./${f}.routes.js`)).mount(router, shared);
    return router;
  })());
  app.use('/api/admin', (req, res, next) => {
    if (!/^\/(learning|exchange)(\/|$)/.test(req.path)) return next();
    load().then((router) => router(req, res, next), next);
  });
}
