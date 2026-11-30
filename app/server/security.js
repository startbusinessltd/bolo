// Production safety for the API: start-up check, security headers, and the one list of allowed browser origins that
// both CORS (index.js) and the WebSocket upgrade (community.js) use.
// Importing this file runs the start-up check, so import it before auth.js (which would otherwise create a secret file).
import fs from 'node:fs';
import path from 'node:path';

export const PROD = process.env.NODE_ENV === 'production';

/** The problems that make a production start unsafe (an empty list = fine). Pure: the env is passed in so it can be tested. */
export function productionProblems(env = process.env, dataDir = env.DATA_DIR || path.resolve('data')) {
  const bad = [];
  const secret = (env.AUTH_SECRET || '').trim();
  if (secret) {
    if (secret.length < 32) bad.push('AUTH_SECRET is too short (use at least 32 random characters, for example the output of: openssl rand -hex 32).');
  } else {
    let kept = '';
    try { kept = fs.readFileSync(path.join(dataDir, '.secret'), 'utf8').trim(); } catch { /* none */ }
    if (kept.length < 32) bad.push('AUTH_SECRET is not set (and there is no valid secret file in the data folder). Set AUTH_SECRET to 32+ random characters, for example the output of: openssl rand -hex 32.');
  }
  if (!(env.FAST2SMS_API_KEY || '').trim()) bad.push('FAST2SMS_API_KEY is not set: nobody could receive a sign-in code.');
  const hops = Number(env.TRUST_PROXY);
  if (!Number.isInteger(hops) || hops < 1) bad.push('TRUST_PROXY is not set to a number of 1 or more (1 when nginx sits in front): without it every visitor looks like the same IP and the rate limits and daily allowances break.');
  return bad;
}

if (PROD) {
  const bad = productionProblems();
  if (bad.length) {
    console.error('\nBOLO API: NOT STARTING. NODE_ENV=production needs these fixed first:');
    for (const b of bad) console.error(`  - ${b}`);
    console.error('See app/.env.example and server/DEPLOY.md.\n');
    process.exit(1);
  }
}

// ---------------------------------------------------------------- origins
// The Android app runs from https://localhost (Capacitor 5+) or capacitor://localhost. The localhost / 127.0.0.1 dev
// origins are part of the defaults only outside production; in production they must be listed in CORS_ORIGINS.
const CAPACITOR = ['https://localhost', 'capacitor://localhost'];
const DEV_DEFAULT = [...CAPACITOR, 'http://localhost', 'http://127.0.0.1:5199', 'http://localhost:5199'];
const listed = (process.env.CORS_ORIGINS || '').split(',').map((x) => x.trim()).filter(Boolean);
export const ORIGINS = new Set(PROD ? [...CAPACITOR, ...listed] : (listed.length ? listed : DEV_DEFAULT));

/** A WebSocket upgrade: no Origin header (a native client) is fine; a browser origin must be listed or be this very host. */
export function wsOriginOk(req) {
  const o = req.headers.origin;
  if (o === undefined) return true;
  if (ORIGINS.has(o)) return true;
  try { return !!req.headers.host && new URL(o).host === req.headers.host; } catch { return false; }
}

// ---------------------------------------------------------------- headers
export function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  if (PROD) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
  next();
}
