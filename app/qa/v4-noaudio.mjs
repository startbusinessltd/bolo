// Bolo v4 — what the learner is told when NO audio can be produced at all: the speech server is down (it is, locally:
// /api/tts answers 503) AND the device has no built-in speech (window.speechSynthesis missing or without voices, as on
// many Android WebViews). Checks the listening game, the spelling game and the voice preview.
//   node qa/v4-noaudio.mjs
import { Tally, account, launch, openUser, shot, sleep, tap, textOf, until } from './v4-lib.mjs';

const T = Tally('v4-noaudio');
const browser = await launch();
const G = await account('G');
const page = await openUser(browser, G, { width: 360, height: 740, to: '/games' });
// remove the device voice before the app loads, then reload
await page.evaluateOnNewDocument(() => { try { delete window.speechSynthesis; Object.defineProperty(window, 'speechSynthesis', { get: () => undefined, configurable: true }); } catch { /* ignore */ } });
await page.goto(page.url().replace('/games', '/quiz/listen'), { waitUntil: 'networkidle2' }); await sleep(1000);
T.info('speechSynthesis in window: ' + await page.evaluate(() => 'speechSynthesis' in window && !!window.speechSynthesis));
try {
  const b0 = page.qa.bodies.length;
  await tap(page, /^Easy/i); await tap(page, /^Start$/);
  await until(async () => /1 \/ 6/.test(await textOf(page)), 8000);
  const t0 = Date.now(); const unlocked = await until(async () => /Now answer/.test(await textOf(page)), 12000, 100); const ms = Date.now() - t0;
  const t = await textOf(page); await shot(page, 'noaudio-listen-360');
  const tts = page.qa.bodies.slice(b0).filter((b) => b.url.includes('/api/tts')).map((b) => b.status);
  T.info(`listen round with no audio at all: /api/tts -> ${tts.join(',')}; "Now answer" after ${ms} ms; screen: ${t.slice(0, 220)}`);
  T.ok('listen game: when the clip could not be played the learner is told (not just "Now answer")', !unlocked || /could not play|no audio|not available|cannot hear|sound/i.test(t), `clip never played, yet the card says "Now answer" after ${ms} ms and the question is scored: "${(t.match(/Now answer.{0,120}/) || [''])[0]}"`);
  await page.goto(page.url().replace('/quiz/listen', '/quiz/spell'), { waitUntil: 'networkidle2' }); await sleep(800);
  await tap(page, /^Easy/i); await tap(page, /^Start$/); await until(async () => /1 \/ 6/.test(await textOf(page)), 8000); await sleep(2500);
  const ts = await textOf(page); await shot(page, 'noaudio-spell-360');
  T.info('spell round with no audio: ' + ts.slice(0, 200));
  T.ok('spell game ("Spell the word you hear"): says so when the word could not be played', /could not play|no audio|not available|sound/i.test(ts), 'the word was never spoken; the round still reads "Spell the word you hear" (the hint keeps it playable)');
  await page.goto(page.url().replace('/quiz/spell', '/voices'), { waitUntil: 'networkidle2' }); await sleep(2000);
  const before = await textOf(page);
  await page.evaluate(() => [...document.querySelectorAll('#stage main:not([aria-hidden]) button[aria-label^="Preview "]')][1]?.click()); await sleep(5000);
  const tv = await textOf(page); await shot(page, 'noaudio-voice-preview-360');
  const diff = tv.split(' ').filter((w) => !before.includes(w)).join(' ');
  T.info('voice preview with no audio, new text on screen: ' + (diff || '(none)'));
  T.ok('/voices: preview failure is stated clearly when nothing can be played', /could not|not available|unavailable|try again|offline/i.test(tv), tv.slice(0, 200));
} catch (e) { T.ok('script ran to the end', false, String(e.stack || e).slice(0, 500)); }
const res = T.done();
await browser.close();
process.exit(res.fail ? 1 : 0);
