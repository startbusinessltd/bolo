// Smart reminders (FEAT-005 v2, docs/features/FEAT-005-notifications.md section 14). LOCAL ONLY: the phone's own alarm clock rings,
// nothing is sent to any server.
//
// What is scheduled (all one-off notifications, rebuilt on app start, resume, pause and every practice):
//  - a reminder at the learner's time (chosen in Profile, else learned from recent practice, else 19:00) on the days
//    1, 2, 3, 5, 7 and 14 after the last practice, then NOTHING until they practise again (the re-engagement ladder);
//  - "streak at risk" at 20:00 on the day after a practice, if the streak is above 0 and the streak reminder is on;
//  - at most 2 a day, never in quiet hours (22:00-07:00), and for a minor (13-17) nothing after 20:30 and no streak wording.
//
// Safety rules of this file:
//  - nothing here runs at import time; every function is a safe no-op on the web and NEVER throws into the UI;
//  - the notification permission is asked ONLY by requestReminderPermission(), which a screen calls from a user tap;
//  - scheduling never asks for the permission itself (the plugin would, from version 8.3: we check first).
import { useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { companionById } from '@/lib/data';
import { useStore, type Slot } from '@/lib/store';
import { KIND_VARS, fillLine, pickLine, reminderLang, type ReminderKind, type ReminderLang } from '@/lib/reminderText';

/** ALL notification and permission wording lives here, in one place, so the Hindi UI work (FEAT-004) can translate it. `{name}` = companion, `{slot}` = the slot word. */
export const NOTIFY_TEXT = {
  title: '{name} is ready to talk',
  body: 'Your {slot} chat is waiting. Two minutes is enough.',
  snoozeBody: 'Ready when you are. Two minutes is enough.',
  /** the word that fills `{slot}` */
  slot: { morning: 'morning', lunch: 'lunch', night: 'night' } as Record<Slot['id'], string>,
  /** one calm line shown on our own screen BEFORE the phone's permission box */
  why: 'Bolo will ask once to show notifications, so {name} can send a short nudge at your practice time. Reminders stay on your phone.',
  /** shown inline when the phone has notifications blocked for Bolo (no nagging, the choice stays saved) */
  denied: 'Reminders are off in your phone settings. Your choice is saved here.',
  /** Profile rows */
  smartSub: 'A short nudge at your practice time',
  /** Rhythm (onboarding): the call slots above do NOT set the reminder time (FEAT-005 v2): Profile does, or it is learned */
  smartRhythm: 'Reminders: a nudge at your practice time',
  smartSubRhythm: 'Set the time in Settings, or Bolo learns it from when you practise',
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
/** v2 one-off reminders use 5200 + n (at most PLAN_MAX of them); 5101-5103 are the v1 repeating alarms, cancelled on every sync. */
const PLAN_BASE = 5200;
const PLAN_MAX = 16;
const PLAN_IDS = Array.from({ length: PLAN_MAX }, (_, i) => PLAN_BASE + i);
const OURS = [ID.morning, ID.lunch, ID.night, ...PLAN_IDS];
const ALL_IDS = [...OURS, SNOOZE_ID];
const ANCHOR_KEY = 'bolo-remind-anchor';
const SENT_KEY = 'bolo-remind-sent';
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

/* ---------- v2 plan: pure rules (exported for tests; `now` is a parameter so a fake clock can drive them) ---------- */

/** Days after the last practice that get a reminder. After the last one: nothing, until they practise again. */
export const LADDER = [1, 2, 3, 5, 7, 14] as const;
export const DEFAULT_TIME = '19:00';
export const RISK_TIME = '20:00';
export const MAX_PER_DAY = 2;
/** Quiet hours 22:00-07:00: the earliest and the latest minute of the day a reminder may ring. A minor: nothing after 20:30. */
export const EARLIEST = 7 * 60;
export const LATEST = 21 * 60 + 30;
export const LATEST_MINOR = 20 * 60 + 30;

export interface PlanInput {
  /** the fake-able clock (ms) */
  now: number;
  /** signed in and the reminders switch is on */
  on: boolean;
  /** the 20:00 streak reminder switch */
  streakOn: boolean;
  /** last practice day on this phone, the store's "Y-M-D" key ('' = never practised) */
  lastActiveDay: string;
  /** used instead of lastActiveDay when the learner never practised (the day reminders were first set up) */
  anchorDay?: string;
  /** the real streak the app shows */
  streak: number;
  /** chosen "HH:MM" ('' = learn it) */
  time: string;
  /** recent practice start times (ms) */
  practiceTimes: number[];
  minor: boolean;
  name: string;
  lang: ReminderLang;
  /** id of the message shown last (never repeated straight after) */
  prevTextId?: string;
}
export interface Planned { id: number; at: Date; kind: ReminderKind; day: number; textId: string; title: string; body: string; }

const keyOf = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
/** The store's "Y-M-D" day key as a local midnight, or null. */
export function dayStart(key: string): Date | null {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(key || '');
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}
const midnight = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d; };
/** Whole calendar days from a to b (local midnights; daylight-saving safe). */
const daysBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 86400000);
const toMin = (t: string) => { const p = parseTime(t); return p ? p.hour * 60 + p.minute : null; };
const toHHMM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** A time moved out of quiet hours (and after 20:30 for a minor): earlier than 07:00 -> 07:00, later than the latest -> the latest. */
export function clampTime(time: string, minor: boolean): string {
  const m = toMin(time);
  if (m === null) return clampTime(DEFAULT_TIME, minor);
  return toHHMM(Math.min(minor ? LATEST_MINOR : LATEST, Math.max(EARLIEST, m)));
}

