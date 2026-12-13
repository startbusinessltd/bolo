// The final report (contract 8.5) and the weekly summary. Built ONLY from stored rows (assessments, gates, days, mastery, patterns, history); `source`
// lists the ids it came from (AC-08). `result` is target_reached or not_yet, never "fail"; levels are estimates (G9). The written summary is one AI call
// (1 `lesson` use) that may fail: the report is then complete with summary.state "unavailable" (G6).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { all, fromJson, one, query, toJson } from '../repo/db.js';
import { featureOn } from '../gate.js';
import { addDays, daysBetween, istDay, now } from '../clock.js';
import * as llmDefault from '../llm.js';
import { reportMessages } from '../prompts.js';
import { SKILLS } from '../scoring.js';
import { loadEnrollment, dayStr } from './ctx6.js';
import { levelsOn } from '../levels/config.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DAY_MS = 86400000;
const LONGER = { p20: 'p30', p30: 'p45', p45: null };
const SUMMARY_MAX = 600;
const MAX_STEPS = 3;
let bannedRe = null;
function banned() {
  if (bannedRe) return bannedRe;
  try {
    const b = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'content', 'banned-phrases.json'), 'utf8').replace(/^\uFEFF/, ''));
    bannedRe = { deny: (b.deny || []).map((x) => new RegExp(x, 'i')), allow: (b.allow || []).map((x) => new RegExp(x, 'ig')) };
  } catch { bannedRe = { deny: [/\bfluen/i, /guarantee/i, /certificate/i], allow: [] }; }
  return bannedRe;
}
// the same claims in Hindi, for a summary written in Hindi (the shared list is English)
const BANNED_HI = /धाराप्रवाह|गारंटी|सर्टिफ़िकेट|सर्टिफिकेट|प्रमाण-?पत्र/;
/** True when the text makes a claim the app never makes (fluency, certificate, guarantee ...). */
export function bannedText(s) {
  const b = banned(); let t = String(s);
  for (const a of b.allow) t = t.replace(a, ' ');
  return BANNED_HI.test(t) || b.deny.some((r) => r.test(t));
}

const skillsOf = (sc) => Object.fromEntries(SKILLS.map((s) => [s, typeof sc?.[s] === 'number' ? sc[s] : null]));
const shape = (row) => { const sc = fromJson(row?.scores); return sc && typeof sc.overall === 'number' ? { skills: skillsOf(sc), overall: sc.overall, band: row.band || null } : (sc ? { skills: skillsOf(sc), overall: null, band: row.band || null } : null); };

/** PURE. Longest run of consecutive calendar days in a list of 'YYYY-MM-DD'. */
export function longestRun(days) {
  const d = [...new Set(days)].sort(); let best = 0; let run = 0; let prev = null;
  for (const x of d) { run = prev && daysBetween(prev, x) === 1 ? run + 1 : 1; best = Math.max(best, run); prev = x; }
  return best;
}
/** PURE. 'down' when the last 7 days have fewer occurrences than the 7 before, 'up' when more, else 'flat'. recent = epoch ms list. */
export function trendOf(recent, nowMs) {
  const list = Array.isArray(recent) ? recent : [];
  const a = list.filter((t) => nowMs - t <= 7 * DAY_MS).length; const b = list.filter((t) => nowMs - t > 7 * DAY_MS && nowMs - t <= 14 * DAY_MS).length;
  return a < b ? 'down' : (a > b ? 'up' : 'flat');
}

