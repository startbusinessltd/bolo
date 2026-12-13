// Level plans, screens (docs/features/level-progression-CONTRACT.md) in headless Chrome at 360 px, Hindi and English, against the real server and MySQL.
//   node qa/v20-ui-levels.mjs [--env-file <MySQL settings file>] [--shots <dir>] [--lang hi|en]
// Server on 8920, Vite on 8921, a local fake speech-to-text on 8925, a throwaway bolo_test_* database, the stub AI, no .env, no voice server.
// The microphone is Chrome's fake device playing a generated burst of noise, so spoken turns go through the real recorder and are counted.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { APP, argOf, call, connectAdmin, dropAll, runner, signIn, sleep, stopAll } from './_v19-lib.mjs';
import { FIXTURE, adult, learningDb, learningServer } from './_v19-seed.mjs';
import { loadBank } from './_v19-m6.mjs';

const { check, section, summary } = runner('v20-ui-levels');
const API = 8920; const WEB_PORT = 8921; const STT = 8925; const WEB = `http://127.0.0.1:${WEB_PORT}`;
const SHOTS = argOf('--shots') || fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-levels-'));
fs.mkdirSync(SHOTS, { recursive: true });
const LANGS = argOf('--lang') ? [argOf('--lang')] : ['hi', 'en'];
const SPOKEN = 'I go to the market every morning with my mother';
let heard = SPOKEN;                    // what the fake speech-to-text "hears" next
let n = 0; const rid = (p = 'r') => `${p}-${Date.now().toString(36)}-${String(++n).padStart(4, '0')}`;
const bank = loadBank();
const answers = new Map();             // exercise answers from the fixture (the phone never gets them)
for (const f of fs.readdirSync(path.join(FIXTURE, 'units', 'en'))) {
  const u = JSON.parse(fs.readFileSync(path.join(FIXTURE, 'units', 'en', f), 'utf8'));
  for (const x of u.exercises || []) answers.set(x.id, { kind: x.kind, answer: x.answer, n: (x.pairs || x.tokens || []).length });
  for (const s of u.listening || []) for (const q of s.questions || []) answers.set(q.id, { kind: 'listen_q', answer: q.answer });
}

/** 3 s of syllable-like noise, 4 s of silence; Chrome loops it as the microphone. */
function fakeVoice(file) {
  const rate = 16000; const len = rate * 7; const data = Buffer.alloc(len * 2);
  let seed = 7;
  for (let i = 0; i < len; i++) {
    seed = (seed * 16807) % 2147483647;
    const t = i / rate;
    const v = t < 3 ? (0.35 * Math.sin(2 * Math.PI * 220 * t) + 0.3 * Math.sin(2 * Math.PI * 700 * t) + 0.25 * (seed / 1073741824 - 1)) * (0.55 + 0.45 * Math.sin(2 * Math.PI * 4 * t)) : 0;
    data.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(v * 24000))), i * 2);
  }
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([head, data]));
}

let s = null; let browser = null; let vite = null;
const stt = http.createServer((req, res) => {
  req.resume();
  req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    const words = heard.split(/\s+/).map((w, i) => ({ word: w, start: i * 0.3, end: i * 0.3 + 0.25, probability: 0.97 }));
    res.end(JSON.stringify({ text: heard, words }));
  });
});

