// What the listening and spelling rounds show, second by second, when the clip is requested (no TTS server here).
//   node qa/v5-cg-listen.mjs [medium] [listen|spell]
process.env.QA_SET = 'cg';
const { account, buttons, go, launch, openUser, shot, sleep, tap, textOf } = await import('./v4-lib.mjs');
const d = process.argv[2] || 'medium'; const id = process.argv[3] || 'listen';
const browser = await launch();
const G = await account('G');
const p = await openUser(browser, G, { width: 360, height: 740, to: '/games' });
await go(p, `/quiz/${id}`, 1000); await tap(p, new RegExp(`^${d}`, 'i')); await tap(p, /^Start$/);
const t0 = Date.now(); let last = '';
const voices = await p.evaluate(() => ({ synth: 'speechSynthesis' in window, voices: window.speechSynthesis ? speechSynthesis.getVoices().length : -1 }));
console.log('speech synthesis in this browser:', JSON.stringify(voices));
while (Date.now() - t0 < 26000) {
  const t = (await textOf(p)).slice(0, 170); const b = (await buttons(p)).join('|').slice(0, 120);
  const s = `${t} [[${b}]]`; if (s !== last) { console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s ${s}`); last = s; }
  await sleep(250);
}
await shot(p, `games-${id}-clip-state-${d}-360`);
console.log('tts requests:', p.qa.bodies.filter((x) => x.url.includes('/api/tts')).map((x) => x.status).join(','), '| bad:', [...new Set(p.qa.bad)].join(' ## ').slice(0, 300));
console.log('speaking flags:', JSON.stringify(await p.evaluate(() => ({ speaking: speechSynthesis.speaking, pending: speechSynthesis.pending, paused: speechSynthesis.paused }))));
await browser.close();