/** The deterministic part of the report plus its sources. */
async function collect(c) {
  const { e, rules, rel } = c; const id = e.id; const mobile = c.mobile; const nowMs = now();
  const finalA = await one("SELECT * FROM assessments WHERE enrollment_id = ? AND milestone_key = 'final' AND status = 'scored' ORDER BY id DESC LIMIT 1", [id]);
  const initA = e.initial_assessment_id ? await one("SELECT * FROM assessments WHERE id = ? AND mobile = ? AND status IN ('scored','partial')", [e.initial_assessment_id, mobile]) : null;
  const initial = initA ? shape(initA) : null;
  const final = finalA ? shape(finalA) : null;
  const change = initial && final ? Object.fromEntries(SKILLS.map((s) => [s, initial.skills[s] !== null && final.skills[s] !== null ? final.skills[s] - initial.skills[s] : null])) : null;
  const days = await all("SELECT id, completed_at, actual_sec FROM enrollment_days WHERE enrollment_id = ? AND kind = 'program' AND state = 'done'", [id]);
  const minutesTotal = Math.round(days.reduce((a, d) => a + Number(d.actual_sec || 0), 0) / 60);
  const gates = await all('SELECT * FROM enrollment_gates WHERE enrollment_id = ? ORDER BY day_no', [id]);
  const checkpoints = gates.filter((g) => g.gate_key !== 'final' && (!levelsOn() || g.attempts > 0)).map((g) => ({ key: g.gate_key, day: g.day_no, attempts: g.attempts, best: fromJson(g.best), status: g.status }));
  const mast = (await all('SELECT unit_code, mastery FROM topic_mastery WHERE mobile = ? AND lang = ?', [mobile, e.target_lang])).filter((m) => rel.units?.[m.unit_code]);
  const strong = mast.filter((m) => m.mastery > rules.rules.R4.masteryAbove).sort((a, b) => b.mastery - a.mastery).slice(0, 5).map((m) => ({ unit: m.unit_code, mastery: m.mastery }));
  const weak = mast.filter((m) => m.mastery < rules.rules.R2.masteryBelow).sort((a, b) => a.mastery - b.mastery).slice(0, 5).map((m) => ({ unit: m.unit_code, mastery: m.mastery }));
  const pats = (await all('SELECT pattern_key, total, recent FROM learner_error_patterns WHERE mobile = ? AND dismissed = 0 ORDER BY total DESC LIMIT 5', [mobile]))
    .map((p) => ({ key: p.pattern_key, total: p.total, trend: trendOf(fromJson(p.recent), nowMs) }));
  const streak = { daysDone: e.learning_days_done, longest: longestRun(days.map((d) => istDay(new Date(d.completed_at).getTime()))) };
  const hist = await all('SELECT id FROM learner_skill_history WHERE enrollment_id = ? ORDER BY id', [id]);
  const result = finalA ? (finalA.passed ? 'target_reached' : 'not_yet') : null;
  const nextSteps = [];
  for (const w of weak.slice(0, MAX_STEPS)) nextSteps.push({ kind: 'revise_unit', unit: w.unit, reasonKey: 'learning.report.next.revise_unit' });
  if (LONGER[e.program_code] && result !== 'target_reached') nextSteps.push({ kind: 'start_path', program: LONGER[e.program_code], reasonKey: 'learning.report.next.start_path' });
  if (featureOn('exchange')) nextSteps.push({ kind: 'try_exchange', reasonKey: 'learning.report.next.try_exchange' });
  if (featureOn('vision')) nextSteps.push({ kind: 'try_vision', reasonKey: 'learning.report.next.try_vision' });
  const payload = {
    version: 1,
    enrollment: { program: e.program_code, startedOn: dayStr(e.started_on), completedOn: e.completed_at ? istDay(new Date(e.completed_at).getTime()) : null, daysDone: e.learning_days_done, extensionDays: e.extension_days, minutesTotal },
    result, initial, final, change, checkpoints, topics: { strong, weak }, patterns: pats, streak, nextSteps,
    summary: { state: 'unavailable', text: '' }, disclaimer: 'learning.report.estimate_note',
  };
  const source = { assessments: [initA?.id, finalA?.id].filter(Boolean), days: days.map((d) => d.id), history: hist.map((h) => h.id), gates: gates.map((g) => g.gate_key) };
  return { payload, source };
}

function chargeSilent(daily, kind, req) {
  if (!daily || !req) return Promise.resolve({ ok: true });
  return new Promise((resolve) => {
    let settled = false; const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    const fake = { headersSent: false, status() { return this; }, json() { done({ ok: false }); return this; }, setHeader() {}, once() {}, on() {} };
    daily(kind)(req, fake, () => done({ ok: true }));
  });
}

/** The written summary: ok only when the AI answered a string of at most 600 characters without a banned claim. Never throws. */
async function summarise(payload, ctx, explain) {
  const facts = {
    program: payload.enrollment.program, daysDone: payload.enrollment.daysDone, extensionDays: payload.enrollment.extensionDays, result: payload.result,
    initial: payload.initial ? { overall: payload.initial.overall, band: payload.initial.band } : null, final: payload.final ? { overall: payload.final.overall, band: payload.final.band, skills: payload.final.skills } : null,
    change: payload.change, weakUnits: payload.topics.weak.map((w) => w.unit), patterns: payload.patterns.map((p) => p.key),
  };
  const c = await chargeSilent(ctx.daily, 'lesson', ctx.req);
  if (!c.ok) return { state: 'unavailable', text: '' };
  const r = await (ctx.llm || llmDefault).ask({ task: 'generate', json: true, temperature: 0.3, maxTokens: 700, messages: reportMessages(facts, explain) });      // Devanagari needs more tokens than English
  const text = r.ok && typeof r.data?.summary === 'string' ? r.data.summary.trim() : '';
  if (text && text.length <= SUMMARY_MAX && !bannedText(text)) return { state: 'ai', text };
  if (ctx.refundUse && ctx.req) { try { await ctx.refundUse(ctx.req); } catch { /* never breaks a request */ } }
  return { state: 'unavailable', text: '' };
}