// ---------------------------------------------------------------- page helpers
const VIS = `x => !x.closest('[aria-hidden="true"]')`;
const q1 = (page, sel, fn, arg) => page.evaluate((sel, vis, fn, arg) => { const e = [...document.querySelectorAll(sel)].filter(eval(vis)).pop(); return e ? eval(fn)(e, arg) : null; }, sel, VIS, fn, arg);
const text = (page, sel) => q1(page, sel, '(e) => e.textContent.trim()');
const attr = (page, sel, name) => q1(page, sel, '(e, a) => e.getAttribute(a)', name);
const count = (page, sel) => page.evaluate((sel, vis) => [...document.querySelectorAll(sel)].filter(eval(vis)).length, sel, VIS);
const has = async (page, sel) => (await count(page, sel)) > 0;
const where = (page) => page.evaluate(() => location.pathname);
const mainText = async (page) => ((await text(page, 'main')) || '').slice(0, 260);
async function waitFor(fn, ms = 20000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(150); } return fn(); }
const see = (page, sel, ms) => waitFor(() => has(page, sel), ms);
async function tap(page, sel, wait = 15000) {
  const ok = await waitFor(() => q1(page, sel, '(e) => { if (e.disabled) return false; e.scrollIntoView({ block: "center" }); e.click(); return true; }'), wait);
  if (!ok) throw new Error(`nothing to tap: ${sel} at ${await where(page)}: ${await mainText(page)}`);
  await sleep(250);
}
const open = (page, p) => page.goto(`${WEB}${p}`, { waitUntil: 'domcontentloaded' });

const errors = [];
async function phone(seed) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 360, height: 780, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await ctx.overridePermissions(WEB, ['microphone']);
  if (seed) await page.evaluateOnNewDocument((v) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('bolo-v1', JSON.stringify({ state: v, version: 0 })); sessionStorage.setItem('seeded', '1'); } }, seed);
  await page.setRequestInterception(true);                    // no voice server in this test: the phone's own voice path
  page.on('request', (r) => { if (/\/api\/tts/.test(r.url())) r.respond({ status: 503, contentType: 'application/json', body: '{"error":"TTS_DOWN","fallback":true}' }).catch(() => {}); else r.continue().catch(() => {}); });
  page.on('pageerror', (e) => errors.push(`${page.url().replace(WEB, '')} ${String(e.message).slice(0, 200)}`));
  return { ctx, page };
}
const seedFor = (a, lang) => ({ token: a.token, phone: a.mobile, guest: false, onboarded: true, onboardAt: '', xpImported: true, learnLang: 'en', explainLang: lang, uiLang: lang, companionId: 'kai', name: 'Asha Verma', ageGate: true, ageBand: '18+', sessions: [{ id: 'v20', date: Date.now() - 86400000, seconds: 90, companionId: 'kai', topic: 'Warm-up chat', kind: 'chat', transcript: [], xp: 10 }] });

