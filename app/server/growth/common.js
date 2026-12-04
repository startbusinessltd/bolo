// Phase 4 (growth) shared pieces: the switches and the age check every growth route uses.
//
// Switches (server .env, read on every request, default OFF so a deploy changes nothing until the owner turns them on):
//   CERTS=1    FEAT-030 level certificate (/api/cert*, /c/:id)
//   TRACKS=1   FEAT-031 IELTS band estimate (/api/track/band); the track pages in the app work from local history
//   FRIENDS=1  FEAT-032 friends, shared streaks, joint quest (/api/friends*, /f/:code)
// GET /api/growth answers { certs, tracks, friends } so the app shows only what is on (an older server: 404 = all off).
import { guardCode } from '../age.js';

const truthy = (v) => ['1', 'on', 'true', 'yes'].includes(String(v ?? '').trim().toLowerCase());
export const switchOn = (name) => truthy(process.env[name]);
export const growthFlags = () => ({ certs: switchOn('CERTS'), tracks: switchOn('TRACKS'), friends: switchOn('FRIENDS') });

/** Middleware: 404 while the switch is off (the route does not exist for the app). */
export const needSwitch = (name) => (req, res, next) => (switchOn(name) ? next() : res.status(404).json({ error: 'NOT_FOUND' }));

/**
 * Middleware after requireAuth: the FEAT-007 guard for growth routes (a 13-17 account without a parent's consent,
 * an under-13 account being erased, or an unanswered age when AGE_REQUIRE_KNOWN=1). With AGE_GATE off guardCode answers
 * null from the band '' (nothing stored), so it never blocks.
 */
export function ageOk(req, res, next) {
  const why = req.user?.mobile ? guardCode(req.user.mobile) : null;
  if (why) return res.status(403).json({ error: why });
  next();
}

/** The public address used in shared links (certificate check, friend invite). */
export const publicUrl = () => String(process.env.PUBLIC_URL || 'https://bolo.bsoft.ltd').trim().replace(/\/+$/, '');

/** Random code from an alphabet without look-alike characters (no 0/O, 1/I/L). */
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function randomCode(len, rand) {
  const bytes = rand(len);
  let s = '';
  for (let i = 0; i < len; i++) s += ALPHA[bytes[i] % ALPHA.length];
  return s;
}
export const CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]+$/;
/** A code as typed or scanned: upper case, dashes and spaces removed. */
export const normCode = (v) => String(v ?? '').toUpperCase().replace(/[\s-]/g, '').slice(0, 20);

export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