/**
 * The learner's usual practice time: the median start time of their practice in the last 14 days, rounded down to the
 * quarter hour. Needs at least 3 practices, else null (the caller uses 19:00).
 */
export function learnedTime(times: number[], now: number): string | null {
  const recent = (Array.isArray(times) ? times : []).filter((t) => typeof t === 'number' && Number.isFinite(t) && t <= now && now - t <= 14 * 86400000);
  if (recent.length < 3) return null;
  const mins = recent.map((t) => { const d = new Date(t); return d.getHours() * 60 + d.getMinutes(); }).sort((a, b) => a - b);
  const mid = mins.length % 2 ? mins[(mins.length - 1) / 2] : Math.floor((mins[mins.length / 2 - 1] + mins[mins.length / 2]) / 2);
  return toHHMM(Math.floor(mid / 15) * 15);
}

/** The time the daily reminder rings: chosen, else learned, else 19:00; always outside quiet hours. */
export function reminderTime(input: Pick<PlanInput, 'time' | 'practiceTimes' | 'now' | 'minor'>): string {
  const chosen = parseTime(input.time) ? input.time.trim() : '';
  return clampTime(chosen || learnedTime(input.practiceTimes, input.now) || DEFAULT_TIME, input.minor);
}

/** True when the Date's local time is allowed (outside quiet hours; a minor: not after 20:30). */
export function allowedAt(d: Date, minor: boolean): boolean {
  const m = d.getHours() * 60 + d.getMinutes();
  return m >= EARLIEST && m <= (minor ? LATEST_MINOR : LATEST);
}

/**
 * Every reminder to schedule from `now` on (sorted by time, ids 5200+). Empty when reminders are off.
 * The ladder counts from the last practice day; a learner who practised today gets nothing more today.
 */
export function planReminders(input: PlanInput): Planned[] {
  if (!input.on) return [];
  const now = input.now;
  const last = dayStart(input.lastActiveDay) || dayStart(input.anchorDay || '') || midnight(now);
  const time = reminderTime(input);
  const [dh, dm] = time.split(':').map(Number);
  const [rh, rm] = RISK_TIME.split(':').map(Number);
  const streak = Math.max(0, Math.floor(Number(input.streak) || 0));
  const raw: { at: Date; kind: ReminderKind; day: number }[] = [];
  for (const k of LADDER) {
    const day = new Date(last.getFullYear(), last.getMonth(), last.getDate() + k);
    const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), dh, dm, 0, 0);
    const risk = k === 1 && streak > 0 && input.streakOn ? new Date(day.getFullYear(), day.getMonth(), day.getDate(), rh, rm, 0, 0) : null;
    // the daily one is dropped when the 20:00 one is within the hour: one nudge, not two in a row
    const keepDaily = !risk || Math.abs(at.getTime() - risk.getTime()) >= 3600000;
    if (keepDaily) raw.push({ at, kind: k === 1 ? 'daily' : k === 14 ? 'last' : 'comeback', day: k });
    // a minor gets the evening nudge without streak wording (FEAT-007: no streak pressure)
    if (risk) raw.push({ at: risk, kind: input.minor ? 'daily' : 'risk', day: k });
  }
  const perDay = new Map<string, number>();
  const kept = raw
    .filter((r) => r.at.getTime() > now && allowedAt(r.at, input.minor))
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .filter((r) => { const k = keyOf(r.at); const n = perDay.get(k) || 0; if (n >= MAX_PER_DAY) return false; perDay.set(k, n + 1); return true; })
    .slice(0, PLAN_MAX);
  let prev = input.prevTextId || '';
  return kept.map((r, i) => {
    const seed = Math.floor(midnight(r.at.getTime()).getTime() / 86400000) + i;
    const line = pickLine(r.kind, input.lang, seed, prev);
    prev = line.id;
    const all: Record<string, string | number> = { name: input.name, streak, next: streak + 1, days: r.day };
    const vars = Object.fromEntries(KIND_VARS[r.kind].map((k) => [k, all[k]]));
    const { title, body } = fillLine(line, vars);
    return { id: PLAN_BASE + i, at: r.at, kind: r.kind, day: r.day, textId: line.id, title, body };
  });
}

