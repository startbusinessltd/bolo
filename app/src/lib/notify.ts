// Daily "Kai is calling" reminders (FEAT-005, first release). LOCAL ONLY: the phone's own alarm clock rings, nothing is sent to any server.
//
// Safety rules of this file:
//  - nothing here runs at import time; every function is a safe no-op on the web and NEVER throws into the UI;
//  - the notification permission is asked ONLY by requestReminderPermission(), which a screen calls from a user tap;
//  - scheduling never asks for the permission itself (the plugin would, from version 8.3: we check first).
import { useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { companionById } from '@/lib/data';
import { useStore, type Slot } from '@/lib/store';

/** ALL notification and permission wording lives here, in one place, so the Hindi UI work (FEAT-004) can translate it. `{name}` = companion, `{slot}` = the slot word. */
export const NOTIFY_TEXT = {
  title: '{name} is ready to talk',
  body: 'Your {slot} chat is waiting. Two minutes is enough.',
  snoozeBody: 'Ready when you are. Two minutes is enough.',
  /** the word that fills `{slot}` */
  slot: { morning: 'morning', lunch: 'lunch', night: 'night' } as Record<Slot['id'], string>,
  /** one calm line shown on our own screen BEFORE the phone's permission box */
  why: 'Bolo will ask once to show notifications, so {name} can call at the times you choose. Reminders stay on your phone.',
  /** shown inline when the phone has notifications blocked for Bolo (no nagging, the choice stays saved) */
  denied: 'Reminders are off in your phone settings. Your choice is saved here.',
  /** Profile rows */
  smartSub: 'A nudge at the times you chose',
  smartSubRhythm: 'Notify me at these times',
  /** Android notification channel is created by the plugin with its own default name */
} as const;

/** CONTRACT: the shape of one reminder. */
export interface Reminder {
  /** stable number: 5101 morning, 5102 lunch, 5103 night (re-scheduling the same id replaces the old alarm) */
  id: number;
  slot: Slot['id'];
  /** "HH:MM" 24-hour, the phone's LOCAL clock (same string as `store.slots[].time`) */
  time: string;
  hour: number;
  minute: number;
  title: string;
  body: string;
  /** where a tap opens: the incoming-call screen, labelled for this slot */
  route: string;
}

const ID: Record<Slot['id'], number> = { morning: 5101, lunch: 5102, night: 5103 };
const SNOOZE_ID = 5110;
const ALL_IDS = [ID.morning, ID.lunch, ID.night, SNOOZE_ID];
const ASKED_KEY = 'bolo-notify-asked';

export type ReminderPermission = 'granted' | 'denied' | 'prompt' | 'unsupported';

const fill = (s: string, vars: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
const isNative = () => { try { return Capacitor.isNativePlatform(); } catch { return false; } };

/* ---------- pure helpers (exported for tests) ---------- */

/** "08:05" -> {hour:8, minute:5}; anything that is not a real 24-hour time -> null. */
export function parseTime(t: unknown): { hour: number; minute: number } | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(typeof t === 'string' ? t.trim() : '');
  return m ? { hour: Number(m[1]), minute: Number(m[2]) } : null;
}

/** The next moment (strictly after `from`) the phone's local clock shows `time`. Works across midnight, month ends and daylight-saving changes. null for a bad time. */
export function nextFireAt(time: string, from: Date = new Date()): Date | null {
  const p = parseTime(time);
  if (!p) return null;
  const d = new Date(from.getTime());
  d.setHours(p.hour, p.minute, 0, 0);
  if (d.getTime() <= from.getTime()) d.setDate(d.getDate() + 1);
  return d;
}

/** One reminder per ON slot with a valid time (at most 3). */
export function buildReminders(slots: Slot[], companionName: string, text: typeof NOTIFY_TEXT = NOTIFY_TEXT): Reminder[] {
  const out: Reminder[] = [];
  for (const s of slots || []) {
    if (!s || !s.on || !(s.id in ID)) continue;
    const p = parseTime(s.time);
    if (!p || out.some((r) => r.slot === s.id)) continue;
    const vars = { name: companionName, slot: text.slot[s.id] };
    out.push({ id: ID[s.id], slot: s.id, time: s.time, hour: p.hour, minute: p.minute, title: fill(text.title, vars), body: fill(text.body, vars), route: `/call?slot=${s.id}` });
  }
  return out;
}

/* ---------- plugin access (lazy; only on the phone) ---------- */

type Plugin = typeof import('@capacitor/local-notifications').LocalNotifications;
/** Boxed on purpose: a Capacitor plugin is a Proxy that answers `then`, so returning it bare from an async function would hang forever. */
async function plugin(): Promise<{ p: Plugin } | null> {
  if (!isNative()) return null;
  try { const m = await import('@capacitor/local-notifications'); return { p: m.LocalNotifications }; } catch { return null; }
}
const wasAsked = () => { try { return localStorage.getItem(ASKED_KEY) === '1'; } catch { return false; } };
const markAsked = () => { try { localStorage.setItem(ASKED_KEY, '1'); } catch { /* private mode */ } };
const mapPermission = (display: string | undefined): ReminderPermission =>
  display === 'granted' ? 'granted' : display === 'denied' || (wasAsked() && display?.startsWith('prompt')) ? 'denied' : 'prompt';

/* ---------- permission ---------- */

/** Where the phone's notification permission stands. 'unsupported' on the web. Never asks. */
export async function reminderPermission(): Promise<ReminderPermission> {
  const p = (await plugin())?.p;
  if (!p) return 'unsupported';
  try { return mapPermission((await p.checkPermissions()).display); } catch { return 'unsupported'; }
}

/** Ask the phone for permission. Call ONLY from a tap. Asks at most once: after a "no" it just reports 'denied'. On "yes" it schedules the reminders. */
export async function requestReminderPermission(): Promise<ReminderPermission> {
  const p = (await plugin())?.p;
  if (!p) return 'unsupported';
  try {
    const now = mapPermission((await p.checkPermissions()).display);
    if (now !== 'prompt') { if (now === 'granted') void syncReminders(true); return now; }
    markAsked();
    const res = mapPermission((await p.requestPermissions()).display);
    const final: ReminderPermission = res === 'prompt' ? 'denied' : res;   // asked and not granted = no
    if (final === 'granted') void syncReminders(true);
    return final;
  } catch { return 'unsupported'; }
}

/* ---------- scheduling ---------- */

/** Cancel our reminders (the three slot ones and a snooze). Safe on the web. */
export async function cancelAllReminders(): Promise<void> {
  const p = (await plugin())?.p;
  if (!p) return;
  try { await p.cancel({ notifications: ALL_IDS.map((id) => ({ id })) }); } catch { /* nothing to cancel */ }
}

/**
 * Replace our scheduled reminders with one repeating daily notification per ON slot, at the slot time on the phone's local clock.
 * Inexact on purpose (Android `setAndAllowWhileIdle`): no SCHEDULE_EXACT_ALARM permission is needed, and Android may deliver a few minutes late
 * (in battery saver, up to ~10 minutes). Does nothing (returns false) if the permission is not granted: it never asks by itself.
 */
export async function scheduleDailyReminders(slots: Slot[], companionName: string, text: typeof NOTIFY_TEXT = NOTIFY_TEXT): Promise<boolean> {
  const p = (await plugin())?.p;
  if (!p) return false;
  try {
    if (mapPermission((await p.checkPermissions()).display) !== 'granted') return false;
    await cancelAllReminders();
    const list = buildReminders(slots, companionName, text);
    if (!list.length) return true;
    await p.schedule({
      notifications: list.map((r) => ({
        id: r.id, title: r.title, body: r.body,
        schedule: { on: { hour: r.hour, minute: r.minute }, allowWhileIdle: true },   // every day at HH:MM local time
        extra: { route: r.route, slot: r.slot },
      })),
    });
    return true;
  } catch { return false; }
}

/** "Call me in 15 minutes": one one-off reminder. No-op on the web or without permission. */
export async function snoozeReminder(companionName: string, minutes = 15, text: typeof NOTIFY_TEXT = NOTIFY_TEXT): Promise<boolean> {
  const p = (await plugin())?.p;
  if (!p) return false;
  try {
    if (mapPermission((await p.checkPermissions()).display) !== 'granted') return false;
    await p.schedule({ notifications: [{ id: SNOOZE_ID, title: fill(text.title, { name: companionName }), body: text.snoozeBody, schedule: { at: new Date(Date.now() + minutes * 60_000), allowWhileIdle: true }, extra: { route: '/call' } }] });
    return true;
  } catch { return false; }
}

/* ---------- keeping the schedule in step with the store ---------- */

let lastSig = '';
let chain: Promise<void> = Promise.resolve();
let started = false;

function snapshot() {
  const s = useStore.getState();
  const on = !!s.token && !!s.settings.smartReminders;   // signed in + the reminders switch
  return { on, name: companionById(s.companionId).name, slots: on ? s.slots : ([] as Slot[]) };
}

/** Make the phone's alarms match the store right now (slots, the smart-reminders switch, sign-in, companion). Never asks for permission. */
export function syncReminders(force = false): Promise<void> {
  if (!isNative()) return Promise.resolve();
  chain = chain.then(async () => {
    try {
      const { name, slots } = snapshot();
      const sig = JSON.stringify([name, buildReminders(slots, name).map((r) => [r.id, r.time])]);
      if (!force && sig === lastSig) return;
      if (!buildReminders(slots, name).length) { await cancelAllReminders(); lastSig = sig; return; }
      lastSig = (await scheduleDailyReminders(slots, name)) ? sig : '';   // not granted yet: try again next time
    } catch { /* never reaches the UI */ }
  });
  return chain;
}

/**
 * Call ONCE at app start (App.tsx / sync). Reschedules, then keeps the alarms in step whenever slots, the reminders switch,
 * the companion or the sign-in change, and handles taps on a notification. Idempotent, never throws, does not block start-up.
 */
export function startReminders(): void {
  if (started || !isNative()) return;
  started = true;
  void (async () => {
    try {
      const p = (await plugin())?.p;
      await p?.addListener('localNotificationActionPerformed', (a) => openFromNotification(a?.notification?.extra?.route));
    } catch { /* tap handling is optional */ }
  })();
  let timer: number | undefined;
  try { useStore.subscribe(() => { window.clearTimeout(timer); timer = window.setTimeout(() => void syncReminders(), 400); }); } catch { /* ignore */ }
  window.setTimeout(() => void syncReminders(true), 1500);   // after first paint
}

/* ---------- a tap on the notification ---------- */

/** Only the incoming-call screen may be opened from a notification. */
export function safeRoute(route: unknown): string {
  return typeof route === 'string' && /^\/call(\?slot=(morning|lunch|night))?$/.test(route) ? route : '/call';
}

/**
 * Open the incoming-call screen. Works with the app already open or freshly started: waits (up to 10 s) for the start-up splash to
 * finish, only goes if the learner is signed in and set up, and never interrupts a call in progress.
 * Uses the browser history, which React Router's BrowserRouter listens to (no access to the router object is needed).
 */
export function openFromNotification(route?: unknown): void {
  const target = safeRoute(route);
  let tries = 0;
  const attempt = () => {
    try {
      const path = window.location.pathname;
      if (path === '/' && tries++ < 40) { window.setTimeout(attempt, 250); return; }   // splash still deciding where to go
      const s = useStore.getState();
      if (!s.token || !s.onboarded) return;                                              // signed out or not finished setting up: normal flow
      if (path === '/live' || path === '/call') return;                                  // already talking / already ringing
      window.history.pushState(null, '', target);
      window.dispatchEvent(new PopStateEvent('popstate'));
    } catch { /* ignore */ }
  };
  attempt();
}

/* ---------- small hook for the two screens ---------- */

/** [permission, ask]. `ask` must be called from a tap. permission is 'checking' until the phone answers; 'unsupported' on the web. */
export function useReminderPermission(): ['checking' | ReminderPermission, () => Promise<ReminderPermission>] {
  const [perm, setPerm] = useState<'checking' | ReminderPermission>(isNative() ? 'checking' : 'unsupported');
  useEffect(() => { let live = true; void reminderPermission().then((r) => { if (live) setPerm(r); }); return () => { live = false; }; }, []);
  const ask = useCallback(async () => { const r = await requestReminderPermission(); setPerm(r); return r; }, []);
  return [perm, ask];
}
