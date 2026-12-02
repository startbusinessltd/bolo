// Where the Bolo API lives. Empty in the browser build (same origin, /api is proxied);
// the Android app is built with VITE_API_BASE=https://<host> because it runs from its own local origin.
export const API_BASE: string = ((import.meta as unknown as { env: Record<string, string | undefined> }).env.VITE_API_BASE || '').replace(/\/$/, '');
export const apiUrl = (path: string) => `${API_BASE}${path}`;
/** Google Play build (VITE_PLAY_BUILD=true): no paid plans or prices anywhere (Play Billing policy); everyone gets the full app. */
export const PLAY_BUILD = ((import.meta as unknown as { env: Record<string, string | undefined> }).env.VITE_PLAY_BUILD || '') === 'true';

/** Session token of the signed-in user (kept in the persisted store, mirrored here so non-React code can read it). */
let token = '';
try { token = JSON.parse(localStorage.getItem('bolo-v1') || '{}')?.state?.token || ''; } catch { /* first run */ }
export const setAuthToken = (t: string) => { token = t || ''; };
export const authHeaders = (): Record<string, string> => (token ? { Authorization: `Bearer ${token}` } : {});

type Listener = () => void;
const expired = new Set<Listener>();
/** Called when the server says the session is no longer valid (401). */
export const onSessionExpired = (fn: Listener) => { expired.add(fn); return () => { expired.delete(fn); }; };
export const sessionExpired = () => expired.forEach((f) => f());

// ---- what the server can do (not persisted: found out again at every app start) ----
/** The endpoints that only the current server has (community, progress, plan, voices). An older server answers them with a 404 page. */
export const NEW_API = /^\/api\/(me|voices|progress|plan|leaderboard|blocks|rtc\/config|username\/suggest|reports|calls\/feedback)(\/|\?|$)/;
let oldServer = false;
const serverListeners = new Set<Listener>();
/** api.ts reports every answer of a `NEW_API` endpoint here: `missing` = it answered "no such page". */
export const noteServer = (missing: boolean) => { if (oldServer === missing) return; oldServer = missing; serverListeners.forEach((f) => f()); };
/** True while the server is known to be an older one without community calls, plans, leaderboards and synced XP. */
export const serverIsOld = () => oldServer;
export const onServerChange = (fn: Listener) => { serverListeners.add(fn); return () => { serverListeners.delete(fn); }; };

export const BRAND_LINE ='Bolo, powered by BSoft Digital Private Limited';
/** Shown on Profile. Keep in step with `versionName` in android/app/build.gradle and `version` in package.json. */
export const APP_VERSION = '1.0.4';

/** Public pages the app links to (Play Store needs a privacy-policy link and a way to ask for account deletion on the web).
 *  These addresses are placeholders: the pages must be published at these URLs, or the values changed, before the store release. */
export const LEGAL = {
  privacy: 'https://bolo.bsoft.ltd/privacy',
  terms: 'https://bolo.bsoft.ltd/terms',
  deleteAccount: 'https://bolo.bsoft.ltd/delete-account',
  support: 'https://bolo.bsoft.ltd/support',
};
