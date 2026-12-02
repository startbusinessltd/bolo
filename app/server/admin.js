// Bolo admin: who signed in and who used the app, per India day (like the Saath / FitRight "Logins" pages).
// Page: GET /api/admin  (asks for the admin key, kept in the browser). Data: GET /api/admin/stats?days=N with header X-Admin-Key.
// Events live in data/activity.json: { logins: [{m, at, isNew}], days: {'YYYY-MM-DD': [mobiles that used the app]} }, 90 days kept.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DATA = process.env.DATA_DIR || path.resolve('data');
const FILE = path.join(DATA, 'activity.json');
const KEEP_DAYS = 90;
const ADMIN_KEY = (process.env.ADMIN_KEY || '').trim();

let act = { logins: [], days: {} };
try { act = { logins: [], days: {}, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch { /* first run */ }

/** India date of a moment, e.g. 2026-11-30. */
export const istDay = (t = Date.now()) => new Date(t + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

let dirty = false;
function prune() {
  const cut = Date.now() - KEEP_DAYS * 86400000;
  act.logins = act.logins.filter((e) => Date.parse(e.at) >= cut);
  const cutDay = istDay(cut);
  for (const d of Object.keys(act.days)) if (d < cutDay) delete act.days[d];
}
setInterval(async () => {
  if (!dirty) return;
  dirty = false;
  prune();
  try {
    const tmp = `${FILE}.tmp`;
    await fs.promises.writeFile(tmp, JSON.stringify(act), { mode: 0o600 });
    await fs.promises.rename(tmp, FILE);
  } catch (e) { console.error('activity save failed', e.message); }
}, 30000).unref();

export function recordLogin(mobile, isNew) {
  act.logins.push({ m: mobile, at: new Date().toISOString(), isNew: !!isNew });
  recordUse(mobile);
  dirty = true;
}

export function recordUse(mobile) {
  if (!mobile) return;
  const d = istDay();
  const list = act.days[d] || (act.days[d] = []);
  if (!list.includes(mobile)) { list.push(mobile); dirty = true; }
}

const keyOk = (k) => {
  if (!ADMIN_KEY || !k) return false;
  const a = Buffer.from(String(k)); const b = Buffer.from(ADMIN_KEY);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

export function mountAdmin(app, getUsers) {
  // First start with this module: seed each existing account's last sign-in, so the page is not empty on day one.
  if (!act.logins.length && !act.seeded) {
    for (const [m, u] of Object.entries(getUsers())) {
      if (u.lastLoginAt) act.logins.push({ m, at: u.lastLoginAt, isNew: u.createdAt === u.lastLoginAt });
    }
    act.logins.sort((a, b) => a.at.localeCompare(b.at));
    act.seeded = true; dirty = true;
  }
  app.get('/api/admin', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    res.end(PAGE);
  });

  app.get('/api/admin/stats', (req, res) => {
    if (!keyOk(req.headers['x-admin-key'])) return res.status(401).json({ error: 'BAD_KEY' });
    const days = Math.min(KEEP_DAYS, Math.max(1, Number(req.query.days) || 7));
    const users = getUsers();
    const today = istDay();
    const list = [];
    for (let i = 0; i < days; i++) list.push(istDay(Date.now() - i * 86400000));
    const from = list[list.length - 1];
    const daily = list.map((d) => {
      const ls = act.logins.filter((e) => istDay(Date.parse(e.at)) === d);
      return { day: d, signIns: ls.length, newUsers: ls.filter((e) => e.isNew).length, people: new Set(ls.map((e) => e.m)).size, used: (act.days[d] || []).length };
    });
    const inRange = act.logins.filter((e) => istDay(Date.parse(e.at)) >= from);
    const seen = {};
    for (const d of Object.keys(act.days)) for (const m of act.days[d]) if (!seen[m] || seen[m] < d) seen[m] = d;
    const people = Object.entries(users).map(([m, u]) => ({
      mobile: m, name: u.name || '', createdAt: u.createdAt || null, lastLoginAt: u.lastLoginAt || null, lastUsedDay: seen[m] || null,
      signIns: inRange.filter((e) => e.m === m).length,
    })).sort((a, b) => String(b.lastLoginAt || '').localeCompare(String(a.lastLoginAt || '')));
    const usedInRange = new Set(); for (const d of list) for (const m of act.days[d] || []) usedInRange.add(m);
    res.json({
      today, days,
      totals: {
        accounts: people.length,
        signInsToday: daily[0].signIns, newToday: daily[0].newUsers, usedToday: daily[0].used,
        signIns: inRange.length, newUsers: inRange.filter((e) => e.isNew).length, usedPeople: usedInRange.size,
      },
      daily, people,
      recent: inRange.slice(-200).reverse().map((e) => ({ mobile: e.m, name: users[e.m]?.name || '', at: e.at, isNew: e.isNew })),
    });
  });
}

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Bolo admin · Logins</title><meta name="robots" content="noindex">
<style>
:root{--bg:#f6f7fb;--card:#fff;--ink:#14161f;--mut:#667085;--line:#e6e8ef;--brand:#6d28d9}
@media(prefers-color-scheme:dark){:root{--bg:#0d0f15;--card:#161924;--ink:#eef0f6;--mut:#98a2b3;--line:#262a38;--brand:#a78bfa}}
*{box-sizing:border-box}body{margin:0;font:15px/1.45 system-ui,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--ink)}
header{display:flex;align-items:center;gap:12px;padding:16px 20px;border-bottom:1px solid var(--line);background:var(--card);position:sticky;top:0}
h1{font-size:18px;margin:0}h2{font-size:15px;margin:22px 0 10px}.mut{color:var(--mut)}main{max-width:1100px;margin:0 auto;padding:16px 20px 40px}
.chips{display:flex;gap:6px;margin-left:auto}.chip{border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;padding:6px 12px;cursor:pointer;font:inherit}
.chip.on{background:var(--brand);border-color:var(--brand);color:#fff}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.k{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px}.k b{display:block;font-size:26px}.k span{color:var(--mut);font-size:13px}
table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--line);border-radius:14px;overflow:hidden}
th,td{text-align:left;padding:9px 12px;border-bottom:1px solid var(--line);font-size:14px}th{color:var(--mut);font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:.03em}
tr:last-child td{border-bottom:0}.new{background:#dcfce7;color:#166534;border-radius:6px;padding:1px 6px;font-size:12px}
#gate{max-width:360px;margin:12vh auto;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:22px}
#gate input{width:100%;padding:11px;border:1px solid var(--line);border-radius:10px;font:inherit;background:var(--bg);color:var(--ink);margin:10px 0}
#gate button{width:100%;padding:11px;border:0;border-radius:10px;background:var(--brand);color:#fff;font:inherit;font-weight:600;cursor:pointer}
.scroll{overflow-x:auto}
</style></head><body>
<div id="gate" hidden><h1>Bolo admin</h1><p class="mut">Enter the admin key.</p><input id="key" type="password" autocomplete="current-password"><button id="go">Open</button><p id="err" class="mut"></p></div>
<div id="app" hidden><header><h1>Bolo · Logins</h1><span class="mut" id="asof"></span>
<div class="chips"><button class="chip" data-d="1">Today</button><button class="chip on" data-d="7">7 days</button><button class="chip" data-d="30">30 days</button><button class="chip" data-d="90">90 days</button></div></header>
<main><div class="grid" id="kpi"></div>
<h2>Per day (India time)</h2><div class="scroll"><table id="daily"></table></div>
<h2>Recent sign-ins</h2><div class="scroll"><table id="recent"></table></div>
<h2>All accounts</h2><div class="scroll"><table id="people"></table></div></main></div>
<script>
const $=s=>document.querySelector(s);let days=7;
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const t=s=>s?new Date(s).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):'-';
async function load(){const k=localStorage.boloAdminKey;if(!k){$('#gate').hidden=false;$('#app').hidden=true;return}
const r=await fetch('/api/admin/stats?days='+days,{headers:{'X-Admin-Key':k}});
if(r.status===401){localStorage.removeItem('boloAdminKey');$('#err').textContent='Wrong key.';$('#gate').hidden=false;$('#app').hidden=true;return}
const j=await r.json();$('#gate').hidden=true;$('#app').hidden=false;$('#asof').textContent='updated '+new Date().toLocaleTimeString('en-IN');
const T=j.totals;$('#kpi').innerHTML=[['Accounts',T.accounts],['Sign-ins today',T.signInsToday],['New today',T.newToday],['Used app today',T.usedToday],['Sign-ins ('+j.days+'d)',T.signIns],['New ('+j.days+'d)',T.newUsers],['Used app ('+j.days+'d)',T.usedPeople]].map(([a,b])=>'<div class="k"><b>'+b+'</b><span>'+a+'</span></div>').join('');
$('#daily').innerHTML='<tr><th>Day</th><th>Sign-ins</th><th>People signed in</th><th>New accounts</th><th>Used the app</th></tr>'+j.daily.map(d=>'<tr><td>'+d.day+'</td><td>'+d.signIns+'</td><td>'+d.people+'</td><td>'+d.newUsers+'</td><td>'+d.used+'</td></tr>').join('');
$('#recent').innerHTML='<tr><th>When</th><th>Mobile</th><th>Name</th><th></th></tr>'+(j.recent.map(e=>'<tr><td>'+t(e.at)+'</td><td>'+esc(e.mobile)+'</td><td>'+esc(e.name)+'</td><td>'+(e.isNew?'<span class="new">new</span>':'')+'</td></tr>').join('')||'<tr><td colspan=4 class="mut">No sign-ins in this period.</td></tr>');
$('#people').innerHTML='<tr><th>Mobile</th><th>Name</th><th>Joined</th><th>Last sign-in</th><th>Last used</th><th>Sign-ins ('+j.days+'d)</th></tr>'+j.people.map(p=>'<tr><td>'+esc(p.mobile)+'</td><td>'+esc(p.name)+'</td><td>'+t(p.createdAt)+'</td><td>'+t(p.lastLoginAt)+'</td><td>'+(p.lastUsedDay||'-')+'</td><td>'+p.signIns+'</td></tr>').join('');}
$('#go').onclick=()=>{localStorage.boloAdminKey=$('#key').value.trim();load()};$('#key').onkeydown=e=>{if(e.key==='Enter')$('#go').click()};
document.querySelectorAll('.chip').forEach(b=>b.onclick=()=>{days=+b.dataset.d;document.querySelectorAll('.chip').forEach(x=>x.classList.toggle('on',x===b));load()});
load();setInterval(load,60000);
</script></body></html>`;