// Latin words a Hindi screen may show: names and terms people keep in English.
const LATIN_OK = /^(bolo|connect|kai|xp|ai|ok|asha|verma)$/i;
/** Overflow, raw keys, wrong-script app text of the screen in front; also a screenshot. Lesson words being learned are left out, and lesson day titles (the mini fixture has them in English only). */
async function look(page, lang, name) {
  await sleep(500);
  const seen = await page.evaluate(() => {
    const texts = [];
    const root = document.querySelector('main') || document.body;
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) { const e = t.parentElement; if (!e || e.closest('[aria-hidden="true"],script,style,[data-testid=revision-items],[data-testid=level-day] .line-clamp-2') || !e.getClientRects().length) continue; const v = t.textContent.trim(); if (v) texts.push(v); }
    for (const e of root.querySelectorAll('[aria-label],[placeholder]')) { if (e.closest('[aria-hidden="true"],[data-testid=revision-items]')) continue; texts.push(e.getAttribute('aria-label') || e.getAttribute('placeholder') || ''); }
    const W = window.innerWidth;
    const wide = [...document.querySelectorAll('main *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && !e.closest('[aria-hidden="true"]') && (r.right > W + 1 || r.left < -1); }).map((e) => `${e.tagName} ${String(e.className).slice(0, 40)}`);
    return { texts, wide: wide.slice(0, 3), page: document.documentElement.scrollWidth - W };
  });
  await page.screenshot({ path: path.join(SHOTS, `${lang}-${name}.png`), fullPage: true });
  const raw = seen.texts.filter((t) => /\b(learning|engage)\.[a-z]+[\w.]*|\{[a-z]+\}|\bundefined\b|\bNaN\b|\[object/i.test(t));
  const wrong = lang === 'hi' ? seen.texts.filter((t) => (t.match(/[A-Za-z][A-Za-z']+/g) || []).some((w) => !LATIN_OK.test(w))) : seen.texts.filter((t) => /[\u0900-\u097F]/.test(t));
  check(`[${lang}] ${name}: no sideways overflow`, seen.page <= 1 && !seen.wide.length, [seen.page, seen.wide]);
  check(`[${lang}] ${name}: no raw keys or holes`, !raw.length, raw.slice(0, 4));
  check(`[${lang}] ${name}: no wrong-script text`, !wrong.length, [...new Set(wrong)].slice(0, 8));
}

// ---------------------------------------------------------------- driving a lesson block through the screens
/** Records one answer with the fake microphone and uses it. */
async function speakOnce(page) {
  await tap(page, '[data-testid=mic]');
  if (!(await see(page, '[data-testid=use-answer]', 25000))) throw new Error(`no transcript: ${await text(page, '[data-voice]')} ${await mainText(page)}`);
  await tap(page, '[data-testid=use-answer]');
}
async function chat(page) {
  let turns = 0;
  for (; turns < 14; turns++) {
    const c = (await text(page, '[data-testid=spoken-counted]')) || '';
    const m = c.match(/\d+/g);
    if (m && m[0] === m[1]) break;                              // "6 of 6", in either word order
    if (!(await has(page, '[data-testid=mic]'))) break;
    const before = await attr(page, '[data-chat]', 'data-turns');
    await speakOnce(page);
    if (!(await waitFor(async () => (await attr(page, '[data-chat]', 'data-turns')) !== before, 20000))) throw new Error(`turn not answered: ${await mainText(page)}`);
    await sleep(300);
  }
  return { turns, counted: await text(page, '[data-testid=spoken-counted]') };
}
async function drive(page) {
  let out = {};
  await waitFor(async () => (await has(page, '[data-state=running]')) || (await has(page, '[data-state=closed]')) || (await has(page, '[data-state=level-locked]')), 30000);
  for (let step = 0; step < 250; step++) {
    if (await has(page, '[data-state=result]') || await has(page, '[data-state=save-fail]') || await has(page, '[data-state=closed]')) return out;
    if (await has(page, '[data-chat]')) { out = await chat(page); await tap(page, '[data-testid=finish-block]'); await see(page, '[data-state=result]', 30000); return out; }
    if (await has(page, '[data-testid=card-next]')) { await tap(page, '[data-testid=card-next]'); continue; }
    if (await has(page, '[data-testid=pattern-next]')) { await tap(page, '[data-testid=pattern-next]'); continue; }
    if (await has(page, '[data-testid=feedback]')) { if (await has(page, '[data-testid=ex-next]')) await tap(page, '[data-testid=ex-next]'); else await sleep(200); continue; }
    if (await has(page, '[data-exercise]')) {
      const id = await attr(page, '[data-exercise]', 'data-exercise'); const kind = await attr(page, '[data-exercise]', 'data-kind'); const a = answers.get(id);
      if (kind === 'order_words') { for (const k of a.answer) await tap(page, `[data-testid=tok-${k}]`); await tap(page, '[data-testid=ex-check]'); }
      else if (kind === 'match_pairs') { for (let k = 0; k < a.n; k++) { await tap(page, `[data-testid=pair-l-${k}]`); await tap(page, `[data-testid=pair-r-${k}]`); } }
      else if (['say_it', 'read_aloud'].includes(kind)) await tap(page, '[data-testid=ex-skip]');
      else { await tap(page, `[data-testid=opt-${a.answer}]`); await tap(page, '[data-testid=ex-check]'); }
      await see(page, '[data-testid=feedback]', 15000);
      continue;
    }
    if (await has(page, '[data-testid=ex-finish]')) { await tap(page, '[data-testid=ex-finish]'); continue; }
    if (await has(page, '[data-testid=play]')) { await tap(page, '[data-testid=play]'); await waitFor(async () => (await has(page, '[data-exercise]')) || (await has(page, '[data-testid=ex-finish]')), 30000); continue; }
    await sleep(300);
  }
  throw new Error(`block did not end: ${await mainText(page)}`);
}

// ---------------------------------------------------------------- the rest of a level through the API
function apiHelpers(u) {
  // the API part is faster than a person: wait out the per-minute limits (40 tutor turns a minute)
  const post = async (url, body) => { let r; for (let i = 0; i < 4; i++) { r = await call(s, u.token, 'POST', url, body); if (r.status !== 429) break; await sleep((Number(r.json.retryIn) || 60) * 1000 + 500); } return r; };
  const get = (url) => call(s, u.token, 'GET', url);
  const bodyFor = (x) => (x.kind === 'order_words' ? { order: x.tokens.map((_, i) => i) } : x.kind === 'match_pairs' ? { matched: { correct: x.pairs.length, total: x.pairs.length } } : ['say_it', 'read_aloud'].includes(x.kind) ? { pron: { score: 80 } } : { choice: 0 });
  const wholeDay = async (id, seq) => {
    const url = `/api/enrollments/${id}/days/${seq}`;
    const st = await post(`${url}/start`, { minutesToday: 60 });
    if (st.status !== 200) throw new Error(`day ${seq} start ${st.status} ${st.raw.slice(0, 200)}`);
    for (const b of st.json.blocks) {
      if (!['vocab', 'listening', 'grammar', 'speaking', 'roleplay'].includes(b.key) || b.state === 'done') continue;
      const open1 = await post(`${url}/blocks/${b.key}/start`, { clientRequestId: rid('b') });
      if (open1.status !== 200) continue;
      if (['speaking', 'roleplay'].includes(b.key)) {
        let r; let k = 0;
        do { r = await post(`${url}/blocks/${b.key}/tutor/turn`, { clientRequestId: rid('t'), turn: { text: SPOKEN, speech: { words: 10, speechMs: 6000, pauses: 1, durationMs: 9000 } }, history: [] }); k++; } while (r.status === 200 && !r.json.blockDone && k < 16);
      } else {
        const c = open1.json.content;
        for (const x of [...(c.exercises || []), ...(c.scripts || []).flatMap((y) => y.questions)]) await post(`${url}/blocks/${b.key}/answer`, { exerciseId: x.id, ...bodyFor(x) });
      }
      await post(`${url}/blocks/${b.key}/complete`, { clientRequestId: rid('c'), metrics: { actualSec: 120 } });
    }
  };
  const levels = async (id, lang) => (await get(`/api/enrollments/${id}/levels?uiLang=${lang}`)).json;
  return { post, get, wholeDay, levels };
}

/** The checkpoint on screen. right = every choice right and every speaking question really spoken. */
async function checkpoint(page, right) {
  await tap(page, '[data-testid=cp-start]');
  const kinds = {};
  for (let k = 0; k < 40; k++) {
    await waitFor(async () => (await has(page, '[data-state=asking]')) || (await has(page, '[data-state=result]')), 30000);
    if (await has(page, '[data-state=result]')) return kinds;
    if (!(await has(page, '[data-state=asking]'))) throw new Error(`checkpoint stuck: ${await mainText(page)}`);
    const code = await attr(page, '[data-code]', 'data-code'); const kind = await attr(page, '[data-code]', 'data-kind'); const b = bank.get(code);
    kinds[kind] = (kinds[kind] || 0) + 1;
    if (['listen_mcq', 'vocab_mcq', 'grammar_gap'].includes(kind)) { await tap(page, `[data-testid=opt-${right ? b.answer : (b.answer + 1) % b.options.length}]`); await tap(page, '[data-testid=answer]'); }
    else if (right) { heard = kind === 'read_aloud' ? b.target : SPOKEN; await speakOnce(page); heard = SPOKEN; }
    else await tap(page, '[data-testid=skip-question]');
    await waitFor(async () => (await has(page, '[data-state=result]')) || (await attr(page, '[data-code]', 'data-code')) !== code, 30000);
  }
  throw new Error('checkpoint did not end');
}

/** A new account enrols p30 / p45 by API; its journey is drawn. */
async function otherPlan(lang, program, levels) {
  const u = await adult(s); const h = apiHelpers(u);
  const id = (await h.post('/api/enrollments', { lang: 'en', programCode: program, goal: 'daily', minutesPerDay: 40, recommendation: { ruleId: 'P5', recommended: program } })).json.enrollmentId;
  const p = await phone(seedFor(u, lang));
  await open(p.page, '/journey/roadmap');
  await see(p.page, '[data-testid=level-journey]', 30000);
  const st = await p.page.evaluate(() => [...document.querySelectorAll('[data-testid=level-card]')].map((e) => e.getAttribute('data-status')));
  check(`[${lang}] ${program}: ${levels} levels, the first current, the rest locked`, !!id && st.length === levels && st[0] === 'current' && st.slice(1).every((x) => x === 'locked'), st);
  await look(p.page, lang, `journey-${program}`);
  await p.ctx.close();
}

async function journey(lang) {
  section(`${lang}: new learner, p20`);
  errors.length = 0;
  const u = await adult(s); const h = apiHelpers(u);
  const main = await phone(seedFor(u, lang));
  const { page } = main;

  // enrol through the screens
  await open(page, '/home');
  check(`[${lang}] Home shows the start card`, !!(await see(page, '[data-journey-card=none]', 30000)), await mainText(page));
  await tap(page, '[data-journey-card]');
  await tap(page, '[data-testid=journey-start]');
  await tap(page, '[data-lang=en]'); await tap(page, `[data-explain=${lang}]`); await tap(page, '[data-testid=start-next]');
  await tap(page, '[data-testid=goal-daily]'); await tap(page, '[data-testid=start-next]');
  await see(page, '[data-step=time]'); await tap(page, '[data-testid=start-next]');
  await see(page, '[data-step=offer]'); await tap(page, '[data-testid=skip-check]');
  await see(page, '[data-state=ready] [data-program=p20], [data-program=p20]', 30000);
  await tap(page, '[data-program=p20]'); await tap(page, '[data-testid=confirm-path]');
  const cur = await waitFor(async () => (await h.get('/api/enrollments/current?lang=en')).json.enrollment, 20000);
  check(`[${lang}] the learner enrolled a p20 path through the screens`, cur?.programCode === 'p20', cur);
  const id = cur.id;
  await sleep(1000);

  // the level journey
  await open(page, '/journey/roadmap');
  check(`[${lang}] the level journey is shown`, !!(await see(page, '[data-testid=level-journey]', 30000)), await mainText(page));
  const st = await page.evaluate(() => [...document.querySelectorAll('[data-testid=level-card]')].map((e) => `${e.dataset.status}/${e.querySelector('[data-testid=level-open]') ? 'open' : 'shut'}`));
  check(`[${lang}] level 1 current, 2-4 locked and not tappable`, st.join() === 'current/open,locked/shut,locked/shut,locked/shut', st);
  await look(page, lang, '01-journey');

  // locked by URL
  for (const [url, name] of [['/journey/day/6', 'day'], ['/journey/day/6/block/vocab', 'block'], ['/journey/level/2', 'level'], ['/journey/level/2/checkpoint', 'checkpoint']]) {
    await open(page, url);
    const ok = await see(page, '[data-testid=level-locked]', 30000);
    check(`[${lang}] locked ${name} by URL shows the locked line and no lesson`, !!ok && !(await has(page, '[data-testid=start-day], [data-testid=word-card], [data-testid=cp-start]')), await mainText(page));
    if (name === 'day' || name === 'block') await look(page, lang, `02-locked-${name}`);
  }
  await tap(page, '[data-testid=level-locked-back]');
  check(`[${lang}] the locked card leads back to the journey`, !!(await see(page, '[data-testid=level-journey]')), await where(page));

  // level page
  await tap(page, '[data-testid=level-open]');
  await see(page, '[data-testid=level-page]');
  const need = await page.evaluate(() => [...document.querySelectorAll('[data-testid=level-needs] [data-need]')].map((e) => `${e.dataset.need}:${e.dataset.done}`));
  check(`[${lang}] level page lists the three pending requirements and five days`, need.join() === 'lessons:false,speaking:false,checkpoint:false' && (await count(page, '[data-testid=level-day]')) === 5 && !(await has(page, '[data-testid=level-checkpoint-take]')), need);
  await look(page, lang, '03-level-pending');

  // day 1 through the screens
  await tap(page, '[data-testid=level-continue]');
  await see(page, '[data-testid=start-day]', 30000);
  await tap(page, '[data-testid=start-day]');
  check(`[${lang}] day 1 starts from Continue`, !!(await see(page, '[data-testid=block-list]', 30000)), await mainText(page));
  const day = (await h.get(`/api/enrollments/${id}/days/1`)).json;
  const keys = day.blocks.map((b) => b.key).filter((k) => ['vocab', 'listening', 'grammar', 'speaking', 'roleplay'].includes(k));
  for (const key of keys) {
    await open(page, `/journey/day/1/block/${key}`);
    const out = await drive(page);
    const ok = await has(page, '[data-state=result]');
    check(`[${lang}] day 1 ${key} done through the screens${out.turns ? ` (${out.turns} spoken turns)` : ''}`, ok, await mainText(page));
  }
  await open(page, '/journey/level/1');
  await see(page, '[data-testid=level-page]', 30000);
  const lv1 = (await h.levels(id, lang)).levels[0];
  check(`[${lang}] the server counts day 1 done in full, the speech verified`, lv1.days[0].lessonsDone && lv1.days[0].speakingDone && lv1.unverifiedSpeech === 0, [lv1.days[0], lv1.unverifiedSpeech]);
  await look(page, lang, '04-level-day1-done');

  // the rest of level 1 through the API
  for (let seq = 2; seq <= 5; seq++) await h.wholeDay(id, seq);
  await open(page, '/journey/level/1');
  check(`[${lang}] all five days done: the checkpoint button appears`, !!(await see(page, '[data-testid=level-checkpoint-take]', 30000)), await mainText(page));
  await look(page, lang, '05-level-ready');

  // fail
  await tap(page, '[data-testid=level-checkpoint-take]');
  await see(page, '[data-testid=cp-start]', 30000);
  await look(page, lang, '06-checkpoint-intro');
  const k1 = await checkpoint(page, false);
  check(`[${lang}] a failed checkpoint shows the not-passed result`, !!(await see(page, '[data-testid=level-not-passed]', 30000)) && !!(await has(page, '[data-testid=cp-score]')), [k1, await mainText(page)]);
  await look(page, lang, '07-checkpoint-failed');
  await tap(page, '[data-testid=level-to-revision]');
  check(`[${lang}] the level page shows the revision with words and the tutor talk`, !!(await see(page, '[data-testid=revision-items]', 30000)) && (await has(page, '[data-testid=level-revise-talk]')) && !(await has(page, '[data-testid=level-checkpoint-take]')), await mainText(page));
  check(`[${lang}] no Continue button that leads to this same page during the revision`, !(await has(page, '[data-testid=level-continue]')));
  await look(page, lang, '08-level-revision');

  // revision through the screens
  await tap(page, '[data-testid=level-revise-words]');
  for (let k = 0; k < 40; k++) {
    await waitFor(async () => (await has(page, '[data-testid=rev-show]')) || (await has(page, '[data-testid=grade-3]')) || (await has(page, '[data-state=done]')) || (await has(page, '[data-state=empty]')), 20000);
    if (await has(page, '[data-state=done]') || await has(page, '[data-state=empty]')) break;
    if (await has(page, '[data-testid=rev-show]')) await tap(page, '[data-testid=rev-show]');
    const item = await attr(page, '[data-item]', 'data-item');
    await tap(page, '[data-testid=grade-3]');
    await waitFor(async () => (await has(page, '[data-state=done]')) || (await attr(page, '[data-item]', 'data-item')) !== item, 15000);
  }
  await open(page, '/journey/level/1');
  await tap(page, '[data-testid=level-revise-talk]', 30000);
  await waitFor(async () => (await has(page, '[data-chat]')) || (await has(page, '[data-state=closed]')), 30000);
  if (await has(page, '[data-testid=mic]')) {
    const before = await attr(page, '[data-chat]', 'data-turns');
    await speakOnce(page);
    await waitFor(async () => (await attr(page, '[data-chat]', 'data-turns')) !== before, 20000);
    await tap(page, '[data-testid=finish-block]');
    await see(page, '[data-state=result]', 30000);
  } else check(`[${lang}] the tutor talk opens`, false, await mainText(page));
  await open(page, '/journey/level/1');
  const ready = await see(page, '[data-testid=level-checkpoint-take]', 30000);
  const rev = (await h.levels(id, lang)).levels[0];
  check(`[${lang}] words and talk done on screen: the retry opens`, !!ready, [rev.checkpoint.status, rev.revision]);

  // retry and pass
  await tap(page, '[data-testid=level-checkpoint-take]');
  await see(page, '[data-testid=cp-start]', 30000);
  const k2 = await checkpoint(page, true);
  const passed = await see(page, '[data-testid=level-passed]', 30000);
  check(`[${lang}] the retry passes: celebration`, !!passed, [k2, await mainText(page)]);
  await look(page, lang, '09-checkpoint-passed');
  await tap(page, '[data-testid=level-next]');
  check(`[${lang}] level 2 opens from the celebration`, !!(await see(page, '[data-testid=level-page][data-level="2"][data-status=current]', 30000)), await mainText(page));
  await look(page, lang, '10-level2');
  await open(page, '/journey/roadmap');
  await see(page, '[data-testid=level-journey]', 30000);
  const after = await page.evaluate(() => [...document.querySelectorAll('[data-testid=level-card]')].map((e) => e.dataset.status));
  check(`[${lang}] journey: level 1 passed, 2 current, 3-4 locked`, after.join() === 'passed,current,locked,locked', after);
  await look(page, lang, '11-journey-after-pass');

  // Home card
  await open(page, '/home');
  check(`[${lang}] Home card shows level 2 and Continue`, !!(await see(page, '[data-journey-card=active][data-level="2"]', 30000)), await text(page, '[data-journey-card]'));
  await page.evaluate(() => document.querySelector('[data-journey-card]')?.scrollIntoView({ block: 'center' }));
  await sleep(400);
  await page.screenshot({ path: path.join(SHOTS, `${lang}-12-home.png`) });
  await tap(page, '[data-journey-card]');
  check(`[${lang}] Home Continue goes to the next step of level 2`, !!(await waitFor(async () => (await where(page)).startsWith('/journey/day/6'), 15000)), await where(page));
  await open(page, '/journey');
  check(`[${lang}] journey home shows level 2`, !!(await see(page, '[data-testid=journey-level-title]', 30000)), await mainText(page));
  await look(page, lang, '13-journey-home');

  // sign out, then in again through the screens
  await open(page, '/profile');
  await tap(page, 'button:has(svg.lucide-log-out)', 30000);
  await sleep(1500);
  await tap(page, '[role=dialog] button:has(svg.lucide-log-out)');
  check(`[${lang}] signed out`, !!(await waitFor(async () => !(await page.evaluate(() => JSON.parse(localStorage.getItem('bolo-v1') || '{}').state?.token)), 20000)), await where(page));
  const again = await signIn(s, u.mobile);
  await page.evaluate((v) => localStorage.setItem('bolo-v1', JSON.stringify({ state: v, version: 0 })), seedFor(again, lang));
  await open(page, '/journey/roadmap');
  await see(page, '[data-testid=level-journey]', 30000);
  check(`[${lang}] after sign-out and sign-in the progress is there`, (await attr(page, '[data-testid=level-journey]', 'data-current-level')) === '2', await mainText(page));

  await sleep(61000);                                            // the server allows one code per number per minute
  const other = await phone(seedFor(await signIn(s, u.mobile), lang));
  await open(other.page, '/journey/roadmap');
  await see(other.page, '[data-testid=level-journey]', 30000);
  check(`[${lang}] a second browser sees the same progress`, (await attr(other.page, '[data-testid=level-journey]', 'data-current-level')) === '2' && (await attr(other.page, '[data-testid=level-card][data-level="1"]', 'data-status')) === 'passed', await mainText(other.page));
  await other.ctx.close(); await main.ctx.close();

  await otherPlan(lang, 'p30', 6);
  await otherPlan(lang, 'p45', 9);
  check(`[${lang}] no page errors`, !errors.length, errors.slice(0, 5));
}

async function run() {
  const why = await connectAdmin();
  if (why) { check('MySQL is reachable', false, why); return; }
  await new Promise((r) => stt.listen(STT, '127.0.0.1', r));
  const db = await learningDb();
  s = await learningServer(API, db, {
    LEVELS_ON: '1', LEARNER_ON: '1', MITHI_URL: 'http://127.0.0.1:8929', DOTENV_CONFIG_PATH: path.join(os.tmpdir(), 'bolo-no-env-file'),
    DAILY_LESSON: '100000', FREE_DAILY_LESSON: '100000', DAILY_STT: '1000', FREE_DAILY_STT: '1000', DAILY_OTHER: '1000', FREE_DAILY_OTHER: '1000',
    AI_STT_PROVIDERS: 'fake', AI_CHAT_PROVIDERS: 'fake', AI_PROVIDER_FAKE_BASE_URL: `http://127.0.0.1:${STT}`, AI_PROVIDER_FAKE_STT_MODEL: 'fake-stt', AI_PROVIDER_FAKE_MODEL: 'fake-chat', AI_PROVIDER_FAKE_KEY_ENV: '',
  });
  check('the server started', !s.exited, s.log().slice(-400));
  vite = spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(WEB_PORT), '--strictPort'], { cwd: APP, env: { ...process.env, BOLO_API_TARGET: s.base }, stdio: 'ignore' });
  for (let i = 0; i < 120; i++) { try { if ((await fetch(WEB)).ok) break; } catch { /* starting */ } await sleep(500); }
  const wav = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-mic-')), 'voice.wav'); fakeVoice(wav);
  browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'bolo-lv-')),
    args: ['--no-first-run', '--disable-extensions', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`, '--autoplay-policy=no-user-gesture-required'],
  });
  for (const lang of LANGS) {
    try { await journey(lang); } catch (e) { check(`[${lang}] the walk ran to the end`, false, String(e?.stack || e).slice(0, 600)); }
  }
  const bad = s.log().split('\n').filter((x) => /request failed|SERVER_ERROR|after-submit step failed/.test(x));
  check('no server error was logged', !bad.length, bad.slice(0, 3));
}

try { await run(); } catch (e) { check('the test ran to the end', false, String(e?.stack || e).slice(0, 600)); }
finally {
  try { await browser?.close(); } catch { /* closed */ }
  try { vite?.kill(); } catch { /* gone */ }
  await stopAll(); await dropAll(); stt.close();
  console.log(`\nscreenshots: ${SHOTS}`);
  summary();
}
