// Bolo v4 — leaderboard screen against GET /api/leaderboard (rank, username, XP per row; my own row; no personal data).
//   node qa/v4-leaderboard.mjs
import fs from 'node:fs';
import { Tally, account, go, http, launch, openUser, shot, sleep, tap, textOf } from './v4-lib.mjs';

const T = Tally('v4-leaderboard');
const browser = await launch();
const G = await account('G');
const page = await openUser(browser, G, { width: 360, height: 740, to: '/leaderboard' });
try {
  await sleep(1500);
  for (const [range, label] of [['week', /^This week$/], ['all', /^All time$/]]) {
    await tap(page, label); await sleep(1500);
    const api = (await http(G.token, 'GET', `/api/leaderboard?range=${range}`)).json; const t = await textOf(page);
    await shot(page, `leaderboard-${range}-check-360`);
    // podium rows read "#2 Name Level 1 11 XP", list rows read "4 Q Name Level 1 3 XP" (Q = avatar initial)
    const missing = api.top.filter((r) => !new RegExp(`#?${r.rank}\\s+(?:\\S\\s+)?${r.username}(?: · You(?:r rank)?| You)?\\s+Level ${r.level}\\s+${r.xp.toLocaleString('en-US')}\\s*XP`).test(t)).map((r) => `${r.rank} ${r.username} ${r.xp}`);
    T.ok(`${range}: all ${api.top.length} API rows are on screen with the same rank, username, level and XP`, missing.length === 0, { missing, text: t.slice(0, 260) });
    T.ok(`${range}: my own row (${api.me?.rank} ${G.username} ${api.me?.xp} XP) is on screen`, !!api.me && new RegExp(`#?${api.me.rank}\\s+(?:\\S\\s+)?${G.username}`).test(t), api.me);
  }
  const users = JSON.parse(fs.readFileSync('data/users.json', 'utf8'));
  const hay = ((await page.evaluate(() => document.documentElement.outerHTML)) + page.qa.bodies.filter((b) => b.url.includes('leaderboard')).map((b) => b.body).join('\n')).toLowerCase();
  const needles = Object.entries(users).filter(([m]) => m !== G.mobile).flatMap(([m, u]) => [m, ...(u.name ? u.name.toLowerCase().split(/\s+/).filter((x) => x.length >= 4) : [])]);
  const hits = [...new Set(needles)].filter((n) => hay.includes(n));
  T.ok(`no mobile number or real-name word of the other ${Object.keys(users).length - 1} accounts in the page or the API answers (${needles.length} strings searched)`, hits.length === 0, hits);
  await http(G.token, 'POST', '/api/me', { privacy: { onLeaderboard: false } });
  // (1) leave and come straight back (0.5 s): is the board fetched again?
  const n0 = page.qa.bodies.filter((x) => x.url.includes('/api/leaderboard')).length;
  await go(page, '/home', 500); await go(page, '/leaderboard', 2500); const tq = await textOf(page);
  const refetched = page.qa.bodies.filter((x) => x.url.includes('/api/leaderboard')).length - n0;
  T.ok('leaving the leaderboard and returning within 0.5 s loads it again (no stale list)', refetched > 0 && !tq.includes(G.username), `${refetched} new /api/leaderboard requests; the old screen instance was reused and still lists ${G.username}`);
  // (2) a fresh load
  await page.reload({ waitUntil: 'networkidle2' }); await sleep(2000); const t3 = await textOf(page); await shot(page, 'leaderboard-hidden-360');
  T.ok('onLeaderboard off (fresh load): I am not listed', !t3.includes(G.username), t3.slice(0, 200));
  T.ok('onLeaderboard off (fresh load): the screen tells me I am hidden and links to Privacy', /You are hidden from the leaderboard/.test(t3), `screen text: "${t3.slice(0, 220)}"`);
  await http(G.token, 'POST', '/api/me', { privacy: { onLeaderboard: true } });
} catch (e) { T.ok('script ran to the end', false, String(e.stack || e).slice(0, 500)); }
const res = T.done();
await browser.close();
process.exit(res.fail ? 1 : 0);