/* ---------- scheduling ---------- */

/** Cancel ALL our reminders (the plan, the old v1 alarms and a snooze). Safe on the web. Used when reminders are switched off or the learner signs out. */
export async function cancelAllReminders(): Promise<void> {
  const p = (await plugin())?.p;
  if (!p) return;
  try { await p.cancel({ notifications: ALL_IDS.map((id) => ({ id })) }); } catch { /* nothing to cancel */ }
}

const readJson = <T>(k: string, d: T): T => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v ?? d; } catch { return d; } };
const writeJson = (k: string, v: unknown) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

/** The message most recently delivered by an earlier schedule (the one with the latest time already past), so it is not repeated next. */
function lastSentText(now: number): string {
  const sent = readJson<[number, string][]>(SENT_KEY, []);
  let best: [number, string] | null = null;
  for (const x of Array.isArray(sent) ? sent : []) if (Array.isArray(x) && typeof x[0] === 'number' && x[0] <= now && (!best || x[0] > best[0])) best = [x[0], String(x[1])];
  return best ? best[1] : '';
}

/** The plan for the store as it is now (`now` can be faked by tests). */
export function planFromStore(now = Date.now()): Planned[] {
  const s = useStore.getState();
  const on = !!s.token && !!s.settings.smartReminders;
  if (!on) return [];
  let anchor = '';
  if (!s.lastActiveDay) {
    anchor = readJson<string>(ANCHOR_KEY, '');
    if (!dayStart(anchor)) { anchor = keyOf(new Date(now)); writeJson(ANCHOR_KEY, anchor); }
  }
  return planReminders({
    now, on, streakOn: s.settings.streakReminder !== false, lastActiveDay: s.lastActiveDay, anchorDay: anchor,
    streak: s.streak, time: typeof s.settings.remindTime === 'string' ? s.settings.remindTime : '', practiceTimes: s.practiceTimes,
    minor: s.ageGate && s.ageBand === '13-17', name: companionById(s.companionId).name, lang: reminderLang(s.explainLang), prevTextId: lastSentText(now),
  });
}

async function schedulePlan(list: Planned[]): Promise<boolean> {
  const p = (await plugin())?.p;
  if (!p) return false;
  try {
    if (mapPermission((await p.checkPermissions()).display) !== 'granted') return false;
    await p.cancel({ notifications: OURS.map((id) => ({ id })) });            // the snooze the learner asked for stays
    if (list.length) {
      await p.schedule({
        notifications: list.map((r) => ({
          id: r.id, title: r.title, body: r.body,
          schedule: { at: r.at, allowWhileIdle: true },                       // inexact on purpose: no exact-alarm permission
          extra: { route: '/call', kind: r.kind },
        })),
      });
    }
    writeJson(SENT_KEY, list.map((r) => [r.at.getTime(), r.textId]));
    return true;
  } catch { return false; }
}

/** Legacy name (v1): now rebuilds the v2 plan from the store. false on the web or without permission. */
export async function scheduleDailyReminders(_slots?: Slot[], _companionName?: string, _text?: typeof NOTIFY_TEXT): Promise<boolean> {
  if (!(await plugin())) return false;
  return schedulePlan(planFromStore());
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

/**
 * Make the phone's alarms match the store right now: the reminders switch, sign-in, practice, streak, time, companion,
 * language and age. Off or signed out = everything of ours is cancelled. Never asks for permission.
 */
export function syncReminders(force = false): Promise<void> {
  if (!isNative()) return Promise.resolve();
  chain = chain.then(async () => {
    try {
      const s = useStore.getState();
      if (!s.token || !s.settings.smartReminders) {
        if (force || lastSig !== 'off') { await cancelAllReminders(); if (!s.token) writeJson(ANCHOR_KEY, null); }
        lastSig = 'off';
        return;
      }
      const list = planFromStore();
      const sig = JSON.stringify(list.map((r) => [r.id, r.at.getTime(), r.title, r.body]));
      if (!force && sig === lastSig) return;
      lastSig = (await schedulePlan(list)) ? sig : '';                          // not granted yet: try again next time
    } catch { /* never reaches the UI */ }
  });
  return chain;
}

/**
 * Call ONCE at app start (App.tsx). Reschedules, then keeps the alarms in step whenever the store changes (practice,
 * settings, sign-in) and when the app comes back to the front or goes to the background (a new day), and handles taps
 * on a notification. Idempotent, never throws, does not block start-up.
 */
export function startReminders(): void {
  if (started || !isNative()) return;
  started = true;
  void (async () => {
    try {
      const p = (await plugin())?.p;
      await p?.addListener('localNotificationActionPerformed', (a) => openFromNotification(a?.notification?.extra?.route));
    } catch { /* tap handling is optional */ }
    try {
      const { App } = await import('@capacitor/app');
      await App.addListener('appStateChange', () => void syncReminders(true));   // open or close: the day may have changed
    } catch { /* optional */ }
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
