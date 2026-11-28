// Exploration helper: opens the games that are not /quiz screens (conversation, real-life scenario, duel) and prints
// what each step shows. node qa/v5-cg-explore.mjs
process.env.QA_SET = 'cg';
const { Tally, account, audit, buttons, go, http, launch, openUser, pathOf, shot, sleep, tap, textOf } = await import('./v4-lib.mjs');
const browser = await launch();
const D = await account('D');
const prog = async () => (await http(D.token, 'GET', '/api/progress')).json;
const p = await openUser(browser, D, { width: 360, height: 740, to: '/games' });
const dump = async (label) => console.log(`\n[${label}] ${pathOf(p)}${new URL(p.url()).search}\n  TEXT: ${(await textOf(p)).slice(0, 420)}\n  BTNS: ${(await buttons(p)).join(' | ').slice(0, 420)}`);
const b0 = await prog(); console.log('progress before', b0.xp, JSON.stringify(b0.stats));
for (const title of ['Conversation Challenge', 'Real-Life Scenario', 'Multiplayer Speaking']) {
  await go(p, '/games', 1200);
  const ok = await p.evaluate((t) => { const b = [...document.querySelectorAll('#stage main:not([aria-hidden]) button')].find((x) => x.innerText.includes(t)); b?.click(); return !!b; }, title);
  await sleep(1800); await dump(`${title} (tile clicked: ${ok})`);
  await shot(p, `explore-${title.split(' ')[0].toLowerCase()}-1`);
}
// conversation: start it and end at once
await go(p, '/games', 1000);
await p.evaluate(() => [...document.querySelectorAll('#stage main:not([aria-hidden]) button')].find((x) => x.innerText.includes('Conversation Challenge'))?.click()); await sleep(1500);
for (const step of [/^Start talking$/, /^Start talking$/, /^Start$/]) { const r = await tap(p, step); if (r) { await sleep(2500); await dump(`after tap ${step}`); } }
await sleep(6000); await dump('6 s later'); await shot(p, 'explore-conversation-2');
const end = await tap(p, /^End call$|^End$|^Finish$|^End session$/); await sleep(4000); await dump(`after end (${end})`); await shot(p, 'explore-conversation-3');
const b1 = await prog(); console.log('\nprogress after', b1.xp, JSON.stringify(b1.stats));
console.log('events:', p.qa.bodies.filter((b) => b.url.includes('/api/progress/event')).map((b) => b.body.slice(0, 120)).join('\n'));
console.log('bad:', [...new Set(p.qa.bad)].slice(0, 8).join('\n'));
await browser.close();
