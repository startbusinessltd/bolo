// Product events (FEAT-003). Small, anonymous, never any text, name, number or audio. Not the same as `api.track` (that one sends XP progress).
// Rules: events wait in memory only (at most 100), go out in batches of up to 20 (every 20 s, when 20 are waiting, and when the page is hidden),
// failures are silent, nothing is sent before the first sign-in (the welcome and login screens are kept until then), and sign-out clears the waiting events.
// Off switches: the build flag VITE_EVENTS=off, the server setting EVENTS_ENABLED=0, and the learner's own switch on the Privacy screen
// ("Help improve Bolo", setEventsConsent): remembered on the phone and on the account, so server-side events stop too (N3, DPDP consent).
import { Capacitor } from '@capacitor/core';
import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { APP_VERSION, apiUrl, authHeaders } from './config';
import { useStore } from './store';

/** The kinds the phone may send (the server accepts only these from a phone; the others it writes itself). */
export type EventName = 'app_opened' | 'onboarding_step' | 'first_talk_started' | 'reminder_enabled' | 'voice_turn';
export type EventProps = Record<string, string | number | boolean>;
type Item = { name: EventName; props?: EventProps };

const BUILD_OFF = String((import.meta as unknown as { env: Record<string, string | undefined> }).env.VITE_EVENTS || '').toLowerCase() === 'off';
const KEY = 'bolo-events';
const MAX_WAITING = 100;
const BATCH = 20;
const EVERY_MS = 20000;
const GIVE_UP = 3;                                   // a batch that failed this many times is dropped

// DPDP opt-in: off until the learner said yes (sign-up box, consent sheet or the Privacy switch); 'on' is remembered on this phone.
let enabled = false;
try { enabled = !BUILD_OFF && localStorage.getItem(KEY) === 'on'; } catch { /* no storage: stay off */ }
const rand = () => { const a = new Uint8Array(9); try { crypto.getRandomValues(a); } catch { for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256); } return Array.from(a, (b) => (b % 36).toString(36)).join(''); };
const session = rand();                              // a new random id at every app start; it is not stored and not tied to the account
let waiting: Item[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let busy = false;
let fails = 0;
const token = () => useStore.getState().token;

/** Opt-out: false stops logging and empties the waiting list; remembered on this phone. */
export function setEventsEnabled(on: boolean) {
  if (BUILD_OFF) return;
  enabled = on;
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* ignore */ }
  if (!on) waiting = [];
}
export const eventsEnabled = () => enabled;
/** True when this build was made with VITE_EVENTS=off: nothing is ever sent, the Privacy switch shows off. */
export const eventsBuildOff = () => BUILD_OFF;

// ---- consent (N3): the Privacy switch "Help improve Bolo" (DPDP: default OFF). The phone remembers it (KEY) and the server keeps it per account
// (POST /api/events/optout), so server-side events (talks, calls, quizzes) stop too and the account's earlier raw events are deleted.
const SYNC_KEY = 'bolo-events-sync';                 // 'pending' / 'pending-off' = an on / off choice the server has not heard yet (the phone was offline)
const pendingChoice = (): boolean | null => { try { const v = localStorage.getItem(SYNC_KEY); return v === 'pending' ? true : v === 'pending-off' ? false : null; } catch { return null; } };
const setPending = (v: boolean | null) => { try { if (v === null) localStorage.removeItem(SYNC_KEY); else localStorage.setItem(SYNC_KEY, v ? 'pending' : 'pending-off'); } catch { /* ignore */ } };
async function tellServer(optOut: boolean): Promise<boolean> {
  try {
    const r = await fetch(apiUrl('/api/events/optout'), { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders() }, body: JSON.stringify({ optOut }) });
    return r.ok;
  } catch { return false; }
}

/**
 * The switch. Off: stops at once on this phone (the waiting events are dropped), then tells the server (which stops server events for this
 * account and deletes its earlier raw events). On: starts again. Returns false when the server could not be told: the phone still keeps the
 * choice, and it is sent again at the next sign-in or app start.
 */
export async function setEventsConsent(on: boolean): Promise<boolean> {
  setEventsEnabled(on);
  if (!token()) { setPending(on); return false; }
  const ok = await tellServer(!on);
  setPending(ok ? null : on);
  return ok;
}

