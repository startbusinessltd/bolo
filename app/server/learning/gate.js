// The feature gate (contract 9.2). featureState(name) -> { on, reason }. Used by the loader, GET /api/features and every route file.
import { gateOn, ageSettings, bandOf } from '../age.js';
import { mysqlConfigured } from '../db/config.js';
import { switchOf, visionProvider } from './config.js';

/** Bands that may use these features at launch (13+ later: owner decision 2026-12-06). */
export const LAUNCH_BANDS = ['18+'];

/** reasons: OFF_BY_SWITCH | MYSQL_NOT_CONFIGURED | AGE_GATE_REQUIRED | MIGRATIONS_PENDING | OK. A pending migration stops the start in startDatabase(), so it shows here only if a later check sets it. */
export function featureState(name) {
  if (!switchOf(name)) return { on: false, reason: 'OFF_BY_SWITCH' };
  if (!mysqlConfigured()) return { on: false, reason: 'MYSQL_NOT_CONFIGURED' };
  if (!gateOn() || ageSettings().minYears < 18) return { on: false, reason: 'AGE_GATE_REQUIRED' };
  if (pendingMigrations) return { on: false, reason: 'MIGRATIONS_PENDING' };
  return { on: true, reason: 'OK' };
}
let pendingMigrations = false;
export const setMigrationsPending = (v) => { pendingMigrations = !!v; };
export const featureOn = (name) => featureState(name).on;

/** The body of GET /api/features. No account data, nothing secret. */
export function featuresBody() {
  const vision = featureState('vision');
  return {
    programs: featureState('programs'),
    learner: featureState('learner'),
    vision: { on: vision.on, provider: vision.on && visionProvider() !== 'pending' ? 'ready' : 'pending', reason: vision.reason },
    exchange: featureState('exchange'),
  };
}

/** Route guard: 403 ADULTS_ONLY unless the signed-in account is in a launch band. Use after requireAuth. */
export function adultsOnly(req, res, next) {
  const band = req.user?.mobile ? bandOf(req.user.mobile) : '';
  if (!LAUNCH_BANDS.includes(band)) return res.status(403).json({ error: 'ADULTS_ONLY' });
  next();
}