async function save(c, payload, source) {
  const ts = new Date(now());
  await query("INSERT INTO learning_reports (enrollment_id, mobile, kind, period_key, status, payload, source, summary_state, created_at, generated_at) VALUES (?,?,'final','','ready',?,?,?,?,?) ON DUPLICATE KEY UPDATE status = 'ready', payload = VALUES(payload), source = VALUES(source), summary_state = VALUES(summary_state), generated_at = VALUES(generated_at)",
    [c.e.id, c.mobile, toJson(payload), toJson(source), payload.summary.state === 'ai' ? 'ai' : 'unavailable', ts, ts]);
}

/** Builds (or rebuilds) the final report of a completed enrollment. ctx = { req, daily, refundUse, llm } from the route (optional). */
export async function buildFinalReport(mobile, enrollmentId, ctx = {}) {
  const c = await loadEnrollment(mobile, enrollmentId);
  const { payload, source } = await collect(c);
  payload.summary = await summarise(payload, ctx, c.explain);
  await save(c, payload, source);
  return payload;
}

/** The final report of the learner's enrollment: { status:'ready', report } | { status:'pending' } (completed but not built yet: built now, without a summary). */
export async function getReport(mobile, id, period = null) {
  const c = await loadEnrollment(mobile, id);
  if (period) return weekly(c, period);
  const row = await one("SELECT payload, status FROM learning_reports WHERE enrollment_id = ? AND kind = 'final' AND period_key = ''", [id]);
  if (row?.status === 'ready') return { ready: true, report: fromJson(row.payload) };
  if (c.e.status !== 'completed') return { ready: false, none: true };
  const { payload, source } = await collect(c);
  await save(c, payload, source);
  return { ready: true, report: payload };
}

/** POST report/refresh: only the written summary is rebuilt (1 lesson use, counted by the route's usage check). */
export async function refreshSummary(mobile, id, ctx) {
  const c = await loadEnrollment(mobile, id);
  const row = await one("SELECT payload, source FROM learning_reports WHERE enrollment_id = ? AND kind = 'final' AND period_key = '' AND status = 'ready'", [id]);
  if (!row) return null;
  const payload = fromJson(row.payload);
  payload.summary = await summarise(payload, ctx, c.explain);
  await save(c, payload, fromJson(row.source));
  return payload;
}

// ---------------------------------------------------------------- weekly summary (w1, w2 ...) of a weekly review day (or stage day) that is done
async function weekly(c, period) {
  const { e, program } = c;
  const m = /^w([1-9])$/.exec(period);
  const reviewDays = program.weeklyReviewDays || [];
  const day = m ? reviewDays[Number(m[1]) - 1] : null;
  if (!day) return { ready: false, none: true };
  const row = await one("SELECT payload FROM learning_reports WHERE enrollment_id = ? AND kind = 'weekly' AND period_key = ?", [e.id, period]);
  if (row) return { ready: true, report: fromJson(row.payload) };
  const d = await one("SELECT state FROM enrollment_days WHERE enrollment_id = ? AND day_no = ? AND kind = 'program'", [e.id, day]);
  if (!d || d.state !== 'done') return { ready: false, none: true };
  const from = Number(m[1]) === 1 ? 1 : reviewDays[Number(m[1]) - 2] + 1;
  const done = Number((await one("SELECT COUNT(*) AS n FROM enrollment_days WHERE enrollment_id = ? AND kind = 'program' AND state = 'done' AND day_no BETWEEN ? AND ?", [e.id, from, day]))?.n || 0);
  const hist = await all('SELECT skills, overall, source FROM learner_skill_history WHERE enrollment_id = ? ORDER BY id', [e.id]);
  const first = hist[0] ? fromJson(hist[0].skills) : null; const last = hist.length ? fromJson(hist[hist.length - 1].skills) : null;
  const mast = (await all('SELECT unit_code, mastery FROM topic_mastery WHERE mobile = ? AND lang = ? ORDER BY mastery LIMIT 3', [c.mobile, e.target_lang])).map((x) => ({ unit: x.unit_code, mastery: x.mastery }));
  const due = Number((await one('SELECT COUNT(*) AS n FROM revision_items WHERE mobile = ? AND lang = ? AND due_ms <= ?', [c.mobile, e.target_lang, now()]))?.n || 0);
  const payload = { version: 1, kind: 'weekly', period, enrollment: { program: e.program_code, fromDay: from, toDay: day, daysDone: done }, skills: last ? skillsOf(last) : null, change: first && last ? Object.fromEntries(SKILLS.map((s) => [s, typeof first[s] === 'number' && typeof last[s] === 'number' ? last[s] - first[s] : null])) : null, weakUnits: mast, revisionDue: due, disclaimer: 'learning.report.estimate_note' };
  const ts = new Date(now());
  await query("INSERT IGNORE INTO learning_reports (enrollment_id, mobile, kind, period_key, status, payload, source, summary_state, created_at, generated_at) VALUES (?,?,'weekly',?,'ready',?,NULL,'none',?,?)", [e.id, c.mobile, period, toJson(payload), ts, ts]);
  return { ready: true, report: payload };
}