let syncing: Promise<boolean> | null = null;
/**
 * Brings the phone and the account in line (at sign-in, at app start and when the Privacy screen opens). A choice made on this phone
 * that the server has not heard yet is sent; otherwise the account's answer wins (DPDP opt-in: no yes on the account = off). Returns the switch state.
 */
export function syncEventsConsent(): Promise<boolean> {
  if (BUILD_OFF || !token()) return Promise.resolve(enabled);
  if (syncing) return syncing;
  syncing = (async () => {
    try {
      const p = pendingChoice();
      if (p !== null) { if (await tellServer(!p)) setPending(null); return enabled; }
      const r = await fetch(apiUrl('/api/events/optout'), { headers: authHeaders() });
      if (!r.ok) return enabled;
      const j = (await r.json()) as { optOut?: boolean };
      if (typeof j.optOut === 'boolean' && enabled === j.optOut) setEventsEnabled(!j.optOut);
    } catch { /* offline: the phone's choice stays and is tried again later */ }
    return enabled;
  })().finally(() => { syncing = null; });
  return syncing;
}

const beforeSignIn = (i: Item) => i.name === 'onboarding_step' && (i.props?.step === 'welcome' || i.props?.step === 'login');
function arm() { if (!timer && waiting.length) { timer = setTimeout(() => { timer = null; void flush(); }, EVERY_MS); } }

/** Send what is waiting (up to 20). `keepalive` lets the request finish while the page closes. Never throws. */
export async function flush(keepalive = false) {
  if (!enabled || busy || !waiting.length || !token()) return;
  busy = true;
  const batch = waiting.slice(0, BATCH);
  try {
    const r = await fetch(apiUrl('/api/events'), { method: 'POST', keepalive, headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ session, app: APP_VERSION, platform: Capacitor.getPlatform(), events: batch }) });
    if (r.ok || (r.status >= 400 && r.status < 500 && r.status !== 429 && r.status !== 401)) { waiting = waiting.slice(batch.length); fails = 0; }
    else throw new Error(String(r.status));
  } catch {
    if (++fails >= GIVE_UP) { waiting = waiting.slice(batch.length); fails = 0; }
  } finally { busy = false; if (waiting.length >= BATCH && fails === 0) void flush(); else arm(); }
}

/** Log one event. Returns at once; sending happens later in the background. */
export function logEvent(name: EventName, props?: EventProps) {
  try {
    if (!enabled) return;
    const item: Item = { name, ...(props ? { props } : {}) };
    if (!token() && !beforeSignIn(item)) return;                    // nothing is logged for a signed-out visitor, except the first two screens
    if (waiting.length >= MAX_WAITING) waiting.shift();
    waiting.push(item);
    if (waiting.length >= BATCH) void flush(); else arm();
  } catch { /* an event must never break the app */ }
}

// ---- page hide, sign-in and sign-out
let opened = false;
try {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void flush(true); });
  window.addEventListener('pagehide', () => { void flush(true); });
  useStore.subscribe((s, prev) => {
    if (s.token === prev.token) return;
    if (prev.token) { waiting = waiting.filter(beforeSignIn); fails = 0; }          // another account (or none): the old account's events never go out under a new token
    if (s.token) { if (!opened) { opened = true; logEvent('app_opened'); } void flush(); void syncEventsConsent(); }
  });
  if (token() && !opened) { opened = true; setTimeout(() => { logEvent('app_opened'); void syncEventsConsent(); }, 0); }
} catch { /* not a browser */ }

// ---- onboarding steps from the route
const STEP: Record<string, string> = { '/welcome': 'welcome', '/login': 'login', '/language': 'language', '/goal': 'goal', '/permission': 'mic', '/assessment': 'assessment', '/account': 'account', '/companion': 'companion', '/rhythm': 'rhythm', '/identity': 'identity', '/home': 'home' };
const sent = new Set<string>();
/** Put this once inside the router (App.tsx): it logs `onboarding_step` when one of the setup screens (or home) is shown, once per step per app start. */
export function useRouteEvents() {
  const { pathname } = useLocation();
  useEffect(() => {
    const step = STEP[pathname];
    if (!step || sent.has(step)) return;
    sent.add(step);
    logEvent('onboarding_step', { step });
  }, [pathname]);
}
