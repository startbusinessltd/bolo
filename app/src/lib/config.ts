// Where the Bolo API lives. Empty in the browser build (same origin, /api is proxied);
// the Android app is built with VITE_API_BASE=https://<host> because it runs from its own local origin.
export const API_BASE: string = ((import.meta as unknown as { env: Record<string, string | undefined> }).env.VITE_API_BASE || '').replace(/\/$/, '');
export const apiUrl = (path: string) => `${API_BASE}${path}`;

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

export const BRAND_LINE = 'Bolo, powered by BSoft Digital Private Limited';
